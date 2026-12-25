// The processor's clock as Task Manager shows it: Windows' own count of how fast the cores ran since the last reading, against
// the speed the chip is sold at ("% Processor Performance" times "Processor Frequency", both in Processor Information). It's an
// average over the time between two readings, so it lands between the steps a core's multiplier jumps by, where the sensor
// library's is the multiplier of one moment times the bus. Needs no driver and no admin rights, on any maker's chip.

using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

namespace Rig.Helper;

sealed class CpuClock : IDisposable
{
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhOpenQueryW(string? source, IntPtr user, out IntPtr query);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhAddEnglishCounterW(IntPtr query, string path, IntPtr user, out IntPtr counter);
    [DllImport("pdh.dll")] static extern uint PdhCollectQueryData(IntPtr query);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhGetFormattedCounterArrayW(IntPtr counter, uint format, ref uint size, out uint count, IntPtr items);
    [DllImport("pdh.dll")] static extern uint PdhCloseQuery(IntPtr query);
    /// PDH_FMT_COUNTERVALUE_ITEM_W on 64-bit Windows: the instance's name, then the value with its status, on 8-byte places.
    [StructLayout(LayoutKind.Sequential)] struct Item { public IntPtr Name; public uint Status; readonly uint gap; public double Value; }
    /// As a double, and not cut off at 100: a boosting core runs at more than all of its sold speed.
    const uint Format = 0x200 | 0x8000, MoreData = 0x800007D2;

    readonly IntPtr query, performance, frequency;
    readonly List<CpuTopology.Core> cores;
    public int Cores => cores.Count;

    CpuClock(IntPtr query, IntPtr performance, IntPtr frequency, List<CpuTopology.Core> cores) => (this.query, this.performance, this.frequency, this.cores) = (query, performance, frequency, cores);

    public static CpuClock? Open()
    {
        if (PdhOpenQueryW(null, IntPtr.Zero, out var q) != 0) return null;
        if (PdhAddEnglishCounterW(q, @"\Processor Information(*)\% Processor Performance", IntPtr.Zero, out var p) == 0
            && PdhAddEnglishCounterW(q, @"\Processor Information(*)\Processor Frequency", IntPtr.Zero, out var f) == 0 && PdhCollectQueryData(q) == 0)
            return new(q, p, f, CpuTopology.Read()?.Cores ?? []);
        PdhCloseQuery(q);
        return null;
    }

    static Dictionary<string, double> Values(IntPtr counter)
    {
        var all = new Dictionary<string, double>(StringComparer.Ordinal);
        uint size = 0;
        if (PdhGetFormattedCounterArrayW(counter, Format, ref size, out _, IntPtr.Zero) != MoreData || size is 0 or > 1 << 22) return all;
        var buffer = Marshal.AllocHGlobal((int)size);
        try
        {
            if (PdhGetFormattedCounterArrayW(counter, Format, ref size, out uint count, buffer) != 0) return all;
            for (int i = 0; i < count; i++)
            {
                var item = Marshal.PtrToStructure<Item>(buffer + i * Marshal.SizeOf<Item>());
                // 0 and 1: a good value, and a new one.
                if (item.Status <= 1 && double.IsFinite(item.Value) && Marshal.PtrToStringUni(item.Name) is string name) all[name] = item.Value;
            }
        }
        finally { Marshal.FreeHGlobal(buffer); }
        return all;
    }

    /// `names`: the cores as the sensor library calls them, in Windows' order.
    public IEnumerable<Extra> Read(IReadOnlyList<string> names) => PdhCollectQueryData(query) == 0 ? Say(Values(performance), Values(frequency), cores, names) : [];

    internal static IEnumerable<Extra> Say(Dictionary<string, double> performance, Dictionary<string, double> frequency, List<CpuTopology.Core> cores, IReadOnlyList<string> names)
    {
        double? Clock(string instance) => performance.TryGetValue(instance, out double p) && frequency.TryGetValue(instance, out double f) && p > 0 && p * f / 100 is > 50 and < 10_000 and var mhz ? mhz : null;
        if (Clock("_Total") is double all) yield return new("clock", "CPU Clock", all);
        // Instances are "node,number". With one node and one group of threads the number is the thread's own; past that Windows' numbering isn't written down.
        if (names.Count != cores.Count || cores.Any(c => c.On.Group != 0) || performance.Keys.Any(k => Regex.IsMatch(k, @"^[1-9]\d*,\d"))) yield break;
        for (int i = 0; i < cores.Count; i++)
        {
            var on = Enumerable.Range(0, 64).Where(n => (cores[i].On.Mask >> n & 1) != 0).Select(n => Clock($"0,{n}")).OfType<double>().ToList();
            if (on.Count > 0) yield return new("clock", $"{names[i]} Clock", on.Average());
        }
    }

    public void Dispose() => PdhCloseQuery(query);

    public static IEnumerable<string> SelfChecks()
    {
        // An i7-9700 (3000 MHz) boosting to 142.4% on average, one core at 156.7%.
        var cores = new List<CpuTopology.Core> { new(0, new(0, 1), 0), new(1, new(0, 2), 0) };
        var said = Say(new() { ["_Total"] = 142.4, ["0,_Total"] = 142.4, ["0,0"] = 128.1, ["0,1"] = 156.7 }, new() { ["_Total"] = 3000, ["0,0"] = 3000, ["0,1"] = 3000 }, cores, ["Core #1", "Core #2"]).ToList();
        if (said.Count != 3 || said[0].Name != "CPU Clock" || Math.Abs(said[0].Value!.Value - 4272) > 0.01 || said[2].Name != "Core #2 Clock" || Math.Abs(said[2].Value!.Value - 4701) > 0.01) yield return $"the processor's clock is worked out wrong: {string.Join("; ", said)}";
        if (Say([], [], cores, ["Core #1", "Core #2"]).Any()) yield return "a processor Windows doesn't count gave a clock";
        if (Say(new() { ["_Total"] = 100, ["1,0"] = 100 }, new() { ["_Total"] = 3000, ["1,0"] = 3000 }, cores, ["Core #1", "Core #2"]).Count() != 1) yield return "a processor with two nodes gave clocks for cores Rig can't place";
        // On Windows, the real thing answers and is a clock a processor can run at.
        if (OperatingSystem.IsWindows())
        {
            using var live = Open();
            if (live == null) { yield return "Windows' processor clock can't be opened"; yield break; }
            Thread.Sleep(300);
            var now = live.Read(IntelLimits.Names([], live.cores.Count)).ToList();
            Console.Error.WriteLine($"processor clock: {string.Join(", ", now.Take(3).Select(x => $"{x.Name} {x.Value:0.0} MHz"))}");
        }
    }
}
