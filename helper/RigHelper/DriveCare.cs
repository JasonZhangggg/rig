// Checks and tidies one drive: the native op `driveCare` (DriveCareOp in packages/core/src/driveCare.ts).
//
// The op names a drive letter and one of three things, and this code does the rest through Windows' own storage
// interface (MSFT_Volume in root\Microsoft\Windows\Storage, the one Repair-Volume and Optimize-Volume use):
//   scan    Repair with Scan: Windows' online error scan (chkdsk /scan). It fixes nothing; Windows notes what it found in
//           the volume's health, which Preview reads before and after.
//   retrim  Optimize with ReTrim: tells an SSD which space is free. Preview reads when Windows last optimized the drive.
//   defrag  Optimize with Defrag: puts a hard drive's files back in one piece. Preview is Windows' own analysis of how
//           fragmented it is (Win32_Volume DefragAnalysis), so the card shows it before anything runs.
// None changes a file, so there is no undo and none is offered. The storage interface needs admin rights, so the op runs
// in the helper after Windows' permission prompt, like the firmware ops: Rig's own code calling Windows, nothing loaded.
//
// A defrag analysis takes a while, so Preview keeps the last one for a few minutes: the card's read, the read before
// the run and the approval all see the same line. Apply drops it, so the read after is a fresh analysis.

using System.Collections.Concurrent;
using System.Diagnostics.Eventing.Reader;
using System.Globalization;
using System.Management;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

sealed class DriveCareStep : INativeStep
{
    public const string OpName = "driveCare";
    const string Storage = @"root\Microsoft\Windows\Storage";
    public const string NoUndo = "There's nothing to undo: this changed none of your files.";

    /// Each action's tier and why, the same as driveCareRule in packages/core/src/driveCare.ts.
    static readonly Dictionary<string, (int Tier, string Why)> Actions = new()
    {
        ["scan"] = (1, "Changes nothing: Windows only looks for errors and notes what it finds. There's nothing to undo."),
        ["retrim"] = (2, "Safe: your files don't change, so there's nothing to undo. The drive is a little busier for a minute or two."),
        ["defrag"] = (2, "Your files don't change, so there's nothing to undo. It can take an hour or more on a big drive, and the drive is busy until it's done."),
    };

    /// How long each may run before Rig stops waiting. Inside the app's own limit for an apply.
    static readonly Dictionary<string, TimeSpan> Limits = new() { ["scan"] = TimeSpan.FromMinutes(25), ["retrim"] = TimeSpan.FromMinutes(25), ["defrag"] = TimeSpan.FromMinutes(55) };

    /// The volume's health as MSFT_Volume numbers it, in the words Preview writes (scanState in driveCare.ts).
    static readonly string[] Health = ["Healthy", "Scan needed", "Spot fix needed", "Full repair needed"];

    static readonly ConcurrentDictionary<string, (DateTime At, string Line)> Analyses = new();
    static readonly TimeSpan KeepAnalysis = TimeSpan.FromMinutes(15);

    public string Name => OpName;
    public bool Admin => true;

    static string Text(JsonObject op, string key) => op[key] is JsonValue v && v.TryGetValue(out string? s) ? s : "";

    public NativeCheck Check(JsonObject op)
    {
        string drive = Text(op, "drive"), action = Text(op, "action");
        if (!Regex.IsMatch(drive, @"^[A-Z]\z")) throw new RigException("drive must be the drive's letter, like D.");
        if (!Actions.TryGetValue(action, out var a)) throw new RigException("action must be scan, retrim or defrag.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["drive"] = drive, ["action"] = action }, a.Tier, [a.Why], []);
    }

    static char LetterOf(object? v) => v switch
    {
        char c => char.ToUpperInvariant(c),
        ushort u => char.ToUpperInvariant((char)u),
        string s when s.Length > 0 => char.ToUpperInvariant(s[0]),
        _ => '\0',
    };

    /// The storage interface's volume with this letter. The letter is compared here, not in the query, because Windows
    /// keeps it as a single character.
    static ManagementObject Volume(string drive)
    {
        List<ManagementObject> all;
        try { all = Wmi.Query(Storage, "SELECT * FROM MSFT_Volume"); }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException)
        {
            throw new RigException($"Windows' storage interface didn't answer, so Rig can't check {drive}:. ({e.Message.TrimEnd('.')})");
        }
        ManagementObject? found = null;
        foreach (var v in all)
        {
            if (found == null && LetterOf(v["DriveLetter"]) == drive[0]) found = v;
            else v.Dispose();
        }
        return found ?? throw new RigException($"Windows doesn't show a drive {drive}: now. Check it's plugged in, then look again.");
    }

    /// Runs one of the volume's methods on its own thread, so a drive that never answers can't hold the helper forever.
    static ManagementBaseObject Call(string drive, string method, Action<ManagementBaseObject> fill, TimeSpan limit)
    {
        var call = Task.Run(() =>
        {
            using var v = Volume(drive);
            using var args = v.GetMethodParameters(method);
            fill(args);
            return v.InvokeMethod(method, args, null);
        });
        if (Task.WaitAny([call], limit) < 0)
            throw new RigException($"Windows didn't finish in {(int)limit.TotalMinutes} minutes, so Rig stopped waiting. It may still be working on {drive}: in the background.");
        try { return call.GetAwaiter().GetResult() ?? throw new RigException("Windows' storage interface gave no answer."); }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException)
        {
            throw new RigException($"Windows' storage interface refused it: {e.Message.TrimEnd('.')}.");
        }
    }

    /// The storage interface's answer as plain words, or null when it worked.
    internal static string? Failed(uint code, string drive) => code switch
    {
        0 => null,
        1 => $"Windows can't do this on {drive}:. It may be a kind of drive or file system Windows doesn't optimize or scan this way.",
        3 => "Windows ran out of time.",
        40001 => "Windows said Rig isn't allowed to.",
        43001 => $"Windows can't scan the file system on {drive}:.",
        43006 => $"{drive}: is read-only.",
        43008 => $"Windows couldn't finish the scan of {drive}:.",
        43009 or 43011 or 43012 => $"Windows couldn't take the snapshot it scans from. Try again in a while; if it keeps happening, {drive}: may need a full repair.",
        43010 => $"Windows is already scanning {drive}:. Wait for it to finish.",
        _ => $"Windows stopped with code {code}.",
    };

    static uint Code(ManagementBaseObject done) => done["ReturnValue"] is object o ? Convert.ToUInt32(o, CultureInfo.InvariantCulture) : 2;

    public string Preview(JsonObject op)
    {
        string drive = Text(op, "drive");
        switch (Text(op, "action"))
        {
            case "scan":
            {
                using var v = Volume(drive);
                int h = v["HealthStatus"] is object o ? Convert.ToInt32(o, CultureInfo.InvariantCulture) : -1;
                return $"{drive}: {(h >= 0 && h < Health.Length ? Health[h] : "Health not reported")}";
            }
            case "retrim":
                return LastOptimized(drive) is DateTime at ? $"{drive}: last optimized {at.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)}" : $"{drive}: not optimized since Windows' log began";
            case "defrag":
                if (Analyses.TryGetValue(drive, out var kept) && DateTime.UtcNow - kept.At < KeepAnalysis) return kept.Line;
                string line = Analyze(drive);
                Analyses[drive] = (DateTime.UtcNow, line);
                return line;
            default:
                throw new RigException("action must be scan, retrim or defrag.");
        }
    }

    /// Windows' own analysis of a hard drive: how fragmented it is, and whether Windows would optimize it.
    static string Analyze(string drive)
    {
        var call = Task.Run(() =>
        {
            using var v = Wmi.Query(@"root\cimv2", $"SELECT * FROM Win32_Volume WHERE DriveLetter = '{drive}:'").FirstOrDefault()
                ?? throw new RigException($"Windows doesn't show a drive {drive}: now. Check it's plugged in, then look again.");
            using var done = v.InvokeMethod("DefragAnalysis", null, null);
            uint code = done?["ReturnValue"] is object c ? Convert.ToUInt32(c, CultureInfo.InvariantCulture) : 1;
            if (code != 0) throw new RigException($"Windows couldn't check how fragmented {drive}: is (code {code}).");
            bool suggested = done!["DefragRecommended"] is bool b && b;
            var analysis = done["DefragAnalysis"] as ManagementBaseObject;
            int pct = analysis?["TotalPercentFragmentation"] is object p ? Convert.ToInt32(p, CultureInfo.InvariantCulture) : 0;
            return $"{drive}: {Math.Clamp(pct, 0, 100)}% fragmented, Windows {(suggested ? "suggests" : "says it doesn't need")} optimizing";
        });
        if (Task.WaitAny([call], TimeSpan.FromMinutes(4)) < 0) throw new RigException($"Windows didn't finish checking {drive}: in 4 minutes. Try again when the drive is less busy.");
        try { return call.GetAwaiter().GetResult(); }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException)
        {
            throw new RigException($"Windows couldn't check how fragmented {drive}: is: {e.Message.TrimEnd('.')}.");
        }
    }

    /// When Windows last finished optimizing this drive, by its own log (event 258 from the storage optimizer), local time.
    internal static DateTime? LastOptimized(string drive)
    {
        const string xpath = "*[System[Provider[@Name='Microsoft-Windows-Defrag'] and EventID=258]]";
        string mark = $"({drive}:)";
        try
        {
            using var reader = new EventLogReader(new EventLogQuery("Application", PathType.LogName, xpath) { ReverseDirection = true });
            for (int n = 0; n < 500; n++)
            {
                using var rec = reader.ReadEvent();
                if (rec == null) break;
                if (rec.TimeCreated is not DateTime at) continue;
                if (rec.Properties.Any(p => p.Value?.ToString()?.Contains(mark, StringComparison.OrdinalIgnoreCase) == true)) return at.Kind == DateTimeKind.Utc ? at.ToLocalTime() : at;
            }
        }
        catch (Exception e) when (e is EventLogException or UnauthorizedAccessException) { }
        return null;
    }

    public JsonObject Apply(JsonObject op)
    {
        string drive = Text(op, "drive"), action = Text(op, "action");
        var limit = Limits[action];
        ManagementBaseObject done = action switch
        {
            "scan" => Call(drive, "Repair", a => a["Scan"] = true, limit),
            "retrim" => Call(drive, "Optimize", a => a["ReTrim"] = true, limit),
            "defrag" => Call(drive, "Optimize", a => a["Defrag"] = true, limit),
            _ => throw new RigException("action must be scan, retrim or defrag."),
        };
        using (done)
        {
            Analyses.TryRemove(drive, out _);
            if (Failed(Code(done), drive) is string why) throw new RigException(why);
            var back = new JsonObject();
            if (action == "scan" && done["Output"] is object o) back["output"] = Convert.ToInt64(o, CultureInfo.InvariantCulture);
            return back;
        }
    }

    /// What it found is the result, not a change that has to hold.
    public string? Verify(JsonObject op) => null;

    public void Undo(JsonObject op, JsonObject back) => throw new RigException(NoUndo);

    /// For --selftest: the check keeps only the letter and the action and refuses anything else, the tiers match
    /// change.ts, and on this PC the system drive's health and its last optimize read without error.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new DriveCareStep();
        try
        {
            var kept = step.Check(new JsonObject { ["name"] = OpName, ["drive"] = "C", ["action"] = "scan", ["script"] = "chkdsk C: /f" });
            if (kept.Op.Count != 3 || kept.Op["script"] != null || kept.Tier != 1 || kept.Touches.Count != 0) problems.Add("driveCare's check kept more than the letter and action, or a scan isn't tier 1");
            if (step.Check(new JsonObject { ["name"] = OpName, ["drive"] = "D", ["action"] = "retrim" }).Tier != 2) problems.Add("driveCare's retrim isn't tier 2");
            foreach (var (d, a) in new[] { ("CC", "scan"), ("c", "scan"), ("C:", "scan"), ("C", "format"), ("C", "") })
            {
                try { step.Check(new JsonObject { ["name"] = OpName, ["drive"] = d, ["action"] = a }); problems.Add($"driveCare took drive '{d}' and action '{a}'"); }
                catch (RigException) { }
            }
            try { step.Undo(kept.Op, []); problems.Add("driveCare's undo didn't refuse"); } catch (RigException) { }
            if (Failed(0, "C") != null || Failed(43010, "C") is not string busy || !busy.Contains("already scanning")) problems.Add("driveCare's words for Windows' answers are wrong");
            string system = (Environment.GetEnvironmentVariable("SystemDrive") ?? "C:").TrimEnd(':', '\\').ToUpperInvariant();
            if (system.Length == 1)
            {
                string health = step.Preview(new JsonObject { ["name"] = OpName, ["drive"] = system, ["action"] = "scan" });
                if (!Regex.IsMatch(health, $@"^{system}: (Healthy|Scan needed|Spot fix needed|Full repair needed|Health not reported)\z")) problems.Add($"driveCare read the system drive's health as \"{health}\"");
                string last = step.Preview(new JsonObject { ["name"] = OpName, ["drive"] = system, ["action"] = "retrim" });
                if (!Regex.IsMatch(last, $@"^{system}: (last optimized \d{{4}}-\d{{2}}-\d{{2}} \d{{2}}:\d{{2}}|not optimized since Windows' log began)\z")) problems.Add($"driveCare read the system drive's last optimize as \"{last}\"");
            }
            try { step.Preview(new JsonObject { ["name"] = OpName, ["drive"] = "Q", ["action"] = "scan" }); }
            catch (RigException e) { if (!e.Message.StartsWith("Windows doesn't show a drive Q:", StringComparison.Ordinal) && !e.Message.StartsWith("Windows' storage interface", StringComparison.Ordinal)) problems.Add($"driveCare's missing drive said: {e.Message}"); }
        }
        catch (Exception e) { problems.Add($"driveCare self-test hit a problem: {e.Message}"); }
        return problems;
    }
}
