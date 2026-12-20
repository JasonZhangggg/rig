// Right now: every app running on the PC this moment, the way Task Manager groups it (RunningRead in
// packages/core/src/running.ts). Read-only.
//
// Each process is read with the least access Windows has (query limited information): its program, processor time,
// memory, what it read and wrote, priority and session. Processes of one program are one app (Chrome's many processes);
// a windowless process that a windowed app started joins that app (Steam's web helper under Steam), but never one that
// File Explorer or Windows itself started, since that is everything. Windows' own window list gives each app's window
// titles and whether Windows marks one as not responding (IsHungAppWindow); a Store app's window belongs to its own
// process, not to the frame host that draws it. The name and icon are the program's own, as Windows shows them.
//
// Processor and drive shares are over the time since the last read: the Right now view reads every two seconds; a
// first read, or one after a long pause, waits a moment between two samples. Graphics shares come from the same
// counters as the busiest apps (Processes in Logs.cs).

using System.Diagnostics;
using System.IO.Compression;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;

namespace Rig.Helper;

public static class Running
{
    /// At most this many windowless apps are sent, busiest first; every app with a window is.
    const int MaxBackground = 40;
    /// Icons are read for every app with a window and this many of the busiest others.
    const int IconsForBackground = 15;
    static readonly TimeSpan SampleAgain = TimeSpan.FromSeconds(30);

    public sealed record AppDto(string Key, string Name, string Exe, string[]? Also, string? Icon, int[] Pids, double Cpu, long MemMb, double DiskKBps, double? Gpu, string[] Windows, bool? Hung, string? Priority, bool? Service);
    public sealed record TotalsDto(double Cpu, long MemUsedMb, long MemTotalMb, double DiskKBps, double? Gpu, double? NetDownKBps, double? NetUpKBps);
    public sealed record ReadDto(long At, List<AppDto> Apps, TotalsDto Totals, int Processes);

    /// One process as read now. `Created` tells a reused process id apart.
    public sealed record Proc(int Pid, int Parent, string Exe, long Created, long CpuTicks, ulong IoBytes, long MemBytes, int Session, string? Path, int? Priority);

    static readonly object gate = new();
    static Dictionary<(int, long), (long Cpu, ulong Io)>? last;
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

    /// `all`: every app, not only those with a window and the busiest others (for the self-test).
    public static ReadDto Read(bool all = false)
    {
        lock (gate)
        {
            if (last == null || Stopwatch.GetElapsedTime(lastAt) > SampleAgain)
            {
                last = Ticks(Sample());
                lastAt = Stopwatch.GetTimestamp();
                Processes.GpuByPid(TimeSpan.Zero);
                Thread.Sleep(350);
            }
            var now = Sample();
            double ms = Math.Max(1, Stopwatch.GetElapsedTime(lastAt).TotalMilliseconds);
            var before = last;
            last = Ticks(now);
            lastAt = Stopwatch.GetTimestamp();
            var gpu = Processes.GpuByPid(TimeSpan.FromSeconds(1.5));
            var (windows, hung) = Windows();
            var groups = GroupApps(now.Select(p => (p.Pid, p.Parent, p.Exe, p.Created, windows.TryGetValue(p.Pid, out var w) ? w.Count : 0)).ToList());
            var byPid = now.ToDictionary(p => p.Pid);
            double whole = ms * 10_000 * Math.Max(1, Environment.ProcessorCount);
            var apps = new List<(AppDto App, double Score, string? Path)>();
            foreach (var g in groups)
            {
                double cpu = 0, disk = 0, gpuShare = 0;
                long mem = 0;
                bool anyGpu = false;
                foreach (int pid in g.Pids)
                {
                    var p = byPid[pid];
                    if (before.TryGetValue((p.Pid, p.Created), out var b))
                    {
                        cpu += Math.Max(0, p.CpuTicks - b.Cpu);
                        disk += p.IoBytes >= b.Io ? p.IoBytes - b.Io : 0;
                    }
                    mem += p.MemBytes;
                    if (gpu != null && gpu.TryGetValue(pid, out double s)) { gpuShare += s; anyGpu = true; }
                }
                var main = byPid[g.Pids[0]];
                var titles = g.Pids.SelectMany(pid => windows.TryGetValue(pid, out var w) ? w : []).Distinct().Take(12).ToArray();
                double cpuPct = Math.Round(Math.Clamp(cpu / whole * 100, 0, 100), 1);
                double kbps = Math.Round(disk / 1024 / (ms / 1000), 1);
                long memMb = mem / (1024 * 1024);
                double? gpuPct = anyGpu ? Math.Round(Math.Min(100, gpuShare)) : null;
                var also = g.Exes.Where(e => !e.Equals(main.Exe, StringComparison.OrdinalIgnoreCase)).Select(e => e.ToLowerInvariant()).Distinct().Take(8).ToArray();
                var app = new AppDto(
                    main.Exe.ToLowerInvariant(), NameOf(main), main.Exe, also.Length > 0 ? also : null, null, g.Pids.ToArray(),
                    cpuPct, memMb, kbps, gpuPct, titles,
                    g.Pids.Any(hung.Contains) ? true : null, PriorityWords(main.Priority), main.Session == 0 ? true : null);
                double score = cpuPct * 3 + memMb / 200.0 + kbps / 500 + (gpuPct ?? 0) * 3;
                apps.Add((app, score, main.Path));
            }
            var windowed = apps.Where(a => a.App.Windows.Length > 0).ToList();
            var rest = apps.Where(a => a.App.Windows.Length == 0).OrderByDescending(a => a.Score).Take(all ? int.MaxValue : MaxBackground).ToList();
            var withIcons = windowed.Concat(rest.Take(IconsForBackground)).Select(a => a.App.Key).ToHashSet();
            var list = windowed.Concat(rest).Select(a => withIcons.Contains(a.App.Key) && a.Path != null ? a.App with { Icon = Icons.Of(a.Path) } : a.App).ToList();

            var mem2 = new MEMORYSTATUSEX { dwLength = (uint)Marshal.SizeOf<MEMORYSTATUSEX>() };
            bool memOk = GlobalMemoryStatusEx(ref mem2);
            var (down, up) = Net();
            var totals = new TotalsDto(
                Math.Round(Math.Min(100, apps.Sum(a => a.App.Cpu)), 1),
                memOk ? (long)((mem2.ullTotalPhys - mem2.ullAvailPhys) / (1024 * 1024)) : apps.Sum(a => a.App.MemMb),
                memOk ? (long)(mem2.ullTotalPhys / (1024 * 1024)) : 0,
                Math.Round(apps.Sum(a => a.App.DiskKBps), 1),
                gpu != null ? Math.Round(Math.Min(100, apps.Sum(a => a.App.Gpu ?? 0))) : null,
                down, up);
            return new ReadDto(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), list, totals, now.Count);
        }
    }

    static Dictionary<(int, long), (long, ulong)> Ticks(List<Proc> list)
    {
        var d = new Dictionary<(int, long), (long, ulong)>(list.Count);
        foreach (var p in list) d[(p.Pid, p.Created)] = (p.CpuTicks, p.IoBytes);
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

    // ----- Reading the processes -----

    const uint QueryLimited = 0x1000;

    static List<Proc> Sample()
    {
        var list = new List<Proc>(256);
        IntPtr snap = CreateToolhelp32Snapshot(2, 0);
        if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return list;
        try
        {
            var e = new PROCESSENTRY32W { dwSize = (uint)Marshal.SizeOf<PROCESSENTRY32W>() };
            if (!Process32FirstW(snap, ref e)) return list;
            do
            {
                int pid = (int)e.th32ProcessID;
                if (pid == 0) continue;
                string exe = e.szExeFile;
                long created = 0, cpu = 0, mem = 0;
                ulong io = 0;
                string? path = null;
                int? priority = null;
                ProcessIdToSessionId(e.th32ProcessID, out uint session);
                IntPtr h = OpenProcess(QueryLimited, false, pid);
                if (h != IntPtr.Zero)
                {
                    try
                    {
                        if (GetProcessTimes(h, out long c, out _, out long k, out long u)) { created = c; cpu = k + u; }
                        if (GetProcessIoCounters(h, out IO_COUNTERS ioc)) io = ioc.ReadTransferCount + ioc.WriteTransferCount;
                        var pmc = new PROCESS_MEMORY_COUNTERS { cb = (uint)Marshal.SizeOf<PROCESS_MEMORY_COUNTERS>() };
                        if (K32GetProcessMemoryInfo(h, ref pmc, pmc.cb)) mem = (long)pmc.WorkingSetSize;
                        uint pc = GetPriorityClass(h);
                        if (pc != 0) priority = (int)pc;
                        var sb = new StringBuilder(1024);
                        int size = sb.Capacity;
                        if (QueryFullProcessImageNameW(h, 0, sb, ref size)) path = sb.ToString();
                    }
                    finally { CloseHandle(h); }
                }
                list.Add(new Proc(pid, (int)e.th32ParentProcessID, exe, created, cpu, io, mem, (int)session, path, priority));
            } while (Process32NextW(snap, ref e));
        }
        finally { CloseHandle(snap); }
        return list;
    }

    /// Windows' words for a priority class, as packages/core/src/running.ts has them.
    public static string? PriorityWords(int? cls) => cls switch
    {
        0x40 => "Idle", 0x4000 => "Below normal", 0x20 => "Normal", 0x8000 => "Above normal", 0x80 => "High", 0x100 => "Realtime", _ => null,
    };

    static readonly Dictionary<string, string> names = new(StringComparer.OrdinalIgnoreCase);

    /// The name Windows shows for the program: its own description, else its file name without .exe.
    static string NameOf(Proc p)
    {
        string fallback = p.Exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? p.Exe[..^4] : p.Exe;
        if (p.Path == null) return fallback;
        if (names.TryGetValue(p.Path, out var known)) return known;
        string name = fallback;
        try
        {
            string? d = FileVersionInfo.GetVersionInfo(p.Path).FileDescription?.Trim();
            if (!string.IsNullOrEmpty(d) && d.Length <= 80 && !d.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) name = d;
        }
        catch { }
        if (names.Count > 500) names.Clear();
        names[p.Path] = name;
        return name;
    }

    // ----- Windows' window list -----

    delegate bool EnumProc(IntPtr h, IntPtr l);

    /// Each process's visible top-level windows by title, and the processes with a window Windows marks as not responding.
    static (Dictionary<int, List<string>>, HashSet<int>) Windows()
    {
        var titles = new Dictionary<int, List<string>>();
        var hung = new HashSet<int>();
        try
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
                if (!titles.TryGetValue(pid, out var list)) titles[pid] = list = [];
                list.Add(sb.ToString());
                if (IsHungAppWindow(h)) hung.Add(pid);
                return true;
            }, IntPtr.Zero);
        }
        catch { }
        return (titles, hung);
    }

    // ----- Interop -----

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct PROCESSENTRY32W
    {
        public uint dwSize, cntUsage, th32ProcessID;
        public IntPtr th32DefaultHeapID;
        public uint th32ModuleID, cntThreads, th32ParentProcessID;
        public int pcPriClassBase;
        public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
    }
    [StructLayout(LayoutKind.Sequential)] struct IO_COUNTERS { public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount, OtherTransferCount; }
    [StructLayout(LayoutKind.Sequential)] struct PROCESS_MEMORY_COUNTERS { public uint cb, PageFaultCount; public UIntPtr PeakWorkingSetSize, WorkingSetSize, QuotaPeakPagedPoolUsage, QuotaPagedPoolUsage, QuotaPeakNonPagedPoolUsage, QuotaNonPagedPoolUsage, PagefileUsage, PeakPagefileUsage; }
    [StructLayout(LayoutKind.Sequential)] struct MEMORYSTATUSEX { public uint dwLength, dwMemoryLoad; public ulong ullTotalPhys, ullAvailPhys, ullTotalPageFile, ullAvailPageFile, ullTotalVirtual, ullAvailVirtual, ullAvailExtendedVirtual; }

    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool Process32FirstW(IntPtr snap, ref PROCESSENTRY32W e);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool Process32NextW(IntPtr snap, ref PROCESSENTRY32W e);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessTimes(IntPtr h, out long created, out long exited, out long kernel, out long user);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessIoCounters(IntPtr h, out IO_COUNTERS io);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool K32GetProcessMemoryInfo(IntPtr h, ref PROCESS_MEMORY_COUNTERS c, uint cb);
    [DllImport("kernel32.dll", SetLastError = true)] static extern uint GetPriorityClass(IntPtr h);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool ProcessIdToSessionId(uint pid, out uint session);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool QueryFullProcessImageNameW(IntPtr h, uint flags, StringBuilder name, ref int size);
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

            Read();
            var r = Read();
            if (r.Apps.Count == 0 || r.Processes < 10) problems.Add($"Right now read {r.Apps.Count} apps from {r.Processes} processes");
            if (r.Totals.MemTotalMb <= 0 || r.Totals.MemUsedMb <= 0) problems.Add("Right now read no memory totals");
            if (r.Apps.GroupBy(a => a.Key).Any(x => x.Count() > 1)) problems.Add("Right now gave one app two rows");
            if (r.Apps.Any(a => a.Pids.Length == 0 || a.Cpu < 0 || a.Cpu > 100 || a.DiskKBps < 0)) problems.Add("Right now gave a row with no processes or a share out of range");
            if (r.Apps.Any(a => a.Icon != null && !a.Icon.StartsWith("data:image/png;base64,iVBORw0KGgo", StringComparison.Ordinal))) problems.Add("Right now gave an icon that isn't a PNG");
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
