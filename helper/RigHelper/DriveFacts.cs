// Each drive's facts for its sheet, as CrystalDiskInfo shows them. DriveRead asks the drives, DriveData decodes what
// they say, and here each row gets its value or the reason there is none. What a SATA drive's own counters mean depends
// on its maker, so core works those rows out from the table (packages/core/src/smart.ts), as it does for the rest of Rig.

using Microsoft.Win32;

namespace Rig.Helper;

public static class DriveFacts
{
    /// Everything known about one drive before its sheet is written.
    public sealed record Drive(int? Number, string Model, long Size, string Media, bool External, bool Windows, IReadOnlyList<(char Letter, long From, string? System, string? Name)> Letters, DriveAnswers Said, PciLink.Link? Link, string? Vendor, bool Admin, bool? TrimOn, string? Place = null);

    /// The last sheet of each hard drive, for when it rests: nothing it counts has changed since.
    static readonly Dictionary<string, FactSheet> before = [];

    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner)
    {
        var (disks, pnp) = Inventory.DriveList();
        var letters = DriveRead.Letters();
        char system = char.ToUpperInvariant(Environment.GetFolderPath(Environment.SpecialFolder.System).FirstOrDefault('C'));
        bool admin = Native.IsAdmin();
        bool? trim = TrimOn();
        foreach (var d in disks)
        {
            // Only a drive known to have no moving parts can't be woken.
            var said = d.Number is int n ? DriveRead.Read(n, d.External, d.Media is not ("nvme" or "ssd")) : new DriveAnswers();
            string key = $"{d.Number}:{d.Model}:{d.Size}";
            if (said.Resting && before.TryGetValue(key, out var last)) { yield return last; continue; }
            var own = letters.Where(l => l.Disk == d.Number).Select(l => Volume(l.Letter, l.From, said.Resting)).ToList();
            string? id = d.Number is int no ? pnp.GetValueOrDefault(no) : null;
            bool nvme = d.Media == "nvme" && !d.External && id != null;
            var sheet = Sheet(new(d.Number, d.Model, d.Size, d.Media, d.External, own.Any(l => l.Letter == system), own, said, nvme ? PciLink.OfDisk(id!) : null, nvme ? PciLink.VendorOfDisk(id!) : null, admin, trim, id != null && !d.External ? PciLink.PlaceOfDisk(id) : null));
            if (!said.Resting) before[key] = sheet;
            yield return sheet;
        }
    }

    /// A letter's file system and name. A resting drive isn't asked, as that would wake it.
    static (char Letter, long From, string? System, string? Name) Volume(char letter, long from, bool resting)
    {
        try { if (resting) return (letter, from, null, null); var v = new DriveInfo($"{letter}:"); return (letter, from, v.DriveFormat, v.VolumeLabel is { Length: > 0 } name ? name : null); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return (letter, from, null, null); }
    }

    /// Windows sends TRIM unless this value says not to, which it doesn't have until someone sets it.
    static bool? TrimOn()
    {
        try { using var k = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\FileSystem"); return k == null ? null : k.GetValue("DisableDeleteNotification") is not int off || off == 0; }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { return null; }
    }

    /// "500.1 GB (465.8 GB in Windows)": as it's sold, and as Windows counts it.
    static string Size(double bytes)
    {
        static string Of(double n, double step) { string[] u = ["bytes", "KB", "MB", "GB", "TB"]; int i = 0; while (n >= step && i < 4) { n /= step; i++; } return FormattableString.Invariant($"{n:0.#} {u[i]}"); }
        return $"{Of(bytes, 1000)} ({Of(bytes, 1024)} in Windows)";
    }
    static string Binary(double bytes) => bytes >= 1 << 30 ? FormattableString.Invariant($"{bytes / (1 << 30):0.#} GB") : bytes >= 1 << 20 ? FormattableString.Invariant($"{bytes / (1 << 20):0.#} MB") : FormattableString.Invariant($"{bytes / 1024:0.#} KB");
    static string Minutes(double m) => m <= 0 ? "None" : m < 120 ? $"{m:0} minutes" : $"{Math.Round(m / 60):N0} hours";
    static string Pcie(int gen, int lanes) => $"PCIe {gen}.0 x{lanes}";

    public static FactSheet Sheet(Drive d)
    {
        var a = d.Said;
        var nvme = DriveData.Nvme(a.NvmeController);
        var space = DriveData.NvmeNamespace(a.NvmeNamespace);
        var log = DriveData.NvmeHealth(a.NvmeHealth);
        var ata = DriveData.AtaIdentify(a.Ata);
        bool isNvme = nvme != null || (d.Media == "nvme" && !d.External), isSata = !isNvme && !d.External && (ata != null || a.Resting || a.Bus is 3 or 11);
        var u = new FactSheet("ssd", d.Number is int no ? $"{no}" : d.Model, d.Model, d.Windows, isNvme ? "nvme" : isSata ? "sata" : "other");
        bool turns = ata?.Turns ?? (d.Media == "hdd" || a.Seeks == true && d.Media != "ssd");

        // The reason for whatever the drive itself would have to say and didn't.
        var (why, say) = a.Resting ? (No.Asleep, "The drive is resting, and reading it would wake it")
            : d.External ? (No.Unsupported, "Not asked: it's on a USB cable, and some USB adapters hang on the question")
            : !d.Admin ? (No.Admin, null)
            : isNvme || isSata ? (No.Failed, "The drive didn't answer. Some RAID and Intel RST setups keep drives out of reach")
            : (No.Unsupported, (string?)"Windows shows this drive through a RAID or virtual controller, which keeps the drive's own answers");
        const string quiet = "The drive doesn't say";
        bool answered = nvme != null || ata != null;
        // A value; the reason above when the drive wasn't heard; or, when it was, that it doesn't say.
        void T(string f, string? v, string? missing = null) { if (v != null) u.Put(f, v); else if (answered) u.Why(f, No.Unsupported, missing ?? quiet); else u.Why(f, why, say); }
        void N(string f, double? v, string? missing = null) { if (v != null) u.Put(f, v); else if (answered) u.Why(f, No.Unsupported, missing ?? quiet); else u.Why(f, why, say); }
        void B(string f, bool? v) { if (v != null) u.Put(f, v); else if (answered) u.Why(f, No.Unsupported, quiet); else u.Why(f, why, say); }

        // ----- The drive -----
        u.Put("ssd.model", nvme?.Model ?? ata?.Model ?? a.Model ?? d.Model);
        u.Put("ssd.kind", d.External ? "On a USB cable" : isNvme ? "NVMe SSD" : turns ? "Hard drive" : ata?.Ssd == true || d.Media == "ssd" || a.Seeks == false && isSata ? "SATA SSD" : null, No.Unsupported);
        double bytes = a.Bytes ?? d.Size;
        u.Put("ssd.size", Size(bytes));
        u.Put("ssd.number", d.Number is int num ? $"Disk {num}" : null, No.Unsupported);
        T("ssd.firmware", nvme?.Firmware ?? ata?.Firmware ?? a.Firmware);
        T("ssd.serial", nvme?.Serial ?? ata?.Serial ?? (d.External || !answered ? a.Serial : null));
        if (d.Letters.Count > 0) u.Put("ssd.letters", string.Join(", ", d.Letters.Select(l => $"{l.Letter}:").Distinct())); else u.Why("ssd.letters", No.Unsupported, "It has no letter in Windows");
        T("ssd.form", ata?.Form, isNvme ? "NVMe drives don't report it. In a home PC it's nearly always M.2" : null);
        T("ssd.wwn", space?.Id ?? ata?.Wwn);

        // ----- Health: an NVMe drive's log says it outright; a SATA drive's counters are core's to read -----
        const string count = "This drive doesn't count it";
        if (log != null)
        {
            u.Put("ssd.life", (long)Math.Max(0, 100 - log.Used)).Put("ssd.hours", log.Hours).Put("ssd.cycles", log.Cycles).Put("ssd.unsafe", log.Unsafe).Put("ssd.written", log.Written).Put("ssd.read", log.Read);
            u.Put("ssd.selfCheck", log.Warning == 0 ? "Passed" : "It reports a problem");
        }
        else
        {
            foreach (string f in new[] { "ssd.life", "ssd.hours", "ssd.cycles", "ssd.unsafe", "ssd.written", "ssd.read" })
                if (a.AtaSmart != null) u.Why(f, No.Unsupported, f == "ssd.life" && turns ? "Hard drives don't count wear" : count); else u.Why(f, why, say);
            T("ssd.selfCheck", a.SelfCheck switch { true => "Passed", false => "It says it's failing", _ => null }, "The drive didn't give its verdict");
        }
        if (isNvme)
        {
            u.Put("ssd.warning", log?.Warnings).Put("ssd.spare", (long?)log?.Spare).Put("ssd.spareFloor", (long?)log?.SpareFloor).Put("ssd.mediaErrors", log?.MediaErrors).Put("ssd.errorLog", log?.ErrorLog).Put("ssd.busy", log == null ? null : Minutes(log.BusyMinutes));
            if (log == null) foreach (string f in new[] { "ssd.warning", "ssd.spare", "ssd.spareFloor", "ssd.mediaErrors", "ssd.errorLog", "ssd.busy" }) u.Why(f, why, say);
        }

        // ----- How it's connected -----
        u.Put("ssd.interface", isNvme ? "NVMe (NVM Express)" : a.Bus switch { 7 => "USB", 11 => "SATA", 3 => "ATA", 8 => "RAID", 10 => "SAS", 9 => "iSCSI", 14 or 15 => "Virtual", 12 => "SD card", 13 => "MMC", 1 => "SCSI", _ => null }, No.Unsupported);
        if (isNvme)
        {
            const string bridge = "Windows doesn't say how this drive is linked";
            if (d.Link is { gen: int g } now) u.Put("ssd.linkNow", Pcie(g, now.lanes)); else u.Why("ssd.linkNow", No.Unsupported, bridge);
            if (d.Link is { maxGen: int mg } most) u.Put("ssd.linkMax", Pcie(mg, most.maxLanes)); else u.Why("ssd.linkMax", No.Unsupported, bridge);
        }
        else { T("ssd.linkNow", ata?.SpeedNow is string now ? $"SATA {now}" : null); T("ssd.linkMax", ata?.SpeedMax is string most ? $"SATA {most}" : null); }
        u.Put("ssd.address", d.Place, No.Unsupported).Why("ssd.address", No.Unsupported, d.External ? "It's on a USB cable" : "Windows doesn't say how this drive is linked");
        T("ssd.standard", nvme?.Version is string v ? $"NVMe {v}" : ata == null ? null : string.Join(", ", new[] { ata.Standard, ata.Transport }.Where(x => x != null)) is { Length: > 0 } st ? st : null, isNvme ? "Drives from before NVMe 1.2 don't say" : null);
        int vendor = nvme?.Vendor ?? (d.Vendor != null ? Convert.ToInt32(d.Vendor, 16) : 0);
        // Intel's RST and VMD stand in front of the drive with Intel's own code, so only the drive's word counts for that one.
        if (nvme == null && vendor == 0x8086) vendor = 0;
        if (vendor > 0) u.Put("ssd.controller", DriveData.VendorName(vendor) is string who ? $"{who} ({vendor:X4})" : $"{vendor:X4}"); else T("ssd.controller", null, "SATA drives don't say whose controller they have");
        T("ssd.rotation", isNvme || a.Seeks == false && ata == null && !a.Resting ? "Nothing turns: it's an SSD" : ata?.Rotation);
        T("ssd.buffer", ata?.BufferKb is int kb ? $"{kb / 1024.0:0.#} MB" : null, isNvme ? "NVMe drives don't report it" : "The drive doesn't say. Newer SATA drives leave it out");
        N("ssd.queue", nvme is { MaxQueue: > 0 } ? nvme.MaxQueue : ata?.QueueDepth);

        // ----- Heat -----
        if (isNvme || isSata)
        {
            N("ssd.warnAt", nvme?.WarnC ?? a.WarnC, "The drive doesn't give a limit"); N("ssd.critAt", nvme?.CriticalC ?? a.CriticalC, "The drive doesn't give a limit");
            if (isSata) u.WhyAll(["ssd.hot", "ssd.crit"], No.Unsupported, "SATA drives don't keep this");
            else if (log == null) u.WhyAll(["ssd.hot", "ssd.crit"], why, say);
            else { T("ssd.hot", nvme?.WarnC == null ? null : Minutes(log.HotMinutes), "The drive has no such limit"); T("ssd.crit", nvme?.CriticalC == null ? null : Minutes(log.CriticalMinutes), "The drive has no such limit"); }
        }

        // ----- Features -----
        B("ssd.smart", isNvme && nvme != null ? true : ata?.Smart);
        bool? trims = turns ? null : a.Trims ?? nvme?.Trim ?? ata?.Trim;
        if (turns) u.WhyAll(["ssd.trim", "ssd.trimOn"], No.Unsupported, "Hard drives don't need it");
        else { B("ssd.trim", trims); u.Put("ssd.trimOn", trims == false ? null : d.TrimOn, No.Unsupported); }
        bool? cache = nvme?.WriteCache ?? ata?.WriteCache ?? a.WriteCache, cacheOn = ata?.WriteCacheOn ?? a.WriteCacheOn;
        T("ssd.writeCache", cache switch { false => "None", true => cacheOn switch { false => "Off", true => "On", _ => "Yes" }, _ => null });
        if (cache == false) u.Put("ssd.plp", "Not needed: it has no write cache to lose"); else T("ssd.plp", null, "No drive says it outright. The maker's data sheet does");
        if (isSata)
        {
            B("ssd.ncq", ata?.Ncq); B("ssd.devsleep", ata?.DevSleep); B("ssd.lba48", ata?.Lba48); B("ssd.gpl", ata?.Gpl); B("ssd.streaming", ata?.Streaming);
            T("ssd.apm", ata?.Apm, "This drive doesn't have it"); T("ssd.aam", ata?.Aam, "This drive doesn't have it"); T("ssd.security", ata?.Security);
        }

        // ----- What's on it -----
        void W(string f, string? x, string missing) { if (x != null) u.Put(f, x); else if (a.Resting) u.Why(f, why, say); else u.Why(f, No.Unsupported, missing); }
        W("ssd.style", a.Style, "Windows doesn't say");
        if (a.Parts.Count > 0)
        {
            var parts = a.Parts.OrderBy(p => p.From).ToList();
            u.Table("ssd.partitions", ["Number", "What it's for", "Letter", "Name", "File system", "Size", "Starts at"], parts.Select(p =>
            {
                var l = d.Letters.FirstOrDefault(x => x.From == p.From);
                return new object?[] { p.Number, p.Kind, l.Letter == 0 ? null : $"{l.Letter}:", l.Name, l.System, Binary(p.Length), Binary(p.From) };
            }));
            // Every drive's flash or platters work in pieces of at least 4 KB, whatever sector size it claims. Windows' own
            // reserved piece holds nothing, and can start right after the list of partitions, at 17 KB.
            u.Put("ssd.aligned", parts.Where(p => p.Kind is not ("Extended" or "Reserved by Windows")).All(p => p.From % Math.Max(4096, a.Physical ?? 4096) == 0));
        }
        else { W("ssd.partitions", null, "It has no partitions"); W("ssd.aligned", null, "It has no partitions"); }
        W("ssd.logical", a.Logical is int lb ? $"{lb:N0} bytes" : null, "Windows doesn't say");
        W("ssd.physical", a.Physical is int pb ? $"{pb:N0} bytes" : null, "Windows doesn't say");
        double? sectors = space?.Blocks ?? ata?.Sectors ?? (a.Logical is int sector ? Math.Floor(bytes / sector) : null);
        if (sectors is double n) u.Put("ssd.sectors", n); else W("ssd.sectors", null, "Windows doesn't say");

        // ----- NVMe's own -----
        if (isNvme)
        {
            if (nvme is { Can.Count: > 0 }) u.Put("ssd.can", nvme.Can); else T("ssd.can", null);
            T("ssd.hmb", nvme == null ? null : !nvme.HostBuffer ? "Not needed: the drive has memory of its own, or does without" : $"{(a.HostBufferOn switch { true => "On", false => "Off", _ => "Supported" })}, up to {nvme.HostBufferMb:0.#} MB");
            N("ssd.maxPower", nvme?.States.Select(s => (double?)s.Watts).Max());
            if (nvme is { States.Count: > 0 }) u.Table("ssd.states", ["State", "Power at most", "Can work", "Time to enter", "Time to leave"], nvme.States.Select(s => new object?[] { s.Number, FormattableString.Invariant($"{s.Watts:0.####} W"), s.Works, Micros(s.InMicros), Micros(s.OutMicros) })); else T("ssd.states", null);
            T("ssd.throttle", nvme?.Throttle is { } t ? $"{t.Low:0} to {t.High:0}°C" : null, "This drive doesn't take that setting");
            T("ssd.maxTransfer", nvme?.MaxTransferKb is int k ? k >= 1024 ? $"{k / 1024} MB" : $"{k} KB" : nvme != null ? "No limit" : null);
            N("ssd.namespaces", nvme is { Namespaces: > 0 } ? nvme.Namespaces : null);
            if (space is { Formats.Count: > 0 }) u.Table("ssd.formats", ["Format", "Block", "Extra per block", "Speed", "In use"], space.Formats.Select(x => new object?[] { x.Number, $"{x.Bytes:N0} bytes", $"{x.Metadata} bytes", x.Rank, x.InUse })); else T("ssd.formats", null);
        }
        if (isNvme || isSata)
        {
            if (log != null) u.Table("ssd.table", ["ID", "Counter", "Value", "Raw value"], DriveData.Rows(log));
            else if (a.AtaSmart != null && Smart.Attributes(a.AtaSmart) is { Count: > 0 } attrs) u.Table("ssd.table", ["ID", "Counter", "Now", "Worst", "Limit", "Raw", "Raw value"], DriveData.Rows(attrs, DriveData.Limits(a.AtaLimits)));
            else if (answered) u.Why("ssd.table", No.Unsupported, "The drive gave no health table"); else u.Why("ssd.table", why, say);
        }
        return u;
    }

    static string? Micros(uint us) => us == 0 ? null : us >= 1000 ? FormattableString.Invariant($"{us / 1000.0:0.#} ms") : $"{us} µs";

    // ----- Self-checks -----

    public static IEnumerable<string> SelfChecks()
    {
        string Of(FactSheet u, string f) => u.Facts.TryGetValue(f, out var v) ? v.ToJsonString(new() { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }) : "missing";
        var (c, n, h) = DriveData.SampleNvme();
        var (id, smart, limits) = DriveData.SampleSata();
        // GPT with an EFI partition at 1 MB and Windows after it.
        var layout = new byte[48 + 288];
        void At(int at, byte[] b) => b.CopyTo(layout, at);
        At(0, [1]); At(4, [2]);
        void Part(int i, string kind, long from, long length) { int at = 48 + 144 * i; At(at + 8, BitConverter.GetBytes(from)); At(at + 16, BitConverter.GetBytes(length)); At(at + 24, [(byte)(i + 1)]); At(at + 32, new Guid(kind).ToByteArray()); }
        Part(0, "C12A7328-F81F-11D2-BA4B-00A0C93EC93B", 1 << 20, 100 << 20); Part(1, "EBD0A0A2-B9E5-4433-87C0-68B6B72699C7", 117 << 20, 900L << 30);
        var said = new DriveAnswers { Bus = 17, Bytes = 1_000_204_886_016, Logical = 512, Physical = 4096, Seeks = false, Trims = true, NvmeController = c, NvmeNamespace = n, NvmeHealth = h };
        DriveRead.Layout(layout, said);
        var link = new PciLink.Link(4, 4, 3, 4);
        var nvme = new Drive(2, "Seagate FireCuda 520 SSD ZP1000GM30002", 1_000_204_886_016, "nvme", false, true, [('C', 117L << 20, "NTFS", "Windows")], said, link, "1bb1", true, true, "2:0:0");
        var sata = new Drive(0, "CT500MX500SSD1", 500_107_862_016, "ssd", false, false, [('D', 1 << 20, "NTFS", null)], new DriveAnswers { Bus = 11, Bytes = 500_107_862_016, Logical = 512, Physical = 4096, Seeks = false, Trims = true, Ata = id, AtaSmart = smart, AtaLimits = limits, SelfCheck = true }, null, null, true, true);
        var hdd = sata with { Model = "ST4000DM004-2U9104", Media = "hdd", Said = new DriveAnswers { Resting = true } };
        var usb = sata with { Model = "WD Elements 25A3", Media = "unknown", External = true, Said = new DriveAnswers { Bus = 7, Bytes = 4_000_787_030_016, Logical = 512, Physical = 4096, Seeks = true } };
        var vm = sata with { Model = "Msft Virtual Disk", Media = "unknown", Said = new DriveAnswers { Bus = 10, Bytes = 160_000_000_000, Logical = 512, Physical = 4096 } };
        foreach (var (name, d) in new[] { ("an NVMe SSD", nvme), ("a SATA SSD", sata), ("a resting hard drive", hdd), ("a USB drive", usb), ("a virtual disk", vm), ("a drive with no admin rights", nvme with { Admin = false, Said = new DriveAnswers { Bus = 17 }, Link = null }), ("a drive Windows won't number", sata with { Number = null, Said = new DriveAnswers() }) })
        {
            var u = Sheet(d);
            var missing = PartFacts.Fields("ssd", u.Kind).Where(f => !u.Facts.ContainsKey(f)).ToList();
            var extra = u.Facts.Keys.Except(PartFacts.Fields("ssd", u.Kind)).ToList();
            if (missing.Count + extra.Count > 0) yield return $"{name}: its sheet left out {string.Join(", ", missing)} and added {string.Join(", ", extra)}";
        }
        var checks = new (Drive Drive, string Field, string Want)[]
        {
            (nvme, "ssd.linkNow", "\"PCIe 3.0 x4\""), (nvme, "ssd.linkMax", "\"PCIe 4.0 x4\""), (nvme, "ssd.address", "\"2:0:0\""), (nvme, "ssd.standard", "\"NVMe 1.3\""), (nvme, "ssd.life", "97"), (nvme, "ssd.written", "9800000000000"), (nvme, "ssd.controller", "\"Seagate (1BB1)\""), (nvme, "ssd.style", "\"GPT\""), (nvme, "ssd.aligned", "true"), (nvme, "ssd.warnAt", "90"), (nvme, "ssd.hot", "\"None\""), (nvme, "ssd.selfCheck", "\"Passed\""),
            (sata, "ssd.linkNow", "\"SATA 6 Gb/s\""), (sata, "ssd.standard", "\"ACS-4, SATA 3.3\""), (sata, "ssd.kind", "\"SATA SSD\""), (sata, "ssd.form", "\"2.5 inch\""), (sata, "ssd.writeCache", "\"On\""),
        };
        foreach (var (d, f, want) in checks) if (Of(Sheet(d), f) is var got && got != want) yield return $"{d.Model}: {f} is {got}, not {want}";
        if (!Of(Sheet(nvme), "ssd.partitions").Contains("\"C:\",\"Windows\",\"NTFS\",\"900 GB\"")) yield return $"the sample drive's partitions read as {Of(Sheet(nvme), "ssd.partitions")}";
        if (!Of(Sheet(hdd), "ssd.table").Contains("asleep") || !Of(Sheet(usb), "ssd.life").Contains("USB cable") || !Of(Sheet(sata), "ssd.table").Contains("\"CA\",\"Life left\",55,55,1,45,\"00000000002D\"")) yield return "a drive's reasons or its table read wrong";
        // A second drive whose reserved piece starts at the first free place on a GPT disk, sector 34, and the person's right on a megabyte.
        var second = new DriveAnswers { Bus = 11, Logical = 512, Physical = 4096, Style = "GPT", Parts = [(1, "Reserved by Windows", null, 17_408, 16_759_808), (2, "Data", null, 16 << 20, 499L << 30)] };
        if (Of(Sheet(sata with { Said = second }), "ssd.aligned") != "true") yield return "a drive Windows set up itself is called misaligned";
        if (Binary(17_408) != "17 KB" || Binary(1 << 20) != "1 MB") yield return $"a partition 17 KB into the drive starts at {Binary(17_408)}";
        if (Size(500_107_862_016) != "500.1 GB (465.8 GB in Windows)") yield return $"500 GB reads as {Size(500_107_862_016)}";
    }
}
