// What a processor's own registers (MSRs) say about its clocks and limits, read through LibreHardwareMonitor's public
// module classes and the PawnIO driver they load. Reads only. The driver lets only a short list of registers through,
// and an answer it refuses comes back as zero, so zero is "not answered" everywhere here.
//
// Intel: SDM volume 4, tables for the Core families (edk2's SkylakeMsr.h and SandyBridgeMsr.h name the same bits).
// AMD: the public Processor Programming References for families 17h, 19h and 1Ah (55570, 56713, 57896).

using LibreHardwareMonitor.PawnIo;

namespace Rig.Helper;

public static class CpuPower
{
    public sealed record Intel(double? Pl1, double? Pl2, double? Tau, bool? Locked, double? Tdp, int? MinRatio, int? BaseRatio, int[] Turbo, int? TjMax, int? TjOffset, bool? RatioOpen);
    public sealed record PState(int Number, double Mhz, double? Volts);

    static uint Bits(ulong v, int low, int high) => (uint)(v >> low & (1UL << high - low + 1) - 1);
    static double? Watts(double w) => w is >= 1 and <= 4096 ? Math.Round(w, 1) : null;
    static int? Ratio(uint r) => r is >= 1 and <= 120 ? (int)r : null;

    /// MSRs 606h (units), 610h (power limits), 614h (power info), CEh (platform info), 1ADh (turbo by cores), 1A2h (heat limit).
    public static Intel DecodeIntel(Func<uint, ulong> msr)
    {
        ulong units = msr(0x606), limit = msr(0x610), info = msr(0x614), platform = msr(0xCE), turbo = msr(0x1AD), heat = msr(0x1A2);
        double w = 1.0 / (1 << (int)Bits(units, 0, 3)), t = 1.0 / (1 << (int)Bits(units, 16, 19));
        bool has = units != 0 && limit != 0;
        // The time window is 2^Y × (1 + Z/4) units: Y in bits 21:17, Z in 23:22.
        double tau = Math.Pow(2, Bits(limit, 17, 21)) * (1 + Bits(limit, 22, 23) / 4.0) * t;
        var ratios = Enumerable.Range(0, 8).Select(i => (int)Bits(turbo, i * 8, i * 8 + 7)).TakeWhile(r => r is >= 8 and <= 120).ToArray();
        return new(
            has && Bits(limit, 15, 15) == 1 ? Watts(Bits(limit, 0, 14) * w) : null,
            has && Bits(limit, 47, 47) == 1 ? Watts(Bits(limit, 32, 46) * w) : null,
            has && tau is > 0 and < 1e6 ? Math.Round(tau, tau < 1 ? 3 : 0) : null,
            has ? limit >> 63 == 1 : null,
            units != 0 && info != 0 ? Watts(Bits(info, 0, 14) * w) : null,
            platform != 0 ? Ratio(Bits(platform, 40, 47)) : null, platform != 0 ? Ratio(Bits(platform, 8, 15)) : null, ratios,
            Bits(heat, 16, 23) is >= 50 and <= 130 and var tj ? (int)tj : null, heat != 0 ? (int)Bits(heat, 24, 29) : null,
            platform != 0 ? Bits(platform, 28, 28) == 1 : null);
    }

    /// "47x with 1 core, 46x with 2, 43x with 3 to 8": ratios by how many cores are busy, as MSR 1ADh lists them.
    public static string? TurboText(int[] ratios, int cores)
    {
        var parts = new List<string>();
        int n = Math.Min(ratios.Length, cores);
        for (int i = 0; i < n; i++)
        {
            int from = i;
            while (i + 1 < n && ratios[i + 1] == ratios[from]) i++;
            string who = from == i ? $"{from + 1}" : $"{from + 1} to {i + 1}";
            parts.Add(parts.Count == 0 ? $"{ratios[from]}x with {who}{(i == 0 ? " core" : " cores")}" : $"{ratios[from]}x with {who}");
        }
        return parts.Count > 0 ? string.Join(", ", parts) : null;
    }

    /// AMD's P-state definitions, MSRs C0010064h to C001006Bh. Bit 63 says one is used. The clock is FID / DID × 200 MHz, and
    /// from family 1Ah on FID × 5 MHz. The voltage code is SVI2's (1.55 V less 6.25 mV a step) up to the AM4 chips; later
    /// ones use another, so theirs is left out.
    public static List<PState> DecodeAmd(Func<uint, ulong> msr, int family, int model)
    {
        var list = new List<PState>();
        bool svi2 = family == 0x17 || family == 0x19 && model is >= 0x20 and <= 0x5F and not (>= 0x40 and <= 0x4F);
        for (int i = 0; i < 8; i++)
        {
            ulong v = msr(0xC0010064 + (uint)i);
            if (v >> 63 == 0) continue;
            uint did = Bits(v, 8, 13);
            double mhz = family >= 0x1A ? Bits(v, 0, 11) * 5.0 : did > 0 ? Bits(v, 0, 7) * 200.0 / did : 0;
            double volts = 1.55 - Bits(v, 14, 21) * 0.00625;
            if (mhz is >= 200 and <= 7000) list.Add(new(i, Math.Round(mhz), svi2 && volts is >= 0.4 and <= 1.55 ? Math.Round(volts, 3) : null));
        }
        return list;
    }

    /// AMD's boost, from HWCR (C0010015h) bit 25, CpbDis.
    public static bool? AmdBoost(Func<uint, ulong> msr) => msr(0xC0010015) is not 0 and var v ? Bits(v, 25, 25) == 0 : null;
    /// How fast this core can go next to the others, from CPPC_CAPABILITY_1 (C00102B0h) bits 31:24.
    public static int? AmdRank(Func<uint, ulong> msr) => msr(0xC00102B0) is not 0 and var v && Bits(v, 24, 31) is > 0 and < 255 and var p ? (int)p : null;

    /// Gives `use` a way to read this processor's registers on whichever core it runs on. Null when the driver isn't in or won't load.
    public static T? WithMsrs<T>(bool intel, Func<Func<uint, ulong>, T> use) where T : class
    {
        try
        {
            if (!PawnIo.IsInstalled) return null;
            if (intel)
            {
                var m = new IntelMsr();
                try { return use(i => m.ReadMsr(i, out ulong v) ? v : 0); } finally { m.Close(); }
            }
            var a = new AmdFamily17();
            try { return use(i => a.ReadMsr(i, out ulong v) ? v : 0); } finally { a.Close(); }
        }
        // A module that didn't load has no handle to close, and a driver can go away under us.
        catch (Exception) { return null; }
    }

    public static IEnumerable<string> SelfChecks()
    {
        // Built from the layouts above: 65 W for 28 seconds, 130 W for a burst (a board that doubles it), unlocked by nobody.
        var regs = new Dictionary<uint, ulong>
        {
            [0x606] = 0xA0E03, [0x610] = 1UL << 63 | 1UL << 47 | (ulong)(130 * 8) << 32 | (3UL << 22 | 14UL << 17) | 1 << 15 | 65 * 8, [0x614] = 65 * 8,
            [0xCE] = 8UL << 40 | 30 << 8, [0x1AD] = 0x2B2B2B2B2D2D2E2F, [0x1A2] = 100 << 16,
        };
        ulong Msr(uint i) => regs.GetValueOrDefault(i);
        var d = DecodeIntel(Msr);
        if (d is not { Pl1: 65, Pl2: 130, Tau: 28, Locked: true, Tdp: 65, MinRatio: 8, BaseRatio: 30, TjMax: 100, TjOffset: 0, RatioOpen: false }) yield return $"the sample power limits read {d}";
        if (TurboText(d.Turbo, 8) is var t && t != "47x with 1 core, 46x with 2, 45x with 3 to 4, 43x with 5 to 8") yield return $"the sample turbo ratios read {t}";
        var none = DecodeIntel(_ => 0);
        if (none is not { Pl1: null, Pl2: null, Tau: null, Locked: null, Tdp: null, MinRatio: null, TjMax: null, TjOffset: null, RatioOpen: null, Turbo.Length: 0 }) yield return $"registers that weren't answered gave {none}";
        // Zen 3: 38x at 1.1 V (FID 98h, DID 8, VID 48h). Zen 5: 860 × 5 MHz.
        var p = DecodeAmd(i => i == 0xC0010064 ? 1UL << 63 | 0x48 << 14 | 8 << 8 | 0x98 : 0, 0x19, 0x21);
        if (p is not [{ Number: 0, Mhz: 3800, Volts: 1.1 }]) yield return $"a Zen 3 P-state reads {string.Join(", ", p)}";
        if (DecodeAmd(i => i == 0xC0010064 ? 1UL << 63 | 860 : 0, 0x1A, 0x44) is not [{ Mhz: 4300, Volts: null }]) yield return "a Zen 5 P-state reads wrong";
        if (AmdBoost(_ => 1 << 25 | 1) != false || AmdBoost(_ => 1) != true || AmdBoost(_ => 0) != null || AmdRank(_ => 0xA6_00_00_00) != 166) yield return "AMD's boost or core ranking reads wrong";
    }
}
