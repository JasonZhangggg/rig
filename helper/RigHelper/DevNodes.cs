// Windows' device tree, read only: every device under a bus ("PCI", "USB"), its parent, and the properties Windows
// keeps for it (cfgmgr32). The property ids are the ones in Microsoft's devpkey.h and pciprop.h.

using System.Runtime.InteropServices;
using System.Text;

namespace Rig.Helper;

public static class DevNodes
{
    [StructLayout(LayoutKind.Sequential)] public struct Key(string set, uint id) { Guid fmtid = new(set); uint pid = id; }

    const string Device = "A45C254E-DF1C-4EFD-8020-67D146A850E0", Driver = "A8B865DD-2E3D-4094-AD97-E593A70C75D6", Pci = "3AB22E31-8264-4B4E-9AF5-A8D2D8E33E62";
    public static readonly Key Desc = new(Device, 2), Compatible = new(Device, 4), Class = new(Device, 9), Maker = new(Device, 13), Friendly = new(Device, 14), Location = new(Device, 15), Bus = new(Device, 23), Address = new(Device, 30),
        Power = new(Device, 32), DriverDate = new(Driver, 2), DriverVersion = new(Driver, 3), DriverProvider = new(Driver, 9), BusReported = new("540B947E-8B40-45BC-A8A2-6A0B894CBDA2", 4), FirmwareVersion = new("540B947E-8B40-45BC-A8A2-6A0B894CBDA2", 18), FirmwareRevision = new("540B947E-8B40-45BC-A8A2-6A0B894CBDA2", 19),
        PciType = new(Pci, 1), Payload = new(Pci, 6), MaxPayload = new(Pci, 7), Speed = new(Pci, 9), Width = new(Pci, 10), MaxSpeed = new(Pci, 11), MaxWidth = new(Pci, 12);

    const uint Ok = 0, TypeUInt32 = 0x07, TypeFileTime = 0x10, TypeString = 0x12, TypeBinary = 0x1003, TypeStringList = 0x2012;
    const uint FilterEnumerator = 1, FilterPresent = 0x100;

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern uint CM_Get_Device_ID_List_SizeW(out uint length, string filter, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern uint CM_Get_Device_ID_ListW(string filter, [Out] char[] buffer, uint length, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern uint CM_Locate_DevNodeW(out uint node, string id, uint flags);
    [DllImport("cfgmgr32.dll")] static extern uint CM_Get_Parent(out uint parent, uint node, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern uint CM_Get_Device_IDW(uint node, [Out] char[] buffer, int length, uint flags);
    [DllImport("cfgmgr32.dll")] static extern uint CM_Get_DevNode_PropertyW(uint node, ref Key key, out uint type, [Out] byte[]? buffer, ref uint size, uint flags);

    /// Every device there now under a bus, by its instance id. Empty when Windows won't say.
    public static string[] Under(string bus)
    {
        if (CM_Get_Device_ID_List_SizeW(out uint size, bus, FilterEnumerator | FilterPresent) != Ok || size is 0 or > 1 << 22) return [];
        var buf = new char[size];
        return CM_Get_Device_ID_ListW(bus, buf, size, FilterEnumerator | FilterPresent) == Ok ? new string(buf).Split('\0', StringSplitOptions.RemoveEmptyEntries) : [];
    }

    public static uint? Node(string id) => CM_Locate_DevNodeW(out uint n, id, 0) == Ok ? n : null;
    public static uint? Parent(uint node) => CM_Get_Parent(out uint p, node, 0) == Ok ? p : null;
    public static string? Id(uint node)
    {
        var buf = new char[400];
        return CM_Get_Device_IDW(node, buf, buf.Length, 0) == Ok ? new string(buf).Split('\0')[0] : null;
    }

    static byte[]? Read(uint node, Key key, uint want)
    {
        uint size = 0;
        CM_Get_DevNode_PropertyW(node, ref key, out _, null, ref size, 0);
        if (size is 0 or > 65536) return null;
        var buf = new byte[size];
        return CM_Get_DevNode_PropertyW(node, ref key, out uint type, buf, ref size, 0) == Ok && type == want ? buf : null;
    }
    public static string? Text(uint node, Key key) => Read(node, key, TypeString) is { } b && Encoding.Unicode.GetString(b).Split('\0')[0].Trim() is { Length: > 0 } s ? s : null;
    public static string[] List(uint node, Key key) => Read(node, key, TypeStringList) is { } b ? Encoding.Unicode.GetString(b).Split('\0', StringSplitOptions.RemoveEmptyEntries) : [];
    public static uint? Number(uint node, Key key) => Read(node, key, TypeUInt32) is { Length: >= 4 } b ? BitConverter.ToUInt32(b) : null;
    public static string? Date(uint node, Key key)
    {
        long t = Read(node, key, TypeFileTime) is { Length: >= 8 } b ? BitConverter.ToInt64(b) : 0;
        // Driver dates are whole days in UTC.
        return t is <= 0 or >= 2_650_467_743_999_999_999 ? null : DateTime.FromFileTimeUtc(t).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
    }
    /// The device is awake: CM_POWER_DATA's second number is its power state, 1 for fully on (D0).
    public static bool Awake(uint node) => Read(node, Power, TypeBinary) is { Length: >= 8 } b && BitConverter.ToUInt32(b, 4) == 1;

    /// The name Device Manager shows.
    public static string? Name(uint node) => Text(node, Friendly) ?? Text(node, Desc);
}
