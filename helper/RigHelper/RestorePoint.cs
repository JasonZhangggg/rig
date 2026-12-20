// Restore points from the Safety tab (packages/core/src/restorePoints.ts):
//
// The native op `restorePoint` is Rig's own code calling Windows' SystemRestore class (root\default), which only admins
// may use, so it runs in the helper after Windows' permission prompt, like the firmware ops. It takes nothing from the op
// but which of two things:
//   make    CreateRestorePoint, named "Rig: made from the Safety tab". It changes no setting, so it's tier 1 and has no
//           undo; Windows deletes the oldest restore points by itself when their space runs out. Windows quietly skips a
//           new one made within its wait after the last (a day, unless SystemRestorePointCreationFrequency says
//           otherwise), so the check refuses it then and says when it can be made, and Apply checks a new one appeared.
//   turnOn  Enable, for the drive Windows is on. Rig doesn't turn System Protection off again (Disable-ComputerRestore is
//           on its never list, since it deletes every restore point), so there is no undo and the card says how the
//           person can do it themselves.
//
// The native op `openSystemRestore` starts Windows' own System Restore window, %SystemRoot%\System32\rstrui.exe, by
// its full path and nothing else. It runs in the worker, as the person, so Windows' own permission prompt asks before the
// window opens; Rig gives it no arguments and never presses anything in it. Rig never rolls the PC back itself.

using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Management;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace Rig.Helper;

sealed class RestorePointStep : INativeStep
{
    public const string OpName = "restorePoint";
    /// What a restore point made from the Safety tab is called: MADE_NOW_NAME in restorePoints.ts.
    public const string MadeName = "Rig: made from the Safety tab";
    const string Scope = @"root\default";
    const string SrKey = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore";

    /// Each action's tier and why, the same as restorePointRule in packages/core/src/restorePoints.ts.
    static readonly Dictionary<string, (int Tier, string Why)> Actions = new()
    {
        ["make"] = (1, "Changes no setting: it only adds a restore point. When their space is full, Windows deletes the oldest one to make room."),
        ["turnOn"] = (2, "Turns a protection on. It uses some of the drive's space for restore points, which Windows keeps within its limit."),
    };

    public const string NeedsAdmin = "Restore points need admin rights, and Rig's helper is running without them. Restart Rig and choose Yes when Windows asks, then try again. Nothing changed.";
    public const string NothingToUndo = "There's nothing to undo: making a restore point changes no setting. Windows deletes old ones by itself as their space runs out.";
    public const string NoTurnOff = "Rig doesn't turn System Protection off: that deletes every restore point. You can turn it off yourself in System Protection.";

    public string Name => OpName;
    public bool Admin => true;

    static string Text(JsonObject op, string key) => op[key] is JsonValue v && v.TryGetValue(out string? s) ? s : "";

    /// The drive Windows is on, as "C:".
    internal static string SystemDrive()
    {
        string d = (Environment.GetEnvironmentVariable("SystemDrive") ?? "C:").TrimEnd('\\').ToUpperInvariant();
        return d.Length == 2 && d[1] == ':' && char.IsAsciiLetterUpper(d[0]) ? d : "C:";
    }

    /// Whether System Protection is on for the drive Windows is on, by its own list of the drives it protects, or by its
    /// switch for the whole PC when the list isn't there.
    internal static bool ProtectionOn()
    {
        using var clients = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\SPP\Clients");
        if (clients?.GetValue("{09F7EDC5-294E-4180-AF6A-FB0E6A0E9513}") is string[] list) return Recovery.ProtectedDrives(list).Contains(SystemDrive());
        return !RestorePoints.ProtectionOff();
    }

    /// The newest restore point: its number and when it was made, local time. Null when there are none.
    internal static (long Seq, DateTime At)? Newest()
    {
        List<ManagementObject> all;
        try { all = Wmi.Query(Scope, "SELECT SequenceNumber, CreationTime FROM SystemRestore"); }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException)
        {
            throw new RigException($"Windows' System Restore didn't answer, so Rig can't tell which restore points there are. ({e.Message.TrimEnd('.')})");
        }
        (long, DateTime)? newest = null;
        foreach (var p in all)
        {
            using (p)
            {
                try
                {
                    long seq = Convert.ToInt64(p["SequenceNumber"], CultureInfo.InvariantCulture);
                    var at = ManagementDateTimeConverter.ToDateTime(p["CreationTime"]?.ToString() ?? "");
                    if (newest == null || seq > newest.Value.Item1) newest = (seq, at);
                }
                catch (Exception e) when (e is FormatException or InvalidCastException or ArgumentOutOfRangeException) { }
            }
        }
        return newest;
    }

    /// Windows' wait between restore points, in minutes: SystemRestorePointCreationFrequency, or its own day.
    internal static long WaitMinutes()
    {
        using var k = Registry.LocalMachine.OpenSubKey(SrKey);
        return k?.GetValue("SystemRestorePointCreationFrequency") is int m ? (uint)m : 1440;
    }

    static string Stamp(DateTime at) => at.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);

    /// When Windows would skip a restore point made now, the words that say so; null when it would make one.
    internal static string? Skipped(DateTime newest, long waitMinutes, DateTime now)
    {
        if (waitMinutes <= 0) return null;
        var next = newest.AddMinutes(waitMinutes);
        if (next <= now) return null;
        string often = waitMinutes == 1440 ? "at most one a day" : waitMinutes % 60 == 0 ? $"at most one every {(waitMinutes == 60 ? "hour" : $"{waitMinutes / 60} hours")}" : $"at most one every {waitMinutes} minutes";
        return $"Windows made a restore point at {Stamp(newest)} and makes {often}, so it would skip a new one until {Stamp(next)}. The one from {Stamp(newest)} is there to go back to.";
    }

    public NativeCheck Check(JsonObject op)
    {
        string action = Text(op, "action");
        if (!Actions.TryGetValue(action, out var a)) throw new RigException("action must be make or turnOn.");
        if (!Native.IsAdmin()) throw new RigException(NeedsAdmin);
        bool on = ProtectionOn();
        if (action == "make")
        {
            if (!on) throw new RigException($"System Protection is off for {SystemDrive()}, so Windows can't make a restore point. Turn it on first.");
            if (Newest() is { } newest && Skipped(newest.At, WaitMinutes(), DateTime.Now) is string skip) throw new RigException(skip);
        }
        else if (on) throw new RigException($"System Protection is already on for {SystemDrive()}.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["action"] = action }, a.Tier, [a.Why], []);
    }

    public string Preview(JsonObject op)
    {
        string drive = SystemDrive();
        if (Text(op, "action") == "turnOn") return $"{drive} System Protection {(ProtectionOn() ? "on" : "off")}";
        return Newest() is { } n ? $"{drive} newest restore point #{n.Seq} made {Stamp(n.At)}" : $"{drive} no restore points yet";
    }

    /// Runs one of SystemRestore's methods on its own thread, so a Windows that never answers can't hold the helper.
    static uint Call(string method, Action<ManagementBaseObject> fill, TimeSpan limit)
    {
        var call = Task.Run(() =>
        {
            using var sr = new ManagementClass($@"\\.\{Scope}:SystemRestore");
            using var args = sr.GetMethodParameters(method);
            fill(args);
            using var done = sr.InvokeMethod(method, args, null);
            return done?["ReturnValue"] is object o ? Convert.ToUInt32(o, CultureInfo.InvariantCulture) : 1u;
        });
        if (Task.WaitAny([call], limit) < 0) throw new RigException($"Windows didn't finish in {(int)limit.TotalSeconds} seconds, so Rig stopped waiting. It may still finish by itself; check the list again in a minute.");
        try { return call.GetAwaiter().GetResult(); }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException)
        {
            throw new RigException($"Windows' System Restore refused it: {e.Message.TrimEnd('.')}.");
        }
    }

    /// Windows' answer as plain words, or null when it worked.
    internal static string? Failed(uint code) => code switch
    {
        0 => null,
        1058 => "Windows' Volume Shadow Copy service is turned off, so it can't make restore points.",
        1460 or 258 => "Windows ran out of time making it.",
        5 => "Windows said Rig isn't allowed to.",
        _ => $"Windows stopped with code {code}.",
    };

    public JsonObject Apply(JsonObject op)
    {
        if (Text(op, "action") == "turnOn")
        {
            string drive = SystemDrive() + "\\";
            if (Failed(Call("Enable", a => { a["Drive"] = drive; a["WaitTillEnabled"] = true; }, TimeSpan.FromSeconds(90))) is string why) throw new RigException(why);
            return new JsonObject();
        }
        var before = Newest();
        // 12: a settings change; 100: the start of one, as Windows' own Checkpoint-Computer makes it.
        if (Failed(Call("CreateRestorePoint", a => { a["Description"] = MadeName; a["RestorePointType"] = 12; a["EventType"] = 100; }, TimeSpan.FromSeconds(100))) is string no) throw new RigException(no);
        var after = Newest();
        // Windows answers yes even when it skips one: only a newer number says it made it.
        if (after == null || (before != null && after.Value.Seq <= before.Value.Seq))
            throw new RigException(before is { } b && Skipped(b.At, WaitMinutes(), DateTime.Now) is string skip ? skip : "Windows said yes but made no new restore point. Check that there's free space on the drive, then try again later.");
        return new JsonObject { ["seq"] = after.Value.Seq, ["at"] = Stamp(after.Value.At) };
    }

    public string? Verify(JsonObject op)
    {
        if (Text(op, "action") == "turnOn") return ProtectionOn() ? null : $"System Protection still reads as off for {SystemDrive()}.";
        return null;
    }

    public void Undo(JsonObject op, JsonObject back) => throw new RigException(Text(op, "action") == "turnOn" ? NoTurnOff : NothingToUndo);

    /// For --selftest: the check keeps only the action and refuses anything else, the tiers match restorePoints.ts, the
    /// wait reads as Windows applies it, undo refuses, and on this PC the newest restore point and System Protection read
    /// without error. It makes no restore point and changes nothing.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new RestorePointStep();
        try
        {
            foreach (var bad in new[] { "", "delete", "turnOff", "restore" })
            {
                try { step.Check(new JsonObject { ["name"] = OpName, ["action"] = bad }); problems.Add($"restorePoint took action '{bad}'"); }
                catch (RigException) { }
            }
            if (Actions["make"].Tier != 1 || Actions["turnOn"].Tier != 2) problems.Add("restorePoint's tiers don't match restorePoints.ts");
            foreach (var a in new[] { "make", "turnOn" })
            {
                try
                {
                    var kept = step.Check(new JsonObject { ["name"] = OpName, ["action"] = a, ["drive"] = "D", ["description"] = "x" });
                    if (kept.Op.Count != 2 || kept.Op["drive"] != null || kept.Op["description"] != null || kept.Touches.Count != 0) problems.Add($"restorePoint's check kept more than the action for {a}");
                }
                // Refused for what this PC is like now (protection on or off, a point made today): still only the action was read.
                catch (RigException e) when (!e.Message.StartsWith("action must", StringComparison.Ordinal)) { }
                try { step.Undo(new JsonObject { ["name"] = OpName, ["action"] = a }, []); problems.Add($"restorePoint's undo of {a} didn't refuse"); } catch (RigException) { }
            }
            var noon = new DateTime(2026, 12, 20, 12, 0, 0);
            if (Skipped(noon, 1440, noon.AddHours(3)) is not string day || !day.Contains("at most one a day") || !day.Contains("until 2026-12-21 12:00")) problems.Add("restorePoint's wait of a day read wrong");
            if (Skipped(noon, 1440, noon.AddHours(25)) != null || Skipped(noon, 0, noon.AddMinutes(1)) != null) problems.Add("restorePoint waited when Windows wouldn't");
            if (Skipped(noon, 120, noon.AddMinutes(30)) is not string two || !two.Contains("every 2 hours")) problems.Add("restorePoint's wait of two hours read wrong");
            if (Failed(0) != null || Failed(1058) is not string vss || !vss.Contains("Volume Shadow Copy")) problems.Add("restorePoint's words for Windows' answers are wrong");
            string drive = SystemDrive();
            // Windows Server has no System Restore: then the read says Windows didn't answer, which is what a person would see.
            try
            {
                string make = step.Preview(new JsonObject { ["name"] = OpName, ["action"] = "make" });
                if (!System.Text.RegularExpressions.Regex.IsMatch(make, $@"^{drive} (newest restore point #\d+ made \d{{4}}-\d{{2}}-\d{{2}} \d{{2}}:\d{{2}}|no restore points yet)\z")) problems.Add($"restorePoint read the newest restore point as \"{make}\"");
            }
            catch (RigException e) when (e.Message.StartsWith("Windows' System Restore didn't answer", StringComparison.Ordinal)) { }
            string on = step.Preview(new JsonObject { ["name"] = OpName, ["action"] = "turnOn" });
            if (!System.Text.RegularExpressions.Regex.IsMatch(on, $@"^{drive} System Protection (on|off)\z")) problems.Add($"restorePoint read System Protection as \"{on}\"");
        }
        catch (Exception e) { problems.Add($"restorePoint self-test hit a problem: {e.Message}"); }
        return problems.Concat(OpenSystemRestoreStep.SelfChecks());
    }
}

sealed class OpenSystemRestoreStep : INativeStep
{
    public const string OpName = "openSystemRestore";
    public const string NothingToUndo = "There's nothing to undo: Rig only opened the window. Close it to leave everything as it is.";
    const string Image = "rstrui";

    public string Name => OpName;

    public NativeCheck Check(JsonObject op) =>
        new(new JsonObject { ["name"] = OpName }, 1, ["Only opens a window. Windows asks for permission first, and System Restore asks again before it starts."], []);

    /// Windows' own System Restore, by its full path: never one found on the PATH or in the current folder.
    internal static string Program() => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "rstrui.exe");

    static bool Open()
    {
        var running = Process.GetProcessesByName(Image);
        foreach (var p in running) p.Dispose();
        return running.Length > 0;
    }

    public string Preview(JsonObject op) => Open() ? "System Restore is open" : "System Restore isn't open";

    public JsonObject Apply(JsonObject op)
    {
        if (Open()) throw new RigException("System Restore is already open. Look for its window on the taskbar.");
        string exe = Program();
        if (!File.Exists(exe)) throw new RigException("Windows' System Restore isn't on this PC, so Rig can't open it.");
        try
        {
            // The shell starts it, so Windows' own permission prompt asks first; Rig passes it nothing.
            using var started = Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(exe)! });
        }
        catch (Win32Exception e) when (e.NativeErrorCode == 1223)
        {
            throw new RigException("You chose No when Windows asked, so System Restore didn't open. Nothing changed.");
        }
        catch (Win32Exception e)
        {
            throw new RigException($"Windows couldn't open System Restore: {e.Message.TrimEnd('.')}.");
        }
        return new JsonObject();
    }

    /// Opening it is the whole change: once it's open, the person is in Windows' window.
    public string? Verify(JsonObject op) => null;

    public void Undo(JsonObject op, JsonObject back) => throw new RigException(NothingToUndo);

    /// For --selftest: the check keeps nothing but the name and is tier 1, undo refuses, the program is Windows' own by its
    /// full path, and the preview reads. It never opens the window.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new OpenSystemRestoreStep();
        try
        {
            var kept = step.Check(new JsonObject { ["name"] = OpName, ["path"] = @"C:\evil.exe", ["args"] = "/offline" });
            if (kept.Op.Count != 1 || kept.Tier != 1 || kept.Touches.Count != 0) problems.Add("openSystemRestore's check kept more than its name, or isn't tier 1");
            if (((INativeStep)step).Admin) problems.Add("openSystemRestore would run with admin rights, not as the person");
            try { step.Undo(kept.Op, []); problems.Add("openSystemRestore's undo didn't refuse"); } catch (RigException) { }
            string exe = Program();
            if (!exe.EndsWith(@"\System32\rstrui.exe", StringComparison.OrdinalIgnoreCase) || !Path.IsPathRooted(exe)) problems.Add($"openSystemRestore would start {exe}");
            string now = step.Preview(kept.Op);
            if (now != "System Restore is open" && now != "System Restore isn't open") problems.Add($"openSystemRestore read \"{now}\"");
        }
        catch (Exception e) { problems.Add($"openSystemRestore self-test hit a problem: {e.Message}"); }
        return problems;
    }
}
