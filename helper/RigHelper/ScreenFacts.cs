// Each screen's facts for its sheet, as HWiNFO's Monitor page and NVIDIA's own panel show them. What the screen says of
// itself is its EDID (Edid.cs), which Windows keeps in the registry; how it runs now is Windows' own display calls, the ones
// Settings uses (Screens.cs); and the cable's speed and G-SYNC are NVIDIA's driver's to tell (nvapi.h, MIT). Only reads.

using System.Globalization;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Rig.Helper;

public static class ScreenFacts
{
    static T? Try<T>(Func<T?> read) { try { return read(); } catch (Exception) { return default; } }
    static string N(double v, string format = "0.##") => v.ToString(format, CultureInfo.InvariantCulture);

    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner)
    {
        var paths = Try(Screens.Paths) ?? [];
        var gpus = Try(Inventory.AdapterNames) ?? [];
        foreach (var on in Try(Inventory.Named) ?? [])
        {
            string? instance = InstanceOf(on.device);
            var dm = Native.NewDevMode();
            if (!Native.EnumDisplaySettings(on.gdi, Native.ENUM_CURRENT_SETTINGS, ref dm)) continue;
            var s = new FactSheet("display", instance ?? on.gdi, on.name, main: dm.dmPositionX == 0 && dm.dmPositionY == 0);
            byte[]? raw = Try(() => EdidOf(instance));
            var edid = raw == null ? null : Edid.Parse(raw);
            if (edid != null) Itself(s, edid, raw!, on.name);

            s.Put("display.resolution", $"{dm.dmPelsWidth} × {dm.dmPelsHeight}");
            // Windows' own way back when the screen says nothing: the biggest it offers.
            var modes = Try(() => Screens.Modes(on.gdi)) ?? [];
            if (modes.Count > 0) s.Put("display.native", $"{modes[0].W} × {modes[0].H}");
            s.Put("display.refresh", (double?)dm.dmDisplayFrequency is > 1 and var hz ? hz : null, No.Unsupported);
            s.Put("display.refreshMax", Math.Max(dm.dmDisplayFrequency, Try(() => (int?)Inventory.MaxRefresh(on.gdi, dm.dmPelsWidth, dm.dmPelsHeight)) ?? 0) is > 1 and var most ? (double?)most : null, No.Unsupported);
            if (modes.Count > 0) s.Table("display.modes", ["Resolution", "Refresh rates"], modes.Select(m => new object?[] { $"{m.W} × {m.H}", $"{string.Join(", ", m.Rates)} Hz" }));
            s.Put("display.main", dm.dmPositionX == 0 && dm.dmPositionY == 0).Put("display.place", $"{dm.dmPositionX}, {dm.dmPositionY}");
            s.Put("display.turned", on.rotation switch { 1 => "No", 2 => "90°", 3 => "Upside down", 4 => "270°", _ => null }, No.Unsupported);

            if (on.signal is { } sig)
            {
                s.Put("display.exact", Math.Round(sig.FrameHz, 3)).Put("display.pixelClock", Math.Round(sig.PixelHz / 1e6, 2)).Put("display.hfreq", $"{N(sig.LineHz / 1000)} kHz");
                if (sig.TotalWidth > sig.Width && sig.TotalHeight > sig.Height) s.Put("display.total", $"{sig.TotalWidth} × {sig.TotalHeight}");
            }
            if (paths.TryGetValue(on.gdi, out var p)) Now(s, p, edid);
            s.Put("display.connector", Plug(on.tech)).Put("display.gpu", gpus.GetValueOrDefault(Inventory.PnpOf(on.adapter)), No.Unsupported);
            if (instance != null && DevNodes.Node(instance) is uint node)
            {
                string? from = DevNodes.Text(node, DevNodes.DriverProvider), version = DevNodes.Text(node, DevNodes.DriverVersion), date = DevNodes.Date(node, DevNodes.DriverDate);
                if (from != null || version != null) s.Put("display.driver", $"{(from == "Microsoft" ? "Windows' own" : from)}{(version != null ? $", {version}" : "")}{(date != null && from != "Microsoft" ? $" ({date})" : "")}");
            }
            s.Put("display.profile", Try(() => Profile(on.gdi)), No.Unsupported);
            bool nvidia = on.adapter.Contains("ven_10de", StringComparison.OrdinalIgnoreCase);
            string? silent = nvidia ? Try(() => NvApi.Screen(s, on.gdi)) : null;
            Rest(s, on.tech, nvidia, silent, edid != null);
            yield return s;
        }
    }

    // ----- What the screen says of itself -----

    /// "\\?\DISPLAY#GSM5BBF#5&2f1a#{guid}" is the device "DISPLAY\GSM5BBF\5&2f1a".
    public static string? InstanceOf(string path)
    {
        if (!path.StartsWith(@"\\?\DISPLAY#", StringComparison.OrdinalIgnoreCase)) return null;
        string[] parts = path[4..].Split('#');
        return parts.Length >= 3 && parts[1].Length > 0 && parts[2].Length > 0 && !parts.Take(3).Any(x => x.Contains('\\')) ? string.Join('\\', parts.Take(3)) : null;
    }

    static byte[]? EdidOf(string? instance)
    {
        if (instance == null) return null;
        using var k = Registry.LocalMachine.OpenSubKey($@"SYSTEM\CurrentControlSet\Enum\{instance}\Device Parameters");
        return k?.GetValue("EDID") as byte[];
    }

    static string Range((double Low, double High) r) => r.High > 0 ? $"{N(r.Low)} to {N(r.High)} Hz" : $"From {N(r.Low)} Hz";

    /// Everything the EDID gives. Public for the self-test.
    public static void Itself(FactSheet s, Edid e, byte[] raw, string name)
    {
        const string Quiet = "This screen doesn't say";
        void Say(string field, string? v, string? say = null) { if (v != null) s.Put("display." + field, v); else s.Why("display." + field, No.Unsupported, say ?? Quiet); }
        Say("maker", MakerOf(e.Pnp) ?? e.Pnp);
        Say("model", e.Name ?? e.Text ?? name);
        Say("size", e.SizeMm is { } mm ? $"{N(Math.Sqrt(mm.W * mm.W + mm.H * mm.H) / 25.4, "0.0")} inches" : null, "This screen doesn't say. TVs often don't");
        Say("area", e.SizeMm is { } a ? $"{N(a.W, "0")} × {N(a.H, "0")} mm" : null, "This screen doesn't say. TVs often don't");
        Say("panelPart", e.Text, "Mostly laptops' panels say this");
        Say("made", e.Made);
        Say("id", e.Id);
        Say("serial", e.Serial);
        if (e.Native is { } n) s.Put("display.native", $"{n.Width} × {n.Height}");
        Say("range", e.Refresh is { } r ? Range(r) : null);
        // The widest of what it says, whichever of the names it says it under.
        var vrr = new[] { e.AdaptiveSync, e.HdmiVrr, e.FreeSync, e.Seamless }.Where(x => x != null).Select(x => x!.Value).ToList();
        Say("adaptive", vrr.Count > 0 ? $"Yes, {Range(vrr.MaxBy(x => x.High - x.Low))}" : null, "This screen doesn't say it can. Its own menu may have it turned off");
        Say("freesync", e.FreeSync is { } f ? Range(f) : null, "Not in what this screen says of itself. Its own menu may have it turned off");
        Say("hdmiVrr", e.HdmiVrr is { } h ? Range(h) : null, e.HasHdmi ? "Not on this socket" : "Only on HDMI");
        Say("panelBits", e.Bits is int b ? $"{b}-bit" : null);
        s.Put("display.gamma", e.Gamma, No.Unsupported);
        if (e.Colors != null) s.Table("display.primaries", ["Color", "x", "y"], e.Colors.Select(c => new object?[] { c.Name, Math.Round(c.X, 3), Math.Round(c.Y, 3) }));
        else s.Why("display.primaries", No.Unsupported, Quiet);
        Say("hdrKinds", e.Hdr.Count > 0 || e.DolbyVision || e.Hdr10Plus ? string.Join(", ", e.Hdr.Concat(e.Hdr10Plus ? ["HDR10+"] : Array.Empty<string>()).Concat(e.DolbyVision ? ["Dolby Vision"] : Array.Empty<string>())) : null, "None: this screen shows ordinary color only");
        s.Put("display.dolby", e.DolbyVision);
        string dark = e.Hdr.Count > 0 ? "This screen takes HDR but doesn't say how bright it gets" : "Only screens with HDR say";
        Say("nits", e.Nits is double top ? $"{N(top, "#,0")} nits" : null, dark);
        Say("frameNits", e.FrameNits is double full ? $"{N(full, "#,0")} nits" : null, dark);
        Say("minNits", e.MinNits is double low ? low < 0.0005 ? "Under 0.001 nits" : $"{N(low, "0.###")} nits" : null, dark);
        Say("wide", e.Formats.Concat(e.Colorimetry).ToList() is { Count: > 0 } all ? string.Join(", ", all) : null);
        Say("tmds", e.Frl is { } frl ? $"{frl.Gbps} Gb/s over {frl.Lanes} lanes (HDMI 2.1)" : e.TmdsMhz is int t ? $"{N(t * 0.03, "0.0")} Gb/s ({t} MHz, {(t > 340 ? "HDMI 2.0" : "HDMI 1.4")})"
            // HDMI's rule: a screen that says nothing takes 165 MHz, the first HDMI's speed.
            : e.HasHdmi ? "5 Gb/s (165 MHz, the first HDMI's)" : null, "Only on HDMI");
        Say("hdmi", e.HdmiCan.Count > 0 ? string.Join(", ", e.HdmiCan) : null, e.HasHdmi ? "None" : "Only on HDMI");
        Say("lines", e.Lines is { } lines ? lines.Low == lines.High ? $"{lines.High} kHz" : $"{lines.Low} to {lines.High} kHz" : null);
        s.Put("display.maxPixel", (double?)e.MaxPixelMhz, No.Unsupported);
        Say("sleep", e.Sleep.Count > 0 ? string.Join(", ", e.Sleep) : null, "None listed");
        s.Put("display.edid", e.Version + (e.Damaged ? " (some of it is damaged)" : ""));
        s.Put("display.blocks", $"{e.Blocks} {(e.Blocks == 1 ? "block" : "blocks")} of 128 bytes{(e.Extensions.Count > 0 ? $": the first, {string.Join(", ", e.Extensions)}" : "")}");
        if (e.Audio.Count > 0) s.Put("display.audio", e.Audio); else s.Why("display.audio", No.Unsupported, "None: this screen takes no sound over this cable");
        if (e.Modes.Count > 0) s.Table("display.timings", ["Resolution", "Rate", "Pixel clock"], e.Modes.OrderByDescending(m => m.Width * m.Height).ThenByDescending(m => m.Hz)
            .Select(m => new object?[] { $"{m.Width} × {m.Height}{(m.Interlaced ? " interlaced" : "")}", $"{N(m.Hz)} Hz", m.PixelKhz > 0 ? $"{N(m.PixelKhz / 1000.0)} MHz" : null }));
        s.Table("display.raw", ["At", "Bytes"], Enumerable.Range(0, Math.Min(raw.Length, 512) / 16).Select(i => new object?[] { $"{i * 16:X3}h", Convert.ToHexString(raw, i * 16, 16).Chunk(2).Select(x => new string(x)).Aggregate((x, y) => $"{x} {y}") }));
    }

    // ----- How it runs now -----

    static void Now(FactSheet s, Screens.Path p, Edid? edid)
    {
        var (encoding, bits, auto) = Try<(uint? Encoding, uint? Bits, bool? AutoColor)>(() => Screens.Color(p));
        s.Put("display.bits", bits is >= 6 and <= 16 ? $"{bits}-bit" : null, No.Unsupported);
        s.Put("display.format", encoding switch { 0 => "RGB", 1 => "YCbCr 4:4:4", 2 => "YCbCr 4:2:2", 3 => "YCbCr 4:2:0", 4 => "Grey", _ => null }, No.Unsupported);
        string? hdr = Try(() => Screens.Hdr(p).Hdr);
        s.Put("display.hdr", hdr switch { "on" => "On", "off" => "Off", _ => edid?.Hdr.Contains("HDR10") == true ? "Off: Windows can't use it on this connection" : "This screen can't" });
        if (auto is bool matching) s.Put("display.autoColor", matching);
        if (hdr == "on") s.Put("display.white2", Try(() => Screens.White(p)) is double nits ? $"{N(nits)} nits" : null, No.Unsupported);
        else s.Why("display.white2", No.Unsupported, "HDR is off");
        s.Put("display.scaling", Try<int?>(() => Screens.Scale(p).Now) is int percent ? (double)percent : null, No.Unsupported);
    }

    static string Plug(uint tech) => tech switch { 0 => "VGA", 4 => "DVI", 5 => "HDMI", 10 => "DisplayPort", 11 => "Built in (embedded DisplayPort)", 6 or 13 or 0x80000000 => "Built in", 15 => "Wireless (Miracast)", 16 or 17 => "None: it's a screen made by software", 18 => "USB-C (DisplayPort inside)", _ => "Windows doesn't name it" };

    [DllImport("gdi32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateDCW(string driver, string? device, string? port, IntPtr mode);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll", CharSet = CharSet.Unicode)] static extern bool GetICMProfileW(IntPtr dc, ref uint size, [Out] char[] file);

    static string? Profile(string gdi)
    {
        IntPtr dc = CreateDCW(gdi, null, null, IntPtr.Zero);
        if (dc == IntPtr.Zero) return null;
        try
        {
            var file = new char[520];
            uint size = (uint)file.Length;
            if (!GetICMProfileW(dc, ref size, file)) return null;
            string name = Path.GetFileName(new string(file).Split('\0')[0]);
            return name.StartsWith("sRGB Color Space", StringComparison.OrdinalIgnoreCase) ? "Windows' own (sRGB)" : name.Length > 0 ? name : null;
        }
        finally { DeleteDC(dc); }
    }

    // ----- Why the rest has no value -----

    static readonly string[] FromScreen = ["maker", "model", "size", "area", "panelPart", "made", "id", "serial", "range", "adaptive", "freesync", "hdmiVrr", "panelBits", "gamma", "primaries", "hdrKinds", "dolby", "nits", "frameNits", "minNits", "wide", "tmds", "hdmi", "lines", "maxPixel", "sleep", "edid", "blocks", "audio", "timings", "raw"];

    /// `silent`: why NVIDIA's driver said nothing. Public for the self-test.
    public static void Rest(FactSheet s, uint tech, bool nvidia, string? silent, bool knows)
    {
        s.Why("display.kind", No.Unsupported, "No screen tells a PC this. Its maker's page does");
        s.WhyAll(FromScreen.Select(f => "display." + f), No.Unsupported, knows ? "This screen doesn't say" : "This screen gave Windows no note about itself (its EDID)");
        bool hdmi = tech == 5, dp = tech is 10 or 11 or 18;
        // HDMI has no speed for a PC to read back, so the screen's own limit is what there is.
        if (hdmi && s.Has("display.tmds")) s.Put("display.linkMax", s.Facts["display.tmds"].GetValue<string>());
        string link = hdmi ? "HDMI doesn't tell a PC how fast the cable runs" : !dp ? "This kind of connection has none to report" : silent ?? (nvidia ? "NVIDIA's driver didn't answer for this screen" : "Only NVIDIA's driver tells apps this");
        s.Why("display.link", No.Unsupported, link).Why("display.linkMax", No.Unsupported, link);
        s.Why("display.gsync", No.Unsupported, nvidia ? silent ?? "NVIDIA's driver didn't answer for this screen" : "This screen isn't on an NVIDIA card");
        s.Why("display.vrr", No.Unsupported, nvidia ? silent ?? "NVIDIA's driver didn't answer for this screen" : "Only NVIDIA's driver tells apps this. AMD and Intel show it in their own");
        s.Why("display.hdcp", No.Unsupported, "Windows only tells the app that plays the film");
        s.Why("display.autoColor", No.Unsupported, "Windows doesn't offer it here");
        s.Why("display.profile", No.Unsupported, "None set");
        s.WhyAll(PartFacts.Fields("display"), No.Unsupported, "Windows doesn't say");
    }

    // ----- Makers -----

    /// The maker behind the three letters every screen carries (the PNP ids of UEFI's registry), as people know it. Laptop panels are made by the ones at the end.
    public static string? MakerOf(string pnp) => pnp switch
    {
        "GSM" or "LGE" => "LG", "SAM" or "SEC" or "SEM" => "Samsung", "DEL" => "Dell", "ACR" => "Acer", "AUS" or "ACI" => "ASUS", "HPN" or "HWP" or "HPQ" or "HPC" => "HP", "LEN" or "LNV" => "Lenovo", "PHL" => "Philips", "AOC" => "AOC",
        "IVM" => "iiyama", "VSC" => "ViewSonic", "BNQ" => "BenQ", "MSI" => "MSI", "GBT" => "Gigabyte", "ENC" => "EIZO", "SNY" => "Sony", "NEC" => "NEC", "SPT" => "Sceptre", "HKC" => "HKC", "FUS" or "FUJ" => "Fujitsu", "VIZ" => "Vizio", "TCL" => "TCL",
        "HEC" or "HIS" => "Hisense", "MEI" => "Panasonic", "TSB" => "Toshiba", "APP" => "Apple", "XMI" or "XMD" => "Xiaomi", "WAC" => "Wacom", "HSD" or "HSP" or "HSG" => "HannStar", "AOP" => "AOpen", "PLN" => "Planar", "HWV" => "Huawei", "ASR" => "ASRock",
        "CRM" => "Corsair", "MSH" => "Microsoft", "RZR" => "Razer", "NIX" => "Nixeus", "KTC" => "KTC", "PXO" or "WAM" or "ICB" or "PNS" => "Pixio", "VTK" => "Viotek", "IOC" => "INNOCN", "ONN" => "onn.", "DON" => "Denon", "ONK" => "Onkyo", "PIO" => "Pioneer",
        "YMH" => "Yamaha", "MJI" => "Marantz", "OTM" => "Optoma", "EPI" or "ENV" => "Envision", "WET" or "WDT" => "Westinghouse", "PKB" => "Packard Bell", "MED" or "MEC" => "Medion", "ELO" => "Elo", "DGV" => "Deco Gear", "MPC" => "Monoprice", "EVE" => "Dough", "HAR" or "HRE" => "Haier",
        "BOE" => "BOE", "AUO" => "AU Optronics", "LGD" => "LG Display", "CMN" or "CMI" or "CMO" or "INX" => "Innolux", "SDC" => "Samsung Display", "SHP" => "Sharp", "IVO" => "InfoVision", "CSO" or "CSW" => "CSOT", "JDI" => "Japan Display", "NCP" or "PDA" => "Panda", "TMX" or "TMA" => "Tianma",
        _ => null,
    };

    public static IEnumerable<string> SelfChecks()
    {
        if (InstanceOf(@"\\?\DISPLAY#GSM5BBF#5&2f1a3b4c&0&UID4352#{e6f07b5f-ee97-4a90-b076-33f57bf4eaa7}") != @"DISPLAY\GSM5BBF\5&2f1a3b4c&0&UID4352" || InstanceOf(@"\\?\ROOT#x") != null || InstanceOf(@"\\?\DISPLAY#..\..\x#1#") != null) yield return "a screen's device path was read wrong";
        // LG's 165 Hz mode, and a virtual machine's screen, whose driver writes a number just under the top of 32 bits for each figure it has none for.
        if (Native.Signal.Of(645_000_000, 244_318, 1, 164_958, 1000, 2560, 1440, 2640, 1481) is not { PixelHz: 645e6, FrameHz: 164.958 }) yield return "a screen's signal reads wrong";
        if (Native.Signal.Of(uint.MaxValue - 1, uint.MaxValue - 1, uint.MaxValue - 1, uint.MaxValue - 1, uint.MaxValue - 1, 1024, 768, 1024, 768) is { } made) yield return $"a screen with no signal of its own runs at {made.FrameHz} Hz and {made.PixelHz / 1e6} MHz";
        foreach (var problem in EdidVectors.Checks()) yield return problem;
    }
}

public sealed unsafe partial class NvApi
{
    /// A DisplayPort lane's speed by name (NV_DP_LINK_RATE): the code is in steps of 0.27 Gb/s.
    static string RateName(uint code) => code switch { 6 => "RBR", 0xA => "HBR", 0x14 => "HBR2", 0x1E => "HBR3", _ => $"{(code * 0.27).ToString("0.##", System.Globalization.CultureInfo.InvariantCulture)} Gb/s a lane" };

    /// "HBR3, 4 lanes (32.4 Gb/s)", or null when the driver gives figures DisplayPort doesn't have.
    internal static string? LinkWords(uint code, uint lanes) =>
        code is >= 6 and <= 0x1E && lanes is 1 or 2 or 4 ? $"{RateName(code)}, {lanes} {(lanes == 1 ? "lane" : "lanes")} ({(code * 0.27 * lanes).ToString("0.##", System.Globalization.CultureInfo.InvariantCulture)} Gb/s)" : null;

    /// What the driver knows of a screen by its Windows name (\\.\DISPLAY1). Why it couldn't say, or null.
    internal static string? Screen(FactSheet s, string gdi)
    {
        NvApi api;
        try { api = Open(); } catch (RigException e) { return e.Message.TrimEnd('.'); }
        uint id = 0;
        IntPtr find = api.query(0xAE457190), port = api.query(0xC64FF367), can = api.query(0x3B05C7E1), vrr = api.query(0xDF8FDA57);
        if (find == IntPtr.Zero) return "NVIDIA's driver is too old for this";
        var name = System.Text.Encoding.ASCII.GetBytes(gdi + "\0");
        fixed (byte* n = name) if (((delegate* unmanaged<byte*, uint*, int>)find)(n, &id) != 0) return "NVIDIA's driver doesn't list this screen";

        // NV_DISPLAY_PORT_INFO: version, DPCD version, most rate and lanes, rate and lanes now, format, range, colorimetry, bits, then flags.
        var dp = stackalloc uint[11];
        new Span<uint>(dp, 11).Clear();
        dp[0] = 44 | 2 << 16;
        if (port != IntPtr.Zero && ((delegate* unmanaged<IntPtr, uint, uint*, int>)port)(IntPtr.Zero, id, dp) == 0 && (dp[10] & 1) != 0)
        {
            string version = dp[1] is >= 0x10 and <= 0x21 ? $", DisplayPort {dp[1] >> 4}.{dp[1] & 15}" : "";
            s.If("display.link", LinkWords(dp[4], dp[5]));
            s.If("display.linkMax", LinkWords(dp[2], dp[3]) is string most ? most + version : null);
        }

        // NV_MONITOR_CAPABILITIES, 68 bytes: its size again at 4, what's asked at 8 (0x1002, the general ones), whether that's there at 16, the answer at 17.
        var b = stackalloc byte[68];
        new Span<byte>(b, 68).Clear();
        *(uint*)b = 68 | 1 << 16;
        *(ushort*)(b + 4) = 68;
        *(uint*)(b + 8) = 0x1002;
        if (can != IntPtr.Zero && ((delegate* unmanaged<uint, byte*, int>)can)(id, b) == 0 && (b[16] & 1) != 0) s.Put("display.gsync", GsyncWords(b[17]));

        // NV_GET_VRR_INFO: 24 bytes, the flags at 4: on now, could be, asked for, indicator, the screen itself in it.
        var v = stackalloc uint[6];
        new Span<uint>(v, 6).Clear();
        v[0] = 24 | 1 << 16;
        if (vrr != IntPtr.Zero && ((delegate* unmanaged<uint, uint*, int>)vrr)(id, v) == 0) s.Put("display.vrr", (v[1] & 0x11) != 0 ? "On" : (v[1] & 2) != 0 ? "Ready, nothing is using it" : "Off");
        return null;
    }

    /// NV_MONITOR_CAPS_GENERIC: bit 0 variable refresh, bit 2 NVIDIA's own chip inside.
    internal static string GsyncWords(byte caps) => (caps & 4) != 0 ? "G-SYNC, with NVIDIA's own chip inside" : (caps & 1) != 0 ? "Yes, as G-SYNC Compatible" : "No: the driver sees no variable refresh";
}
