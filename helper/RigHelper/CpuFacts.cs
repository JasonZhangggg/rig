// The processor's sheet: what CPU-Z and HWiNFO show about it. Most comes from the processor itself (CpuId.cs) and from
// Windows' picture of its cores (CpuTopology.cs), with no admin rights. Its limits and multipliers need the PawnIO
// driver (CpuPower.cs), and each says so where it isn't in. Published figures (code name, dates) are core's
// (packages/core/src/sheet/derive/cpu.ts).

using System.Diagnostics.Eventing.Reader;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Microsoft.Win32;

namespace Rig.Helper;

public static class CpuFacts
{
    /// One kind of core: its name on the sheet, its cores, and what one of them says about itself.
    public sealed record Kind(string Name, List<CpuTopology.Core> Cores, double? BaseMhz, double? BoostMhz, List<CpuId.Cache> Caches);

    [DllImport("kernel32.dll")] static extern bool IsProcessorFeaturePresent(uint feature);
    const uint PF_VIRT_FIRMWARE_ENABLED = 21;

    static string Num(double v) => v.ToString("0.##", CultureInfo.InvariantCulture);
    static string Plural(int n, string one, string many) => n == 1 ? $"1 {one}" : $"{n} {many}";
    static T? Try<T>(Func<T?> read) { try { return read(); } catch (Exception) { return default; } }

    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner)
    {
        // An Arm PC runs this program through a translator, whose CPUID describes the translator and not the chip.
        bool arm = Try<bool?>(() => RuntimeInformation.OSArchitecture == Architecture.Arm64) == true;
        var id = arm ? null : Try(CpuId.Here);
        var top = Try(CpuTopology.Read);
        var bios = Try(SmBios.Read);
        string? named = Try(() => Reg("ProcessorNameString") as string);
        string brand = id?.Brand is { Length: > 0 } b ? b : named?.Trim() ?? "";
        string name = brand.Length > 0 ? CpuId.Tidy(brand) : "Processor";
        var s = new FactSheet("cpu", "cpu", name, main: true);
        s.Put("cpu.name", name);
        if (arm) s.WhyAll(PartFacts.Fields("cpu").Where(OnlyCpuid), No.Unsupported, "Arm processors don't have this");

        var kinds = Try(() => Kinds(id, top)) ?? [];
        Cores(s, id, top, kinds);
        if (id != null) Identity(s, id, brand);
        Board(s, bios);
        Microcode(s);
        Caches(s, top, kinds);
        if (id != null) Features(s, id);
        Limits(s, id, top, kinds);
        s.Put("cpu.npu", Try(Npu), No.Unsupported).Why("cpu.npu", No.Unsupported, "This processor has none, or its driver isn't in");
        var guards = Try(() => CpuMitigations.Read(id?.Amd == true));
        if (guards is { Count: > 0 }) s.Table("cpu.mitigations", CpuMitigations.Cols, guards);
        else s.Why("cpu.mitigations", No.Unsupported, "This version of Windows doesn't say");
        yield return s;
    }

    /// The facts that only the processor's own CPUID gives.
    static bool OnlyCpuid(string f) => f is "cpu.brand" or "cpu.vendor" or "cpu.family" or "cpu.extFamily" or "cpu.model" or "cpu.extModel" or "cpu.stepping" or "cpu.signature" or "cpu.maxLeaf" or "cpu.address"
        or "cpu.instructions" or "cpu.level" or "cpu.avx512" or "cpu.apx" or "cpu.features" or "cpu.tlb" or "cpu.sgx" or "cpu.shadowStack" or "cpu.sample" or "cpu.speedShift" or "cpu.boostState" or "cpu.multiplier" or "cpu.unlocked" or "cpu.turboRatios" or "cpu.eTurbo" or "cpu.ringRatio"
        or "cpu.pl1" or "cpu.pl2" or "cpu.tau" or "cpu.powerLock" or "cpu.pl4" or "cpu.ppt" or "cpu.tdc" or "cpu.edc" or "cpu.tjmax" or "cpu.tjOffset" or "cpu.pstates" or "cpu.smu" or "cpu.pbo";

    static object? Reg(string value)
    {
        using var k = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0");
        return k?.GetValue(value);
    }

    // ----- Cores -----

    /// The kinds of core, the fast ones first. Each core is asked what it is by running there; Windows' own ranking decides where it can't say.
    static List<Kind> Kinds(CpuId? id, CpuTopology? top)
    {
        if (top == null || top.Cores.Count == 0) return [];
        var said = top.Cores.Select(c =>
        {
            (string? kind, bool l3, double? low, double? high, List<CpuId.Cache> caches) got = (null, true, null, null, []);
            if (id != null) CpuTopology.RunOn(c.On, () => { if (CpuId.Here() is { } h) { var x = h.Caches(); got = (h.CoreKind, x.Any(y => y.Level == 3), h.BaseMhz, h.MaxMhz, x); } });
            return (core: c, got);
        }).ToList();
        return Sort(said, id?.Amd == true);
    }

    /// Names the kinds. Intel's small cores without the shared L3 are the low power ones (LP E), as on Meteor Lake and Lunar Lake.
    public static List<Kind> Sort(List<(CpuTopology.Core core, (string? kind, bool l3, double? low, double? high, List<CpuId.Cache> caches) got)> said, bool amd)
    {
        int best = said.Max(x => x.core.EfficiencyClass);
        bool mixed = said.Select(x => x.core.EfficiencyClass).Distinct().Count() > 1;
        string Of((CpuTopology.Core core, (string? kind, bool l3, double? low, double? high, List<CpuId.Cache> caches) got) x) =>
            (x.got.kind ?? (mixed ? x.core.EfficiencyClass == best ? "P" : "E" : "")) switch
            {
                "P" => amd ? "Full core" : "P-core",
                "E" => amd ? "Compact core" : x.got.caches.Count > 0 && !x.got.l3 ? "LP E-core" : "E-core",
                _ => "Core",
            };
        return said.GroupBy(Of).OrderBy(g => g.Key switch { "P-core" or "Full core" or "Core" => 0, "E-core" or "Compact core" => 1, _ => 2 })
            .Select(g => new Kind(g.Key, g.Select(x => x.core).ToList(), g.Max(x => x.got.low), g.Max(x => x.got.high), g.First().got.caches)).ToList();
    }

    public static string KindsText(IReadOnlyList<Kind> kinds) => kinds.Count == 1 ? "All the same" : string.Join(" + ", kinds.Select(k => Plural(k.Cores.Count, k.Name, k.Name + "s")));

    public static string SmtText(IReadOnlyList<Kind> kinds, int? made, bool vm)
    {
        var two = kinds.Where(k => k.Cores.Any(c => c.On.Count > 1)).ToList();
        if (two.Count > 0) return two.Count == kinds.Count ? "On, two threads a core" : $"On, for the {string.Join(" and ", two.Select(k => k.Name + "s"))}";
        return vm ? "One thread a core in this virtual machine" : made == 1 ? "This model doesn't have it" : made > 1 ? "Off, in the BIOS" : "One thread a core: this model has none, or it's off in the BIOS";
    }

    static void Cores(FactSheet s, CpuId? id, CpuTopology? top, List<Kind> kinds)
    {
        string[] mine = ["cpu.coreKinds", "cpu.smt", "cpu.kinds", "cpu.layout", "cpu.ccds", "cpu.numa", "cpu.packages", "cpu.bestCores"];
        s.Put("cpu.cores", (long?)(top?.Cores.Count is > 0 and var n ? n : null)).Put("cpu.threads", (long?)(top?.Cores.Sum(c => c.On.Count) is > 0 and var t ? t : null));
        if (top == null || kinds.Count == 0) { s.WhyAll(mine, No.Failed); return; }

        s.Put("cpu.coreKinds", KindsText(kinds));
        s.Put("cpu.smt", SmtText(kinds, id?.ThreadsPerCoreMade, Vm(id)));
        s.Put("cpu.packages", (long?)Math.Max(1, top.Packages)).Put("cpu.numa", (long?)Math.Max(1, top.Numa.Count));
        string? Cache(Kind k, int level, string kind) => k.Caches.FirstOrDefault(c => c.Level == level && c.Kind == kind) is { } c ? CpuId.Size(c.Kb) : null;
        s.Table("cpu.kinds", ["Kind", "Cores", "Threads", "Base MHz", "Boost MHz", "L1 data", "L1 instruction", "L2"],
            kinds.Select(k => new object?[] { k.Name, k.Cores.Count, k.Cores.Sum(c => c.On.Count), k.BaseMhz, k.BoostMhz, Cache(k, 1, "data"), Cache(k, 1, "instruction"), Cache(k, 2, "") }));

        var l3 = top.Caches.Where(c => c.Level == 3).ToList();
        var rank = Try(() => Ranks(id, top)) ?? [];
        var order = rank.Values.Distinct().OrderByDescending(v => v).ToList();
        var l2 = top.Caches.Where(c => c.Level == 2).ToList();
        static (int? Group, long? Kb) Its(CpuTopology.Core c, List<CpuTopology.Cache> all) => all.FindIndex(x => x.On.Overlaps(c.On)) is >= 0 and var i ? (i, all[i].Kb) : (null, null);
        // Cores are named as the sensors name them: counted from 1, each kind on its own.
        (string Kind, int N) Called(CpuTopology.Core c) => kinds.First(k => k.Cores.Contains(c)) is var k ? (k.Name, k.Cores.IndexOf(c) + 1) : default;
        s.Table("cpu.layout", ["Core", "Kind", "Threads", "L2 group", "L2 KB", "L3 group", "L3 KB", "NUMA node", "Clock rank"], top.Cores.Take(256).Select(c => new object?[]
        {
            Called(c).N, Called(c).Kind, c.On.Text(), Its(c, l2).Group, Its(c, l2).Kb, Its(c, l3).Group, Its(c, l3).Kb,
            top.Numa.FirstOrDefault(x => x.On.Overlaps(c.On)) is { On.Mask: > 0 } node ? node.Number : null, rank.TryGetValue(c.Number, out int r) ? order.IndexOf(r) + 1 : null,
        }));
        if (l3.Count == 0) s.Why("cpu.ccds", No.Unsupported, "Its cores share no L3");
        else s.Put("cpu.ccds", GroupsText(l3.Select(c => top.Cores.Count(x => x.On.Overlaps(c.On))).ToList()));

        if (order.Count > 1) s.Put("cpu.bestCores", BestText(top.Cores.Where(c => rank.ContainsKey(c.Number)).OrderByDescending(c => rank[c.Number]).Take(4).Select(Called).ToList()));
        else if (order.Count == 1) s.Put("cpu.bestCores", "None stands out: all are rated the same");
        else s.Why("cpu.bestCores", No.Unsupported, "Neither the processor nor Windows' log ranks them");
    }

    /// "P2, P3, P1, P4, best first", or "Cores 2, 5, 1, 7, best first" where all are one kind.
    public static string BestText(IReadOnlyList<(string Kind, int N)> best)
    {
        static string Short(string kind) => kind switch { "P-core" => "P", "E-core" => "E", "LP E-core" => "LP", "Compact core" => "c", _ => "" };
        string list = string.Join(", ", best.Select(b => Short(b.Kind) + b.N));
        return best.All(b => Short(b.Kind) == "") ? $"Cores {list}, best first" : $"{list}, best first";
    }

    public static string GroupsText(IReadOnlyList<int> cores) => cores.Count == 1 ? $"One, with {Plural(cores[0], "core", "cores")}" : cores.Distinct().Count() == 1 ? $"{cores.Count}, with {Plural(cores[0], "core", "cores")} each" : $"{cores.Count}, with {string.Join(" and ", cores)} cores";

    /// A virtual machine. One that runs a hypervisor of its own (memory integrity on, say) looks like a real PC to CPUID, so
    /// the name it gives itself counts too.
    public static bool Vm(CpuId? id) => id is { UnderHypervisor: true, HypervisorRoot: false } || VmName(Try(SmBios.Read)) != null;
    static readonly Regex guest = new(@"virtual machine|vmware|virtualbox|\bkvm\b|qemu|\bxen\b|parallels|bochs|bhyve|google compute engine|amazon ec2", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    public static string? VmName(SmBios.Table? t) => t?.First(1) is { } s && $"{s.S(4)} {s.S(5)}".Trim() is { Length: > 0 } n && guest.IsMatch(n) ? n : null;
    /// What it runs on, in words.
    public static string VmText(CpuId? id) => VmName(Try(SmBios.Read)) ?? id?.Hypervisor ?? "";

    /// How the cores rank by their highest clock: AMD's own register where the driver is in, else what Windows noted at start (System log, Kernel-Processor-Power 55).
    static Dictionary<int, int> Ranks(CpuId? id, CpuTopology top)
    {
        var found = new Dictionary<int, int>();
        if (id is { Amd: true } && !Vm(id))
            CpuPower.WithMsrs(false, msr => { foreach (var c in top.Cores) CpuTopology.RunOn(c.On, () => { if (CpuPower.AmdRank(msr) is int r) found[c.Number] = r; }); return msr; });
        if (found.Count == top.Cores.Count) return found;
        found.Clear();
        int threads = top.Cores.Sum(c => c.On.Count);
        var query = new EventLogQuery("System", PathType.LogName, "*[System[Provider[@Name='Microsoft-Windows-Kernel-Processor-Power'] and EventID=55]]") { ReverseDirection = true };
        using var reader = new EventLogReader(query);
        for (int i = 0; i < threads && reader.ReadEvent() is { } e; i++)
            using (e)
                if (Event55(e.ToXml()) is { } p && top.Cores.FirstOrDefault(c => c.On.Group == p.group && c.On.Mask >> p.number % 64 % 64 is var m && (m & 1) == 1) is { } core)
                    found[core.Number] = Math.Max(found.GetValueOrDefault(core.Number), p.percent);
        return found.Count == top.Cores.Count ? found : [];
    }

    /// Windows' event 55: which processor, and its highest performance as a percent of its base.
    public static (int group, int number, int percent)? Event55(string xml)
    {
        try
        {
            var data = XDocument.Parse(xml).Descendants().Where(x => x.Name.LocalName == "Data" && x.Attribute("Name") != null).ToDictionary(x => x.Attribute("Name")!.Value, x => x.Value);
            int Get(string n) => int.Parse(data[n], CultureInfo.InvariantCulture);
            return Get("MaximumPerformancePercent") is > 0 and < 1000 and var p ? (Get("Group"), Get("Number"), p) : null;
        }
        catch (Exception e) when (e is System.Xml.XmlException or KeyNotFoundException or FormatException or ArgumentException or OverflowException) { return null; }
    }

    // ----- Who it is -----

    static void Identity(FactSheet s, CpuId id, string brand)
    {
        s.Put("cpu.brand", brand).Put("cpu.vendor", id.Vendor);
        s.Put("cpu.family", $"{id.BaseFamily:X}").Put("cpu.extFamily", $"{id.Family:X}").Put("cpu.model", $"{id.BaseModel:X}").Put("cpu.extModel", $"{id.Model:X}").Put("cpu.stepping", $"{id.Stepping:X}");
        s.Put("cpu.signature", $"{id.Signature:X8}");
        s.Put("cpu.maxLeaf", id.MaxExtended > 0 ? $"{id.MaxLeaf:X}h / {id.MaxExtended:X}h" : $"{id.MaxLeaf:X}h");
        s.Put("cpu.address", id.Address is var (p, l) ? $"{p}-bit real, {l}-bit in a program" : null, No.Unsupported);
        // Intel's samples say so, or carry the made-up number 0000; AMD's carry a code like 100-000000001-03 for a name.
        s.Put("cpu.sample", Vm(id) ? "A virtual machine's processor" : Sample(brand) ? "Engineering sample" : "Production");
    }
    public static bool Sample(string brand) => Regex.IsMatch(brand, @"Eng(ineering)? Sample|\b0000\b|^\s*AMD\s+100-0", RegexOptions.IgnoreCase);

    public static string? MicrocodeNow() => Revision(Reg("Update Revision") as byte[]);

    static void Microcode(FactSheet s)
    {
        s.Put("cpu.microcode", Try(MicrocodeNow), No.Unsupported);
        s.Put("cpu.microcodeBios", Try(() => Revision(Reg("Previous Update Revision") as byte[])), No.Unsupported);
        foreach (var f in new[] { "cpu.microcode", "cpu.microcodeBios" }) s.Why(f, No.Unsupported, "Windows doesn't list one here");
    }

    /// Windows keeps the revision as the register it's read from: 8 bytes with the number in the high half (Intel) or the low one.
    public static string? Revision(byte[]? b)
    {
        if (b is not { Length: >= 4 }) return null;
        uint low = BitConverter.ToUInt32(b, 0), high = b.Length >= 8 ? BitConverter.ToUInt32(b, 4) : 0;
        uint v = high != 0 ? high : low;
        return v is 0 or uint.MaxValue ? null : $"0x{v:X}";
    }

    static void Board(FactSheet s, SmBios.Table? bios)
    {
        // Type 4: the processor in its socket. Type 3 at 05h is a main processor, and bit 6 at 18h says the socket is filled.
        var p = bios?.Of(4).FirstOrDefault(x => x.B(5) == 3 && (x.B(0x18) & 0x40) != 0);
        s.Put("cpu.socket", p?.S(0x32) ?? (p?.B(0x19) is byte u ? Sockets.GetValueOrDefault(u) : null), No.Unsupported);
        s.Put("cpu.partNumber", p?.S(0x22), No.Unsupported).Why("cpu.partNumber", No.Unsupported, "The board doesn't pass it on. It's printed on the processor");
        s.Put("cpu.serial", p?.S(0x20), No.Unsupported).Why("cpu.serial", No.Unsupported, "Processors keep it to themselves. It's printed on the chip");
        if (p?.W(0x12) is >= 50 and <= 500 and var clock) s.Put("cpu.busMhz", (double?)clock, No.Unsupported);
    }

    // DSP0134's processor upgrade numbers for sockets a PC of the last fifteen years can have.
    public static readonly Dictionary<byte, string> Sockets = new()
    {
        [0x15] = "LGA775", [0x19] = "LGA1366", [0x1B] = "AM3", [0x1D] = "LGA1156", [0x24] = "LGA1155", [0x26] = "LGA2011", [0x27] = "FS1", [0x28] = "FS2", [0x29] = "FM1", [0x2A] = "FM2", [0x2B] = "LGA2011-3", [0x2D] = "LGA1150",
        [0x2E] = "BGA1168", [0x2F] = "BGA1234", [0x30] = "BGA1364", [0x31] = "AM4", [0x32] = "LGA1151", [0x33] = "BGA1356", [0x34] = "BGA1440", [0x35] = "BGA1515", [0x38] = "SP3r2 (TR4)", [0x39] = "LGA2066", [0x3C] = "BGA1528",
        [0x3E] = "LGA1200", [0x40] = "LGA1700", [0x41] = "BGA1744", [0x42] = "BGA1781", [0x49] = "AM5", [0x4B] = "SP6", [0x51] = "BGA1964", [0x52] = "BGA1792", [0x53] = "BGA2049", [0x54] = "BGA2551", [0x55] = "LGA1851", [0x56] = "BGA2114", [0x57] = "BGA2833",
    };

    // ----- Caches -----

    /// "8 × 32 KB, 8-way, 64-byte line", or one such for each size: "8 × 48 KB, 12-way; 16 × 32 KB, 8-way, 64-byte line".
    public static string? CacheText(IEnumerable<CpuTopology.Cache> caches)
    {
        var same = caches.GroupBy(c => (c.Kb, c.Ways, c.Line)).OrderByDescending(g => g.Key.Kb).ToList();
        return same.Count == 0 ? null : string.Join("; ", same.Select(g => $"{(g.Count() > 1 ? $"{g.Count()} × " : "")}{CpuId.Size(g.Key.Kb)}, {CpuId.WaysText(g.Key.Ways, g.Key.Line)}"));
    }

    public static readonly string[] CacheCols = ["Cache", "Cores", "Count", "KB", "Ways", "Line bytes", "Shared by"];

    /// Every cache the chip has, the ones alike on one row, with the kind of core it serves and how many cores share each. 0 ways: fully associative.
    public static List<object?[]> CacheRows(CpuTopology top, List<Kind> kinds)
    {
        string? Serves(CpuTopology.Cache c) => kinds.Where(k => k.Cores.Any(x => x.On.Overlaps(c.On))).Select(k => k.Name).ToList() is [var one] && kinds.Count > 1 ? one : null;
        string Name(CpuTopology.Cache c) => c switch { { Level: 1, Kind: 2 } => "L1 data", { Level: 1, Kind: 1 } => "L1 instruction", _ => $"L{c.Level}" };
        return top.Caches.Where(c => c.Kind is 0 or 1 or 2)
            .GroupBy(c => (c.Level, Order: c.Kind == 1 ? 1 : 0, Name: Name(c), Serves: Serves(c), c.Kb, c.Ways, c.Line, Share: top.Cores.Count(x => x.On.Overlaps(c.On))))
            .OrderBy(g => g.Key.Level).ThenBy(g => g.Key.Order).ThenBy(g => kinds.FindIndex(k => k.Name == g.Key.Serves)).ThenByDescending(g => g.Key.Kb)
            .Select(g => new object?[] { g.Key.Name, g.Key.Serves, g.Count(), g.Key.Kb, g.Key.Ways, g.Key.Line, g.Key.Share }).ToList();
    }

    static void Caches(FactSheet s, CpuTopology? top, List<Kind> kinds)
    {
        if (top?.Caches.Count > 0 && kinds.Count > 0) s.Table("cpu.caches", CacheCols, CacheRows(top, kinds)); else s.Why("cpu.caches", No.Failed);
        var all = top?.Caches ?? [];
        string failed = all.Count == 0 ? No.Failed : No.Unsupported;
        s.Put("cpu.l1d", CacheText(all.Where(c => c is { Level: 1, Kind: 2 })), failed).Put("cpu.l1i", CacheText(all.Where(c => c is { Level: 1, Kind: 1 })), failed);
        s.Put("cpu.l2", CacheText(all.Where(c => c.Level == 2)), failed);
        var l3 = all.Where(c => c.Level == 3).ToList();
        s.Put("cpu.l3", CacheText(l3), failed);
        if (l3.Count > 0 && top != null)
        {
            var share = l3.Select(c => top.Cores.Count(x => x.On.Overlaps(c.On))).ToList();
            int without = top.Cores.Count(x => !l3.Any(c => c.On.Overlaps(x.On)));
            s.Put("cpu.l3Shared", share.Count == 1 ? without > 0 ? $"{Plural(share[0], "core", "cores")}; {without} have none" : share[0] switch { 1 => "One core", 2 => "Both cores", var n => $"All {n} cores" } : share.Distinct().Count() == 1 ? $"{Plural(share[0], "core", "cores")} each" : string.Join(" and ", share) + " cores");
        }
        if (l3.Count == 0) s.WhyAll(["cpu.l3Shared"], failed, all.Count > 0 ? "This processor has no L3" : null).Why("cpu.l3", failed, all.Count > 0 ? "This processor has none" : null);
        s.Put("cpu.l4", CacheText(all.Where(c => c.Level == 4)), No.Unsupported);
        s.Why("cpu.l4", No.Unsupported, "This processor has none");
    }

    // ----- What it can do -----

    static void Features(FactSheet s, CpuId id)
    {
        var all = id.Features();
        bool Has(string n) => all.Any(f => f.Here && f.Name == n);
        s.Put("cpu.instructions", id.Instructions() is { Count: > 0 } list ? list : null).Put("cpu.level", id.X64Level());
        var wide = all.Where(f => f.Here && f.Name.StartsWith("AVX-512", StringComparison.Ordinal)).Select(f => f.Name["AVX-512".Length..].TrimStart()).ToList();
        s.Put("cpu.avx512", id.Avx10 > 0 ? $"AVX10.{id.Avx10}" + (wide.Count > 0 ? $", and AVX-512 {string.Join(", ", wide)}" : "") : wide.Count > 0 ? $"AVX-512 {string.Join(", ", wide)}" : "No");
        s.Put("cpu.apx", (bool?)Has("APX")).Put("cpu.shadowStack", (bool?)Has("CET shadow stack"));
        s.Put("cpu.sgx", Has("SGX") ? "SGX is on" : string.Join(", ", new[] { "TME", "SME", "SEV", "SEV-ES", "SEV-SNP" }.Where(Has)) is { Length: > 0 } sealedBy ? sealedBy : "None that programs can use");
        s.Table("cpu.features", ["Group", "Feature", "Here", "What it's for"], all.Select(f => new object?[] { f.Group, f.Name, f.Here, f.What }));
        if (id.Tlbs() is { Count: > 0 } tlb) s.Table("cpu.tlb", CpuId.TlbCols, tlb); else s.Why("cpu.tlb", No.Unsupported);

        string made = id.Intel ? "Intel VT-x" : id.Amd ? "AMD-V" : "";
        bool? on = Vm(id) ? null : id.HypervisorRoot || Try<bool?>(() => IsProcessorFeaturePresent(PF_VIRT_FIRMWARE_ENABLED)) == true;
        s.Put("cpu.virtualization", Vm(id) ? $"This PC is itself a virtual machine ({VmText(id)})" : on == true ? $"On ({made})" : Has("VT-x") || Has("AMD-V (SVM)") ? $"Off in the BIOS ({made})" : "Not found: turned off, or this processor has none");
        if (!Vm(id)) s.Put("cpu.speedShift", Has("Speed Shift (HWP)") ? "Yes, with Speed Shift" : Has("CPPC") ? "Yes, with CPPC" : "No, Windows picks them");
        // The bit goes away when the BIOS turns Turbo Boost off (SDM, leaf 06h). AMD's own switch is a register (Limits below).
        if (Vm(id)) s.WhyAll(["cpu.boostState", "cpu.speedShift"], No.Unsupported, "Up to the PC this virtual machine runs on");
        else if (id.Intel) s.Put("cpu.boostState", Has("Turbo Boost") ? "On" : "Off in the BIOS, or this model has none");
    }

    static string? Npu()
    {
        // Windows' class for AI accelerators (ComputeAccelerator, {f01a9d53-3ff6-48d2-9f97-c8a7004be10c}).
        return DevNodes.Under("PCI").Concat(DevNodes.Under("ACPI")).Select(i => DevNodes.Node(i)).OfType<uint>()
            .Where(n => string.Equals(DevNodes.Text(n, DevNodes.Class), "ComputeAccelerator", StringComparison.OrdinalIgnoreCase)).Select(DevNodes.Name).FirstOrDefault(x => x != null);
    }

    // ----- Limits and multipliers -----

    static readonly string[] IntelOnly = ["cpu.pl1", "cpu.pl2", "cpu.tau", "cpu.powerLock", "cpu.pl4", "cpu.turboRatios", "cpu.eTurbo", "cpu.ringRatio"];
    static readonly string[] AmdOnly = ["cpu.ppt", "cpu.tdc", "cpu.edc", "cpu.pstates", "cpu.smu", "cpu.pbo"];
    static readonly string[] Msrs = ["cpu.pl1", "cpu.pl2", "cpu.tau", "cpu.powerLock", "cpu.turboRatios", "cpu.multiplier", "cpu.unlocked", "cpu.tjmax", "cpu.tjOffset", "cpu.pstates", "cpu.boostState"];

    static void Limits(FactSheet s, CpuId? id, CpuTopology? top, List<Kind> kinds)
    {
        s.Put("cpu.baseMhz", id?.BaseMhz ?? Try<double?>(() => Reg("~MHz") is int mhz && mhz is >= 200 and <= 9000 ? mhz : null), No.Unsupported);
        s.Put("cpu.boostMhz", id?.MaxMhz, No.Unsupported);
        if (id?.BusMhz is double bus) s.Put("cpu.busMhz", bus);
        s.Why("cpu.busMhz", No.Unsupported, "The board doesn't say");
        if (id == null) { s.WhyAll([.. IntelOnly, .. AmdOnly, .. Msrs, "cpu.tdp"], No.Unsupported); return; }

        if (!id.Intel) s.WhyAll(IntelOnly, No.Unsupported, id.Amd ? "Intel's own limit: AMD has PPT, TDC and EDC" : null);
        if (!id.Amd) s.WhyAll(AmdOnly, No.Unsupported, id.Intel ? "Only on AMD processors" : null);
        if (Vm(id)) s.WhyAll([.. Msrs, .. IntelOnly, .. AmdOnly, "cpu.tdp"], No.Unsupported, "A virtual machine doesn't get to see this");
        if (id.Amd)
        {
            // Kept in tables whose layout AMD publishes for nobody, and answered only through its controller's command mailbox.
            s.WhyAll(["cpu.ppt", "cpu.tdc", "cpu.edc"], No.Unsupported, "AMD doesn't publish where its processors keep this. Ryzen Master shows it");
            s.WhyAll(["cpu.smu", "cpu.pbo"], No.Unsupported, "It only answers commands sent to the chip's controller, and Rig sends none. Ryzen Master shows it");
            s.Why("cpu.multiplier", No.Unsupported, "AMD's boost isn't a fixed multiple").Why("cpu.unlocked", No.Unsupported, "AMD's processors don't say. Most desktop Ryzens are unlocked");
            s.Why("cpu.tdp", No.Unsupported);
            s.WhyAll(["cpu.tjmax", "cpu.tjOffset"], No.Unsupported, "AMD's processors don't say. It's on the model's page on AMD's site");
        }
        if (id.Intel) s.WhyAll(["cpu.pl4", "cpu.ringRatio"], No.Unsupported, "The sensor driver doesn't let this one be read yet");
        if (id.Intel && kinds.Any(k => k.Name.EndsWith("E-core", StringComparison.Ordinal))) s.Why("cpu.eTurbo", No.Unsupported, "The sensor driver doesn't let this one be read yet");
        else s.Why("cpu.eTurbo", No.Unsupported, "This processor has no E-cores");

        if (!Vm(id) && Try(() => Native.IsAdmin()))
        {
            if (id.Intel && CpuPower.WithMsrs(true, CpuPower.DecodeIntel) is { } i) IntelLimits(s, id, i, kinds, top?.Cores.Count ?? 0);
            if (id.Amd) CpuPower.WithMsrs(false, msr =>
            {
                if (CpuPower.DecodeAmd(msr, id.Family, id.Model) is { Count: > 0 } p) s.Table("cpu.pstates", ["State", "MHz", "Volts"], p.Select(x => new object?[] { $"P{x.Number}", x.Mhz, x.Volts }));
                if (CpuPower.AmdBoost(msr) is bool on) s.Put("cpu.boostState", on ? "On" : "Off in the BIOS");
                return msr;
            });
        }
        // What the registers would have answered: why they weren't read, or that they gave nothing.
        string why = !Try(() => Native.IsAdmin()) ? No.Admin : Try<bool?>(() => LibreHardwareMonitor.PawnIo.PawnIo.IsInstalled) == true ? No.Failed : No.PawnIO;
        if (id.Intel && id.MaxMhz is double top1 && id.BusMhz is double b1) s.Put("cpu.multiplier", $"Up to {Num(top1 / b1)}x");
        s.WhyAll([.. Msrs, "cpu.tdp"], why);
    }

    static void IntelLimits(FactSheet s, CpuId id, CpuPower.Intel i, List<Kind> kinds, int cores)
    {
        // The field's highest number is how boards say "no limit".
        void Limit(string field, double? w) { if (w is >= 4090) s.Put(field, "No limit (the setting is at its highest)"); else if (w != null) s.Put(field, w); }
        Limit("cpu.pl1", i.Pl1);
        Limit("cpu.pl2", i.Pl2);
        s.Put("cpu.tdp", i.Tdp).Put("cpu.powerLock", i.Locked);
        if (i.Tau is double t) s.Put("cpu.tau", $"{Num(t)} s");
        if (i.TjMax is int tj) s.Put("cpu.tjmax", (double?)tj).Put("cpu.tjOffset", i.TjOffset is > 0 and < 60 and var o ? $"{o}°C: it slows down at {tj - o}°C" : "None");
        if (i.RatioOpen is bool open) s.Put("cpu.unlocked", open ? "Multiplier unlocked" : "Multiplier locked");
        bool oneKind = kinds.Count == 1;
        if (i.Turbo.Length > 0 && i.MinRatio is int min) s.Put("cpu.multiplier", $"{min}x to {i.Turbo.Max()}x");
        // Server chips and mixed ones use the register's bytes for groups of cores, not for how many are busy.
        if (oneKind && cores <= 8 && !Server(id)) s.Put("cpu.turboRatios", CpuPower.TurboText(i.Turbo, cores));
        else s.Why("cpu.turboRatios", No.Unsupported, oneKind ? "This processor groups its cores in a way Rig doesn't read" : "On processors with two kinds of core, Rig doesn't read this yet");
    }
    /// Intel's server and high-end desktop designs: Haswell-E, Broadwell-E and D, Skylake-X, Ice Lake, Sapphire and Emerald Rapids, Granite Rapids.
    static bool Server(CpuId id) => id.Model is 0x3F or 0x4F or 0x56 or 0x55 or 0x6A or 0x6C or 0x8F or 0xCF or 0xAD or 0xAE;

    public static IEnumerable<string> SelfChecks()
    {
        if (Revision([0, 0, 0, 0, 0x04, 1, 0, 0]) != "0x104" || Revision([0x12, 0x12, 0x20, 0x0A, 0, 0, 0, 0]) != "0xA201212" || Revision(new byte[8]) != null || Revision(null) != null) yield return "a microcode revision reads wrong";
        const string e55 = "<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System/><EventData><Data Name='Group'>0</Data><Data Name='Number'>7</Data><Data Name='NominalFrequency'>3600</Data><Data Name='MaximumPerformancePercent'>136</Data></EventData></Event>";
        if (Event55(e55) != (0, 7, 136) || Event55("<a/>") != null || Event55("no") != null) yield return "Windows' note on a core's best clock reads wrong";
        CpuTopology.Core C(int n, ulong mask, int eff = 0) => new(n, new(0, mask), eff);
        CpuId.Cache l2 = new(2, "", 2048, 16, 64, 1, false), l3 = new(3, "", 24576, 12, 64, 1, false);
        // A Core Ultra: 2 P-cores with two threads, 2 E-cores, and 1 LP E-core that has no L3.
        var mixed = Sort([(C(0, 3, 1), ("P", true, 1400, 4800, [l2, l3])), (C(1, 12, 1), ("P", true, 1400, 4800, [l2, l3])), (C(2, 16), ("E", true, 900, 3800, [l2, l3])), (C(3, 32), ("E", true, 900, 3800, [l2, l3])), (C(4, 64), ("E", false, 700, 2500, [l2]))], false);
        if (KindsText(mixed) != "2 P-cores + 2 E-cores + 1 LP E-core" || SmtText(mixed, 2, false) != "On, for the P-cores") yield return $"a mixed processor reads {KindsText(mixed)}, {SmtText(mixed, 2, false)}";
        var plain = Sort(Enumerable.Range(0, 8).Select(n => (C(n, 1UL << n), ((string?)null, true, (double?)3000, (double?)4700, new List<CpuId.Cache> { l2, l3 }))).ToList(), false);
        if (KindsText(plain) != "All the same" || SmtText(plain, 1, false) != "This model doesn't have it" || SmtText(plain, 2, false) != "Off, in the BIOS") yield return "a processor with one kind of core reads wrong";
        if (CacheText([new(1, 2, 32, 8, 64, new(0, 1)), new(1, 2, 32, 8, 64, new(0, 2)), new(1, 2, 48, 12, 64, new(0, 4))]) is var t && t != "48 KB, 12-way, 64-byte line; 2 × 32 KB, 8-way, 64-byte line") yield return $"caches read {t}";
        // The same processor's caches: a P-core's own L2, one shared by the E-cores, and an L3 the LP E-core has no part in.
        var laid = new CpuTopology();
        laid.Cores.AddRange(mixed.SelectMany(k => k.Cores));
        laid.Caches.AddRange([new(1, 1, 64, 8, 64, new(0, 3)), new(1, 2, 48, 12, 64, new(0, 3)), new(1, 2, 48, 12, 64, new(0, 12)), new(2, 0, 2048, 16, 64, new(0, 3)), new(2, 0, 2048, 16, 64, new(0, 12)), new(2, 0, 2048, 16, 64, new(0, 48)), new(3, 0, 24576, 12, 64, new(0, 63))]);
        string rows = string.Join("; ", CacheRows(laid, mixed).Select(r => string.Join(" ", r.Select(x => x ?? "-"))));
        if (rows != "L1 data P-core 2 48 12 64 1; L1 instruction P-core 1 64 8 64 1; L2 P-core 2 2048 16 64 1; L2 E-core 1 2048 16 64 2; L3 - 1 24576 12 64 4") yield return $"the cache table reads {rows}";
        if (BestText([("P-core", 2), ("P-core", 1)]) != "P2, P1, best first" || BestText([("Core", 5), ("Core", 1)]) != "Cores 5, 1, best first") yield return "the best cores read wrong";
        if (GroupsText([8]) != "One, with 8 cores" || GroupsText([8, 8]) != "2, with 8 cores each" || GroupsText([4, 8]) != "2, with 4 and 8 cores") yield return "core groups read wrong";
        if (!Sample("Genuine Intel(R) CPU 0000 @ 2.40GHz") || !Sample("AMD Eng Sample: 100-000000001") || Sample("Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz") || Sample("AMD Ryzen 9 9950X3D 16-Core Processor")) yield return "a sample processor is told apart wrong";
    }
}
