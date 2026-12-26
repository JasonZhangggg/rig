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

    public static string? AddressOf(string instance) => One(instance)?.Address;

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
    public static string? Speed(int? gen) => gen is >= 1 and <= 6 and var g ? $"PCIe {(g == 1 ? "1.1" : $"{g}.0")} ({Speeds[g]} GT/s)" : null;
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

    static Device? Above(IReadOnlyList<Device> all, Device? d) => d?.Parent is uint p ? all.FirstOrDefault(x => x.Node == p) : null;

    /// The part of a card that sits in the slot: some carry a switch of their own, whose upper port is what the slot sees (PciLink.Edge).
    public static Device Edge(IReadOnlyList<Device> all, Device d) =>
        Above(all, d) is { Type: 10 } low && low.Vendor == d.Vendor && Above(all, low) is { Type: 9 } up && up.Vendor == d.Vendor ? up : d;

    /// The board's own port a device is plugged into. Its link at most is the slot's.
    public static Device? Port(IReadOnlyList<Device> all, Device d) => Above(all, Edge(all, d)) is { Type: 8 or 10 } port ? port : null;

    static readonly string[] AmdSide = ["57A3", "57A4", "57AD"];
    /// A part of AMD's chipset: 1022:43xx, or 1022:57xx on X570, as the PCI ID project's list has them.
    static bool AmdChipset(Device d) => d.Vendor is "1022" or "1002" && (d.Id.StartsWith("43", StringComparison.Ordinal) || AmdSide.Contains(d.Id));

    /// Whose lanes a device runs on, the processor's or the chipset's; null when its place doesn't tell. AMD's chipset is a
    /// switch above the device. Intel's datasheets fix the places: the processor's ports are devices 1 to 7, its chipset's
    /// 26 to 29, and what's built into the chipset is at 16 and up.
    public static string? From(IReadOnlyList<Device> all, Device d)
    {
        var root = d;
        for (int depth = 0; depth < 12; depth++)
        {
            if (AmdChipset(root)) return "Chipset";
            if (Above(all, root) is not { } up) break;
            root = up;
        }
        return root.Vendor switch
        {
            "1022" => "Processor",
            "8086" when root.Is(6, 4) => root.Slot switch { >= 26 and <= 29 => "Chipset", >= 1 and <= 7 => "Processor", _ => null },
            "8086" => root.Slot >= 16 ? "Chipset" : "Processor",
            _ => null,
        };
    }

    /// Behind the ports AMD uses inside the processor itself (devices 7 and 8), where a link's width means nothing.
    public static bool Inside(IReadOnlyList<Device> all, Device d)
    {
        var root = d;
        for (int depth = 0; depth < 12 && Above(all, root) is { } up; depth++) root = up;
        return root is { Vendor: "1022", Bus: 0, Slot: 7 or 8 } && root.Is(6, 4);
    }

    /// "x16 PCIe 3.0 (8.0 GT/s)": the most two ends of a link can both do.
    public static string? Both(Device a, Device? b) => a.MaxLanes == null ? null : Link(Math.Min(a.MaxLanes.Value, b?.MaxLanes ?? 32), a.MaxGen is int g ? Math.Min(g, b?.MaxGen ?? 6) : null);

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

        // Whose lanes: Intel by its ports' places, AMD by the chipset's switch above the device.
        Device P(uint node, string vendor, string id, int bus, int slot, uint cls, uint sub, uint type, int lanes, int gen, uint? parent) => new(node, "", vendor, id, "", "", 0, bus, slot, 0, id, cls, sub, 0, type, lanes, lanes, gen, gen, null, null, null, null, null, null, parent);
        Device[] intel = [P(1, "8086", "1901", 0, 1, 6, 4, 8, 16, 3, 99), P(2, "10DE", "2484", 1, 0, 3, 0, 3, 16, 4, 1), P(3, "8086", "A298", 0, 0x1C, 6, 4, 8, 4, 3, 99), P(4, "1BB1", "5012", 2, 0, 1, 8, 2, 4, 4, 3), P(5, "8086", "A282", 0, 0x17, 1, 6, 4, 1, 1, 99)];
        if (string.Join(" ", intel.Select(d => From(intel, d))) != "Processor Processor Chipset Chipset Chipset" || Both(intel[1], Port(intel, intel[1])) != "x16 PCIe 3.0 (8.0 GT/s)" || Port(intel, intel[4]) != null) yield return $"an Intel board's lanes come from {string.Join(" ", intel.Select(d => From(intel, d)))}";
        Device[] amd = [P(1, "1022", "14DB", 0, 2, 6, 4, 8, 4, 5, 99), P(2, "1022", "43F4", 1, 0, 6, 4, 9, 4, 4, 1), P(3, "1022", "43F5", 2, 4, 6, 4, 10, 4, 4, 2), P(4, "144D", "A80C", 3, 0, 1, 8, 2, 4, 4, 3),
            P(5, "1022", "14DB", 0, 1, 6, 4, 8, 16, 5, 99), P(6, "1002", "1478", 4, 0, 6, 4, 9, 16, 4, 5), P(7, "1002", "1479", 5, 0, 6, 4, 10, 16, 4, 6), P(8, "1002", "73BF", 6, 0, 3, 0, 3, 16, 4, 7), P(9, "1022", "14DD", 0, 8, 6, 4, 8, 16, 4, 99), P(10, "1002", "164E", 7, 0, 3, 0, 3, 16, 4, 9)];
        if (From(amd, amd[3]) != "Chipset" || From(amd, amd[7]) != "Processor" || Edge(amd, amd[7]) != amd[5] || Port(amd, amd[7]) != amd[4] || !Inside(amd, amd[9]) || Inside(amd, amd[7])) yield return $"an AMD board's lanes come from {string.Join(" ", amd.Select(d => From(amd, d)))}";
    }
}
