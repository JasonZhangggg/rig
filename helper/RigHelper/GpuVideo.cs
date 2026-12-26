// Which video formats a graphics card plays and records in hardware, and up to what size: GPU-Z's DXVA page and more.
// Asked in a worker process (GpuApis.cs).
//
// Playing: Direct3D 11's video device lists the card's decoder profiles by id and answers which sizes each takes.
// Recording: Direct3D 12's video device answers per codec, profile and size (Windows 11). Where it has no answer, the
// card's own encoders that Windows' Media Foundation lists say which codecs there are, with no sizes.
// Ids and layouts: d3d11.h, d3d12video.h (DirectX-Headers, MIT), mfapi.h.

using System.Runtime.InteropServices;

namespace Rig.Helper;

static unsafe class GpuVideo
{
    /// A decoder profile Windows names: its id, what it's called, and the fact it counts for.
    sealed record Profile(Guid Id, string Name, string? Fact);
    static Profile P(string id, string name, string? fact = null) => new(new Guid(id), name, fact == null ? null : "gpu.video." + fact);

    static readonly Profile[] Profiles =
    [
        P("ee27417f-5e28-4e65-beea-1d26b508adc9", "MPEG-2", "mpeg2"),
        P("86695f12-340e-4f04-9fd3-9253dd327460", "MPEG-1 and MPEG-2", "mpeg2"),
        P("6f3ec719-3735-42cc-8063-65cc3cb36616", "MPEG-1"),
        P("e6a9f44b-61b0-4563-9ea4-63d2a3c6fe66", "MPEG-2, motion compensation only"),
        P("bf22ad00-03ea-4690-8077-473346209b7e", "MPEG-2, IDCT only"),
        P("efd64d74-c9e8-41d7-a5e9-e9b0e39fa319", "MPEG-4 Part 2 Simple", "mpeg4"),
        P("ed418a9f-010d-4eda-9ae3-9a65358d8d2e", "MPEG-4 Part 2 Advanced Simple", "mpeg4"),
        P("ab998b5b-4258-44a9-9feb-94e597a6baae", "MPEG-4 Part 2 Advanced Simple with GMC", "mpeg4"),
        P("1b81bea3-a0c7-11d3-b984-00c04f2e73c5", "VC-1", "vc1"),
        P("1b81bea4-a0c7-11d3-b984-00c04f2e73c5", "VC-1 (2010)", "vc1"),
        P("1b81bea0-a0c7-11d3-b984-00c04f2e73c5", "VC-1, post-processing only"),
        P("1b81bea1-a0c7-11d3-b984-00c04f2e73c5", "VC-1, motion compensation only"),
        P("1b81bea2-a0c7-11d3-b984-00c04f2e73c5", "VC-1, IDCT only"),
        P("1b81be80-a0c7-11d3-b984-00c04f2e73c5", "WMV8, post-processing only"),
        P("1b81be81-a0c7-11d3-b984-00c04f2e73c5", "WMV8, motion compensation only"),
        P("1b81be90-a0c7-11d3-b984-00c04f2e73c5", "WMV9, post-processing only"),
        P("1b81be91-a0c7-11d3-b984-00c04f2e73c5", "WMV9, motion compensation only"),
        P("1b81be94-a0c7-11d3-b984-00c04f2e73c5", "WMV9, IDCT only"),
        P("1b81be68-a0c7-11d3-b984-00c04f2e73c5", "H.264", "h264"),
        P("1b81be69-a0c7-11d3-b984-00c04f2e73c5", "H.264 with film grain", "h264"),
        P("d5f04ff9-3418-45d8-9561-32a76aae2ddd", "H.264 with FMO and ASO", "h264"),
        P("1b81be64-a0c7-11d3-b984-00c04f2e73c5", "H.264, motion compensation only"),
        P("1b81be65-a0c7-11d3-b984-00c04f2e73c5", "H.264, motion compensation only, with film grain"),
        P("1b81be66-a0c7-11d3-b984-00c04f2e73c5", "H.264, IDCT only"),
        P("1b81be67-a0c7-11d3-b984-00c04f2e73c5", "H.264, IDCT only, with film grain"),
        P("d79be8da-0cf1-4c81-b82a-69a4e236f43d", "H.264 Stereo, progressive", "mvc"),
        P("f9aaccbb-c2b6-4cfc-8779-5707b1760552", "H.264 Stereo", "mvc"),
        P("705b9d82-76cf-49d6-b7e6-ac8872db013c", "H.264 Multiview", "mvc"),
        P("5b11d51b-2f4c-4452-bcc3-09f2a1160cc0", "HEVC Main", "hevc"),
        P("107af0e0-ef1a-4d19-aba8-67a163073d13", "HEVC Main 10", "hevc10"),
        P("1a72925f-0c2c-4f15-96fb-b17d1473603f", "HEVC Main 12", "hevcmore"),
        P("0bac4fe5-1532-4429-a854-f84de04953db", "HEVC Main 10 4:2:2", "hevcmore"),
        P("55bcac81-f311-4093-a7d0-1cbc0b849bee", "HEVC Main 12 4:2:2", "hevcmore"),
        P("4008018f-f537-4b36-98cf-61af8a2c1a33", "HEVC Main 4:4:4", "hevcmore"),
        P("9cc55490-e37c-4932-8684-4920f9f6409c", "HEVC Main 10 Extended", "hevcmore"),
        P("0dabeffa-4458-4602-bc03-0795659d617c", "HEVC Main 10 4:4:4", "hevcmore"),
        P("9798634d-fe9d-48e5-b4da-dbec45b3df01", "HEVC Main 12 4:4:4", "hevcmore"),
        P("a4fbdbb0-a113-482b-a232-635cc0697f6d", "HEVC Main 16", "hevcmore"),
        P("0685b993-3d8c-43a0-8b28-d74c2d6899a4", "HEVC Monochrome"),
        P("142a1d0f-69dd-4ec9-8591-b12ffcb91a29", "HEVC Monochrome 10"),
        P("90b899ea-3a62-4705-88b3-8df04b2744e7", "VP8", "vp8"),
        P("463707f8-a1d0-4585-876d-83aa6d60b89e", "VP9 Profile 0", "vp9"),
        P("a4c749ef-6ecf-48aa-8448-50a7a1165ff7", "VP9 Profile 2 (10-bit)", "vp910"),
        P("b8be4ccb-cf53-46ba-8d59-d6b8a6da5d2a", "AV1 Main", "av1"),
        P("6936ff0f-45b1-4163-9cc1-646ef6946108", "AV1 High", "av1more"),
        P("0c5f2aa1-e541-4089-bb7b-98110a19d7c8", "AV1 Professional", "av1more"),
        P("17127009-a00f-4ce1-994e-bf4081f6f3f0", "AV1 Professional 12-bit", "av1more"),
        P("2d80bed6-9cac-4835-9e91-327bbc4f9ee8", "AV1 Professional 12-bit 4:2:0", "av1more"),
        P("725cb506-0c29-43c4-9440-8e9397903a04", "Motion JPEG 4:2:0", "jpeg"),
        P("5b77b9cd-1a35-4c30-9fd8-ef4b60c035dd", "Motion JPEG 4:2:2", "jpeg"),
        P("d95161f9-0d44-47e6-bcf5-1bfbfb268f97", "Motion JPEG 4:4:4", "jpeg"),
        P("c91748d5-fd18-4aca-9db3-3a6634ab547d", "Motion JPEG 4:4:4:4", "jpeg"),
        P("cf782c83-bef5-4a2c-87cb-6019e7b175ac", "JPEG 4:2:0", "jpeg"),
        P("f04df417-eee2-4067-a778-f35c15ab9721", "JPEG 4:2:2", "jpeg"),
        P("4cd00e17-89ba-48ef-b9f9-edcb82713f65", "JPEG 4:4:4", "jpeg"),
    ];

    /// The pictures drivers are asked about, largest first. A driver answers one size at a time, never its limit, so the
    /// largest it takes here is what's shown.
    static readonly (uint W, uint H)[] Sizes =
        [(16384, 16384), (16384, 8640), (8192, 8192), (8192, 4352), (8192, 4320), (7680, 4320), (4096, 4096), (4096, 2304), (4096, 2176), (4096, 2160), (3840, 2160), (2048, 2048), (2048, 1152), (1920, 1152), (1920, 1088), (1920, 1080), (1280, 720), (720, 576)];
    /// NV12, P010, P016, YUY2, Y210, Y216, AYUV, Y410, Y416, 420_OPAQUE (dxgiformat.h).
    static readonly uint[] Formats = [103, 104, 105, 107, 108, 109, 100, 101, 102, 106];

    public sealed record Found(Guid Id, (uint W, uint H)? Most, bool EightK);
    /// One codec the card records: its profiles and largest picture. No size where only Media Foundation lists it.
    public sealed record Records(string Codec, string[] Profiles, (uint W, uint H)? Most);

    static readonly Guid ID3D11VideoDevice = new("10ec4d5b-975a-4689-b9e4-d0aac30fe333"), ID3D12VideoDevice = new("1f052807-0b46-4acc-8a89-364f793718a4");

    public static void Read(ApiOut say, bool warp)
    {
        foreach (var a in GpuDirectX.Adapters(warp))
        {
            var plays = new FactSheet("gpu", "", "");
            var dev = GpuDirectX.Device11(a.Com, out _);
            var video = dev == IntPtr.Zero ? IntPtr.Zero : Com.As(dev, ID3D11VideoDevice);
            if (video == IntPtr.Zero)
            {
                foreach (string f in GpuApis.FieldsOf("video").Where(f => !f.StartsWith("gpu.video.encode.", StringComparison.Ordinal))) plays.Why(f, No.Unsupported, "This card's driver offers Windows no video engine");
            }
            else
            {
                Plays(plays, Decoders(video));
                Processor(plays, video);
            }
            // Said before the recording is asked, so a driver that stops there loses only that.
            say.Card(a.Card, plays);
            var records = new FactSheet("gpu", "", "");
            var found = Encoders(a);
            Recording(records, found ?? Listed(a.Luid), sized: found != null);
            say.Card(a.Card, records);
        }
    }

    // ----- Playing -----

    static List<Found> Decoders(IntPtr video)
    {
        var list = new List<Found>();
        uint count = ((delegate* unmanaged[Stdcall]<IntPtr, uint>)Com.Fn(video, 11))(video);
        for (uint i = 0; i < Math.Min(count, 200); i++)
        {
            Guid id = default;
            if (((delegate* unmanaged[Stdcall]<IntPtr, uint, Guid*, int>)Com.Fn(video, 12))(video, i, &id) < 0) continue;
            uint format = 0;
            foreach (uint f in Formats)
            {
                int ok = 0;
                if (((delegate* unmanaged[Stdcall]<IntPtr, Guid*, uint, int*, int>)Com.Fn(video, 13))(video, &id, f, &ok) >= 0 && ok != 0) { format = f; break; }
            }
            (uint, uint)? most = null;
            if (format != 0) foreach (var (w, h) in Sizes) if (Takes(video, id, w, h, format)) { most = (w, h); break; }
            list.Add(new Found(id, most, format != 0 && Takes(video, id, 7680, 4320, format)));
        }
        return list;
    }

    /// D3D11_VIDEO_DECODER_DESC: the profile, width, height and picture format. A size it doesn't take has no configurations.
    static bool Takes(IntPtr video, Guid id, uint w, uint h, uint format)
    {
        var d = stackalloc uint[7];
        *(Guid*)d = id;
        (d[4], d[5], d[6]) = (w, h, format);
        uint configs = 0;
        return ((delegate* unmanaged[Stdcall]<IntPtr, uint*, uint*, int>)Com.Fn(video, 14))(video, d, &configs) >= 0 && configs > 0;
    }

    static string UpTo((uint W, uint H) s) => $"Up to {s.W} × {s.H}";
    static readonly Dictionary<Guid, Profile> known = Profiles.ToDictionary(p => p.Id);

    public static void Plays(FactSheet s, IReadOnlyList<Found> found)
    {
        foreach (var facts in Profiles.Where(p => p.Fact != null).GroupBy(p => p.Fact!))
        {
            var mine = found.Where(f => facts.Any(p => p.Id == f.Id)).ToList();
            var sized = mine.Where(f => f.Most != null).OrderByDescending(f => (ulong)f.Most!.Value.W * f.Most.Value.H).ToList();
            // The formats that come in several kinds say which.
            string kinds = facts.Key.EndsWith("more", StringComparison.Ordinal) ? string.Join(", ", mine.Select(f => known[f.Id].Name[(known[f.Id].Name.IndexOf(' ') + 1)..])) : "";
            if (mine.Count == 0) s.Why(facts.Key, No.Unsupported, "Not in hardware");
            else s.Put(facts.Key, (kinds, sized.Count > 0 ? UpTo(sized[0].Most!.Value) : null) switch { ("", string size) => size, ("", null) => "Yes", (_, string size) => $"{kinds}, {char.ToLowerInvariant(size[0])}{size[1..]}", _ => kinds });
        }
        // Windows' own interface has no H.266 profile, so a card that plays it lists the maker's own id, which names nothing.
        s.Why("gpu.video.vvc", No.Unsupported, "Windows has no standard way for a card to say it plays H.266");
        var eight = found.Where(f => f.EightK && known.GetValueOrDefault(f.Id)?.Fact != null).Select(f => known[f.Id].Name.Split(' ')[0]).Distinct().ToList();
        if (eight.Count > 0) s.Put("gpu.video.eightk", string.Join(", ", eight)); else s.Why("gpu.video.eightk", No.Unsupported, "Not in hardware");
        if (found.Count > 0) s.Table("gpu.video.profiles", ["Decoder profile", "Largest picture"], found.Select(f => new object?[] { known.TryGetValue(f.Id, out var p) ? p.Name : $"The maker's own ({f.Id})", f.Most is var (w, h) ? $"{w} × {h}" : "Not said" }));
        else s.Why("gpu.video.profiles", No.Unsupported, "The driver lists no decoders");
    }

    /// What the card does to video as it shows it (D3D11_VIDEO_PROCESSOR_CAPS), asked for an interlaced 1080 picture.
    static void Processor(FactSheet s, IntPtr video)
    {
        // Frame kind, rate in, size in, rate out, size out, use.
        var desc = stackalloc uint[] { 1, 30000, 1001, 1920, 1080, 60000, 1001, 1920, 1080, 0 };
        IntPtr p = IntPtr.Zero;
        if (((delegate* unmanaged[Stdcall]<IntPtr, uint*, IntPtr*, int>)Com.Fn(video, 10))(video, desc, &p) < 0 || p == IntPtr.Zero) { s.Why("gpu.video.processor", No.Unsupported, "The driver offers no video processing"); return; }
        var caps = stackalloc uint[9];
        if (((delegate* unmanaged[Stdcall]<IntPtr, uint*, int>)Com.Fn(p, 9))(p, caps) < 0) { s.Why("gpu.video.processor", No.Failed); return; }
        uint rates = 0;
        var rate = stackalloc uint[5];
        for (uint i = 0; i < Math.Min(caps[6], 16); i++) if (((delegate* unmanaged[Stdcall]<IntPtr, uint, uint*, int>)Com.Fn(p, 10))(p, i, rate) >= 0) rates |= rate[2];
        s.Put("gpu.video.processor", Work(rates, caps[1], caps[2]));
    }
    static List<string> Work(uint rates, uint features, uint filters)
    {
        var list = new List<string> { "Scaling" };
        void Bits(uint v, params (uint Bit, string Name)[] names) => list.AddRange(names.Where(n => (v & n.Bit) != 0).Select(n => n.Name));
        Bits(rates, (1, "Blend deinterlacing"), (2, "Bob deinterlacing"), (4, "Adaptive deinterlacing"), (8, "Motion-compensated deinterlacing"), (0x10, "Inverse telecine"), (0x20, "Frame rate conversion"));
        Bits(features, (0x40, "Rotation"), (0x200, "Mirroring"), (0x20, "Stereo 3D"), (0x80, "Alpha streams"), (0x800, "HDR10 metadata"));
        Bits(filters, (0x10, "Noise reduction"), (0x20, "Edge enhancement"), (1, "Brightness"), (2, "Contrast"), (4, "Hue"), (8, "Saturation"));
        return list;
    }

    // ----- Recording -----

    static readonly (string Codec, string[] Profiles)[] Encodes =
    [
        ("h264", ["Main", "High", "High 10"]),
        ("hevc", ["Main", "Main 10", "Main 12", "Main 10 4:2:2", "Main 12 4:2:2", "Main 4:4:4", "Main 10 4:4:4", "Main 12 4:4:4", "Main 16 4:4:4"]),
        ("av1", ["Main", "High", "Professional"]),
    ];

    /// What Direct3D 12 says the card records, or null when this Windows or driver doesn't answer there.
    static List<Records>? Encoders(GpuDirectX.Adapter a)
    {
        var dev = GpuDirectX.Device12(a, out _);
        var video = dev == IntPtr.Zero ? IntPtr.Zero : Com.As(dev, ID3D12VideoDevice);
        if (video == IntPtr.Zero) return null;
        var list = new List<Records>();
        for (int codec = 0; codec < Encodes.Length; codec++)
        {
            // VIDEO_ENCODER_CODEC: node, codec, whether it's supported.
            if (Numbers(video, 33, [0, codec, 0]) is not [_, _, not 0]) continue;
            var (name, profiles) = Encodes[codec];
            list.Add(new Records(name, profiles.Where((_, p) => TakesProfile(video, codec, p)).ToArray(), Largest(video, codec)));
        }
        // A driver with no Direct3D 12 encoder may still have one Windows reaches the older way.
        return list.Count > 0 ? list : null;
    }

    static int Check(IntPtr video, int feature, void* data, uint size) => ((delegate* unmanaged[Stdcall]<IntPtr, int, void*, uint, int>)Com.Fn(video, 3))(video, feature, data, size);
    static int[]? Numbers(IntPtr video, int feature, int[] ask)
    {
        fixed (int* p = ask) return Check(video, feature, p, (uint)ask.Length * 4) >= 0 ? ask : null;
    }

    /// VIDEO_ENCODER_PROFILE_LEVEL, 64 bytes: the profile at 8, the answer at 24, and at 32 and 48 where to put the levels; each a size and a pointer.
    static bool TakesProfile(IntPtr video, int codec, int profile)
    {
        var q = stackalloc byte[64];
        var levels = stackalloc int[4];
        new Span<byte>(q, 64).Clear();
        *(int*)(q + 4) = codec;
        *(uint*)(q + 8) = 4; *(int**)(q + 16) = &profile;
        *(uint*)(q + 32) = *(uint*)(q + 48) = codec == 0 ? 4u : 8u;
        *(int**)(q + 40) = levels; *(int**)(q + 56) = levels + 2;
        return Check(video, 34, q, 64) >= 0 && *(int*)(q + 24) != 0;
    }

    /// VIDEO_ENCODER_OUTPUT_RESOLUTION, 48 bytes: it wants room for the aspect ratios, whose count is asked first. The largest size is at 24.
    static (uint W, uint H)? Largest(IntPtr video, int codec)
    {
        if (Numbers(video, 35, [0, codec, 0]) is not [_, _, >= 0 and <= 4096 and var count]) return null;
        var q = stackalloc byte[48];
        new Span<byte>(q, 48).Clear();
        *(int*)(q + 4) = codec;
        *(int*)(q + 8) = count;
        fixed (uint* ratios = new uint[count * 2 + 2])
        {
            *(uint**)(q + 40) = ratios;
            if (Check(video, 36, q, 48) < 0 || *(int*)(q + 12) == 0) return null;
        }
        var (w, h) = (*(uint*)(q + 24), *(uint*)(q + 28));
        return w is >= 64 and <= 65536 && h is >= 64 and <= 65536 ? (w, h) : null;
    }

    [StructLayout(LayoutKind.Sequential)] struct TypeInfo { public Guid Major, Sub; }
    [DllImport("ole32.dll")] static extern int CoInitializeEx(IntPtr zero, uint flags);
    [DllImport("mfplat.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern int MFStartup(uint version, uint flags);
    [DllImport("mfplat.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern int MFCreateAttributes(out IntPtr attributes, uint size);
    [DllImport("mfplat.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern int MFTEnum2(Guid category, uint flags, TypeInfo* input, TypeInfo* output, IntPtr attributes, IntPtr** found, uint* count);

    /// The card's own encoders that Media Foundation lists, or null when Windows can't be asked.
    static List<Records>? Listed(long luid)
    {
        try
        {
            CoInitializeEx(IntPtr.Zero, 0);
            if (MFStartup(0x00020070, 0) < 0) return null;
            var list = new List<Records>();
            foreach (var (codec, sub) in new[] { ("h264", "34363248"), ("hevc", "43564548"), ("av1", "31305641") })
            {
                if (MFCreateAttributes(out var with, 1) < 0) return null;
                Guid adapter = new("1d39518c-e220-4da8-a07f-ba172552d6b1");
                ((delegate* unmanaged[Stdcall]<IntPtr, Guid*, void*, uint, int>)Com.Fn(with, 26))(with, &adapter, &luid, 8);
                var type = new TypeInfo { Major = new("73646976-0000-0010-8000-00aa00389b71"), Sub = new(sub + "-0000-0010-8000-00aa00389b71") };
                IntPtr* found = null;
                uint count = 0;
                // Flag 4: encoders that are hardware.
                if (MFTEnum2(new("f79eac7d-e545-4387-bdee-d647d7bde42a"), 4, null, &type, with, &found, &count) < 0) return null;
                if (count > 0) list.Add(new Records(codec, [], null));
            }
            return list;
        }
        catch (Exception e) when (e is DllNotFoundException or EntryPointNotFoundException) { return null; }
    }

    public static void Recording(FactSheet s, List<Records>? found, bool sized)
    {
        foreach (var (codec, _) in Encodes)
        {
            string f = "gpu.video.encode." + codec;
            if (found == null) s.Why(f, No.Unsupported, "This Windows has no way to ask");
            else if (found.FirstOrDefault(r => r.Codec == codec) is not Records r) s.Why(f, No.Unsupported, "Not in hardware");
            else
            {
                string kinds = string.Join(", ", r.Profiles);
                s.Put(f, r.Most is var (w, h) ? kinds.Length > 0 ? $"{kinds}, up to {w} × {h}" : UpTo((w, h)) : kinds.Length > 0 ? kinds : sized ? "Yes" : "Yes, Windows doesn't say how large");
            }
        }
    }

    // ----- Self-test -----

    public static IEnumerable<string> SelfChecks()
    {
        static string Got(FactSheet s, string f) => s.Facts.TryGetValue(f, out var v) ? v.ToString() : "nothing";
        Guid Id(string name) => Profiles.First(p => p.Name == name).Id;
        var s = new FactSheet("gpu", "", "");
        Plays(s, [new(Id("MPEG-2"), (1920, 1088), false), new(Id("H.264"), (4096, 4096), false), new(Id("HEVC Main"), (8192, 8192), true), new(Id("HEVC Main 12"), (8192, 8192), true), new(Id("HEVC Main 4:4:4"), (8192, 8192), true),
            new(Id("AV1 Main"), (8192, 8192), true), new(Guid.Parse("0899cde1-0000-0000-0000-000000000001"), null, false)]);
        foreach (var (f, want) in new[] { ("gpu.video.mpeg2", "Up to 1920 × 1088"), ("gpu.video.h264", "Up to 4096 × 4096"), ("gpu.video.hevcmore", "Main 12, Main 4:4:4, up to 8192 × 8192"), ("gpu.video.eightk", "HEVC, AV1") })
            if (Got(s, f) != want) yield return $"video: {f} read as {Got(s, f)}, not {want}";
        if (s.Has("gpu.video.vp8") || s.Has("gpu.video.vvc")) yield return "a video format the card doesn't list was shown";
        if (s.Facts["gpu.video.profiles"]["rows"]!.AsArray().Count != 7) yield return "a decoder profile was left out of the list";
        s.Put("gpu.video.processor", Work(6, 0x840, 0x10));
        Recording(s, [new("h264", ["Main", "High"], (4096, 4096)), new("hevc", ["Main", "Main 10"], (8192, 8192))], sized: true);
        if (Got(s, "gpu.video.encode.hevc") != "Main, Main 10, up to 8192 × 8192" || s.Has("gpu.video.encode.av1")) yield return $"HEVC recording read as {Got(s, "gpu.video.encode.hevc")}";
        foreach (string f in GpuApis.FieldsOf("video").Where(f => !s.Facts.ContainsKey(f))) yield return $"video left out {f}";
        var old = new FactSheet("gpu", "", "");
        Recording(old, [new("h264", [], null)], sized: false);
        if (Got(old, "gpu.video.encode.h264") != "Yes, Windows doesn't say how large") yield return "an encoder with no size was read wrong";
        if (Profiles.Select(p => p.Id).Distinct().Count() != Profiles.Length) yield return "a decoder profile is named twice";
    }
}
