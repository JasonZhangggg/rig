// The devices plugged into the PC, for My PC's Devices tab (packages/core/src/devices.ts): screens with their refresh
// rate and HDR, then mice, keyboards, audio, cameras, game controllers, USB drives and Bluetooth devices from Windows' device
// list, each with Device Manager's problem code, a USB drive's link speed and a Bluetooth device's battery where Windows
// has them. Any other device shows only when Windows reports a problem with it. Read when the tab asks; only reads.

using System.Diagnostics;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

namespace Rig.Helper;

public static class Devices
{
    public record Usb(int Now, int Best);
    /// Maker: Windows' own name for who made it, when that isn't a stand-in like "(Standard system devices)"; core puts it in front of a bare name.
    /// Container: Windows' id for the one physical thing a device is part of, so core can name a webcam's microphone after the webcam.
    public record Device(string Kind, string Name, string Id, int? Problem = null, int? BatteryPercent = null, Usb? Usb = null, int? RefreshHz = null, int? MaxRefreshHz = null, string? Hdr = null, string? Maker = null, string? Container = null);

    /// A row of Win32_PnPEntity.
    record Entity(string Name, string Class, string Id, int Problem);

    /// Code 45: Windows remembers the device, but it isn't plugged in.
    const int Unplugged = 45;

    /// The devices, with the speakers and microphones (Audio.cs) and the printers (Printers.cs). `owner` is the Rig app's
    /// account, whose own settings say which printer is the default and whether Windows picks it.
    public static object Read(string? owner = null) => new { at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), devices = List(), sound = Safe(Audio.Read), printers = Safe(() => Printers.Read(owner)) };

    /// A part of the read that fails is left out, so the rest still shows.
    static object? Safe(Func<object?> read) { try { return read(); } catch (Exception) { return null; } }

    static List<Device> List()
    {
        var list = Screens();
        var entities = Query("SELECT Name, PNPClass, PNPDeviceID, ConfigManagerErrorCode, Present FROM Win32_PnPEntity")
            .Where(o => o["Present"] is not false)
            .Select(o => new Entity(Str(o, "Name"), Str(o, "PNPClass"), Str(o, "PNPDeviceID"), (int)Num(o, "ConfigManagerErrorCode")))
            .Where(e => e.Id.Length > 0)
            .ToList();
        var batteries = Batteries(entities);
        var seen = new HashSet<(string, string, int)>();
        foreach (var e in entities)
        {
            string? usbDevice = e.Class == "DiskDrive" ? UsbAncestor(e.Id) : null;
            if (KindOf(e.Class, e.Id, e.Name, e.Problem, usbDevice != null) is not string kind) continue;
            string name = BetterName(e.Id, CleanName(e.Name));
            // One gaming mouse can be three "HID-compliant mouse" entries; it reads as one device.
            if (!seen.Add((kind, name, e.Problem))) continue;
            int? battery = kind == "bluetooth" && Address(e.Id) is string a && batteries.TryGetValue(a, out int pct) ? pct : null;
            list.Add(new Device(kind, name, e.Id, e.Problem == 0 ? null : e.Problem, battery, usbDevice != null ? UsbLink(usbDevice) : null,
                Maker: kind is "mouse" or "keyboard" or "camera" or "controller" or "usb" ? Maker(e.Id) : null,
                Container: kind is "audio" or "camera" ? Container(e.Id) : null));
        }
        return list;
    }

    static readonly Regex GameController = new(@"game ?controller|gamepad|joystick", RegexOptions.IgnoreCase);
    /// Older webcam drivers put cameras in the Image class, beside scanners.
    static readonly Regex Webcam = new(@"cam\b|camera|webcam", RegexOptions.IgnoreCase);

    /// Which kind of device a row of Windows' device list is, or null to leave it out.
    public static string? KindOf(string cls, string id, string name, int problem, bool usbDisk)
    {
        if (problem == Unplugged) return null;
        string? kind = cls switch
        {
            "Mouse" => "mouse",
            "Keyboard" => "keyboard",
            "AudioEndpoint" => "audio",
            "Camera" => "camera",
            "Image" when Webcam.IsMatch(name) => "camera",
            "XnaComposite" or "XboxComposite" => "controller",
            "HIDClass" when GameController.IsMatch(name) => "controller",
            "Bluetooth" when Paired(id) || Radio(id) => "bluetooth",
            "DiskDrive" when usbDisk => "usb",
            "USBDevice" => "usb",
            _ => null,
        };
        if (kind != null || problem == 0) return kind;
        return cls == "Monitor" ? "monitor" : cls == "Bluetooth" ? "bluetooth" : id.StartsWith(@"USB\", StringComparison.OrdinalIgnoreCase) ? "usb" : "other";
    }

    /// A paired Bluetooth device itself, not one of the services Windows lists under it.
    static bool Paired(string id) => id.StartsWith(@"BTHENUM\DEV_", StringComparison.OrdinalIgnoreCase) || id.StartsWith(@"BTHLE\DEV_", StringComparison.OrdinalIgnoreCase);

    /// The PC's own Bluetooth radio, on USB or PCI.
    static bool Radio(string id) => id.StartsWith(@"USB\", StringComparison.OrdinalIgnoreCase) || id.StartsWith(@"PCI\", StringComparison.OrdinalIgnoreCase);

    static readonly Regex DiskSuffix = new(@"\s+(SCSI Disk Device|USB Device)$", RegexOptions.IgnoreCase);
    public static string CleanName(string name) => DiskSuffix.Replace(name.Trim(), "");

    /// A Bluetooth device's address, the last 12 hex digits standing alone in any of its entries' ids.
    public static string? Address(string id)
    {
        var m = Regex.Matches(id, @"(?<![0-9A-F])[0-9A-F]{12}(?![0-9A-F])", RegexOptions.IgnoreCase);
        return m.Count > 0 ? m[^1].Value.ToUpperInvariant() : null;
    }

    // ----- Screens -----

    /// Each screen by the name the inventory gives it, which the refresh rate fix takes, with its rate and HDR.
    static List<Device> Screens()
    {
        var hdr = HdrByGdi();
        var list = new List<Device>();
        foreach (var (name, gdi) in Inventory.NamedScreens())
        {
            var dm = Native.NewDevMode();
            if (!Native.EnumDisplaySettings(gdi, Native.ENUM_CURRENT_SETTINGS, ref dm)) continue;
            int max = Math.Max(dm.dmDisplayFrequency, Inventory.MaxRefresh(gdi, dm.dmPelsWidth, dm.dmPelsHeight));
            list.Add(new Device("monitor", name, name, RefreshHz: dm.dmDisplayFrequency, MaxRefreshHz: max, Hdr: hdr.GetValueOrDefault(gdi)));
        }
        return list;
    }

    const uint QDC_ONLY_ACTIVE_PATHS = 2, GET_SOURCE_NAME = 1, GET_ADVANCED_COLOR_INFO = 9, GET_ADVANCED_COLOR_INFO_2 = 15;

    [StructLayout(LayoutKind.Sequential)]
    struct PATH_INFO
    {
        public Native.LUID srcAdapter; public uint srcId, srcModeIdx, srcStatus;
        public Native.LUID tgtAdapter; public uint tgtId, tgtModeIdx, tech, rotation, scaling, refNum, refDen, scanLine; public int targetAvailable; public uint tgtStatus;
        public uint flags;
    }

    [StructLayout(LayoutKind.Sequential, Size = 64)] struct MODE_INFO { public uint infoType, id; public Native.LUID adapter; }
    [StructLayout(LayoutKind.Sequential)] struct HEADER { public uint type, size; public Native.LUID adapter; public uint id; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct SOURCE_NAME { public HEADER header; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string gdiName; }

    /// DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO: bit 0 supported, bit 1 on. Older Windows' only answer.
    [StructLayout(LayoutKind.Sequential)] struct COLOR_INFO { public HEADER header; public uint value, colorEncoding, bitsPerColorChannel; }

    /// DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO_2 (Windows 11 24H2): bit 4 HDR supported, bit 5 HDR on. The older answer
    /// also counts a screen with only wide color or color management as supported, so this one is asked first.
    [StructLayout(LayoutKind.Sequential)] struct COLOR_INFO_2 { public HEADER header; public uint value, colorEncoding, bitsPerColorChannel, activeColorMode; }

    [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags, out uint paths, out uint modes);
    [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags, ref uint paths, [Out] PATH_INFO[] p, ref uint modes, [Out] MODE_INFO[] m, IntPtr topology);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref SOURCE_NAME info);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref COLOR_INFO info);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref COLOR_INFO_2 info);

    /// "on" or "off" for each screen that can show HDR, by its GDI name (\\.\DISPLAY1).
    static Dictionary<string, string> HdrByGdi()
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, out uint np, out uint nm) != 0) return map;
        var paths = new PATH_INFO[np];
        var modes = new MODE_INFO[nm];
        if (QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, ref np, paths, ref nm, modes, IntPtr.Zero) != 0) return map;
        for (int i = 0; i < np; i++)
        {
            var src = new SOURCE_NAME { header = Header<SOURCE_NAME>(GET_SOURCE_NAME, paths[i].srcAdapter, paths[i].srcId), gdiName = "" };
            if (DisplayConfigGetDeviceInfo(ref src) != 0) continue;
            var two = new COLOR_INFO_2 { header = Header<COLOR_INFO_2>(GET_ADVANCED_COLOR_INFO_2, paths[i].tgtAdapter, paths[i].tgtId) };
            if (DisplayConfigGetDeviceInfo(ref two) == 0)
            {
                if ((two.value & 0x10) != 0) map[src.gdiName] = (two.value & 0x20) != 0 ? "on" : "off";
                continue;
            }
            var one = new COLOR_INFO { header = Header<COLOR_INFO>(GET_ADVANCED_COLOR_INFO, paths[i].tgtAdapter, paths[i].tgtId) };
            if (DisplayConfigGetDeviceInfo(ref one) == 0 && (one.value & 1) != 0) map[src.gdiName] = (one.value & 2) != 0 ? "on" : "off";
        }
        return map;
    }

    static HEADER Header<T>(uint type, Native.LUID adapter, uint id) where T : struct =>
        new() { type = type, size = (uint)Marshal.SizeOf<T>(), adapter = adapter, id = id };

    // ----- Windows' device tree -----

    [StructLayout(LayoutKind.Sequential)] struct DEVPROPKEY { public Guid fmtid; public uint pid; }

    /// The battery Windows' Bluetooth settings show, a byte from 0 to 100, on whichever of the device's entries has it.
    static readonly DEVPROPKEY BatteryKey = new() { fmtid = new Guid("104EA319-6EE2-4701-BD47-8DDBF425BBE5"), pid = 2 };
    /// The product name the device itself reports, better than Windows' "HID-compliant mouse".
    static readonly DEVPROPKEY BusReportedName = new() { fmtid = new Guid("540B947E-8B40-45BC-A8A2-6A0B894CBDA2"), pid = 4 };
    /// Who made the device, as its driver tells Windows (DEVPKEY_Device_Manufacturer).
    static readonly DEVPROPKEY ManufacturerKey = new() { fmtid = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), pid = 13 };
    /// The physical device an entry belongs to (DEVPKEY_Device_ContainerId): a webcam's camera and microphone share one.
    static readonly DEVPROPKEY ContainerKey = new() { fmtid = new Guid("8C7ED206-3F8A-4827-B3AB-AE9E1FAEFC6C"), pid = 2 };
    const uint DEVPROP_TYPE_BYTE = 0x03, DEVPROP_TYPE_GUID = 0x0D, DEVPROP_TYPE_STRING = 0x12, CM_DRP_ADDRESS = 0x1D, CR_SUCCESS = 0;
    static readonly Guid UsbHubInterface = new("F18A0E88-C30C-11D0-8815-00A0C906BED8");

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern uint CM_Locate_DevNodeW(out uint devInst, string deviceId, uint flags);
    [DllImport("cfgmgr32.dll")] static extern uint CM_Get_Parent(out uint parent, uint devInst, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern uint CM_Get_Device_IDW(uint devInst, [Out] char[] buffer, int length, uint flags);
    [DllImport("cfgmgr32.dll")] static extern uint CM_Get_DevNode_PropertyW(uint devInst, ref DEVPROPKEY key, out uint type, [Out] byte[]? buffer, ref uint size, uint flags);
    [DllImport("cfgmgr32.dll")] static extern uint CM_Get_DevNode_Registry_PropertyW(uint devInst, uint property, out uint regType, [Out] byte[]? buffer, ref uint length, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern uint CM_Get_Device_Interface_List_SizeW(out uint length, ref Guid cls, string deviceId, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern uint CM_Get_Device_Interface_ListW(ref Guid cls, string deviceId, [Out] char[] buffer, uint length, uint flags);

    static uint? Node(string id) => CM_Locate_DevNodeW(out uint dev, id, 0) == CR_SUCCESS ? dev : null;

    static uint? Parent(uint dev) => CM_Get_Parent(out uint p, dev, 0) == CR_SUCCESS ? p : null;

    static string? IdOf(uint dev)
    {
        var buf = new char[400];
        return CM_Get_Device_IDW(dev, buf, buf.Length, 0) == CR_SUCCESS ? new string(buf).TrimEnd('\0') : null;
    }

    static byte[]? Property(uint dev, DEVPROPKEY key, uint wantType)
    {
        uint size = 0;
        CM_Get_DevNode_PropertyW(dev, ref key, out uint type, null, ref size, 0);
        if (size == 0 || size > 4096) return null;
        var buf = new byte[size];
        return CM_Get_DevNode_PropertyW(dev, ref key, out type, buf, ref size, 0) == CR_SUCCESS && type == wantType ? buf : null;
    }

    /// The battery of every Bluetooth device that reports one, by its address.
    static Dictionary<string, int> Batteries(List<Entity> entities)
    {
        var map = new Dictionary<string, int>();
        foreach (var e in entities)
        {
            if (!e.Id.StartsWith("BTH", StringComparison.OrdinalIgnoreCase) || Address(e.Id) is not string a) continue;
            if (Node(e.Id) is not uint dev || Property(dev, BatteryKey, DEVPROP_TYPE_BYTE) is not [byte pct, ..] || pct > 100) continue;
            map[a] = Math.Max(map.GetValueOrDefault(a), pct);
        }
        return map;
    }

    static bool Generic(string name) => name.Length == 0 || name.StartsWith("HID-compliant", StringComparison.OrdinalIgnoreCase) || name.StartsWith("HID Keyboard", StringComparison.OrdinalIgnoreCase) || name.StartsWith("USB Input Device", StringComparison.OrdinalIgnoreCase);

    /// Windows' generic name swapped for the one the device itself reports, from it or the two entries above it.
    static string BetterName(string id, string name)
    {
        if (!Generic(name) || Node(id) is not uint dev) return name;
        for (int up = 0; up < 3; up++)
        {
            if (Property(dev, BusReportedName, DEVPROP_TYPE_STRING) is byte[] b && Encoding.Unicode.GetString(b).TrimEnd('\0').Trim() is { Length: > 0 } said && !Generic(said)) return said;
            if (Parent(dev) is not uint p) break;
            dev = p;
        }
        return name;
    }

    /// A maker name that's only Windows standing in for one: "(Standard system devices)", "Microsoft" for its own drivers, "Generic".
    public static bool StandIn(string maker) => maker.Length == 0 || Regex.IsMatch(maker, @"^\(?(standard|generic|compatible|unknown)\b|^microsoft\b|^windows\b", RegexOptions.IgnoreCase);

    /// The device's maker from it or the two entries above it with the same USB vendor id (never the hub it's plugged
    /// into), or null when each only has a stand-in.
    static string? Maker(string id)
    {
        if (Node(id) is not uint dev) return null;
        string? vid = Regex.Match(id, @"VID_[0-9A-F]{4}", RegexOptions.IgnoreCase) is { Success: true } v ? v.Value : null;
        for (int up = 0; up < 3; up++)
        {
            if (Property(dev, ManufacturerKey, DEVPROP_TYPE_STRING) is byte[] b && Encoding.Unicode.GetString(b).TrimEnd('\0').Trim() is { Length: > 0 } m && !StandIn(m)) return m;
            if (vid == null || Parent(dev) is not uint p || IdOf(p) is not string pid || !pid.Contains(vid, StringComparison.OrdinalIgnoreCase)) break;
            dev = p;
        }
        return null;
    }

    // ----- The devices that may wake the PC -----

    const uint HARDWARE_ID = 0x80000000, PRESENT = 0x20000000;
    /// Every "can wake the PC" capability, from device states D0 to D3 and sleep states S0 to S3.
    const uint WAKE_CAPS = 0x000000F0 | 0x00F00000;
    const int MaxWakers = 64;
    [DllImport("powrprof.dll", SetLastError = true)] static extern byte DevicePowerEnumDevices(uint index, uint how, uint caps, [Out] byte[]? buffer, ref uint size);

    static string? PowerDevice(uint index, uint how)
    {
        uint size = 0;
        DevicePowerEnumDevices(index, how, WAKE_CAPS, null, ref size);
        if (size is 0 or > 16_384) return null;
        var buffer = new byte[size];
        if (DevicePowerEnumDevices(index, how, WAKE_CAPS, buffer, ref size) == 0) return null;
        // The first string of what may be a list.
        string s = Encoding.Unicode.GetString(buffer);
        int end = s.IndexOf('\0');
        return (end < 0 ? s : s[..end]).Trim() is { Length: > 0 } text ? text : null;
    }

    /// Each device that can wake the PC, by the name powercfg lists it under, with its hardware id's device: the name it
    /// reports for itself (from it or what it's part of), its maker and its place on USB. Windows gives a list by name and
    /// the same list by hardware id, in the same order (powrprof's DevicePowerEnumDevices, which powercfg itself uses).
    public static System.Text.Json.Nodes.JsonArray WakeNames()
    {
        var found = new List<(string Name, string Hardware)>();
        for (uint i = 0; i < MaxWakers; i++)
        {
            if (PowerDevice(i, PRESENT) is not string name) break;
            if (PowerDevice(i, PRESENT | HARDWARE_ID) is string hardware) found.Add((name, hardware));
        }
        var list = new System.Text.Json.Nodes.JsonArray();
        // Only a name that says nothing by itself needs the rest looked up.
        if (!found.Any(f => Generic(f.Name))) return list;
        var ids = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var o in Query("SELECT PNPDeviceID, HardwareID FROM Win32_PnPEntity WHERE PNPClass='Keyboard' OR PNPClass='Mouse' OR PNPClass='HIDClass'"))
            using (o)
                foreach (string h in o["HardwareID"] as string[] ?? []) ids.TryAdd(h, Str(o, "PNPDeviceID"));
        foreach (var (name, hardware) in found.Where(f => Generic(f.Name)))
        {
            if (!ids.TryGetValue(hardware, out var id) || id.Length == 0) continue;
            var o = new System.Text.Json.Nodes.JsonObject { ["name"] = name, ["id"] = id };
            string real = BetterName(id, name);
            if (real != name && !Generic(real)) o["real"] = real;
            if (Maker(id) is string maker) o["maker"] = maker;
            if (Port(id) is int port) o["port"] = port;
            list.Add(o);
        }
        return list;
    }

    /// Where a USB device is plugged in, as "Port_#0003.Hub_#0001" (DEVPKEY_Device_LocationInfo).
    static readonly DEVPROPKEY LocationKey = new() { fmtid = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), pid = 15 };

    /// The USB port the device, or the thing it's part of, is plugged into. Null for one that isn't on USB.
    static int? Port(string id)
    {
        if (Node(id) is not uint dev) return null;
        for (int up = 0; up < 4; up++)
        {
            if (Property(dev, LocationKey, DEVPROP_TYPE_STRING) is byte[] b && PortOf(Encoding.Unicode.GetString(b)) is int port) return port;
            if (Parent(dev) is not uint p) break;
            dev = p;
        }
        return null;
    }
    static int? PortOf(string location) => Regex.Match(location, @"Port_#(\d{4})", RegexOptions.IgnoreCase) is { Success: true } m ? int.Parse(m.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture) : null;

    /// The device's container id, as "{guid}", or null when Windows has none.
    static string? Container(string id) =>
        Node(id) is uint dev && Property(dev, ContainerKey, DEVPROP_TYPE_GUID) is { Length: 16 } g ? new Guid(g).ToString("B") : null;

    /// The USB device a drive is on: USBSTOR's parent, or a UAS drive's (SCSI\DISK...) parent.
    static string? UsbAncestor(string id)
    {
        if (Node(id) is not uint dev) return null;
        for (int up = 0; up < 4 && Parent(dev) is uint p; up++)
        {
            dev = p;
            if (IdOf(dev) is string pid && pid.StartsWith(@"USB\VID_", StringComparison.OrdinalIgnoreCase)) return pid;
        }
        return null;
    }

    // ----- USB link speed -----

    /// USB_NODE_CONNECTION_INFORMATION_EX_V2: the port asked about, the protocols asked about, and what the device does.
    [StructLayout(LayoutKind.Sequential)] struct CONNECTION_V2 { public uint connectionIndex, length, supportedUsbProtocols, flags; }

    const uint IOCTL_USB_GET_NODE_CONNECTION_INFORMATION_EX_V2 = 0x22045C, GENERIC_WRITE = 0x40000000, FILE_SHARE_WRITE = 2, OPEN_EXISTING = 3;
    const uint USB110 = 1, USB200 = 2, USB300 = 4, OPERATING_AT_SUPERSPEED = 1, SUPERSPEED_CAPABLE = 2;

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool DeviceIoControl(SafeFileHandle device, uint code, ref CONNECTION_V2 input, int inputSize, ref CONNECTION_V2 output, int outputSize, out int returned, IntPtr overlapped);

    /// The USB a device runs at and the fastest it can do, from the hub port it's plugged into. Null when Windows won't say.
    static Usb? UsbLink(string usbDeviceId)
    {
        try
        {
            if (Node(usbDeviceId) is not uint dev || Parent(dev) is not uint hub || IdOf(hub) is not string hubId) return null;
            uint len = 4, type;
            var port = new byte[4];
            if (CM_Get_DevNode_Registry_PropertyW(dev, CM_DRP_ADDRESS, out type, port, ref len, 0) != CR_SUCCESS) return null;
            var cls = UsbHubInterface;
            if (CM_Get_Device_Interface_List_SizeW(out uint size, ref cls, hubId, 0) != CR_SUCCESS || size <= 1) return null;
            var list = new char[size];
            if (CM_Get_Device_Interface_ListW(ref cls, hubId, list, size, 0) != CR_SUCCESS) return null;
            string path = new string(list).Split('\0')[0];
            if (path.Length == 0) return null;
            using var h = CreateFileW(path, GENERIC_WRITE, FILE_SHARE_WRITE, IntPtr.Zero, OPEN_EXISTING, 0, IntPtr.Zero);
            if (h.IsInvalid) return null;
            var ask = new CONNECTION_V2 { connectionIndex = BitConverter.ToUInt32(port, 0), length = (uint)Marshal.SizeOf<CONNECTION_V2>(), supportedUsbProtocols = USB110 | USB200 | USB300 };
            var got = ask;
            if (!DeviceIoControl(h, IOCTL_USB_GET_NODE_CONNECTION_INFORMATION_EX_V2, ref ask, (int)ask.length, ref got, (int)ask.length, out _, IntPtr.Zero)) return null;
            return new Usb((got.flags & OPERATING_AT_SUPERSPEED) != 0 ? 3 : 2, (got.flags & SUPERSPEED_CAPABLE) != 0 ? 3 : 2);
        }
        catch { return null; }
    }

    // ----- WMI -----

    static IEnumerable<ManagementBaseObject> Query(string wql)
    {
        try
        {
            var options = new System.Management.EnumerationOptions { Timeout = TimeSpan.FromSeconds(5), ReturnImmediately = true, Rewindable = false };
            using var s = new ManagementObjectSearcher(new ManagementScope(@"root\cimv2"), new ObjectQuery(wql), options);
            using var found = s.Get();
            return found.Cast<ManagementBaseObject>().ToList();
        }
        catch { return []; }
    }

    static string Str(ManagementBaseObject o, string p) => (o[p]?.ToString() ?? "").Trim();
    static long Num(ManagementBaseObject o, string p) { try { return Convert.ToInt64(o[p] ?? 0L); } catch { return 0; } }

    /// The rules against ids like those on real PCs, and the read's time, for --selftest.
    public static IEnumerable<string> SelfChecks()
    {
        var kinds = new (string cls, string id, string name, int problem, bool usbDisk, string? want)[]
        {
            ("Mouse", @"HID\VID_046D&PID_C547&MI_01&COL01\8&1B2C3D4E&0&0000", "HID-compliant mouse", 0, false, "mouse"),
            ("AudioEndpoint", @"SWD\MMDEVAPI\{0.0.0.00000000}.{A1B2}", "Speakers (Realtek USB Audio)", 0, false, "audio"),
            ("HIDClass", @"HID\VID_045E&PID_0B12&IG_00\9&1", "HID-compliant game controller", 0, false, "controller"),
            ("HIDClass", @"HID\VID_046D&PID_C547&MI_02\8&1", "HID-compliant vendor-defined device", 0, false, null),
            ("Bluetooth", @"BTHENUM\DEV_A0B1C2D3E4F5\7&2D3B5A8&0&BLUETOOTHDEVICE_A0B1C2D3E4F5", "WH-1000XM5", 0, false, "bluetooth"),
            ("Bluetooth", @"BTHLEDEVICE\{0000180F-0000-1000-8000-00805F9B34FB}_DEV_VID&02046D_PID&B034_REV&0005_D4E5F6A7B8C9\8&1", "Bluetooth LE Generic Attribute Service", 0, false, null),
            ("Bluetooth", @"USB\VID_8087&PID_0033\5&3C4D5E6F&0&14", "Intel(R) Wireless Bluetooth(R)", 0, false, "bluetooth"),
            ("DiskDrive", @"SCSI\DISK&VEN_SAMSUNG&PROD_PSSD_T7\7&1A2B3C4D&0&000000", "Samsung PSSD T7 SCSI Disk Device", 0, true, "usb"),
            ("DiskDrive", @"SCSI\DISK&VEN_NVME&PROD_SAMSUNG_SSD_990\5&1", "Samsung SSD 990 PRO 2TB", 0, false, null),
            ("USB", @"USB\ROOT_HUB30\4&1", "USB Root Hub (USB 3.0)", 0, false, null),
            ("USB", @"USB\VID_0000&PID_0002\5&1", "Unknown USB Device (Device Descriptor Request Failed)", 43, false, "usb"),
            ("", @"ROOT\UNKNOWN\0000", "Unknown device", 28, false, "other"),
            ("Mouse", @"HID\VID_1532&PID_0084\7&1", "HID-compliant mouse", Unplugged, false, null),
            ("Camera", @"USB\VID_12D1&PID_4321&MI_00\7&1", "UVC Camera", 0, false, "camera"),
            ("Image", @"USB\VID_046D&PID_0825&MI_00\7&1", "Logitech HD Webcam C270", 0, false, "camera"),
            ("Image", @"USB\VID_04B8&PID_1181\7&1", "EPSON ET-2810 Series", 0, false, null),
        };
        foreach (var k in kinds)
            if (KindOf(k.cls, k.id, k.name, k.problem, k.usbDisk) is var got && got != k.want)
                yield return $"device kind for {k.name} is {got ?? "none"}, not {k.want ?? "none"}";
        if (Address(@"BTHENUM\{0000111E-0000-1000-8000-00805F9B34FB}_LOCALMFG&0002\7&2D3B5A8&0&A0B1C2D3E4F5_C00000000") != "A0B1C2D3E4F5"
            || Address(@"BTHLE\DEV_d4e5f6a7b8c9\7&3E4F5A6B&0&D4E5F6A7B8C9") != "D4E5F6A7B8C9" || Address(@"HID\VID_046D\1") != null)
            yield return "reading a Bluetooth device's address from its id is off";
        if (PortOf("Port_#0003.Hub_#0001\0") != 3 || PortOf("0000.0014.0000.003.001.000") != null) yield return "reading a USB port from a device's place is off";
        // The read on this PC: a runner may have no keyboard, but it must answer.
        if (WakeNames().Any(w => w?["name"] is null || w["id"] is null)) yield return "a device that can wake the PC came without its name or id";
        if (CleanName("Samsung PSSD T7 SCSI Disk Device") != "Samsung PSSD T7" || CleanName("SanDisk Cruzer Blade USB Device") != "SanDisk Cruzer Blade")
            yield return "cleaning a drive's name is off";
        if (!StandIn("(Standard system devices)") || !StandIn("Microsoft") || StandIn("Logitech"))
            yield return "telling a real maker from Windows' stand-in is off";
        var started = Stopwatch.StartNew();
        var read = List();
        if (started.ElapsedMilliseconds > 1500) yield return $"the device read took {started.ElapsedMilliseconds} ms";
        if (read.Count == 0) yield return "the device read found nothing";
    }
}
