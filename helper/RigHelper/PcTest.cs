// "Test my PC": Rig's own drive speed test and load test (packages/core/src/pcTest.ts reads what they find).
//
// The drive test writes one file of random bytes to the root of the drive it tests, reads it back, then reads and writes
// 4 KB blocks at random places in it, and deletes it: the file is opened delete-on-close, so Windows removes it even if
// the helper stops part way. Reads and writes skip Windows' cache (FILE_FLAG_NO_BUFFERING), the way drive benchmarks
// measure, and the big ones keep 8 requests in flight, so a fast NVMe drive gets close to its rated speed.
//
// The load test keeps every processor thread busy with a loop of vector math, at below-normal priority so the person's
// own apps still come first, and keeps the graphics chip busy with a Direct3D 11 compute shader (GpuLoad below): built
// into Windows, so nothing is downloaded, and it runs without a window. Each batch of work is sized to take a few
// milliseconds, far under the two seconds after which Windows resets a graphics driver that seems stuck.
//
// Both run on threads of their own, since the helper answers one request at a time: `test.start` answers at once, and
// `test.state` says how it's going while the app keeps reading the sensors. A load test stops when its time is up, when
// the app asks (`test.stop`), or when the app stops asking how it's going for 30 seconds. Nothing on the PC changes.

using System.Buffers;
using System.Diagnostics;
using System.Numerics;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using Microsoft.Win32.SafeHandles;

namespace Rig.Helper;

public static class PcTest
{
    public const int MinMb = 16, MaxMb = 4096;
    public const int MaxSeconds = 600;
    /// Free space a drive keeps on top of the test's file.
    const long SpareBytes = 2L << 30;
    /// A load test with nobody asking how it's going stops after this.
    static readonly TimeSpan Unwatched = TimeSpan.FromSeconds(30);
    /// How long each random 4 KB step runs.
    public static double RandomSeconds = 4;
    /// The self-test lets the graphics load fall back to Windows' software renderer, as CI's runner has no graphics chip.
    public static bool TestOnlySoftwareGpu;

    sealed class Run
    {
        public required string Kind;
        public volatile string Phase = "";
        public double Progress;
        public bool Running = true;
        public bool Stopped;
        public string? Error;
        public string? Gpu, GpuError;
        public int Threads;
        public long GpuBatches;
        public string? Drive;
        public int Mb;
        public double? SeqWrite, SeqRead, RndRead, RndWrite;
        public readonly CancellationTokenSource Cts = new();
        public long AskedAt = Environment.TickCount64;
    }

    static readonly object gate = new();
    static Run? run;

    /// Whether a test is running now.
    public static bool Busy { get { lock (gate) return run is { Running: true }; } }

    public static JsonObject Start(JsonNode? p)
    {
        lock (gate)
        {
            if (run is { Running: true }) return Shape(run, "A test is already running. Stop it first, or wait for it to finish.");
            string kind = p?["kind"]?.GetValue<string>() ?? "";
            try
            {
                run = kind switch
                {
                    "disk" => StartDisk(p!),
                    "load" => StartLoad(p!),
                    _ => throw new RigException("Rig's helper only runs a drive test or a load test."),
                };
            }
            catch (RigException e) { return new JsonObject { ["running"] = false, ["error"] = e.Message }; }
            return Shape(run);
        }
    }

    public static JsonObject State()
    {
        lock (gate)
        {
            if (run == null) return new JsonObject { ["running"] = false };
            run.AskedAt = Environment.TickCount64;
            return Shape(run);
        }
    }

    public static JsonObject Stop()
    {
        lock (gate)
        {
            if (run == null) return new JsonObject { ["running"] = false };
            if (run.Running) { run.Stopped = true; run.Cts.Cancel(); }
            return Shape(run);
        }
    }

    static JsonObject Shape(Run r, string? refused = null)
    {
        var o = new JsonObject { ["running"] = r.Running, ["kind"] = r.Kind, ["phase"] = r.Phase, ["progress"] = Math.Round(Math.Clamp(r.Progress, 0, 1), 3) };
        if (r.Kind == "load") o["threads"] = r.Threads;
        if (r.Gpu != null) o["gpu"] = r.Gpu;
        if (r.GpuError != null) o["gpuError"] = r.GpuError;
        if (r.Kind == "load" && r.GpuBatches > 0) o["gpuBatches"] = r.GpuBatches;
        if (r.Kind == "disk")
        {
            var d = new JsonObject { ["drive"] = r.Drive, ["mb"] = r.Mb };
            if (r.SeqWrite is double w) d["seqWrite"] = Math.Round(w, 1);
            if (r.SeqRead is double rd) d["seqRead"] = Math.Round(rd, 1);
            if (r.RndRead is double rr) d["rndRead"] = Math.Round(rr, 2);
            if (r.RndWrite is double rw) d["rndWrite"] = Math.Round(rw, 2);
            o["disk"] = d;
        }
        if (r.Stopped) o["stopped"] = true;
        if ((refused ?? r.Error) is string error) o["error"] = error;
        return o;
    }

    // ----- The drive test -----

    /// The drive a request names, checked: one letter, a drive Windows has ready on this PC (not a network or disc drive),
    /// with room for the file and some to spare.
    public static (string root, long bytes) CheckDisk(JsonNode p)
    {
        string letter = (p["drive"]?.GetValue<string>() ?? "").Trim().TrimEnd(':', '\\').ToUpperInvariant();
        if (letter.Length != 1 || letter[0] < 'A' || letter[0] > 'Z') throw new RigException("The test needs one drive letter, like C.");
        int mb = (int)Json.Num(p["mb"], 1024);
        if (mb < MinMb || mb > MaxMb) throw new RigException($"The test file must be {MinMb} MB to {MaxMb} MB.");
        var info = new DriveInfo(letter);
        if (!info.IsReady) throw new RigException($"{letter}: isn't ready, so Rig can't test it.");
        if (info.DriveType is not (DriveType.Fixed or DriveType.Removable)) throw new RigException($"{letter}: isn't a drive in or plugged into this PC, so Rig doesn't test it.");
        long bytes = (long)mb << 20;
        if (info.AvailableFreeSpace < bytes + SpareBytes)
            throw new RigException($"{letter}: needs {(bytes + SpareBytes) / (1L << 30) + 1} GB free for the test; it has {info.AvailableFreeSpace / (1L << 30)} GB.");
        return (info.RootDirectory.FullName, bytes);
    }

    static Run StartDisk(JsonNode p)
    {
        var (root, bytes) = CheckDisk(p);
        var r = new Run { Kind = "disk", Phase = "write", Drive = root[..1], Mb = (int)(bytes >> 20) };
        new Thread(() => DiskRun(r, root, bytes)) { IsBackground = true, Name = "Rig drive test" }.Start();
        return r;
    }

    const int Block = 1 << 20;
    const int Depth = 8;
    const int Small = 4096;
    /// FILE_FLAG_NO_BUFFERING: reads and writes go to the drive, not Windows' cache. .NET accepts it as a FileOptions value.
    const FileOptions NoBuffering = (FileOptions)0x20000000;

    static void DiskRun(Run r, string root, long bytes)
    {
        string path = Path.Combine(root, $"RigSpeedTest-{Guid.NewGuid():N}.tmp");
        var ct = r.Cts.Token;
        try
        {
            using var buf = new AlignedBuffer(Block * Depth);
            Random.Shared.NextBytes(buf.Memory.Span);
            using (var h = File.OpenHandle(path, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None, FileOptions.Asynchronous | FileOptions.DeleteOnClose | NoBuffering, bytes))
            {
                r.Phase = "write";
                r.SeqWrite = Sequential(h, buf, bytes, true, r, 0, 0.35, ct);
                r.Phase = "read";
                r.SeqRead = Sequential(h, buf, bytes, false, r, 0.35, 0.7, ct);
                r.Phase = "random-read";
                r.RndRead = Random4K(h, buf, bytes, false, r, 0.7, 0.85, ct);
                r.Phase = "random-write";
                r.RndWrite = Random4K(h, buf, bytes, true, r, 0.85, 1, ct);
            }
            r.Progress = 1;
        }
        catch (OperationCanceledException) { }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            r.Error = $"Rig couldn't write its test file on {root[..2]}: {e.Message}";
        }
        catch (Exception e) { r.Error = $"The drive test stopped: {e.Message}"; }
        finally
        {
            // Delete-on-close has already removed it; this is for a handle that never opened.
            try { if (File.Exists(path)) File.Delete(path); } catch { }
            lock (gate) r.Running = false;
        }
    }

    /// Writes or reads the whole file in 1 MB blocks with 8 in flight. MB/s, in drive makers' MB (10⁶ bytes).
    static double Sequential(SafeFileHandle h, AlignedBuffer buf, long bytes, bool write, Run r, double p0, double p1, CancellationToken ct)
    {
        long done = 0;
        var sw = Stopwatch.StartNew();
        async Task Worker(int w)
        {
            var slot = buf.Memory.Slice(w * Block, Block);
            for (long off = (long)w * Block; off < bytes; off += (long)Depth * Block)
            {
                ct.ThrowIfCancellationRequested();
                if (write) await RandomAccess.WriteAsync(h, (ReadOnlyMemory<byte>)slot, off, ct);
                else if (await RandomAccess.ReadAsync(h, slot, off, ct) != Block) throw new IOException("The test file came back short.");
                long d = Interlocked.Add(ref done, Block);
                r.Progress = p0 + (p1 - p0) * d / bytes;
            }
        }
        Task.WhenAll(Enumerable.Range(0, Depth).Select(Worker)).GetAwaiter().GetResult();
        return bytes / 1e6 / Math.Max(1e-6, sw.Elapsed.TotalSeconds);
    }

    /// 4 KB at a time at random places in the file, one at a time, for RandomSeconds. MB/s.
    static double Random4K(SafeFileHandle h, AlignedBuffer buf, long bytes, bool write, Run r, double p0, double p1, CancellationToken ct)
    {
        var slot = buf.Memory[..Small];
        long blocks = bytes / Small, n = 0;
        var sw = Stopwatch.StartNew();
        while (sw.Elapsed.TotalSeconds < RandomSeconds)
        {
            ct.ThrowIfCancellationRequested();
            long off = Random.Shared.NextInt64(blocks) * Small;
            if (write) RandomAccess.WriteAsync(h, (ReadOnlyMemory<byte>)slot, off, ct).AsTask().GetAwaiter().GetResult();
            else RandomAccess.ReadAsync(h, slot, off, ct).AsTask().GetAwaiter().GetResult();
            n++;
            if ((n & 255) == 0) r.Progress = p0 + (p1 - p0) * Math.Min(1, sw.Elapsed.TotalSeconds / RandomSeconds);
        }
        return n * (double)Small / 1e6 / Math.Max(1e-6, sw.Elapsed.TotalSeconds);
    }

    /// Memory on a 4 KB boundary, which reads and writes that skip Windows' cache need.
    sealed unsafe class AlignedBuffer : MemoryManager<byte>
    {
        readonly byte* ptr;
        readonly int length;
        public AlignedBuffer(int length) { this.length = length; ptr = (byte*)NativeMemory.AlignedAlloc((nuint)length, 4096); }
        public override Span<byte> GetSpan() => new(ptr, length);
        public override MemoryHandle Pin(int elementIndex = 0) => new(ptr + elementIndex);
        public override void Unpin() { }
        protected override void Dispose(bool disposing) => NativeMemory.AlignedFree(ptr);
    }

    // ----- The load test -----

    static Run StartLoad(JsonNode p)
    {
        bool cpu = p["cpu"] is JsonValue c && c.TryGetValue(out bool cb) && cb;
        bool gpu = p["gpu"] is JsonValue g && g.TryGetValue(out bool gb) && gb;
        if (!cpu && !gpu) throw new RigException("The load test needs the processor, the graphics chip or both.");
        int seconds = (int)Json.Num(p["seconds"], 0);
        if (seconds < 1 || seconds > MaxSeconds) throw new RigException($"The load test runs for 1 second to {MaxSeconds / 60} minutes.");
        var r = new Run { Kind = "load", Phase = "load", Threads = cpu ? Environment.ProcessorCount : 0 };
        new Thread(() => LoadRun(r, cpu, gpu, seconds)) { IsBackground = true, Name = "Rig load test" }.Start();
        return r;
    }

    static void LoadRun(Run r, bool cpu, bool gpu, int seconds)
    {
        var ct = r.Cts.Token;
        var threads = new List<Thread>();
        try
        {
            if (cpu)
            {
                for (int i = 0; i < r.Threads; i++)
                {
                    var t = new Thread(() => CpuWork(ct)) { IsBackground = true, Priority = ThreadPriority.BelowNormal, Name = "Rig load" };
                    t.Start();
                    threads.Add(t);
                }
            }
            if (gpu)
            {
                var t = new Thread(() =>
                {
                    try { GpuLoad.Run(ct, TestOnlySoftwareGpu, name => r.Gpu = name, () => Interlocked.Increment(ref r.GpuBatches)); }
                    catch (RigException e) { r.GpuError = e.Message; }
                    catch (Exception e) { r.GpuError = $"Rig couldn't put load on the graphics chip: {e.Message}"; }
                }) { IsBackground = true, Name = "Rig graphics load" };
                t.Start();
                threads.Add(t);
            }
            var sw = Stopwatch.StartNew();
            while (sw.Elapsed.TotalSeconds < seconds && !ct.IsCancellationRequested)
            {
                r.Progress = sw.Elapsed.TotalSeconds / seconds;
                if (Environment.TickCount64 - Interlocked.Read(ref r.AskedAt) > Unwatched.TotalMilliseconds) { r.Error = "Rig stopped the test: the app stopped following it."; break; }
                ct.WaitHandle.WaitOne(200);
            }
            if (!ct.IsCancellationRequested) r.Progress = 1;
        }
        finally
        {
            r.Cts.Cancel();
            foreach (var t in threads) t.Join(TimeSpan.FromSeconds(5));
            lock (gate) r.Running = false;
        }
    }

    static volatile float sink;

    /// Vector math with no memory to wait on: eight chains of multiply and add, so every core's vector units stay busy.
    static void CpuWork(CancellationToken ct)
    {
        var m = new Vector<float>(0.99999f);
        var a = new Vector<float>(0.00001f);
        Vector<float> v0 = Vector<float>.One, v1 = v0 * 0.5f, v2 = v0 * 0.25f, v3 = v0 * 0.75f, v4 = v0 * 0.1f, v5 = v0 * 0.2f, v6 = v0 * 0.3f, v7 = v0 * 0.4f;
        while (!ct.IsCancellationRequested)
        {
            for (int i = 0; i < 200_000; i++)
            {
                v0 = v0 * m + a; v1 = v1 * m + a; v2 = v2 * m + a; v3 = v3 * m + a;
                v4 = v4 * m + a; v5 = v5 * m + a; v6 = v6 * m + a; v7 = v7 * m + a;
            }
        }
        sink = (v0 + v1 + v2 + v3 + v4 + v5 + v6 + v7)[0];
    }

    // ----- Self-checks -----

    static JsonObject WaitDone(TimeSpan max)
    {
        var sw = Stopwatch.StartNew();
        JsonObject s = State();
        while (s["running"]?.GetValue<bool>() == true && sw.Elapsed < max) { Thread.Sleep(100); s = State(); }
        return s;
    }

    public static (JsonObject checks, List<string> problems) SelfTest()
    {
        var checks = new JsonObject();
        var problems = new List<string>();
        string Refused(JsonObject p) => Start(p)["error"]?.GetValue<string>() ?? "";
        if (Refused(new JsonObject { ["kind"] = "disk", ["drive"] = "CD" }) == "") problems.Add("the drive test took two letters");
        if (Refused(new JsonObject { ["kind"] = "disk", ["drive"] = "C", ["mb"] = 999_999 }) == "") problems.Add("the drive test took a huge file");
        if (Refused(new JsonObject { ["kind"] = "load", ["cpu"] = true, ["seconds"] = 3600 }) == "") problems.Add("the load test took an hour");
        if (Refused(new JsonObject { ["kind"] = "load", ["seconds"] = 5 }) == "") problems.Add("the load test ran with nothing to load");
        if (Refused(new JsonObject { ["kind"] = "format" }) == "") problems.Add("the helper ran a test it doesn't know");

        // A small drive test on the drive with the temp folder, start to finish, and its file gone after.
        string letter = Path.GetPathRoot(Path.GetTempPath())![..1];
        RandomSeconds = 1;
        var started = Start(new JsonObject { ["kind"] = "disk", ["drive"] = letter, ["mb"] = 64 });
        if (started["error"] != null) problems.Add($"the drive test didn't start: {started["error"]}");
        else
        {
            var done = WaitDone(TimeSpan.FromSeconds(90));
            checks["disk"] = done.DeepClone();
            var d = done["disk"];
            if (done["running"]?.GetValue<bool>() == true) problems.Add("the drive test took over 90 seconds");
            else if (done["error"] != null) problems.Add($"the drive test failed: {done["error"]}");
            else if (!(Json.Num(d?["seqWrite"], 0) > 0 && Json.Num(d?["seqRead"], 0) > 0 && Json.Num(d?["rndRead"], 0) > 0 && Json.Num(d?["rndWrite"], 0) > 0)) problems.Add("the drive test is missing a speed");
            if (Directory.GetFiles($"{letter}:\\", "RigSpeedTest-*.tmp").Length > 0) problems.Add("the drive test left its file behind");
        }
        RandomSeconds = 4;

        // A few seconds of load on every thread and the graphics chip (Windows' software renderer on CI), then one stopped early.
        TestOnlySoftwareGpu = true;
        var load = Start(new JsonObject { ["kind"] = "load", ["cpu"] = true, ["gpu"] = true, ["seconds"] = 3 });
        if (load["error"] != null) problems.Add($"the load test didn't start: {load["error"]}");
        else
        {
            if (Start(new JsonObject { ["kind"] = "load", ["cpu"] = true, ["seconds"] = 3 })["error"] == null) problems.Add("a second test started beside the first");
            var done = WaitDone(TimeSpan.FromSeconds(30));
            checks["load"] = done.DeepClone();
            if (done["running"]?.GetValue<bool>() == true) problems.Add("the 3-second load test was still running after 30 seconds");
            if ((int)Json.Num(done["threads"], 0) != Environment.ProcessorCount) problems.Add($"the load test used {done["threads"]} threads of {Environment.ProcessorCount}");
            if (done["gpuError"] != null) problems.Add($"the graphics load failed: {done["gpuError"]}");
            else if (Json.Num(done["gpuBatches"], 0) < 1) problems.Add("the graphics chip finished no work");
            if (done["progress"]?.GetValue<double>() < 1) problems.Add("the load test ended before its time");
        }
        var longer = Start(new JsonObject { ["kind"] = "load", ["cpu"] = true, ["seconds"] = 300 });
        if (longer["error"] == null)
        {
            Thread.Sleep(1000);
            var sw = Stopwatch.StartNew();
            Stop();
            var stopped = WaitDone(TimeSpan.FromSeconds(10));
            checks["stopped"] = stopped.DeepClone();
            if (stopped["running"]?.GetValue<bool>() == true) problems.Add("the load test didn't stop when asked");
            else if (stopped["stopped"]?.GetValue<bool>() != true) problems.Add("a stopped load test didn't say so");
            if (sw.Elapsed > TimeSpan.FromSeconds(6)) problems.Add($"stopping the load test took {sw.Elapsed.TotalSeconds:F1} seconds");
        }
        TestOnlySoftwareGpu = false;
        return (checks, problems);
    }
}

/// Load on the graphics chip through Direct3D 11's compute shaders, which come with Windows. Rig's own small bindings:
/// the few calls it needs, made through each interface's table of methods (in the order d3d11.h and dxgi.h declare them).
/// The DLLs load only from System32.
public static unsafe class GpuLoad
{
    const string Shader = @"
RWStructuredBuffer<float4> o : register(u0);
[numthreads(256, 1, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    float4 a = float4(id.x * 1e-6, 0.31, 0.57, 0.83);
    float4 b = a.yzwx + 0.5;
    [loop] for (uint i = 0; i < 1024; i++)
    {
        a = frac(a * b + float4(0.0001, 0.0002, 0.0003, 0.0004));
        b = frac(b * a + float4(0.0004, 0.0003, 0.0002, 0.0001)) + 0.5;
    }
    o[id.x & 262143] = a + b;
}";
    const int Elements = 262144;
    const int Groups = 1024;

    [DllImport("dxgi.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    static extern int CreateDXGIFactory1(in Guid riid, out IntPtr factory);
    [DllImport("d3d11.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    static extern int D3D11CreateDevice(IntPtr adapter, int driverType, IntPtr software, uint flags, int* levels, uint count, uint sdk, out IntPtr device, out int level, out IntPtr context);

    static readonly Guid IDXGIFactory1 = new("770aae78-f26f-4dba-a829-253c83d1b387");

    [StructLayout(LayoutKind.Sequential)]
    struct AdapterDesc1
    {
        public fixed char Description[128];
        public uint VendorId, DeviceId, SubSysId, Revision;
        public nuint DedicatedVideoMemory, DedicatedSystemMemory, SharedSystemMemory;
        public uint LuidLow; public int LuidHigh;
        public uint Flags;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct BufferDesc { public uint ByteWidth, Usage, BindFlags, CpuAccessFlags, MiscFlags, StructureByteStride; }

    static void** V(IntPtr o) => *(void***)o;
    static void Release(IntPtr o) { if (o != IntPtr.Zero) ((delegate* unmanaged[Stdcall]<IntPtr, uint>)V(o)[2])(o); }
    static void Ok(int hr, string what) { if (hr < 0) throw new RigException($"Rig couldn't put load on the graphics chip: Direct3D couldn't {what} (0x{hr:X8})."); }

    /// The graphics chip with the most memory of its own: the graphics card where there is one. Windows' software renderer is skipped.
    static (IntPtr adapter, string name) PickAdapter()
    {
        Ok(CreateDXGIFactory1(IDXGIFactory1, out var factory), "list the graphics chips");
        try
        {
            IntPtr best = IntPtr.Zero; string bestName = ""; nuint bestMem = 0;
            for (uint i = 0; ; i++)
            {
                IntPtr a;
                int hr = ((delegate* unmanaged[Stdcall]<IntPtr, uint, IntPtr*, int>)V(factory)[12])(factory, i, &a);
                if (hr < 0) break;
                AdapterDesc1 d;
                if (((delegate* unmanaged[Stdcall]<IntPtr, AdapterDesc1*, int>)V(a)[10])(a, &d) < 0 || (d.Flags & 2) != 0 || d.VendorId == 0x1414) { Release(a); continue; }
                string name = new string(d.Description).TrimEnd('\0');
                if (best == IntPtr.Zero || d.DedicatedVideoMemory > bestMem) { Release(best); best = a; bestName = name; bestMem = d.DedicatedVideoMemory; }
                else Release(a);
            }
            return (best, bestName);
        }
        finally { Release(factory); }
    }

    static byte[] Compile()
    {
        var lib = NativeLibrary.Load(Path.Combine(Environment.SystemDirectory, "d3dcompiler_47.dll"));
        var compile = (delegate* unmanaged[Stdcall]<byte*, nuint, byte*, IntPtr, IntPtr, byte*, byte*, uint, uint, IntPtr*, IntPtr*, int>)(void*)NativeLibrary.GetExport(lib, "D3DCompile");
        byte[] src = System.Text.Encoding.ASCII.GetBytes(Shader), entry = "main\0"u8.ToArray(), target = "cs_5_0\0"u8.ToArray();
        IntPtr code = IntPtr.Zero, errors = IntPtr.Zero;
        try
        {
            int hr;
            fixed (byte* s = src, e = entry, t = target) hr = compile(s, (nuint)src.Length, null, IntPtr.Zero, IntPtr.Zero, e, t, 0, 0, &code, &errors);
            Ok(hr, "build its compute shader");
            var ptr = ((delegate* unmanaged[Stdcall]<IntPtr, IntPtr>)V(code)[3])(code);
            var size = ((delegate* unmanaged[Stdcall]<IntPtr, nuint>)V(code)[4])(code);
            var bytes = new byte[(int)size];
            Marshal.Copy(ptr, bytes, 0, bytes.Length);
            return bytes;
        }
        finally { Release(code); Release(errors); }
    }

    /// Keeps the chip busy until `ct` is cancelled. Two batches are queued at a time, each sized to take about 20 ms.
    public static void Run(CancellationToken ct, bool allowSoftware, Action<string> named, Action batchDone)
    {
        var (adapter, name) = PickAdapter();
        if (adapter == IntPtr.Zero && !allowSoftware) throw new RigException("Rig found no graphics chip it can load.");
        IntPtr device = IntPtr.Zero, context = IntPtr.Zero, buffer = IntPtr.Zero, uav = IntPtr.Zero, shader = IntPtr.Zero;
        var queries = new IntPtr[2];
        try
        {
            int level11 = 0xb000;
            // D3D_DRIVER_TYPE_UNKNOWN with an adapter; the software renderer (WARP) only in the self-test.
            Ok(D3D11CreateDevice(adapter, adapter != IntPtr.Zero ? 0 : 5, IntPtr.Zero, 0, &level11, 1, 7, out device, out _, out context), "open the graphics chip");
            named(adapter != IntPtr.Zero ? name : "Windows' software renderer");
            var desc = new BufferDesc { ByteWidth = Elements * 16, Usage = 0, BindFlags = 0x80, MiscFlags = 0x40, StructureByteStride = 16 };
            Ok(((delegate* unmanaged[Stdcall]<IntPtr, BufferDesc*, IntPtr, IntPtr*, int>)V(device)[3])(device, &desc, IntPtr.Zero, &buffer), "make a buffer");
            Ok(((delegate* unmanaged[Stdcall]<IntPtr, IntPtr, IntPtr, IntPtr*, int>)V(device)[8])(device, buffer, IntPtr.Zero, &uav), "make a view of the buffer");
            byte[] code = Compile();
            fixed (byte* c = code) Ok(((delegate* unmanaged[Stdcall]<IntPtr, byte*, nuint, IntPtr, IntPtr*, int>)V(device)[18])(device, c, (nuint)code.Length, IntPtr.Zero, &shader), "load the compute shader");
            uint* qdesc = stackalloc uint[2];
            qdesc[0] = 0; qdesc[1] = 0; // D3D11_QUERY_EVENT
            for (int i = 0; i < 2; i++) { IntPtr q; Ok(((delegate* unmanaged[Stdcall]<IntPtr, uint*, IntPtr*, int>)V(device)[24])(device, qdesc, &q), "make a query"); queries[i] = q; }
            void** ctxV = V(context);
            ((delegate* unmanaged[Stdcall]<IntPtr, IntPtr, IntPtr, uint, void>)ctxV[69])(context, shader, IntPtr.Zero, 0);
            IntPtr u = uav;
            ((delegate* unmanaged[Stdcall]<IntPtr, uint, uint, IntPtr*, uint*, void>)ctxV[68])(context, 0, 1, &u, null);
            var dispatch = (delegate* unmanaged[Stdcall]<IntPtr, uint, uint, uint, void>)ctxV[41];
            var end = (delegate* unmanaged[Stdcall]<IntPtr, IntPtr, void>)ctxV[28];
            var getData = (delegate* unmanaged[Stdcall]<IntPtr, IntPtr, void*, uint, uint, int>)ctxV[29];
            var flush = (delegate* unmanaged[Stdcall]<IntPtr, void>)ctxV[111];

            int perBatch = 1;
            var since = new long[2];
            int done = 0;
            for (int slot = 0; slot < 2; slot++)
            {
                dispatch(context, Groups, 1, 1);
                end(context, queries[slot]);
                flush(context);
                since[slot] = Stopwatch.GetTimestamp();
            }
            for (int slot = 0; !ct.IsCancellationRequested; slot ^= 1)
            {
                while (getData(context, queries[slot], &done, 4, 0) == 1 && !ct.IsCancellationRequested) Thread.Sleep(1);
                if (ct.IsCancellationRequested) break;
                batchDone();
                // Each batch should take about 20 ms: enough to keep the chip busy, far from the two seconds Windows allows.
                // Two are queued, so the time since this one was sent is about two batches' worth.
                double ms = Stopwatch.GetElapsedTime(since[slot]).TotalMilliseconds / 2;
                if (ms < 10 && perBatch < 4096) perBatch *= 2;
                else if (ms > 40 && perBatch > 1) perBatch /= 2;
                for (int i = 0; i < perBatch; i++) dispatch(context, Groups, 1, 1);
                end(context, queries[slot]);
                flush(context);
                since[slot] = Stopwatch.GetTimestamp();
            }
            // Let queued work finish before the device goes, so nothing is left running.
            for (int i = 0; i < 2; i++) { var sw = Stopwatch.StartNew(); while (getData(context, queries[i], &done, 4, 0) == 1 && sw.ElapsedMilliseconds < 3000) Thread.Sleep(1); }
        }
        finally
        {
            foreach (var q in queries) Release(q);
            Release(shader); Release(uav); Release(buffer);
            if (context != IntPtr.Zero) ((delegate* unmanaged[Stdcall]<IntPtr, void>)V(context)[110])(context); // ClearState
            Release(context); Release(device); Release(adapter);
        }
    }
}
