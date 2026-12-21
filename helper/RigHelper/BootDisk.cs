// How Windows starts, and the two narrow changes Rig makes to it: Windows'
// memory test at the next restart, and converting the system disk from MBR to
// GPT before the BIOS is switched to UEFI.
//
// Reads (part of the firmware read, packages/core/src/bootDisk.ts):
//   mode         GetFirmwareType: UEFI or legacy BIOS.
//   systemDisk   MSFT_Disk (Get-Disk): the disk holding the system partition,
//                its number, partition style and serial.
//   gptCheck     only when Windows starts in legacy mode from an MBR disk:
//                System32's mbr2gpt /validate /allowFullOS, which only checks,
//                in Rig's words for its exit code. Kept six hours.
//   memoryTest   whether the boot manager's one-time boot sequence holds the
//                memory test entry ({memdiag}), read from the BCD store.
//
// Ops (admin, in the helper behind Windows' prompt, NativeSteps.cs):
//   memoryTest    System32's bcdedit /bootsequence {memdiag}, and nothing
//                 else of bcdedit; with restartNow, shutdown /r /t 60. Undo
//                 (Cancel) is shutdown /a, then bcdedit /bootsequence
//                 {memdiag} /remove, which Microsoft documents as deleting the
//                 value once its last entry is gone. It may change only the
//                 one-time boot sequence in the BCD store.
//   convertToGpt  System32's mbr2gpt /validate then /convert on the disk the
//                 op names by number and serial, read back as GPT. No undo.
//                 It may change the BCD store, as the conversion writes new
//                 boot files.
//
//   restart       a plan's Restart step: shutdown /r /t 60, Cancel is
//                 shutdown /a. It changes nothing in the BCD store.
//
// Every program runs by its full path in System32 with fixed arguments; the op
// gives only a disk number, which must be the system disk's.

using System.Diagnostics;
using System.Management;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace Rig.Helper;

public static class BootDisk
{
    /// The boot manager and the memory test entry, by Windows' own fixed ids.
    public const string BootMgr = "{9dea862c-5cdd-4e70-acc1-f32b344d4795}", MemDiag = "{b2721d73-1db4-4c62-bf78-c548a880142d}";
    /// BcdBootMgrObjectList_BootSequence: the one-time boot sequence.
    public const string SequenceElement = "24000002";
    public const string SequenceKey = @"BCD00000000\Objects\" + BootMgr + @"\Elements\" + SequenceElement;

    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetFirmwareType(out int type);

    // ----- Stand-ins for the self-test. Only code in this process can set them. -----

    /// Runs a System32 program: its file name and arguments in, its exit code and output out.
    internal static Func<string, string[], (int Code, string Out)>? TestOnlyRun { get; set; }
    internal static string? TestOnlyMode { get; set; }
    internal static JsonObject? TestOnlyDisk { get; set; }
    /// The one-time boot sequence, and whether the memory test entry is there.
    internal static List<string>? TestOnlySequence { get; set; }
    internal static bool? TestOnlyMemDiag { get; set; }
    internal static bool StandIn => TestOnlyRun != null;
    /// Set by --selftest: with no stand-in, no program runs at all, so the real ones never run there.
    internal static bool SelfTesting { get; set; }

    /// Runs a program in System32 by its full path with these arguments, and returns its exit code and what it printed.
    public static (int Code, string Out) Run(string exe, params string[] args)
    {
        if (TestOnlyRun != null) return TestOnlyRun(exe, args);
        if (SelfTesting) throw new RigException($"The self-test doesn't run {exe}.");
        var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, exe)) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = Environment.SystemDirectory };
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi) ?? throw new RigException($"Windows didn't start {exe}.");
        var output = p.StandardOutput.ReadToEndAsync();
        _ = p.StandardError.ReadToEndAsync();
        if (!p.WaitForExit(10 * 60_000)) { try { p.Kill(); } catch { } throw new RigException($"Windows' {exe} didn't answer in 10 minutes."); }
        return (p.ExitCode, output.Result);
    }

    // ----- Reads -----

    /// "uefi", "legacy" or "not known".
    public static string Mode()
    {
        if (TestOnlyMode != null) return TestOnlyMode;
        return GetFirmwareType(out int type) ? type switch { 1 => "legacy", 2 => "uefi", _ => "not known" } : "not known";
    }

    /// The disk Windows starts from: number, style ("gpt", "mbr", "raw" or "not known"), serial and name. Null when Windows didn't say.
    public static JsonObject? SystemDisk()
    {
        if (TestOnlyDisk != null) return (JsonObject)TestOnlyDisk.DeepClone();
        try
        {
            var disks = Wmi.Query(@"root\Microsoft\Windows\Storage", "SELECT Number, PartitionStyle, SerialNumber, FriendlyName, IsSystem, IsBoot FROM MSFT_Disk");
            var d = disks.FirstOrDefault(x => x["IsSystem"] is true) ?? disks.FirstOrDefault(x => x["IsBoot"] is true);
            if (d == null || d["Number"] is null) return null;
            string style = Convert.ToInt64(d["PartitionStyle"] ?? 0L) switch { 1 => "mbr", 2 => "gpt", 0 => "raw", _ => "not known" };
            return new JsonObject { ["number"] = Convert.ToInt64(d["Number"]), ["style"] = style, ["serial"] = Clean(d["SerialNumber"]?.ToString(), 64), ["name"] = Clean(d["FriendlyName"]?.ToString(), 80) };
        }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException) { return null; }
    }

    /// Printable text only, trimmed and cut short: a disk's own words.
    public static string Clean(string? s, int max)
    {
        var t = new string((s ?? "").Where(c => c >= ' ' && c <= '~').ToArray()).Trim();
        return t.Length > max ? t[..max] : t;
    }

    /// The one-time boot sequence, each entry's id in lower case; empty when none is set.
    public static List<string> Sequence()
    {
        if (TestOnlySequence != null) return [.. TestOnlySequence];
        using var k = Registry.LocalMachine.OpenSubKey(SequenceKey);
        return k?.GetValue("Element") is string[] ids ? ids.Select(i => i.Trim().ToLowerInvariant()).Where(i => i.Length > 0).ToList() : [];
    }

    public static bool HasMemDiag()
    {
        if (TestOnlyMemDiag != null) return TestOnlyMemDiag.Value;
        using var k = Registry.LocalMachine.OpenSubKey(@"BCD00000000\Objects\" + MemDiag);
        return k != null;
    }

    /// "set" when the next restart runs the memory test, "not set", or "not known" when the store can't be read.
    public static string MemoryTest()
    {
        try { return Sequence().SequenceEqual([MemDiag]) ? "set" : "not set"; }
        catch (Exception e) when (e is UnauthorizedAccessException or System.Security.SecurityException or IOException) { return "not known"; }
    }

    /// Rig's words for mbr2gpt's exit code (Microsoft's MBR2GPT return codes). Never the program's own text.
    public static string GptWords(int code) => code switch
    {
        0 => "Windows' check passed: this disk can be converted.",
        1 => "Windows' check was stopped before it finished.",
        2 => "Windows' converter hit an internal error.",
        3 => "Windows' converter couldn't start.",
        4 => "Windows' converter didn't take Rig's request.",
        5 => "Windows' converter couldn't read how the disk is laid out.",
        6 => "Part of the disk is encrypted. Suspend BitLocker first.",
        7 => "The disk's layout doesn't fit: it needs at most three partitions, none of them logical, and a little free space at each end.",
        8 => "Windows couldn't make the EFI system partition.",
        9 => "Windows couldn't install the new boot files.",
        10 => "Windows couldn't write the GPT layout.",
        100 => "The disk is GPT now, but some start-up entries couldn't be copied over.",
        _ => $"Windows' converter stopped (code {code}).",
    };

    static readonly object gate = new();
    static (string Key, long At, JsonObject Check)? lastCheck;
    const long KeepCheckMs = 6 * 3_600_000;

    /// mbr2gpt's arguments for one disk: validate or convert, with its log files in Rig's own folder, never Windows'.
    public static string[] GptArgs(string verb, long disk, string logs) => [$"/{verb}", $"/disk:{disk}", $"/logs:{logs}", "/allowFullOS"];

    /// Runs mbr2gpt on one disk and returns its exit code. Its logs go to a folder of Rig's own that is deleted after.
    public static int Gpt(string verb, long disk)
    {
        string logs = Path.Combine(Path.GetTempPath(), "Rig-mbr2gpt-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(logs);
        try { return Run("mbr2gpt.exe", GptArgs(verb, disk, logs)).Code; }
        finally { try { Directory.Delete(logs, recursive: true); } catch { } }
    }

    /// Whether the system disk can be converted: mbr2gpt /validate, which only checks. Needs admin rights; kept six hours.
    public static JsonObject? GptCheck(JsonObject disk)
    {
        if ((!Native.IsAdmin() || SelfTesting) && !StandIn) return null;
        string key = $"{disk["number"]}|{disk["serial"]}";
        lock (gate) if (lastCheck is { } c && c.Key == key && Environment.TickCount64 - c.At < KeepCheckMs) return (JsonObject)c.Check.DeepClone();
        int code = Gpt("validate", Json.Num(disk["number"], 0) is double n ? (long)n : 0);
        var check = new JsonObject { ["ok"] = code == 0, ["code"] = code, ["says"] = GptWords(code) };
        lock (gate) lastCheck = (key, Environment.TickCount64, check);
        return (JsonObject)check.DeepClone();
    }

    internal static void ForgetCheck() { lock (gate) lastCheck = null; }

    /// The firmware read's `boot` part.
    public static JsonObject Read()
    {
        string mode = Mode();
        var o = new JsonObject { ["mode"] = mode };
        var disk = SystemDisk();
        if (disk != null)
        {
            o["systemDisk"] = disk.DeepClone();
            if (mode == "legacy" && disk["style"]?.ToString() == "mbr" && GptCheck(disk) is JsonObject check) o["gptCheck"] = check;
        }
        o["memoryTest"] = MemoryTest();
        return o;
    }

    // ----- What the ops share -----

    public const string NeedsAdmin = "This needs admin rights, and Rig's helper is running without them. Restart Rig and choose Yes when Windows asks, then try again. Nothing changed.";

    public static void Admin()
    {
        if (!Native.IsAdmin() && !StandIn) throw new RigException(NeedsAdmin);
    }

    /// The restart in a minute that the memory test uses, like the restart into firmware setup but without /fw.
    public static readonly string[] RestartArgs = ["/r", "/t", "60"];
    public static readonly string[] CancelArgs = ["/a"];

    public static IEnumerable<string> SelfChecks()
    {
        // The read only looks. On the CI machine Windows starts in UEFI mode, so mbr2gpt never runs here.
        JsonObject? read = null;
        string? threw = null;
        try { read = Read(); } catch (Exception e) { threw = e.Message; }
        if (threw != null) yield return $"the boot read threw: {threw}";
        else
        {
            if (read!["mode"]?.ToString() is not ("uefi" or "legacy" or "not known")) yield return $"boot mode reads {read["mode"]}";
            if (read["memoryTest"]?.ToString() is not ("set" or "not set" or "not known")) yield return $"memory test reads {read["memoryTest"]}";
            if (read["systemDisk"] is JsonObject d && d["style"]?.ToString() is not ("gpt" or "mbr" or "raw" or "not known")) yield return $"the system disk's style reads {d["style"]}";
        }
        if (string.Join(" ", GptArgs("validate", 0, @"C:\x")) != @"/validate /disk:0 /logs:C:\x /allowFullOS") yield return "mbr2gpt's arguments are wrong";
        if (GptWords(7).Contains("code") || !GptWords(42).Contains("42")) yield return "mbr2gpt's codes have the wrong words";
    }
}

/// Windows Memory Diagnostic at the next restart: the boot manager's one-time boot sequence set to {memdiag}.
sealed class MemoryTestStep : INativeStep
{
    public const string OpName = "memoryTest";
    public string Name => OpName;
    public bool Admin => true;

    static string When(JsonObject op) => op["when"] is JsonValue v && v.TryGetValue(out string? s) && s is "nextRestart" or "restartNow" ? s : throw new RigException("when must be nextRestart or restartNow.");

    public NativeCheck Check(JsonObject op)
    {
        string when = When(op);
        BootDisk.Admin();
        if (!BootDisk.HasMemDiag()) throw new RigException("This PC's start-up settings have no entry for Windows' memory test, so Rig can't set it. Search Start for Windows Memory Diagnostic.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["when"] = when }, 3,
            ["Restarts into Windows' memory test, which takes about 15 to 30 minutes before Windows starts. You can't use the PC while it runs."], [], MayChange: ["bcd/" + Sentinels.OneTimeBoot]);
    }

    /// What the next restart does, as one line.
    static string Next()
    {
        var seq = BootDisk.Sequence();
        return seq.Count == 0 ? "Next restart: Starts Windows"
            : seq.SequenceEqual([BootDisk.MemDiag]) ? "Next restart: Tests memory, then starts Windows"
            : "Next restart: Starts something else once";
    }

    public string Preview(JsonObject op) => Next() + (When(op) == "restartNow" ? "\nRestart: in 1 minute, with Cancel" : "");

    public JsonObject Apply(JsonObject op)
    {
        bool now = When(op) == "restartNow";
        var seq = BootDisk.Sequence();
        if (seq.Count > 0 && !seq.SequenceEqual([BootDisk.MemDiag])) throw new RigException("Windows is already set to start something else once at the next restart, so Rig left it alone. Restart once, then try again.");
        var (code, _) = BootDisk.Run("bcdedit.exe", "/bootsequence", "{memdiag}");
        if (code != 0) throw new RigException($"Windows didn't set the memory test for the next restart (code {code}). Nothing changed.");
        if (now)
        {
            int restart = BootDisk.Run("shutdown.exe", BootDisk.RestartArgs).Code;
            if (restart != 0)
            {
                // Nothing half done: the memory test comes off the next restart again before Rig says so.
                BootDisk.Run("bcdedit.exe", "/bootsequence", "{memdiag}", "/remove");
                throw new RigException(restart == 1190 ? "A restart or shut down is already waiting on this PC, so Rig set nothing." : $"Windows didn't set up the restart (code {restart}), so Rig set nothing.");
            }
        }
        return new JsonObject { ["restart"] = now, ["was"] = seq.Count == 0 ? "none" : "memdiag" };
    }

    public string? Verify(JsonObject op) => BootDisk.Sequence().SequenceEqual([BootDisk.MemDiag]) ? null : $"Windows reads: {Next()}.";

    public void Undo(JsonObject op, JsonObject back)
    {
        if (back["restart"]?.GetValueKind() == System.Text.Json.JsonValueKind.True)
        {
            int code = BootDisk.Run("shutdown.exe", BootDisk.CancelArgs).Code;
            // 1116: no restart is waiting, because it already happened or was stopped.
            if (code != 0 && code != 1116) throw new RigException($"Windows didn't stop the restart (code {code}).");
        }
        // It was set before Rig set it: Rig leaves it as it found it.
        if (back["was"]?.ToString() == "memdiag") return;
        var (removed, _) = BootDisk.Run("bcdedit.exe", "/bootsequence", "{memdiag}", "/remove");
        if (removed != 0) throw new RigException($"Windows didn't take the memory test off the next restart (code {removed}).");
    }
}

/// A plain restart in a minute, for a plan's Restart step: System32's shutdown.exe /r /t 60, the same restart the memory
/// test uses. It takes nothing from the op but its name. Cancel (its undo) is shutdown /a during that minute.
sealed class RestartStep : INativeStep
{
    public const string OpName = "restart";
    public string Name => OpName;
    public bool Admin => true;

    public NativeCheck Check(JsonObject op)
    {
        BootDisk.Admin();
        return new NativeCheck(new JsonObject { ["name"] = OpName }, 3, ["Restarts this PC in one minute. Open apps close, so save your work first; Cancel stops it."], []);
    }

    public string Preview(JsonObject op) => "Restart: in 1 minute, with Cancel";

    public JsonObject Apply(JsonObject op)
    {
        int code = BootDisk.Run("shutdown.exe", BootDisk.RestartArgs).Code;
        if (code == 1190) throw new RigException("A restart or shut down is already waiting on this PC, so Rig set nothing.");
        if (code != 0) throw new RigException($"Windows didn't set up the restart (code {code}), so Rig set nothing.");
        return new JsonObject { ["restart"] = true };
    }

    public string? Verify(JsonObject op) => null;

    public void Undo(JsonObject op, JsonObject back)
    {
        int code = BootDisk.Run("shutdown.exe", BootDisk.CancelArgs).Code;
        // 1116: no restart is waiting, because it already happened or was stopped.
        if (code != 0 && code != 1116) throw new RigException($"Windows didn't stop the restart (code {code}).");
    }
}

/// The system disk from MBR to GPT, with Windows' mbr2gpt. It names the disk by number and serial, and must be the system disk.
sealed class ConvertToGptStep : INativeStep
{
    public const string OpName = "convertToGpt";
    public string Name => OpName;
    public bool Admin => true;

    static (long Disk, string Serial) Parts(JsonObject op)
    {
        long disk = op["disk"] is JsonValue d && d.TryGetValue(out long n) && n is >= 0 and <= 63 ? n : throw new RigException("disk must be Windows' number for the system disk.");
        string serial = op["serial"] is JsonValue s && s.TryGetValue(out string? t) && t.Length <= 64 && t.All(c => c >= ' ' && c <= '~') ? t : throw new RigException("serial must be the disk's serial number as Windows reads it.");
        return (disk, serial);
    }

    /// The system disk as the op names it, or why not.
    static JsonObject TheDisk(long number, string serial)
    {
        var d = BootDisk.SystemDisk() ?? throw new RigException("Windows didn't say which disk it starts from, so Rig changed nothing.");
        if (Json.Num(d["number"], -1) != number || d["serial"]?.ToString() != serial) throw new RigException("The disk Windows starts from isn't the one you looked at, so Rig changed nothing. Look again.");
        return d;
    }

    public NativeCheck Check(JsonObject op)
    {
        var (disk, serial) = Parts(op);
        BootDisk.Admin();
        if (Firmware.Sealed(Firmware.Encryption(), "convert the disk", "suspend BitLocker (Control Panel, BitLocker Drive Encryption, Suspend protection) and check again") is string no) throw new RigException(no);
        if (BootDisk.Mode() != "legacy") throw new RigException("Windows already starts the modern way (UEFI), so the disk needs no converting.");
        var d = TheDisk(disk, serial);
        if (d["style"]?.ToString() != "mbr") throw new RigException($"Disk {disk} isn't an MBR disk, so there's nothing to convert.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["disk"] = disk, ["serial"] = serial }, 3,
            ["Changes how the disk Windows starts from is laid out, and it can't be undone. Your files stay."], [], MayChange: ["bcd"]);
    }

    public string Preview(JsonObject op)
    {
        var (disk, serial) = Parts(op);
        var d = TheDisk(disk, serial);
        string name = d["name"]?.ToString() is { Length: > 0 } n ? $" ({n})" : "";
        return $"Disk {disk}{name}: {d["style"]?.ToString()?.ToUpperInvariant()}\nBoot mode: {(BootDisk.Mode() == "legacy" ? "legacy BIOS" : BootDisk.Mode())}\n{Firmware.EncryptionLine(Firmware.Encryption())}";
    }

    public JsonObject Apply(JsonObject op)
    {
        var (disk, serial) = Parts(op);
        if (Firmware.Sealed(Firmware.Encryption(), "convert the disk", "suspend BitLocker and check again") is string no) throw new RigException(no);
        TheDisk(disk, serial);
        // Windows' own check once more, right before: it changes nothing when it fails.
        int check = BootDisk.Gpt("validate", disk);
        if (check != 0) throw new RigException($"{BootDisk.GptWords(check)} Nothing changed.");
        int code = BootDisk.Gpt("convert", disk);
        BootDisk.ForgetCheck();
        if (code != 0 && code != 100) throw new RigException($"{BootDisk.GptWords(code)} Check the disk in Disk Management before you restart.");
        return new JsonObject { ["code"] = code };
    }

    public string? Verify(JsonObject op)
    {
        var (disk, serial) = Parts(op);
        var d = BootDisk.SystemDisk();
        return d != null && Json.Num(d["number"], -1) == disk && d["serial"]?.ToString() == serial && d["style"]?.ToString() == "gpt" ? null : $"Windows reads disk {disk} as {d?["style"]?.ToString()?.ToUpperInvariant() ?? "not known"}.";
    }

    public void Undo(JsonObject op, JsonObject back) =>
        throw new RigException("The disk can't go back to MBR. Switch the BIOS to UEFI so Windows starts.");
}
