// An AMD graphics chip's own facts, from ADL (atiadlxx.dll), the library AMD's driver brings. The calls, layouts and
// numbers are AMD's published ones (github.com/GPUOpen-LibrariesAndSDKs/display-library, include/*.h). Only reads.

using System.Runtime.InteropServices;

namespace Rig.Helper;

public static unsafe partial class Adl
{
    const int MaxPath = 256;
    // AdapterInfo (adl_structures.h): size, index, UDID[256], bus, device, function, vendor, two names, present, and on Windows exist, three paths, screen.
    const int AdapterSize = 1572, IndexAt = 4, BusAt = 264, DeviceAt = 268;

    [UnmanagedCallersOnly] static IntPtr Alloc(int size) => size is > 0 and < 1 << 24 ? Marshal.AllocHGlobal(size) : IntPtr.Zero;

    static IntPtr lib;
    static IntPtr F(string call) => NativeLibrary.TryGetExport(lib, call, out IntPtr f) ? f : IntPtr.Zero;

    const string Silent = "AMD's driver didn't answer";

    /// Starts ADL for this program. Why it couldn't, or null; then Stop ends it.
    static string? Start(out IntPtr context)
    {
        context = IntPtr.Zero;
        // Rig's sensors load the same file the same way: from System32 only.
        if (lib == IntPtr.Zero && !NativeLibrary.TryLoad("atiadlxx.dll", typeof(Adl).Assembly, DllImportSearchPath.System32, out lib)) return "AMD's driver isn't in";
        IntPtr create = F("ADL2_Main_Control_Create");
        if (create == IntPtr.Zero || F("ADL2_Main_Control_Destroy") == IntPtr.Zero || F("ADL2_Adapter_NumberOfAdapters_Get") == IntPtr.Zero || F("ADL2_Adapter_AdapterInfo_Get") == IntPtr.Zero) return "AMD's driver is too old for this";
        delegate* unmanaged<int, IntPtr> alloc = &Alloc;
        IntPtr c = IntPtr.Zero;
        if (((delegate* unmanaged[Cdecl]<IntPtr, int, IntPtr*, int>)create)((IntPtr)alloc, 1, &c) != 0) return Silent;
        context = c;
        return null;
    }

    static void Stop(IntPtr context) => ((delegate* unmanaged[Cdecl]<IntPtr, int>)F("ADL2_Main_Control_Destroy"))(context);

    /// ADL's number for the chip at this place on the PCI bus. Why there's none, or null.
    static string? Adapter(IntPtr context, uint bus, uint device, out int adapter)
    {
        adapter = 0;
        int count;
        if (((delegate* unmanaged[Cdecl]<IntPtr, int*, int>)F("ADL2_Adapter_NumberOfAdapters_Get"))(context, &count) != 0 || count is <= 0 or > 250) return Silent;
        var all = new byte[count * AdapterSize];
        fixed (byte* p = all) if (((delegate* unmanaged[Cdecl]<IntPtr, byte*, int, int>)F("ADL2_Adapter_AdapterInfo_Get"))(context, p, all.Length) != 0) return Silent;
        // One chip has an entry per screen it can drive. Any of them answers for the chip.
        for (int i = 0; i < count; i++)
            if (BitConverter.ToInt32(all, i * AdapterSize + BusAt) == bus && BitConverter.ToInt32(all, i * AdapterSize + DeviceAt) == device) { adapter = BitConverter.ToInt32(all, i * AdapterSize + IndexAt); return null; }
        return "AMD's driver doesn't list this card";
    }

    /// Fills what ADL knows of the chip at this place on the PCI bus. Why it couldn't, or null.
    public static string? Fill(FactSheet s, uint bus, uint device)
    {
        if (Start(out IntPtr context) is string why) return why;
        try
        {
            if (Adapter(context, bus, device, out int adapter) is string missing) return missing;
            Fill(s, context, adapter);
            return null;
        }
        finally { Stop(context); }
    }

    /// A call that fills one structure for one adapter.
    static byte[]? Struct(string call, IntPtr context, int adapter, int size)
    {
        IntPtr f = F(call);
        if (f == IntPtr.Zero) return null;
        // Room beyond the published size, in case a newer driver writes a little more.
        var b = new byte[size + 256];
        fixed (byte* p = b) return ((delegate* unmanaged[Cdecl]<IntPtr, int, byte*, int>)f)(context, adapter, p) == 0 ? b : null;
    }

    static string? Text(byte[] b, int at) => Nvml.Words(b.AsSpan(at, MaxPath));

    /// ADLvRamVendors, the id memory chips give for their maker, in the low four bits. The rest is the chip's own revision.
    static string? RamMaker(long id) => id is > 0 and <= 0xFF ? (id & 0xF) switch { 1 => "Samsung", 2 => "Infineon", 3 => "Elpida", 4 => "Etron", 5 => "Nanya", 6 => "SK hynix", 7 => "Mosel", 8 => "Winbond", 9 => "ESMT", 0xF => "Micron", _ => null } : null;

    static void Fill(FactSheet s, IntPtr context, int adapter)
    {
        if (Struct("ADL2_Adapter_VideoBiosInfo_Get", context, adapter, 3 * MaxPath) is byte[] bios)
        {
            s.If("gpu.board.part", Text(bios, 0));
            s.If("gpu.bios", Text(bios, MaxPath));
            s.If("gpu.board.biosDate", Text(bios, 2 * MaxPath));
        }
        // ADLGcnInfo: compute units, texture units, render back-ends. A back-end is several ROPs and how many differs by
        // family, so ROPs come from the published figure; the texture units must be the four to a compute unit AMD builds.
        if (Struct("ADL2_GcnAsicInfo_Get", context, adapter, 20) is byte[] gcn && BitConverter.ToInt32(gcn, 0) is int cu and > 0 and <= 512)
        {
            s.Put("gpu.computeUnits", (double)cu);
            s.Put("gpu.shaders", cu * 64.0);
            if (BitConverter.ToInt32(gcn, 4) == cu * 4) s.Put("gpu.tmus", cu * 4.0);
        }
        // ADLMemoryInfoX4: size, type[256], bandwidth in MB/s, three more sizes, maker at 296, then the driver's own bandwidth and rate.
        if (Struct("ADL2_Adapter_MemoryInfoX4_Get", context, adapter, 8 + MaxPath + 8 * 8) is byte[] mem) MemoryChips(s, mem);
        // ADLVersionsInfoX2: the driver's, Catalyst's and Adrenalin's version, 256 characters each, then a web address.
        var versions = new byte[4 * MaxPath + 256];
        IntPtr f = F("ADL2_Graphics_VersionsX2_Get");
        fixed (byte* p = versions) if (f != IntPtr.Zero && ((delegate* unmanaged[Cdecl]<IntPtr, byte*, int>)f)(context, p) == 0) s.If("gpu.driver.version", Text(versions, 2 * MaxPath));
        Overdrive(s, context, adapter);
    }

    internal static void MemoryChips(FactSheet s, byte[] mem)
    {
        string? type = Text(mem, 8);
        s.If("gpu.memory.type", type != null && System.Text.RegularExpressions.Regex.IsMatch(type, @"^(LP|G)?DDR\d[A-Z]*$|^HBM") ? type : null);
        s.If("gpu.memory.maker", RamMaker(BitConverter.ToInt64(mem, 8 + MaxPath + 4 * 8)));
    }

    // ADLOD8SettingId (adl_defines.h).
    const int GfxMax = 0, MemoryMax = 8, Power = 9, FanMin = 10, FanTarget = 12, TempMax = 13, FirstTiming = 61;
    static readonly string[] Timings = ["tRRDS", "tCL", "tCWL", "tRCDRD", "tRCDWR", "tRAS", "tRPab", "tRFC", "tRFCpb", "tRREFD", "tREF", "tWR", "tWTRS"];
    const int TimingsBit = 1 << 25;

    /// One tuning setting: the span AMD allows, what it comes with and what it is now.
    internal readonly record struct Setting(int Min, int Max, int Default, int Now);

    static void Overdrive(FactSheet s, IntPtr context, int adapter)
    {
        IntPtr init = F("ADL2_Overdrive8_Init_SettingX2_Get"), current = F("ADL2_Overdrive8_Current_SettingX2_Get");
        if (init == IntPtr.Zero || current == IntPtr.Zero) return;
        int caps, n, m;
        int* spans = null, values = null;
        try
        {
            if (((delegate* unmanaged[Cdecl]<IntPtr, int, int*, int*, int**, int>)init)(context, adapter, &caps, &n, &spans) != 0 || spans == null) return;
            if (((delegate* unmanaged[Cdecl]<IntPtr, int, int*, int**, int>)current)(context, adapter, &m, &values) != 0 || values == null) return;
            // ADLOD8SingleInitSetting: id, lowest, highest, usual.
            var all = new Setting[Math.Clamp(Math.Min(n, m), 0, 256)];
            for (int i = 0; i < all.Length; i++) all[i] = new Setting(spans[i * 4 + 1], spans[i * 4 + 2], spans[i * 4 + 3], values[i]);
            Tuning(s, caps, all);
        }
        finally
        {
            if (spans != null) Marshal.FreeHGlobal((IntPtr)spans);
            if (values != null) Marshal.FreeHGlobal((IntPtr)values);
        }
    }

    internal static void Tuning(FactSheet s, int caps, Setting[] all)
    {
        Setting? Of(int id, int bit, int low, int high) => id < all.Length && (caps & bit) != 0 && all[id] is var x && x.Max >= x.Min && x.Max <= high && x.Now >= low && x.Now <= high ? x : null;
        // On the newest cards the clock is a step up or down, not a speed, so only a real speed is taken for one.
        var gfx = Of(GfxMax, 1 << 0, 300, 5000);
        var memory = Of(MemoryMax, 1 << 2, 300, 5000);
        if (gfx is { } g) s.Put("gpu.clock.max", (double)g.Now);
        var changed = new List<string>();
        if (gfx is { Default: > 300 } a && a.Now != a.Default) changed.Add($"Core {a.Now - a.Default:+0;-0} MHz");
        if (memory is { Default: > 300 } b && b.Now != b.Default) changed.Add($"memory {b.Now - b.Default:+0;-0} MHz");
        if (gfx is { Default: > 300 } || memory is { Default: > 300 })
            s.Put("gpu.clock.overclock", changed.Count == 0 ? "None: it runs at the clocks it came with" : string.Join(", ", changed) is var t ? char.ToUpperInvariant(t[0]) + t[1..] : null);
        if (Of(Power, 1 << 3, -100, 200) is { } p) s.Put("gpu.limit.powerRange", $"{p.Min:+0;-0;0}% to {p.Max:+0;-0;0}%, now {p.Now:+0;-0;0}%");
        if (Of(TempMax, 1 << 7, 40, 125) is { } hot) { s.Put("gpu.limit.temp", (double)hot.Now); s.Put("gpu.limit.tempRange", $"{hot.Min} to {hot.Max}°C"); }
        if (Of(FanMin, 1 << 5, 0, 10_000) is { } fan) s.Put("gpu.limit.fan", $"At least {fan.Now}%{(Of(FanTarget, 1 << 6, 20, 125) is { } aim ? $", aiming for {aim.Now}°C" : "")}");
        // The three points the driver draws the voltage curve through, on the cards that have one (RX 5000 series).
        if ((caps & 1 << 1) != 0 && all.Length > 7)
        {
            var points = new[] { 2, 4, 6 }.Select(i => (mv: all[i + 1].Now, mhz: all[i].Now)).ToList();
            if (points.All(x => x.mv is > 400 and < 2000 && x.mhz is > 100 and < 5000)) s.Table("gpu.clock.curve", ["Voltage", "GPU clock"], points.Select(x => new object?[] { $"{x.mv} mV", $"{x.mhz} MHz" }));
        }
        // Cards that let the timings be tuned say what they are.
        if ((caps & TimingsBit) != 0 && all.Length >= FirstTiming + Timings.Length)
        {
            var rows = Timings.Select((name, i) => (name, now: all[FirstTiming + i].Now)).Where(x => x.now is > 0 and < 100_000).Select(x => new object?[] { x.name, x.now }).ToList();
            if (rows.Count > 3) s.Table("gpu.timings", ["Timing", "Clocks"], rows);
        }
    }

    public static IEnumerable<string> SelfChecks()
    {
        // An RX 6700 XT with its memory raised, by the numbers its driver would give (made up).
        var all = new Setting[76];
        all[GfxMax] = new(500, 2950, 2622, 2622); all[MemoryMax] = new(2000, 2150, 2000, 2100); all[Power] = new(-6, 15, 0, 10);
        var s = new FactSheet("gpu", "test", "test");
        Tuning(s, 1 | 1 << 2 | 1 << 3, all);
        string? Got(string f) => s.Facts.TryGetValue(f, out var v) ? v.ToString() : null;
        if (Got("gpu.clock.overclock") != "Memory +100 MHz" || Got("gpu.limit.powerRange") != "-6% to +15%, now +10%" || Got("gpu.clock.max") != "2622" || Got("gpu.timings") != null) yield return $"an AMD card's tuning reads wrong ({Got("gpu.clock.overclock")}; {Got("gpu.limit.powerRange")})";
        // A card whose clock setting is a step: nothing about clocks is said.
        var step = new FactSheet("gpu", "test", "test");
        all[GfxMax] = new(-500, 1000, 0, 0);
        Tuning(step, 1, all);
        if (step.Facts.Count > 0) yield return "an AMD card's clock step was read as a clock";
        // ADLMemoryInfoX4 as a C compiler lays it out: Samsung's id at 296, before the driver's own bandwidth and rate.
        var mem = new byte[320];
        "GDDR6"u8.CopyTo(mem.AsSpan(8));
        foreach (var (at, v) in new[] { (0, 12L << 30), (264, 384_000L), (288, 256L << 20), (296, 0x61L), (304, 384_000L), (312, 16_000L) }) BitConverter.TryWriteBytes(mem.AsSpan(at), v);
        var chips = new FactSheet("gpu", "test", "test");
        MemoryChips(chips, mem);
        string? Chips(string f) => chips.Facts.TryGetValue(f, out var v) ? v.ToString() : null;
        if (Chips("gpu.memory.type") != "GDDR6" || Chips("gpu.memory.maker") != "Samsung") yield return $"an AMD card's memory reads wrong ({Chips("gpu.memory.type")} by {Chips("gpu.memory.maker") ?? "nobody"})";
        if (RamMaker(0x1) != "Samsung" || RamMaker(0x16) != "SK hynix" || RamMaker(0) != null || RamMaker(5000) != null) yield return "an AMD card's memory maker reads wrong";
    }
}
