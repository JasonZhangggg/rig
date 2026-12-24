// Every device on PCI Express as Windows has it: where it sits, what it is, its link now and at most, and its driver.
// From Windows' device tree (DevNodes.cs), so nothing is asked of the devices themselves and no admin rights are needed.

using System.Globalization;
using System.Text.RegularExpressions;

namespace Rig.Helper;

public static class PciTree
{
    /// Type as pciprop.h's DevProp_PciDevice_DeviceType and BridgeType number it.
    public sealed record Device(uint Node, string InstanceId, string Vendor, string Id, string Subsystem, string Revision, int Segment, int Bus, int Slot, int Function, string Name,
        uint? Class, uint? Subclass, uint? ProgIf, uint? Type, int? Lanes, int? MaxLanes, int? Gen, int? MaxGen, int? Payload, int? MaxPayload, string? Maker, string? DriverProvider, string? DriverVersion, string? DriverDate, uint? Parent)
    {
        public string Address => $"{(Segment > 0 ? $"{Segment}:" : "")}{Bus}:{Slot}:{Function}";
        /// "8086:A2C9", as pci.ids and every tool write it.
        public string Pair => $"{Vendor}:{Id}";
        public bool Is(uint cls, uint sub) => Class == cls && Subclass == sub;
    }

    public static readonly Regex Ids = new(@"^PCI\\VEN_([0-9A-F]{4})&DEV_([0-9A-F]{4})(?:&SUBSYS_([0-9A-F]{8}))?(?:&REV_([0-9A-F]{2}))?", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public static List<Device> Read() => DevNodes.Under("PCI").Select(One).OfType<Device>().OrderBy(d => d.Segment).ThenBy(d => d.Bus).ThenBy(d => d.Slot).ThenBy(d => d.Function).ToList();

    /// The class code Windows puts in a device's compatible ids, "PCI\\CC_0C0330": base class, subclass, programming interface.
    public static (uint cls, uint sub, uint prog)? ClassOf(IEnumerable<string> ids) => ids.Select(i => Regex.Match(i, @"CC_([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})", RegexOptions.IgnoreCase)).FirstOrDefault(m => m.Success) is { } m
        ? (Convert.ToUInt32(m.Groups[1].Value, 16), Convert.ToUInt32(m.Groups[2].Value, 16), Convert.ToUInt32(m.Groups[3].Value, 16)) : null;

    static Device? One(string instance)
    {
        if (Ids.Match(instance) is not { Success: true } m || DevNodes.Node(instance) is not uint n) return null;
        int? Small(DevNodes.Key k, uint most) => DevNodes.Number(n, k) is uint v && v >= 1 && v <= most ? (int)v : null;
        // Payload sizes are coded: 0 is 128 bytes, 5 is 4096 (pciprop.h).
        int? Bytes(DevNodes.Key k) => DevNodes.Number(n, k) is uint v and <= 5 ? 128 << (int)v : null;
        var cls = ClassOf(DevNodes.List(n, DevNodes.Compatible));
        uint? address = DevNodes.Number(n, DevNodes.Address);
        return new(n, instance, m.Groups[1].Value.ToUpperInvariant(), m.Groups[2].Value.ToUpperInvariant(), m.Groups[3].Value.ToUpperInvariant(), m.Groups[4].Value.ToUpperInvariant(),
            // The segment (a second PCI tree, as Intel's VMD and virtual machines make) sits above the bus's 8 bits.
            (int)((DevNodes.Number(n, DevNodes.Bus) ?? 0) >> 8), (int)((DevNodes.Number(n, DevNodes.Bus) ?? 0) & 0xFF), (int)(address >> 16 & 0xFF ?? 0), (int)(address & 0xFF ?? 0), DevNodes.Name(n) ?? "Unknown device",
            cls?.cls, cls?.sub, cls?.prog, DevNodes.Number(n, DevNodes.PciType),
            Small(DevNodes.Width, 32), Small(DevNodes.MaxWidth, 32), Small(DevNodes.Speed, 6), Small(DevNodes.MaxSpeed, 6), Bytes(DevNodes.Payload), Bytes(DevNodes.MaxPayload),
            DevNodes.Text(n, DevNodes.Maker), DevNodes.Text(n, DevNodes.DriverProvider), DevNodes.Text(n, DevNodes.DriverVersion), DevNodes.Date(n, DevNodes.DriverDate), DevNodes.Parent(n));
    }

    /// PCIe's speed in one lane by version, as every tool writes it.
    static readonly string[] Speeds = ["", "2.5", "5.0", "8.0", "16.0", "32.0", "64.0"];
    public static string? Speed(int? gen) => gen is >= 1 and <= 6 and var g ? $"PCIe {g}.0 ({Speeds[g]} GT/s)" : null;
    /// "x16 PCIe 4.0 (16.0 GT/s)".
    public static string? Link(int? lanes, int? gen) => lanes == null ? null : Speed(gen) is { } s ? $"x{lanes} {s}" : $"x{lanes}";

    public static string? TypeName(uint? type) => type switch
    {
        0 or 6 => "PCI", 1 or 7 => "PCI-X", 2 => "Endpoint", 3 => "Legacy endpoint", 4 => "Built into the processor or chipset", 5 or 13 => "PCI Express, run as PCI",
        8 => "Root port", 9 => "Switch, upstream", 10 => "Switch, downstream", 11 => "PCI Express to PCI-X bridge", 12 => "PCI-X to PCI Express bridge", _ => null,
    };

    // The base classes a PC has, from the PCI Code and ID Assignment specification.
    public static string? ClassName(uint? cls, uint? sub) => (cls, sub) switch
    {
        (1, 0) => "SCSI", (1, 1) => "IDE", (1, 4) => "RAID", (1, 6) => "SATA", (1, 7) => "SAS", (1, 8) => "NVMe", (1, _) => "Storage", (2, 0) => "Ethernet", (2, 0x80) => "Network", (2, _) => "Network",
        (3, _) => "Graphics", (4, 3) => "HD Audio", (4, _) => "Sound and video", (5, _) => "Memory", (6, 0) => "Host bridge", (6, 1) => "ISA bridge", (6, 4) => "PCI bridge", (6, _) => "Bridge",
        (7, _) => "Communication", (8, _) => "System", (0xC, 3) => "USB", (0xC, 5) => "SMBus", (0xC, _) => "Serial bus", (0xD, _) => "Wireless", (0x11, _) => "Signal processing", (0x12, _) => "Accelerator", _ => null,
    };

    /// What sits at an address the board gives for a slot: the device itself, or what hangs off the port there.
    public static Device? InSlot(IReadOnlyList<Device> all, int bus, int slot, int function)
    {
        var at = all.FirstOrDefault(d => (d.Segment, d.Bus, d.Slot, d.Function) == (0, bus, slot, function));
        for (int depth = 0; depth < 6 && at != null && at.Is(6, 4); depth++) at = all.FirstOrDefault(d => d.Parent == at.Node);
        return at is { } d2 && !d2.Is(6, 4) ? d2 : null;
    }

    public static IEnumerable<string> SelfChecks()
    {
        var m = Ids.Match(@"PCI\VEN_8086&DEV_A2C9&SUBSYS_7B481462&REV_00\3&11583659&0&F8");
        if (!m.Success || m.Groups[2].Value != "A2C9" || m.Groups[3].Value != "7B481462" || m.Groups[4].Value != "00") yield return "a PCI device's ids read wrong";
        if (ClassOf([@"PCI\VEN_8086&DEV_A2AF&REV_00", @"PCI\VEN_8086&CC_0C0330"]) != (0xC, 3, 0x30) || ClassOf([]) != null) yield return "a PCI device's class reads wrong";
        if (Link(16, 3) != "x16 PCIe 3.0 (8.0 GT/s)" || Link(4, null) != "x4" || Link(null, 3) != null || Speed(0) != null) yield return "a PCIe link is written wrong";
        Device D(uint node, int bus, int slot, uint cls, uint sub, string name, uint? parent) => new(node, "", "10DE", "2484", "", "", 0, bus, slot, 0, name, cls, sub, 0, null, null, null, null, null, null, null, null, null, null, null, parent);
        // The board names the root port at 0:1:0; the card is behind it, past a switch of its own.
        Device[] all = [D(1, 0, 1, 6, 4, "Root port", 100), D(2, 1, 0, 6, 4, "Switch", 1), D(3, 2, 0, 3, 0, "Graphics card", 2), D(4, 5, 0, 1, 8, "NVMe drive", 7), D(5, 0, 0x1C, 6, 4, "Empty root port", 100)];
        if (InSlot(all, 0, 1, 0)?.Name != "Graphics card" || InSlot(all, 5, 0, 0)?.Name != "NVMe drive" || InSlot(all, 0, 0x1C, 0) != null || InSlot(all, 9, 0, 0) != null) yield return "what's in a slot is told wrong";
    }
}
