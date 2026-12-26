// How Windows lays the processor out: its cores and their threads, the caches they share, NUMA nodes and packages
// (GetLogicalProcessorInformationEx). The structures are winnt.h's; what comes back is parsed from bytes, so the
// self-test can hand it a processor of any shape.

using System.Runtime.InteropServices;

namespace Rig.Helper;

public sealed class CpuTopology
{
    /// Threads as (group, mask): Windows counts processors in groups of up to 64.
    public readonly record struct Threads(ushort Group, ulong Mask)
    {
        public int Count => System.Numerics.BitOperations.PopCount(Mask);
        public int First => System.Numerics.BitOperations.TrailingZeroCount(Mask);
        public bool Overlaps(Threads o) => Group == o.Group && (Mask & o.Mask) != 0;
        /// "0-1", "4", "0-15": the logical processors as Task Manager counts them, past the first group with the group's number.
        public string Text()
        {
            var parts = new List<string>();
            for (int i = 0; i < 64; i++)
            {
                if ((Mask >> i & 1) == 0) continue;
                int from = i;
                while (i + 1 < 64 && (Mask >> i + 1 & 1) != 0) i++;
                parts.Add(from == i ? $"{from}" : $"{from}-{i}");
            }
            return (Group > 0 ? $"group {Group}: " : "") + string.Join(", ", parts);
        }
    }
    public sealed record Core(int Number, Threads On, int EfficiencyClass);
    /// Kind as winnt.h's PROCESSOR_CACHE_TYPE: 0 for everything, 1 instructions, 2 data.
    public sealed record Cache(int Level, int Kind, long Kb, int Ways, int Line, Threads On);

    public List<Core> Cores { get; } = [];
    public List<Cache> Caches { get; } = [];
    public List<(int Number, Threads On)> Numa { get; } = [];
    public int Packages { get; private set; }

    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetLogicalProcessorInformationEx(int relationship, byte[]? buffer, ref uint length);
    const int RelationAll = 0xFFFF;

    public static CpuTopology? Read()
    {
        uint size = 0;
        GetLogicalProcessorInformationEx(RelationAll, null, ref size);
        if (size is 0 or > 1 << 22) return null;
        var buf = new byte[size];
        return GetLogicalProcessorInformationEx(RelationAll, buf, ref size) ? Parse(buf.AsSpan(0, (int)Math.Min(size, buf.Length))) : null;
    }

    public static CpuTopology Parse(ReadOnlySpan<byte> b)
    {
        var t = new CpuTopology();
        for (int at = 0; at + 8 <= b.Length;)
        {
            uint kind = BitConverter.ToUInt32(b[at..]), size = BitConverter.ToUInt32(b[(at + 4)..]);
            if (size < 8 || size > b.Length - at) break;
            var s = b.Slice(at, (int)size);
            // GROUP_AFFINITY: an 8-byte mask, the group, 6 reserved bytes. PROCESSOR_ and NUMA_NODE_RELATIONSHIP put the first at 32, CACHE_ at 40.
            static Threads On(ReadOnlySpan<byte> s, int at) => s.Length >= at + 10 ? new(BitConverter.ToUInt16(s[(at + 8)..]), BitConverter.ToUInt64(s[at..])) : default;
            switch (kind)
            {
                case 0 when s.Length >= 48: t.Cores.Add(new(t.Cores.Count, On(s, 32), s[9])); break;
                case 1 when s.Length >= 48: t.Numa.Add(((int)BitConverter.ToUInt32(s[8..]), On(s, 32))); break;
                case 2 when s.Length >= 56: t.Caches.Add(new(s[8], (int)BitConverter.ToUInt32(s[16..]), BitConverter.ToUInt32(s[12..]) / 1024, s[9] == 0xFF ? 0 : s[9], BitConverter.ToUInt16(s[10..]), On(s, 40))); break;
                case 3: t.Packages++; break;
            }
            at += (int)size;
        }
        return t;
    }

    [StructLayout(LayoutKind.Sequential)] struct GROUP_AFFINITY { public UIntPtr Mask; public ushort Group; public ushort R0, R1, R2; }
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentThread();
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetThreadGroupAffinity(IntPtr thread, ref GROUP_AFFINITY affinity, out GROUP_AFFINITY previous);

    /// Runs `what` on one of these threads and puts this thread back where it was. False when Windows wouldn't move it.
    public static bool RunOn(Threads on, Action what)
    {
        if (on.Mask == 0) return false;
        var to = new GROUP_AFFINITY { Mask = (UIntPtr)(1UL << on.First), Group = on.Group };
        // The managed thread stays on its Windows thread meanwhile, so the move is undone on the same one.
        Thread.BeginThreadAffinity();
        try
        {
            if (!SetThreadGroupAffinity(GetCurrentThread(), ref to, out var before)) return false;
            try { what(); } finally { SetThreadGroupAffinity(GetCurrentThread(), ref before, out _); }
            return true;
        }
        finally { Thread.EndThreadAffinity(); }
    }

    // ----- Self-test -----

    public static byte[] Entry(uint kind, byte[] body) => [.. BitConverter.GetBytes(kind), .. BitConverter.GetBytes((uint)body.Length + 8), .. body];
    public static byte[] CoreEntry(ulong mask, byte efficiency = 0) => Entry(0, [(byte)((mask & mask - 1) != 0 ? 1 : 0), efficiency, .. new byte[20], 1, 0, .. BitConverter.GetBytes(mask), .. new byte[8]]);
    public static byte[] CacheEntry(byte level, byte ways, uint bytes, uint kind, ulong mask) => Entry(2, [level, ways, 64, 0, .. BitConverter.GetBytes(bytes), .. BitConverter.GetBytes(kind), .. new byte[18], 1, 0, .. BitConverter.GetBytes(mask), .. new byte[8]]);

    public static IEnumerable<string> SelfChecks()
    {
        // Two fast cores with two threads, and four small ones that share a cache.
        byte[] raw = [.. CoreEntry(0b11, 1), .. CoreEntry(0b1100, 1), .. CoreEntry(1 << 4), .. CoreEntry(1 << 5), .. CoreEntry(1 << 6), .. CoreEntry(1 << 7),
            .. CacheEntry(2, 10, 2 << 20, 0, 0b11), .. CacheEntry(2, 16, 4 << 20, 0, 0b11110000), .. CacheEntry(3, 12, 30 << 20, 0, 0xFF),
            .. Entry(3, new byte[40]), .. Entry(1, [0, 0, 0, 0, .. new byte[18], 0, 0, .. BitConverter.GetBytes(0xFFUL), .. new byte[8]])];
        var t = Parse(raw);
        if (t.Cores.Count != 6 || t.Cores[1] is not { EfficiencyClass: 1, On.Count: 2, On.First: 2 } || t.Packages != 1 || t.Numa.Count != 1) yield return "the sample processor's cores read wrong";
        if (t.Caches.Count != 3 || t.Caches[2] is not { Level: 3, Kb: 30 * 1024, Ways: 12, Line: 64 } || !t.Caches[1].On.Overlaps(t.Cores[4].On) || t.Caches[1].On.Overlaps(t.Cores[0].On)) yield return "the sample processor's caches read wrong";
        if (new Threads(0, 0b10111).Text() != "0-2, 4" || new Threads(1, ulong.MaxValue).Text() != "group 1: 0-63") yield return "a core's threads are written wrong";
        for (int cut = 0; cut < raw.Length; cut += 7) if (Parse(raw.AsSpan(0, cut)).Cores.Count > 6) yield return "a cut processor layout grew";
    }
}
