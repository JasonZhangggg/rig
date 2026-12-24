// What a drive says about itself, decoded from the bytes it answers with. No Windows calls here, so the self-test can
// check it with made-up drives. The layouts are the NVM Express base specification 1.4's (Identify Controller figure 251,
// Identify Namespace figure 249, the SMART / Health log figure 196, power states figure 252) and ATA Command Set 4's
// (IDENTIFY DEVICE, 7.13.6, in 16-bit words).

using System.Text;

namespace Rig.Helper;

public static class DriveData
{
    static ushort U16(byte[] d, int at) => BitConverter.ToUInt16(d, at);
    static uint U32(byte[] d, int at) => BitConverter.ToUInt32(d, at);
    /// NVMe's counters are 128 bits wide. A double holds any a drive will ever reach.
    static double U128(byte[] d, int at) => BitConverter.ToUInt64(d, at) + BitConverter.ToUInt64(d, at + 8) * 18446744073709551616.0;
    static bool Bit(int v, int n) => (v >> n & 1) == 1;
    static string? Text(ReadOnlySpan<byte> b) => new string(b.ToArray().Select(x => x is >= 0x20 and < 0x7F ? (char)x : ' ').ToArray()).Trim() is { Length: > 0 } s ? s : null;

    // ----- NVMe -----

    public sealed record PowerState(int Number, double Watts, bool Works, uint InMicros, uint OutMicros);
    public sealed record Controller
    {
        public string? Serial, Model, Firmware, Version;
        public int Vendor, Namespaces, MaxQueue;
        public double? WarnC, CriticalC, Capacity;
        public int? MaxTransferKb;
        public bool WriteCache, HostBuffer, Trim;
        /// The memory it would like to borrow from the PC, in MB.
        public double HostBufferMb;
        public List<string> Can = [];
        public List<PowerState> States = [];
        /// The heat at which the PC may ask it to slow a little and a lot.
        public (double Low, double High)? Throttle;
    }

    /// Kelvin as the drive counts it, when it's a temperature a drive could have.
    static double? Celsius(int kelvin) => kelvin is > 273 and < 423 ? kelvin - 273 : null;

    public static Controller? Nvme(byte[]? d)
    {
        if (d == null || d.Length < 4096 || U16(d, 0) is 0 or 0xFFFF && Text(d.AsSpan(24, 40)) == null) return null;
        uint ver = U32(d, 80);
        int oacs = U16(d, 256), oncs = U16(d, 520), lpa = d[261];
        uint sani = U32(d, 328);
        var c = new Controller
        {
            Vendor = U16(d, 0), Serial = Text(d.AsSpan(4, 20)), Model = Text(d.AsSpan(24, 40)), Firmware = Text(d.AsSpan(64, 8)),
            // Drives from before 1.2 leave the field empty.
            Version = ver >> 16 is >= 1 and < 10 ? $"{ver >> 16}.{ver >> 8 & 0xFF}{((ver & 0xFF) != 0 ? $".{ver & 0xFF}" : "")}" : null,
            Namespaces = (int)Math.Min(U32(d, 516), int.MaxValue), MaxQueue = U16(d, 514),
            WarnC = Celsius(U16(d, 266)), CriticalC = Celsius(U16(d, 268)), Capacity = U128(d, 280) is > 0 and < 1e18 and var cap ? cap : null,
            // A power of two of the smallest page, 4 KB. 0 is no limit.
            MaxTransferKb = d[77] is > 0 and < 16 ? 4 << d[77] : null,
            WriteCache = Bit(d[525], 0), HostBuffer = U32(d, 272) > 0, HostBufferMb = U32(d, 272) * 4 / 1024.0, Trim = Bit(oncs, 2),
        };
        void Add(bool has, string what) { if (has) c.Can.Add(what); }
        Add(Bit(oncs, 2), "TRIM"); Add(Bit(oncs, 3), "Write zeroes"); Add(Bit(oncs, 0), "Compare"); Add(Bit(oncs, 1), "Write uncorrectable"); Add(Bit(oncs, 5), "Reservations"); Add(Bit(oncs, 6), "Timestamp"); Add(Bit(oncs, 7), "Verify");
        Add(Bit(oacs, 0), "Security send and receive"); Add(Bit(oacs, 1), "Format"); Add(Bit(oacs, 2), "Firmware update"); Add(Bit(oacs, 3), "Namespace management"); Add(Bit(oacs, 4), "Self-test"); Add(Bit(oacs, 5), "Directives"); Add(Bit(oacs, 7), "Virtualization");
        Add((sani & 1) != 0, "Sanitize: crypto erase"); Add((sani & 2) != 0, "Sanitize: block erase"); Add((sani & 4) != 0, "Sanitize: overwrite");
        Add(Bit(lpa, 3), "Telemetry log"); Add((d[265] & 1) != 0, "Power states on its own (APST)");
        if (Celsius(U16(d, 324)) is double lo && Celsius(U16(d, 326)) is double hi && hi > lo) c.Throttle = (lo, hi);
        for (int i = 0; i <= Math.Min(d[263], (byte)31); i++)
        {
            int at = 2048 + i * 32;
            // Counted in hundredths of a watt, or ten-thousandths when the flag says so.
            double watts = U16(d, at) * (Bit(d[at + 3], 0) ? 0.0001 : 0.01);
            if (watts is <= 0 or > 100) continue;
            c.States.Add(new(i, watts, !Bit(d[at + 3], 1), U32(d, at + 4), U32(d, at + 8)));
        }
        return c;
    }

    public sealed record Format(int Number, int Bytes, int Metadata, string Rank, bool InUse);
    public sealed record Namespace(double Blocks, double Used, int InUse, string? Id, List<Format> Formats);

    public static Namespace? NvmeNamespace(byte[]? d)
    {
        if (d == null || d.Length < 4096 || BitConverter.ToUInt64(d, 0) == 0) return null;
        int now = d[26] & 15;
        var formats = new List<Format>();
        for (int i = 0; i <= Math.Min(d[25], (byte)15); i++)
        {
            int at = 128 + i * 4, power = d[at + 2];
            if (power is < 9 or > 16) continue;
            formats.Add(new(i, 1 << power, U16(d, at), (d[at + 3] & 3) switch { 0 => "Best", 1 => "Better", 2 => "Good", _ => "Degraded" }, i == now));
        }
        string? id = d.AsSpan(104, 16).ToArray().Any(x => x != 0) ? Convert.ToHexString(d.AsSpan(104, 16)) : d.AsSpan(120, 8).ToArray().Any(x => x != 0) ? Convert.ToHexString(d.AsSpan(120, 8)) : null;
        return new(BitConverter.ToUInt64(d, 0), BitConverter.ToUInt64(d, 16), now, id, formats);
    }

    public sealed record Health(int Warning, double? Celsius, int Spare, int SpareFloor, int Used, double Read, double Written, double Reads, double Writes, double BusyMinutes, double Cycles, double Hours, double Unsafe, double MediaErrors, double ErrorLog, uint HotMinutes, uint CriticalMinutes)
    {
        public string Warnings => Warning == 0 ? "None" : string.Join(", ", new[] { "spare space is low", "too hot or too cold", "less reliable after errors", "read-only", "its power-loss backup failed", "its memory region is read-only" }.Where((_, i) => Bit(Warning, i))) is { Length: > 0 } w ? char.ToUpperInvariant(w[0]) + w[1..] : $"Code {Warning:X2}h";
    }

    public static Health? NvmeHealth(byte[]? d)
    {
        // An empty log isn't a new drive: a drive that answers has a temperature and a spare floor or some hours.
        if (d == null || d.Length < 512 || d.AsSpan(0, 192).ToArray().All(x => x == 0) || d.AsSpan(0, 192).ToArray().All(x => x == 0xFF) || d[3] > 100) return null;
        // A unit is a thousand blocks of 512 bytes.
        return new(d[0], Celsius(U16(d, 1)), d[3], d[4], d[5], U128(d, 32) * 512000, U128(d, 48) * 512000, U128(d, 64), U128(d, 80), U128(d, 96), U128(d, 112), U128(d, 128), U128(d, 144), U128(d, 160), U128(d, 176), U32(d, 192), U32(d, 196));
    }

    /// The health log as CrystalDiskInfo lists it, each with its bytes as they came: seven, the highest first.
    public static IEnumerable<object?[]> Rows(Health h)
    {
        static object?[] Row(string id, string name, object? value, double? raw) => [id, name, value, raw is >= 0 and < 72057594037927936.0 and var r ? $"{(ulong)r:X14}" : null];
        static object?[] Count(string id, string name, double n) => Row(id, name, n, n);
        return
        [
            Row("01", "Critical warning", $"{h.Warning:X2}h", h.Warning), Row("02", "Temperature", h.Celsius is double c ? $"{c:0}°C" : null, h.Celsius + 273), Row("03", "Spare space left", $"{h.Spare}%", h.Spare), Row("04", "Spare space it needs", $"{h.SpareFloor}%", h.SpareFloor), Row("05", "Rated life used", $"{h.Used}%", h.Used),
            Count("06", "Data units read", h.Read / 512000), Count("07", "Data units written", h.Written / 512000), Count("08", "Read commands", h.Reads), Count("09", "Write commands", h.Writes), Count("0A", "Minutes busy", h.BusyMinutes),
            Count("0B", "Times powered on", h.Cycles), Count("0C", "Hours powered on", h.Hours), Count("0D", "Unsafe shutdowns", h.Unsafe), Count("0E", "Media and data errors", h.MediaErrors), Count("0F", "Entries in the error log", h.ErrorLog),
            Count("10", "Minutes over the warning temperature", h.HotMinutes), Count("11", "Minutes over the critical temperature", h.CriticalMinutes),
        ];
    }

    // ----- SATA -----

    public sealed record Ata
    {
        public string? Serial, Model, Firmware, Standard, Transport, Form, Wwn, SpeedNow, SpeedMax, Rotation, Security, Apm, Aam;
        public int? QueueDepth, BufferKb;
        public double? Sectors;
        public bool Turns, Ssd, Smart, SmartOn, Ncq, Trim, DevSleep, Lba48, Gpl, Streaming, WriteCache, WriteCacheOn;
    }

    /// Texts are stored with each pair of letters the wrong way round.
    static string? Words(byte[] d, int from, int to)
    {
        var b = d.AsSpan(from * 2, (to - from + 1) * 2).ToArray();
        for (int i = 0; i + 1 < b.Length; i += 2) (b[i], b[i + 1]) = (b[i + 1], b[i]);
        return Text(b);
    }

    public static Ata? AtaIdentify(byte[]? d)
    {
        if (d == null || d.Length < 512 || Words(d, 27, 46) is not { } model) return null;
        ushort W(int w) => U16(d, w * 2);
        // These words count only when their two top bits read 01; the rest only when they aren't all zeros or ones.
        bool Valid(int w) => W(w) >> 14 == 1;
        bool Set(int w) => W(w) is not (0 or 0xFFFF);
        int one = W(82), two = Valid(83) ? W(83) : 0, three = Valid(84) ? W(84) : 0, oneOn = W(85), twoOn = Valid(83) ? W(86) : 0;
        static string? Speed(int gen) => gen switch { 1 => "1.5 Gb/s", 2 => "3 Gb/s", 3 => "6 Gb/s", _ => null };
        int major = Set(80) ? W(80) : 0, transport = Set(222) && W(222) >> 12 == 1 ? W(222) : 0;
        int sata = Set(76) ? W(76) : 0, turn = W(217);
        double sectors = two != 0 && Bit(two, 10) ? BitConverter.ToUInt64(d, 200) : U32(d, 120);
        return new Ata
        {
            Model = model, Serial = Words(d, 10, 19), Firmware = Words(d, 23, 26),
            Standard = Bit(major, 12) ? "ACS-5" : Bit(major, 11) ? "ACS-4" : Bit(major, 10) ? "ACS-3" : Bit(major, 9) ? "ACS-2" : Bit(major, 8) ? "ATA8-ACS" : Bit(major, 7) ? "ATA/ATAPI-7" : Bit(major, 6) ? "ATA/ATAPI-6" : Bit(major, 5) ? "ATA/ATAPI-5" : null,
            Transport = Bit(transport, 10) ? "SATA 3.5" : Bit(transport, 9) ? "SATA 3.4" : Bit(transport, 8) ? "SATA 3.3" : Bit(transport, 7) ? "SATA 3.2" : Bit(transport, 6) ? "SATA 3.1" : Bit(transport, 5) ? "SATA 3.0" : Bit(transport, 4) ? "SATA 2.6" : Bit(transport, 3) ? "SATA 2.5" : null,
            Form = (Set(168) ? W(168) & 15 : 0) switch { 1 => "5.25 inch", 2 => "3.5 inch", 3 => "2.5 inch", 4 => "1.8 inch", 5 => "Under 1.8 inch", 6 => "mSATA", 7 => "M.2", 8 => "MicroSSD", 9 => "CFast", _ => null },
            Wwn = (Valid(84) && Bit(three, 8) || Valid(87) && Bit(W(87), 8)) && Set(108) ? $"{W(108):X4}{W(109):X4}{W(110):X4}{W(111):X4}" : null,
            SpeedMax = Speed(Bit(sata, 3) ? 3 : Bit(sata, 2) ? 2 : Bit(sata, 1) ? 1 : 0), SpeedNow = Speed(Set(77) ? W(77) >> 1 & 7 : 0),
            Ssd = turn == 1, Turns = turn is >= 0x0401 and < 0xFFFF, Rotation = turn == 1 ? "Nothing turns: it's an SSD" : turn is >= 0x0401 and < 0xFFFF ? $"{turn} rpm" : null,
            QueueDepth = Bit(sata, 8) ? (W(75) & 31) + 1 : null, Sectors = sectors > 0 ? sectors : null,
            // Retired since ATA-4, though hard drives still fill it: 512-byte pieces, and all ones is just "at least".
            BufferKb = W(21) is > 0 and < 0xFFFF ? W(21) / 2 : null,
            Smart = Bit(one, 0), SmartOn = Bit(oneOn, 0), Ncq = Bit(sata, 8), Trim = Set(169) && Bit(W(169), 0), DevSleep = Set(78) && Bit(W(78), 8), Lba48 = Bit(two, 10), Gpl = Bit(three, 5), Streaming = Bit(three, 4),
            WriteCache = Bit(one, 5), WriteCacheOn = Bit(oneOn, 5),
            Security = !Bit(one, 1) ? "Not supported" : Set(128) && Bit(W(128), 2) ? "Locked" : Set(128) && Bit(W(128), 1) ? "A password is set" : "Supported, no password",
            Apm = !Bit(two, 3) ? null : !Bit(twoOn, 3) ? "Off" : (W(91) & 0xFF) is int level && level >= 0x80 ? $"On, level {level} (never spins down)" : $"On, level {level} (may spin down)",
            Aam = !Bit(two, 9) ? null : !Bit(twoOn, 9) ? "Off" : $"On, level {W(94) & 0xFF}",
        };
    }

    /// Each attribute's limit, from the drive's own table of them: laid out like the values (Smart.Attributes).
    public static Dictionary<int, int> Limits(byte[]? d)
    {
        var map = new Dictionary<int, int>();
        if (d != null) for (int at = 2, n = 0; at + 12 <= d.Length && n < 30; at += 12, n++) if (d[at] != 0) map.TryAdd(d[at], d[at + 1]);
        return map;
    }

    /// What makers name each attribute. The numbers most drives share are from the ATA drafts and the makers' own lists:
    /// Micron's TN-FD-22 for Crucial and Micron, Samsung's "SSD SMART attributes" white paper, Intel's product specifications.
    static readonly Dictionary<int, string> names = new()
    {
        [1] = "Read error rate", [2] = "Throughput", [3] = "Spin-up time", [4] = "Starts and stops", [5] = "Reallocated sectors", [7] = "Seek error rate", [8] = "Seek time", [9] = "Hours powered on", [10] = "Spin-up retries", [11] = "Calibration retries", [12] = "Times powered on",
        [22] = "Helium level", [170] = "Spare blocks", [171] = "Program failures", [172] = "Erase failures", [173] = "Average erases per block", [174] = "Unexpected power losses", [175] = "Power-loss protection failures", [177] = "Wear leveling", [179] = "Spare blocks used", [180] = "Spare blocks left",
        [181] = "Program failures", [182] = "Erase failures", [183] = "SATA link slowed down", [184] = "Errors inside the drive", [187] = "Errors it couldn't fix", [188] = "Commands timed out", [189] = "High fly writes", [190] = "Air temperature", [191] = "Shocks felt", [192] = "Emergency head parks",
        [193] = "Head parks", [194] = "Temperature", [195] = "Errors fixed by ECC", [196] = "Reallocation events", [197] = "Sectors waiting for a check", [198] = "Sectors it can't read", [199] = "Cable errors (CRC)", [200] = "Write error rate", [202] = "Life left", [206] = "Write error rate", [210] = "Errors recovered by RAIN",
        [220] = "Disk shift", [222] = "Hours with the heads loaded", [223] = "Load retries", [225] = "Host writes", [226] = "Wear in this workload", [227] = "Reads in this workload", [228] = "Minutes in this workload", [231] = "SSD life left", [232] = "Spare space left", [233] = "Wear left", [235] = "Recovered after power loss",
        [240] = "Hours with the heads flying", [241] = "Total written", [242] = "Total read", [246] = "Sectors written by the PC", [247] = "Pages written by the PC", [248] = "Pages written by the drive itself", [249] = "Flash writes", [254] = "Free falls",
    };

    public static IEnumerable<object?[]> Rows(IReadOnlyList<Smart.Attr> attrs, IReadOnlyDictionary<int, int> limits) => attrs.Select(a => new object?[]
    {
        $"{a.Id:X2}", names.GetValueOrDefault(a.Id, "The maker's own"), a.Current, a.Worst, limits.TryGetValue(a.Id, out int l) ? l : null,
        // Temperatures keep the lowest and highest in the bytes above the one now.
        a.Id is 190 or 194 && (a.Raw & 0xFF) is > 0 and < 120 and var c ? $"{c}°C" : (object)a.Raw,
        // The six bytes as they came, the highest first, as CrystalDiskInfo writes them.
        $"{a.Raw & 0xFFFFFFFFFFFF:X12}",
    });

    /// Names for the controller's maker code (the PCI SIG's vendor ids, from the PCI ID project's list).
    public static string? VendorName(int id) => id switch
    {
        0x144D => "Samsung", 0x1BB1 => "Seagate", 0x15B7 => "SanDisk (WD)", 0x1C5C => "SK hynix", 0x1344 => "Micron", 0xC0A9 => "Crucial", 0x2646 => "Kingston", 0x1E0F => "KIOXIA", 0x1179 => "Toshiba", 0x1CC1 => "ADATA", 0x1987 => "Phison",
        0x126F => "Silicon Motion", 0x1E4B => "MAXIO", 0x10EC => "Realtek", 0x1DBE => "InnoGrit", 0x8086 => "Intel", 0x025E => "Solidigm", 0x1D97 => "Longsys", _ => null,
    };

    // ----- Self-checks -----

    static void Put(byte[] d, int at, string s, int length) => Encoding.ASCII.GetBytes(s.PadRight(length)).CopyTo(d, at);
    static void Put16(byte[] d, int at, int v) => BitConverter.GetBytes((ushort)v).CopyTo(d, at);
    static void Put32(byte[] d, int at, uint v) => BitConverter.GetBytes(v).CopyTo(d, at);
    static void Put64(byte[] d, int at, ulong v) => BitConverter.GetBytes(v).CopyTo(d, at);

    /// A made-up 1 TB NVMe SSD: its controller, its one namespace and its health log.
    public static (byte[] Controller, byte[] Namespace, byte[] Health) SampleNvme()
    {
        var c = new byte[4096];
        Put16(c, 0, 0x1BB1); Put(c, 4, "7TB00ABC", 20); Put(c, 24, "Seagate FireCuda 520 SSD ZP1000GM30002", 40); Put(c, 64, "STNSC014", 8);
        c[77] = 9; Put32(c, 80, 0x00010300); Put16(c, 256, 0x17); c[261] = 0x0E; c[263] = 2; c[265] = 1; Put16(c, 266, 273 + 90); Put16(c, 268, 273 + 95);
        Put64(c, 280, 1_000_204_886_016); Put32(c, 328, 2); Put16(c, 324, 273 + 25); Put16(c, 326, 273 + 90); Put32(c, 516, 1); Put16(c, 520, 0x5D); c[525] = 1;
        Put16(c, 2048, 780); Put16(c, 2080, 555); Put16(c, 2112, 490); c[2115] = 3; Put32(c, 2116, 2000); Put32(c, 2120, 2000);
        var n = new byte[4096];
        Put64(n, 0, 1_953_525_168); Put64(n, 16, 1_953_525_168); n[25] = 1; n[26] = 0; n[130] = 9; n[131] = 2; n[134] = 12; n[135] = 1; n[120] = 0x64; n[127] = 0x01;
        var h = new byte[512];
        Put16(h, 1, 273 + 44); h[3] = 100; h[4] = 5; h[5] = 3; Put64(h, 32, 40_000_000); Put64(h, 48, 19_140_625); Put64(h, 112, 812); Put64(h, 128, 6120); Put64(h, 144, 61); Put64(h, 176, 40);
        return (c, n, h);
    }

    /// A made-up 500 GB SATA SSD like Crucial's MX500: what it is, its attributes and their limits.
    public static (byte[] Identify, byte[] Smart, byte[] Limits) SampleSata()
    {
        var d = new byte[512];
        void W(int w, int v) => Put16(d, w * 2, v);
        void T(int w, string s, int length) { s = s.PadRight(length); for (int i = 0; i < length; i += 2) { d[w * 2 + i] = (byte)s[i + 1]; d[w * 2 + i + 1] = (byte)s[i]; } }
        T(10, "2015E2A0B1C2", 20); T(23, "M3CR023", 8); T(27, "CT500MX500SSD1", 40);
        W(75, 31); W(76, 0x010E); W(77, 0x0006); W(78, 0x0100); W(80, 0x0FF0); W(82, 0x0063); W(83, 0x4408); W(84, 0x4120); W(85, 0x0061); W(86, 0x0008); W(87, 0x4100); W(91, 254);
        Put64(d, 200, 976_773_168); W(106, 0x6003); W(108, 0x500A); W(109, 0x0751); W(110, 0xE2A0); W(111, 0xB1C2); W(168, 3); W(169, 1); W(217, 1); W(222, 0x11FF);
        var s = new byte[512]; var l = new byte[512];
        int at = 2;
        foreach (var (id, now, raw, limit) in new (int, int, long, int)[] { (5, 100, 0, 10), (9, 100, 12242, 0), (12, 100, 2130, 0), (174, 100, 118, 0), (187, 100, 0, 0), (194, 66, 0x0000_0034_0022, 0), (197, 100, 0, 0), (198, 100, 0, 0), (199, 100, 0, 0), (202, 55, 45, 1), (246, 100, 82_031_250_000, 0), (247, 100, 1_500_000_000, 0), (248, 100, 3_000_000_000, 0) })
        {
            s[at] = l[at] = (byte)id; s[at + 3] = s[at + 4] = (byte)now; l[at + 1] = (byte)limit;
            for (int b = 0; b < 6; b++) s[at + 5 + b] = (byte)(raw >> 8 * b);
            at += 12;
        }
        return (d, s, l);
    }

    public static IEnumerable<string> SelfChecks()
    {
        var (c, n, h) = SampleNvme();
        if (Nvme(c) is not { Vendor: 0x1BB1, Serial: "7TB00ABC", Model: "Seagate FireCuda 520 SSD ZP1000GM30002", Firmware: "STNSC014", Version: "1.3", WarnC: 90, CriticalC: 95, WriteCache: true, HostBuffer: false, Trim: true, MaxTransferKb: 2048, Throttle: (25, 90), States: [{ Watts: 7.8, Works: true }, { Watts: 5.55 }, { Watts: 0.049, Works: false, InMicros: 2000 }] } nv)
            yield return $"the sample NVMe drive reads as {Nvme(c)}";
        else if (!nv.Can.Contains("Self-test") || nv.Can.Contains("Namespace management") || !nv.Can.Contains("Sanitize: block erase")) yield return $"the sample NVMe drive can do {string.Join(", ", nv.Can)}";
        if (NvmeNamespace(n) is not { Blocks: 1_953_525_168, Id: "6400000000000001", Formats: [{ Bytes: 512, Rank: "Good", InUse: true }, { Bytes: 4096, Rank: "Better", InUse: false }] }) yield return $"the sample NVMe drive's space reads as {NvmeNamespace(n)}";
        if (NvmeHealth(h) is not { Warnings: "None", Celsius: 44, Spare: 100, SpareFloor: 5, Used: 3, Written: 9.8e12, Hours: 6120, Unsafe: 61, ErrorLog: 40 }) yield return $"the sample NVMe drive's health reads as {NvmeHealth(h)}";
        if (NvmeHealth(h) is { } log && string.Join(" ", Rows(log).Take(2).Select(r => r[3])) != "00000000000000 0000000000013D") yield return "the sample NVMe drive's raw values read wrong";
        h[0] = 0x05;
        if (NvmeHealth(h)?.Warnings != "Spare space is low, less reliable after errors") yield return $"an NVMe warning reads as {NvmeHealth(h)?.Warnings}";
        if (Nvme(new byte[4096]) != null || NvmeHealth(new byte[512]) != null || NvmeNamespace(new byte[4096]) != null || Nvme(null) != null) yield return "an empty NVMe answer read as a drive";
        // Rubbish never throws.
        var ones = Enumerable.Repeat((byte)0xFF, 4096).ToArray();
        if (Nvme(ones) != null || NvmeHealth(ones) != null || NvmeNamespace(ones)?.Formats.Count > 0) yield return "an NVMe answer of all ones read as a drive";

        var (d, s, l) = SampleSata();
        if (AtaIdentify(d) is not { Model: "CT500MX500SSD1", Serial: "2015E2A0B1C2", Firmware: "M3CR023", Standard: "ACS-4", Transport: "SATA 3.3", Form: "2.5 inch", SpeedNow: "6 Gb/s", SpeedMax: "6 Gb/s", Ssd: true, Ncq: true, QueueDepth: 32, Trim: true, DevSleep: true, SmartOn: true, WriteCacheOn: true, Sectors: 976_773_168, Wwn: "500A0751E2A0B1C2", Aam: null, Apm: "On, level 254 (never spins down)", Gpl: true, Lba48: true, BufferKb: null })
            yield return $"the sample SATA drive reads as {AtaIdentify(d)}";
        if (AtaIdentify(new byte[512]) != null || AtaIdentify(ones[..512]) != null) yield return "an empty SATA answer read as a drive";
        var rows = Rows(Smart.Attributes(s), Limits(l)).ToList();
        if (rows.Count != 13 || rows[9] is not ["CA", "Life left", 55, 55, 1, 45L, "00000000002D"] || rows[5] is not ["C2", _, _, _, _, "34°C", "000000340022"]) yield return $"the sample SATA drive's attributes read as {string.Join("; ", rows.Select(r => string.Join(" ", r)))}";
    }
}
