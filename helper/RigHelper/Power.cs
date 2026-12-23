// Sleep and wake: the Sleep and wake tab's read (`step.power`) and the native op `wake` (WakeOp in
// packages/core/src/sleepWake.ts), and the restart into Windows' recovery options (`restartToRecovery`,
// packages/core/src/backups.ts).
//
// The read runs here, in the helper, with admin rights: `powercfg /requests` lists what keeps a PC awake only to an
// admin. It is Windows' own text from System32's powercfg.exe by its full path (/requests, /requestsoverride, /lastwake,
// /waketimers, /devicequery wake_armed and wake_programmable), Power-Troubleshooter's wake events (event 1, its
// WakeSourceText) from the last week, and the active plan's wake timer setting. Only reads; the app parses the words.
//
// The op `wake` names one device, by the name powercfg lists it under, or one app, by its file name, and whether it may
// wake the PC or keep it awake. The check refuses a device powercfg doesn't list as able to wake the PC, and an app it
// doesn't list as keeping it awake or already ignored, so nothing but a name from Windows' own list reaches powercfg:
//   device  /devicedisablewake or /deviceenablewake. Undo sets it back the way it was.
//   app     /requestsoverride PROCESS <app> DISPLAY SYSTEM AWAYMODE, so Windows ignores its requests; the same with no
//           request types takes the override off. Undo sets it back the way it was.
// Both need admin rights, so the op runs in the helper after Windows' permission prompt, like the firmware ops.
//
// `restartToRecovery` is the restart into firmware setup's twin: `shutdown /r /o /t 60` by its full path, refused while
// drive encryption is on or not known, and Windows' recovery tools must be on (reagentc /info). Cancel is
// `shutdown /a`. A command with `shutdown /o` stays refused (rules/commands.json).

using System.Diagnostics;
using System.Diagnostics.Eventing.Reader;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

public static class Power
{
    /// The self-test's stand-in for powercfg.exe: its arguments in, its exit code and what it printed out.
    internal static Func<string[], (int Code, string Out)>? TestOnlyPowercfg { get; set; }

    /// System32's powercfg.exe with these arguments: its exit code and what it printed. Never one found on the PATH.
    public static (int Code, string Out) Powercfg(params string[] args)
    {
        if (TestOnlyPowercfg != null) return TestOnlyPowercfg(args);
        var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "powercfg.exe")) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = Environment.SystemDirectory };
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi) ?? throw new RigException("Windows didn't start powercfg.");
        var output = p.StandardOutput.ReadToEndAsync();
        var error = p.StandardError.ReadToEndAsync();
        if (!p.WaitForExit(20_000)) { try { p.Kill(); } catch { } throw new RigException("Windows' powercfg didn't answer in 20 seconds."); }
        string said = output.Result;
        return (p.ExitCode, said.Trim().Length > 0 ? said : error.Result);
    }

    /// What one read printed, or null when powercfg failed or printed nothing. Long answers are cut; the app reads the start.
    static string? Text(params string[] args)
    {
        try
        {
            var (code, said) = Powercfg(args);
            if (code != 0 || string.IsNullOrWhiteSpace(said)) return null;
            string clean = new(said.Where(c => c == '\n' || c == '\r' || c == '\t' || !char.IsControl(c)).ToArray());
            return clean.Length > 16_000 ? clean[..16_000] : clean;
        }
        catch (Exception e) when (e is RigException or System.ComponentModel.Win32Exception or InvalidOperationException) { return null; }
    }

    /// RigHelper's `step.power`: everything the Sleep and wake tab shows, each part missing when Windows didn't answer.
    public static JsonObject Read(long? nowMs = null)
    {
        var o = new JsonObject();
        void Put(string key, params string[] args) { if (Text(args) is string t) o[key] = t; }
        Put("requests", "/requests");
        Put("overrides", "/requestsoverride");
        Put("lastWake", "/lastwake");
        Put("timers", "/waketimers");
        Put("armed", "/devicequery", "wake_armed");
        Put("programmable", "/devicequery", "wake_programmable");
        // Which real device each name above stands for: "HID Keyboard Device (003)" says nothing by itself.
        try { o["wakers"] = global::Rig.Helper.Devices.WakeNames(); } catch (Exception e) when (e is System.Management.ManagementException or DllNotFoundException or EntryPointNotFoundException or InvalidOperationException or System.Runtime.InteropServices.COMException) { }
        if (Wakes(nowMs ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) is JsonArray w) o["wakes"] = w;
        try
        {
            var info = FixRules.Power.First(p => p.Id == "wakeTimers");
            var (ac, dc) = PowerStep.ReadNow(info);
            o["wakeTimers"] = new JsonObject { ["ac"] = ac, ["dc"] = dc };
        }
        catch (Exception e) when (e is RigException or InvalidOperationException) { }
        return o;
    }

    const int Days = 7, MaxWakes = 80;

    /// Power-Troubleshooter's wake events from the last week, newest first: when, and what woke it in Windows' words. Null
    /// when the System log couldn't be read.
    static JsonArray? Wakes(long nowMs)
    {
        string since = DateTimeOffset.FromUnixTimeMilliseconds(nowMs - Days * 86_400_000L).UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
        string xpath = $"*[System[Provider[@Name='Microsoft-Windows-Power-Troubleshooter'] and (EventID=1) and TimeCreated[@SystemTime>='{since}']]]";
        var list = new JsonArray();
        try
        {
            using var reader = new EventLogReader(new EventLogQuery("System", PathType.LogName, xpath) { ReverseDirection = true });
            for (int n = 0; n < MaxWakes; n++)
            {
                using var rec = reader.ReadEvent();
                if (rec == null) break;
                if (rec.TimeCreated is not DateTime at) continue;
                string xml;
                try { xml = rec.ToXml(); } catch (EventLogException) { continue; }
                var values = LogParse.EventValues(xml);
                if (WakeEntry(new DateTimeOffset(at.ToUniversalTime()).ToUnixTimeMilliseconds(), values) is JsonObject e) list.Add(e);
            }
        }
        catch (Exception e) when (e is EventLogException or UnauthorizedAccessException or InvalidOperationException) { return null; }
        return list;
    }

    /// One wake as the app reads it: its time, the source as Windows wrote it (one line, at most 200 characters) and when
    /// it went to sleep, when the event says. Windows often doesn't know the source ("Wake Source: Unknown"): the wake is
    /// still one, with an empty source. Null only when the event says neither.
    public static JsonObject? WakeEntry(long t, IReadOnlyDictionary<string, string> values)
    {
        string raw = values.TryGetValue("WakeSourceText", out var said) ? said : "";
        bool knowsSlept = values.TryGetValue("SleepTime", out var slept) && DateTimeOffset.TryParse(slept, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out _);
        if (string.IsNullOrWhiteSpace(raw) && !knowsSlept) return null;
        string source = new(raw.Where(c => !char.IsControl(c)).ToArray());
        source = source.Trim();
        if (source.Length > 200) source = source[..200];
        var o = new JsonObject { ["t"] = t, ["source"] = source };
        if (knowsSlept) o["slept"] = DateTimeOffset.Parse(slept!, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal).ToUnixTimeMilliseconds();
        return o;
    }

    // ----- Names from Windows' own lists, for the op's check -----

    /// /devicequery: one device per line, "NONE" when there are none.
    public static List<string> Devices(string? text) =>
        (text ?? "").Replace("\r", "").Split('\n').Select(l => l.Trim()).Where(l => l.Length > 0 && !Regex.IsMatch(l, @"^none\.?$", RegexOptions.IgnoreCase)).Distinct().ToList();

    static readonly Regex Exe = new(@"^[A-Za-z0-9 ._()+-]{1,96}\.exe\z", RegexOptions.IgnoreCase);

    /// /requests: the file names of the apps ([PROCESS]) that keep the PC or its screen on now.
    public static List<string> RequestApps(string? text) =>
        (text ?? "").Replace("\r", "").Split('\n').Select(l => Regex.Match(l.Trim(), @"^\[PROCESS\]\s*(.+)$")).Where(m => m.Success)
            .Select(m => m.Groups[1].Value.Trim().Split('\\', '/').Last()).Where(n => Exe.IsMatch(n)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();

    /// /requestsoverride: the file names of the apps Windows ignores.
    public static List<string> OverrideApps(string? text)
    {
        var found = new List<string>();
        bool inApps = false;
        foreach (var raw in (text ?? "").Replace("\r", "").Split('\n'))
        {
            string line = raw.Trim();
            var head = Regex.Match(line, @"^\[([A-Z]+)\]$");
            if (head.Success) { inApps = head.Groups[1].Value == "PROCESS"; continue; }
            if (!inApps || line.Length == 0) continue;
            string name = Regex.Replace(line, @"(\s+(DISPLAY|SYSTEM|AWAYMODE|EXECUTION))+\s*$", "", RegexOptions.IgnoreCase).Trim();
            if (Exe.IsMatch(name) && !found.Contains(name, StringComparer.OrdinalIgnoreCase)) found.Add(name);
        }
        return found;
    }

    /// The request types Rig has Windows ignore for an app: all those that keep the PC or its screen awake.
    public static readonly string[] Ignored = ["DISPLAY", "SYSTEM", "AWAYMODE"];

    // ----- Self-test -----

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        // The words, from Windows' own answers.
        if (!Devices("Intel(R) Ethernet Controller I225-V\r\nHID Keyboard Device\r\n\r\n").SequenceEqual(["Intel(R) Ethernet Controller I225-V", "HID Keyboard Device"]) || Devices("NONE\r\n").Count != 0)
            problems.Add("power: the devices allowed to wake the PC read wrong");
        string requests = "DISPLAY:\r\nNone.\r\n\r\nSYSTEM:\r\n[DRIVER] Realtek High Definition Audio (HDAUDIO\\FUNC_01)\r\nAn audio stream is currently in use.\r\n\r\nEXECUTION:\r\n[PROCESS] \\Device\\HarddiskVolume3\\Program Files\\PlayHub\\PlayHubLauncher.exe\r\nDownloading\r\n[PROCESS] \\Device\\HarddiskVolume3\\x\\bad name;.exe\r\n";
        if (!RequestApps(requests).SequenceEqual(["PlayHubLauncher.exe"])) problems.Add($"power: the apps keeping the PC awake read as {string.Join(", ", RequestApps(requests))}");
        if (!OverrideApps("[SERVICE]\r\n\r\n[PROCESS]\r\nPlayHubLauncher.exe DISPLAY SYSTEM AWAYMODE\r\n\r\n[DRIVER]\r\nRealtek SYSTEM\r\n").SequenceEqual(["PlayHubLauncher.exe"])) problems.Add("power: the apps Windows ignores read wrong");
        var wake = WakeEntry(1_795_000_000_000, new Dictionary<string, string> { ["WakeSourceText"] = "Device -Intel(R) Ethernet\nController", ["SleepTime"] = "2026-12-21T01:00:00.0000000Z" });
        if (wake?["source"]?.ToString() != "Device -Intel(R) EthernetController" || wake["slept"] == null || WakeEntry(1, new Dictionary<string, string>()) != null) problems.Add("power: a wake event read wrong");
        // As Windows writes it when it doesn't know the source: an empty text beside the times, with nine decimals.
        var nameless = WakeEntry(1_795_000_000_000, new Dictionary<string, string> { ["SleepTime"] = "2026-12-21T01:00:00.123456700Z", ["WakeSourceType"] = "0", ["WakeSourceText"] = "" });
        if (nameless?["source"]?.ToString() != "" || nameless["slept"]?.GetValue<long>() != DateTimeOffset.Parse("2026-12-21T01:00:00.123Z", System.Globalization.CultureInfo.InvariantCulture).ToUnixTimeMilliseconds()) problems.Add("power: a wake Windows named no source for was lost");
        // The real read on this PC: every part may be missing on a runner, but it must answer and its wakes must be a list.
        try
        {
            var read = Read();
            if (read["requests"] is JsonNode r && !r.ToString().Contains("SYSTEM", StringComparison.Ordinal)) problems.Add("power: /requests didn't list its sections");
            if (read["wakes"] is not null and not JsonArray) problems.Add("power: the wake events aren't a list");
        }
        catch (Exception e) { problems.Add($"power: the read hit a problem: {e.Message}"); }
        problems.AddRange(WakeStep.SelfChecks());
        problems.AddRange(RestartToRecoveryStep.SelfChecks());
        return problems;
    }
}

/// A device stopped from waking the PC or let again, or an app's requests to keep it awake ignored or heeded again.
sealed class WakeStep : INativeStep
{
    public const string OpName = "wake";
    public string Name => OpName;
    public bool Admin => true;

    const string NeedsAdmin = "Changing what wakes the PC needs admin rights, and Rig's helper is running without them. Restart Rig and choose Yes when Windows asks, then try again. Nothing changed.";
    static readonly Regex Device = new(@"^[\x20-\x7e]{1,200}\z");
    static readonly Regex DeviceBad = new("[\"`$%^|<>]");
    static readonly Regex Exe = new(@"^[A-Za-z0-9 ._()+-]{1,96}\.exe\z", RegexOptions.IgnoreCase);

    static string? Text(JsonObject op, string key) => op[key] is JsonValue v && v.TryGetValue(out string? s) ? s.Trim() : null;
    static bool? Allow(JsonObject op) => op["allow"] is JsonValue v && v.TryGetValue(out bool b) ? b : null;

    /// The op as Rig keeps it, its tier and why. The same as wakeRule in packages/core/src/sleepWake.ts.
    public NativeCheck Check(JsonObject op)
    {
        bool allow = Allow(op) ?? throw new RigException("A wake step needs allow: true or false.");
        string? device = Text(op, "device"), app = Text(op, "app");
        if ((device == null) == (app == null)) throw new RigException("A wake step needs a device or an app, not both.");
        if (!Native.IsAdmin()) throw new RigException(NeedsAdmin);
        if (device != null)
        {
            if (!Device.IsMatch(device) || DeviceBad.IsMatch(device)) throw new RigException("device must be the device's name as powercfg /devicequery wake_armed prints it.");
            var able = Power.Devices(Power.Powercfg("/devicequery", "wake_programmable").Out);
            if (!able.Contains(device, StringComparer.Ordinal)) throw new RigException($"Windows doesn't list \"{device}\" as a device that can wake this PC. Look again.");
            return new NativeCheck(new JsonObject { ["name"] = OpName, ["device"] = device, ["allow"] = allow }, 1, ["Only changes whether this one device may wake the PC. Undo lets it again."], []);
        }
        if (!Exe.IsMatch(app!) || app!.StartsWith('.')) throw new RigException("app must be the app's file name, like steam.exe, as powercfg /requests prints it.");
        var known = Power.RequestApps(Power.Powercfg("/requests").Out).Concat(Power.OverrideApps(Power.Powercfg("/requestsoverride").Out));
        if (!known.Contains(app, StringComparer.OrdinalIgnoreCase)) throw new RigException($"Windows doesn't list {app} as keeping this PC awake now. If it closed, there's nothing to stop.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["app"] = app, ["allow"] = allow }, 2,
            ["Windows ignores this app's requests to stay awake, so the PC sleeps on time even while it runs. A video or download in it may stop when the PC sleeps. Undo takes the override off."], []);
    }

    static bool Armed(string device) => Power.Devices(Power.Powercfg("/devicequery", "wake_armed").Out).Contains(device, StringComparer.Ordinal);
    static bool IgnoredNow(string app) => Power.OverrideApps(Power.Powercfg("/requestsoverride").Out).Contains(app, StringComparer.OrdinalIgnoreCase);

    public string Preview(JsonObject op)
    {
        if (Text(op, "device") is string d) return $"{d}: {(Armed(d) ? "can" : "can't")} wake this PC";
        string app = Text(op, "app")!;
        return IgnoredNow(app) ? $"{app}: Windows ignores it" : $"{app}: can keep this PC awake";
    }

    static void Set(JsonObject op, bool allow)
    {
        int code;
        string said;
        if (Text(op, "device") is string d) (code, said) = Power.Powercfg(allow ? "/deviceenablewake" : "/devicedisablewake", d);
        else
        {
            string app = Text(op, "app")!;
            (code, said) = allow ? Power.Powercfg("/requestsoverride", "PROCESS", app) : Power.Powercfg(["/requestsoverride", "PROCESS", app, .. Power.Ignored]);
        }
        if (code != 0) throw new RigException($"Windows' powercfg didn't make the change{(string.IsNullOrWhiteSpace(said) ? "" : $": {said.Trim().Split('\n')[0].Trim()}")}. Nothing changed.");
    }

    public JsonObject Apply(JsonObject op)
    {
        bool allow = Allow(op)!.Value;
        // How it was, so Undo sets that back rather than the opposite of this op.
        bool was = Text(op, "device") is string d ? Armed(d) : !IgnoredNow(Text(op, "app")!);
        Set(op, allow);
        return new JsonObject { ["was"] = was };
    }

    public string? Verify(JsonObject op)
    {
        bool allow = Allow(op)!.Value;
        if (Text(op, "device") is string d) return Armed(d) == allow ? null : $"Windows still lists {d} as {(allow ? "not able" : "able")} to wake this PC.";
        string app = Text(op, "app")!;
        return IgnoredNow(app) == !allow ? null : allow ? $"Windows still ignores {app}." : $"Windows doesn't list {app} as ignored.";
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        if (back["was"] is not JsonValue v || !v.TryGetValue(out bool was)) throw new RigException("Rig has no note of how it was.");
        Set(op, was);
    }

    // ----- Self-test, with a stand-in for powercfg: nothing on the runner changes -----

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var armed = new HashSet<string> { "Intel(R) Ethernet Controller I225-V", "HID Keyboard Device" };
        var ignored = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var ran = new List<string>();
        Power.TestOnlyPowercfg = args =>
        {
            ran.Add(string.Join(" ", args));
            return args switch
            {
                ["/devicequery", "wake_programmable"] => (0, "Intel(R) Ethernet Controller I225-V\r\nHID Keyboard Device\r\nHID-compliant mouse\r\n"),
                ["/devicequery", "wake_armed"] => (0, armed.Count == 0 ? "NONE\r\n" : string.Join("\r\n", armed)),
                ["/devicedisablewake", var d] => (armed.Remove(d) ? 0 : 0, ""),
                ["/deviceenablewake", var d] => (armed.Add(d) ? 0 : 0, ""),
                ["/requests"] => (0, "EXECUTION:\r\n[PROCESS] \\Device\\HarddiskVolume3\\Program Files\\PlayHub\\PlayHubLauncher.exe\r\nDownloading\r\n"),
                ["/requestsoverride"] => (0, $"[SERVICE]\r\n\r\n[PROCESS]\r\n{string.Join("\r\n", ignored.Select(a => $"{a} DISPLAY SYSTEM AWAYMODE"))}\r\n\r\n[DRIVER]\r\n"),
                ["/requestsoverride", "PROCESS", var a] => (ignored.Remove(a) ? 0 : 0, ""),
                ["/requestsoverride", "PROCESS", var a, "DISPLAY", "SYSTEM", "AWAYMODE"] => (ignored.Add(a) ? 0 : 0, ""),
                _ => (1, "Invalid Parameters"),
            };
        };
        try
        {
            var step = new WakeStep();
            if (!Native.IsAdmin()) { problems.Add("wake: the self-test needs admin rights"); return problems; }
            var dev = step.Check(new JsonObject { ["name"] = OpName, ["device"] = "Intel(R) Ethernet Controller I225-V", ["allow"] = false, ["script"] = "x" });
            if (dev.Op.Count != 3 || dev.Op["script"] != null || dev.Tier != 1) problems.Add("wake: a device step kept more than its name and allow, or isn't tier 1");
            if (step.Preview(dev.Op) != "Intel(R) Ethernet Controller I225-V: can wake this PC") problems.Add($"wake: a device read as \"{step.Preview(dev.Op)}\"");
            var back = step.Apply(dev.Op);
            if (armed.Contains("Intel(R) Ethernet Controller I225-V") || step.Verify(dev.Op) != null || step.Preview(dev.Op) != "Intel(R) Ethernet Controller I225-V: can't wake this PC") problems.Add("wake: stopping a device waking the PC didn't hold");
            step.Undo(dev.Op, back);
            if (!armed.Contains("Intel(R) Ethernet Controller I225-V")) problems.Add("wake: undo didn't let the device wake the PC again");
            var app = step.Check(new JsonObject { ["name"] = OpName, ["app"] = "PlayHubLauncher.exe", ["allow"] = false });
            if (app.Tier != 2) problems.Add("wake: an app step isn't tier 2");
            var appBack = step.Apply(app.Op);
            if (!ignored.Contains("PlayHubLauncher.exe") || step.Preview(app.Op) != "PlayHubLauncher.exe: Windows ignores it" || step.Verify(app.Op) != null) problems.Add("wake: ignoring an app didn't hold");
            if (!ran.Contains("/requestsoverride PROCESS PlayHubLauncher.exe DISPLAY SYSTEM AWAYMODE")) problems.Add("wake: the override wasn't the three request types");
            step.Undo(app.Op, appBack);
            if (ignored.Count != 0) problems.Add("wake: undo didn't take the app's override off");
            foreach (var bad in new JsonObject[]
            {
                new() { ["name"] = OpName, ["device"] = "Some Other Device", ["allow"] = false },
                new() { ["name"] = OpName, ["device"] = "x\" & del", ["allow"] = false },
                new() { ["name"] = OpName, ["app"] = "notepad.exe", ["allow"] = false },
                new() { ["name"] = OpName, ["app"] = "..\\cmd.exe", ["allow"] = false },
                new() { ["name"] = OpName, ["app"] = "a.exe", ["device"] = "b", ["allow"] = false },
                new() { ["name"] = OpName, ["device"] = "HID Keyboard Device" },
            })
            {
                try { step.Check(bad); problems.Add($"wake: took {bad.ToJsonString()}"); } catch (RigException) { }
            }
        }
        catch (Exception e) { problems.Add($"wake self-test hit a problem: {e.Message}"); }
        finally { Power.TestOnlyPowercfg = null; }
        return problems;
    }
}

/// Restarts this PC in a minute into Windows' recovery options: System32's shutdown.exe /r /o /t 60, by its full path. It
/// takes nothing from the op but its name, and the app offers it from a button it draws itself on the Safety tab.
sealed class RestartToRecoveryStep : INativeStep
{
    public const string OpName = "restartToRecovery", Seconds = "60";
    public string Name => OpName;
    public bool Admin => true;

    /// Why Rig won't restart into recovery options while drive encryption is on or not known; null when it is off.
    public static string? Sealed(string enc)
    {
        if (enc == "off") return null;
        string drive = Firmware.SystemDrive();
        string state = enc == "on" ? $"Drive encryption (BitLocker or device encryption) is on for drive {drive}" : $"Rig couldn't tell whether drive encryption (BitLocker or device encryption) is on for drive {drive}";
        return $"{state}, so Rig won't restart into recovery options: the recovery tools can ask for the BitLocker recovery key. First make sure your recovery key is saved (Rig's Safety tab shows whether it's in your Microsoft account), then hold Shift while you choose Restart in the Start menu.";
    }

    public NativeCheck Check(JsonObject op)
    {
        if (!Native.IsAdmin()) throw new RigException("Restarting into recovery options needs admin rights, and Rig's helper is running without them. Restart Rig and choose Yes when Windows asks, then try again. Nothing changed.");
        if (Sealed(Firmware.Encryption()) is string no) throw new RigException(no);
        return new NativeCheck(new JsonObject { ["name"] = OpName }, 3, ["Restarts this PC in one minute into Windows' recovery options: Startup Repair, System Restore, Safe Mode and more. Save your work first; Cancel stops it."], []);
    }

    /// "Enabled", "Disabled" or null, from reagentc /info.
    public static string? RecoveryTools(string said)
    {
        var m = Regex.Match(said, @"Windows RE status:\s*(Enabled|Disabled)", RegexOptions.IgnoreCase);
        return m.Success ? char.ToUpperInvariant(m.Groups[1].Value[0]) + m.Groups[1].Value[1..].ToLowerInvariant() : null;
    }

    public string Preview(JsonObject op)
    {
        string? tools;
        try { tools = RecoveryTools(BootDisk.Run("reagentc.exe", "/info").Out); }
        catch (RigException) { tools = null; }
        if (tools == "Disabled") throw new RigException("Windows' recovery tools are turned off on this PC, so a restart would only start Windows again. Nothing changed.");
        string line = tools == "Enabled" ? "Windows' recovery tools are on, so recovery options can open at the next restart." : "Rig couldn't tell whether Windows' recovery tools are on. If they're off, the PC just starts Windows again.";
        return $"{line}\n{Firmware.EncryptionLine(Firmware.Encryption())}";
    }

    public JsonObject Apply(JsonObject op)
    {
        int code = Firmware.Shutdown("/r", "/o", "/t", Seconds);
        if (code == 1190) throw new RigException("A restart or shut down is already waiting on this PC. Nothing new was set.");
        if (code != 0) throw new RigException($"Windows didn't set up the restart (code {code}).");
        return new JsonObject();
    }

    public string? Verify(JsonObject op) => null;

    public void Undo(JsonObject op, JsonObject back)
    {
        int code = Firmware.Shutdown("/a");
        // 1116: no restart is waiting, because it already happened or was stopped.
        if (code != 0 && code != 1116) throw new RigException($"Windows didn't stop the restart (code {code}).");
    }

    // ----- Self-test, with stand-ins: the runner never restarts -----

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var ran = new List<string>();
        var shutdownWas = Firmware.TestOnlyShutdown;
        var encWas = Firmware.TestOnlyEncryption;
        var runWas = BootDisk.TestOnlyRun;
        Firmware.TestOnlyShutdown = args => { ran.Add(string.Join(" ", args)); return 0; };
        BootDisk.TestOnlyRun = (exe, args) => exe == "reagentc.exe" ? (0, "Windows Recovery Environment (Windows RE) and system reset configuration\r\nInformation:\r\n\r\n    Windows RE status:         Enabled\r\n") : (1, "");
        try
        {
            var step = new RestartToRecoveryStep();
            if (!Native.IsAdmin()) { problems.Add("restartToRecovery: the self-test needs admin rights"); return problems; }
            Firmware.TestOnlyEncryption = "on";
            try { step.Check(new JsonObject { ["name"] = OpName }); problems.Add("restartToRecovery: didn't refuse with drive encryption on"); }
            catch (RigException e) { if (!e.Message.Contains("recovery key", StringComparison.Ordinal)) problems.Add($"restartToRecovery: its refusal said \"{e.Message}\""); }
            Firmware.TestOnlyEncryption = "off";
            var kept = step.Check(new JsonObject { ["name"] = OpName, ["when"] = "now" });
            if (kept.Op.Count != 1 || kept.Tier != 3) problems.Add("restartToRecovery: kept more than its name, or isn't tier 3");
            if (!step.Preview(kept.Op).StartsWith("Windows' recovery tools are on", StringComparison.Ordinal)) problems.Add("restartToRecovery: didn't read the recovery tools as on");
            step.Apply(kept.Op);
            step.Undo(kept.Op, []);
            if (!ran.SequenceEqual(["/r /o /t 60", "/a"])) problems.Add($"restartToRecovery ran shutdown as: {string.Join("; ", ran)}");
            BootDisk.TestOnlyRun = (exe, args) => (0, "    Windows RE status:         Disabled\r\n");
            try { step.Preview(kept.Op); problems.Add("restartToRecovery: didn't refuse with the recovery tools off"); } catch (RigException) { }
            if (RecoveryTools("Windows RE status:   enabled") != "Enabled" || RecoveryTools("Statut de Windows RE : Activé") != null) problems.Add("restartToRecovery: reagentc's status read wrong");
        }
        catch (Exception e) { problems.Add($"restartToRecovery self-test hit a problem: {e.Message}"); }
        finally { Firmware.TestOnlyShutdown = shutdownWas; Firmware.TestOnlyEncryption = encWas; BootDisk.TestOnlyRun = runWas; }
        return problems;
    }
}
