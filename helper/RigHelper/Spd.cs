// What a memory stick says about itself: the bytes of its SPD chip, decoded. No Windows or hardware calls here, so the
// self-test can check it with made-up sticks. The layouts are JEDEC's: 21-C annex L (4.1.2.L-5) for DDR4 and JESD400-5
// for DDR5. The makers' overclocking profiles sit in the bytes JEDEC leaves free: Intel's XMP 2.0 from byte 384 and
// XMP 3.0 from byte 640, AMD's EXPO from byte 832.

using System.Text;
using RAMSPDToolkit.SPD.Mappings;

namespace Rig.Helper;

public static class Spd
{
    /// One speed a stick lists: transfers a second (MT/s), the waits in clocks, and the volts it asks for. A DDR5 profile
    /// sets three voltages, which `Rails` writes out: the chips' (VDD), their data lines' (VDDQ) and the pump's (VPP).
    public sealed record Speed(string Name, int Rate, int Cl, int Rcd, int Rp, int Ras, int Rc, int? Rfc, double? Volts, string? Rails = null)
    {
        public string Timings => $"{Cl}-{Rcd}-{Rp}-{Ras}";
        /// From asking for data to getting it: a clock is 2000 / MT/s nanoseconds.
        public double Latency => Math.Round(2000.0 * Cl / Rate, 2);
    }

    /// One stick. Null is what it doesn't say.
    public sealed record Stick
    {
        public required string Type { get; init; }
        public string? Form, Maker, ChipMaker, Part, Serial, Made, Location, Revision, ChipRevision, Height, Thickness, Pmic, Xmp, Expo, SpdRevision;
        public double? Volts;
        /// Gigabits in one chip's die, dies in a package, how many bits wide a chip is, ranks, bank groups and banks in each.
        public int? DieGbit, Dies, ChipWidth, Ranks, BankGroups, Banks, Rows, Columns;
        public bool? Ecc, Spreader, Sensor, ChecksumOk;
        public List<int> Cas = [];
        public List<Speed> Jedec = [], Profiles = [];
        /// The shortest times it takes, in nanoseconds.
        public List<(string Name, double Ns)> Times = [];
    }

    // ----- Reading the fields -----

    static int U16(byte[] d, int at) => d[at] | d[at + 1] << 8;
    static bool Bit(int v, int n) => (v >> n & 1) == 1;
    static int Bits(int v, int from, int count) => v >> from & (1 << count) - 1;
    static T? Pick<T>(int i, params T[] list) where T : struct => i < list.Length ? list[i] : null;
    static string? Name(int i, params string[] list) => i < list.Length && list[i].Length > 0 ? list[i] : null;

    /// JEDEC's checksum of the base block (CRC-16, polynomial 0x1021).
    public static ushort Crc(ReadOnlySpan<byte> d)
    {
        int crc = 0;
        foreach (byte b in d)
        {
            crc ^= b << 8;
            for (int i = 0; i < 8; i++) crc = (crc & 0x8000) != 0 ? crc << 1 ^ 0x1021 : crc << 1;
        }
        return (ushort)crc;
    }

    /// A maker by its JEP106 code: how many continuation codes come before it, then its own byte, both with a parity bit.
    public static string? MakerOf(int continuation, int id)
    {
        if (id is 0 or 0xFF || continuation == 0xFF) return null;
        if (!ManufacturerMapping.ManufacturerBanks.TryGetValue((byte)((continuation & 0x7F) + 1), out var bank) || !bank.TryGetValue((byte)id, out string? name)) return null;
        return name switch
        {
            "SK Hynix" => "SK hynix", "Micron Technology" => "Micron", "Nanya Technology" => "Nanya", "G Skill Intl" => "G.Skill", "A-DATA Technology" => "ADATA",
            "Team Group Inc" => "TeamGroup", "Crucial Technology" => "Crucial", "Patriot Memory (PDP Systems)" => "Patriot", "Renesas Electronics" => "Renesas",
            "Montage Technology Group" => "Montage", "Richtek Power" => "Richtek", "Monolithic Power Systems Inc" => "MPS", "Anpec Electronics" => "Anpec",
            _ => name,
        };
    }

    static string? Text(byte[] d, int at, int length)
    {
        string s = new(d.AsSpan(at, length).ToArray().Select(b => b is >= 0x20 and < 0x7F ? (char)b : ' ').ToArray());
        return s.Trim() is { Length: > 1 } t ? t : null;
    }

    static string? SerialOf(byte[] d, int at) => d.AsSpan(at, 4).ToArray() is var b && b.All(x => x == 0) || b.All(x => x == 0xFF) ? null : Convert.ToHexString(b);

    /// The year and week, each written as two decimal digits: "Week 12, 2019".
    static string? MadeOf(int year, int week)
    {
        static int? Digits(int b) => (b >> 4) < 10 && (b & 15) < 10 ? (b >> 4) * 10 + (b & 15) : null;
        return Digits(year) is int y && Digits(week) is int w && w is >= 1 and <= 53 ? $"Week {w}, {2000 + y}" : null;
    }

    /// Codes that are often left empty: 0 and all ones say nothing.
    static string? Code(int b) => b is 0 or 0xFF ? null : $"{b:X2}h";

    /// The transfer rate a clock time stands for. Makers round the time, so 0.682 ns is the 2933 a stick is sold as: the
    /// nearest whole hundred or third of a hundred, when it's within a hundredth.
    public static int RateOf(double tckNs)
    {
        if (tckNs is <= 0.1 or > 5) return 0;
        double raw = 2000 / tckNs;
        double hundred = Math.Round(raw / 100) * 100, third = Math.Floor(Math.Round(raw * 3 / 400) * 400 / 3);
        double near = Math.Abs(raw - hundred) <= Math.Abs(raw - third) + 0.5 ? hundred : third;
        return (int)(Math.Abs(raw - near) <= raw / 100 ? near : Math.Round(raw));
    }

    /// Nanoseconds as clocks, rounded the way JEDEC says to, so a time that rounds a hair over a clock isn't a clock too many.
    static int Clocks(double ns, double tck, bool ddr5) => (int)(ddr5 ? Math.Floor(ns * 0.997 / tck + 1) : Math.Floor(ns / tck + 0.974));

    static Speed? SpeedOf(string name, double tck, double aa, double rcd, double rp, double ras, double rc, double rfc, double? volts, IReadOnlyList<int> cas, bool ddr5)
    {
        int rate = RateOf(tck);
        if (rate < 800 || rate > 20000 || aa <= 0 || rcd <= 0 || rp <= 0 || ras <= 0) return null;
        int need = Clocks(aa, tck, ddr5);
        // The lowest wait the stick says it can do that is long enough.
        int cl = cas.Where(c => c >= need).DefaultIfEmpty(0).Min();
        if (cl == 0 && cas.Count > 0 || cl == 0 && need > 80) return null;
        return new Speed(name, rate, cl == 0 ? need : cl, Clocks(rcd, tck, ddr5), Clocks(rp, tck, ddr5), Clocks(ras, tck, ddr5), Clocks(rc, tck, ddr5), rfc > 0 ? Clocks(rfc, tck, ddr5) : null, volts);
    }

    static string ThicknessOf(int b) => $"Up to {Bits(b, 0, 4) + 1} mm in front, {Bits(b, 4, 4) + 1} mm behind";
    static string HeightOf(int b) => Bits(b, 0, 5) is var h && h == 0 ? "Up to 15 mm" : $"{h + 14} to {h + 15} mm";

    /// A stick from its SPD bytes, or null for a kind this doesn't know.
    public static Stick? Read(byte[] d) => d.Length < 384 ? null : d[2] switch { 0x0C => Ddr4(d), 0x12 when d.Length >= 1024 => Ddr5(d), _ => null };

    // ----- DDR4 -----

    static Stick Ddr4(byte[] d)
    {
        // Most times are counted in eighths of a nanosecond, with a correction in picoseconds in a byte of its own.
        double T(int units, int fine = -1) => units * 0.125 + (fine < 0 ? 0 : (sbyte)d[fine] * 0.001);
        double tck = T(d[18], 125), tckMax = T(d[19], 124), aa = T(d[24], 123), rcd = T(d[25], 122), rp = T(d[26], 121);
        double ras = T(Bits(d[27], 0, 4) << 8 | d[28]), rc = T(Bits(d[27], 4, 4) << 8 | d[29], 120);
        double rfc1 = T(U16(d, 30)), rfc2 = T(U16(d, 32)), rfc4 = T(U16(d, 34));
        long map = (uint)(d[20] | d[21] << 8 | d[22] << 16 | d[23] << 24);
        var cas = Enumerable.Range(0, 30).Where(i => (map >> i & 1) == 1).Select(i => i + (Bit(d[23], 7) ? 23 : 7)).ToList();
        double? volts = Bit(d[11], 0) || Bit(d[11], 1) ? 1.2 : null;
        var s = new Stick
        {
            Type = "DDR4",
            Form = Name(d[3] & 15, "", "RDIMM", "UDIMM", "SO-DIMM", "LRDIMM", "Mini-RDIMM", "Mini-UDIMM", "", "SO-RDIMM", "SO-UDIMM with ECC", "", "", "SO-DIMM, 16-bit", "SO-DIMM, 32-bit"),
            Volts = volts,
            DieGbit = Pick(Bits(d[4], 0, 4), 0, 0, 1, 2, 4, 8, 16, 32, 12, 24) is int g and > 0 ? g : null,
            Dies = Bits(d[6], 4, 3) + 1,
            BankGroups = Pick(Bits(d[4], 6, 2), 1, 2, 4), Banks = Pick(Bits(d[4], 4, 2), 4, 8),
            Rows = Pick(Bits(d[5], 3, 3), 12, 13, 14, 15, 16, 17, 18), Columns = Pick(Bits(d[5], 0, 3), 9, 10, 11, 12),
            ChipWidth = Pick(Bits(d[12], 0, 3), 4, 8, 16, 32), Ranks = Bits(d[12], 3, 3) + 1,
            Ecc = Bits(d[13], 3, 2) == 1, Sensor = Bit(d[14], 7),
            Height = HeightOf(d[128]), Thickness = ThicknessOf(d[129]),
            // Only server sticks have a bit for it (annex L, byte 132 of the RDIMM and LRDIMM parts).
            Spreader = (d[3] & 15) is 1 or 4 ? Bit(d[132], 7) : null,
            SpdRevision = $"{d[1] >> 4}.{d[1] & 15}", ChecksumOk = Crc(d.AsSpan(0, 126)) == U16(d, 126), Cas = cas,
            Times =
            [
                ("Clock, shortest (tCK)", tck), ("Clock, longest (tCK)", tckMax), ("CAS latency (tAA)", aa), ("RAS to CAS (tRCD)", rcd), ("Row precharge (tRP)", rp),
                ("Row active (tRAS)", ras), ("Row cycle (tRC)", rc), ("Refresh (tRFC1)", rfc1), ("Refresh, 2x (tRFC2)", rfc2), ("Refresh, 4x (tRFC4)", rfc4),
                ("Four activates (tFAW)", T(Bits(d[36], 0, 4) << 8 | d[37])), ("Activate to activate, other group (tRRD_S)", T(d[38], 119)), ("Activate to activate, same group (tRRD_L)", T(d[39], 118)),
                ("CAS to CAS, same group (tCCD_L)", T(d[40], 117)), ("Write recovery (tWR)", T(Bits(d[41], 0, 4) << 8 | d[42])),
                ("Write to read, other group (tWTR_S)", T(Bits(d[43], 0, 4) << 8 | d[44])), ("Write to read, same group (tWTR_L)", T(Bits(d[43], 4, 4) << 8 | d[45])),
            ],
        };
        foreach (double bin in new[] { 0.625, 0.682, 0.75, 0.833, 0.937, 1.071, 1.25 })
            if (bin >= tck - 0.001 && bin <= tckMax + 0.001 && SpeedOf("JEDEC", bin, aa, rcd, rp, ras, rc, rfc1, volts, cas, false) is { } j) s.Jedec.Add(j);
        if (d.Length < 512) return s;
        Identity(s, d, maker: 320, location: 322, made: 323, serial: 325, part: 329, partLength: 20, revision: 349, chips: 350, stepping: 352);
        if (d[384] != 0x0C || d[385] != 0x4A) return s;
        s.Xmp = $"{d[387] >> 4}.{d[387] & 15}";
        for (int p = 0; p < 2; p++)
        {
            int at = 393 + p * 47;
            if (!Bit(d[386], p) || d[at + 3] == 0) continue;
            double X(int units, int fine = -1) => units * 0.125 + (fine < 0 ? 0 : (sbyte)d[at + fine] * 0.001);
            int bits = d[at + 4] | d[at + 5] << 8 | d[at + 6] << 16;
            var can = Enumerable.Range(0, 24).Where(i => Bit(bits, i)).Select(i => i + 7).ToList();
            if (SpeedOf($"XMP {p + 1}", X(d[at + 3], 38), X(d[at + 8], 37), X(d[at + 9], 36), X(d[at + 10], 35), X(Bits(d[at + 11], 0, 4) << 8 | d[at + 12]),
                X(Bits(d[at + 11], 4, 4) << 8 | d[at + 13], 34), X(U16(d, at + 14)), Volt((d[at] >> 7) + (d[at] & 0x7F) / 100.0), can, false) is { } x) s.Profiles.Add(x);
        }
        return s;
    }

    // ----- DDR5 -----

    static Stick Ddr5(byte[] d)
    {
        double Ps(int at) => U16(d, at) / 1000.0;
        double tck = Ps(20), tckMax = Ps(22), aa = Ps(30), rcd = Ps(32), rp = Ps(34), ras = Ps(36), rc = Ps(38), rfc1 = U16(d, 42);
        List<int> CasAt(int at) => Enumerable.Range(0, 40).Where(i => Bit(d[at + i / 8], i % 8)).Select(i => 20 + 2 * i).ToList();
        var cas = CasAt(24);
        double? volts = d[16] >> 4 == 0 ? 1.1 : null;
        var s = new Stick
        {
            Type = "DDR5",
            Form = Name(d[3] & 15, "", "RDIMM", "UDIMM", "SO-DIMM", "LRDIMM", "CUDIMM", "CSO-DIMM", "MRDIMM", "CAMM2", "", "DDIMM", "Soldered to the board"),
            Volts = volts,
            DieGbit = Pick(Bits(d[4], 0, 5), 0, 4, 8, 12, 16, 24, 32, 48, 64) is int g and > 0 ? g : null,
            Dies = Pick(Bits(d[4], 5, 3), 1, 2, 2, 4, 8, 16),
            BankGroups = Pick(Bits(d[7], 5, 3), 1, 2, 4, 8), Banks = Pick(Bits(d[7], 0, 3), 1, 2, 4),
            Rows = Pick(Bits(d[5], 0, 5), 16, 17, 18), Columns = Pick(Bits(d[5], 5, 3), 10, 11),
            ChipWidth = Pick(Bits(d[6], 5, 3), 4, 8, 16, 32), Ranks = Bits(d[234], 3, 3) + 1,
            Ecc = Bits(d[235], 3, 2) != 0, Spreader = Bit(d[233], 2),
            // Every DDR5 stick's hub chip measures heat (SPD5118); two more sensors are optional.
            Sensor = true,
            Height = HeightOf(d[230]), Thickness = ThicknessOf(d[231]),
            SpdRevision = $"{d[1] >> 4}.{d[1] & 15}", ChecksumOk = Crc(d.AsSpan(0, 510)) == U16(d, 510), Cas = cas,
            Times =
            [
                ("Clock, shortest (tCK)", tck), ("Clock, longest (tCK)", tckMax), ("CAS latency (tAA)", aa), ("RAS to CAS (tRCD)", rcd), ("Row precharge (tRP)", rp),
                ("Row active (tRAS)", ras), ("Row cycle (tRC)", rc), ("Write recovery (tWR)", Ps(40)), ("Refresh (tRFC1)", rfc1), ("Refresh, fine (tRFC2)", U16(d, 44)), ("Refresh, one bank (tRFCsb)", U16(d, 46)),
                ("Activate to activate, same group (tRRD_L)", Ps(70)), ("CAS to CAS, same group (tCCD_L)", Ps(73)), ("Four activates (tFAW)", Ps(82)), ("Read to precharge (tRTP)", Ps(91)),
            ],
        };
        // The chip that makes the stick's own voltages.
        if (Bit(d[200], 7)) s.Pmic = string.Join(" ", new[] { MakerOf(d[198], d[199]), Name(d[200] & 15, "PMIC5000", "PMIC5010", "PMIC5100", "PMIC5020", "PMIC5120", "PMIC5200", "PMIC5030") }.Where(x => x != null)) is { Length: > 0 } pm ? pm : null;
        foreach (double bin in new[] { 0.227, 0.238, 0.25, 0.263, 0.277, 0.294, 0.312, 0.333, 0.357, 0.384, 0.416, 0.454, 0.5, 0.555, 0.625 })
            if (bin >= tck - 0.0005 && bin <= tckMax + 0.001 && SpeedOf("JEDEC", bin, aa, rcd, rp, ras, rc, rfc1, volts, cas, true) is { } j) s.Jedec.Add(j);
        Identity(s, d, maker: 512, location: 514, made: 515, serial: 517, part: 521, partLength: 30, revision: 551, chips: 552, stepping: 554);

        double? V(int at) => Volt(Bits(d[at], 5, 3) + Bits(d[at], 0, 5) * 0.05);
        string? Rails(int vdd, int vddq, int vpp) => V(vdd) is double x && V(vddq) is double y && V(vpp) is double z ? FormattableString.Invariant($"{x:0.00} / {y:0.00} / {z:0.00} V") : null;
        if (d[640] == 0x0C && d[641] == 0x4A)
        {
            s.Xmp = $"{d[642] >> 4}.{d[642] & 15}";
            // Three profiles from the maker. The two after them are for the person's own, and the third shares its place with EXPO.
            for (int p = 0; p < 3; p++)
            {
                int at = 704 + p * 64;
                if (!Bit(d[643], p) || at == 832 && Expo(d)) continue;
                if (SpeedOf($"XMP {p + 1}", Ps(at + 5), Ps(at + 13), Ps(at + 15), Ps(at + 17), Ps(at + 19), Ps(at + 21), U16(d, at + 25), V(at + 1), CasAt(at + 7), true) is { } x) s.Profiles.Add(x with { Rails = Rails(at + 1, at + 2, at) });
            }
        }
        if (Expo(d))
        {
            s.Expo = $"{d[836] >> 4}.{d[836] & 15}";
            for (int p = 0; p < 2; p++)
            {
                int at = 842 + p * 40;
                // EXPO has no list of CAS latencies, so the wait is the time in clocks, always an even number on DDR5.
                if (SpeedOf($"EXPO {p + 1}", Ps(at + 4), Ps(at + 6), Ps(at + 8), Ps(at + 10), Ps(at + 12), Ps(at + 14), U16(d, at + 18), V(at), Enumerable.Range(11, 50).Select(i => 2 * i).ToList(), true) is { } x) s.Profiles.Add(x with { Rails = Rails(at, at + 1, at + 2) });
            }
        }
        return s;
    }

    static bool Expo(byte[] d) => Encoding.ASCII.GetString(d, 832, 4) == "EXPO";
    /// A voltage a stick could ask for. Anything else is a byte that means something else.
    static double? Volt(double v) => v is >= 0.9 and <= 2.2 ? Math.Round(v, 3) : null;

    static void Identity(Stick s, byte[] d, int maker, int location, int made, int serial, int part, int partLength, int revision, int chips, int stepping)
    {
        s.Maker = MakerOf(d[maker], d[maker + 1]);
        s.ChipMaker = MakerOf(d[chips], d[chips + 1]);
        s.Location = Code(d[location]);
        s.Made = MadeOf(d[made], d[made + 1]);
        s.Serial = SerialOf(d, serial);
        s.Part = Text(d, part, partLength);
        s.Revision = d[revision] == 0xFF ? null : $"{d[revision] >> 4}.{d[revision] & 15}";
        s.ChipRevision = Code(d[stepping]);
    }

    // ----- Self-checks -----

    /// A made-up 8 GB Corsair DDR4-3000 C15 stick with SK hynix chips: every figure is written the way annex L says.
    public static byte[] SampleDdr4(string serial = "01020304")
    {
        var d = new byte[512];
        void At(int at, params byte[] b) => b.CopyTo(d, at);
        // 8 Gbit chips with 4 bank groups of 4, 16 rows and 10 columns, one die, 1.2 V, one rank of x8, 64 bits, no ECC.
        At(0, 0x23, 0x11, 0x0C, 0x02, 0x85, 0x21, 0, 0, 0, 0, 0, 0x03, 0x01, 0x03, 0);
        // 0.938 ns (8 eighths less 62 ps) to 1.5 ns, CAS 9 to 16 except 10, 13.75 ns, 33 ns and 46.75 ns.
        At(18, 0x08, 0x0C, 0xF4, 0x03, 0, 0, 110, 110, 110, 0x11, 0x08, 0x76, 0xF0, 0x0A, 0x20, 0x08, 0, 0x05, 0, 0xA8, 0x1E, 0x2B, 0x2B, 0, 0x78, 0, 0x14, 0x3C);
        d[125] = unchecked((byte)-62);
        BitConverter.GetBytes(Crc(d.AsSpan(0, 126))).CopyTo(d, 126);
        At(128, 0x11, 0x11);
        At(320, 0x02, 0x9E, 0, 0x19, 0x12);
        At(325, Convert.FromHexString(serial));
        At(329, Encoding.ASCII.GetBytes("CMK16GX4M2B3000C15  "));
        At(350, 0x80, 0xAD, 0xFF);
        // XMP 2.0 with one profile at 1.35 V: 0.667 ns, 10 ns (15 clocks), 11.25 ns (17), 11.25 ns (17), 23.25 ns (35).
        At(384, 0x0C, 0x4A, 0x01, 0x20);
        At(393, 0xA3, 0, 0, 0x05, 0, 0x03, 0, 0, 80, 90, 90, 0x10, 186, 21, 0xF0, 0x0A);
        d[393 + 38] = 42;
        return d;
    }

    /// A made-up 16 GB DDR5-6000 C30 stick with an XMP and an EXPO profile, as JESD400-5 and the profiles' own layouts say.
    public static byte[] SampleDdr5()
    {
        var d = new byte[1024];
        void At(int at, params byte[] b) => b.CopyTo(d, at);
        void W(int at, params int[] v) { foreach (int x in v) { BitConverter.GetBytes((ushort)x).CopyTo(d, at); at += 2; } }
        At(0, 0x30, 0x10, 0x12, 0x02, 0x04, 0x00, 0x20, 0x62);
        // 4800: 0.416 ns, CAS 22 to 42 in twos, 16.666 ns (40 clocks), 32 ns, 48.666 ns.
        W(20, 416, 1010); At(24, 0xFE, 0x0F); W(30, 16666, 16666, 16666, 32000, 48666, 30000, 295, 160, 130);
        At(194, 0x86, 0x32, 0x80, 0x15, 0x8A, 0x8C, 0x82, 0x20);
        At(230, 0x11, 0x11, 0, 0x85, 0x00, 0x22);
        BitConverter.GetBytes(Crc(d.AsSpan(0, 510))).CopyTo(d, 510);
        At(512, 0x02, 0x9E, 0, 0x23, 0x31, 0xAA, 0xBB, 0xCC, 0xDD);
        At(521, Encoding.ASCII.GetBytes("CMK32GX5M2B6000C30".PadRight(30)));
        At(552, 0x80, 0xAD, 0x4D);
        At(640, 0x0C, 0x4A, 0x30, 0x01);
        // 1.8 V pump, 1.4 V, 1.4 V; 0.333 ns, 10 ns, 12 ns, 12 ns, 25.333 ns, 37.333 ns.
        At(704, 0x30, 0x28, 0x28); W(709, 333); At(711, 0xFE, 0x0F); W(717, 10000, 12000, 12000, 25333, 37333, 30000, 295);
        At(832, (byte)'E', (byte)'X', (byte)'P', (byte)'O', 0x10);
        At(842, 0x27, 0x27, 0x30); W(846, 333, 10000, 12666, 12666, 32000, 44666, 30000, 295);
        return d;
    }

    public static IEnumerable<string> SelfChecks()
    {
        foreach (var (ps, rate) in new[] { (625, 3200), (682, 2933), (750, 2666), (833, 2400), (937, 2133), (938, 2133), (1071, 1866), (1250, 1600), (667, 3000), (555, 3600), (577, 3466), (468, 4266), (416, 4800), (384, 5200), (357, 5600), (333, 6000), (312, 6400), (277, 7200), (250, 8000) })
            if (RateOf(ps / 1000.0) != rate) yield return $"a memory clock of {ps} ps is {RateOf(ps / 1000.0)} MT/s, not {rate}";
        // CRC-16 of "123456789" with this polynomial and a start of 0, from the published list of CRCs (XMODEM).
        if (Crc("123456789"u8) != 0x31C3) yield return "the memory stick's checksum is worked out wrong";

        var a = Read(SampleDdr4());
        if (a is not { Type: "DDR4", Form: "UDIMM", Maker: "Corsair", ChipMaker: "SK hynix", Part: "CMK16GX4M2B3000C15", Serial: "01020304", Made: "Week 12, 2019", DieGbit: 8, Dies: 1, ChipWidth: 8, Ranks: 1, BankGroups: 4, Banks: 4, Rows: 16, Columns: 10, Volts: 1.2, Ecc: false, Sensor: false, ChecksumOk: true, Xmp: "2.0", Height: "31 to 32 mm" })
            yield return $"the sample DDR4 stick reads as {a}";
        else
        {
            string jedec = string.Join(" / ", a.Jedec.Select(j => $"{j.Rate} {j.Timings}-{j.Rc}-{j.Rfc}"));
            if (jedec != "2133 15-15-15-36-50-374 / 1866 13-13-13-31-44-327 / 1600 11-11-11-27-38-280") yield return $"the sample DDR4 stick's JEDEC speeds read as {jedec}";
            if (a.Profiles is not [{ Name: "XMP 1", Rate: 3000, Timings: "15-17-17-35", Rc: 52, Rfc: 525, Volts: 1.35, Latency: 10 }]) yield return $"the sample DDR4 stick's profiles read as {string.Join(", ", a.Profiles)}";
        }
        var b = Read(SampleDdr5());
        if (b is not { Type: "DDR5", Form: "UDIMM", Maker: "Corsair", ChipMaker: "SK hynix", ChipRevision: "4Dh", Made: "Week 31, 2023", DieGbit: 16, ChipWidth: 8, BankGroups: 8, Banks: 4, Rows: 16, Ranks: 1, Volts: 1.1, Pmic: "Richtek PMIC5100", Spreader: true, ChecksumOk: true, Xmp: "3.0", Expo: "1.0" })
            yield return $"the sample DDR5 stick reads as {b}";
        else
        {
            if (b.Jedec.FirstOrDefault() is not { Rate: 4800, Timings: "40-40-40-77", Rc: 117 }) yield return $"the sample DDR5 stick's top JEDEC speed reads as {b.Jedec.FirstOrDefault()}";
            if (b.Profiles is not [{ Name: "XMP 1", Rate: 6000, Timings: "30-36-36-76", Volts: 1.4, Rfc: 884, Rails: "1.40 / 1.40 / 1.80 V" }, { Name: "EXPO 1", Rate: 6000, Timings: "30-38-38-96", Rails: "1.35 / 1.35 / 1.80 V" }]) yield return $"the sample DDR5 stick's profiles read as {string.Join(", ", b.Profiles)}";
        }
        // An empty or unknown chip is no stick, and rubbish never throws.
        if (Read(new byte[512]) != null || Read([]) != null) yield return "an empty SPD chip read as a stick";
        var ones = Enumerable.Repeat((byte)0xFF, 1024).ToArray();
        foreach (byte type in new byte[] { 0x0C, 0x12 }) { ones[2] = type; if (Read(ones) is { } r && (r.Maker ?? r.Serial ?? r.Made ?? r.Part) != null) yield return "an SPD chip of all ones got a maker"; }
        var tooBig = SampleDdr4(); tooBig[126] ^= 1;
        if (Read(tooBig)!.ChecksumOk != false) yield return "a wrong memory checksum passed";
    }
}
