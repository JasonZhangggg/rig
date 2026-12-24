// What a graphics card offers for computing through OpenCL and NVIDIA's CUDA, and its OpenGL version: GPU-Z's OpenCL and
// CUDA pages and its OpenGL tick. Asked in a worker process (GpuApis.cs).
//
// Numbers: OpenCL's are Khronos' cl.h and cl_ext.h (OpenCL-Headers, Apache-2.0). CUDA's are the CUdevice_attribute
// numbers NVIDIA documents for cuDeviceGetAttribute. Asking CUDA about a device starts no CUDA program on it. OpenGL has
// no list of cards: Windows gives a program one, so its answer is about whichever that was.

using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

namespace Rig.Helper;

static unsafe class GpuCompute
{
    static string N(double v) => v.ToString("N0", CultureInfo.InvariantCulture);
    static double Mb(ulong bytes) => bytes / 1048576.0;

    // ----- OpenCL -----

    public static void OpenCl(ApiOut say, bool warp)
    {
        var lib = GpuApis.Library("OpenCL.dll");
        if (lib == IntPtr.Zero) { say.None(No.Driver, "OpenCL isn't on this PC. The card maker's driver brings it"); return; }
        var platforms = (delegate* unmanaged<uint, IntPtr*, uint*, int>)GpuApis.Export(lib, "clGetPlatformIDs");
        var about = (delegate* unmanaged<IntPtr, uint, nuint, void*, nuint*, int>)GpuApis.Export(lib, "clGetPlatformInfo");
        var devices = (delegate* unmanaged<IntPtr, ulong, uint, IntPtr*, uint*, int>)GpuApis.Export(lib, "clGetDeviceIDs");
        var info = (delegate* unmanaged<IntPtr, uint, nuint, void*, nuint*, int>)GpuApis.Export(lib, "clGetDeviceInfo");
        if (platforms == null || about == null || devices == null || info == null) { say.None(No.Failed, "This PC's OpenCL is broken"); return; }
        var found = new IntPtr[16];
        uint count = 0;
        fixed (IntPtr* p = found) if (platforms(16, p, &count) != 0 || count == 0) { say.None(No.Driver, "No graphics driver on this PC has OpenCL"); return; }

        static byte[]? Ask(delegate* unmanaged<IntPtr, uint, nuint, void*, nuint*, int> fn, IntPtr of, uint what)
        {
            nuint size = 0;
            if (fn(of, what, 0, null, &size) != 0 || size == 0 || size > 1 << 20) return null;
            var b = new byte[size];
            fixed (byte* p = b) return fn(of, what, size, p, null) == 0 ? b : null;
        }
        // Microsoft's OpenCL over DirectX lists the same cards again, so the makers' own go first and win.
        var all = found.Take((int)Math.Min(count, 16)).Select(p => (Id: p, Of: new Func<uint, byte[]?>(w => Ask(about, p, w)))).OrderBy(p => Text(p.Of(0x902)).Contains("OpenCLOn12", StringComparison.Ordinal));
        foreach (var (id, of) in all)
        {
            var got = new IntPtr[16];
            uint n = 0;
            // CL_DEVICE_TYPE_GPU only: some platforms list the processor.
            fixed (IntPtr* p = got) if (devices(id, 4, 16, p, &n) != 0) continue;
            foreach (var d in got.Take((int)Math.Min(n, 16)))
            {
                byte[]? Of(uint what) => Ask(info, d, what);
                var s = new FactSheet("gpu", "", "");
                FillCl(s, of, Of);
                var card = ClCard(Of);
                if ((card.Vendor == 0x1414) == warp) say.Card(card, s);
            }
        }
    }

    static string Text(byte[]? b) => b == null ? "" : Encoding.UTF8.GetString(b).TrimEnd('\0').Trim();
    static ulong? Whole(byte[]? b) => b?.Length switch { 4 => BitConverter.ToUInt32(b), 8 => BitConverter.ToUInt64(b), _ => null };

    /// Which card it is: its PCI place by Khronos' extension, NVIDIA's or AMD's own, else its maker's PCI id and name.
    static ApiCard ClCard(Func<uint, byte[]?> of)
    {
        PciSpot? at = null;
        if (of(0x410F) is { Length: 16 } k) at = new PciSpot(BitConverter.ToUInt32(k, 4), BitConverter.ToUInt32(k, 8), BitConverter.ToUInt32(k, 12));
        else if (Whole(of(0x4008)) is ulong bus && Whole(of(0x4009)) is ulong slot) at = new PciSpot((uint)bus, (uint)slot >> 3, (uint)slot & 7);
        // cl_device_topology_amd: a kind (1 is PCIe), then 17 bytes of nothing, bus, device, function.
        else if (of(0x4037) is { Length: 24 } t && BitConverter.ToUInt32(t, 0) == 1) at = new PciSpot(t[21], t[22], t[23]);
        // AMD's name for a device is its chip's ("gfx1030"); the card's is asked separately.
        string name = Text(of(0x4038)) is { Length: > 0 } board ? board : Text(of(0x102B));
        return new ApiCard(name, (uint)(Whole(of(0x1001)) ?? 0) is <= 0xFFFF and var vendor ? vendor : 0, 0, at);
    }

    public static void FillCl(FactSheet s, Func<uint, byte[]?> platform, Func<uint, byte[]?> of)
    {
        string? T(uint what) => Text(of(what)) is { Length: > 0 } t ? t : null;
        ulong? W(uint what) => Whole(of(what));
        static string? Version(string? v) => v != null && v.StartsWith("OpenCL ", StringComparison.Ordinal) && v.Length > 9 ? v[7..].Split(' ')[0] : null;

        s.Put("gpu.api.opencl", Version(T(0x102F)));
        s.Put("gpu.cl.platform", Text(platform(0x902)) is { Length: > 0 } p ? $"{p} by {Text(platform(0x903))}, {Text(platform(0x901))}, {(Text(platform(0x900)) == "FULL_PROFILE" ? "full" : "embedded")} profile" : null);
        s.Put("gpu.cl.version", T(0x102F));
        // OpenCL 3.0 lists every version of its language it takes; before that there's one line.
        s.Put("gpu.cl.c", of(0x1066) is { Length: >= 68 } all && all.Length % 68 == 0
            ? string.Join(", ", Enumerable.Range(0, all.Length / 68).Select(i => BitConverter.ToUInt32(all, i * 68)).Order().Select(v => $"{v >> 22}.{v >> 12 & 0x3FF}").Distinct())
            : T(0x103D)?.Replace("OpenCL C ", ""));
        s.Put("gpu.cl.driver", T(0x102D));
        s.Put("gpu.cl.units", W(0x1002) is > 0 and <= 100_000 and var units ? (long)units : null);
        if (W(0x100C) is > 0 and <= 10_000 and var clock) s.Put("gpu.cl.clock", (long)clock); else s.Why("gpu.cl.clock", No.Unsupported);
        // The most work items along each side, as 64-bit numbers.
        s.Put("gpu.cl.group", W(0x1004) is ulong group && of(0x1005) is { Length: >= 24 } sides ? $"{N(group)} items, up to {string.Join(" × ", Enumerable.Range(0, 3).Select(i => N(BitConverter.ToUInt64(sides, i * 8))))}" : null);
        s.Put("gpu.cl.memory", W(0x101F) is > 0 and var global ? Mb(global) : null);
        s.Put("gpu.cl.alloc", W(0x1010) is > 0 and var most ? Mb(most) : null);
        s.Put("gpu.cl.local", W(0x1023) is > 0 and var local ? $"{N(local / 1024.0)} KB{(W(0x1022) == 1 ? ", its own" : ", in the main memory")}" : null);
        // AMD's constant memory is as large as an allocation, so it's in KB or MB as fits.
        s.Put("gpu.cl.constant", W(0x1020) is > 0 and var constant ? Mb(constant) : null);
        if (W(0x101E) is > 0 and var cache) s.Put("gpu.cl.cache", $"{N(cache / 1024.0)} KB, {W(0x101D)} byte lines"); else s.Why("gpu.cl.cache", No.Unsupported, "None reported");
        if (W(0x1016) == 1) s.Put("gpu.cl.images", $"2D up to {W(0x1011)} × {W(0x1012)}, 3D up to {W(0x1013)} × {W(0x1014)} × {W(0x1015)}, {W(0x100E)} read and {W(0x100F)} written at once");
        else s.Why("gpu.cl.images", No.Unsupported, "Not supported");
        var fp = new[] { ("Half", 0x1033u), ("Single", 0x101Bu), ("Double", 0x1032u) }.Select(x => new object?[] { x.Item1, W(x.Item2) is > 0 and var v ? Precision((uint)v) : "Not supported" });
        s.Table("gpu.cl.precision", ["Precision", "What it does"], fp);
        s.Table("gpu.cl.vectors", ["Type", "Preferred", "Native"], new[] { ("char", 0x1006u, 0x1036u), ("short", 0x1007u, 0x1037u), ("int", 0x1008u, 0x1038u), ("long", 0x1009u, 0x1039u), ("half", 0x1034u, 0x103Cu), ("float", 0x100Au, 0x103Au), ("double", 0x100Bu, 0x103Bu) }
            .Select(x => new object?[] { x.Item1, (double?)W(x.Item2), (double?)W(x.Item3) }));
        s.Put("gpu.cl.queue", W(0x102A) is ulong q ? string.Join(", ", new[] { (q & 1) != 0 ? "Out of order" : "In order only", (q & 2) != 0 ? "profiling" : null }.Where(x => x != null)) : null);
        s.Put("gpu.cl.ecc", W(0x1024) is ulong ecc ? ecc != 0 : null);
        s.Put("gpu.cl.unified", W(0x1035) is ulong u ? u != 0 : null, No.Unsupported);
        s.Put("gpu.cl.endian", W(0x1026) is ulong little ? little != 0 ? "Little endian" : "Big endian" : null);
        s.Put("gpu.cl.extensions", T(0x1030)?.Split(' ', StringSplitOptions.RemoveEmptyEntries).Order(StringComparer.Ordinal).ToList());
    }
    static string Precision(uint v) =>
        string.Join(", ", new[] { "Denormals", "infinity and NaN", "round to nearest", "round to zero", "round to infinity", "FMA", "done in software", "exact divide and square root" }.Where((_, i) => (v >> i & 1) != 0));

    // ----- CUDA -----

    public static void Cuda(ApiOut say, bool warp)
    {
        var lib = GpuApis.Library("nvcuda.dll");
        if (lib == IntPtr.Zero) { say.None(No.Driver, "NVIDIA's driver brings CUDA, and it isn't on this PC"); return; }
        var init = (delegate* unmanaged<uint, int>)GpuApis.Export(lib, "cuInit");
        var version = (delegate* unmanaged<int*, int>)GpuApis.Export(lib, "cuDriverGetVersion");
        var count = (delegate* unmanaged<int*, int>)GpuApis.Export(lib, "cuDeviceGetCount");
        var get = (delegate* unmanaged<int*, int, int>)GpuApis.Export(lib, "cuDeviceGet");
        var named = (delegate* unmanaged<byte*, int, int, int>)GpuApis.Export(lib, "cuDeviceGetName");
        var total = (delegate* unmanaged<nuint*, int, int>)GpuApis.Export(lib, "cuDeviceTotalMem_v2");
        var attribute = (delegate* unmanaged<int*, int, int, int>)GpuApis.Export(lib, "cuDeviceGetAttribute");
        if (init == null || version == null || count == null || get == null || named == null || total == null || attribute == null) { say.None(No.Driver, "This NVIDIA driver is too old for Rig to ask about CUDA"); return; }
        // 100 is CUDA's "no device".
        int ok = init(0);
        if (ok != 0) { say.None(ok == 100 ? No.Unsupported : No.Failed, ok == 100 ? "Not supported" : $"CUDA didn't start (error {ok})"); return; }
        int driver = 0, n = 0;
        version(&driver);
        count(&n);
        var name = stackalloc byte[256];
        for (int i = 0; i < Math.Min(n, 16); i++)
        {
            int dev;
            if (get(&dev, i) != 0) continue;
            new Span<byte>(name, 256).Clear();
            named(name, 256, dev);
            nuint bytes = 0;
            total(&bytes, dev);
            var values = new int?[92];
            for (int a = 1; a < values.Length; a++)
            {
                int v = 0;
                if (attribute(&v, a, dev) == 0) values[a] = v;
            }
            var s = new FactSheet("gpu", "", "");
            FillCuda(s, driver, bytes, values);
            say.Card(new ApiCard(Marshal.PtrToStringUTF8((IntPtr)name) ?? "", DisplayCard.Nvidia, 0, values[33] is int bus and >= 0 && values[34] is int at and >= 0 ? new PciSpot((uint)bus, (uint)at, 0) : null), s);
        }
    }

    public static void FillCuda(FactSheet s, int driver, ulong bytes, int?[] v)
    {
        double? Of(int a, double by = 1) => v[a] is > 0 and var x ? x / by : null;
        static string? Yes(int? x) => x is int y ? y != 0 ? "yes" : "no" : null;
        string? Sides(params int[] a) => a.All(i => v[i] is > 0) ? string.Join(" × ", a.Select(i => N(v[i]!.Value))) : null;
        s.Put("gpu.api.cuda", v[75] is int major and > 0 && v[76] is int minor ? $"{major}.{minor}" : null);
        s.Put("gpu.cuda.capability", v[75] is int ma and > 0 && v[76] is int mi ? $"{ma}.{mi}" : null);
        s.Put("gpu.cuda.driver", driver >= 1000 ? $"{driver / 1000}.{driver / 10 % 100}" : null);
        s.Put("gpu.cuda.units", Of(16));
        s.Put("gpu.cuda.clock", Of(13, 1000));
        s.Put("gpu.cuda.memclock", Of(36, 1000));
        s.Put("gpu.cuda.buswidth", v[37] is > 0 and var bits ? $"{bits} bit" : null);
        s.Put("gpu.cuda.memory", bytes > 0 ? Mb(bytes) : null);
        s.Put("gpu.cuda.l2", Of(38, 1048576));
        s.Put("gpu.cuda.threads", v[1] is > 0 and var threads ? $"{N(threads)} per block, {(v[39] is > 0 and var per ? N(per) : "?")} per multiprocessor, {v[10]} per warp" : null);
        s.Put("gpu.cuda.block", Sides(2, 3, 4));
        s.Put("gpu.cuda.grid", Sides(5, 6, 7));
        s.Put("gpu.cuda.shared", v[8] is > 0 and var shared ? $"{N(shared / 1024.0)} KB per block" + (v[81] is > 0 and var each ? $", {N(each / 1024.0)} KB per multiprocessor" : "") : null);
        s.Put("gpu.cuda.constant", Of(9, 1048576));
        s.Put("gpu.cuda.registers", v[12] is > 0 and var regs ? $"{N(regs)} per block" + (v[82] is > 0 and var file ? $", {N(file)} per multiprocessor" : "") : null);
        s.Put("gpu.cuda.ratio", v[87] is > 0 and var ratio ? $"{ratio}:1" : null);
        s.Put("gpu.cuda.engines", v[40] is >= 0 and var engines ? $"{engines}" : null);
        s.Put("gpu.cuda.concurrent", v[31] is int many ? many != 0 : null);
        s.Put("gpu.cuda.ecc", v[32] is int ecc ? ecc != 0 : null);
        s.Put("gpu.cuda.model", v[35] is int tcc ? tcc != 0 ? "TCC, for computing only" : "WDDM, Windows' usual" : null);
        s.Put("gpu.cuda.unified", v[41] is int one ? one != 0 : null);
        s.Put("gpu.cuda.managed", v[83] is int managed ? managed != 0 : null);
        s.Put("gpu.cuda.preemption", v[90] is int preempt ? preempt != 0 : null);
        s.Put("gpu.cuda.timeout", v[17] is int timeout ? timeout != 0 : null);
        s.Put("gpu.cuda.mode", v[20] switch { 0 => "Default, shared by programs", 1 => "One thread at a time", 2 => "No programs allowed", 3 => "One program at a time", _ => null });
        s.Put("gpu.cuda.pci", v[33] is int bus && v[34] is int dev && v[50] is int domain ? $"Bus {bus}, device {dev}, domain {domain}" : null);
        s.Put("gpu.cuda.multi", v[84] is int board ? board != 0 : null);
        s.Table("gpu.cuda.more", ["Feature", "Support"], new (string, string?)[]
        {
            ("Maps the PC's memory", Yes(v[19])), ("Reads ordinary PC memory", Yes(v[88])), ("Uses managed memory along with the processor", Yes(v[89])), ("Native atomics with the PC", Yes(v[86])),
            ("Registered memory by the PC's own address", Yes(v[91])), ("Stream priorities", Yes(v[78])), ("L1 cache for global memory", Yes(v[79])), ("L1 cache for local memory", Yes(v[80])), ("Built into the processor's chip", Yes(v[18])),
        }.Where(x => x.Item2 != null).Select(x => new object?[] { x.Item1, char.ToUpperInvariant(x.Item2![0]) + x.Item2[1..] }));
        s.Table("gpu.cuda.textures", ["Texture or surface", "Largest"], new (string, string?)[]
        {
            ("1D texture", Sides(21)), ("1D mipmapped texture", Sides(77)), ("1D texture over memory", Sides(69)), ("1D layered texture", Sides(42, 43)),
            ("2D texture", Sides(22, 23)), ("2D mipmapped texture", Sides(73, 74)), ("2D texture over memory", Sides(70, 71)), ("2D gather texture", Sides(45, 46)), ("2D layered texture", Sides(27, 28, 29)),
            ("3D texture", Sides(24, 25, 26)), ("3D texture, other shape", Sides(47, 48, 49)), ("Cube texture", Sides(52)), ("Layered cube texture", Sides(53, 54)),
            ("1D surface", Sides(55)), ("1D layered surface", Sides(61, 62)), ("2D surface", Sides(56, 57)), ("2D layered surface", Sides(63, 64, 65)), ("3D surface", Sides(58, 59, 60)), ("Cube surface", Sides(66)), ("Layered cube surface", Sides(67, 68)),
        }.Where(x => x.Item2 != null).Select(x => new object?[] { x.Item1, x.Item2 }));
    }

    // ----- OpenGL -----

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowExW(uint ex, string cls, string name, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr window);
    [DllImport("gdi32.dll")] static extern int ChoosePixelFormat(IntPtr dc, byte* format);
    [DllImport("gdi32.dll")] static extern bool SetPixelFormat(IntPtr dc, int format, byte* described);
    [DllImport("opengl32.dll", SetLastError = true), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern IntPtr wglCreateContext(IntPtr dc);
    [DllImport("opengl32.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern bool wglMakeCurrent(IntPtr dc, IntPtr context);
    [DllImport("opengl32.dll", CharSet = CharSet.Ansi), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern IntPtr wglGetProcAddress(string name);
    [DllImport("opengl32.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern IntPtr glGetString(uint what);
    [DllImport("opengl32.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern void glGetIntegerv(uint what, int* to);

    public static void OpenGl(ApiOut say, bool warp)
    {
        // opengl32.dll first: without it in, GDI picks a pixel format that OpenGL then refuses.
        if (GpuApis.Library("opengl32.dll") == IntPtr.Zero) { say.None(No.Unsupported, "This Windows has no OpenGL"); return; }
        // OpenGL starts only on a window: a hidden one, gone with this process.
        var window = CreateWindowExW(0, "STATIC", "", 0, 0, 0, 16, 16, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        var dc = GetDC(window);
        // PIXELFORMATDESCRIPTOR: its size, version 1, draws OpenGL to a window with two buffers, 32-bit colour, 24-bit depth.
        var format = stackalloc byte[40];
        new Span<byte>(format, 40).Clear();
        *(ushort*)format = 40;
        *(ushort*)(format + 2) = 1;
        *(uint*)(format + 4) = 0x25;
        format[9] = 32;
        format[23] = 24;
        int pixel = window == IntPtr.Zero || dc == IntPtr.Zero ? 0 : ChoosePixelFormat(dc, format);
        IntPtr context = IntPtr.Zero;
        if (pixel == 0 || !SetPixelFormat(dc, pixel, format) || (context = wglCreateContext(dc)) == IntPtr.Zero || !wglMakeCurrent(dc, context)) { say.None(No.Failed, $"OpenGL didn't start (Windows error {Marshal.GetLastWin32Error()})"); return; }
        static string Said(uint what) => Marshal.PtrToStringUTF8(glGetString(what)) ?? "";
        string vendor = Said(0x1F00), renderer = Said(0x1F01), version = Said(0x1F02), shaders = Said(0x8B8C);
        // Windows' own OpenGL 1.1 answers for every card whose driver brings none.
        if (vendor.StartsWith("Microsoft", StringComparison.OrdinalIgnoreCase) && renderer.StartsWith("GDI", StringComparison.OrdinalIgnoreCase)) { say.None(No.Driver, "Only Windows' own OpenGL 1.1 is here. The card maker's driver brings the card's"); return; }
        int Number(uint what) { int v = 0; glGetIntegerv(what, &v); return v; }
        var extensions = new List<string>();
        var one = (delegate* unmanaged<uint, uint, IntPtr>)wglGetProcAddress("glGetStringi");
        // GL_NUM_EXTENSIONS, from OpenGL 3.0; one long line before that.
        if (one != null) for (uint i = 0; i < Math.Clamp(Number(0x821D), 0, 2000); i++) if (Marshal.PtrToStringUTF8(one(0x1F03, i)) is { Length: > 0 } x) extensions.Add(x);
        if (extensions.Count == 0) extensions = Said(0x1F03).Split(' ', StringSplitOptions.RemoveEmptyEntries).ToList();
        var s = new FactSheet("gpu", "", "");
        // GL_MAX_TEXTURE_SIZE, GL_MAX_SAMPLES, GL_MAX_TEXTURE_IMAGE_UNITS, GL_MAX_DRAW_BUFFERS.
        FillGl(s, vendor, renderer, version, shaders, Number(0x0D33), Number(0x8D57), Number(0x8872), Number(0x8824), extensions);
        say.Card(new ApiCard(renderer, GlVendor(vendor + " " + renderer)), s);
    }

    /// The maker's PCI id from OpenGL's words. AMD's driver still signs as ATI.
    static uint GlVendor(string words) =>
        words.Contains("NVIDIA", StringComparison.OrdinalIgnoreCase) ? DisplayCard.Nvidia
        : words.Contains("ATI Tech", StringComparison.OrdinalIgnoreCase) || words.Contains("AMD", StringComparison.Ordinal) || words.Contains("Radeon", StringComparison.OrdinalIgnoreCase) ? 0x1002u
        : words.Contains("Intel", StringComparison.OrdinalIgnoreCase) ? 0x8086u : 0;

    static string? GlVersion(string said) => System.Text.RegularExpressions.Regex.Match(said, @"^(\d\.\d)") is { Success: true } m ? m.Groups[1].Value : null;

    static void FillGl(FactSheet s, string vendor, string renderer, string version, string shaders, int texture, int samples, int units, int buffers, List<string> extensions)
    {
        s.Put("gpu.api.opengl", GlVersion(version));
        s.Put("gpu.gl.version", version);
        if (shaders.Length > 0) s.Put("gpu.gl.shaders", shaders); else s.Why("gpu.gl.shaders", No.Unsupported, "Comes with OpenGL 2.0");
        s.Put("gpu.gl.vendor", vendor);
        s.Put("gpu.gl.renderer", renderer);
        s.Put("gpu.gl.limits", texture is > 0 and <= 1 << 20 ? $"{texture} × {texture} textures" + (samples is > 0 and <= 64 ? $", {samples}x multisampling" : "") + (units is > 0 and <= 4096 ? $", {units} textures at once" : "") + (buffers is > 0 and <= 64 ? $", {buffers} draw buffers" : "") : null);
        s.Put("gpu.gl.extensions", extensions.Order(StringComparer.Ordinal).ToList());
    }

    // ----- Self-test -----

    public static IEnumerable<string> SelfChecks()
    {
        static string Got(FactSheet s, string f) => s.Facts.TryGetValue(f, out var v) ? v.ToString() : "nothing";
        static byte[] U(uint v) => BitConverter.GetBytes(v);
        static byte[] L(params ulong[] v) => v.SelectMany(BitConverter.GetBytes).ToArray();
        static byte[] T(string v) => Encoding.UTF8.GetBytes(v + "\0");
        // An RTX 3070 as NVIDIA's OpenCL describes it.
        var cl = new Dictionary<uint, byte[]>
        {
            [0x1001] = U(0x10DE), [0x102B] = T("NVIDIA GeForce RTX 3070"), [0x102F] = T("OpenCL 3.0 CUDA"), [0x103D] = T("OpenCL C 1.2 "), [0x102D] = T("621.47"), [0x1002] = U(46), [0x100C] = U(1725),
            [0x1004] = L(1024), [0x1005] = L(1024, 1024, 64), [0x101F] = L(8589410304), [0x1010] = L(2147352576), [0x1023] = L(49152), [0x1022] = U(1), [0x1020] = L(65536), [0x101E] = L(1318912), [0x101D] = U(128),
            [0x1016] = U(1), [0x1011] = L(32768), [0x1012] = L(32768), [0x1013] = L(16384), [0x1014] = L(16384), [0x1015] = L(16384), [0x100E] = U(256), [0x100F] = U(32), [0x101B] = L(0xBF), [0x1032] = L(0x3F),
            [0x102A] = L(3), [0x1024] = U(0), [0x1035] = U(0), [0x1026] = U(1), [0x1030] = T("cl_khr_fp64 cl_khr_byte_addressable_store"), [0x4008] = U(1), [0x4009] = U(0),
        };
        var s = new FactSheet("gpu", "", "");
        FillCl(s, w => T(w switch { 0x900 => "FULL_PROFILE", 0x901 => "OpenCL 3.0 CUDA 13.0.89", 0x902 => "NVIDIA CUDA", _ => "NVIDIA Corporation" }), cl.GetValueOrDefault);
        foreach (var (f, want) in new[]
        {
            ("gpu.api.opencl", "3.0"), ("gpu.cl.c", "1.2"), ("gpu.cl.units", "46"), ("gpu.cl.group", "1,024 items, up to 1,024 × 1,024 × 64"), ("gpu.cl.local", "48 KB, its own"), ("gpu.cl.cache", "1,288 KB, 128 byte lines"),
            ("gpu.cl.platform", "NVIDIA CUDA by NVIDIA Corporation, OpenCL 3.0 CUDA 13.0.89, full profile"), ("gpu.cl.queue", "Out of order, profiling"),
        })
            if (Got(s, f) != want) yield return $"OpenCL: {f} read as {Got(s, f)}, not {want}";
        if (ClCard(cl.GetValueOrDefault) is not { Vendor: 0x10DE, At: PciSpot { Bus: 1, Device: 0, Function: 0 } }) yield return "OpenCL's card wasn't placed on the PCI bus";
        var topology = new byte[24];
        (topology[0], topology[21]) = (1, 3);
        if (ClCard(w => w switch { 0x4037 => topology, 0x1001 => U(0x1002), 0x4038 => T("AMD Radeon RX 7900 XTX"), _ => null }) is not { Name: "AMD Radeon RX 7900 XTX", At: PciSpot { Bus: 3 } }) yield return "AMD's OpenCL card wasn't placed on the PCI bus";
        foreach (string f in GpuApis.FieldsOf("opencl").Where(f => !s.Facts.ContainsKey(f))) yield return $"OpenCL left out {f}";

        var v = new int?[92];
        foreach (var (a, x) in new[] { (75, 8), (76, 6), (16, 46), (13, 1725000), (36, 7001000), (37, 256), (38, 4194304), (1, 1024), (39, 2048), (10, 32), (2, 1024), (3, 1024), (4, 64), (8, 49152), (81, 101376), (9, 65536), (12, 65536), (82, 65536), (87, 64), (40, 2), (35, 0), (33, 1), (34, 0), (50, 0), (20, 0), (22, 32768), (23, 32768) }) v[a] = x;
        var c = new FactSheet("gpu", "", "");
        FillCuda(c, 13000, 8589410304, v);
        foreach (var (f, want) in new[] { ("gpu.api.cuda", "8.6"), ("gpu.cuda.driver", "13.0"), ("gpu.cuda.clock", "1725"), ("gpu.cuda.block", "1,024 × 1,024 × 64"), ("gpu.cuda.shared", "48 KB per block, 99 KB per multiprocessor"), ("gpu.cuda.ratio", "64:1"), ("gpu.cuda.pci", "Bus 1, device 0, domain 0"), ("gpu.cuda.l2", "4") })
            if (Got(c, f) != want) yield return $"CUDA: {f} read as {Got(c, f)}, not {want}";
        foreach (string f in GpuApis.FieldsOf("cuda").Where(f => !c.Facts.ContainsKey(f))) yield return $"CUDA left out {f}";

        var g = new FactSheet("gpu", "", "");
        FillGl(g, "NVIDIA Corporation", "NVIDIA GeForce RTX 3070/PCIe/SSE2", "4.6.0 NVIDIA 621.47", "4.60 NVIDIA", 32768, 32, 32, 8, ["GL_ARB_x"]);
        if (Got(g, "gpu.api.opengl") != "4.6" || Got(g, "gpu.gl.limits") != "32768 × 32768 textures, 32x multisampling, 32 textures at once, 8 draw buffers") yield return "OpenGL read wrong";
        if (GlVendor("ATI Technologies Inc. AMD Radeon RX 7900 XTX") != 0x1002 || GlVendor("Intel Intel(R) UHD Graphics 630") != 0x8086 || GlVendor("Mesa llvmpipe") != 0) yield return "OpenGL's maker was read wrong";
        foreach (string f in GpuApis.FieldsOf("opengl").Where(f => !g.Facts.ContainsKey(f))) yield return $"OpenGL left out {f}";
    }
}
