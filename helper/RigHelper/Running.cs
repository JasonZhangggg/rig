// Right now: every app running on the PC this moment, the way Task Manager groups it (RunningRead in
// packages/core/src/running.ts). Read-only.
//
// Every process comes from Windows' own table (ProcTable.cs) and is sent too, one by one, under its app. Processes of one
// program are one app (Chrome's many processes); a windowless process that a windowed app started joins that app (Steam's
// web helper under Steam), but never one that File Explorer or Windows itself started, since that is everything. Windows'
// own window list gives each app's window titles and whether Windows marks one as not responding (IsHungAppWindow); a Store
// app's window belongs to its own process, not to the frame host that draws it. The name, maker and icon are the program's
// own, as Windows shows them. Memory is what only the app uses, as Task Manager counts it.
//
// Processor and drive shares are over the time since the last read: the Right now view reads every two seconds; a
// first read, or one after a long pause, waits a moment between two samples. Graphics shares come from AppGraphics.cs and
// network from AppNet.cs.

using System.Diagnostics;
using System.IO.Compression;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;

namespace Rig.Helper;

public static class Running
{
    /// Icons are read for every app with a window and this many of the busiest others.
    const int IconsForBackground = 40;
    static readonly TimeSpan SampleAgain = TimeSpan.FromSeconds(30);

    /// One process: RunningProc in running.ts.
    public sealed record ProcDto(int Pid, int? Parent, string Exe, string Name, double Cpu, double MemMb, double DiskKBps, double? NetKBps, double? Gpu, string? GpuEngine, double? GpuMemMb,
        double? CommitMb, int? Threads, int? Handles, string? Priority, bool? Eco, bool? Suspended, bool? Admin, string? User, long? Started, double? CpuS, string? Kind, bool? Window);
    /// Windows runs services in these, some of them as the person who is signed in, so where the first one runs says nothing.
    const string Hosts = "svchost.exe";
    public sealed record AppDto(string Key, string Name, string Exe, string[]? Also, string? Icon, int[] Pids, double Cpu, long MemMb, double DiskKBps, double? Gpu, string[] Windows, bool? Hung, string? Priority, bool? Service,
        ProcDto[] Procs, string? Publisher, string? Path, double? NetKBps, string? GpuEngine, double? GpuMemMb, bool? Eco, bool? Suspended, bool? Admin);
    public sealed record TotalsDto(double Cpu, long MemUsedMb, long MemTotalMb, double DiskKBps, double? Gpu, double? NetDownKBps, double? NetUpKBps, int Threads, int Handles, long UpMs);
    public sealed record ReadDto(long At, List<AppDto> Apps, TotalsDto Totals, int Processes);

    /// What the self-test saw, for the record beside its result: what a PC or a CI runner doesn't have is written here, not failed.
    public static readonly JsonObject Note = [];

    static readonly object gate = new();
    static Dictionary<(int, long), (long Cpu, ulong Disk)>? last;
    static readonly AppGraphics graphics = new();
    static long lastAt;
    static (long Rx, long Tx)? lastNet;
    static long lastNetAt;

    /// Programs a windowless process is never grouped under: everything a person starts is File Explorer's child, and
    /// Windows' own hosts start many unrelated things.
    static readonly HashSet<string> NoParent = new(StringComparer.OrdinalIgnoreCase)
    {
        "explorer.exe", "svchost.exe", "services.exe", "wininit.exe", "winlogon.exe", "csrss.exe", "smss.exe", "lsass.exe", "sihost.exe",
        "applicationframehost.exe", "runtimebroker.exe", "dllhost.exe", "taskhostw.exe", "cmd.exe", "powershell.exe", "pwsh.exe", "windowsterminal.exe", "conhost.exe",
        "system", "registry", "righelper.exe",
    };
    static readonly HashSet<string> NoExe = new(StringComparer.OrdinalIgnoreCase) { "System", "Registry", "Memory Compression", "Secure System" };

    public static ReadDto Read()
    {
        lock (gate)
        {
            if (last == null || Stopwatch.GetElapsedTime(lastAt) > SampleAgain)
            {
                last = Ticks(ProcTable.Read());
                lastAt = Stopwatch.GetTimestamp();
                graphics.Read();
                AppNet.Read();
                Thread.Sleep(350);
            }
            var now = ProcTable.Read();
            double ms = Math.Max(1, Stopwatch.GetElapsedTime(lastAt).TotalMilliseconds);
            var before = last;
            last = Ticks(now);
            lastAt = Stopwatch.GetTimestamp();
            var gpu = graphics.Read();
            var net = AppNet.Read();
            var about = ProcTable.About(now);
            var (windows, hung) = Windows();
            var groups = GroupApps(now.Select(p => (p.Pid, p.Parent, p.Exe, p.Created, windows.TryGetValue(p.Pid, out var w) ? w.Count : 0)).ToList());
            var byPid = now.ToDictionary(p => p.Pid);
            double whole = ms * 10_000 * Math.Max(1, Environment.ProcessorCount);
            double Cpu(Proc p) => before.TryGetValue((p.Pid, p.Created), out var b) ? Math.Clamp((p.CpuTicks - b.Cpu) / whole * 100, 0, 100) : 0;
            double Disk(Proc p) => before.TryGetValue((p.Pid, p.Created), out var b) && p.DiskBytes >= b.Disk ? (p.DiskBytes - b.Disk) / 1024.0 / (ms / 1000) : 0;
            static bool? Yes(bool v) => v ? true : null;
            static double Mb(double bytes) => Math.Round(bytes / (1024 * 1024), 1);

            ProcDto One(Proc p)
            {
                var (what, state) = about[p.Pid];
                var g = gpu?.GetValueOrDefault(p.Pid);
                return new ProcDto(p.Pid, p.Parent > 0 ? p.Parent : null, p.Exe, what.Name, Math.Round(Cpu(p), 1), Mb(p.MemBytes), Math.Round(Disk(p), 1), net?.GetValueOrDefault(p.Pid),
                    g != null ? Math.Round(g.Share, 1) : null, g?.Engine, g is { MemBytes: > 0 } ? Mb(g.MemBytes) : null,
                    p.CommitBytes > 0 ? Mb(p.CommitBytes) : null, p.Threads, p.Handles, PriorityWords(state.Priority), Yes(state.Eco), Yes(p.Suspended), Yes(what.Admin), what.User,
                    p.Created > UnixEpochFileTime ? (p.Created - UnixEpochFileTime) / 10_000 : null, Math.Round(p.CpuTicks / 1e7, 1), what.Kind, Yes(windows.ContainsKey(p.Pid)));
            }

            sessions = now.GroupBy(p => p.Session).ToDictionary(g => g.Key, g => new Use(Math.Round(Math.Min(100, g.Sum(Cpu)), 1), Mb(g.Sum(p => p.MemBytes)), g.Count()));

            var apps = new List<(AppDto App, double Score)>();
            foreach (var g in groups)
            {
                var mine = g.Pids.Select(pid => byPid[pid]).ToList();
                var main = mine[0];
                var what = about[main.Pid].Is;
                var use = new GraphicsUse();
                bool anyGpu = false;
                foreach (var p in mine) if (gpu != null && gpu.TryGetValue(p.Pid, out var u)) { use.Add(u); anyGpu = true; }
                var titles = g.Pids.SelectMany(pid => windows.TryGetValue(pid, out var w) ? w : []).Distinct().Take(12).ToArray();
                double cpu = Math.Round(Math.Min(100, mine.Sum(Cpu)), 1), disk = Math.Round(mine.Sum(Disk), 1);
                long memMb = mine.Sum(p => p.MemBytes) / (1024 * 1024);
                double? share = anyGpu ? Math.Round(use.Share) : null;
                var also = g.Exes.Where(e => !e.Equals(main.Exe, StringComparison.OrdinalIgnoreCase)).Select(e => e.ToLowerInvariant()).Distinct().Take(8).ToArray();
                var procs = mine.Select(One).ToArray();
                var app = new AppDto(
                    main.Exe.ToLowerInvariant(), what.Name, main.Exe, also.Length > 0 ? also : null, null, g.Pids.ToArray(),
                    cpu, memMb, disk, share, titles,
                    Yes(g.Pids.Any(hung.Contains)), PriorityWords(about[main.Pid].Now.Priority), Yes(main.Session == 0 || Hosts.Equals(main.Exe, StringComparison.OrdinalIgnoreCase)),
                    procs, what.Publisher, what.Path, net != null ? Math.Round(mine.Sum(p => net.GetValueOrDefault(p.Pid)), 1) : null, use.Engine, use.MemBytes > 0 ? Mb(use.MemBytes) : null,
                    Yes(procs.Any(p => p.Eco == true)), Yes(procs.Any(p => p.Suspended == true)), Yes(procs.Any(p => p.Admin == true)));
                apps.Add((app, cpu * 3 + memMb / 200.0 + disk / 500 + (share ?? 0) * 3));
            }
            var ordered = apps.OrderByDescending(a => a.App.Windows.Length > 0).ThenByDescending(a => a.Score).Select(a => a.App).ToList();
            int icons = ordered.Count(a => a.Windows.Length > 0) + IconsForBackground;
            var list = ordered.Select((a, i) => i < icons && a.Path != null ? a with { Icon = Icons.Of(a.Path) } : a).ToList();

            var mem2 = new MEMORYSTATUSEX { dwLength = (uint)Marshal.SizeOf<MEMORYSTATUSEX>() };
            bool memOk = GlobalMemoryStatusEx(ref mem2);
            var (down, up) = Net();
            var totals = new TotalsDto(
                Math.Round(Math.Min(100, now.Sum(Cpu)), 1),
                memOk ? (long)((mem2.ullTotalPhys - mem2.ullAvailPhys) / (1024 * 1024)) : list.Sum(a => a.MemMb),
                memOk ? (long)(mem2.ullTotalPhys / (1024 * 1024)) : 0,
                Math.Round(now.Sum(Disk), 1),
                gpu != null ? Math.Round(AppGraphics.Total(gpu.Values)) : null,
                down, up, now.Sum(p => p.Threads), now.Sum(p => p.Handles), Environment.TickCount64);
            return new ReadDto(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), list, totals, now.Count);
        }
    }

    /// What one sign-in's programs use together.
    public sealed record Use(double Cpu, double MemMb, int Processes);
    static Dictionary<int, Use> sessions = [];

    /// What each sign-in's programs use, from the last read of the apps, or a new one when that's not from just now.
    public static Dictionary<int, Use> BySession()
    {
        lock (gate)
        {
            if (sessions.Count == 0 || Stopwatch.GetElapsedTime(lastAt).TotalSeconds > 5) Read();
            return sessions;
        }
    }

    /// The first moment of 1970 as Windows counts time.
    const long UnixEpochFileTime = 116_444_736_000_000_000;

    static Dictionary<(int, long), (long, ulong)> Ticks(List<Proc> list)
    {
        var d = new Dictionary<(int, long), (long, ulong)>(list.Count);
        foreach (var p in list) d[(p.Pid, p.Created)] = (p.CpuTicks, p.DiskBytes);
        return d;
    }

    /// Bytes a second down and up across the PC's network adapters, as KB/s, since the last read. Null on the first.
    static (double?, double?) Net()
    {
        try
        {
            long rx = 0, tx = 0;
            foreach (var n in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (n.OperationalStatus != OperationalStatus.Up || n.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) continue;
                var s = n.GetIPStatistics();
                rx += s.BytesReceived;
                tx += s.BytesSent;
            }
            var was = lastNet;
            double secs = Stopwatch.GetElapsedTime(lastNetAt).TotalSeconds;
            lastNet = (rx, tx);
            lastNetAt = Stopwatch.GetTimestamp();
            if (was is not (long r0, long t0) || secs <= 0) return (null, null);
            return (Math.Round(Math.Max(0, rx - r0) / 1024.0 / secs, 1), Math.Round(Math.Max(0, tx - t0) / 1024.0 / secs, 1));
        }
        catch { return (null, null); }
    }

    // ----- Grouping (pure, so the self-test can check it) -----

    public sealed record Group(List<int> Pids, List<string> Exes);

    /// Processes into apps: one per program, then each windowless process that a windowed app started (up to three
    /// steps up, each parent older than its child) moves into that app. The process with a window comes first.
    public static List<Group> GroupApps(IReadOnlyList<(int Pid, int Parent, string Exe, long Created, int Windows)> procs)
    {
        var byPid = new Dictionary<int, (int Pid, int Parent, string Exe, long Created, int Windows)>();
        foreach (var p in procs) byPid[p.Pid] = p;
        var windowedExe = procs.Where(p => p.Windows > 0).Select(p => p.Exe).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var home = new Dictionary<int, string>();
        foreach (var p in procs)
        {
            home[p.Pid] = p.Exe;
            if (windowedExe.Contains(p.Exe) || NoParent.Contains(p.Exe) || NoExe.Contains(p.Exe)) continue;
            var child = p;
            for (int hop = 0; hop < 3; hop++)
            {
                if (!byPid.TryGetValue(child.Parent, out var parent) || parent.Pid == child.Pid) break;
                if (parent.Created != 0 && child.Created != 0 && parent.Created > child.Created) break;
                if (NoParent.Contains(parent.Exe)) break;
                if (windowedExe.Contains(parent.Exe)) { home[p.Pid] = parent.Exe; break; }
                child = parent;
            }
        }
        var groups = new List<Group>();
        foreach (var g in procs.GroupBy(p => home[p.Pid], StringComparer.OrdinalIgnoreCase))
        {
            var ordered = g.OrderByDescending(p => p.Windows > 0).ThenByDescending(p => p.Exe.Equals(g.Key, StringComparison.OrdinalIgnoreCase))
                .ThenBy(p => byPid.ContainsKey(p.Parent) && home.TryGetValue(p.Parent, out var h) && h.Equals(g.Key, StringComparison.OrdinalIgnoreCase)).ThenBy(p => p.Pid).ToList();
            groups.Add(new Group(ordered.Select(p => p.Pid).ToList(), ordered.Select(p => p.Exe).Distinct(StringComparer.OrdinalIgnoreCase).ToList()));
        }
        return groups;
    }

    /// Windows' words for a priority class, as packages/core/src/running.ts has them.
    public static string? PriorityWords(int? cls) => cls switch
    {
        0x40 => "Idle", 0x4000 => "Below normal", 0x20 => "Normal", 0x8000 => "Above normal", 0x80 => "High", 0x100 => "Realtime", _ => null,
    };

    // ----- Windows' window list -----

    delegate bool EnumProc(IntPtr h, IntPtr l);

    /// Every window a person sees as one of an app's, with the process it belongs to and its title.
    internal static void EachWindow(Action<IntPtr, int, string> each)
    {
        EnumWindows((h, _) =>
        {
            if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true;
            if (((long)GetWindowLongPtrW(h, -20) & 0x80) != 0) return true;
            if (DwmGetWindowAttribute(h, 14, out int cloaked, 4) == 0 && cloaked != 0) return true;
            var sb = new StringBuilder(256);
            // InternalGetWindowText never sends the window a message, so a frozen app can't hold the read.
            if (InternalGetWindowText(h, sb, sb.Capacity) <= 0) return true;
            GetWindowThreadProcessId(h, out uint owner);
            int pid = (int)owner;
            // A Store app's window is drawn by the frame host; its own process owns the window inside.
            if (Native.ProcessImage(pid) is string img && img.EndsWith("\\ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase))
            {
                int inner = 0;
                EnumChildWindows(h, (c, _) => { GetWindowThreadProcessId(c, out uint cp); if (cp != owner) { inner = (int)cp; return false; } return true; }, IntPtr.Zero);
                if (inner != 0) pid = inner;
            }
            each(h, pid, sb.ToString());
            return true;
        }, IntPtr.Zero);
    }

    /// Each process's visible top-level windows by title, and the processes with a window Windows marks as not responding.
    static (Dictionary<int, List<string>>, HashSet<int>) Windows()
    {
        var titles = new Dictionary<int, List<string>>();
        var hung = new HashSet<int>();
        try
        {
            EachWindow((h, pid, title) =>
            {
                if (!titles.TryGetValue(pid, out var list)) titles[pid] = list = [];
                list.Add(title);
                if (IsHungAppWindow(h)) hung.Add(pid);
            });
        }
        catch { }
        return (titles, hung);
    }

    // ----- Interop -----

    [StructLayout(LayoutKind.Sequential)] struct MEMORYSTATUSEX { public uint dwLength, dwMemoryLoad; public ulong ullTotalPhys, ullAvailPhys, ullTotalPageFile, ullAvailPageFile, ullTotalVirtual, ullAvailVirtual, ullAvailExtendedVirtual; }

    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX m);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc proc, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] static extern IntPtr GetWindowLongPtrW(IntPtr h, int index);
    [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int InternalGetWindowText(IntPtr h, StringBuilder text, int max);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);

    /// For --selftest: grouping keeps a program's processes together, puts a windowless helper under the app that
    /// started it but never under File Explorer, and a read of this PC gives apps, totals and no duplicate rows.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        try
        {
            var g = GroupApps([
                (10, 4, "explorer.exe", 1, 1), (20, 10, "steam.exe", 2, 1), (21, 20, "steamwebhelper.exe", 3, 0), (22, 21, "steamwebhelper.exe", 4, 0),
                (30, 10, "chrome.exe", 5, 2), (31, 30, "chrome.exe", 6, 0), (40, 10, "onedrive.exe", 7, 0), (50, 99, "orphan.exe", 8, 0),
                (60, 61, "late.exe", 2, 0), (61, 10, "notepad.exe", 9, 1),
            ]);
            Group? Of(string exe) => g.FirstOrDefault(x => x.Exes.Contains(exe, StringComparer.OrdinalIgnoreCase));
            if (Of("steamwebhelper.exe") is not { } steam || steam.Pids[0] != 20 || steam.Pids.Count != 3) problems.Add("Right now didn't group Steam's web helper under Steam");
            if (Of("chrome.exe") is not { Pids: [30, 31] }) problems.Add("Right now didn't keep Chrome's processes together, window first");
            if (Of("onedrive.exe") is not { Pids: [40] } || Of("explorer.exe")!.Pids.Count != 1) problems.Add("Right now grouped something under File Explorer");
            if (Of("late.exe") is not { Pids: [60] }) problems.Add("Right now grouped a process under a parent that started after it");
            if (Of("orphan.exe") is not { Pids: [50] }) problems.Add("Right now lost a process whose parent is gone");
            if (PriorityWords(0x4000) != "Below normal" || PriorityWords(0x20) != "Normal" || PriorityWords(7) != null) problems.Add("Right now's priority words are wrong");

            problems.AddRange(ProcTable.SelfChecks());
            problems.AddRange(AppGraphics.SelfChecks());
            problems.AddRange(AppNet.SelfChecks());
            Read();
            var took = new List<long>();
            var r = Read();
            for (int i = 0; i < 3; i++) { var w = Stopwatch.StartNew(); r = Read(); took.Add(w.ElapsedMilliseconds); Thread.Sleep(200); }
            Note["readMs"] = string.Join(", ", took);
            Note["processes"] = r.Processes;
            if (took.Min() > 400) problems.Add($"Right now took {took.Min()} ms to read {r.Processes} processes");
            if (r.Apps.Count == 0 || r.Processes < 10) problems.Add($"Right now read {r.Apps.Count} apps from {r.Processes} processes");
            if (r.Totals.MemTotalMb <= 0 || r.Totals.MemUsedMb <= 0) problems.Add("Right now read no memory totals");
            if (r.Apps.GroupBy(a => a.Key).Any(x => x.Count() > 1)) problems.Add("Right now gave one app two rows");
            if (r.Apps.Any(a => a.Pids.Length == 0 || a.Cpu < 0 || a.Cpu > 100 || a.DiskKBps < 0)) problems.Add("Right now gave a row with no processes or a share out of range");
            if (r.Apps.Sum(a => a.Pids.Length) != r.Processes || r.Apps.Any(a => !a.Procs.Select(p => p.Pid).SequenceEqual(a.Pids))) problems.Add("Right now didn't list every process under its app, in order");
            if (r.Totals.Threads < r.Processes || r.Totals.Handles < 1000 || r.Totals.UpMs <= 0) problems.Add($"Right now counted {r.Totals.Threads} threads, {r.Totals.Handles} handles and {r.Totals.UpMs} ms up");
            var procs = r.Apps.SelectMany(a => a.Procs).ToList();
            if (procs.FirstOrDefault(p => p.Pid == Environment.ProcessId) is not { MemMb: > 1, CommitMb: > 1, Threads: > 1, Handles: > 10, CpuS: > 0, Kind: "64-bit", User: not null, Started: long started, Priority: not null } || Math.Abs(started - new DateTimeOffset(Process.GetCurrentProcess().StartTime).ToUnixTimeMilliseconds()) > 1000)
                problems.Add("Right now misses something about this helper's own process");
            if (procs.Any(p => p.Cpu is < 0 or > 100 || p.Gpu is < 0 or > 100 || p.MemMb < 0 || p.DiskKBps < 0)) problems.Add("Right now gave a process a share out of range");
            var host = r.Apps.FirstOrDefault(a => a.Key == "svchost.exe");
            if (host is not { Service: true, Publisher: not null, Path: not null } || Native.IsAdmin() && host.Procs.Count(p => p.User == "SYSTEM" && p.Admin == true) == 0) problems.Add($"Right now read Windows' service hosts as {host?.Publisher}, {host?.Procs.FirstOrDefault()?.User}");
            Note["unknown"] = $"{procs.Count(p => p.User == null)} with no account, {procs.Count(p => p.Kind == null)} with no kind, {procs.Count(p => p.Priority == null)} with no priority, {procs.Count(p => p.Suspended == true)} suspended, {procs.Count(p => p.Eco == true)} in efficiency mode";
            if (r.Apps.Any(a => a.Icon != null && !a.Icon.StartsWith("data:image/png;base64,iVBORw0KGgo", StringComparison.Ordinal))) problems.Add("Right now gave an icon that isn't a PNG");
            Thread.Sleep(1000);
            if (AppNet.Listening && Read().Apps.Any(a => a.NetKBps is not >= 0 || a.Procs.Any(p => p.NetKBps is not >= 0))) problems.Add("Right now left out what an app moves over the network");
            byte[] png = Icons.Png(2, 2, [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 0]);
            if (png.Length < 60 || png[1] != (byte)'P' || png[2] != (byte)'N' || Icons.Crc(Encoding.ASCII.GetBytes("IEND")) != 0xAE426082) problems.Add("Right now's icon encoder writes a broken PNG");
        }
        catch (Exception e) { problems.Add($"Right now's self-test hit a problem: {e.Message}"); }
        return problems;
    }
}

/// Program icons as Windows shows them, as small PNGs, kept by path. Windows gives the icon as a bitmap; this turns it
/// into PNG bytes itself, so nothing beyond Windows' own calls is loaded.
public static class Icons
{
    static readonly Dictionary<string, string?> kept = new(StringComparer.OrdinalIgnoreCase);

    public static string? Of(string path)
    {
        lock (kept)
        {
            if (kept.TryGetValue(path, out var known)) return known;
            string? icon = null;
            try { icon = Read(path) is byte[] png ? "data:image/png;base64," + Convert.ToBase64String(png) : null; } catch { }
            if (kept.Count > 300) kept.Clear();
            kept[path] = icon;
            return icon;
        }
    }

    static byte[]? Read(string path)
    {
        var large = new IntPtr[1];
        if (ExtractIconExW(path, 0, large, null, 1) == 0 || large[0] == IntPtr.Zero) return null;
        IntPtr icon = large[0];
        try
        {
            if (!GetIconInfo(icon, out ICONINFO info)) return null;
            try
            {
                if (info.hbmColor == IntPtr.Zero) return null;
                if (GetObjectW(info.hbmColor, Marshal.SizeOf<BITMAP>(), out BITMAP bm) == 0) return null;
                int w = bm.bmWidth, h = bm.bmHeight;
                if (w <= 0 || h <= 0 || w > 256 || h > 256) return null;
                var color = Bits(info.hbmColor, w, h);
                if (color == null) return null;
                // An icon with no alpha at all takes its transparency from the mask: white in the mask is see-through.
                bool noAlpha = true;
                for (int i = 3; i < color.Length; i += 4) if (color[i] != 0) { noAlpha = false; break; }
                var mask = noAlpha && info.hbmMask != IntPtr.Zero ? Bits(info.hbmMask, w, h) : null;
                var rgba = new byte[w * h * 4];
                for (int i = 0; i < w * h; i++)
                {
                    rgba[i * 4] = color[i * 4 + 2];
                    rgba[i * 4 + 1] = color[i * 4 + 1];
                    rgba[i * 4 + 2] = color[i * 4];
                    rgba[i * 4 + 3] = noAlpha ? (mask != null && mask[i * 4] != 0 ? (byte)0 : (byte)255) : color[i * 4 + 3];
                }
                return Png(w, h, rgba);
            }
            finally
            {
                if (info.hbmColor != IntPtr.Zero) DeleteObject(info.hbmColor);
                if (info.hbmMask != IntPtr.Zero) DeleteObject(info.hbmMask);
            }
        }
        finally { DestroyIcon(icon); }
    }

    /// A bitmap's pixels as 32-bit BGRA rows, top row first.
    static byte[]? Bits(IntPtr bitmap, int w, int h)
    {
        IntPtr dc = GetDC(IntPtr.Zero);
        try
        {
            var bi = new BITMAPINFOHEADER { biSize = (uint)Marshal.SizeOf<BITMAPINFOHEADER>(), biWidth = w, biHeight = -h, biPlanes = 1, biBitCount = 32 };
            var buf = new byte[w * h * 4];
            return GetDIBits(dc, bitmap, 0, (uint)h, buf, ref bi, 0) == h ? buf : null;
        }
        finally { ReleaseDC(IntPtr.Zero, dc); }
    }

    /// RGBA pixels as a PNG file.
    public static byte[] Png(int w, int h, byte[] rgba)
    {
        using var raw = new MemoryStream();
        using (var z = new ZLibStream(raw, CompressionLevel.Optimal, leaveOpen: true))
        {
            for (int y = 0; y < h; y++)
            {
                z.WriteByte(0);
                z.Write(rgba, y * w * 4, w * 4);
            }
        }
        using var png = new MemoryStream();
        png.Write([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
        var ihdr = new byte[13];
        BE(ihdr, 0, (uint)w); BE(ihdr, 4, (uint)h);
        ihdr[8] = 8; ihdr[9] = 6;
        Chunk(png, "IHDR", ihdr);
        Chunk(png, "IDAT", raw.ToArray());
        Chunk(png, "IEND", []);
        return png.ToArray();
    }

    static void BE(byte[] b, int at, uint v) { b[at] = (byte)(v >> 24); b[at + 1] = (byte)(v >> 16); b[at + 2] = (byte)(v >> 8); b[at + 3] = (byte)v; }

    static void Chunk(Stream s, string type, byte[] data)
    {
        var len = new byte[4];
        BE(len, 0, (uint)data.Length);
        s.Write(len);
        var body = new byte[4 + data.Length];
        Encoding.ASCII.GetBytes(type).CopyTo(body, 0);
        data.CopyTo(body, 4);
        s.Write(body);
        var crc = new byte[4];
        BE(crc, 0, Crc(body));
        s.Write(crc);
    }

    static uint[]? table;
    public static uint Crc(byte[] data)
    {
        table ??= Enumerable.Range(0, 256).Select(n => { uint c = (uint)n; for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xEDB88320 ^ (c >> 1) : c >> 1; return c; }).ToArray();
        uint crc = 0xFFFFFFFF;
        foreach (byte b in data) crc = table[(crc ^ b) & 0xFF] ^ (crc >> 8);
        return crc ^ 0xFFFFFFFF;
    }

    [StructLayout(LayoutKind.Sequential)] struct ICONINFO { public bool fIcon; public int xHotspot, yHotspot; public IntPtr hbmMask, hbmColor; }
    [StructLayout(LayoutKind.Sequential)] struct BITMAP { public int bmType, bmWidth, bmHeight, bmWidthBytes; public ushort bmPlanes, bmBitsPixel; public IntPtr bmBits; }
    [StructLayout(LayoutKind.Sequential)] struct BITMAPINFOHEADER { public uint biSize; public int biWidth, biHeight; public ushort biPlanes, biBitCount; public uint biCompression, biSizeImage; public int biXPelsPerMeter, biYPelsPerMeter; public uint biClrUsed, biClrImportant; }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern uint ExtractIconExW(string file, int index, IntPtr[]? large, IntPtr[]? small, uint count);
    [DllImport("user32.dll")] static extern bool GetIconInfo(IntPtr icon, out ICONINFO info);
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
    [DllImport("gdi32.dll")] static extern int GetObjectW(IntPtr obj, int size, out BITMAP bm);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")] static extern int GetDIBits(IntPtr dc, IntPtr bitmap, uint start, uint lines, byte[] bits, ref BITMAPINFOHEADER info, uint usage);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
}
