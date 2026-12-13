// Which physical drives the PC has, from Windows' two lists of them. The Storage
// list (MSFT_PhysicalDisk) knows each drive's kind and health, but its provider
// is slow and can time out or be broken, which used to leave drives out. The
// older list (Win32_DiskDrive) is quick and fills any drive the Storage list
// missed. Flash sticks, card readers and mounted disk-image files are left out;
// a hard drive or SSD on a USB cable stays in, and so does a virtual machine's
// own disk, which is all the drive it has. No Windows calls here, so the self-test
// can check the rules with made-up readings.

using System.Text.RegularExpressions;

namespace Rig.Helper;

public static class DiskList
{
    /// A row of MSFT_PhysicalDisk: DeviceId is Windows' disk number, MediaType 3 HDD and 4 SSD, BusType 7 USB,
    /// 15 a mounted disk-image file (VHD), 17 NVMe.
    public record Storage(string DeviceId, string Name, long Size, long MediaType, long BusType);

    /// A row of Win32_DiskDrive: Index is Windows' disk number, MediaType "Fixed hard disk media",
    /// "External hard disk media" or "Removable Media".
    public record Drive(long Index, string Model, long Size, string MediaType, string InterfaceType, string PnpId);

    /// One drive Rig lists. Storage is its MSFT_PhysicalDisk row when Windows' Storage list had it, for its health.
    /// External: on a USB cable, outside the case.
    public record Disk(string Model, long Size, string Media, int? Number, Storage? Storage, bool External = false);

    /// The old list's "External hard disk media" means Windows may unplug the drive while running, which a SATA drive on a
    /// hot-plug port (InterfaceType "IDE") says too, inside the case. So it's a USB drive only on another interface.
    static bool Usb(Drive? d) => d != null && (d.InterfaceType.Equals("USB", StringComparison.OrdinalIgnoreCase)
        || (d.MediaType.Contains("External", StringComparison.OrdinalIgnoreCase) && !d.InterfaceType.Equals("IDE", StringComparison.OrdinalIgnoreCase)));

    static bool Removable(Drive? d) => d != null && d.MediaType.Contains("Removable", StringComparison.OrdinalIgnoreCase);

    static string MediaOf(Storage s) => s.BusType == 17 ? "nvme" : s.MediaType == 4 ? "ssd" : s.MediaType == 3 ? "hdd" : "unknown";

    /// The Storage list often says "unspecified" for a drive Windows hasn't assessed yet, such as one just added; its name can still say SSD.
    static string MediaOf(Storage s, Drive? old) => MediaOf(s) is "unknown" ? MediaOf(old ?? new Drive(-1, s.Name, s.Size, "", "", "")) : MediaOf(s);

    /// The old list says the bus, not whether the drive spins, so only NVMe is certain from it.
    static string MediaOf(Drive d) =>
        d.PnpId.Contains("NVME", StringComparison.OrdinalIgnoreCase) || d.Model.Contains("NVMe", StringComparison.OrdinalIgnoreCase) ? "nvme"
        : Regex.IsMatch(d.Model, @"\bSSD\b", RegexOptions.IgnoreCase) ? "ssd"
        : "unknown";

    /// Every drive once, by disk number, in Windows' order.
    public static List<Disk> Merge(IReadOnlyList<Storage> storage, IReadOnlyList<Drive> drives)
    {
        var byIndex = drives.GroupBy(d => d.Index).ToDictionary(g => g.Key, g => g.First());
        var list = new List<Disk>();
        var seen = new HashSet<long>();
        var images = new HashSet<long>(); // mounted disk images, which the older list can't tell from a virtual machine's own disk
        foreach (var s in storage)
        {
            int? number = int.TryParse(s.DeviceId, out int n) ? n : null;
            var old = number is int i ? byIndex.GetValueOrDefault(i) : null;
            if (s.BusType == 15) { if (number is int img) images.Add(img); continue; } // a VHD file on another drive, mounted
            if (s.Size <= 0) continue; // an empty card reader
            // A flash stick or memory card. The old list says so outright; without it, a USB drive that isn't a hard drive or SSD.
            if (Removable(old) || (old == null && s.BusType == 7 && s.MediaType is not (3 or 4))) continue;
            if (number is int k && !seen.Add(k)) continue;
            // The Storage list's bus is the drive's own: on SATA or NVMe it's inside, whatever the old list says. Its bus 0 is "unknown".
            list.Add(new Disk(s.Name.Length > 0 ? s.Name : old?.Model ?? "Drive", s.Size, MediaOf(s, old), number, s, s.BusType == 7 || (s.BusType == 0 && Usb(old))));
        }
        foreach (var d in drives)
        {
            if (seen.Contains(d.Index) || images.Contains(d.Index) || d.Size <= 0 || Removable(d)) continue;
            seen.Add(d.Index);
            list.Add(new Disk(d.Model.Length > 0 ? d.Model : "Drive", d.Size, MediaOf(d), (int)d.Index, null, Usb(d)));
        }
        return list.OrderBy(d => d.Number ?? int.MaxValue).ToList();
    }

    /// LibreHardwareMonitor names each drive /nvme/N, /ssd/N or /hdd/N, N being Windows' disk number.
    public static int? LhmNumber(string identifier) =>
        identifier.LastIndexOf('/') is int at and >= 0 && int.TryParse(identifier[(at + 1)..], out int n) ? n : null;

    /// Each letter's disk from Win32_LogicalDiskToPartition rows: Antecedent names the partition ("Disk #1, Partition #0"),
    /// Dependent the letter ("D:").
    public static List<(char letter, int disk)> Letters(IEnumerable<(string antecedent, string dependent)> rows) =>
        rows.Select(r => (part: Regex.Match(r.antecedent, @"Disk #(\d+)"), letter: Regex.Match(r.dependent, @"DeviceID=""([A-Za-z]):")))
            .Where(m => m.part.Success && m.letter.Success)
            .Select(m => (char.ToUpperInvariant(m.letter.Groups[1].Value[0]), int.Parse(m.part.Groups[1].Value)))
            .ToList();

    /// The rules against readings like those Rig has seen on real PCs, for --selftest.
    public static IEnumerable<string> SelfChecks()
    {
        var nvme = new Storage("0", "Samsung SSD 990 PRO 2TB", 2_000_398_934_016, 4, 17);
        var nvmeOld = new Drive(0, "Samsung SSD 990 PRO 2TB", 2_000_396_321_280, "Fixed hard disk media", "SCSI", @"SCSI\DISK&VEN_NVME&PROD_SAMSUNG_SSD_990\5&1A2B&0&000000");
        var hdd = new Storage("1", "WDC WD20EZBX-00AYRA0", 2_000_398_934_016, 3, 11);
        var hddOld = new Drive(1, "WDC WD20EZBX-00AYRA0", 2_000_396_321_280, "Fixed hard disk media", "IDE", @"SCSI\DISK&VEN_WDC&PROD_WD20EZBX\4&2C3D&0&010000");
        var sata = new Drive(2, "Crucial CT1000MX500SSD1", 1_000_202_273_280, "Fixed hard disk media", "IDE", @"SCSI\DISK&VEN_CRUCIAL\4&2C3D&0&020000");
        var usbHdd = new Storage("3", "WD Elements 25A3", 4_000_787_030_016, 0, 7);
        var usbHddOld = new Drive(3, "WD Elements 25A3 USB Device", 4_000_784_417_280, "External hard disk media", "USB", @"USBSTOR\DISK&VEN_WD&PROD_ELEMENTS_25A3\575833");
        var stick = new Storage("4", "SanDisk Cruzer Blade", 32_000_000_000, 0, 7);
        var stickOld = new Drive(4, "SanDisk Cruzer Blade USB Device", 32_000_000_000, "Removable Media", "USB", @"USBSTOR\DISK&VEN_SANDISK&PROD_CRUZER_BLADE\4C53");
        // A SATA SSD on a port with hot-plug on: the old list calls it external, and Windows hasn't assessed it yet.
        var hotPlug = new Storage("1", "Samsung SSD 870 EVO 500GB", 500_107_862_016, 0, 11);
        var hotPlugOld = new Drive(1, "Samsung SSD 870 EVO 500GB", 500_105_249_280, "External hard disk media", "IDE", @"SCSI\DISK&VEN_SAMSUNG&PROD_SSD_870\4&2C3D&0&010000");
        var reader = new Drive(5, "Generic- SD/MMC USB Device", 0, "Removable Media", "USB", @"USBSTOR\DISK&VEN_GENERIC-&PROD_SD/MMC\058F");
        var vhd = new Storage("6", "Msft Virtual Disk", 64_000_000_000, 0, 15);
        var vhdOld = new Drive(6, "Microsoft Virtual Disk", 64_000_000_000, "Fixed hard disk media", "SCSI", @"SCSI\DISK&VEN_MSFT&PROD_VIRTUAL_DISK\2&1F4ADFFE&0&000001");
        // A Hyper-V virtual machine, like GitHub's Windows runners: both its disks are virtual, and both hold its letters.
        var vm0 = new Drive(0, "Microsoft Virtual Disk", 160_000_000_000, "Fixed hard disk media", "SCSI", @"SCSI\DISK&VEN_MSFT&PROD_VIRTUAL_DISK\000000");
        var vm1 = vm0 with { Index = 1, PnpId = @"SCSI\DISK&VEN_MSFT&PROD_VIRTUAL_DISK\000001" };
        var vmStorage = new Storage("0", "Msft Virtual Disk", 160_000_000_000, 0, 10);

        string Show(List<Disk> l) => string.Join(", ", l.Select(d => $"{d.Number}:{d.Model}:{d.Media}{(d.External ? ":usb" : "")}"));
        var cases = new (string what, Storage[] storage, Drive[] drives, string want)[]
        {
            ("an NVMe drive and a hard drive", [nvme, hdd], [nvmeOld, hddOld], "0:Samsung SSD 990 PRO 2TB:nvme, 1:WDC WD20EZBX-00AYRA0:hdd"),
            ("two drives when Windows' Storage list times out", [], [nvmeOld, hddOld], "0:Samsung SSD 990 PRO 2TB:nvme, 1:WDC WD20EZBX-00AYRA0:unknown"),
            ("a SATA SSD the Storage list left out", [nvme, hdd], [nvmeOld, hddOld, sata], "0:Samsung SSD 990 PRO 2TB:nvme, 1:WDC WD20EZBX-00AYRA0:hdd, 2:Crucial CT1000MX500SSD1:unknown"),
            ("a USB hard drive that doesn't say it spins", [nvme, usbHdd], [nvmeOld, usbHddOld], "0:Samsung SSD 990 PRO 2TB:nvme, 3:WD Elements 25A3:unknown:usb"),
            ("a flash stick, an empty card reader and a mounted disk image", [nvme, stick, vhd], [nvmeOld, stickOld, reader, vhdOld], "0:Samsung SSD 990 PRO 2TB:nvme"),
            ("a virtual machine's own disks", [vmStorage, vmStorage with { DeviceId = "1" }], [vm0, vm1], "0:Msft Virtual Disk:unknown, 1:Msft Virtual Disk:unknown"),
            ("a virtual machine's own disks when the Storage list times out", [], [vm0, vm1], "0:Microsoft Virtual Disk:unknown, 1:Microsoft Virtual Disk:unknown"),
            ("a USB flash stick when the old list is missing", [nvme, stick], [], "0:Samsung SSD 990 PRO 2TB:nvme"),
            ("two identical drives", [nvme, nvme with { DeviceId = "1" }], [], "0:Samsung SSD 990 PRO 2TB:nvme, 1:Samsung SSD 990 PRO 2TB:nvme"),
            ("the same drive listed twice", [nvme, nvme], [nvmeOld], "0:Samsung SSD 990 PRO 2TB:nvme"),
            ("a SATA SSD on a hot-plug port", [nvme, hotPlug], [nvmeOld, hotPlugOld], "0:Samsung SSD 990 PRO 2TB:nvme, 1:Samsung SSD 870 EVO 500GB:ssd"),
            ("a SATA SSD on a hot-plug port when the Storage list times out", [], [nvmeOld, hotPlugOld], "0:Samsung SSD 990 PRO 2TB:nvme, 1:Samsung SSD 870 EVO 500GB:ssd"),
        };
        foreach (var c in cases)
            if (Show(Merge(c.storage, c.drives)) is var got && got != c.want)
                yield return $"drive list for {c.what} is {got}, not {c.want}";
        var letters = Letters([
            (@"\\PC\root\cimv2:Win32_DiskPartition.DeviceID=""Disk #0, Partition #2""", @"\\PC\root\cimv2:Win32_LogicalDisk.DeviceID=""C:"""),
            (@"\\PC\root\cimv2:Win32_DiskPartition.DeviceID=""Disk #1, Partition #0""", @"\\PC\root\cimv2:Win32_LogicalDisk.DeviceID=""d:"""),
            ("nonsense", "nonsense"),
        ]);
        if (string.Join(",", letters.Select(l => $"{l.letter}{l.disk}")) != "C0,D1") yield return $"linking letters to disks from the older list is off: {string.Join(",", letters)}";
        if (LhmNumber("/nvme/1") != 1 || LhmNumber("/hdd/0") != 0 || LhmNumber("/ssd/x") != null || LhmNumber("hdd") != null)
            yield return "reading the disk number from LibreHardwareMonitor's name is off";
    }
}
