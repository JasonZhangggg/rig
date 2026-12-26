// How often each part is asked for its readings. The app wants them every second, but some parts are slow to ask: a drive's
// health, a memory stick's heat sensor, the board's chip. So each part's reading is timed, and a slow one is asked less often
// and keeps its last values in between. Nothing here knows which parts are slow: the timing says so, on every PC.
//
// - Live parts (the processor, graphics, and Windows' own counts of the drives and the network) are read every time, as long
//   as all of them together stay under a tenth of one core.
// - The rest share a twentieth of the time: each is read at most every 20·√t·Σ√t milliseconds, t being how long it takes, from
//   1 to 5 seconds. A lone part comes to every 20·t; with more, the quick ones aren't held back by a slow one.
//
// At the background recorder's pace, five seconds, every part is due every time, so its log is as it was.

using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Rig.Helper;

/// `spread`: slow parts that come due together are read over the next few snapshots, so none of them takes long.
public sealed class Pace(bool spread = false)
{
    public const int LeastMs = 1000, MostMs = 5000;
    const double SlowShare = 0.05, LiveShare = 0.1;
    /// Snapshots don't come to the millisecond, so a part this close to due is read.
    const int SlackMs = 150;
    /// Of one snapshot, what the slow parts may take before the rest of them wait for the next, and how long one may wait.
    const double AtOnceMs = 100;
    const int WaitMs = MostMs + 2 * LeastMs;

    sealed class Part(string name, bool live)
    {
        public string Name => name;
        public bool Live => live;
        /// When it was last read, or null before the first time and while it rests.
        public long? At;
        /// How long a reading takes, and how much of that the processor works for it, in milliseconds: an average that leans on the last few.
        public double Ms, CpuMs;
        public int Reads;
    }

    /// One part's cost, for the log and the self-test.
    public readonly record struct Cost(string Name, double Ms, double CpuMs, int EveryMs);

    readonly Dictionary<object, Part> parts = [];
    double spent;

    /// A new snapshot begins. `here`: whether a part is still in the PC.
    public void Begin(Predicate<object> here)
    {
        spent = 0;
        foreach (var gone in parts.Keys.Where(k => !here(k)).ToList()) parts.Remove(gone);
    }

    double Every(Part p)
    {
        var on = parts.Values.Where(x => x.At != null && x.Live == p.Live).ToList();
        double ms = p.Live ? on.Sum(x => x.CpuMs) / LiveShare : Math.Sqrt(p.Ms) * on.Sum(x => Math.Sqrt(x.Ms)) / SlowShare;
        return Math.Clamp(ms, LeastMs, MostMs);
    }

    /// Whether a part is to be read now. One that was never read, or was resting, always is.
    public bool Due(object key, string name, bool live, long now)
    {
        if (!parts.TryGetValue(key, out var p)) parts[key] = p = new(name, live);
        if (p.At is not long at || now < at) return true;
        double every = Every(p), since = now - at;
        if (every <= LeastMs) return true;
        if (since < every - SlackMs) return false;
        return !spread || live || spent == 0 || spent + p.Ms <= AtOnceMs || since >= WaitMs - SlackMs;
    }

    /// A part that sleeps isn't asked anything, and is read at once when it's awake again.
    public void Rest(object key) { if (parts.TryGetValue(key, out var p)) p.At = null; }

    public void Read(object key, long now, double ms, double cpuMs)
    {
        if (!parts.TryGetValue(key, out var p)) return;
        p.At = now;
        // The first time also loads and starts whatever the part is read through, so it says nothing of the next.
        double lean = ++p.Reads <= 2 ? 1 : 0.3;
        p.Ms += (ms - p.Ms) * lean;
        p.CpuMs += (cpuMs - p.CpuMs) * lean;
        if (!p.Live) spent += ms;
    }

    /// Does `read` and notes what it took.
    public void Time(object key, long now, Action read)
    {
        var w = Work.Start();
        try { read(); } finally { var (ms, cpuMs) = w.Done(); Read(key, now, ms, cpuMs); }
    }

    /// The slowest first.
    public List<Cost> Costs() => parts.Values.Where(p => p.Reads > 0).OrderByDescending(p => p.Ms).Select(p => new Cost(p.Name, p.Ms, p.CpuMs, (int)Every(p))).ToList();

    public static IEnumerable<string> SelfChecks()
    {
        static Dictionary<string, int> Run(Pace pace, int beats, int beatMs, params (string Name, bool Live, double Ms, double CpuMs)[] all)
        {
            var reads = all.ToDictionary(p => p.Name, _ => 0);
            for (long t = 1_000_000, end = t + (long)beats * beatMs; t < end; t += beatMs)
            {
                pace.Begin(_ => true);
                foreach (var (name, live, ms, cpuMs) in all) if (pace.Due(name, name, live, t)) { reads[name]++; pace.Read(name, t, ms, cpuMs); }
            }
            return reads;
        }
        // A processor that mostly waits (LibreHardwareMonitor pauses between cores), a quick chip, a slow one, and one that hardly answers.
        var minute = Run(new(), 60, 1000, ("cpu", true, 130, 15), ("quick", false, 4, 4), ("slow", false, 60, 60), ("stuck", false, 900, 1));
        if (minute["cpu"] != 60 || minute["quick"] < 30 || minute["slow"] is < 12 or > 20 || minute["stuck"] is < 12 or > 13) yield return $"parts are read at the wrong pace: {string.Join(", ", minute)}";
        var lone = Run(new(), 60, 1000, ("one", false, 100, 100));
        if (lone["one"] is < 29 or > 31) yield return $"a part that takes 100 ms was read {lone["one"]} times in a minute, not every two seconds";
        var heavy = Run(new(), 60, 1000, ("cpu", true, 150, 150), ("gpu", true, 150, 150));
        if (heavy["cpu"] is < 19 or > 21 || heavy["gpu"] != heavy["cpu"]) yield return $"live parts that take 300 ms of a core were read {heavy["cpu"]} times in a minute";
        if (Run(new(), 12, RecorderCore.TickMs, ("cpu", true, 200, 200), ("board", false, 300, 300), ("drive", false, 2000, 5)).Values.Any(n => n != 12)) yield return "the background recorder's own pace leaves a part out";
        var pace = new Pace(spread: true);
        int most = 0;
        var apart = new int[3];
        for (long t = 0; t < 60_000; t += 1000)
        {
            pace.Begin(_ => true);
            int now = 0;
            for (int i = 0; i < 3; i++) if (pace.Due(i, "drive", false, t)) { now++; apart[i]++; pace.Read(i, t, 200, 5); }
            if (t > 0) most = Math.Max(most, now);
        }
        if (most != 1 || apart.Any(n => n < 8)) yield return $"slow parts were read {most} at once, and {string.Join(", ", apart)} times in a minute";
        var rest = new Pace();
        rest.Due("card", "card", false, 0); rest.Read("card", 0, 900, 900);
        if (rest.Due("card", "card", false, 1000)) yield return "a slow part was read again a second later";
        rest.Rest("card");
        if (!rest.Due("card", "card", false, 1000)) yield return "a part that woke wasn't read at once";
        // Working for 60 ms is told apart from waiting for 60.
        if (OperatingSystem.IsWindows())
        {
            var w = Work.Start();
            var clock = Stopwatch.StartNew();
            while (clock.ElapsedMilliseconds < 60) { }
            var busy = w.Done();
            w = Work.Start();
            Thread.Sleep(60);
            var idle = w.Done();
            if (busy.CpuMs is < 15 or > 120 || idle.CpuMs > 10) yield return $"60 ms of work reads as {busy.CpuMs:0} ms of the processor's, and 60 ms of waiting as {idle.CpuMs:0}";
        }
    }
}

/// How long something takes, and how long the processor works for it. Windows' own times for a thread move in steps of 16 ms, so
/// this counts the thread's cycles, which run at the speed the processor is sold at.
readonly struct Work
{
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentThread();
    [DllImport("kernel32.dll")] [return: MarshalAs(UnmanagedType.Bool)] static extern bool QueryThreadCycleTime(IntPtr thread, out ulong cycles);
    static readonly double perMs = Registry.GetValue(@"HKEY_LOCAL_MACHINE\HARDWARE\DESCRIPTION\System\CentralProcessor\0", "~MHz", null) is int mhz and > 0 ? mhz * 1000.0 : 0;

    readonly long began;
    readonly ulong cycles;
    Work(long began, ulong cycles) => (this.began, this.cycles) = (began, cycles);

    public static Work Start() => new(Stopwatch.GetTimestamp(), QueryThreadCycleTime(GetCurrentThread(), out ulong c) ? c : 0);

    /// The processor's share is all of it where Windows won't say.
    public (double Ms, double CpuMs) Done()
    {
        double ms = Stopwatch.GetElapsedTime(began).TotalMilliseconds;
        return (ms, perMs > 0 && cycles > 0 && QueryThreadCycleTime(GetCurrentThread(), out ulong c) && c >= cycles ? (c - cycles) / perMs : ms);
    }
}
