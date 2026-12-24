// The PCI Express link a device runs on, from Windows' own PCI device properties (pciprop.h): how many lanes it
// uses now and the most it can use, and the link's generation now and at most. A graphics card resting at the desktop
// often drops to a lower generation to save power; its lane count stays, so the lanes are what Rig checks.

using System.Runtime.InteropServices;

namespace Rig.Helper;

public static class PciLink
{
    [StructLayout(LayoutKind.Sequential)]
    struct DevPropKey { public Guid fmtid; public uint pid; }

    // DEVPKEY_PciDevice_*: CurrentLinkSpeed 9, CurrentLinkWidth 10, MaxLinkSpeed 11, MaxLinkWidth 12.
    static readonly Guid PciDevice = new("3AB22E31-8264-4B4E-9AF5-A8D2D8E33E62");

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Locate_DevNodeW(out uint node, string id, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_DevNode_PropertyW(uint node, ref DevPropKey key, out uint type, byte[] buffer, ref uint size, uint flags);

    [DllImport("cfgmgr32.dll")] static extern int CM_Get_Parent(out uint parent, uint node, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_IDW(uint node, char[] buffer, int length, uint flags);

    /// Device Manager's own handle on a device, or null when it isn't there now.
    internal static uint? Node(string id) => CM_Locate_DevNodeW(out var node, id, 0) == 0 ? node : null;
    internal static uint? Parent(uint node) => CM_Get_Parent(out var parent, node, 0) == 0 ? parent : null;

    internal static string? IdOf(uint node)
    {
        var buf = new char[400];
        return CM_Get_Device_IDW(node, buf, buf.Length, 0) == 0 ? new string(buf).TrimEnd('\0') : null;
    }

    internal static uint? Read(uint node, uint pid) => Property(node, PciDevice, pid) is { Length: >= 4 } b ? BitConverter.ToUInt32(b, 0) : null;

    /// A device's property as Windows keeps it, or null when it has none.
    internal static byte[]? Property(uint node, Guid set, uint pid)
    {
        var key = new DevPropKey { fmtid = set, pid = pid };
        var buf = new byte[1024];
        uint size = (uint)buf.Length;
        return CM_Get_DevNode_PropertyW(node, ref key, out _, buf, ref size, 0) == 0 ? buf[..(int)Math.Min(size, buf.Length)] : null;
    }

    /// The part of a graphics card that sits in the slot. AMD's cards since the RX 5000 series, and Intel's, carry a PCI
    /// Express switch of their own: the chip hangs off its lower port, on a link inside the card that always runs flat
    /// out, and the switch's upper port is what the slot sees. One pair of ports by the chip's own maker is the card's;
    /// anything further up is the board's or a dock's.
    internal static uint Edge(uint chip)
    {
        // DEVPKEY_PciDevice_DeviceType: 9 is a switch's upper port, 10 its lower one (pciprop.h).
        if (Parent(chip) is uint lower && Read(lower, 1) == 10 && SameMaker(chip, lower) && Parent(lower) is uint upper && Read(upper, 1) == 9 && SameMaker(chip, upper)) return upper;
        return chip;
    }

    static bool SameMaker(uint a, uint b) => IdOf(a) is { Length: >= 12 } x && IdOf(b) is { Length: >= 12 } y && string.Equals(x[..12], y[..12], StringComparison.OrdinalIgnoreCase);

    /// Lanes and generation, now and at most. The names are the ones core reads (telemetry.ts).
    public sealed record Link(int lanes, int maxLanes, int? gen, int? maxGen);

    /// The link of the device with this PNPDeviceID ("PCI\VEN_10DE&..."), or null when Windows doesn't say.
    public static Link? Of(string pnp)
    {
        if (!pnp.StartsWith("PCI", StringComparison.OrdinalIgnoreCase)) return null;
        try
        {
            if (Node(pnp) is not uint chip) return null;
            uint node = Edge(chip);
            return Shape(Read(node, 10), Read(node, 12), Read(node, 9), Read(node, 11));
        }
        catch (Exception) { return null; }
    }

    /// The link of the PCI device a disk hangs off: an NVMe drive's PNPDeviceID is its disk ("SCSI\\DISK&VEN_NVME..."),
    /// whose parent, a step or two up, is the drive's own PCI controller. Null for SATA and USB drives, which have none
    /// of their own, and where Windows doesn't say.
    public static Link? OfDisk(string pnp) =>
        Controller(pnp) is { } c ? Shape(Read(c.node, 10), Read(c.node, 12), Read(c.node, 9), Read(c.node, 11)) : null;

    /// The PCI vendor id of the controller an NVMe drive hangs off, lower case ("1bb1"), which names the drive's maker
    /// when its model string doesn't. Null where Windows doesn't say.
    public static string? VendorOfDisk(string pnp) =>
        Controller(pnp) is { } c && System.Text.RegularExpressions.Regex.Match(c.id, @"VEN_([0-9A-F]{4})", System.Text.RegularExpressions.RegexOptions.IgnoreCase) is { Success: true } m
            ? m.Groups[1].Value.ToLowerInvariant() : null;

    /// Where the controller a disk hangs off sits on PCI Express, "2:0:0", as PciTree writes it.
    public static string? PlaceOfDisk(string pnp) => Controller(pnp) is { } c ? PciTree.AddressOf(c.id) : null;

    /// The first PCI device above a disk, a step or two up, and its device instance id.
    static (uint node, string id)? Controller(string pnp)
    {
        if (string.IsNullOrEmpty(pnp)) return null;
        try
        {
            if (CM_Locate_DevNodeW(out var node, pnp, 0) != 0) return null;
            for (int up = 0; up < 3; up++)
            {
                if (CM_Get_Parent(out var parent, node, 0) != 0) return null;
                node = parent;
                var id = IdOf(node);
                if (id == null) return null;
                // Stop at the first PCI device: past it is the processor's or chipset's own bridge, not the drive.
                if (id.StartsWith("PCI\\", StringComparison.OrdinalIgnoreCase)) return (node, id);
            }
            return null;
        }
        catch (Exception) { return null; }
    }

    /// The link as Rig sends it, from the four raw values. Lanes are counted (1 to 32); the generation is Windows'
    /// link speed code, 1 for 2.5 GT/s (PCIe 1.0) up to 6 for 64 GT/s (PCIe 6.0). Anything out of range is left out.
    public static Link? Shape(uint? lanes, uint? maxLanes, uint? gen, uint? maxGen)
    {
        static bool Lanes(uint? v) => v is >= 1 and <= 32;
        static int? Gen(uint? v) => v is >= 1 and <= 6 ? (int)v.Value : null;
        if (!Lanes(lanes) || !Lanes(maxLanes)) return null;
        return new((int)lanes!.Value, (int)maxLanes!.Value, Gen(gen), Gen(maxGen));
    }

    public static IEnumerable<string> SelfChecks()
    {
        if (Shape(8, 16, 4, 4) is null) yield return "a link of x8 of x16 was left out";
        if (Shape(0, 16, 1, 4) is not null) yield return "a link with no lanes was kept";
        if (Shape(16, 16, null, null) is null) yield return "a link with no speed lost its lanes";
        if (Of("ROOT\\BASICDISPLAY\\0000") is not null) yield return "a virtual display adapter has a link";
    }
}
