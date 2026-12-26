// Ends or closes an app, restarts File Explorer, or changes how an app runs (its priority, cores, efficiency mode, paused
// or not): the native op `appProcess` (AppProcessOp in packages/core/src/running.ts), from the Apps page or from Ask.
//
// The op names the app's main program, any other programs grouped under it, and the process ids Right now read. The
// work is done by the worker as the person, never with admin rights, so Rig can end or change only what the person
// could in Task Manager. It touches a process only while it still runs one of the op's programs, in the person's own
// session, and never Windows' own processes or Rig itself, which the check refuses outright:
//   end              ends each of those processes. Nothing to undo: anything unsaved in the app is lost. Tier 2.
//   restartExplorer  ends File Explorer and starts it again if Windows doesn't. Tier 2.
//   lower / normal   sets each process to Below normal or Normal, and Undo puts back the priority each had. Tier 1.
//   priority         sets each to `to`, never Realtime. Undo as above. Tier 1.
//   cores            keeps each on the processor cores in `cores`. Undo puts back the ones each could use. Tier 1.
//   eco / ecoOff     efficiency mode as Task Manager sets it: Windows runs each at lower clocks and at the lowest priority.
//                    Undo puts back both as each had them. Tier 1.
//   pause / resume   holds each still, or lets it go on. Undo does the other to those it did it to. Tier 1.
//   close            asks the app's windows to close, as their X does. The app may ask to save first, so a window still
//                    open afterwards isn't a failure. Nothing to undo. Tier 1.

using System.ComponentModel;
using System.Diagnostics;
using System.Numerics;
using System.Runtime.InteropServices;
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
        ["close"] = (1, "An app with unsaved work asks you about it first."),
        ["priority"] = (1, "Undo sets it back. It goes back by itself when the app restarts."),
        ["cores"] = (1, "Undo sets it back. It goes back by itself when the app restarts."),
        ["eco"] = (1, "It can make the app slow to answer. Undo turns it off again."),
        ["ecoOff"] = (1, "Undo turns it on again."),
        ["pause"] = (1, "A game or call that is online can drop while it's paused. Undo resumes it."),
        ["resume"] = (1, "Undo pauses it again."),
    };
    const string ActionWords = "action must be end, restartExplorer, lower, normal, close, priority, cores, eco, ecoOff, pause or resume.";
    const string AtHigh = "At High, it can make your other apps stutter.";
    /// What `priority` can set. Realtime is left out, since an app at Realtime can freeze the mouse and Windows itself.
    static readonly Dictionary<string, ProcessPriorityClass> Settable = new(StringComparer.Ordinal)
    {
        ["High"] = ProcessPriorityClass.High, ["Above normal"] = ProcessPriorityClass.AboveNormal, ["Normal"] = ProcessPriorityClass.Normal,
        ["Below normal"] = ProcessPriorityClass.BelowNormal, ["Idle"] = ProcessPriorityClass.Idle,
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
        if (!Actions.TryGetValue(action, out var a)) throw new RigException(ActionWords);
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
        string[] why = [a.Why];
        if (action == "priority")
        {
            string to = Text(op, "to");
            if (!Settable.ContainsKey(to)) throw new RigException("to must be High, Above normal, Normal, Below normal or Idle.");
            kept["to"] = to;
            if (to == "High") why = [a.Why, AtHigh];
        }
        if (action == "cores")
        {
            var cores = new SortedSet<int>();
            foreach (var n in op["cores"] as JsonArray ?? [])
            {
                double d = n is JsonValue v && n.GetValueKind() == System.Text.Json.JsonValueKind.Number ? Json.Num(v, -1) : -1;
                if (d != Math.Floor(d) || d is < 0 or > 63) { cores.Clear(); break; }
                cores.Add((int)d);
            }
            if (cores.Count == 0) throw new RigException("cores must list processor cores by number, 0 to 63.");
            kept["cores"] = new JsonArray(cores.Select(x => (JsonNode)JsonValue.Create(x)).ToArray());
        }
        if (op["since"] is JsonNode since)
        {
            double d = since.GetValueKind() == System.Text.Json.JsonValueKind.Number ? Json.Num(since, -1) : -1;
            if (d != Math.Floor(d) || d is <= 0 or > 8.64e15) throw new RigException("since must be a time, in whole milliseconds.");
            kept["since"] = (long)d;
        }
        return new NativeCheck(kept, a.Tier, why, []);
    }

    static string Exe0(JsonObject op) => Text(op, "exe");
    static string Title(JsonObject op) { string n = Exe0(op); return n.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? n[..^4] : n; }

    /// The web view that draws Rig's own window, by process id: ending or pausing it would take Rig, and its Undo, away.
    static HashSet<int> RigViews()
    {
        var by = new Dictionary<int, Proc>();
        foreach (var p in ProcTable.Read()) by[p.Pid] = p;
        return by.Values.Where(p => p.Exe.Equals(WebView, StringComparison.OrdinalIgnoreCase) && Under(p)).Select(p => p.Pid).ToHashSet();
        bool Under(Proc p)
        {
            for (int i = 0; i < 16 && by.TryGetValue(p.Parent, out var up) && up.Created <= p.Created; i++, p = up) if (RigOwn.IsMatch(up.Exe)) return true;
            return false;
        }
    }
    const string WebView = "msedgewebview2.exe";

    /// Whether a process started after `since`: another one, on a process id that was given out again.
    static bool Newer(Process p, double since)
    {
        if (since <= 0) return false;
        try { return new DateTimeOffset(p.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds() > since + 1; }
        catch (Exception e) when (e is Win32Exception or InvalidOperationException or NotSupportedException) { return false; }
    }

    /// The op's processes that still run one of its programs, in this session, Windows' own and Rig's left out. In op order.
    internal static List<Process> Mine(JsonObject op)
    {
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { Exe0(op) };
        if (op["also"] is JsonArray also) foreach (var n in also) if (n is JsonValue v && v.TryGetValue(out string? s)) names.Add(s);
        int session = Process.GetCurrentProcess().SessionId;
        double since = Json.Num(op["since"], 0);
        var rig = names.Contains(WebView) ? RigViews() : [];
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
            if (ok && !rig.Contains(pid) && !Newer(p, since)) list.Add(p); else p.Dispose();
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

    // ----- Cores, efficiency mode and held still -----

    const uint QueryLimited = 0x1000, SetInformation = 0x200, SuspendResume = 0x800;
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessAffinityMask(IntPtr h, out nuint mine, out nuint pc);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetProcessAffinityMask(IntPtr h, nuint mask);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetProcessInformation(IntPtr h, int kind, ref ProcTable.Throttling info, int size);
    [DllImport("kernel32.dll", SetLastError = true)] static extern uint GetPriorityClass(IntPtr h);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetPriorityClass(IntPtr h, uint cls);
    [DllImport("ntdll.dll")] static extern int NtSuspendProcess(IntPtr h);
    [DllImport("ntdll.dll")] static extern int NtResumeProcess(IntPtr h);
    [DllImport("user32.dll", SetLastError = true)] static extern bool PostMessageW(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);

    /// Does something with a process opened for just that, or gives the default when Windows won't open it.
    static T? With<T>(Process p, uint access, Func<IntPtr, T?> act)
    {
        IntPtr h = OpenProcess(access, false, p.Id);
        if (h == IntPtr.Zero) return default;
        try { return act(h); } finally { CloseHandle(h); }
    }

    static (ulong Mine, ulong Pc)? CoresOf(Process p) => With<(ulong, ulong)?>(p, QueryLimited, h => GetProcessAffinityMask(h, out nuint mine, out nuint pc) && mine != 0 ? ((ulong)mine, (ulong)pc) : null);

    /// Cores by number, as short as they go: "0-3, 6", or "all 16". coreList in running.ts writes them the same way.
    internal static string CoreWords(ulong mine, ulong pc)
    {
        int all = BitOperations.PopCount(pc);
        if ((mine & pc) == pc) return $"all {all}";
        var runs = new List<string>();
        for (int i = 0; i < 64; i++)
        {
            if ((mine >> i & 1) == 0) continue;
            int from = i;
            while (i < 63 && (mine >> (i + 1) & 1) != 0) i++;
            runs.Add(from == i ? $"{from}" : $"{from}-{i}");
        }
        return $"{string.Join(", ", runs)} of {all}";
    }

    static ulong Wanted(JsonObject op) => (op["cores"] as JsonArray ?? []).Aggregate(0UL, (m, n) => m | 1UL << (int)Json.Num(n, 0));

    static bool? EcoOf(Process p) => With(p, QueryLimited, h => ProcTable.Eco(h));

    /// Which of these are held still, as Windows' own table has it.
    static HashSet<int> Paused(List<Process> list)
    {
        var ids = list.Select(p => p.Id).ToHashSet();
        return ProcTable.Read().Where(p => p.Suspended && ids.Contains(p.Pid)).Select(p => p.Pid).ToHashSet();
    }

    /// The windows these processes have open now.
    static List<IntPtr> WindowsOf(List<Process> list)
    {
        var ids = list.Select(p => p.Id).ToHashSet();
        var all = new List<IntPtr>();
        Running.EachWindow((hwnd, pid, _) => { if (ids.Contains(pid)) all.Add(hwnd); });
        return all;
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
            // Closed when none of its windows is left: some apps stay on behind them, by the clock.
            case "close":
            {
                var mine = Mine(op);
                try { return $"{exe}: {(WindowsOf(mine).Count > 0 ? "running" : "not running")}"; } finally { Done(mine); }
            }
            case var action:
            {
                var mine = Mine(op);
                try
                {
                    if (mine.Count == 0) return $"{exe}: not running";
                    if (action == "cores") return $"{exe}: {(mine.Select(CoresOf).FirstOrDefault(x => x != null) is var (now, pc) ? $"cores {CoreWords(now, pc)}" : "running")}";
                    if (action is "eco" or "ecoOff") return $"{exe}: efficiency {(mine.Select(EcoOf).FirstOrDefault(x => x != null) == true ? "on" : "off")}";
                    if (action is "pause" or "resume") return $"{exe}: {(Paused(mine).Contains(mine[0].Id) ? "paused" : "running")}";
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
                case "close":
                {
                    var open = WindowsOf(mine);
                    if (open.Count == 0) throw new RigException($"{Title(op)} has no window open to close. End it instead.");
                    int asked = open.Count(w => PostMessageW(w, 0x10, 0, 0)); // WM_CLOSE
                    if (asked == 0) throw new RigException($"Windows didn't let Rig close {Title(op)}: it runs as administrator. Close it from its own window.");
                    var until = Stopwatch.StartNew();
                    while (until.ElapsedMilliseconds < 3000 && WindowsOf(mine).Count > 0) Thread.Sleep(150);
                    return new JsonObject { ["asked"] = asked };
                }
                case "lower":
                case "normal":
                case "priority":
                {
                    var to = action == "lower" ? ProcessPriorityClass.BelowNormal : action == "normal" ? ProcessPriorityClass.Normal : Settable[Text(op, "to")];
                    return Each(op, mine, $"change {Title(op)}'s priority", p =>
                    {
                        var was = p.PriorityClass;
                        p.PriorityClass = to;
                        return (int)was;
                    });
                }
                case "cores":
                    return Each(op, mine, $"choose {Title(op)}'s cores", p => With<JsonNode>(p, QueryLimited | SetInformation, h =>
                    {
                        if (!GetProcessAffinityMask(h, out nuint was, out nuint pc) || was == 0) return null;
                        ulong want = Wanted(op) & pc;
                        if (want == 0) throw new RigException($"This PC has {BitOperations.PopCount((ulong)pc)} processor cores, so it has none of those.");
                        return SetProcessAffinityMask(h, (nuint)want) ? Hex(was) : null;
                    }));
                case "eco":
                case "ecoOff":
                    return Each(op, mine, $"change {Title(op)}'s efficiency mode", p => With<JsonNode>(p, QueryLimited | SetInformation, h =>
                    {
                        if (ProcTable.ThrottlingOf(h) is not { } was) return null;
                        uint priority = GetPriorityClass(h);
                        // On: held to lower clocks and last in line, as Task Manager's own switch does. Off: Windows decides again.
                        if (!Throttle(h, action == "eco" ? was.Control | ProcTable.ExecutionSpeed : was.Control & ~ProcTable.ExecutionSpeed, action == "eco" ? was.State | ProcTable.ExecutionSpeed : was.State & ~ProcTable.ExecutionSpeed)) return null;
                        if (action == "eco") SetPriorityClass(h, (uint)ProcessPriorityClass.Idle);
                        else if (priority == (uint)ProcessPriorityClass.Idle) SetPriorityClass(h, (uint)ProcessPriorityClass.Normal);
                        return new JsonObject { ["control"] = was.Control, ["state"] = was.State, ["priority"] = priority };
                    }));
                case "pause":
                case "resume":
                {
                    // One already as asked stays so after Undo too, so it's left out.
                    var paused = Paused(mine);
                    var change = mine.Where(p => paused.Contains(p.Id) == (action == "resume")).ToList();
                    if (change.Count == 0) return new JsonObject { ["was"] = new JsonObject() };
                    if (action == "pause") return Each(op, change, $"pause {Title(op)}", p => With<JsonNode>(p, SuspendResume, h => NtSuspendProcess(h) >= 0 ? 1 : null));
                    // Only one that really goes on counts as resumed, since Undo pauses those again. Windows holds a Store app
                    // still by itself while it's in the background, and only opening it lets it go on.
                    bool let = false;
                    var back = new JsonObject();
                    foreach (var p in change)
                        if (With<int?>(p, SuspendResume, h => Resume(p, h)) >= 0) { let = true; if (Goes(p)) back[Key(p)] = 1; }
                    if (back.Count == 0) throw new RigException(let ? $"Windows itself pauses {Title(op)} while it's in the background. Open it, and it goes on." : $"Windows didn't let Rig resume {Title(op)}: it runs as administrator.");
                    return new JsonObject { ["was"] = back };
                }
                default:
                    throw new RigException(ActionWords);
            }
        }
        finally { Done(mine); }
    }

    static JsonNode Hex(nuint mask) => JsonValue.Create(((ulong)mask).ToString("X", System.Globalization.CultureInfo.InvariantCulture))!;
    static bool Throttle(IntPtr h, uint control, uint state)
    {
        var to = new ProcTable.Throttling { Version = 1, Control = control, State = state & control };
        return SetProcessInformation(h, ProcTable.ProcessPowerThrottling, ref to, Marshal.SizeOf<ProcTable.Throttling>());
    }

    /// Lets a process go on. One paused more than once, by Rig and by something else, needs as many goes.
    static int Resume(Process p, IntPtr h)
    {
        int said = NtResumeProcess(h);
        for (int i = 0; i < 8 && said >= 0 && Paused([p]).Count > 0; i++) said = NtResumeProcess(h);
        return said;
    }

    /// Whether it goes on, given a moment for Windows to wake it.
    static bool Goes(Process p)
    {
        for (int i = 0; i < 8; i++) { if (Paused([p]).Count == 0) return true; Thread.Sleep(50); }
        return false;
    }

    static string Key(Process p) => p.Id.ToString(System.Globalization.CultureInfo.InvariantCulture);

    /// Changes each process and keeps what each had, by process id. One Windows doesn't let Rig change is left as it is; when
    /// that's all of them, nothing changed and it says so.
    static JsonObject Each(JsonObject op, List<Process> mine, string what, Func<Process, JsonNode?> change)
    {
        var back = new JsonObject();
        foreach (var p in mine)
        {
            try { if (change(p) is JsonNode was) back[Key(p)] = was; }
            catch (Exception e) when (e is Win32Exception or InvalidOperationException) { }
        }
        if (back.Count == 0) throw new RigException($"Windows didn't let Rig {what}: it runs as administrator.");
        return new JsonObject { ["was"] = back };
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
            // The app may be asking whether to save, which is what closing it is for. The line read back says if it's still open.
            case "close": return null;
            default:
            {
                var mine = Mine(op);
                try
                {
                    if (mine.Count == 0) return "It isn't running anymore.";
                    switch (action)
                    {
                        case "cores":
                            return mine.Select(CoresOf).FirstOrDefault(x => x != null) is var (now, pc) && now != (Wanted(op) & pc) ? $"It reads {CoreWords(now, pc)}." : null;
                        case "eco":
                        case "ecoOff":
                            return mine.Select(EcoOf).FirstOrDefault(x => x != null) is bool on && on != (action == "eco") ? $"Its efficiency mode reads {(on ? "on" : "off")}." : null;
                        case "pause":
                        case "resume":
                        {
                            // Windows stops a busy thread at its next chance, so it gets a moment.
                            bool want = action == "pause", held = !want;
                            for (int i = 0; i < 10 && held != want; i++) { if (i > 0) Thread.Sleep(150); held = Paused(mine).Contains(mine[0].Id); }
                            return held == want ? null : want ? "It's still running." : "It's still paused.";
                        }
                    }
                    string wanted = action == "lower" ? "Below normal" : action == "normal" ? "Normal" : Text(op, "to");
                    string? reads = mine.Select(PriorityOf).FirstOrDefault(x => x != null);
                    return reads == null || reads == wanted ? null : $"Its priority reads {reads}.";
                }
                finally { Done(mine); }
            }
        }
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        string action = Text(op, "action");
        if (action is "end" or "restartExplorer" or "close") throw new RigException(NoUndo);
        if (back["was"] is not JsonObject was) throw new RigException("Rig didn't keep what it had, so it can't put it back.");
        var mine = Mine(op);
        try
        {
            if (mine.Count == 0) throw new RigException($"{Title(op)} isn't running anymore. It starts the usual way next time.");
            foreach (var p in mine)
            {
                if (was[Key(p)] is not JsonNode n) continue;
                try
                {
                    switch (action)
                    {
                        case "cores":
                            if (ulong.TryParse(n.ToString(), System.Globalization.NumberStyles.HexNumber, System.Globalization.CultureInfo.InvariantCulture, out ulong mask) && mask != 0) With(p, SetInformation, h => SetProcessAffinityMask(h, (nuint)mask));
                            break;
                        case "eco":
                        case "ecoOff":
                            With(p, QueryLimited | SetInformation, h =>
                            {
                                Throttle(h, (uint)Json.Num(n["control"], 0), (uint)Json.Num(n["state"], 0));
                                return Json.Num(n["priority"], 0) is > 0 and var cls && SetPriorityClass(h, (uint)cls);
                            });
                            break;
                        case "pause": With(p, SuspendResume, h => NtResumeProcess(h) >= 0); break;
                        case "resume": With(p, SuspendResume, h => NtSuspendProcess(h) >= 0); break;
                        default: p.PriorityClass = (ProcessPriorityClass)(int)Json.Num(n, (int)ProcessPriorityClass.Normal); break;
                    }
                }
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
            foreach (var (raw, want) in new (JsonObject, string)[]
            {
                (new() { ["action"] = "priority", ["to"] = "Realtime" }, "to must be High, Above normal, Normal, Below normal or Idle."), (new() { ["action"] = "priority" }, "to must be High, Above normal, Normal, Below normal or Idle."),
                (new() { ["action"] = "cores" }, "cores must list processor cores by number, 0 to 63."), (new() { ["action"] = "cores", ["cores"] = new JsonArray(0, 64) }, "cores must list processor cores by number, 0 to 63."),
                (new() { ["action"] = "cores", ["cores"] = new JsonArray("1") }, "cores must list processor cores by number, 0 to 63."), (new() { ["action"] = "suspend" }, ActionWords),
            })
            {
                (raw["name"], raw["exe"], raw["pids"]) = (OpName, "chrome.exe", new JsonArray(700));
                try { step.Check(raw); problems.Add($"appProcess took {raw.ToJsonString()}"); } catch (RigException e) { if (e.Message != want) problems.Add($"appProcess's refusal said: {e.Message}"); }
            }
            foreach (string action in new[] { "close", "priority", "cores", "eco", "ecoOff", "pause", "resume" })
                foreach (string exe in new[] { "csrss.exe", "svchost.exe", "explorer.exe", "Rig.exe" })
                    if (Refusal(action, exe, []) == null) problems.Add($"appProcess took {action} on {exe}");
            var high = step.Check(new JsonObject { ["name"] = OpName, ["action"] = "priority", ["exe"] = "chrome.exe", ["pids"] = new JsonArray(700), ["to"] = "High", ["cores"] = new JsonArray(1) });
            if (high.Tier != 1 || high.Reasons.Count != 2 || high.Op["cores"] != null || Text(high.Op, "to") != "High") problems.Add("appProcess's priority check is off");
            if (step.Check(new JsonObject { ["name"] = OpName, ["action"] = "cores", ["exe"] = "chrome.exe", ["pids"] = new JsonArray(700), ["cores"] = new JsonArray(3, 0, 1, 1) }).Op["cores"]!.ToJsonString() != "[0,1,3]") problems.Add("appProcess's cores aren't in order, once each");
            if (CoreWords(0b1001111, 0xFFFF) != "0-3, 6 of 16" || CoreWords(0xFFFF, 0xFFFF) != "all 16" || CoreWords(1UL << 63, ulong.MaxValue) != "63 of 64") problems.Add($"appProcess writes cores as {CoreWords(0b1001111, 0xFFFF)}");
            try { step.Undo(kept.Op, []); problems.Add("appProcess's undo of an end didn't refuse"); } catch (RigException) { }

            // A test process of the helper's own: ping waiting on itself for two minutes.
            test = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "PING.EXE"), "-n 120 127.0.0.1") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true })!;
            // It starts at the helper's own priority, which a CI runner may have lowered; the test starts from Normal.
            test.PriorityClass = ProcessPriorityClass.Normal;
            Thread.Sleep(500);
            var r = Running.Read();
            if (!r.Apps.Any(a => a.Pids.Contains(test.Id) && a.Exe.Equals("ping.exe", StringComparison.OrdinalIgnoreCase))) problems.Add("Right now didn't list the self-test's ping");
            JsonObject Op(string action) => step.Check(new JsonObject { ["name"] = OpName, ["action"] = action, ["exe"] = "PING.EXE", ["pids"] = new JsonArray(test.Id, 4242424) }).Op;
            var lower = Op("lower");
            if (step.Preview(lower) != "ping.exe: priority Normal") problems.Add($"appProcess read the ping's priority as \"{step.Preview(lower)}\"");
            var back = step.Apply(lower);
            if (step.Preview(lower) != "ping.exe: priority Below normal" || step.Verify(lower) != null) problems.Add($"appProcess's lower read back as \"{step.Preview(lower)}\"");
            step.Undo(lower, back);
            if (step.Preview(lower) != "ping.exe: priority Normal") problems.Add($"appProcess's undo left the priority at \"{step.Preview(lower)}\"");
            JsonObject With(string action, string key, JsonNode value) => step.Check(new JsonObject { ["name"] = OpName, ["action"] = action, ["exe"] = "PING.EXE", ["pids"] = new JsonArray(test.Id), [key] = value }).Op;
            // Picked before this one started, on the same process id: another process, so it's left alone.
            double began = new DateTimeOffset(test.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds();
            foreach (var (since, reads) in new[] { (began, "running"), (began - 60_000, "not running") })
                if (step.Preview(With("end", "since", since)) != $"ping.exe: {reads}") problems.Add($"appProcess, for a process that was picked {began - since} ms before it started, read \"{step.Preview(With("end", "since", since))}\"");
            int cores = Environment.ProcessorCount;
            // Each change, what it reads before and after, and that Undo brings the first back.
            foreach (var (op, was, now) in new[]
            {
                (With("priority", "to", "High"), "priority Normal", "priority High"),
                (With("priority", "to", "Idle"), "priority Normal", "priority Idle"),
                (With("cores", "cores", new JsonArray(0)), $"cores all {cores}", cores > 1 ? $"cores 0 of {cores}" : "cores all 1"),
                (With("cores", "cores", new JsonArray(Enumerable.Range(0, 64).Select(i => (JsonNode)i).ToArray())), $"cores all {cores}", $"cores all {cores}"),
                (Op("eco"), "efficiency off", "efficiency on"),
                (Op("pause"), "running", "paused"),
            })
            {
                string name = Text(op, "action"), read = step.Preview(op);
                if (read != $"ping.exe: {was}") problems.Add($"appProcess's {name} read \"{read}\" before it");
                var had = step.Apply(op);
                if (step.Verify(op) is string wrong) problems.Add($"appProcess's {name} didn't hold: {wrong}");
                if (step.Preview(op) is var after && after != $"ping.exe: {now}") problems.Add($"appProcess's {name} read \"{after}\" after it");
                // The other way round from here: off from on, resumed from paused, and each back again.
                if (name is "eco" or "pause")
                {
                    var other = Op(name == "eco" ? "ecoOff" : "resume");
                    var otherHad = step.Apply(other);
                    if (step.Verify(other) != null || step.Preview(other) != $"ping.exe: {was}") problems.Add($"appProcess's {Text(other, "action")} read \"{step.Preview(other)}\"");
                    step.Undo(other, otherHad);
                    if (step.Verify(op) != null) problems.Add($"appProcess's undo of {Text(other, "action")} read \"{step.Preview(op)}\"");
                }
                step.Undo(op, had);
                if (name == "pause") Thread.Sleep(300);
                if (step.Preview(op) is var undone && undone != $"ping.exe: {was}") problems.Add($"appProcess's undo of {name} read \"{undone}\"");
            }
            if (step.Preview(lower) != "ping.exe: priority Normal") problems.Add($"appProcess's undo of efficiency mode left the priority at \"{step.Preview(lower)}\"");
            if (cores < 64)
                try { step.Apply(With("cores", "cores", new JsonArray(63))); problems.Add("appProcess kept an app on a core this PC doesn't have"); } catch (RigException) { }
            try { step.Apply(Op("close")); problems.Add("appProcess closed a program with no window"); } catch (RigException e) { if (!e.Message.Contains("no window", StringComparison.Ordinal)) problems.Add($"appProcess's close with no window said: {e.Message}"); }
            problems.AddRange(CloseChecks(step));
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

    /// Character Map, a small program every Windows has, started and asked to close the way its X does.
    static IEnumerable<string> CloseChecks(AppProcessStep step)
    {
        string exe = Path.Combine(Environment.SystemDirectory, "charmap.exe");
        if (!File.Exists(exe)) { Running.Note["close"] = "this PC has no Character Map to close"; yield break; }
        using var app = Process.Start(new ProcessStartInfo(exe) { UseShellExecute = false })!;
        try
        {
            var op = step.Check(new JsonObject { ["name"] = OpName, ["action"] = "close", ["exe"] = "charmap.exe", ["pids"] = new JsonArray(app.Id) }).Op;
            for (int i = 0; i < 50 && step.Preview(op) != "charmap.exe: running"; i++) Thread.Sleep(200);
            if (step.Preview(op) != "charmap.exe: running") { Running.Note["close"] = "Character Map opened no window here"; yield break; }
            var back = step.Apply(op);
            if (step.Verify(op) != null || step.Preview(op) != "charmap.exe: not running") yield return $"appProcess's close read \"{step.Preview(op)}\" after it";
            if (!app.WaitForExit(5000)) yield return "appProcess's close left the app running";
            string? undo = null;
            try { step.Undo(op, back); } catch (RigException e) { undo = e.Message; }
            if (undo != NoUndo) yield return "appProcess's undo of a close didn't refuse";
            Running.Note["close"] = "closed Character Map";
        }
        finally { try { if (!app.HasExited) app.Kill(); } catch (InvalidOperationException) { } }
    }
}
