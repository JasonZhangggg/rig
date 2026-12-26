// A screen's own description of itself, its EDID: who made it, its size, its colors, the refresh rates it takes and what
// its sockets can do. Every screen hands one to the graphics card, and Windows keeps a copy. This only reads the bytes
// (VESA E-EDID 1.4, CTA-861, HDMI 2.1's block in it, DisplayID 1.3 and 2.1); Screens' calls are in ScreenFacts.cs.
//
// A screen writes these bytes itself and many get some wrong, so every length is checked against what's there, and a
// figure no screen can have is left out.

using System.Text;

namespace Rig.Helper;

/// One picture mode the screen lists. PixelKhz is 0 where only its size and rate are known.
public sealed record EdidMode(int Width, int Height, double Hz, long PixelKhz, bool Interlaced = false, bool Native = false);

public sealed class Edid
{
    public string Pnp = "", Id = "", Version = "";
    public string? Name, Serial, Text, Made;
    public bool Digital;
    public string? Socket;
    public int? Bits;
    /// Millimetres, and whole centimetres from the first block when nothing says it finer.
    public (double W, double H)? SizeMm;
    public double? Gamma;
    public (string Name, double X, double Y)[]? Colors;
    public bool? SrgbDefault;
    public readonly List<string> Formats = [], Sleep = [], Colorimetry = [], Hdr = [], Audio = [], HdmiCan = [], Extensions = [];
    public readonly List<EdidMode> Modes = [];
    /// What the screen says it can follow: slowest and fastest refresh in Hz, line rate in kHz, pixels in MHz.
    public (double Low, double High)? Refresh;
    public (int Low, int High)? Lines;
    public int? MaxPixelMhz;
    public (double Low, double High)? FreeSync, HdmiVrr, AdaptiveSync, Seamless;
    public double? Nits, FrameNits, MinNits;
    public bool DolbyVision, Hdr10Plus;
    public int? TmdsMhz;
    /// Gb/s in all of HDMI 2.1's lanes, how many lanes, and the most its compression takes.
    public (int Gbps, int Lanes, int Each)? Frl;
    public bool HasHdmi, HasHdmiForum;
    public int Blocks;
    public bool Damaged;

    static int U16(ReadOnlySpan<byte> b, int at) => b[at] | b[at + 1] << 8;

    public static Edid? Parse(ReadOnlySpan<byte> b)
    {
        if (b.Length < 128 || !b[..8].SequenceEqual((ReadOnlySpan<byte>)[0, 255, 255, 255, 255, 255, 255, 0])) return null;
        var e = new Edid { Damaged = !Sums(b[..128]) };
        e.Base(b[..128]);
        // The count of blocks after the first is the last byte but one. A screen with more than one HDMI can count again in the
        // first of them (HF-EEODB), since old players choke on more than one.
        int blocks = Math.Min(b[126], b.Length / 128 - 1);
        if (b.Length >= 256 && b[128] == 2 && b[126] == 1) blocks = Math.Min(Override(b.Slice(128, 128)) ?? blocks, b.Length / 128 - 1);
        e.Blocks = 1 + blocks;
        for (int i = 1; i <= blocks; i++)
        {
            var x = b.Slice(i * 128, 128);
            if (!Sums(x)) e.Damaged = true;
            if (x[0] == 2) { e.Extensions.Add("CTA-861"); e.Cta(x); }
            else if (x[0] == 0x70) { e.Extensions.Add($"DisplayID {x[1] >> 4}.{x[1] & 15}"); e.DisplayId(x[1..127]); }
            else if (x[0] is 0x10) e.Extensions.Add("Video timings");
            else if (x[0] is 0x40) e.Extensions.Add("DisplayInfo");
            else if (x[0] is 0x50) e.Extensions.Add("Localized text");
            else if (x[0] is not (0 or 0xF0)) e.Extensions.Add($"Block {x[0]:X2}h");
        }
        return e;
    }

    static bool Sums(ReadOnlySpan<byte> block) { int sum = 0; foreach (byte x in block) sum += x; return (sum & 255) == 0; }

    static int? Override(ReadOnlySpan<byte> x)
    {
        int end = Math.Min((int)x[2], 127);
        for (int i = 4; i < end; i += 1 + (x[i] & 31)) if (x[i] >> 5 == 7 && (x[i] & 31) == 2 && i + 2 < end && x[i + 1] == 0x78) return x[i + 2];
        return null;
    }

    // ----- The first block -----

    void Base(ReadOnlySpan<byte> b)
    {
        // Three letters of five bits each, 1 for A.
        int m = b[8] << 8 | b[9];
        char L(int shift) => (m >> shift & 31) is >= 1 and <= 26 and var n ? (char)('A' + n - 1) : '?';
        Pnp = $"{L(10)}{L(5)}{L(0)}";
        Id = $"{Pnp}{U16(b, 10):X4}";
        Version = $"{b[18]}.{b[19]}";
        long serial = BitConverter.ToUInt32(b[12..]);
        if (serial is not (0 or 0x01010101 or 0xFFFFFFFF)) Serial = serial.ToString(System.Globalization.CultureInfo.InvariantCulture);
        int year = 1990 + b[17];
        if (b[17] >= 3 && year <= DateTime.UtcNow.Year + 1) Made = b[16] == 255 ? $"{year} model" : b[16] is >= 1 and <= 54 ? $"Week {b[16]}, {year}" : $"{year}";
        bool four = b[18] == 1 && b[19] >= 4;
        Digital = (b[20] & 128) != 0;
        if (Digital && four)
        {
            Bits = (b[20] >> 4 & 7) is >= 1 and <= 6 and var d ? 4 + 2 * d : null;
            Socket = (b[20] & 15) switch { 1 => "DVI", 2 or 3 => "HDMI", 4 => "MDDI", 5 => "DisplayPort", _ => null };
        }
        // One of the two may be zero, and TVs like to say 160 by 90: a shape, and not a size.
        if (b[21] > 0 && b[22] > 0 && (b[21], b[22]) is not ((160, 90) or (16, 9) or (16, 10))) SizeMm = (b[21] * 10, b[22] * 10);
        if (b[23] != 255) Gamma = Math.Round((b[23] + 100) / 100.0, 2);
        if ((b[24] & 128) != 0) Sleep.Add("Standby");
        if ((b[24] & 64) != 0) Sleep.Add("Suspend");
        if ((b[24] & 32) != 0) Sleep.Add("Off");
        if (Digital)
        {
            Formats.Add("RGB");
            if (four && (b[24] & 8) != 0) Formats.Add("YCbCr 4:4:4");
            if (four && (b[24] & 16) != 0) Formats.Add("YCbCr 4:2:2");
        }
        SrgbDefault = (b[24] & 4) != 0;
        // Ten bits each: the high eight at 27 to 34, the low two packed in 25 and 26.
        double C(ReadOnlySpan<byte> x, int hi, int low, int shift) => (x[hi] << 2 | x[low] >> shift & 3) / 1024.0;
        Take([("Red", C(b, 27, 25, 6), C(b, 28, 25, 4)), ("Green", C(b, 29, 25, 2), C(b, 30, 25, 0)), ("Blue", C(b, 31, 26, 6), C(b, 32, 26, 4)), ("White", C(b, 33, 26, 2), C(b, 34, 26, 0))]);

        for (int i = 0; i < 16; i++) if ((b[35 + i / 8] >> (7 - i % 8) & 1) != 0 && Old[i] is { } o) Add(o);
        if ((b[37] & 128) != 0) Add(new(1152, 870, 75.062, 100_000));
        for (int i = 38; i < 54; i += 2)
        {
            if (b[i] == 1 && b[i + 1] == 1 || b[i] == 0) continue;
            int w = (b[i] + 31) * 8;
            int h = (b[i + 1] >> 6) switch { 0 => four || b[19] == 3 ? w * 10 / 16 : w, 1 => w * 3 / 4, 2 => w * 4 / 5, _ => w * 9 / 16 };
            Add(new(w, h, 60 + (b[i + 1] & 63), 0));
        }
        for (int i = 54; i < 126; i += 18)
        {
            var d = b.Slice(i, 18);
            if (d[0] != 0 || d[1] != 0) { Timing(d, i == 54); continue; }
            switch (d[3])
            {
                case 0xFF: Serial = Words(d[5..]) ?? Serial; break;
                case 0xFE: if (Words(d[5..]) is string t && t.Length >= 5 && t.Any(char.IsAsciiDigit) && t.Length > (Text?.Length ?? 0)) Text = t; break;
                case 0xFC: Name ??= Words(d[5..]); break;
                case 0xFD: Limits(d); break;
            }
        }
    }

    void Take((string Name, double X, double Y)[] c)
    {
        // Real primaries make a wide triangle. Zeros, ones and a point aren't answers.
        double area = Math.Abs((c[1].X - c[0].X) * (c[2].Y - c[0].Y) - (c[2].X - c[0].X) * (c[1].Y - c[0].Y)) / 2;
        if (Colors == null && area > 0.03 && c.All(p => p.X is > 0 and < 0.8 && p.Y is > 0 and < 0.9)) Colors = c;
    }

    void Add(EdidMode m)
    {
        if (m.Width is < 320 or > 16384 || m.Height is < 200 or > 16384 || m.Hz is < 10 or > 1100) return;
        int at = Modes.FindIndex(x => x.Width == m.Width && x.Height == m.Height && Math.Abs(x.Hz - m.Hz) < 0.12 && x.Interlaced == m.Interlaced);
        // The same mode twice: the one that says its pixel clock is worth more.
        if (at < 0) Modes.Add(m);
        else Modes[at] = Modes[at] with { PixelKhz = Modes[at].PixelKhz > 0 ? Modes[at].PixelKhz : m.PixelKhz, Hz = Modes[at].PixelKhz > 0 ? Modes[at].Hz : m.Hz, Native = Modes[at].Native || m.Native };
    }

    /// A detailed timing descriptor: 18 bytes.
    void Timing(ReadOnlySpan<byte> d, bool native)
    {
        long khz = U16(d, 0) * 10L;
        int w = d[2] | (d[4] & 0xF0) << 4, wide = w + (d[3] | (d[4] & 15) << 8), h = d[5] | (d[7] & 0xF0) << 4, tall = h + (d[6] | (d[7] & 15) << 8);
        if (khz == 0 || w == 0 || h == 0 || wide <= 0 || tall <= 0) return;
        bool interlaced = (d[17] & 128) != 0;
        Add(new(w, interlaced ? h * 2 : h, Hz(khz, wide, tall, interlaced), khz, interlaced, native));
        double mmW = d[12] | (d[14] & 0xF0) << 4, mmH = d[13] | (d[14] & 15) << 8;
        // The size in the timing is to the millimetre. Some makers put a shape there (16 by 9) or another size, so it has to agree with the first.
        if (native && SizeMm is { } cm && Math.Abs(mmW - cm.W) <= 12 && Math.Abs(mmH - cm.H) <= 12) SizeMm = (mmW, mmH);
    }
    /// An interlaced mode counts the lines of one field, which has half a line more than it says.
    static double Hz(long khz, int wide, int tall, bool interlaced) => Math.Round(khz * 1000.0 / (wide * (interlaced ? tall + 0.5 : tall)), 3);

    void Limits(ReadOnlySpan<byte> d)
    {
        // EDID 1.4 adds 255 to a figure too big for its byte: two flags for the refresh, two for the lines.
        int low = d[5] + ((d[4] & 3) == 3 ? 255 : 0), high = d[6] + ((d[4] & 2) != 0 ? 255 : 0), linesLow = d[7] + ((d[4] & 12) == 12 ? 255 : 0), linesHigh = d[8] + ((d[4] & 8) != 0 ? 255 : 0);
        if (low is > 0 and < 1000 && high >= low && high <= 1000) Refresh = (low, high);
        if (linesLow > 0 && linesHigh >= linesLow) Lines = (linesLow, linesHigh);
        if (d[9] is > 0 and < 255) MaxPixelMhz = d[9] * 10;
    }

    static string? Words(ReadOnlySpan<byte> b)
    {
        int end = b.IndexOf((byte)10);
        string t = Encoding.Latin1.GetString(end < 0 ? b : b[..end]).Trim('\0', ' ');
        t = new string(t.Where(c => c is >= ' ' and < (char)127).ToArray()).Trim();
        return t.Length == 0 || t.All(c => c is '0' or '-' or '.') ? null : t;
    }

    // The 16 old PC modes the first block has a bit for (VESA DMT); interlaced 1024 x 768 is left out.
    static readonly EdidMode?[] Old =
    [
        new(720, 400, 70, 28_320), new(720, 400, 88, 35_500), new(640, 480, 59.94, 25_175), new(640, 480, 67, 30_240), new(640, 480, 72.809, 31_500), new(640, 480, 75, 31_500), new(800, 600, 56.25, 36_000), new(800, 600, 60.317, 40_000),
        new(800, 600, 72.188, 50_000), new(800, 600, 75, 49_500), new(832, 624, 75, 57_284), null, new(1024, 768, 60.004, 65_000), new(1024, 768, 70.069, 75_000), new(1024, 768, 75.029, 78_750), new(1280, 1024, 75.025, 135_000),
    ];

    // ----- CTA-861: what TVs and HDMI add -----

    /// Width, height, refresh and pixel clock in kHz of the numbered TV modes screens list (CTA-861's table of VICs). Negative heights are interlaced.
    static readonly Dictionary<int, (int W, int H, double Hz, long Khz)> Vics = new()
    {
        [1] = (640, 480, 59.94, 25_175), [2] = (720, 480, 59.94, 27_000), [3] = (720, 480, 59.94, 27_000), [4] = (1280, 720, 60, 74_250), [5] = (1920, -1080, 60, 74_250), [6] = (1440, -480, 59.94, 27_000), [7] = (1440, -480, 59.94, 27_000),
        [14] = (1440, 480, 59.94, 54_000), [15] = (1440, 480, 59.94, 54_000), [16] = (1920, 1080, 60, 148_500), [17] = (720, 576, 50, 27_000), [18] = (720, 576, 50, 27_000), [19] = (1280, 720, 50, 74_250), [20] = (1920, -1080, 50, 74_250),
        [21] = (1440, -576, 50, 27_000), [22] = (1440, -576, 50, 27_000), [29] = (1440, 576, 50, 54_000), [30] = (1440, 576, 50, 54_000), [31] = (1920, 1080, 50, 148_500), [32] = (1920, 1080, 24, 74_250), [33] = (1920, 1080, 25, 74_250), [34] = (1920, 1080, 30, 74_250),
        [41] = (1280, 720, 100, 148_500), [47] = (1280, 720, 120, 148_500), [63] = (1920, 1080, 120, 297_000), [64] = (1920, 1080, 100, 297_000), [76] = (1920, 1080, 60, 148_500), [77] = (1920, 1080, 100, 297_000), [78] = (1920, 1080, 120, 297_000),
        [89] = (2560, 1080, 50, 185_625), [90] = (2560, 1080, 60, 198_000), [91] = (2560, 1080, 100, 371_250), [92] = (2560, 1080, 120, 495_000), [93] = (3840, 2160, 24, 297_000), [94] = (3840, 2160, 25, 297_000), [95] = (3840, 2160, 30, 297_000),
        [96] = (3840, 2160, 50, 594_000), [97] = (3840, 2160, 60, 594_000), [98] = (4096, 2160, 24, 297_000), [99] = (4096, 2160, 25, 297_000), [100] = (4096, 2160, 30, 297_000), [101] = (4096, 2160, 50, 594_000), [102] = (4096, 2160, 60, 594_000),
        [106] = (3840, 2160, 50, 594_000), [107] = (3840, 2160, 60, 594_000), [117] = (3840, 2160, 100, 1_188_000), [118] = (3840, 2160, 120, 1_188_000), [119] = (3840, 2160, 100, 1_188_000), [120] = (3840, 2160, 120, 1_188_000),
        [126] = (5120, 2160, 60, 0), [127] = (5120, 2160, 100, 0), [193] = (5120, 2160, 120, 0), [198] = (7680, 4320, 50, 0), [199] = (7680, 4320, 60, 0), [200] = (7680, 4320, 100, 0), [201] = (7680, 4320, 120, 0),
        [218] = (4096, 2160, 100, 1_188_000), [219] = (4096, 2160, 120, 1_188_000),
    };

    void Cta(ReadOnlySpan<byte> x)
    {
        // Byte 2 is where the timings start: 4 when there are no data blocks before them, 0 when there are neither.
        int timings = x[2] is 0 or > 127 ? 127 : x[2];
        if (x[1] >= 2)
        {
            if ((x[3] & 32) != 0) Once(Formats, "YCbCr 4:4:4");
            if ((x[3] & 16) != 0) Once(Formats, "YCbCr 4:2:2");
        }
        if (x[1] >= 3) CtaBlocks(x[4..127], Math.Max(0, timings - 4));
        for (int i = timings; x[2] >= 4 && i + 18 <= 127; i += 18) { if (x[i] == 0 && x[i + 1] == 0) break; Timing(x.Slice(i, 18), false); }
    }

    /// The data blocks that start before `end`. Some screens let the last one run on past it.
    void CtaBlocks(ReadOnlySpan<byte> all, int end)
    {
        for (int i = 0; i < end; i += 1 + (all[i] & 31))
        {
            int len = all[i] & 31;
            if (i + 1 + len > all.Length) { Damaged = true; return; }
            var d = all.Slice(i + 1, len);
            switch (all[i] >> 5)
            {
                case 1: for (int k = 0; k + 3 <= len; k += 3) Sound(d.Slice(k, 3)); break;
                // From 129 to 192 the top bit marks a mode the panel really has, and isn't part of the number.
                case 2: foreach (byte v in d) if (Vics.TryGetValue(v is >= 129 and <= 192 ? v & 127 : v, out var m)) Add(new(m.W, Math.Abs(m.H), m.Hz, m.Khz, m.H < 0)); break;
                case 3 when len >= 3: Vendor(d[0] | d[1] << 8 | d[2] << 16, d[3..]); break;
                case 7 when len >= 1: Extended(d[0], d[1..]); break;
            }
        }
    }

    static void Once(List<string> list, string s) { if (!list.Contains(s)) list.Add(s); }

    static readonly string?[] SoundKinds = [null, "PCM", "Dolby Digital (AC-3)", "MPEG-1", "MP3", "MPEG-2", "AAC", "DTS", "ATRAC", "One Bit Audio (SACD)", "Dolby Digital Plus", "DTS-HD", "Dolby TrueHD (MAT)", "DST", "WMA Pro", null];

    void Sound(ReadOnlySpan<byte> s)
    {
        int kind = s[0] >> 3 & 15;
        if (SoundKinds[kind] is not string name) return;
        string[] rates = ["32", "44.1", "48", "88.2", "96", "176.4", "192"];
        int at = s[1], deep = s[2];
        var has = rates.Where((_, i) => (at >> i & 1) != 0).ToList();
        string bits = kind == 1 ? string.Join(", ", new[] { 16, 20, 24 }.Where((_, i) => (deep >> i & 1) != 0)) : "";
        int channels = (s[0] & 7) + 1;
        Once(Audio, $"{name}, {(channels == 2 ? "stereo" : $"{channels} channels")}{(has.Count > 0 ? $", {string.Join(", ", has)} kHz" : "")}{(bits.Length > 0 ? $", {bits} bit" : "")}");
    }

    void Vendor(int maker, ReadOnlySpan<byte> d)
    {
        // HDMI's own (HDMI 1.4b, section 8.3.2): the address, what deep color it takes, then the fastest TMDS clock in 5 MHz steps.
        if (maker == 0x000C03)
        {
            HasHdmi = true;
            if (d.Length > 3)
            {
                string deep = string.Join(", ", new[] { ((d[2] & 16) != 0, "30"), ((d[2] & 32) != 0, "36"), ((d[2] & 64) != 0, "48") }.Where(x => x.Item1).Select(x => x.Item2));
                if (deep.Length > 0) Once(HdmiCan, $"Deep color ({deep} bits a pixel)");
                if (d[3] > 0) TmdsMhz = Math.Max(TmdsMhz ?? 0, d[3] * 5);
                // The first 4K modes, which HDMI 1.4 numbered itself. They sit after two or four bytes of delays, when those are there.
                int at = 5 + (d.Length > 4 ? ((d[4] & 128) != 0 ? 2 : 0) + ((d[4] & 64) != 0 ? 2 : 0) : 0);
                if (d.Length > at + 1 && (d[4] & 32) != 0)
                    foreach (byte v in d.Slice(at + 2, Math.Min(d[at + 1] >> 5, d.Length - at - 2)))
                        if (v is >= 1 and <= 4) Add(v == 4 ? new(4096, 2160, 24, 297_000) : new(3840, 2160, v switch { 1 => 30, 2 => 25, _ => 24 }, 297_000));
            }
        }
        else if (maker == 0xC45DD8) Forum(d);
        // AMD's (FreeSync over HDMI and DisplayPort): its version, then the slowest and fastest refresh. Version 3 repeats the fastest with ten bits, for screens past 255 Hz.
        else if (maker == 0x00001A && d.Length >= 4)
        {
            int low = d[2], high = d[0] >= 3 && d.Length >= 12 && U16(d, 10) is > 0 and <= 1023 and var more ? more : d[3];
            if (low is > 0 and < 250 && high > low) FreeSync = (low, high);
        }
    }

    /// HDMI Forum's block (HDMI 2.1, table 10-6): the faster signalling, the variable refresh and the compression.
    void Forum(ReadOnlySpan<byte> d)
    {
        if (d.Length < 4) return;
        HasHdmi = HasHdmiForum = true;
        if (d[1] > 0) TmdsMhz = Math.Max(TmdsMhz ?? 0, d[1] * 5);
        Frl = (d[3] >> 4) switch { 1 => (9, 3, 3), 2 => (18, 3, 6), 3 => (24, 4, 6), 4 => (32, 4, 8), 5 => (40, 4, 10), 6 => (48, 4, 12), _ => Frl };
        if (d.Length > 4)
        {
            if ((d[4] & 2) != 0) Once(HdmiCan, "Auto low latency mode (ALLM)");
            if ((d[4] & 64) != 0) Once(HdmiCan, "Quick media switching (QMS)");
        }
        if (d.Length > 6)
        {
            int low = d[5] & 63, high = (d[5] & 0xC0) << 2 | d[6];
            // A zero for the fastest means its usual fastest.
            if (low >= 20) HdmiVrr = (low, high >= 100 ? high : 0);
        }
        if (d.Length > 7 && (d[7] & 128) != 0) Once(HdmiCan, "Display Stream Compression (DSC)");
    }

    void Extended(int tag, ReadOnlySpan<byte> d)
    {
        switch (tag)
        {
            case 1 when d.Length >= 3:
                int maker = d[0] | d[1] << 8 | d[2] << 16;
                if (maker == 0x00D046) DolbyVision = true;
                if (maker == 0x90848B) Hdr10Plus = true;
                break;
            case 5 when d.Length >= 1:
                string[] spaces = ["xvYCC 601", "xvYCC 709", "sYCC 601", "opYCC 601", "opRGB", "BT.2020 cYCC", "BT.2020 YCC", "BT.2020 RGB"];
                for (int i = 0; i < 8; i++) if ((d[0] >> i & 1) != 0) Once(Colorimetry, spaces[i]);
                if (d.Length > 1 && (d[1] & 128) != 0) Once(Colorimetry, "DCI-P3");
                break;
            case 6 when d.Length >= 1:
                if ((d[0] & 4) != 0) Once(Hdr, "HDR10");
                if ((d[0] & 8) != 0) Once(Hdr, "HLG");
                // CTA-861.3: 50 x 2^(code/32) for the brightest, and the darkest as a share of it.
                if (d.Length > 2 && d[2] > 0) Nits = Math.Round(50 * Math.Pow(2, d[2] / 32.0));
                if (d.Length > 3 && d[3] > 0) FrameNits = Math.Round(50 * Math.Pow(2, d[3] / 32.0));
                if (d.Length > 4 && d[2] > 0) MinNits = Math.Round(50 * Math.Pow(2, d[2] / 32.0) * Math.Pow(d[4] / 255.0, 2) / 100, 4);
                break;
            case 7: Once(Hdr, "HDR with changing metadata"); break;
            case 14: foreach (byte v in d) if (Vics.TryGetValue(v is >= 129 and <= 192 ? v & 127 : v, out var m)) Add(new(m.W, Math.Abs(m.H), m.Hz, m.Khz, m.H < 0)); Once(Formats, "YCbCr 4:2:0"); break;
            case 15: Once(Formats, "YCbCr 4:2:0"); break;
            case 0x22 when d.Length >= 21: Detailed(d.Slice(1, 20), 1); break;
            case 0x79 when d.Length >= 2: Forum(d[2..]); break;
        }
    }

    // ----- DisplayID -----

    /// From the version byte on: version, length, what it is, how many more, then the blocks.
    void DisplayId(ReadOnlySpan<byte> x)
    {
        if (x.Length < 5) return;
        var all = x.Slice(4, Math.Min(x[1], x.Length - 4));
        for (int i = 0; i + 3 <= all.Length; i += 3 + all[i + 2])
        {
            int tag = all[i], rev = all[i + 1], len = all[i + 2];
            if (tag == 0 && len == 0) return;
            if (i + 3 + len > all.Length) { Damaged = true; return; }
            var d = all.Slice(i + 3, len);
            switch (tag)
            {
                // Type 1 counts its pixels in 10 kHz steps, type 7 in 1 kHz.
                case 0x03: for (int k = 0; k + 20 <= len; k += 20) Detailed(d.Slice(k, 20), 10); break;
                case 0x22: int each = 20 + (rev >> 4 & 7); for (int k = 0; k + each <= len; k += each) Detailed(d.Slice(k, 20), 1); break;
                case 0x81: CtaBlocks(d, len); break;
                case 0x01 when len >= 8: Size(U16(d, 0) / 10.0, U16(d, 2) / 10.0); break;
                case 0x21 when len >= 29:
                    double step = (rev & 128) != 0 ? 1 : 0.1;
                    Size(U16(d, 0) * step, U16(d, 2) * step);
                    double Twelve(ReadOnlySpan<byte> s, int at, bool y) => (y ? s[at + 1] >> 4 | s[at + 2] << 4 : s[at] | (s[at + 1] & 15) << 8) / 4096.0;
                    // Bit 7 of the features says these are CIE 1976 figures and not 1931's.
                    if ((d[8] & 64) == 0) Take([("Red", Twelve(d, 9, false), Twelve(d, 9, true)), ("Green", Twelve(d, 12, false), Twelve(d, 12, true)), ("Blue", Twelve(d, 15, false), Twelve(d, 15, true)), ("White", Twelve(d, 18, false), Twelve(d, 18, true))]);
                    Bits ??= (d[27] & 7) is >= 1 and <= 6 and var c ? 4 + 2 * c : null;
                    break;
                case 0x25 when len >= 9:
                    int low = d[6], high = d[7] + ((rev & 7) >= 1 ? (d[8] & 3) << 8 : 0);
                    if (low > 0 && high >= low) { Refresh ??= (low, high); if ((d[8] & 128) != 0) Seamless = (low, high); }
                    break;
                case 0x2B:
                    int size = 6 + (rev >> 4 & 7);
                    for (int k = 0; k + size <= len; k += size)
                    {
                        int from = d[k + 2], to = 1 + d[k + 3] + ((d[k + 4] & 3) << 8);
                        if (from > 0 && to > from && (AdaptiveSync is not { } was || to - from > was.High - was.Low)) AdaptiveSync = (from, to);
                    }
                    break;
            }
        }
    }

    void Size(double w, double h) { if (w is > 50 and < 6000 && h is > 50 and < 4000 && (SizeMm is not { } s || Math.Abs(s.W - w) <= 15 && Math.Abs(s.H - h) <= 15)) SizeMm = (Math.Round(w, 1), Math.Round(h, 1)); }

    void Detailed(ReadOnlySpan<byte> d, int step)
    {
        long khz = (long)((d[0] | d[1] << 8 | d[2] << 16) + 1) * step;
        int w = U16(d, 4) + 1, wide = w + U16(d, 6) + 1, h = U16(d, 12) + 1, tall = h + U16(d, 14) + 1;
        bool interlaced = (d[3] & 16) != 0;
        // Bit 7: the one it would rather have. The first block's own comes first.
        Add(new(w, interlaced ? h * 2 : h, Hz(khz, wide, tall, interlaced), khz, interlaced, (d[3] & 128) != 0 && !Modes.Any(m => m.Native)));
    }

    /// The mode the panel is made for. A very wide screen can put half its width in the first block, for players that don't
    /// read the rest; a mode with the glass's own shape is then the real one.
    public EdidMode? Native
    {
        get
        {
            var n = Modes.FirstOrDefault(m => m.Native && !m.Interlaced);
            if (n == null || SizeMm is not { } s) return n;
            double Off(EdidMode m) => Math.Abs((double)m.Width / m.Height / (s.W / s.H) - 1);
            return Off(n) > 0.15 && Modes.Where(m => !m.Interlaced && m.Width > n.Width && Off(m) < 0.04).MaxBy(m => m.Width) is { } wide ? wide : n;
        }
    }
    /// The fastest it lists at that size.
    public EdidMode? Best => Native is { } n ? Modes.Where(m => m.Width == n.Width && m.Height == n.Height && !m.Interlaced).MaxBy(m => m.Hz) : null;

    /// The clock of a mode the screen lists, for the rate it runs at. Windows rounds 164.96 to 165 and 59.95 to 59 or 60.
    public long? PixelKhz(int width, int height, double hz) => Modes.Where(m => m.Width == width && m.Height == height && m.PixelKhz > 0 && Math.Abs(m.Hz - hz) < 1.01).MinBy(m => Math.Abs(m.Hz - hz))?.PixelKhz;
}
