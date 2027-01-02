// Windows' own counters, asked for in one go (pdh.dll): the processor's clock (CpuClock.cs), what each app asks of the
// graphics chips (AppGraphics.cs) and the figures Task Manager's Performance page has (PerfSensors.cs). Quicker and lighter
// than .NET's PerformanceCounter, which reads every counter on the PC to answer for one. No admin rights.

using System.Runtime.InteropServices;

namespace Rig.Helper;

/// A set of counters read together. A counter that isn't on this PC is left out, and answers nothing.
sealed class PdhQuery : IDisposable
{
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhOpenQueryW(string? source, IntPtr user, out IntPtr query);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhAddEnglishCounterW(IntPtr query, string path, IntPtr user, out IntPtr counter);
    [DllImport("pdh.dll")] static extern uint PdhCollectQueryData(IntPtr query);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhGetFormattedCounterArrayW(IntPtr counter, uint format, ref uint size, out uint count, IntPtr items);
    [DllImport("pdh.dll")] static extern uint PdhGetFormattedCounterValue(IntPtr counter, uint format, IntPtr type, out Answer value);
    [DllImport("pdh.dll")] static extern uint PdhCloseQuery(IntPtr query);
    /// PDH_FMT_COUNTERVALUE_ITEM_W on 64-bit Windows: the instance's name, then the value with its status, on 8-byte places.
    [StructLayout(LayoutKind.Sequential)] struct Item { public IntPtr Name; public uint Status; readonly uint gap; public double Value; }
    /// PDH_FMT_COUNTERVALUE: the same without the name.
    [StructLayout(LayoutKind.Sequential)] struct Answer { public uint Status; readonly uint gap; public double Value; }
    /// As a double, and not cut off at 100: a boosting core runs at more than all of its sold speed.
    const uint Format = 0x200 | 0x8000, MoreData = 0x800007D2;
    const int MaxBytes = 1 << 24;

    readonly IntPtr query;
    readonly Dictionary<string, IntPtr> counters = new(StringComparer.Ordinal);

    PdhQuery(IntPtr query) => this.query = query;

    /// Opens the counters by their English paths, with `(*)` for every instance, and takes the first reading. Null when
    /// this PC has none of them.
    public static PdhQuery? Open(params string[] paths)
    {
        if (PdhOpenQueryW(null, IntPtr.Zero, out var q) != 0) return null;
        var made = new PdhQuery(q);
        foreach (string path in paths) if (PdhAddEnglishCounterW(q, path, IntPtr.Zero, out var c) == 0) made.counters[path] = c;
        if (made.counters.Count > 0 && made.Collect()) return made;
        made.Dispose();
        return null;
    }

    public bool Has(string path) => counters.ContainsKey(path);

    /// Reads every counter now. A rate is over the time since the reading before.
    public bool Collect() => PdhCollectQueryData(query) == 0;

    /// What a counter gave in the last reading, by instance. An instance with no answer yet, like a rate's first, isn't in it.
    public Dictionary<string, double> Values(string path)
    {
        var all = new Dictionary<string, double>(StringComparer.Ordinal);
        if (!counters.TryGetValue(path, out var counter)) return all;
        uint size = 0;
        if (PdhGetFormattedCounterArrayW(counter, Format, ref size, out _, IntPtr.Zero) != MoreData || size is 0 or > MaxBytes) return all;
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

    /// What a counter with one answer for the whole PC, or one named instance, gave in the last reading.
    public double? One(string path) => counters.TryGetValue(path, out var c) && PdhGetFormattedCounterValue(c, Format, IntPtr.Zero, out var v) == 0 && v.Status <= 1 && double.IsFinite(v.Value) ? v.Value : null;

    public void Dispose() => PdhCloseQuery(query);
}
