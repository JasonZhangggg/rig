// The PC's USB ports: each hub Windows runs, its ports, what each can do, and what's plugged in (usbioctl.h, the calls
// Microsoft's own USBView sample makes). Everything asked for is what the hub driver already knows; only a device that's
// awake is asked for its power need, so nothing sleeping is woken.

using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

namespace Rig.Helper;

public static class UsbTree
{
    /// What a port says. `Device` is null when it's empty. Speed as USB_DEVICE_SPEED: 0 low, 1 full, 2 high, 3 super.
    public sealed record Port(int Hub, int Number, bool TypeC, bool Usb3, bool ForPerson, Plugged? Device);
    public sealed record Plugged(string Name, string? Maker, string Ids, string? Serial, bool Hub, string Version, string RunsAt, string CanDo, int? Milliamps, string? Driver);

    static readonly Guid HubInterface = new("F18A0E88-C30C-11D0-8815-00A0C906BED8");
    // CTL_CODE(FILE_DEVICE_USB 22h, function, METHOD_BUFFERED, FILE_ANY_ACCESS), the functions from usbiodef.h.
    const uint NODE_INFORMATION = 0x220408, DESCRIPTOR = 0x220410, CONNECTION_EX = 0x220448, PORT_CONNECTOR = 0x220458, CONNECTION_EX_V2 = 0x22045C;

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern uint CM_Get_Device_Interface_List_SizeW(out uint length, ref Guid cls, string? device, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern uint CM_Get_Device_Interface_ListW(ref Guid cls, string? device, [Out] char[] buffer, uint length, uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool DeviceIoControl(SafeFileHandle device, uint code, byte[] input, int inputSize, byte[] output, int outputSize, out int returned, IntPtr overlapped);

    static byte[]? Ask(SafeFileHandle hub, uint code, int port, int size, Action<byte[]>? fill = null)
    {
        var buf = new byte[size];
        BitConverter.TryWriteBytes(buf, port);
        fill?.Invoke(buf);
        return DeviceIoControl(hub, code, buf, size, buf, size, out int got, IntPtr.Zero) && got > 0 ? buf : null;
    }

    public static List<Port> Read()
    {
        var ports = new List<Port>();
        // Every device on USB by the hub it hangs off and its port there.
        var devices = new Dictionary<(uint hub, uint port), (uint node, string id)>();
        foreach (string id in DevNodes.Under("USB"))
            if (DevNodes.Node(id) is uint n && DevNodes.Parent(n) is uint up && DevNodes.Number(n, DevNodes.Address) is uint at && !id.Contains("&MI_", StringComparison.OrdinalIgnoreCase)) devices[(up, at)] = (n, id);

        int number = 0;
        foreach (string hubId in DevNodes.Under("USB"))
        {
            if (DevNodes.Node(hubId) is not uint node || PathOf(hubId) is not string path) continue;
            using var hub = CreateFileW(path, 0x40000000 /* GENERIC_WRITE, which the hub driver asks for */, 2, IntPtr.Zero, 3, 0, IntPtr.Zero);
            if (hub.IsInvalid) continue;
            // USB_NODE_INFORMATION: the node's type, then the hub's descriptor, whose third byte is its number of ports.
            if (Ask(hub, NODE_INFORMATION, 0, 76) is not { } info || info[6] is 0 or > 127) continue;
            number++;
            for (int p = 1; p <= info[6] && ports.Count < 300; p++)
            {
                devices.TryGetValue((node, (uint)p), out var d);
                ports.Add(PortOf(hub, number, p, d.node, d.id));
            }
        }
        return ports;
    }

    static string? PathOf(string hubId)
    {
        var cls = HubInterface;
        if (CM_Get_Device_Interface_List_SizeW(out uint size, ref cls, hubId, 0) != 0 || size is <= 1 or > 8192) return null;
        var buf = new char[size];
        return CM_Get_Device_Interface_ListW(ref cls, hubId, buf, size, 0) == 0 && new string(buf).Split('\0')[0] is { Length: > 0 } s ? s : null;
    }

    static Port PortOf(SafeFileHandle hub, int number, int p, uint node, string? id)
    {
        var connector = Ask(hub, PORT_CONNECTOR, p, 256);
        uint props = connector != null ? BitConverter.ToUInt32(connector, 8) : 0;
        // Asked with every protocol set (USB 1.1, 2.0, 3.0), it answers with the ones the port does and how the device runs.
        var v2 = Ask(hub, CONNECTION_EX_V2, p, 16, b => { BitConverter.TryWriteBytes(b.AsSpan(4), 16); BitConverter.TryWriteBytes(b.AsSpan(8), 7); });
        uint can = v2 != null ? BitConverter.ToUInt32(v2, 8) : 0, flags = v2 != null ? BitConverter.ToUInt32(v2, 12) : 0;
        // USB_NODE_CONNECTION_INFORMATION_EX, packed: port, 18 bytes of device descriptor, configuration, speed, hub, address, pipes, status, then the pipes.
        var ex = Ask(hub, CONNECTION_EX, p, 35 + 30 * 12);
        Plugged? plugged = null;
        if (ex != null && BitConverter.ToUInt32(ex, 31) == 1)
        {
            string ids = $"{BitConverter.ToUInt16(ex, 12):X4}:{BitConverter.ToUInt16(ex, 14):X4}";
            plugged = new(
                id == null ? "USB device" : DevNodes.Text(node, DevNodes.BusReported) ?? DevNodes.Name(node) ?? "USB device", id == null ? null : DevNodes.Text(node, DevNodes.Maker), ids, id == null ? null : SerialOf(id),
                ex[24] != 0, Version(BitConverter.ToUInt16(ex, 6)), RunsAt(ex[23], flags), CanDo(ex[23], flags), id != null && DevNodes.Awake(node) ? Milliamps(hub, p, ex[23] >= 3 || (flags & 1) != 0) : null,
                id == null ? null : string.Join(" ", new[] { DevNodes.Text(node, DevNodes.DriverProvider), DevNodes.Text(node, DevNodes.DriverVersion) }.OfType<string>()));
        }
        return new(number, p, (props & 8) != 0, (can & 4) != 0, (props & 1) != 0, plugged);
    }

    /// The configuration descriptor's bMaxPower: units of 2 mA, and of 8 mA on a USB 3 link.
    static int? Milliamps(SafeFileHandle hub, int port, bool super)
    {
        // USB_DESCRIPTOR_REQUEST: the port, a setup packet (GET_DESCRIPTOR, configuration 0, 9 bytes), then room for the answer.
        var r = Ask(hub, DESCRIPTOR, port, 12 + 9, b => { b[4] = 0x80; b[5] = 6; b[7] = 2; b[10] = 9; });
        return r != null && r[12] == 9 && r[13] == 2 && r[20] > 0 ? r[20] * (super ? 8 : 2) : null;
    }

    /// bcdUSB: 0210h is "2.1".
    public static string Version(ushort bcd) => $"{bcd >> 8:X}.{bcd >> 4 & 15:X}{((bcd & 15) != 0 ? $"{bcd & 15:X}" : "")}";
    // USB_NODE_CONNECTION_INFORMATION_EX_V2's flags: 1 runs at SuperSpeed, 2 could, 4 runs at SuperSpeedPlus, 8 could.
    public static string RunsAt(byte speed, uint flags) => (flags & 4) != 0 ? "10 Gbit/s or more" : (flags & 1) != 0 || speed == 3 ? "5 Gbit/s" : speed switch { 2 => "480 Mbit/s", 1 => "12 Mbit/s", _ => "1.5 Mbit/s" };
    public static string CanDo(byte speed, uint flags) => (flags & 8) != 0 ? "10 Gbit/s or more" : (flags & 2) != 0 ? "5 Gbit/s" : RunsAt(speed, flags);
    /// The last part of a device's id is its serial number, unless Windows made it up, which puts an & in it.
    public static string? SerialOf(string id) => id.Split('\\') is { Length: 3 } p && p[2].Length > 0 && !p[2].Contains('&') ? p[2] : null;

    public static readonly string[] Cols = ["Hub", "Port", "Kind", "Plugged in", "USB", "Runs at", "Can do", "Asks for", "Maker", "Ids", "Driver"];
    public static object?[] Row(Port p) => [p.Hub, p.Number, string.Join(", ", new[] { p.TypeC ? "Type-C" : null, p.Usb3 ? "USB 3" : "USB 2", p.ForPerson ? null : "inside" }.OfType<string>()),
        p.Device?.Name, p.Device?.Version, p.Device?.RunsAt, p.Device?.CanDo, p.Device?.Milliamps is int ma ? $"{ma} mA" : null, p.Device?.Maker, p.Device?.Ids, p.Device?.Driver is { Length: > 0 } dr ? dr : null];

    public static IEnumerable<string> SelfChecks()
    {
        if (Version(0x0200) != "2.0" || Version(0x0210) != "2.1" || Version(0x0320) != "3.2") yield return "a USB version reads wrong";
        if (RunsAt(2, 2) != "480 Mbit/s" || CanDo(2, 2) != "5 Gbit/s" || RunsAt(3, 1) != "5 Gbit/s" || RunsAt(3, 1 | 4) != "10 Gbit/s or more") yield return "a USB device's speed reads wrong";
        if (SerialOf(@"USB\VID_046D&PID_C52B\5&2D8E5A9C&0&3") != null || SerialOf(@"USB\VID_0781&PID_5581\4C530001230101117392") != "4C530001230101117392") yield return "a USB serial number is told apart wrong";
        if (Row(new(1, 4, true, true, true, null)) is not [1, 4, "Type-C, USB 3", null, ..] || Row(new(1, 4, true, true, true, null)).Length != Cols.Length) yield return "an empty USB port reads wrong";
    }
}
