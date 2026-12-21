// Backups: File History's own state read through Windows' FhConfigMgr, the system images Windows Backup and Restore left
// on a drive, and the native ops `fileHistory` and `openWindowsBackup` (packages/core/src/backups.ts).
//
// File History is set up per Windows account, so it is read and changed as the person: the safety read asks FhConfigMgr
// only when the helper runs as the same account as the app, and the op runs in the worker with the person's own sign-in.
// Turning it on is FhConfigMgr's documented sequence: load the configuration (or make the default one), have Windows
// check the drive (ValidateTarget), set it as the target, turn backup on, save, and tell the File History service to
// read it again. Undo turns backup off and saves; the copies on the drive stay. wbadmin stays on the never list: a system
// image is only found by its WindowsImageBackup folder at the top of a drive.
//
// `openWindowsBackup` opens Settings at its backup page (ms-settings:backup) through the shell, as the person, and
// changes nothing.

using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

[ComImport, Guid("6A5FEA5B-BF8F-4EE5-B8C3-44D8A0D7331C"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IFhConfigMgr
{
    void LoadConfiguration();
    void CreateDefaultConfiguration([MarshalAs(UnmanagedType.Bool)] bool overwriteIfExists);
    void SaveConfiguration();
    void AddRemoveExcludeRule([MarshalAs(UnmanagedType.Bool)] bool add, int category, [MarshalAs(UnmanagedType.BStr)] string item);
    void GetIncludeExcludeRules([MarshalAs(UnmanagedType.Bool)] bool include, int category, out IntPtr iterator);
    void GetLocalPolicy(int type, out ulong value);
    void SetLocalPolicy(int type, ulong value);
    void GetBackupStatus(out int status);
    void SetBackupStatus(int status);
    void GetDefaultTarget(out IFhTarget target);
    void ValidateTarget([MarshalAs(UnmanagedType.BStr)] string url, out int result);
    void ProvisionAndSetNewTarget([MarshalAs(UnmanagedType.BStr)] string url, [MarshalAs(UnmanagedType.BStr)] string name);
    void ChangeDefaultTargetRecommendation([MarshalAs(UnmanagedType.Bool)] bool recommend);
    void QueryProtectionStatus(out uint state, [MarshalAs(UnmanagedType.BStr)] out string protectedUntil);
}

[ComImport, Guid("D87965FD-2BAD-4657-BD3B-9567EB300CED"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IFhTarget
{
    void GetStringProperty(int type, [MarshalAs(UnmanagedType.BStr)] out string value);
    void GetNumericalProperty(int type, out ulong value);
}

/// What the code needs of File History, so the self-test can stand in for Windows' own on a runner that has none.
interface IFileHistory
{
    /// on, off, policy or none, and the target's address and name.
    (string State, string? Target, string? Name) Read();
    /// Windows' verdict on a drive as a target: FH_DEVICE_VALIDATION_RESULT.
    int Validate(string url);
    void TurnOn(string url, string name);
    void TurnOff();
}

/// Windows' own File History, through FhConfigMgr.
sealed class WindowsFileHistory : IFileHistory
{
    static readonly Guid Clsid = new("ED43BB3C-09E9-498A-9DF6-2177244C6DB4");
    const int Disabled = 0, DisabledByPolicy = 1, Enabled = 2;
    const int TargetName = 0, TargetUrl = 1;
    // FhConfigMgr's "no configuration yet" (FHCFG_E_NO_VALID_CONFIGURATION_LOADED) and "never made" (FHCFG_E_CONFIG_FILE_NOT_FOUND).
    const int NoConfig = unchecked((int)0x80040303), NoFile = unchecked((int)0x80040301);

    static IFhConfigMgr Open()
    {
        var type = Type.GetTypeFromCLSID(Clsid, throwOnError: false) ?? throw new RigException("File History isn't on this edition of Windows.");
        try { return (IFhConfigMgr)Activator.CreateInstance(type)!; }
        catch (COMException) { throw new RigException("File History isn't on this edition of Windows."); }
    }

    /// The configuration loaded, or false when this account has never set File History up.
    static bool Load(IFhConfigMgr m)
    {
        try { m.LoadConfiguration(); return true; }
        catch (COMException e) when (e.HResult is NoConfig or NoFile) { return false; }
    }

    public (string State, string? Target, string? Name) Read()
    {
        var m = Open();
        try
        {
            if (!Load(m)) return ("none", null, null);
            m.GetBackupStatus(out int status);
            string? url = null, name = null;
            try
            {
                m.GetDefaultTarget(out var t);
                try { t.GetStringProperty(TargetUrl, out url); t.GetStringProperty(TargetName, out name); }
                finally { Marshal.ReleaseComObject(t); }
            }
            catch (COMException) { }
            return (status == Enabled ? "on" : status == DisabledByPolicy ? "policy" : "off", url, name);
        }
        finally { Marshal.ReleaseComObject(m); }
    }

    public int Validate(string url)
    {
        var m = Open();
        try
        {
            if (!Load(m)) m.CreateDefaultConfiguration(false);
            m.ValidateTarget(url, out int r);
            return r;
        }
        finally { Marshal.ReleaseComObject(m); }
    }

    public void TurnOn(string url, string name)
    {
        var m = Open();
        try
        {
            if (!Load(m)) m.CreateDefaultConfiguration(false);
            m.ProvisionAndSetNewTarget(url, name);
            m.SetBackupStatus(Enabled);
            m.SaveConfiguration();
        }
        finally { Marshal.ReleaseComObject(m); }
        Reload();
    }

    public void TurnOff()
    {
        var m = Open();
        try
        {
            if (!Load(m)) return;
            m.SetBackupStatus(Disabled);
            m.SaveConfiguration();
        }
        finally { Marshal.ReleaseComObject(m); }
        Reload();
    }

    [DllImport("fhsvcctl.dll")] static extern int FhServiceOpenPipe([MarshalAs(UnmanagedType.Bool)] bool startServiceIfStopped, out IntPtr pipe);
    [DllImport("fhsvcctl.dll")] static extern int FhServiceReloadConfiguration(IntPtr pipe);
    [DllImport("fhsvcctl.dll")] static extern int FhServiceClosePipe(IntPtr pipe);

    /// Tells the File History service to read the configuration again, as Microsoft's sample does after saving it.
    static void Reload()
    {
        try
        {
            if (FhServiceOpenPipe(true, out var pipe) != 0) return;
            try { FhServiceReloadConfiguration(pipe); } finally { FhServiceClosePipe(pipe); }
        }
        catch (Exception e) when (e is DllNotFoundException or EntryPointNotFoundException) { }
    }
}

public static class Backup
{
    internal static IFileHistory? TestOnlyFileHistory { get; set; }
    static IFileHistory FileHistory => TestOnlyFileHistory ?? new WindowsFileHistory();

    /// File History as the safety read reports it, or null when it can't be read as the person (another account typed the
    /// admin password, or Windows has no File History).
    public static object? FileHistoryFacts(string? owner)
    {
        try
        {
            using var me = WindowsIdentity.GetCurrent();
            if (owner != null && !string.Equals(me.User?.Value, owner, StringComparison.OrdinalIgnoreCase)) return null;
            var (state, target, name) = FileHistory.Read();
            return new { state, target = Clip(target), targetName = Clip(name) };
        }
        catch (Exception e) when (e is RigException or COMException or InvalidCastException or UnauthorizedAccessException) { return null; }
    }

    static string? Clip(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        var t = new string(s.Where(c => !char.IsControl(c)).ToArray()).Trim();
        return t.Length > 120 ? t[..120] : t;
    }

    /// System images Windows Backup and Restore made: a WindowsImageBackup folder at the top of a fixed or removable drive,
    /// with the newest "Backup …" folder's time. Only folder names and times are read; nothing in them is opened.
    public static List<object> Images()
    {
        var found = new List<object>();
        foreach (var d in DriveInfo.GetDrives())
        {
            try
            {
                if (d.DriveType is not (DriveType.Fixed or DriveType.Removable) || !d.IsReady) continue;
                var root = Path.Combine(d.RootDirectory.FullName, "WindowsImageBackup");
                if (!Directory.Exists(root)) continue;
                DateTime newest = DateTime.MinValue;
                foreach (var pc in Directory.EnumerateDirectories(root).Take(20))
                    foreach (var b in Directory.EnumerateDirectories(pc, "Backup *").Take(50))
                        newest = new[] { newest, Directory.GetLastWriteTimeUtc(b) }.Max();
                if (newest == DateTime.MinValue) newest = Directory.GetLastWriteTimeUtc(root);
                found.Add(new { drive = d.Name[..2].ToUpperInvariant(), at = new DateTimeOffset(newest, TimeSpan.Zero).ToUnixTimeMilliseconds() });
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        return found;
    }

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        try
        {
            var images = Images();
            if (images.Count > 26) problems.Add("backup: more system images than drives");
        }
        catch (Exception e) { problems.Add($"backup: looking for system images hit a problem: {e.Message}"); }
        // On the runner, Windows' own File History either answers or says it isn't there; either way nothing throws.
        try { _ = FileHistoryFacts(null); } catch (Exception e) { problems.Add($"backup: reading File History threw: {e.Message}"); }
        problems.AddRange(FileHistoryStep.SelfChecks());
        return problems;
    }
}

/// Turns on File History to one drive, as the person.
sealed class FileHistoryStep : INativeStep
{
    public const string OpName = "fileHistory";
    public string Name => OpName;

    const int ValidTarget = 6, CurrentDefault = 3;

    static string Drive(JsonObject op)
    {
        string d = op["drive"] is JsonValue v && v.TryGetValue(out string? s) ? s.Trim().TrimEnd('\\').TrimEnd(':').ToUpperInvariant() : "";
        return Regex.IsMatch(d, @"^[A-Z]\z") ? d : throw new RigException("A File History step needs drive: the letter of the drive to copy to, like E.");
    }

    public NativeCheck Check(JsonObject op)
    {
        string d = Drive(op);
        string system = (Environment.GetEnvironmentVariable("SystemDrive") ?? "C:").TrimEnd(':', '\\').ToUpperInvariant();
        if (d == system) throw new RigException($"File History can't copy to {d}:, the drive Windows is on: a copy there goes when the drive does. Pick another drive.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["drive"] = d }, 1, ["Copies the folders in your user folder to that drive every hour and keeps older versions. Your files don't change. Undo turns File History off; the copies stay on the drive."], []);
    }

    static string Line(IFileHistory fh)
    {
        var (state, target, name) = fh.Read();
        return state switch
        {
            "on" => $"File History: on, to {target}{(string.IsNullOrWhiteSpace(name) ? "" : $" ({name})")}",
            "policy" => "File History: turned off by your organization",
            "none" => "File History: never set up",
            _ => "File History: off",
        };
    }

    static IFileHistory Fh => Backup.TestOnlyFileHistory ?? new WindowsFileHistory();
    /// The self-test's stand-in for the drive's own facts: whether it's there, its name and free space.
    internal static Func<string, (bool Ready, string Label, long Free)>? TestOnlyDrive { get; set; }

    static (bool Ready, string Label, long Free) DriveFacts(string d)
    {
        if (TestOnlyDrive != null) return TestOnlyDrive(d);
        try
        {
            var info = new DriveInfo(d);
            return info.IsReady && info.DriveType is DriveType.Fixed or DriveType.Removable ? (true, info.VolumeLabel, info.AvailableFreeSpace) : (false, "", 0);
        }
        catch (Exception e) when (e is IOException or ArgumentException or UnauthorizedAccessException) { return (false, "", 0); }
    }

    /// File History now, then the drive: "D:\ (Games): Windows can copy to it, 1,914 GB free".
    public string Preview(JsonObject op)
    {
        string d = Drive(op);
        var fh = Fh;
        string line = Line(fh);
        if (line.EndsWith("organization", StringComparison.Ordinal)) throw new RigException("Your organization turned File History off on this PC, so Rig can't turn it on. Nothing changed.");
        var (ready, label, free) = DriveFacts(d);
        if (!ready) throw new RigException($"Windows doesn't show a drive {d}: now. Plug it in, then look again.");
        int verdict = fh.Validate($"{d}:\\");
        if (verdict is not (ValidTarget or CurrentDefault)) throw new RigException(Refused(verdict, d));
        string name = string.IsNullOrWhiteSpace(label) ? "" : $" ({label.Trim()})";
        return $"{line}\n{d}:\\{name}: Windows can copy to it, {free / (1L << 30):N0} GB free";
    }

    /// Windows' own reason a drive can't take File History, in plain words.
    public static string Refused(int verdict, string d) => verdict switch
    {
        0 => $"Windows says File History can't write to {d}:. Nothing changed.",
        1 => $"Windows says {d}: isn't a kind of drive File History can use. Pick another drive.",
        2 => $"{d}: is read-only, so File History can't copy to it. Nothing changed.",
        4 => $"{d}: already holds File History's copies from another setup. Open File History in Windows to use it again.",
        5 => $"{d}: is inside one of the folders File History would copy. Pick another drive.",
        _ => $"Windows didn't say {d}: can take File History. Nothing changed.",
    };

    public JsonObject Apply(JsonObject op)
    {
        string d = Drive(op);
        var fh = Fh;
        var (state, target, _) = fh.Read();
        if (state == "policy") throw new RigException("Your organization turned File History off on this PC, so Rig can't turn it on. Nothing changed.");
        var (_, label, _) = DriveFacts(d);
        fh.TurnOn($"{d}:\\", string.IsNullOrWhiteSpace(label) ? $"{d}:" : label.Trim());
        return new JsonObject { ["was"] = state, ["target"] = target };
    }

    public string? Verify(JsonObject op)
    {
        string d = Drive(op);
        var (state, target, _) = Fh.Read();
        return state == "on" && (target ?? "").StartsWith($"{d}:", StringComparison.OrdinalIgnoreCase) ? null : $"File History reads as {state}{(target != null ? $", to {target}" : "")}.";
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        var fh = Fh;
        // On before, to another drive: put that drive back. Otherwise, off.
        if (back["was"]?.ToString() == "on" && back["target"]?.ToString() is string t && t.Length is > 1 and < 260) fh.TurnOn(t, t);
        else fh.TurnOff();
    }

    // ----- Self-test, with a stand-in for Windows' File History -----

    sealed class StandIn : IFileHistory
    {
        public string State = "none";
        public string? Target;
        public (string State, string? Target, string? Name) Read() => (State, Target, Target == null ? null : "Games");
        public int Validate(string url) => url.StartsWith("D:", StringComparison.Ordinal) ? 6 : 1;
        public void TurnOn(string url, string name) { State = "on"; Target = url; }
        public void TurnOff() => State = "off";
    }

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var fh = new StandIn();
        Backup.TestOnlyFileHistory = fh;
        TestOnlyDrive = d => d == "D" ? (true, "Games", 1914L << 30) : (false, "", 0);
        try
        {
            var step = new FileHistoryStep();
            var kept = step.Check(new JsonObject { ["name"] = OpName, ["drive"] = "d:", ["folders"] = "C:\\" });
            if (kept.Op.Count != 2 || kept.Op["drive"]?.ToString() != "D" || kept.Tier != 1) problems.Add("fileHistory: kept more than the drive letter, or isn't tier 1");
            string system = (Environment.GetEnvironmentVariable("SystemDrive") ?? "C:").TrimEnd(':', '\\').ToUpperInvariant();
            try { step.Check(new JsonObject { ["name"] = OpName, ["drive"] = system }); problems.Add("fileHistory: took the drive Windows is on"); } catch (RigException) { }
            try { step.Check(new JsonObject { ["name"] = OpName, ["drive"] = "\\\\server\\share" }); problems.Add("fileHistory: took a network place"); } catch (RigException) { }
            string before = step.Preview(kept.Op);
            if (before != "File History: never set up\nD:\\ (Games): Windows can copy to it, 1,914 GB free") problems.Add($"fileHistory: read as \"{before}\"");
            var back = step.Apply(kept.Op);
            if (step.Verify(kept.Op) != null || !step.Preview(kept.Op).StartsWith("File History: on, to D:\\ (Games)", StringComparison.Ordinal)) problems.Add("fileHistory: turning it on didn't hold");
            step.Undo(kept.Op, back);
            if (fh.State != "off") problems.Add("fileHistory: undo didn't turn it off");
            try { step.Preview(new JsonObject { ["name"] = OpName, ["drive"] = "Q" }); problems.Add("fileHistory: read a drive that isn't there"); } catch (RigException) { }
            fh.State = "policy";
            try { step.Preview(kept.Op); problems.Add("fileHistory: didn't refuse when the organization turned it off"); } catch (RigException) { }
            if (!Refused(5, "D").Contains("Pick another drive", StringComparison.Ordinal)) problems.Add("fileHistory: Windows' verdicts read wrong");
        }
        catch (Exception e) { problems.Add($"fileHistory self-test hit a problem: {e.Message}"); }
        finally { Backup.TestOnlyFileHistory = null; TestOnlyDrive = null; }
        return problems;
    }
}

/// Opens Settings at Windows Backup, as the person. Nothing changes until they choose there.
sealed class OpenWindowsBackupStep : INativeStep
{
    public const string OpName = "openWindowsBackup";
    public string Name => OpName;

    public NativeCheck Check(JsonObject op) => new(new JsonObject { ["name"] = OpName }, 1, ["Only opens Settings at Windows Backup. Nothing changes until you choose there."], []);

    static bool Open()
    {
        var running = Process.GetProcessesByName("SystemSettings");
        foreach (var p in running) p.Dispose();
        return running.Length > 0;
    }

    public string Preview(JsonObject op) => Open() ? "Windows Backup is open" : "Windows Backup isn't open";

    public JsonObject Apply(JsonObject op)
    {
        try { using var started = Process.Start(new ProcessStartInfo("ms-settings:backup") { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception e) { throw new RigException($"Windows couldn't open Settings: {e.Message.TrimEnd('.')}."); }
        return new JsonObject();
    }

    public string? Verify(JsonObject op) => null;

    public void Undo(JsonObject op, JsonObject back) => throw new RigException("There's nothing to undo: Rig only opened Settings. Close it to leave everything as it is.");
}
