// What a processor says about itself through its CPUID instruction, turned into the facts CPU-Z shows. No admin rights
// and no driver needed. Everything here takes the answers as numbers, so the self-tests run it on recorded processors.
//
// Leaves and bits: Intel's Software Developer's Manual volume 2A and AMD's APM volume 3 appendix E, checked against
// edk2's Register/Intel/Cpuid.h and Register/Amd/Cpuid.h (BSD-2) and LLVM's Host.cpp (Apache-2.0).

using System.Runtime.Intrinsics.X86;
using System.Text;
using System.Text.RegularExpressions;

namespace Rig.Helper;

public sealed class CpuId
{
    public readonly record struct Regs(uint A, uint B, uint C, uint D);

    readonly Func<uint, uint, Regs> ask;
    readonly Dictionary<(uint, uint), Regs> seen = [];
    public uint MaxLeaf { get; }
    public uint MaxExtended { get; }

    public CpuId(Func<uint, uint, Regs> ask)
    {
        this.ask = ask;
        MaxLeaf = ask(0, 0).A;
        uint x = ask(0x80000000, 0).A;
        MaxExtended = x is >= 0x80000000 and < 0x80010000 ? x : 0;
    }

    /// This PC's processor, on whichever core the thread runs. Null where there is no CPUID (an Arm PC's own processor).
    public static CpuId? Here() => X86Base.IsSupported ? new(static (l, s) => { var (a, b, c, d) = X86Base.CpuId((int)l, (int)s); return new((uint)a, (uint)b, (uint)c, (uint)d); }) : null;

    /// A leaf the processor doesn't have reads as zeros. (Asked for anyway, an Intel one answers with its last leaf instead.)
    public Regs this[uint leaf, uint sub = 0]
    {
        get
        {
            if (leaf >= 0x80000000 ? leaf > MaxExtended : leaf > MaxLeaf) return default;
            if (!seen.TryGetValue((leaf, sub), out var r)) seen[(leaf, sub)] = r = ask(leaf, sub);
            return r;
        }
    }

    static string Text(params uint[] regs) => Encoding.ASCII.GetString(regs.SelectMany(BitConverter.GetBytes).TakeWhile(b => b != 0).ToArray()).Trim();
    static bool Bit(uint v, int n) => (v >> n & 1) != 0;
    static uint Bits(uint v, int low, int high) => v >> low & (uint)((1UL << high - low + 1) - 1);

    // ----- Who it is -----

    public string Vendor => this[0] is var r ? Text(r.B, r.D, r.C) : "";
    public bool Intel => Vendor == "GenuineIntel";
    public bool Amd => Vendor is "AuthenticAMD" or "HygonGenuine";
    /// The maker's own words for it, as CPU-Z's Specification line shows them.
    public string Brand => MaxExtended >= 0x80000004 ? Regex.Replace(Text([.. Enumerable.Range(0, 3).SelectMany(i => { var r = this[0x80000002 + (uint)i]; return new[] { r.A, r.B, r.C, r.D }; })]), @"\s+", " ") : "";
    /// The brand without the marks and the clock: "Intel Core i7-9700".
    public static string Tidy(string brand) => Regex.Replace(Regex.Replace(brand, @"\((R|TM|C)\)|®|™|\s+CPU\b|\bGenuine\b|@.*$|\b(\d+|Dual|Quad|Six|Eight|Twelve|Sixteen)-Core\b|\bProcessor\b", " ", RegexOptions.IgnoreCase), @"\s+", " ").Trim();

    public uint Signature => this[1].A;
    public int Stepping => (int)Bits(Signature, 0, 3);
    public int BaseModel => (int)Bits(Signature, 4, 7);
    public int BaseFamily => (int)Bits(Signature, 8, 11);
    public int ExtModel => (int)Bits(Signature, 16, 19);
    public int ExtFamily => (int)Bits(Signature, 20, 27);
    public int Family => BaseFamily == 15 ? BaseFamily + ExtFamily : BaseFamily;
    public int Model => BaseFamily is 6 or 15 ? ExtModel << 4 | BaseModel : BaseModel;

    /// A hypervisor sits under Windows: a virtual machine, or Windows' own when Hyper-V or memory integrity is on.
    public bool UnderHypervisor => Bit(this[1].C, 31);
    /// The hypervisor's own name, like "Microsoft Hv" or "KVMKVMKVM". Its leaves lie outside the usual range.
    public string Hypervisor => UnderHypervisor ? ask(0x40000000, 0) is var r ? Text(r.B, r.C, r.D) : "" : "";
    /// Windows' own hypervisor with Windows in charge of it (the root partition), not a virtual machine: leaf 40000003h, EBX bit 0 (CreatePartitions).
    public bool HypervisorRoot => Hypervisor == "Microsoft Hv" && Bit(ask(0x40000003, 0).B, 0);

    // ----- Clocks, from leaf 16h (Intel from Skylake on) -----

    static double? Mhz(uint v) => v is >= 100 and <= 9000 ? v : null;
    public double? BaseMhz => Mhz(this[0x16].A & 0xFFFF);
    public double? MaxMhz => Mhz(this[0x16].B & 0xFFFF);
    public double? BusMhz => this[0x16].C is >= 50 and <= 500 and var v ? v : null;

    // ----- Caches -----

    public sealed record Cache(int Level, string Kind, long Kb, int Ways, int Line, int Threads, bool Inclusive);

    /// Leaf 4 (Intel) or 8000001Dh (AMD), which share a layout: one cache per subleaf, as the core it's asked on sees them.
    public List<Cache> Caches()
    {
        var list = new List<Cache>();
        uint leaf = Amd ? Bit(this[0x80000001].C, 22) ? 0x8000001Du : 0 : MaxLeaf >= 4 ? 4u : 0;
        for (uint i = 0; leaf != 0 && i < 16; i++)
        {
            var r = this[leaf, i];
            uint kind = Bits(r.A, 0, 4);
            if (kind is 0 or > 3) break;
            int ways = (int)Bits(r.B, 22, 31) + 1, parts = (int)Bits(r.B, 12, 21) + 1, line = (int)Bits(r.B, 0, 11) + 1;
            long bytes = (long)ways * parts * line * ((long)r.C + 1);
            // Bit 9: fully associative, so the ways are the whole of it.
            list.Add(new((int)Bits(r.A, 5, 7), kind switch { 1 => "data", 2 => "instruction", _ => "" }, bytes / 1024, Bit(r.A, 9) ? 0 : ways, line, (int)Bits(r.A, 14, 25) + 1, Bit(r.D, 1)));
        }
        return list;
    }

    public static string WaysText(int ways, int line) => $"{(ways == 0 ? "fully associative" : ways == 1 ? "direct mapped" : $"{ways}-way")}, {line}-byte line";
    public static string Size(long kb) => kb >= 1024 && kb % 1024 == 0 ? $"{kb / 1024} MB" : kb >= 1024 ? $"{(kb / 1024.0).ToString("0.##", System.Globalization.CultureInfo.InvariantCulture)} MB" : $"{kb} KB";

    // ----- What it can do -----

    public sealed record Feature(string Group, string Name, bool Here, string What);

    /// The features CPU-Z and HWiNFO list, each with whether this processor reports it. Windows and the firmware can hide
    /// one (AVX-512 on 12th Gen, SGX turned off in the BIOS), and then it reads as not there, as programs see it.
    public List<Feature> Features()
    {
        Regs l1 = this[1], l7 = this[7], l71 = this[7].A >= 1 ? this[7, 1] : default, l6 = this[6], x1 = this[0x80000001], x7 = this[0x80000007], x8 = this[0x80000008], x21 = this[0x80000021], xd = this[13, 1];
        var f = new List<Feature>();
        void Add(string group, uint reg, params (int bit, string name, string what)[] rows) => f.AddRange(rows.Select(r => new Feature(group, r.name, Bit(reg, r.bit), r.what)));

        const string m = "Vector maths", ai = "AI and matrix", b = "Bits and memory", c = "Encryption", v = "Virtual machines", s = "Security", p = "Power and clocks", o = "Platform";
        Add(m, l1.D, (23, "MMX", "64-bit packed integers"), (25, "SSE", "128-bit single precision"), (26, "SSE2", "128-bit double precision and integers"));
        Add(m, l1.C, (0, "SSE3", "Horizontal adds"), (9, "SSSE3", "Byte shuffles"), (19, "SSE4.1", "Blends and dot products"), (20, "SSE4.2", "Text compare and CRC32"), (28, "AVX", "256-bit floating point"), (29, "F16C", "Half precision conversion"), (12, "FMA3", "Multiply and add in one step"));
        Add(m, l7.B, (5, "AVX2", "256-bit integers"), (16, "AVX-512F", "512-bit foundation"), (17, "AVX-512DQ", "32 and 64-bit integers"), (28, "AVX-512CD", "Conflict detection"), (30, "AVX-512BW", "Bytes and words"), (31, "AVX-512VL", "AVX-512 on shorter vectors"), (21, "AVX-512 IFMA", "52-bit integer multiply and add"));
        Add(m, l7.C, (1, "AVX-512 VBMI", "Byte permutes"), (6, "AVX-512 VBMI2", "Byte compress and expand"), (12, "AVX-512 BITALG", "Bit counting in bytes and words"), (14, "AVX-512 VPOPCNTDQ", "Bit counting"));
        Add(m, l7.D, (8, "AVX-512 VP2INTERSECT", "Finding common values"), (23, "AVX-512 FP16", "Half precision maths"));
        Add(m, l71.A, (23, "AVX-IFMA", "52-bit integer multiply and add on 256 bits"));
        if (Amd) Add(m, x1.C, (6, "SSE4a", "AMD's own SSE additions"), (16, "FMA4", "AMD's older multiply and add"), (11, "XOP", "AMD's older vector additions"));
        f.Add(new(m, "AVX10", Avx10 > 0, "AVX-512's instructions on one common footing"));
        Add(m, l71.D, (21, "APX", "Twice the general registers"));

        Add(ai, l7.C, (11, "AVX-512 VNNI", "8-bit AI maths on 512 bits"), (8, "GFNI", "Galois field maths"));
        Add(ai, l71.A, (4, "AVX-VNNI", "8-bit AI maths on 256 bits"), (5, "AVX-512 BF16", "bfloat16 AI maths"));
        Add(ai, l71.D, (4, "AVX-VNNI-INT8", "More 8-bit AI maths"), (10, "AVX-VNNI-INT16", "16-bit AI maths"), (5, "AVX-NE-CONVERT", "Half precision and bfloat16 conversion"));
        Add(ai, l7.D, (24, "AMX-TILE", "Matrix registers"), (25, "AMX-INT8", "8-bit matrix maths"), (22, "AMX-BF16", "bfloat16 matrix maths"));
        Add(ai, l71.A, (21, "AMX-FP16", "Half precision matrix maths"));

        Add(b, x1.D, (29, "x86-64", "64-bit programs"));
        Add(b, l1.D, (15, "CMOV", "Moves without a branch"), (8, "CMPXCHG8B", "Swaps 8 bytes in one step"));
        Add(b, l1.C, (13, "CMPXCHG16B", "Swaps 16 bytes in one step, which 64-bit Windows needs"), (23, "POPCNT", "Counts set bits"), (22, "MOVBE", "Loads the other byte order"), (26, "XSAVE", "Saves the vector registers"));
        Add(b, x1.C, (0, "LAHF/SAHF", "Flag moves, which 64-bit Windows needs"), (5, "LZCNT", "Counts leading zeros"), (8, "PREFETCHW", "Fetches memory about to be written"));
        Add(b, l7.B, (3, "BMI1", "Bit handling"), (8, "BMI2", "More bit handling"), (19, "ADX", "Long additions"), (9, "ERMS", "Fast memory copies"), (23, "CLFLUSHOPT", "Faster cache flush"), (24, "CLWB", "Writes a cache line back"), (11, "TSX", "Transactional memory"), (0, "FSGSBASE", "Fast thread pointers"));
        Add(b, l7.C, (22, "RDPID", "Reads the processor's number"), (27, "MOVDIRI", "Direct stores"), (28, "MOVDIR64B", "Direct 64-byte stores"), (5, "WAITPKG", "Light waits"), (16, "5-level paging", "57-bit memory addresses"));
        Add(b, l7.D, (4, "FSRM", "Fast short memory copies"), (14, "SERIALIZE", "Serialises without side effects"));
        Add(b, l71.A, (7, "CMPccXADD", "Compare and add in one step"));
        Add(b, xd.A, (0, "XSAVEOPT", "Faster register saves"), (1, "XSAVEC", "Compact register saves"), (3, "XSAVES", "Register saves for Windows itself"));
        Add(b, x1.D, (26, "1 GB pages", "Very large memory pages"), (27, "RDTSCP", "Reads the clock with the processor's number"));
        if (Amd) Add(b, x8.B, (0, "CLZERO", "Clears a cache line"));

        Add(c, l1.C, (25, "AES-NI", "AES encryption, which BitLocker uses"), (1, "PCLMULQDQ", "Carry-less multiply"), (30, "RDRAND", "Random numbers from the chip"));
        Add(c, l7.B, (29, "SHA", "SHA-1 and SHA-256"), (18, "RDSEED", "Seeds from the chip"));
        Add(c, l7.C, (9, "VAES", "AES on wide vectors"), (10, "VPCLMULQDQ", "Carry-less multiply on wide vectors"), (23, "Key Locker", "Keeps AES keys out of memory"));
        Add(c, l71.A, (0, "SHA-512", "SHA-512"), (1, "SM3", "China's SM3 hash"), (2, "SM4", "China's SM4 cipher"));

        if (Intel) Add(v, l1.C, (5, "VT-x", "Runs virtual machines. Windows' own hypervisor hides it while it runs"));
        if (Amd) Add(v, x1.C, (2, "AMD-V (SVM)", "Runs virtual machines"));
        if (Amd) Add(v, this[0x8000000A].D, (0, "Nested paging", "Virtual machines get their memory without a detour"), (13, "AVIC", "Interrupts straight to a virtual machine"));
        f.Add(new(v, "Under a hypervisor", UnderHypervisor, "Windows runs on a hypervisor, its own or a virtual machine's"));

        Add(s, x1.D, (20, "NX", "Marks memory as data only, which Windows needs"));
        Add(s, l7.B, (7, "SMEP", "The system can't run programs' memory"), (20, "SMAP", "The system can't read programs' memory by accident"), (2, "SGX", "Locked boxes for secrets, gone from newer Core chips"));
        Add(s, l7.C, (2, "UMIP", "Hides system tables from programs"), (3, "PKU", "Memory protection keys"), (7, "CET shadow stack", "Guards return addresses, for Windows' stack protection"));
        Add(s, l7.D, (20, "CET indirect branch tracking", "Guards jumps"), (26, "IBRS and IBPB", "Spectre controls"), (27, "STIBP", "Spectre control between threads"), (28, "L1D flush", "Clears the first cache"), (31, "SSBD", "Speculative store control"), (10, "MD_CLEAR", "Clears buffers against data sampling"));
        Add(s, l7.C, (13, "TME", "Encrypts all of memory"));
        if (Amd) Add(s, this[0x8000001F].A, (0, "SME", "Encrypts memory"), (1, "SEV", "Encrypts each virtual machine's memory"), (3, "SEV-ES", "Encrypts virtual machines' registers too"), (4, "SEV-SNP", "Guards virtual machines from the host"));

        Add(p, l6.A, (1, "Turbo Boost", "Clocks above the base speed when there's room"), (14, "Turbo Boost Max 3.0", "Its best cores clock higher"), (7, "Speed Shift (HWP)", "The chip picks its own clocks, faster than Windows can"), (23, "Thread Director", "Tells Windows which kind of core suits a thread"));
        if (Amd) Add(p, x7.D, (9, "Core Performance Boost", "Clocks above the base speed when there's room"));
        if (Amd) Add(p, x8.B, (27, "CPPC", "The chip picks its own clocks, faster than Windows can"));
        Add(p, l1.C, (7, "SpeedStep (EIST)", "Clocks down to save power"));
        Add(p, x7.D, (8, "Invariant TSC", "A clock counter that never changes speed"));
        Add(o, l1.D, (28, "HTT", "Reports more than one thread or core"));
        Add(o, l1.C, (21, "x2APIC", "Interrupts for many cores"), (24, "TSC deadline", "Timers from the clock counter"));
        Add(o, l7.D, (15, "Hybrid", "Has more than one kind of core"));
        Add(o, l7.B, (25, "Processor Trace", "Records what ran, for developers"));
        return f;
    }

    /// AVX10's version: leaf 7.1 EDX bit 19 says it's there, leaf 24h EBX bits 7:0 which one.
    public int Avx10 => this[7].A >= 1 && Bit(this[7, 1].D, 19) ? (int)(this[0x24].B & 0xFF) : 0;

    public bool Has(string name) => Features().Any(f => f.Here && f.Name == name);

    /// The short line CPU-Z's Instructions box holds.
    public List<string> Instructions()
    {
        var has = Features().Where(f => f.Here).Select(f => f.Name).ToHashSet();
        var list = new[] { "MMX", "SSE", "SSE2", "SSE3", "SSSE3", "SSE4.1", "SSE4.2", "SSE4a", "x86-64", "AES-NI", "SHA", "AVX", "AVX2", "FMA3" }.Where(has.Contains).ToList();
        if (has.Any(n => n.StartsWith("AVX-512", StringComparison.Ordinal))) list.Add("AVX-512");
        if (Avx10 > 0) list.Add($"AVX10.{Avx10}");
        list.AddRange(new[] { "AVX-VNNI", "APX" }.Where(has.Contains));
        if (has.Contains("AMX-TILE")) list.Add("AMX");
        return list;
    }

    /// The level Linux and compilers sort processors by: the x86-64 psABI's microarchitecture levels.
    public string? X64Level()
    {
        var has = Features().Where(f => f.Here).Select(f => f.Name).ToHashSet();
        if (!has.Contains("x86-64")) return null;
        bool All(params string[] n) => n.All(has.Contains);
        return !All("CMPXCHG16B", "LAHF/SAHF", "POPCNT", "SSE3", "SSE4.1", "SSE4.2", "SSSE3") ? "x86-64-v1"
            : !All("AVX", "AVX2", "BMI1", "BMI2", "F16C", "FMA3", "LZCNT", "MOVBE", "XSAVE") ? "x86-64-v2"
            : !All("AVX-512F", "AVX-512BW", "AVX-512CD", "AVX-512DQ", "AVX-512VL") ? "x86-64-v3" : "x86-64-v4";
    }

    /// The kind of core the thread runs on: Intel's leaf 1Ah (20h Atom, 40h Core), AMD's 80000026h (EBX bits 31:28, 0 full, 1 dense).
    public string? CoreKind =>
        Intel && Bit(this[7].D, 15) ? Bits(this[0x1A].A, 24, 31) switch { 0x40 => "P", 0x20 => "E", _ => null }
        : Amd && Bit(this[0x80000026].A, 30) ? Bits(this[0x80000026].B, 28, 31) switch { 0 => "P", 1 => "E", _ => null } : null;

    /// Threads each core was made with: leaf 0Bh's first level, which SDM says stays as Intel shipped it whatever the BIOS turns off.
    public int? ThreadsPerCoreMade => Intel && MaxLeaf >= 0xB && Bits(this[0xB].C, 8, 15) == 1 && (this[0xB].B & 0xFFFF) is >= 1 and <= 8 and var n ? (int)n : null;

    /// How many bits an address in memory can have: physical, then a program's own.
    public (int physical, int linear)? Address => MaxExtended >= 0x80000008 && this[0x80000008].A is var a && (a & 0xFF) is > 30 and <= 64 ? ((int)(a & 0xFF), (int)(a >> 8 & 0xFF)) : null;

    // ----- TLBs, the caches of where memory is -----

    // Intel's leaf 2 descriptors, for the processors before leaf 18h (SDM table 3-12, as edk2's Cpuid.h prints it).
    static readonly Dictionary<byte, (string Kind, string Pages, int Entries, string Ways)[]> descriptors = new()
    {
        [0x01] = [("Instruction", "4 KB", 32, "4-way")], [0x03] = [("Data", "4 KB", 64, "4-way")],
        [0x55] = [("Instruction", "2 MB / 4 MB", 7, "full")], [0x5A] = [("Data", "2 MB / 4 MB", 32, "4-way")],
        [0x63] = [("Data", "2 MB / 4 MB", 32, "4-way"), ("Data", "1 GB", 4, "4-way")], [0x64] = [("Data", "4 KB", 512, "4-way")],
        [0x76] = [("Instruction", "2 MB / 4 MB", 8, "full")], [0xB2] = [("Instruction", "4 KB", 64, "4-way")],
        [0xB5] = [("Instruction", "4 KB", 64, "8-way")], [0xB6] = [("Instruction", "4 KB", 128, "8-way")],
        [0xC1] = [("Second level", "4 KB / 2 MB", 1024, "8-way")], [0xC3] = [("Second level", "4 KB / 2 MB", 1536, "6-way"), ("Second level", "1 GB", 16, "4-way")],
        [0xC4] = [("Data", "2 MB / 4 MB", 32, "4-way")], [0xCA] = [("Second level", "4 KB", 512, "4-way")],
    };

    public static readonly string[] TlbCols = ["TLB", "Pages", "Entries", "Ways"];
    public List<object?[]> Tlbs()
    {
        var rows = new List<object?[]>();
        if (Intel && MaxLeaf >= 0x18)
        {
            for (uint i = 0, last = Math.Min(this[0x18].A, 31); i <= last; i++)
            {
                var r = this[0x18, i];
                uint type = Bits(r.D, 0, 4);
                if (type is 0 or > 5) continue;
                string pages = string.Join(" / ", new[] { "4 KB", "2 MB", "4 MB", "1 GB" }.Where((_, n) => Bit(r.B, n)));
                uint ways = Bits(r.B, 16, 31);
                long entries = (long)ways * r.C;
                string level = Bits(r.D, 5, 7) > 1 ? "Second level" : type switch { 1 => "Data", 2 => "Instruction", 4 => "Data loads", 5 => "Data stores", _ => "Shared" };
                if (pages.Length > 0 && entries is > 0 and < 65536) rows.Add([level, pages, entries, Bit(r.D, 8) ? "full" : $"{ways}-way"]);
            }
        }
        else if (Intel && MaxLeaf >= 2)
        {
            var r = this[2];
            // Each register holds four descriptors unless its top bit is set; EAX's first byte is a count.
            foreach (byte d in new[] { r.A & ~0xFFu, r.B, r.C, r.D }.Where(x => (x & 0x80000000) == 0).SelectMany(BitConverter.GetBytes))
                if (descriptors.TryGetValue(d, out var t)) rows.AddRange(t.Select(x => new object?[] { x.Kind, x.Pages, x.Entries, x.Ways }));
        }
        else if (Amd && MaxExtended >= 0x80000006)
        {
            // 80000005h EAX/EBX and 80000006h EAX/EBX, then 80000019h for 1 GB pages: instruction low, data high.
            void Row(string kind, string pages, uint half, bool l2)
            {
                uint entries = l2 ? half & 0xFFF : half & 0xFF, w = l2 ? half >> 12 : half >> 8;
                // The second level's ways are coded: 6 is 8-way, 8 is 16-way, Fh is full (APM table E-4).
                string? ways = l2 ? w switch { 2 => "2-way", 3 => "3-way", 4 => "4-way", 5 => "6-way", 6 => "8-way", 8 => "16-way", 9 => null, 0xA => "32-way", 0xB => "48-way", 0xC => "64-way", 0xD => "96-way", 0xE => "128-way", 0xF => "full", _ => null } : w == 0xFF ? "full" : $"{w}-way";
                // From Zen 5 on the second level's sizes come in units of 32: 80000021h EAX bit 14 (L2TlbSizeX32).
                if (l2 && !pages.StartsWith('1') && Bit(this[0x80000021].A, 14)) entries *= 32;
                if (entries > 0 && w > 0) rows.Add([kind, pages, (int)entries, ways]);
            }
            Regs a = this[0x80000005], n = this[0x80000006], g = this[0x80000019];
            foreach (var (reg, pages, l2) in new[] { (a.B, "4 KB", false), (a.A, "2 MB / 4 MB", false), (n.B, "4 KB", true), (n.A, "2 MB / 4 MB", true) })
            {
                Row(l2 ? "Second level, instruction" : "Instruction", pages, reg & 0xFFFF, l2);
                Row(l2 ? "Second level, data" : "Data", pages, reg >> 16, l2);
            }
            Row("Instruction", "1 GB", g.A & 0xFFFF, true); Row("Data", "1 GB", g.A >> 16, true);
        }
        return rows;
    }

    // ----- Self-test -----

    /// Recorded answers, one line per leaf: "leaf.sub a b c d", all in hex.
    public static CpuId Recorded(string dump)
    {
        var map = dump.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Select(l => l.Split(' '))
            .ToDictionary(p => (Convert.ToUInt32(p[0].Split('.')[0], 16), Convert.ToUInt32(p[0].Split('.')[1], 16)), p => new Regs(Convert.ToUInt32(p[1], 16), Convert.ToUInt32(p[2], 16), Convert.ToUInt32(p[3], 16), Convert.ToUInt32(p[4], 16)));
        return new CpuId((l, s) => map.GetValueOrDefault((l, s)));
    }

    // A 9th Gen Core i7 (06-9E-0D, 8 cores, no Hyper-Threading), put together from Intel's own layout: the signature,
    // cache, clock and TLB values are the ones this chip's documents give, not a capture from one PC.
    public const string I7_9700 = """
        0.0 16 756e6547 6c65746e 49656e69
        1.0 906ed 100800 7ffafbbf bfebfbff
        2.0 76036301 f0b5ff 0 c30000
        4.0 1c004121 1c0003f 3f 0
        4.1 1c004122 1c0003f 3f 0
        4.2 1c004143 c0003f 3ff 0
        4.3 1c03c163 2c0003f 3fff 6
        6.0 27f7 2 9 0
        7.0 0 29c6fbf 0 9c000000
        b.0 0 1 100 0
        d.1 f 440 100 0
        16.0 bb8 125c 64 0
        80000000.0 80000008 0 0 0
        80000001.0 0 0 121 2c100800
        80000002.0 65746e49 2952286c 726f4320 4d542865
        80000003.0 37692029 3037392d 50432030 20402055
        80000004.0 30302e33 7a4847 0 0
        80000007.0 0 0 0 100
        80000008.0 3027 0 0 0
        """;

    public static IEnumerable<string> SelfChecks()
    {
        var i = Recorded(I7_9700);
        if (i.Brand != "Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz" || Tidy(i.Brand) != "Intel Core i7-9700") yield return $"the processor's name reads \"{i.Brand}\", \"{Tidy(i.Brand)}\"";
        if (Tidy("AMD Ryzen 7 7800X3D 8-Core Processor           ") != "AMD Ryzen 7 7800X3D") yield return "a Ryzen's name isn't tidied";
        if ((i.Family, i.Model, i.Stepping, i.BaseFamily, i.ExtModel) != (6, 0x9E, 13, 6, 9)) yield return $"the processor's signature reads {i.Family}, {i.Model:X}, {i.Stepping}";
        string caches = string.Join("; ", i.Caches().Select(c => $"L{c.Level}{c.Kind} {Size(c.Kb)} {WaysText(c.Ways, c.Line)}"));
        if (caches != "L1data 32 KB 8-way, 64-byte line; L1instruction 32 KB 8-way, 64-byte line; L2 256 KB 4-way, 64-byte line; L3 12 MB 12-way, 64-byte line") yield return $"the processor's caches read {caches}";
        if ((i.BaseMhz, i.MaxMhz, i.BusMhz) != (3000, 4700, 100)) yield return "the processor's clocks read wrong";
        if (string.Join(" ", i.Instructions()) != "MMX SSE SSE2 SSE3 SSSE3 SSE4.1 SSE4.2 x86-64 AES-NI AVX AVX2 FMA3" || i.X64Level() != "x86-64-v3") yield return $"the processor's instructions read {string.Join(" ", i.Instructions())}, {i.X64Level()}";
        if (i.ThreadsPerCoreMade != 1 || i.CoreKind != null || i.Address != (39, 48) || i.UnderHypervisor) yield return "the processor's threads or addresses read wrong";
        if (i.Tlbs().Count != 7 || i.Tlbs().Any(r => r.Length != TlbCols.Length)) yield return $"the processor gave {i.Tlbs().Count} TLBs";
        if (i.Features().GroupBy(x => x.Name).Any(g => g.Count() > 1)) yield return "a processor feature is listed twice";
        // A Zen 5's second level (GitHub's own test PC), whose sizes are in units of 32.
        var zen5 = Recorded("0.0 d 68747541 444d4163 69746e65\n80000000.0 80000021 0 0 0\n80000005.0 ff60ff40 ff60ff40 0 0\n80000006.0 40802040 60804040 0 0\n80000021.0 4000 0 0 0");
        if (string.Join("; ", zen5.Tlbs().Select(r => $"{r[0]} {r[1]} {r[2]} {r[3]}")) is var z && !z.Contains("Second level, data 4 KB 4096 8-way", StringComparison.Ordinal)) yield return $"a Zen 5's TLBs read {z}";
        // Zeros all the way: a processor, or a virtual machine, that says nothing.
        var none = new CpuId((_, _) => default);
        if (none.Caches().Count + none.Tlbs().Count + none.Instructions().Count != 0 || none.Address != null || none.X64Level() != null || none.Avx10 != 0) yield return "a processor that says nothing gave facts";
        // One that answers all ones ends too.
        var ones = new CpuId((_, _) => new(uint.MaxValue, uint.MaxValue, uint.MaxValue, uint.MaxValue));
        _ = ones.Caches().Count + ones.Tlbs().Count + ones.Features().Count;
    }
}
