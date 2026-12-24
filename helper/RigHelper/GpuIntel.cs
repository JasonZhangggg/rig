// An Intel graphics chip's own facts, from IGCL (ControlLib.dll), the library Intel's driver brings. The calls, layouts and
// numbers are Intel's published ones (github.com/intel/drivers.gpu.control-library, include/igcl_api.h). Only reads.

using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

namespace Rig.Helper;

public static unsafe partial class Igcl
{
    static IntPtr lib;
    static IntPtr F(string call) => NativeLibrary.TryGetExport(lib, call, out IntPtr f) ? f : IntPtr.Zero;

    /// Every structure starts with its size, then its version.
    static byte[] New(int size, byte version) { var b = new byte[size]; BitConverter.TryWriteBytes(b.AsSpan(0), size); b[4] = version; return b; }

    static byte[]? Struct(string call, IntPtr handle, int size, byte version = 0, Action<byte[]>? before = null)
    {
        IntPtr f = F(call);
        if (f == IntPtr.Zero) return null;
        var b = New(size, version);
        before?.Invoke(b);
        fixed (byte* p = b) return ((delegate* unmanaged[Cdecl]<IntPtr, byte*, int>)f)(handle, p) == 0 ? b : null;
    }

    /// The handles behind one handle: chips, memory, clocks, power.
    static IntPtr[] All(string call, IntPtr handle)
    {
        IntPtr f = F(call);
        uint n = 0;
        if (f == IntPtr.Zero || ((delegate* unmanaged[Cdecl]<IntPtr, uint*, IntPtr*, int>)f)(handle, &n, null) != 0 || n is 0 or > 32) return [];
        var h = new IntPtr[n];
        fixed (IntPtr* p = h) return ((delegate* unmanaged[Cdecl]<IntPtr, uint*, IntPtr*, int>)f)(handle, &n, p) == 0 ? h[..(int)Math.Min(n, (uint)h.Length)] : [];
    }

    /// Starts IGCL for this program. Why it couldn't, or null; then Stop ends it.
    static string? Start(out IntPtr api)
    {
        api = IntPtr.Zero;
        // Rig's sensors load the same file the same way: from System32 only.
        if (lib == IntPtr.Zero && !NativeLibrary.TryLoad("ControlLib.dll", typeof(Igcl).Assembly, DllImportSearchPath.System32, out lib)) return "Intel's driver has no control library for this chip";
        IntPtr init = F("ctlInit");
        if (init == IntPtr.Zero || F("ctlClose") == IntPtr.Zero) return "Intel's driver is too old for this";
        // ctl_init_args_t: the version of the library asked for (1.1) at 8, flags at 12, where 1 lets it answer about clocks and power.
        var args = New(36, 0);
        BitConverter.TryWriteBytes(args.AsSpan(8), 0x10001u);
        BitConverter.TryWriteBytes(args.AsSpan(12), 1u);
        IntPtr h = IntPtr.Zero;
        fixed (byte* a = args) if (((delegate* unmanaged[Cdecl]<byte*, IntPtr*, int>)init)(a, &h) != 0 || h == IntPtr.Zero) return "Intel's driver didn't answer";
        api = h;
        return null;
    }

    static void Stop(IntPtr api) => ((delegate* unmanaged[Cdecl]<IntPtr, int>)F("ctlClose"))(api);

    /// An Intel chip's ctl_device_adapter_properties_t: version 3 has the Xe cores, version 2 is enough for the rest. It writes the chip's LUID where pDeviceID points.
    static byte[]? Properties(IntPtr chip)
    {
        byte* luid = stackalloc byte[8];
        IntPtr room = (IntPtr)luid;
        void Room(byte[] b) { BitConverter.TryWriteBytes(b.AsSpan(8), (long)room); BitConverter.TryWriteBytes(b.AsSpan(16), 8u); }
        var p = Struct("ctlGetDeviceProperties", chip, 320, 3, Room) ?? Struct("ctlGetDeviceProperties", chip, 320, 2, Room);
        return p != null && BitConverter.ToUInt32(p, 64) == 0x8086 ? p : null;
    }

    /// Fills what IGCL knows of the chip with this PCI device id. Why it couldn't, or null.
    public static string? Fill(FactSheet s, uint device, string name)
    {
        if (Start(out IntPtr api) is string why) return why;
        try
        {
            foreach (var chip in All("ctlEnumerateDevices", api))
            {
                if (Properties(chip) is not byte[] p || BitConverter.ToUInt32(p, 68) != device) continue;
                Fill(s, chip, p, name);
                return null;
            }
            return "Intel's driver doesn't list this chip";
        }
        finally { Stop(api); }
    }

    /// How many shaders the chip has, from its execution units and Xe cores. Arc and later have 128 to a Xe core; the chips
    /// before them, inside processors, have 8 to an execution unit.
    internal static uint Shaders(uint units, uint cores, string name) => cores > 0 && (units == cores * 16 || Regex.IsMatch(name, @"\bArc\b", RegexOptions.IgnoreCase)) ? cores * 128 : units * 8;

    static string? MemoryType(int t) => t switch { 0 => "HBM", 1 => "DDR", 2 => "DDR3", 3 => "DDR4", 4 => "DDR5", 5 => "LPDDR", 6 => "LPDDR3", 7 => "LPDDR4", 8 => "LPDDR5", 9 => "GDDR4", 10 => "GDDR5", 11 => "GDDR5X", 12 => "GDDR6", 13 => "GDDR6X", 14 => "GDDR7", _ => null };

    static void Fill(FactSheet s, IntPtr chip, byte[] p, string name)
    {
        uint units = BitConverter.ToUInt32(p, 76) * BitConverter.ToUInt32(p, 80) * BitConverter.ToUInt32(p, 84), cores = p[4] >= 3 ? BitConverter.ToUInt32(p, 204) : 0;
        if (cores is > 0 and <= 512) s.Put("gpu.computeUnits", (double)cores);
        if (units is > 0 and <= 8192) s.Put("gpu.shaders", (double)Shaders(units, cores, name));
        s.If("gpu.clock.game", ((double?)BitConverter.ToUInt32(p, 192)).Within(100, 6000));

        foreach (var m in All("ctlEnumMemoryModules", chip))
        {
            if (Struct("ctlMemoryGetProperties", m, 32) is not byte[] mem) continue;
            s.If("gpu.memory.type", MemoryType(BitConverter.ToInt32(mem, 8)));
            int width = BitConverter.ToInt32(mem, 24);
            if (width is >= 16 and <= 8192) s.Put("gpu.memory.bus", $"{width} bit");
            // The driver gives the top speed of the whole memory. Over its width, that's what a pin moves.
            if (width is >= 16 and <= 8192 && Struct("ctlMemoryGetBandwidth", m, 40) is byte[] band && BitConverter.ToUInt64(band, 8) * 8.0 / width / 1e9 is double pin and > 0.4 and < 64)
                s.Put("gpu.memory.rate", $"{Math.Round(pin, 2)} Gbps");
        }
        foreach (var c in All("ctlEnumFrequencyDomains", chip))
            if (Struct("ctlFrequencyGetProperties", c, 32) is byte[] f && BitConverter.ToInt32(f, 8) == 0) s.If("gpu.clock.max", ((double?)Math.Round(BitConverter.ToDouble(f, 24))).Within(100, 6000));
        foreach (var w in All("ctlEnumPowerDomains", chip))
        {
            static double? W(int mw) => ((double?)Math.Round(mw / 1000.0, 1)).Within(3, 1000);
            if (Struct("ctlPowerGetProperties", w, 20) is byte[] power)
            {
                s.If("gpu.limit.powerDefault", W(BitConverter.ToInt32(power, 8)));
                s.If("gpu.limit.powerMin", W(BitConverter.ToInt32(power, 12)));
                s.If("gpu.limit.powerMax", W(BitConverter.ToInt32(power, 16)));
            }
            // ctl_power_limits_t starts with the lasting limit: whether it's on, then milliwatts.
            if (Struct("ctlPowerGetLimits", w, 36) is byte[] limits && limits[8] != 0) s.If("gpu.limit.power", W(BitConverter.ToInt32(limits, 12)));
        }
        // The curve in use (1), in its middle detail (1): pairs of millivolts and MHz.
        IntPtr read = F("ctlOverclockReadVFCurve");
        uint n = 0;
        if (read != IntPtr.Zero && ((delegate* unmanaged[Cdecl]<IntPtr, int, int, uint*, uint*, int>)read)(chip, 1, 1, &n, null) == 0 && n is > 1 and <= 256)
        {
            var points = new uint[n * 2];
            fixed (uint* at = points)
                if (((delegate* unmanaged[Cdecl]<IntPtr, int, int, uint*, uint*, int>)read)(chip, 1, 1, &n, at) == 0)
                {
                    var rows = points.Chunk(2).Where(x => x[0] is > 200 and < 2000 && x[1] is > 50 and < 6000).Select(x => new object?[] { $"{x[0]} mV", $"{x[1]} MHz" }).ToList();
                    if (rows.Count > 1) s.Table("gpu.clock.curve", ["Voltage", "GPU clock"], rows);
                }
        }
        // ctl_pci_properties_t holds two structures of its own, each with a size of its own.
        if (Struct("ctlPciGetProperties", chip, 64, 0, b => { BitConverter.TryWriteBytes(b.AsSpan(8), 24); BitConverter.TryWriteBytes(b.AsSpan(32), 24); }) is byte[] pci)
        {
            // The driver can say no for a chip that has it off, so only a yes is taken as an answer.
            if (pci[56] != 0) s.Put("gpu.rebar.hardware", true);
        }
    }

    public static IEnumerable<string> SelfChecks()
    {
        // An Arc A770, a B580, the graphics in a Core Ultra 7 155H, and UHD Graphics 770 and 630.
        if (Shaders(512, 32, "Intel(R) Arc(TM) A770 Graphics") != 4096 || Shaders(160, 20, "Intel(R) Arc(TM) B580 Graphics") != 2560 || Shaders(128, 8, "Intel(R) Arc(TM) Graphics") != 1024
            || Shaders(32, 2, "Intel(R) UHD Graphics 770") != 256 || Shaders(24, 3, "Intel(R) UHD Graphics 630") != 192) yield return "an Intel chip's shaders are counted wrong";
        if (MemoryType(12) != "GDDR6" || MemoryType(15) != null) yield return "an Intel card's memory type reads wrong";
    }
}
