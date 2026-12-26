// The figures on Task Manager's Performance page that LibreHardwareMonitor doesn't have, as sensors, so each is a row with a
// chart like any other: how many processes, threads and handles there are, the share of the processor Windows itself takes,
// how long the PC has been on, where the memory went, and how long each drive takes to answer. All of it is Windows' own
// count, asked for in one go. No driver, no admin rights, and no drive is woken to ask.

using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

namespace Rig.Helper;

sealed class PerfSensors : IDisposable
{
    const string Modified = @"\Memory\Modified Page List Bytes", Paged = @"\Memory\Pool Paged Bytes", NonPaged = @"\Memory\Pool Nonpaged Bytes";
    /// What Windows keeps in memory in case it's wanted again, in three lists by how much it's worth keeping.
    static readonly string[] Standby = [@"\Memory\Standby Cache Core Bytes", @"\Memory\Standby Cache Normal Priority Bytes", @"\Memory\Standby Cache Reserve Bytes"];
    const string Wait = @"\PhysicalDisk(*)\Avg. Disk sec/Transfer", Queue = @"\PhysicalDisk(*)\Avg. Disk Queue Length", Reads = @"\PhysicalDisk(*)\Disk Read Bytes/sec", Writes = @"\PhysicalDisk(*)\Disk Write Bytes/sec",
        ReadTime = @"\PhysicalDisk(*)\% Disk Read Time", WriteTime = @"\PhysicalDisk(*)\% Disk Write Time", IdleTime = @"\PhysicalDisk(*)\% Idle Time";
    const double GB = 1L << 30;

    PdhQuery? query;
    bool opened;
    (long Idle, long Kernel, long User)? times;
    Dictionary<int, Drive> drives = [];
    double? compressed;
    int processes, threads, handles;

    /// One drive since the last reading. `WaitMs` is 0 when nothing was asked of it. The times are percents of the time gone.
    internal readonly record struct Drive(double WaitMs, double Queue, double Read, double Write, double? ReadTime = null, double? WriteTime = null, double? IdleTime = null);

    /// Reads everything once, before the parts take theirs.
    public void Collect()
    {
        var all = ProcTable.Read();
        (processes, threads, handles) = (all.Count, all.Sum(p => p.Threads), all.Sum(p => p.Handles));
        compressed = all.FirstOrDefault(p => p.Exe is "Memory Compression" or "MemCompression") is { } c ? c.MemBytes / GB : null;
        if (!opened) { opened = true; query = PdhQuery.Open([Modified, Paged, NonPaged, .. Standby, Wait, Queue, Reads, Writes, ReadTime, WriteTime, IdleTime]); return; }
        if (query == null || !query.Collect()) { drives = []; return; }
        drives = DrivesOf(query.Values(Wait), query.Values(Queue), query.Values(Reads), query.Values(Writes));
        var (read, write, idle) = (query.Values(ReadTime), query.Values(WriteTime), query.Values(IdleTime));
        foreach (var (instance, i) in idle)
            if (Number(instance) is int n && drives.TryGetValue(n, out var d)) drives[n] = d with { ReadTime = read.TryGetValue(instance, out double r) ? r : null, WriteTime = write.TryGetValue(instance, out double w) ? w : null, IdleTime = i };
    }

    public IEnumerable<Extra> Cpu()
    {
        yield return new("factor", "Processes", processes > 0 ? processes : null);
        yield return new("factor", "Threads", threads > 0 ? threads : null);
        yield return new("factor", "Handles", handles > 0 ? handles : null);
        var was = times;
        if (GetSystemTimes(out long idle, out long kernel, out long user))
        {
            times = (idle, kernel, user);
            yield return new("load", "Kernel Time", was is { } w ? Kernel(idle - w.Idle, kernel - w.Kernel, user - w.User) : null);
        }
        yield return new("timespan", "Up Time", Environment.TickCount64 / 1000);
    }

    /// Windows counts idling as time in its own kernel, so that comes out.
    static double? Kernel(long idle, long kernel, long user) => kernel + user > 0 ? Math.Clamp(100.0 * (kernel - idle) / (kernel + user), 0, 100) : null;

    public IEnumerable<Extra> Memory()
    {
        double? One(string path) => query?.One(path) / GB;
        double? kept = Standby.Any(s => One(s) != null) ? Standby.Sum(s => One(s) ?? 0) : null, modified = One(Modified);
        // As Task Manager counts it: what's kept in case, and what still has to be written out first.
        yield return new("data", "Cached", kept is double k ? k + (modified ?? 0) : null);
        yield return new("data", "Modified", modified);
        yield return new("data", "Compressed", compressed);
        yield return new("data", "Paged Pool", One(Paged));
        yield return new("data", "Non-paged Pool", One(NonPaged));
        yield return new("data", "Hardware Reserved", Reserved());
    }

    /// What's put in the PC, less what Windows has to give out. Some virtual PCs don't say what was put in.
    static double? Reserved()
    {
        var m = new MEMORYSTATUSEX { dwLength = (uint)Marshal.SizeOf<MEMORYSTATUSEX>() };
        return GetPhysicallyInstalledSystemMemory(out ulong kb) && GlobalMemoryStatusEx(ref m) && kb * 1024 >= m.ullTotalPhys ? (kb * 1024 - m.ullTotalPhys) / GB : null;
    }

    /// A drive's by its Windows number. Its speeds are given only where `list` has none for it.
    public IEnumerable<Extra> DriveOf(int number, bool speeds)
    {
        if (!drives.TryGetValue(number, out var d)) yield break;
        yield return new("factor", "Response Time (ms)", d.WaitMs);
        yield return new("factor", "Queue Length", d.Queue);
        if (!speeds) yield break;
        yield return new("throughput", "Read Rate", d.Read);
        yield return new("throughput", "Write Rate", d.Write);
    }

    static int? Number(string instance) => Regex.Match(instance, @"^(\d+)(?: |$)") is { Success: true } m ? int.Parse(m.Groups[1].Value) : null;

    /// LibreHardwareMonitor asks a drive how busy it is together with its health, which can be slow and so isn't asked every
    /// second (Pace.cs). Windows' counts of the same come with every reading, so they go in the drive's own sensors.
    public void PutActivity(List<SensorDto> list, string own, int number) { if (drives.TryGetValue(number, out var d)) PutActivity(list, own, d); }
    internal static void PutActivity(List<SensorDto> list, string own, Drive d)
    {
        for (int i = 0; i < list.Count; i++)
        {
            var s = list[i];
            if (s.Hw != "storage" || !s.Id.StartsWith(own, StringComparison.Ordinal)) continue;
            double? v = (s.Type, s.Name) switch
            {
                ("throughput", "Read Rate") => d.Read, ("throughput", "Write Rate") => d.Write,
                ("load", "Read Activity") => d.ReadTime, ("load", "Write Activity") => d.WriteTime, ("load", "Total Activity") => 100 - d.IdleTime, _ => null,
            };
            if (v is not double x || !double.IsFinite(x)) continue;
            x = Math.Round(s.Type == "load" ? Math.Clamp(x, 0, 100) : Math.Max(0, x), Sensors.Digits(s.Type));
            list[i] = s with { Value = x, Min = Math.Min(s.Min ?? x, x), Max = Math.Max(s.Max ?? x, x) };
        }
    }

    /// Instances are the drive's number and its letters: "0 C:", "1 D: E:". The queue has an answer for every drive; the wait
    /// has none for one that had nothing to do.
    static Dictionary<int, Drive> DrivesOf(Dictionary<string, double> wait, Dictionary<string, double> queue, Dictionary<string, double> read, Dictionary<string, double> write)
    {
        var all = new Dictionary<int, Drive>();
        foreach (var (instance, q) in queue)
            if (Number(instance) is int n)
                all[n] = new(wait.GetValueOrDefault(instance) * 1000, q, read.GetValueOrDefault(instance), write.GetValueOrDefault(instance));
        return all;
    }

    public void Dispose() { query?.Dispose(); query = null; opened = false; }

    [StructLayout(LayoutKind.Sequential)] struct MEMORYSTATUSEX { public uint dwLength, dwMemoryLoad; public ulong ullTotalPhys, ullAvailPhys, ullTotalPageFile, ullAvailPageFile, ullTotalVirtual, ullAvailVirtual, ullAvailExtendedVirtual; }
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX m);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetPhysicallyInstalledSystemMemory(out ulong kb);

    public static IEnumerable<string> SelfChecks()
    {
        if (Kernel(600, 800, 200) != 20 || Kernel(0, 0, 0) != null) yield return "the processor's kernel time is worked out wrong";
        var two = DrivesOf(new() { ["1 D: E:"] = 0.0125 }, new() { ["0 C:"] = 0, ["1 D: E:"] = 2, ["_Total"] = 1 }, new() { ["1 D: E:"] = 5e6 }, []);
        if (two.Count != 2 || two[1] is not { WaitMs: 12.5, Queue: 2, Read: 5e6, Write: 0 } || two[0].WaitMs != 0) yield return "a drive's response time is read wrong";
        SensorDto Of(string id, string type, string name, double v) => new(id, "storage", "A drive", type, name, v, 0, 30);
        var list = new List<SensorDto> { Of("/nvme/1/throughput/54", "throughput", "Read Rate", 7), Of("/nvme/1/load/53", "load", "Total Activity", 7), Of("/nvme/1/load/51", "load", "Read Activity", 7), Of("/nvme/1/temperature/0", "temperature", "Composite Temperature", 40), Of("/nvme/10/load/53", "load", "Total Activity", 9) };
        PutActivity(list, "/nvme/1/", new Drive(1, 0, 5e6, 0, ReadTime: 140, IdleTime: 65.5));
        if (list is not [{ Value: 5e6, Max: 5e6 }, { Value: 34.5, Max: 34.5 }, { Value: 100 }, { Value: 40 }, { Value: 9 }]) yield return $"a drive's activity is put in the wrong place: {string.Join("; ", list)}";
        using var live = new PerfSensors();
        live.Collect();
        live.Cpu().ToList();
        Thread.Sleep(400);
        var w = Stopwatch.StartNew();
        live.Collect();
        var said = live.Cpu().Concat(live.Memory()).ToDictionary(x => x.Name, x => x.Value);
        long ms = w.ElapsedMilliseconds;
        // A PC with memory compression off, as servers have it, has none; a virtual one may not say what's reserved.
        foreach (string name in new[] { "Processes", "Threads", "Handles", "Kernel Time", "Up Time", "Cached", "Modified", "Paged Pool", "Non-paged Pool" }) if (said.GetValueOrDefault(name) is not >= 0) yield return $"Windows gave no {name}";
        if (said["Processes"] < 10 || said["Threads"] < said["Processes"] || said["Handles"] < 1000 || said["Kernel Time"] is > 100 || said["Cached"] is not (> 0.01 and < 4096) || said["Paged Pool"] is not (> 0.01 and < 512)) yield return $"Windows' own counts are off: {string.Join(", ", said.Select(x => $"{x.Key} {x.Value:0.##}"))}";
        if (live.drives.Count == 0 || live.drives.Values.Any(d => d.WaitMs < 0 || d.Queue < 0)) yield return "no drive has a response time";
        Running.Note["performance"] = $"{string.Join(", ", said.Select(x => $"{x.Key} {x.Value?.ToString("0.###") ?? "not given"}"))}; {string.Join("; ", live.drives.Select(d => $"drive {d.Key}: {d.Value.WaitMs:0.##} ms, queue {d.Value.Queue:0.###}"))}; {ms} ms";
        if (ms > 300) yield return $"Windows' own counts took {ms} ms";
    }
}
