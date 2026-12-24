// What a graphics card can do through Direct3D 12, 11, 10 and 9 and DirectML, asked in a worker process (GpuApis.cs).
//
// The feature numbers, structs and function slots are Microsoft's: d3d12.h and d3dcommon.h (DirectX-Headers, MIT),
// d3d11.h, d3d9.h, d3d9caps.h, dxgi.h and DirectML.h. Every Direct3D 12 answer is a row of whole numbers, so they're read
// as such and named by their place in the struct. A Windows older than a question refuses it, and the sheet says so.

using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

namespace Rig.Helper;

static unsafe class GpuDirectX
{
    // ----- The cards DXGI lists -----

    public sealed record Adapter(IntPtr Com, ApiCard Card, long Luid);

    static Guid IDXGIFactory1 = new("770aae78-f26f-4dba-a829-253c83d1b387");
    [DllImport("dxgi.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern int CreateDXGIFactory1(ref Guid riid, out IntPtr factory);

    /// Every real graphics chip, or with `warp` only Microsoft's software renderer. Windows lists that one on every PC.
    public static List<Adapter> Adapters(bool warp)
    {
        var list = new List<Adapter>();
        if (CreateDXGIFactory1(ref IDXGIFactory1, out var factory) < 0) return list;
        // DXGI_ADAPTER_DESC1: the name (128 letters), maker, device, subsystem, revision, three sizes, the LUID, flags.
        var d = stackalloc byte[312];
        for (uint i = 0; i < 16; i++)
        {
            IntPtr a = IntPtr.Zero;
            if (((delegate* unmanaged[Stdcall]<IntPtr, uint, IntPtr*, int>)Com.Fn(factory, 12))(factory, i, &a) < 0 || a == IntPtr.Zero) break;
            if (((delegate* unmanaged[Stdcall]<IntPtr, byte*, int>)Com.Fn(a, 10))(a, d) < 0) continue;
            uint vendor = *(uint*)(d + 256), device = *(uint*)(d + 260);
            bool software = (*(uint*)(d + 304) & 2) != 0 || vendor == 0x1414;
            if (software != warp) continue;
            long luid = *(long*)(d + 296);
            list.Add(new Adapter(a, new ApiCard(new string((char*)d, 0, 128).TrimEnd('\0').Trim(), vendor, device, warp ? null : Spot(luid)), luid));
        }
        return list;
    }

    // d3dkmthk.h: KMTQAITYPE_ADAPTERADDRESS answers the bus, device and function. Asks Windows' kernel, not the driver.
    [StructLayout(LayoutKind.Sequential)] struct Open { public long Luid; public uint Adapter; }
    [StructLayout(LayoutKind.Sequential)] struct Query { public uint Adapter; public int Type; public void* Data; public uint Size; }
    [DllImport("gdi32.dll")] static extern int D3DKMTOpenAdapterFromLuid(Open* open);
    [DllImport("gdi32.dll")] static extern int D3DKMTQueryAdapterInfo(Query* query);
    [DllImport("gdi32.dll")] static extern int D3DKMTCloseAdapter(uint* adapter);

    /// The PCI place of the adapter with this LUID.
    public static PciSpot? Spot(long luid)
    {
        // LUID is two 32-bit parts, so the handle follows at byte 8 as here.
        var open = new Open { Luid = luid };
        if (D3DKMTOpenAdapterFromLuid(&open) != 0) return null;
        var at = stackalloc uint[3];
        var q = new Query { Adapter = open.Adapter, Type = 6, Data = at, Size = 12 };
        bool ok = D3DKMTQueryAdapterInfo(&q) == 0;
        D3DKMTCloseAdapter(&open.Adapter);
        return ok && at[0] <= 0xFFFF && at[1] < 32 && at[2] < 8 ? new PciSpot(at[0], at[1], at[2]) : null;
    }

    // ----- Direct3D 12 -----

    static Guid ID3D12Device = new("189819f1-1db6-4b57-be54-1821339b85f7");
    [DllImport("d3d12.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern int D3D12CreateDevice(IntPtr adapter, uint level, ref Guid riid, out IntPtr device);

    /// A Direct3D 12 device, or zero with the reason.
    public static IntPtr Device12(Adapter a, out string? no)
    {
        no = null;
        try
        {
            int hr = D3D12CreateDevice(a.Com, 0xB000, ref ID3D12Device, out var dev);
            if (hr >= 0 && dev != IntPtr.Zero) return dev;
            no = "This card has no DirectX 12";
        }
        catch (DllNotFoundException) { no = "This Windows has no DirectX 12"; }
        return IntPtr.Zero;
    }

    static int Check12(IntPtr dev, int feature, void* data, int size) => ((delegate* unmanaged[Stdcall]<IntPtr, int, void*, uint, int>)Com.Fn(dev, 13))(dev, feature, data, (uint)size);

    /// One answer of `count` whole numbers, or null when this Windows or driver doesn't take the question.
    static int[]? Numbers(IntPtr dev, int feature, int count)
    {
        var n = new int[count];
        fixed (int* p = n) return Check12(dev, feature, p, count * 4) >= 0 ? n : null;
    }

    /// The answers a card gives, by question. Null for one not taken.
    public sealed record Caps12(int Level, int Model, int Root, int[]?[] Options, int[]? Arch, int[]? Address, int[]? Serial, int[]? Protected, int[]? Heaps, int[]? Align, int[]? Copy);

    /// D3D12_FEATURE_D3D12_OPTIONS to OPTIONS22: the number of the question and how many whole numbers it answers.
    static readonly (int Feature, int Count)[] Options =
        [(0, 15), (8, 6), (18, 2), (21, 5), (23, 3), (27, 3), (30, 5), (32, 2), (36, 1), (37, 6), (39, 2), (40, 1), (41, 3), (42, 6), (43, 3), (44, 2), (45, 2), (46, 2), (47, 1), (48, 10), (49, 2), (53, 4), (65, 4)];

    static Caps12 Read12(IntPtr dev)
    {
        // The highest feature level among those named. A level this Windows doesn't know only makes it stop lower.
        int level = 0;
        var levels = stackalloc uint[] { 0xB000, 0xB100, 0xC000, 0xC100, 0xC200 };
        var ask = stackalloc long[3];
        for (uint n = 5; n >= 1 && level == 0; n--)
        {
            *(uint*)ask = n;
            ask[1] = (long)levels;
            ask[2] = 0;
            if (Check12(dev, 2, ask, 24) >= 0) level = *(int*)&ask[2];
        }
        // Windows refuses a shader model or root signature it doesn't know, so these are asked from the newest down.
        int Newest(int feature, int from, int to)
        {
            for (int v = from; v >= to; v--)
            {
                int got = v;
                if (Check12(dev, feature, &got, 4) >= 0) return got;
            }
            return 0;
        }
        int model = Newest(7, 0x6F, 0x60);
        if (model == 0) model = Newest(7, 0x51, 0x51);
        return new Caps12(level, model, Newest(12, 3, 1), Options.Select(o => Numbers(dev, o.Feature, o.Count)).ToArray(),
            Numbers(dev, 16, 5) ?? Numbers(dev, 1, 4), Numbers(dev, 6, 2), Numbers(dev, 24, 2), Numbers(dev, 10, 2), Numbers(dev, 22, 1), Numbers(dev, 54, 1), Numbers(dev, 52, 1));
    }

    public static void Twelve(ApiOut say, bool warp)
    {
        foreach (var a in Adapters(warp))
        {
            var sheet = new FactSheet("gpu", "", "");
            var dev = Device12(a, out string? no);
            if (dev == IntPtr.Zero) foreach (string f in GpuApis.FieldsOf("d3d12")) sheet.Why(f, No.Unsupported, no);
            else Fill12(sheet, Read12(dev));
            say.Card(a.Card, sheet);
        }
    }

    const string TooNew = "This version of Windows' DirectX doesn't know it yet";
    public static string? LevelWords(int level) => level is >= 0x9100 and <= 0xF000 && (level & 0xFF) == 0 ? $"{level >> 12}_{level >> 8 & 15}" : null;
    static string Tier(int v) => v == 0 ? "Not supported" : $"Tier {v}";
    /// A tier kept as ten times its number: 11 is Tier 1.1.
    static string Tenths(int v) => v == 0 ? "Not supported" : $"Tier {v / 10}.{v % 10}";
    static string YesNo(int v) => v != 0 ? "Yes" : "No";

    public static void Fill12(FactSheet s, Caps12 c)
    {
        s.Put("gpu.dx.level", LevelWords(c.Level));
        s.Put("gpu.dx.model", c.Model is >= 0x51 and < 0x70 ? $"{c.Model >> 4}.{c.Model & 15}" : null);
        s.Put("gpu.dx.root", c.Root is >= 1 and <= 3 ? $"1.{c.Root - 1}" : null);
        if (LevelWords(c.Level) is string level) s.Put("gpu.api.directx", $"12 ({level})"); else s.Put("gpu.api.directx", "12");

        var o = c.Options;
        void Say(string id, int[]? n, int at, Func<int, string?> words) { if (n == null) s.Why(id, No.Unsupported, TooNew); else s.Put(id, words(n[at])); }
        void Is(string id, int[]? n, int at) { if (n == null) s.Why(id, No.Unsupported, TooNew); else s.Put(id, n[at] != 0); }

        if (o[5] is not int[] ray) s.Why("gpu.api.raytracing", No.Unsupported, TooNew);
        else if (ray[2] == 0) s.Why("gpu.api.raytracing", No.Unsupported, "Not supported");
        else s.Put("gpu.api.raytracing", $"DXR {ray[2] / 10}.{ray[2] % 10}");
        Say("gpu.dx.raytracing", o[5], 2, Tenths);
        Say("gpu.dx.mesh", o[7], 0, v => v == 0 ? "Not supported" : $"Tier {v / 10}");
        Say("gpu.dx.vrs", o[6], 2, v => v < 2 || o[6]![3] is not (8 or 16 or 32) ? Tier(v) : $"Tier {v}, {o[6]![3]} × {o[6]![3]} pixel tiles");
        Say("gpu.dx.feedback", o[7], 1, v => v == 0 ? "Not supported" : $"Tier {v / 100}.{v / 10 % 10}");
        Say("gpu.dx.workgraphs", o[21], 0, Tenths);
        Say("gpu.dx.indirect", o[21], 1, Tenths);
        Say("gpu.dx.binding", o[0], 4, Tier);
        Say("gpu.dx.heap", o[0], 14, Tier);
        Is("gpu.dx.uploadheaps", o[16], 1);
        Say("gpu.dx.tiled", o[0], 3, Tier);
        Say("gpu.dx.conservative", o[0], 8, Tier);
        Is("gpu.dx.rov", o[0], 7);
        Say("gpu.dx.waves", o[1], 0, v => v == 0 ? "Not supported" : o[1]![1] is int min and > 0 and <= 128 && o[1]![2] is int max && max >= min && max <= 128 ? min == max ? $"{min} lanes" : $"{min} to {max} lanes" : "Yes");
        Is("gpu.dx.doubles", o[0], 0);
        Is("gpu.dx.int64", o[1], 5);
        Is("gpu.dx.float16", o[4], 2);
        Say("gpu.dx.views", o[3], 3, Tier);
        Say("gpu.dx.passes", o[5], 1, v => $"Tier {v}");
        Is("gpu.dx.barycentrics", o[3], 4);
        Is("gpu.dx.depthbounds", o[2], 0);
        Say("gpu.dx.samples", o[2], 1, Tier);
        Is("gpu.dx.barriers", o[12], 1);
        Is("gpu.dx.casting", o[12], 2);
        Is("gpu.dx.uma", c.Arch, 2);
        Is("gpu.dx.coherent", c.Arch, 3);
        Say("gpu.dx.address", c.Address, 0, v => v is > 0 and <= 64 && c.Address![1] is > 0 and <= 64 ? $"{v} per resource, {c.Address[1]} per process" : null);
        Is("gpu.dx.serialization", c.Serial, 1);
        Is("gpu.dx.background", o[6], 4);
        Is("gpu.dx.protected", c.Protected, 1);

        var more = new List<object?[]>();
        void Row(string name, int[]? n, int at, Func<int, string> words) { if (n != null) more.Add([name, words(n[at])]); }
        Row("Shader execution reordering", o[22], 0, YesNo);
        Row("Wave matrix multiply", o[9], 5, Tenths);
        Row("Lanes in all", o[1], 3, v => v.ToString("N0", CultureInfo.InvariantCulture));
        Row("Extra shading rates (2 × 4, 4 × 2, 4 × 4)", o[6], 0, YesNo);
        Row("Shading rate per triangle with several viewports", o[6], 1, YesNo);
        Row("Shading rate per triangle from mesh shaders", o[10], 1, YesNo);
        Row("Shading rate sum combiner", o[10], 0, YesNo);
        Row("Mesh shader pipeline statistics", o[9], 0, YesNo);
        Row("Mesh shaders reach every render target slice", o[9], 1, YesNo);
        Row("Derivatives in mesh and amplification shaders", o[9], 4, YesNo);
        Row("64-bit atomics on typed resources", o[9], 2, YesNo);
        Row("64-bit atomics on groupshared memory", o[9], 3, YesNo);
        Row("64-bit atomics on descriptor heap resources", o[11], 0, YesNo);
        Row("Minimum precision shaders", o[0], 2, v => v == 0 ? "Full precision only" : string.Join(" and ", new[] { (v & 1) != 0 ? "10-bit" : null, (v & 2) != 0 ? "16-bit" : null }.Where(x => x != null)));
        Row("Logic operations when blending", o[0], 1, YesNo);
        Row("Stencil value from the pixel shader", o[0], 5, YesNo);
        Row("Typed UAV loads of more formats", o[0], 6, YesNo);
        Row("Standard 64 KB texture layout", o[0], 10, YesNo);
        Row("Sharing between linked cards", o[0], 11, v => v switch { 0 => "Not supported", 1 => "Tier 1, emulated", _ => $"Tier {v - 1}" });
        Row("Row-major textures shared between cards", o[0], 12, YesNo);
        Row("Viewport index from any shader", o[0], 13, YesNo);
        Row("Compute-only resource states", o[1], 4, YesNo);
        Row("Timestamps on the copy queue", o[3], 0, YesNo);
        Row("Casting fully typed formats", o[3], 1, YesNo);
        Row("WriteBufferImmediate", o[3], 2, v => v == 0 ? "No" : string.Join(", ", Lists.Where((_, i) => (v >> i & 1) != 0)));
        Row("64 KB aligned MSAA textures", o[4], 0, YesNo);
        Row("Resource sharing with DirectX 11", o[4], 1, v => $"Tier {v}");
        Row("Tiled volume textures for reading only", o[5], 0, YesNo);
        Row("Unaligned block-compressed textures", o[8], 0, YesNo);
        Row("Any row pitch in buffer copies", o[13], 0, YesNo);
        Row("Any vertex element alignment", o[13], 1, YesNo);
        Row("Upside-down viewports", o[13], 2, YesNo);
        Row("Viewports with reversed depth", o[13], 3, YesNo);
        Row("Copies between 2D and 3D textures", o[13], 4, YesNo);
        Row("Alpha blend factor", o[13], 5, YesNo);
        Row("Advanced texture operations", o[14], 0, YesNo);
        Row("Writable MSAA textures", o[14], 1, YesNo);
        Row("Separate stencil values for front and back", o[14], 2, YesNo);
        Row("Triangle fans", o[15], 0, YesNo);
        Row("Changing the strip cut value while drawing", o[15], 1, YesNo);
        Row("Changing depth bias while drawing", o[16], 0, YesNo);
        Row("Samplers with pixel coordinates", o[17], 0, YesNo);
        Row("Manual write tracking", o[17], 1, YesNo);
        Row("Render targets of different sizes", o[19], 0, YesNo);
        Row("Narrow quadrilateral lines", o[19], 4, YesNo);
        Row("Anisotropic filtering with point mipmaps", o[19], 5, YesNo);
        Row("Largest sampler descriptor heap", o[19], 6, v => v.ToString("N0", CultureInfo.InvariantCulture));
        Row("Largest view descriptor heap", o[19], 8, v => ((uint)v).ToString("N0", CultureInfo.InvariantCulture));
        Row("Making a resource again at the same address", o[20], 1, Tier);
        Row("SampleCmp with gradient or bias", o[21], 2, YesNo);
        Row("Byte offset views", o[22], 1, YesNo);
        Row("Heaps over the program's own memory", c.Heaps, 0, YesNo);
        Row("Tightly packed resources", c.Align, 0, Tier);
        Row("Copy engine in hardware", c.Copy, 0, YesNo);
        Row("Tile-based renderer", c.Arch, 1, YesNo);
        if (c.Arch is { Length: 5 }) Row("Own memory unit (isolated MMU)", c.Arch, 4, YesNo);
        if (more.Count > 0) s.Table("gpu.dx.more", ["Feature", "Support"], more); else s.Why("gpu.dx.more", No.Failed);
    }
    /// D3D12_COMMAND_LIST_TYPE, in order.
    static readonly string[] Lists = ["Graphics", "Bundles", "Compute", "Copy", "Video decode", "Video processing", "Video encode"];

    // ----- Direct3D 11 and 10 -----

    [DllImport("d3d11.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    static extern int D3D11CreateDevice(IntPtr adapter, int type, IntPtr software, uint flags, uint* levels, uint count, uint sdk, IntPtr* device, uint* level, IntPtr* context);

    /// A Direct3D 11 device at the highest level the card has, or zero.
    public static IntPtr Device11(IntPtr adapter, out uint level)
    {
        uint got = 0;
        IntPtr dev = IntPtr.Zero;
        var levels = stackalloc uint[] { 0xC100, 0xC000, 0xB100, 0xB000, 0xA100, 0xA000, 0x9300, 0x9200, 0x9100 };
        // A Windows that doesn't know the newest levels refuses the whole list, so it's asked again without them.
        foreach (uint skip in new uint[] { 0, 2, 3 })
            if (D3D11CreateDevice(adapter, 0, IntPtr.Zero, 0, levels + skip, 9 - skip, 7, &dev, &got, null) >= 0 && dev != IntPtr.Zero) break;
        level = got;
        return dev;
    }

    static int[]? Numbers11(IntPtr dev, int feature, int count)
    {
        var n = new int[count];
        fixed (int* p = n) return ((delegate* unmanaged[Stdcall]<IntPtr, int, void*, uint, int>)Com.Fn(dev, 33))(dev, feature, p, (uint)count * 4) >= 0 ? n : null;
    }

    public static void Eleven(ApiOut say, bool warp)
    {
        foreach (var a in Adapters(warp))
        {
            var sheet = new FactSheet("gpu", "", "");
            var dev = Device11(a.Com, out uint level);
            if (dev == IntPtr.Zero) foreach (string f in GpuApis.FieldsOf("d3d11")) sheet.Why(f, No.Unsupported, "This card has no DirectX 11");
            else
            {
                uint msaa = 0;
                // How many samples per pixel it takes on an ordinary 32-bit picture (DXGI_FORMAT_R8G8B8A8_UNORM).
                foreach (uint n in new uint[] { 2, 4, 8, 16 })
                {
                    uint quality = 0;
                    if (((delegate* unmanaged[Stdcall]<IntPtr, int, uint, uint*, int>)Com.Fn(dev, 30))(dev, 28, n, &quality) >= 0 && quality > 0) msaa = n;
                }
                // D3D11_FEATURE: threading, doubles, D3D10 compute, options, minimum precision, options 1, 2, 3 and 5.
                Fill11(sheet, (int)level, msaa, Numbers11(dev, 0, 2), Numbers11(dev, 1, 1), Numbers11(dev, 4, 1), Numbers11(dev, 5, 14), Numbers11(dev, 8, 2), Numbers11(dev, 10, 4), Numbers11(dev, 14, 8), Numbers11(dev, 15, 1), Numbers11(dev, 19, 1));
            }
            say.Card(a.Card, sheet);
        }
    }

    public static void Fill11(FactSheet s, int level, uint msaa, int[]? threads, int[]? doubles, int[]? compute10, int[]? options, int[]? precision, int[]? o1, int[]? o2, int[]? o3, int[]? o5)
    {
        s.Put("gpu.dx.11.level", LevelWords(level));
        // For a card with no DirectX 12, whose own answer goes first.
        if (LevelWords(level) is string words) s.Put("gpu.api.directx", $"{Math.Min(level >> 12, 11)} ({words})");
        if (level >= 0xB000) s.Put("gpu.api.directcompute", "5.0");
        else if (compute10 is [not 0]) s.Put("gpu.api.directcompute", level >= 0xA100 ? "4.1" : "4.0");
        else s.Why("gpu.api.directcompute", No.Unsupported, "Not supported");

        // Direct3D 10 runs on the same driver code; a chip at level 11 has all of 10.1.
        if (level >= 0xA100) s.Put("gpu.dx.10.level", "10_1, shader model 4.1");
        else if (level >= 0xA000) s.Put("gpu.dx.10.level", "10_0, shader model 4.0");
        else s.Why("gpu.dx.10.level", No.Unsupported, "Not supported");
        if (msaa > 0) s.Put("gpu.dx.10.msaa", $"{msaa}x"); else s.Why("gpu.dx.10.msaa", No.Unsupported, "Not supported");

        var rows = new List<object?[]>();
        void Row(string name, int[]? n, int at, Func<int, string> words) { if (n != null) rows.Add([name, words(n[at])]); }
        Row("Command lists built by the driver", threads, 1, YesNo);
        Row("Making resources on several threads", threads, 0, YesNo);
        Row("Double precision shaders", doubles, 0, YesNo);
        Row("Extended doubles instructions", options, 12, YesNo);
        Row("Minimum precision in pixel shaders", precision, 0, Precision);
        Row("Minimum precision in other shaders", precision, 1, Precision);
        // OPTIONS2 has the fuller answer where Windows knows it.
        if (o2 != null) Row("Tiled resources", o2, 4, Tier); else Row("Tiled resources", o1, 0, Tier);
        Row("Conservative rasterization", o2, 3, Tier);
        Row("Rasterizer ordered views", o2, 2, YesNo);
        Row("Typed UAV loads of more formats", o2, 1, YesNo);
        Row("Stencil value from the pixel shader", o2, 0, YesNo);
        Row("Logic operations when blending", options, 0, YesNo);
        Row("Mapping default textures", o2, 5, YesNo);
        Row("Mapping default buffers", o1, 3, YesNo);
        Row("Standard texture layout", o2, 6, YesNo);
        Row("Shares memory with the processor (UMA)", o2, 7, YesNo);
        Row("Min and max filtering", o1, 1, YesNo);
        Row("Viewport index from any shader", o3, 0, YesNo);
        Row("Parts of constant buffers at once", options, 6, YesNo);
        Row("Constant buffer offsets", options, 7, YesNo);
        Row("Forced sample count without targets", options, 1, YesNo);
        Row("SAD4 shader instruction", options, 11, YesNo);
        Row("Extended resource sharing", options, 13, YesNo);
        Row("Resource sharing", o5, 0, v => $"Tier {v}");
        if (rows.Count > 0) s.Table("gpu.dx.11.more", ["Feature", "Support"], rows); else s.Why("gpu.dx.11.more", No.Unsupported, TooNew);
    }
    static string Precision(int v) => (v & 3) switch { 0 => "Full precision", 1 => "10-bit", 2 => "16-bit", _ => "10-bit and 16-bit" };

    // ----- Direct3D 9 -----

    [DllImport("d3d9.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern IntPtr Direct3DCreate9(uint sdk);

    public static void Nine(ApiOut say, bool warp)
    {
        IntPtr d3d = Direct3DCreate9(32);
        if (d3d == IntPtr.Zero) { say.None(No.Unsupported, "This Windows has no DirectX 9"); return; }
        uint count = ((delegate* unmanaged[Stdcall]<IntPtr, uint>)Com.Fn(d3d, 4))(d3d);
        // D3DADAPTER_IDENTIFIER9: two 512-letter names, a 32-letter one, the driver version, then maker and device: 1104 bytes in all.
        var id = stackalloc byte[1104];
        var caps = new byte[Caps9Size];
        var seen = new HashSet<(uint, uint)>();
        for (uint i = 0; i < Math.Min(count, 16); i++)
        {
            if (((delegate* unmanaged[Stdcall]<IntPtr, uint, uint, byte*, int>)Com.Fn(d3d, 5))(d3d, i, 0, id) < 0) continue;
            uint vendor = *(uint*)(id + 1064), device = *(uint*)(id + 1068);
            // Each screen is listed once more for the same card.
            if ((vendor == 0x1414 || vendor == 0) != warp || !seen.Add((vendor, device))) continue;
            var sheet = new FactSheet("gpu", "", "");
            int hr;
            fixed (byte* p = caps) hr = ((delegate* unmanaged[Stdcall]<IntPtr, uint, int, byte*, int>)Com.Fn(d3d, 14))(d3d, i, 1, p);
            if (hr < 0) foreach (string f in GpuApis.FieldsOf("d3d9")) sheet.Why(f, No.Unsupported, "This card's driver has no DirectX 9");
            else Fill9(sheet, caps);
            string name = Encoding.Latin1.GetString(new ReadOnlySpan<byte>(id + 512, 512));
            say.Card(new ApiCard(name.Split('\0')[0], vendor, device), sheet);
        }
    }

    /// D3DCAPS9 (d3d9caps.h) is 304 bytes; the offsets below are its members'.
    const int Caps9Size = 304;
    public static void Fill9(FactSheet s, byte[] caps)
    {
        uint At(int offset) => BitConverter.ToUInt32(caps, offset);
        static string? Shader(uint v) => (v >> 8 & 0xFF) is uint major and >= 1 and <= 3 ? $"{major}.{v & 0xFF}" : null;
        s.Put("gpu.dx.9.shaders", Shader(At(204)) is string ps && Shader(At(196)) is string vs ? $"Pixel {ps}, vertex {vs}" : null);
        s.Put("gpu.dx.9.limits", At(88) is > 0 and <= 65536 ? $"{At(88)} × {At(92)} textures, {At(108)}x anisotropic filtering, {At(240)} render targets" : null);
        var rows = new List<object?[]>();
        void Bit(string name, int offset, uint bit) => rows.Add([name, (At(offset) & bit) != 0 ? "Yes" : "No"]);
        rows.Add(["Largest volume texture", (double)At(96)]);
        rows.Add(["Textures at once", (double)At(152)]);
        rows.Add(["Vertex streams", (double)At(188)]);
        // D3DPMISCCAPS, D3DPBLENDCAPS, D3DSTENCILCAPS, D3DPTFILTERCAPS, D3DPRASTERCAPS, D3DPTEXTURECAPS, D3DCAPS2.
        Bit("Separate alpha blending", 32, 0x20000);
        Bit("Blend operations", 32, 0x800);
        Bit("Blending on several render targets", 32, 0x80000);
        Bit("Render targets of different depths", 32, 0x40000);
        Bit("Write masks per render target", 32, 0x4000);
        Bit("sRGB conversion after blending", 32, 0x200000);
        Bit("Blend factor", 44, 0x2000);
        Bit("Source alpha blending", 44, 0x10);
        Bit("Two-sided stencil", 136, 0x100);
        Bit("Stencil increase and decrease with wrap", 136, 0x40);
        Bit("Linear filtering when shrinking", 64, 0x200);
        Bit("Linear filtering when enlarging", 64, 0x2000000);
        Bit("Linear filtering between mipmaps", 64, 0x20000);
        Bit("Anisotropic filtering when shrinking", 64, 0x400);
        Bit("Anisotropic filtering when enlarging", 64, 0x4000000);
        Bit("Texture filtering in vertex shaders", 284, 0x200);
        Bit("Scissor test", 36, 0x1000000);
        Bit("Slope-scaled depth bias", 36, 0x2000000);
        Bit("Mipmap level bias", 36, 0x2000);
        Bit("Multisampling switched on and off", 36, 0x8000000);
        Bit("Cube textures", 60, 0x800);
        Bit("Volume textures", 60, 0x2000);
        Bit("Mipmaps", 60, 0x4000);
        rows.Add(["Textures of any size", (At(60) & 2) == 0 ? "Yes" : "No"]);
        Bit("Dynamic textures", 12, 0x20000000);
        Bit("Mipmaps made by the driver", 12, 0x40000000);
        Bit("Shared resources", 12, 0x80000000);
        s.Table("gpu.dx.9.more", ["Feature", "Support"], rows);
    }

    // ----- DirectML -----

    static Guid IDMLDevice = new("6dbd6437-96fd-423f-a98c-ae5e7c2a573f");
    [DllImport("DirectML.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern int DMLCreateDevice(IntPtr device, uint flags, ref Guid riid, out IntPtr dml);

    public static void Ml(ApiOut say, bool warp)
    {
        if (GpuApis.Library("DirectML.dll") == IntPtr.Zero) { say.None(No.Unsupported, "This Windows has no DirectML"); return; }
        foreach (var a in Adapters(warp))
        {
            var sheet = new FactSheet("gpu", "", "");
            var dev = Device12(a, out _);
            if (dev == IntPtr.Zero || DMLCreateDevice(dev, 0, ref IDMLDevice, out var dml) < 0 || dml == IntPtr.Zero) sheet.Why("gpu.api.directml", No.Unsupported, "Not supported");
            else sheet.Put("gpu.api.directml", MlWords(MlLevel(dml)));
            say.Card(a.Card, sheet);
        }
    }
    /// DML_FEATURE_FEATURE_LEVELS: the highest of the levels DirectML has had, or 0.
    static uint MlLevel(IntPtr dml)
    {
        var levels = stackalloc uint[] { 0x1000, 0x2000, 0x2100, 0x3000, 0x3100, 0x4000, 0x4100, 0x5000, 0x5100, 0x5200, 0x6000, 0x6100, 0x6200, 0x6300, 0x6400 };
        var ask = stackalloc long[2];
        for (uint n = 15; n >= 1; n--)
        {
            *(uint*)ask = n;
            ask[1] = (long)levels;
            uint got = 0;
            if (((delegate* unmanaged[Stdcall]<IntPtr, int, uint, void*, uint, void*, int>)Com.Fn(dml, 7))(dml, 1, 16, ask, 4, &got) >= 0) return got;
        }
        return 0;
    }
    /// The first DirectML knew no levels: working at all is 1.0.
    public static string MlWords(uint level) => level is >= 0x1000 and < 0x10000 ? $"{level >> 12}.{level >> 8 & 15}" : "1.0";

    // ----- Self-test -----

    public static IEnumerable<string> SelfChecks()
    {
        static string Got(FactSheet s, string f) => s.Facts.TryGetValue(f, out var v) ? v.ToJsonString() : "nothing";
        // An RTX 3070's answers as its driver gives them on Windows 11 24H2, put together by hand from the published tiers.
        var none = new int[]?[23];
        var o = (int[]?[])none.Clone();
        o[0] = [1, 1, 0, 4, 3, 1, 1, 1, 3, 40, 0, 0, 0, 1, 2];
        o[1] = [1, 32, 32, 5888, 1, 1];
        o[2] = [1, 2];
        o[3] = [1, 1, 0x7F, 3, 1];
        o[4] = [1, 2, 1];
        o[5] = [1, 0, 11];
        o[6] = [1, 1, 2, 16, 0];
        o[7] = [10, 90];
        o[12] = [0, 1, 1];
        o[16] = [1, 0];
        o[21] = [10, 11, 1, 1];
        var s = new FactSheet("gpu", "", "");
        Fill12(s, new Caps12(0xC200, 0x68, 3, o, [0, 0, 0, 0, 1], [40, 40], [0, 10], [0, 1], [1], null, null));
        foreach (var (f, want) in new[]
        {
            ("gpu.api.directx", "\"12 (12_2)\""), ("gpu.api.raytracing", "\"DXR 1.1\""), ("gpu.dx.level", "\"12_2\""), ("gpu.dx.model", "\"6.8\""), ("gpu.dx.root", "\"1.2\""), ("gpu.dx.raytracing", "\"Tier 1.1\""), ("gpu.dx.mesh", "\"Tier 1\""),
            ("gpu.dx.feedback", "\"Tier 0.9\""), ("gpu.dx.workgraphs", "\"Tier 1.0\""), ("gpu.dx.binding", "\"Tier 3\""), ("gpu.dx.heap", "\"Tier 2\""), ("gpu.dx.tiled", "\"Tier 4\""),
            ("gpu.dx.waves", "\"32 lanes\""), ("gpu.dx.passes", "\"Tier 0\""), ("gpu.dx.address", "\"40 per resource, 40 per process\""), ("gpu.dx.uma", "false"), ("gpu.dx.barriers", "true"),
        })
            if (Got(s, f) != want) yield return $"DirectX 12: {f} read as {Got(s, f)}, not {want}";
        // A first DirectX 12 card on an old Windows: what it can't ask is said, not left out.
        var old = new FactSheet("gpu", "", "");
        none[0] = [0, 1, 0, 1, 2, 0, 0, 0, 0, 40, 0, 0, 0, 0, 1];
        Fill12(old, new Caps12(0xB100, 0x51, 1, none, null, null, null, null, null, null, null));
        if (Got(old, "gpu.api.directx") != "\"12 (11_1)\"" || Got(old, "gpu.dx.model") != "\"5.1\"" || old.Has("gpu.dx.mesh") || old.Has("gpu.api.raytracing")) yield return "DirectX 12 on an old Windows was read wrong";
        foreach (string f in GpuApis.FieldsOf("d3d12").Where(f => !s.Facts.ContainsKey(f) || !old.Facts.ContainsKey(f))) yield return $"DirectX 12 left out {f}";

        var e = new FactSheet("gpu", "", "");
        Fill11(e, 0xA000, 4, [0, 0], [0], [1], null, null, null, null, null, null);
        if (Got(e, "gpu.api.directx") != "\"10 (10_0)\"" || Got(e, "gpu.api.directcompute") != "\"4.0\"") yield return "a DirectX 10 card was read wrong";
        foreach (string f in GpuApis.FieldsOf("d3d11").Where(f => !e.Facts.ContainsKey(f))) yield return $"DirectX 11 left out {f}";

        var caps = new byte[Caps9Size];
        void Set(int at, uint v) => BitConverter.TryWriteBytes(caps.AsSpan(at), v);
        Set(88, 16384); Set(92, 16384); Set(108, 16); Set(196, 0xFFFE0300); Set(204, 0xFFFF0300); Set(240, 4); Set(136, 0x1FF);
        var n = new FactSheet("gpu", "", "");
        Fill9(n, caps);
        if (Got(n, "gpu.dx.9.shaders") != "\"Pixel 3.0, vertex 3.0\"") yield return $"DirectX 9's shaders read as {Got(n, "gpu.dx.9.shaders")}";
        if (n.Facts["gpu.dx.9.limits"].ToString() != "16384 × 16384 textures, 16x anisotropic filtering, 4 render targets") yield return $"DirectX 9's limits read as {n.Facts["gpu.dx.9.limits"]}";
        if (MlWords(0x5200) != "5.2" || MlWords(0) != "1.0") yield return "DirectML's level read wrong";
    }
}
