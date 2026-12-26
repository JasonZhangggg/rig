// An NVIDIA card's own facts, from the two libraries its driver brings: NVML (nvml.h) for limits, clocks and names, and
// NVAPI (nvapi.h) for the clocks it's set to and its units. Three of NVAPI's calls aren't in its public header: the memory's
// type and maker (as nvapi-rs, MIT, documents them) and the ROP count. Those are held to what cards have, and a published
// figure stands in when one isn't believable. Only reads.

using System.Runtime.InteropServices;
using System.Text;

namespace Rig.Helper;

/// Collects what one source says. A source fills only what it knows; the reader says why for the rest.
static class Say
{
    public static void If(this FactSheet s, string field, string? v) { if (!string.IsNullOrWhiteSpace(v)) s.Put(field, v); }
    public static void If(this FactSheet s, string field, double? v) { if (v != null) s.Put(field, v); }
    public static void If(this FactSheet s, string field, bool? v) { if (v != null) s.Put(field, v); }
    /// Only a figure a real card can have.
    public static double? Within(this double? v, double low, double high) => v >= low && v <= high ? v : null;
    public static double? Within(this uint? v, double low, double high) => ((double?)v).Within(low, high);
}

public static unsafe partial class Nvml
{
    /// nvmlDeviceArchitecture_t (nvml.h).
    static string? Architecture(uint? n) => n switch { 2 => "Kepler", 3 => "Maxwell", 4 => "Pascal", 5 => "Volta", 6 => "Turing", 7 => "Ampere", 8 => "Ada Lovelace", 9 => "Hopper", 10 => "Blackwell", 13 => "Rubin", _ => null };

    /// Fills what NVML knows of the card. Why it couldn't, or null. `coreOffset` is how far a tuning app has moved the
    /// chip's clocks, in MHz, or null when the driver doesn't say.
    public static string? Fill(FactSheet s, string pnp, uint? bus, out int? coreOffset)
    {
        int? moved = null;
        string? why = On(pnp, bus, card => moved = Fill(s, card));
        coreOffset = moved;
        return why;
    }

    static int? Fill(FactSheet s, IntPtr card)
    {
        s.If("gpu.arch", Architecture(U("nvmlDeviceGetArchitecture", card)));
        s.If("gpu.bios", Text("nvmlDeviceGetVbiosVersion", card, 32));
        s.If("gpu.shaders", U("nvmlDeviceGetNumGpuCores", card).Within(8, 100_000));
        s.If("gpu.memory.bus", U("nvmlDeviceGetMemoryBusWidth", card).Within(16, 8192) is double bits ? $"{bits:0} bit" : null);
        uint ecc, pending;
        if (F("nvmlDeviceGetEccMode") is var eccMode && eccMode != IntPtr.Zero)
        {
            int got = ((delegate* unmanaged[Cdecl]<IntPtr, uint*, uint*, int>)eccMode)(card, &ecc, &pending);
            if (got == 0) s.Put("gpu.memory.ecc", ecc == 1 ? "On" : "Off");
            else if (got == 3) s.Why("gpu.memory.ecc", No.Unsupported, "This card's memory has none");
        }

        s.If("gpu.clock.max", Max(card, 0).Within(100, 10_000));
        int offset;
        int? moved = null;
        if (F("nvmlDeviceGetGpcClkVfOffset") is var vf && vf != IntPtr.Zero && ((delegate* unmanaged[Cdecl]<IntPtr, int*, int>)vf)(card, &offset) == 0 && Math.Abs(offset) <= 2000) moved = offset;
        States(s, card);

        double? W(string call) => U(call, card) is uint mw ? ((double?)Math.Round(mw / 1000.0, 1)).Within(3, 1500) : null;
        s.If("gpu.limit.power", W("nvmlDeviceGetPowerManagementLimit"));
        s.If("gpu.limit.powerDefault", W("nvmlDeviceGetPowerManagementDefaultLimit"));
        uint low, high;
        if (F("nvmlDeviceGetPowerManagementLimitConstraints") is var span && span != IntPtr.Zero && ((delegate* unmanaged[Cdecl]<IntPtr, uint*, uint*, int>)span)(card, &low, &high) == 0)
        {
            s.If("gpu.limit.powerMin", ((double?)Math.Round(low / 1000.0, 1)).Within(1, 1500));
            s.If("gpu.limit.powerMax", ((double?)Math.Round(high / 1000.0, 1)).Within(3, 1500));
        }
        double? T(uint kind) => Threshold(card, kind).Within(40, 125);
        s.If("gpu.limit.tempShutdown", T(0));
        s.If("gpu.limit.tempSlowdown", T(SLOWDOWN));
        s.If("gpu.limit.tempMemory", T(2));
        s.If("gpu.limit.tempMax", T(GPU_MAX));
        s.If("gpu.limit.temp", T(5));
        if (T(4) is double coolest && T(6) is double hottest) s.Put("gpu.limit.tempRange", $"{coolest:0} to {hottest:0}°C");
        uint slowest, fastest;
        if (F("nvmlDeviceGetMinMaxFanSpeed") is var fan && fan != IntPtr.Zero && ((delegate* unmanaged[Cdecl]<IntPtr, uint*, uint*, int>)fan)(card, &slowest, &fastest) == 0 && fastest is > 0 and <= 200)
            s.Put("gpu.limit.fan", $"{slowest}% to {fastest}%{(U("nvmlDeviceGetNumFans", card) is uint n and > 0 and < 16 ? $", {n} {(n == 1 ? "fan" : "fans")}" : "")}");

        s.If("gpu.driver.firmware", Text("nvmlDeviceGetGspFirmwareVersion", card, 0x40) is string gsp ? $"GSP {gsp}" : null);
        s.If("gpu.board.part", Text("nvmlDeviceGetBoardPartNumber", card, 80));
        s.If("gpu.board.inforom", Text("nvmlDeviceGetInforomImageVersion", card, 16));
        s.If("gpu.board.serial", Text("nvmlDeviceGetSerial", card, 30));
        s.If("gpu.board.uuid", Text("nvmlDeviceGetUUID", card, 96));
        return moved;
    }

    static IntPtr F(string call) => NativeLibrary.TryGetExport(lib, call, out IntPtr f) ? f : IntPtr.Zero;

    static uint? U(string call, IntPtr card)
    {
        uint v;
        IntPtr f = F(call);
        return f != IntPtr.Zero && ((delegate* unmanaged[Cdecl]<IntPtr, uint*, int>)f)(card, &v) == 0 ? v : null;
    }

    static uint? Max(IntPtr card, uint clock)
    {
        uint v;
        IntPtr f = F("nvmlDeviceGetMaxClockInfo");
        return f != IntPtr.Zero && ((delegate* unmanaged[Cdecl]<IntPtr, uint, uint*, int>)f)(card, clock, &v) == 0 ? v : null;
    }

    static string? Text(string call, IntPtr card, int size)
    {
        IntPtr f = F(call);
        if (f == IntPtr.Zero) return null;
        // Room beyond what the header asks for, and a last byte that stays zero.
        byte* b = stackalloc byte[size + 64];
        new Span<byte>(b, size + 64).Clear();
        return ((delegate* unmanaged[Cdecl]<IntPtr, byte*, uint, int>)f)(card, b, (uint)size) == 0 ? Words(new ReadOnlySpan<byte>(b, size)) : null;
    }

    /// A driver's text: up to its first zero, or null when it's empty or says it isn't there.
    internal static string? Words(ReadOnlySpan<byte> b)
    {
        int end = b.IndexOf((byte)0);
        string t = Encoding.ASCII.GetString(end < 0 ? b : b[..end]).Trim();
        return t.Length == 0 || t.Trim('0', '.', '-', ' ').Length == 0 || t is "N/A" or "unknown" ? null : t;
    }

    static void States(FactSheet s, IntPtr card)
    {
        IntPtr list = F("nvmlDeviceGetSupportedPerformanceStates"), clocks = F("nvmlDeviceGetMinMaxClockOfPState");
        if (list == IntPtr.Zero || clocks == IntPtr.Zero) return;
        uint* states = stackalloc uint[16];
        for (int i = 0; i < 16; i++) states[i] = 32;
        if (((delegate* unmanaged[Cdecl]<IntPtr, uint*, uint, int>)list)(card, states, 64) != 0) return;
        string? Span(uint kind, uint state)
        {
            uint low, high;
            if (((delegate* unmanaged[Cdecl]<IntPtr, uint, uint, uint*, uint*, int>)clocks)(card, kind, state, &low, &high) != 0 || high is 0 or > 40_000) return null;
            return low == high ? $"{high} MHz" : $"{low} to {high} MHz";
        }
        var rows = new List<object?[]>();
        for (int i = 0; i < 16 && states[i] < 16; i++) rows.Add([$"P{states[i]}", Span(0, states[i]), Span(2, states[i])]);
        if (rows.Count > 0) s.Table("gpu.clock.states", ["Level", "GPU", "Memory data clock"], rows);
    }
}

public sealed unsafe partial class NvApi
{
    static string? RamType(uint n) => n switch { 1 => "SDRAM", 2 => "DDR", 3 => "DDR2", 4 => "GDDR2", 5 => "GDDR3", 6 => "GDDR4", 7 => "DDR3", 8 => "GDDR5", 9 => "LPDDR2", 10 => "GDDR5X", _ => null };
    static string? RamMaker(uint n) => n switch { 1 => "Samsung", 2 => "Qimonda", 3 => "Elpida", 4 => "Etron", 5 => "Nanya", 6 => "SK hynix", 7 => "Mosel", 8 => "Winbond", 9 => "Elite", 10 => "Micron", _ => null };

    /// The kHz of one clock in a NV_GPU_CLOCK_FREQUENCIES as MHz, or null when the card has no such clock: 32 pairs of present and kHz after an 8-byte head.
    static double? Clock(ReadOnlySpan<byte> answer, int id) =>
        (BitConverter.ToUInt32(answer[(8 + id * 8)..]) & 1) != 0 ? ((double?)Math.Round(BitConverter.ToUInt32(answer[(12 + id * 8)..]) / 1000.0, 1)).Within(50, 40_000) : null;

    /// What each memory pin moves, in Gbit/s: NVAPI's memory clock is half of it on every kind of memory.
    static string? Rate(double? memoryMhz) => memoryMhz is double m ? $"{Math.Round(m * 2 / 1000, 2)} Gbps" : null;

    /// Fills what NVAPI knows of the card at this place on the PCI bus. Why it couldn't, or null.
    public static string? Fill(FactSheet s, uint bus, uint device, int? coreOffset)
    {
        NvApi api;
        try { api = Open(); } catch (RigException e) { return e.Message.TrimEnd('.'); }
        IntPtr* cards = stackalloc IntPtr[64];
        uint count;
        if (((delegate* unmanaged<IntPtr*, uint*, int>)api.Fn(0xE5AC921F))(cards, &count) != 0) return "NVIDIA's driver didn't answer";
        for (uint i = 0; i < Math.Min(count, 64); i++)
            if (api.U(0x1BE0B8E5, cards[i]) == bus && api.U(0x2A0A350F, cards[i]) == device) { api.Fill(s, cards[i], count, coreOffset); return null; }
        return "NVIDIA's driver doesn't list this card";
    }

    uint? U(uint id, IntPtr card)
    {
        uint v = 0;
        IntPtr f = query(id);
        return f != IntPtr.Zero && ((delegate* unmanaged<IntPtr, uint*, int>)f)(card, &v) == 0 ? v : null;
    }

    /// A structure the driver fills: its size and version go in the first four bytes.
    byte[]? Struct(uint id, IntPtr card, int size, uint version, uint second = 0)
    {
        IntPtr f = query(id);
        if (f == IntPtr.Zero) return null;
        var b = new byte[size];
        BitConverter.TryWriteBytes(b.AsSpan(0), (uint)size | (version << 16));
        BitConverter.TryWriteBytes(b.AsSpan(4), second);
        fixed (byte* p = b) return ((delegate* unmanaged<IntPtr, byte*, int>)f)(card, p) == 0 ? b : null;
    }

    void Fill(FactSheet s, IntPtr card, uint cards, int? coreOffset)
    {
        s.If("gpu.shaders", U(0xC7026A87, card).Within(8, 100_000));
        s.If("gpu.rops", U(0xFDC129FA, card).Within(4, 512) is double r && r % 4 == 0 ? r : null);
        if (Struct(0xAFD1B02C, card, 80, 2) is byte[] info)
        {
            s.Put("gpu.external", (BitConverter.ToUInt32(info, 4) & 1) != 0);
            foreach (var (field, at, who) in new[] { ("gpu.rtCores", 16, "ray tracing"), ("gpu.aiCores", 20, "AI") })
            {
                uint n = BitConverter.ToUInt32(info, at);
                if (n is > 0 and < 5000) s.Put(field, (double)n);
                else if (n == 0) s.Why(field, No.Unsupported, $"This chip has no {who} cores");
            }
        }
        s.If("gpu.memory.type", U(0x57F7CAAC, card) is uint t ? RamType(t) : null);
        s.If("gpu.memory.maker", U(0x42AEA16A, card) is uint m ? RamMaker(m) : null);
        s.If("gpu.memory.bus", U(0x7975C581, card).Within(16, 8192) is double bits ? $"{bits:0} bit" : null);

        // NV_GPU_CLOCK_FREQUENCIES: 0 what it runs at now, 1 the base and 2 the boost clock it's set to. Clock 0 is the chip's, 4 the memory's, 7 the shaders'.
        const int Clocks = 264;
        byte[]? now = Struct(0xDCB616C3, card, Clocks, 3, 0) ?? Struct(0xDCB616C3, card, Clocks, 2, 0);
        byte[]? baseSet = Struct(0xDCB616C3, card, Clocks, 3, 1) ?? Struct(0xDCB616C3, card, Clocks, 2, 1);
        byte[]? boostSet = Struct(0xDCB616C3, card, Clocks, 3, 2) ?? Struct(0xDCB616C3, card, Clocks, 2, 2);
        double? low = baseSet != null ? Clock(baseSet, 0) : null, high = boostSet != null ? Clock(boostSet, 0) : null;
        s.If("gpu.clock.base", low);
        s.If("gpu.clock.boost", high);
        if (coreOffset is int offset)
        {
            s.If("gpu.clock.defaultBase", low - offset);
            s.If("gpu.clock.defaultBoost", high - offset);
        }
        s.If("gpu.memory.rate", Rate((boostSet != null ? Clock(boostSet, 4) : null) ?? (baseSet != null ? Clock(baseSet, 4) : null)));
        if (now != null && Clock(now, 7) is double shader) s.Put("gpu.clock.shader", shader);

        // NV_GPU_GET_HDCP_SUPPORT_STATUS: whether the fuse is on (2), then where its keys are from and whether they're there (2).
        if (Struct(0xF089EEF5, card, 16, 1) is byte[] hdcp && (BitConverter.ToUInt32(hdcp, 4) > 0 || BitConverter.ToUInt32(hdcp, 12) > 0))
            s.Put("gpu.hdcp", BitConverter.ToUInt32(hdcp, 4) == 2 || BitConverter.ToUInt32(hdcp, 12) == 2 ? "Supported" : "Not supported");

        // Cards working as one show up as fewer logical cards than there are real ones.
        IntPtr* logical = stackalloc IntPtr[64];
        uint groups;
        IntPtr f = query(0x48B3EA59);
        if (f != IntPtr.Zero && ((delegate* unmanaged<IntPtr*, uint*, int>)f)(logical, &groups) == 0 && groups > 0) s.Put("gpu.sli", groups < cards ? "SLI on" : cards == 1 ? "Off: it's the only NVIDIA card" : "Off");

        uint version;
        byte* branch = stackalloc byte[128];
        new Span<byte>(branch, 128).Clear();
        if (query(0x2926AAAD) is var b && b != IntPtr.Zero && ((delegate* unmanaged<uint*, byte*, int>)b)(&version, branch) == 0) s.If("gpu.driver.branch", Nvml.Words(new ReadOnlySpan<byte>(branch, 64)));
    }

    public static IEnumerable<string> CardChecks()
    {
        // An RTX 3070's boost clocks as the driver writes them.
        var b = new byte[264];
        BitConverter.TryWriteBytes(b.AsSpan(8), 1u); BitConverter.TryWriteBytes(b.AsSpan(12), 1_725_000u);
        BitConverter.TryWriteBytes(b.AsSpan(40), 1u); BitConverter.TryWriteBytes(b.AsSpan(44), 7_001_000u);
        if (Clock(b, 0) != 1725 || Rate(Clock(b, 4)) != "14 Gbps" || Clock(b, 7) != null) yield return $"an NVIDIA card's clocks read wrong ({Clock(b, 0)}, {Rate(Clock(b, 4))})";
        if (RamMaker(1) != "Samsung" || RamType(14) != null) yield return "an NVIDIA card's memory reads wrong";
        if (Nvml.Words("94.04.3A.40.6A\0xx"u8) != "94.04.3A.40.6A" || Nvml.Words("0000\0"u8) != null) yield return "an NVIDIA card's text reads wrong";
    }
}
