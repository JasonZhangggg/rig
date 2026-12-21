// Ends an app, restarts File Explorer, or changes an app's priority: the native op `appProcess` (AppProcessOp in
// packages/core/src/running.ts), from Logs' Right now view or from Ask.
//
// The op names the app's main program, any other programs grouped under it, and the process ids Right now read. The
// work is done by the worker as the person, never with admin rights, so Rig can end or change only what the person
// could in Task Manager. It touches a process only while it still runs one of the op's programs, in the person's own
// session, and never Windows' own processes or Rig itself, which the check refuses outright:
//   end              ends each of those processes. Nothing to undo: anything unsaved in the app is lost. Tier 2.
//   restartExplorer  ends File Explorer and starts it again if Windows doesn't. Tier 2.
//   lower / normal   sets each process to Below normal or Normal, and Undo puts back the priority each had. Tier 1.

using System.ComponentModel;
using System.Diagnostics;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

sealed class AppProcessStep : INativeStep
{
    public const string OpName = "appProcess";
    public const string NoUndo = "There's nothing to undo: Rig can't bring a closed app back. Start it again from the Start menu.";
    const int MaxPids = 256, MaxAlso = 8;

    static readonly Regex Exe = new(@"^[a-z0-9][a-z0-9 ._()+\-]{0,78}\.exe\z", RegexOptions.IgnoreCase);
    /// Windows' own processes and Rig itself: the same lists as running.ts.
    static readonly Regex WindowsOwn = new(@"^(system|registry|memory compression|secure system|system idle process|csrss|wininit|services|lsass|lsaiso|smss|winlogon|dwm|fontdrvhost|svchost|sihost|msmpeng|nissrv|mpdefendercoreservice|securityhealthservice|securityhealthsystray|wudfhost|audiodg)(\.exe)?\z", RegexOptions.IgnoreCase);
    static readonly Regex RigOwn = new(@"^(rig|righelper|rigrecorder[\w-]*|rig setup|rig-setup)(\.exe)?\z", RegexOptions.IgnoreCase);

    /// Each action's tier and why, the same as appProcessRule in running.ts.
    static readonly Dictionary<string, (int Tier, string Why)> Actions = new()
    {
        ["end"] = (2, "Anything unsaved in it is lost, and Rig can't bring it back."),
        ["restartExplorer"] = (2, "Open File Explorer windows close. Your files don't change."),
        ["lower"] = (1, "Undo sets it back. It goes back to normal by itself when the app restarts."),
        ["normal"] = (1, "Undo sets it back."),
    };

    public string Name => OpName;

    static string Text(JsonObject op, string key) => op[key] is JsonValue v && v.TryGetValue(out string? s) ? s : "";

    /// Why Rig won't do this to these programs, or null: the same words as appRefusal in running.ts.
    public static string? Refusal(string action, string exe, IReadOnlyList<string> also)
    {
        var names = also.Prepend(exe).ToList();
        if (names.Any(RigOwn.IsMatch)) return "That's Rig itself, so Rig won't end it or change its priority.";
        if (names.FirstOrDefault(WindowsOwn.IsMatch) is string own) return $"{own} is part of Windows itself, so Rig leaves it alone: ending it or changing its priority can crash Windows or sign you out.";
        bool explorer(string n) => n.Equals("explorer.exe", StringComparison.OrdinalIgnoreCase);
        if (action == "restartExplorer" && (!explorer(exe) || also.Count > 0)) return "Only File Explorer is restarted this way.";
        if (action != "restartExplorer" && names.Any(explorer)) return "File Explorer runs your taskbar and desktop, so Rig only restarts it.";
        return null;
    }

    public NativeCheck Check(JsonObject op)
    {
        string action = Text(op, "action");
        if (!Actions.TryGetValue(action, out var a)) throw new RigException("action must be end, restartExplorer, lower or normal.");
        string exe = Text(op, "exe").Trim();
        if (!Exe.IsMatch(exe)) throw new RigException("exe must be the program's file name, like chrome.exe.");
        var also = new List<string>();
        if (op["also"] is JsonNode alsoNode)
        {
            if (alsoNode is not JsonArray list) throw new RigException("also must be a list of program names.");
            foreach (var n in list)
            {
                string name = (n is JsonValue v && v.TryGetValue(out string? s) ? s : "").Trim();
                if (!Exe.IsMatch(name)) throw new RigException("also must be a list of program names, like steamwebhelper.exe.");
                if (!name.Equals(exe, StringComparison.OrdinalIgnoreCase) && !also.Contains(name, StringComparer.OrdinalIgnoreCase)) also.Add(name);
            }
        }
        if (also.Count > MaxAlso) throw new RigException($"also can name at most {MaxAlso} programs.");
        if (op["pids"] is not JsonArray raw || raw.Count == 0) throw new RigException("pids must list the app's process ids.");
        var pids = new List<long>();
        foreach (var n in raw)
        {
            if (n is not JsonValue v || n.GetValueKind() != System.Text.Json.JsonValueKind.Number) throw new RigException("pids must be process ids, whole numbers.");
            double d = Json.Num(v, -1);
            if (d != Math.Floor(d) || d <= 4 || d > uint.MaxValue) throw new RigException("pids must be process ids, whole numbers.");
            if (!pids.Contains((long)d)) pids.Add((long)d);
        }
        if (pids.Count > MaxPids) throw new RigException($"pids can list at most {MaxPids} processes.");
        if (Refusal(action, exe, also) is string no) throw new RigException(no);
        var kept = new JsonObject { ["name"] = OpName, ["action"] = action, ["exe"] = exe };
        if (also.Count > 0) kept["also"] = new JsonArray(also.Select(x => (JsonNode)JsonValue.Create(x)!).ToArray());
        kept["pids"] = new JsonArray(pids.Select(x => (JsonNode)JsonValue.Create(x)).ToArray());
        return new NativeCheck(kept, a.Tier, [a.Why], []);
    }

    static string Exe0(JsonObject op) => Text(op, "exe");
    static string Title(JsonObject op) { string n = Exe0(op); return n.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? n[..^4] : n; }

    /// The op's processes that still run one of its programs, in this session, Windows' own and Rig's left out. In op order.
    internal static List<Process> Mine(JsonObject op)
    {
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { Exe0(op) };
        if (op["also"] is JsonArray also) foreach (var n in also) if (n is JsonValue v && v.TryGetValue(out string? s)) names.Add(s);
        int session = Process.GetCurrentProcess().SessionId;
        var list = new List<Process>();
        foreach (var n in op["pids"] as JsonArray ?? [])
        {
            int pid = (int)Json.Num(n, -1);
            if (pid <= 4 || pid == Environment.ProcessId) continue;
            Process p;
            try { p = Process.GetProcessById(pid); } catch (ArgumentException) { continue; }
            string exe = p.ProcessName + ".exe";
            bool ok;
            try { ok = !p.HasExited && p.SessionId == session && names.Contains(exe) && !WindowsOwn.IsMatch(exe) && !RigOwn.IsMatch(exe); }
            catch (Exception e) when (e is Win32Exception or InvalidOperationException) { ok = p.SessionId == session && names.Contains(exe) && !WindowsOwn.IsMatch(exe) && !RigOwn.IsMatch(exe); }
            if (ok) list.Add(p); else p.Dispose();
        }
        return list;
    }

    static List<Process> Explorers()
    {
        int session = Process.GetCurrentProcess().SessionId;
        return Process.GetProcessesByName("explorer").Where(p => { bool mine = p.SessionId == session; if (!mine) p.Dispose(); return mine; }).ToList();
    }

    static string? PriorityOf(Process p)
    {
        try { return Running.PriorityWords((int)p.PriorityClass); }
        catch (Exception e) when (e is Win32Exception or InvalidOperationException or NotSupportedException) { return null; }
    }

    static void Done(List<Process> list) { foreach (var p in list) p.Dispose(); }

    public string Preview(JsonObject op)
    {
        string exe = Exe0(op).ToLowerInvariant();
        switch (Text(op, "action"))
        {
            case "restartExplorer":
            {
                var ex = Explorers();
                try { return $"{exe}: {(ex.Count > 0 ? "running" : "not running")}"; } finally { Done(ex); }
            }
            case "end":
            {
                var mine = Mine(op);
                try { return $"{exe}: {(mine.Count > 0 ? "running" : "not running")}"; } finally { Done(mine); }
            }
            default:
            {
                var mine = Mine(op);
                try
                {
                    if (mine.Count == 0) return $"{exe}: not running";
                    return $"{exe}: priority {mine.Select(PriorityOf).FirstOrDefault(x => x != null) ?? "Normal"}";
                }
                finally { Done(mine); }
            }
        }
    }

    public JsonObject Apply(JsonObject op)
    {
        string action = Text(op, "action");
        var mine = Mine(op);
        try
        {
            if (mine.Count == 0 && action != "restartExplorer") throw new RigException($"{Title(op)} isn't running anymore, so there was nothing to change.");
            switch (action)
            {
                case "end":
                case "restartExplorer":
                {
                    var before = action == "restartExplorer" ? Explorers().Select(p => { int id = p.Id; p.Dispose(); return id; }).ToHashSet() : [];
                    int ended = 0, refused = 0;
                    foreach (var p in mine)
                    {
                        try { p.Kill(); ended++; }
                        catch (Win32Exception) { refused++; }
                        catch (InvalidOperationException) { ended++; }
                    }
                    foreach (var p in mine) try { p.WaitForExit(3000); } catch { }
                    if (ended == 0 && refused > 0) throw new RigException($"Windows didn't let Rig end {Title(op)}: it runs as administrator. Close it from its own window, or in Task Manager.");
                    if (action == "restartExplorer") StartExplorer(before);
                    return new JsonObject { ["ended"] = ended, ["refused"] = refused };
                }
                case "lower":
                case "normal":
                {
                    var to = action == "lower" ? ProcessPriorityClass.BelowNormal : ProcessPriorityClass.Normal;
                    var back = new JsonObject();
                    foreach (var p in mine)
                    {
                        try
                        {
                            var was = p.PriorityClass;
                            p.PriorityClass = to;
                            back[p.Id.ToString(System.Globalization.CultureInfo.InvariantCulture)] = (int)was;
                        }
                        catch (Exception e) when (e is Win32Exception or InvalidOperationException) { }
                    }
                    if (back.Count == 0) throw new RigException($"Windows didn't let Rig change {Title(op)}'s priority: it runs as administrator.");
                    return new JsonObject { ["was"] = back };
                }
                default:
                    throw new RigException("action must be end, restartExplorer, lower or normal.");
            }
        }
        finally { Done(mine); }
    }

    /// Windows starts File Explorer again by itself; if it hasn't within a few seconds, Rig starts it, as the person.
    static void StartExplorer(HashSet<int> old)
    {
        var until = Stopwatch.StartNew();
        while (until.ElapsedMilliseconds < 5000)
        {
            var now = Explorers();
            bool back = now.Any(p => !old.Contains(p.Id));
            Done(now);
            if (back) return;
            Thread.Sleep(250);
        }
        string exe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
        Process.Start(new ProcessStartInfo(exe) { UseShellExecute = false })?.Dispose();
    }

    public string? Verify(JsonObject op)
    {
        string action = Text(op, "action");
        switch (action)
        {
            case "end":
            {
                var mine = Mine(op);
                try { return mine.Count == 0 ? null : $"{mine.Count} of its processes are still running. Windows may not let Rig end them: they run as administrator."; }
                finally { Done(mine); }
            }
            case "restartExplorer":
            {
                var ex = Explorers();
                try { return ex.Count > 0 ? null : "File Explorer didn't start again."; } finally { Done(ex); }
            }
            default:
            {
                var mine = Mine(op);
                try
                {
                    if (mine.Count == 0) return "It isn't running anymore.";
                    string want = action == "lower" ? "Below normal" : "Normal";
                    string? now = mine.Select(PriorityOf).FirstOrDefault(x => x != null);
                    return now == null || now == want ? null : $"Its priority reads {now}.";
                }
                finally { Done(mine); }
            }
        }
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        string action = Text(op, "action");
        if (action is "end" or "restartExplorer") throw new RigException(NoUndo);
        if (back["was"] is not JsonObject was) throw new RigException("Rig didn't keep the priority it had, so it can't put it back.");
        var mine = Mine(op);
        try
        {
            if (mine.Count == 0) throw new RigException($"{Title(op)} isn't running anymore. It starts at its usual priority next time.");
            foreach (var p in mine)
            {
                if (was[p.Id.ToString(System.Globalization.CultureInfo.InvariantCulture)] is not JsonNode n) continue;
                try { p.PriorityClass = (ProcessPriorityClass)(int)Json.Num(n, (int)ProcessPriorityClass.Normal); }
                catch (Exception e) when (e is Win32Exception or InvalidOperationException) { }
            }
        }
        finally { Done(mine); }
    }

    /// For --selftest: the check keeps only what Rig knows and refuses Windows' own processes, File Explorer's end and
    /// Rig itself; then on a test process the helper starts, the priority goes down, reads back and comes back with Undo,
    /// and End ends it and reads back as gone.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new AppProcessStep();
        Process? test = null;
        try
        {
            var kept = step.Check(new JsonObject { ["name"] = OpName, ["action"] = "end", ["exe"] = " Chrome.EXE ", ["pids"] = new JsonArray(500, 500, 612), ["script"] = "taskkill /f /im chrome.exe" });
            if (kept.Op["script"] != null || Text(kept.Op, "exe") != "Chrome.EXE" || kept.Op["pids"]!.AsArray().Count != 2 || kept.Tier != 2 || kept.Op["also"] != null)
                problems.Add("appProcess's check kept more than the program and ids, or an end isn't tier 2");
            if (step.Check(new JsonObject { ["name"] = OpName, ["action"] = "lower", ["exe"] = "steam.exe", ["also"] = new JsonArray("steamwebhelper.exe", "STEAM.exe"), ["pids"] = new JsonArray(900) }) is not { Tier: 1 } low || low.Op["also"]!.AsArray().Count != 1)
                problems.Add("appProcess's lower isn't tier 1, or kept the main program in also");
            if (step.Check(new JsonObject { ["name"] = OpName, ["action"] = "restartExplorer", ["exe"] = "explorer.exe", ["pids"] = new JsonArray(900) }).Tier != 2) problems.Add("appProcess's restart of File Explorer isn't tier 2");
            foreach (var (action, exe, pids) in new[] { ("end", "csrss.exe", 700), ("end", "svchost.exe", 700), ("lower", "MsMpEng.exe", 700), ("end", "explorer.exe", 700), ("end", "Rig.exe", 700), ("lower", "righelper.exe", 700), ("restartExplorer", "chrome.exe", 700), ("end", "chrome", 700), ("end", "chrome.exe", 4), ("kill", "chrome.exe", 700) })
            {
                try { step.Check(new JsonObject { ["name"] = OpName, ["action"] = action, ["exe"] = exe, ["pids"] = new JsonArray(pids) }); problems.Add($"appProcess took {action} on {exe} ({pids})"); }
                catch (RigException) { }
            }
            try { step.Check(new JsonObject { ["name"] = OpName, ["action"] = "end", ["exe"] = "steam.exe", ["also"] = new JsonArray("lsass.exe"), ["pids"] = new JsonArray(900) }); problems.Add("appProcess took a Windows process hidden in also"); }
            catch (RigException e) { if (!e.Message.StartsWith("lsass.exe is part of Windows itself", StringComparison.Ordinal)) problems.Add($"appProcess's refusal said: {e.Message}"); }
            try { step.Undo(kept.Op, []); problems.Add("appProcess's undo of an end didn't refuse"); } catch (RigException) { }

            // A test process of the helper's own: ping waiting on itself for two minutes.
            test = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "PING.EXE"), "-n 120 127.0.0.1") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true })!;
            // It starts at the helper's own priority, which a CI runner may have lowered; the test starts from Normal.
            test.PriorityClass = ProcessPriorityClass.Normal;
            Thread.Sleep(500);
            var r = Running.Read(all: true);
            if (!r.Apps.Any(a => a.Pids.Contains(test.Id) && a.Exe.Equals("ping.exe", StringComparison.OrdinalIgnoreCase))) problems.Add("Right now didn't list the self-test's ping");
            JsonObject Op(string action) => step.Check(new JsonObject { ["name"] = OpName, ["action"] = action, ["exe"] = "PING.EXE", ["pids"] = new JsonArray(test.Id, 4242424) }).Op;
            var lower = Op("lower");
            if (step.Preview(lower) != "ping.exe: priority Normal") problems.Add($"appProcess read the ping's priority as \"{step.Preview(lower)}\"");
            var back = step.Apply(lower);
            if (step.Preview(lower) != "ping.exe: priority Below normal" || step.Verify(lower) != null) problems.Add($"appProcess's lower read back as \"{step.Preview(lower)}\"");
            step.Undo(lower, back);
            if (step.Preview(lower) != "ping.exe: priority Normal") problems.Add($"appProcess's undo left the priority at \"{step.Preview(lower)}\"");
            var end = Op("end");
            if (step.Preview(end) != "ping.exe: running") problems.Add($"appProcess read the running ping as \"{step.Preview(end)}\"");
            step.Apply(end);
            if (!test.WaitForExit(5000) || step.Verify(end) != null || step.Preview(end) != "ping.exe: not running") problems.Add("appProcess's end left the ping running");
            try { step.Apply(end); problems.Add("appProcess ended an app that wasn't running without saying so"); }
            catch (RigException e) { if (!e.Message.Contains("isn't running anymore", StringComparison.Ordinal)) problems.Add($"appProcess's gone app said: {e.Message}"); }
            // A process id that now belongs to another program is left alone: this helper is never touched.
            var self = step.Check(new JsonObject { ["name"] = OpName, ["action"] = "lower", ["exe"] = "ping.exe", ["pids"] = new JsonArray(Environment.ProcessId) }).Op;
            if (Mine(self).Count != 0) problems.Add("appProcess would touch a process running another program");
        }
        catch (Exception e) { problems.Add($"appProcess self-test hit a problem: {e.Message}"); }
        finally
        {
            try { if (test is { HasExited: false }) test.Kill(); } catch { }
            test?.Dispose();
        }
        return problems;
    }
}
