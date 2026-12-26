// Each network adapter's facts for its sheet, as HWiNFO's Network page and AIDA64's list them: one unit for every adapter
// that's a real device. What it is and its link are Windows' own network classes (root\StandardCimv2, the ones behind
// Get-NetAdapter), its driver and its slot link come from the device tree (DevNodes.cs), and Wi-Fi from the WLAN API. A
// Wi-Fi password is never asked for. The network's name and every address stay on the PC (the table marks them so).

using System.Globalization;
using System.Management;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

namespace Rig.Helper;

public static class NetFacts
{
    static T? Try<T>(Func<T?> read) { try { return read(); } catch (Exception) { return default; } }
    const string Cim = @"root\StandardCimv2";

    /// One driver setting, as Device Manager's Advanced tab has it.
    public sealed record Setting(string Keyword, string Name, string Now, string[] Choices);

    static object? Of(ManagementBaseObject o, string p) => Try(() => o[p]);
    static string? Str(ManagementBaseObject o, string p) => Of(o, p) switch { string s when s.Trim().Length > 0 => s.Trim(), string[] a => a.FirstOrDefault(x => x.Trim().Length > 0)?.Trim(), _ => null };
    static double? Num(ManagementBaseObject o, string p) => Of(o, p) is { } v ? Try<double?>(() => Convert.ToDouble(v, CultureInfo.InvariantCulture)) : null;

    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner)
    {
        var adapters = Try(() => Wmi.Query(Cim, "SELECT * FROM MSFT_NetAdapter")) ?? [];
        // On PCI Express or USB, or a virtual machine's own. Not the ones programs and Windows itself make (VPNs, Bluetooth, Wi-Fi Direct).
        var real = adapters.Where(a => Regex.IsMatch(Str(a, "PnPDeviceID") ?? "", @"^(PCI|USB|VMBUS)\\", RegexOptions.IgnoreCase) && Of(a, "Hidden") is not true).ToList();
        if (real.Count == 0) yield break;
        var settings = (Try(() => Wmi.Query(Cim, "SELECT Name, RegistryKeyword, DisplayName, DisplayValue, ValidDisplayValues FROM MSFT_NetAdapterAdvancedPropertySettingData")) ?? [])
            .Where(x => Str(x, "RegistryKeyword") != null).ToLookup(x => Str(x, "Name") ?? "", x => new Setting(Str(x, "RegistryKeyword")!, Str(x, "DisplayName") ?? Str(x, "RegistryKeyword")!, Str(x, "DisplayValue") ?? "", Of(x, "ValidDisplayValues") as string[] ?? []));
        var interfaces = (Try(NetworkInterface.GetAllNetworkInterfaces) ?? []).ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
        var ids = Ids(real.Select(a => Str(a, "PnPDeviceID")!).ToList());
        // The one the PC's traffic goes through first, then wired before Wi-Fi.
        var sheets = real.Select((a, i) => (Sheet: One(a, ids[i], settings[Str(a, "Name") ?? ""].ToList(), interfaces.GetValueOrDefault(Str(a, "InterfaceGuid") ?? "")), Up: Num(a, "MediaConnectState") == 1, Way: interfaces.GetValueOrDefault(Str(a, "InterfaceGuid") ?? "") is { } n && Try(() => n.GetIPProperties().GatewayAddresses.Count > 0))).ToList();
        int first = sheets.FindIndex(x => x.Way);
        if (first < 0) first = Math.Max(0, sheets.FindIndex(x => x.Up));
        for (int i = 0; i < sheets.Count; i++) yield return sheets[i].Sheet(i == first);
    }

    /// What tells the adapters apart, which goes to the account with their facts. Not Windows' own device id: its end is the
    /// device's own serial number where it has one, and a network card's is its MAC address. (Windows makes one up where
    /// there is none, with an & in it: UsbTree.SerialOf.) Two alike are counted.
    public static string[] Ids(IReadOnlyList<string> pnp)
    {
        var bare = pnp.Select(id => UsbTree.SerialOf(id) is { } own ? id[..^(own.Length + 1)] : id).ToList();
        return pnp.Select((id, i) => bare[i] + (Enumerable.Range(0, pnp.Count).Count(j => bare[j] == bare[i] && string.CompareOrdinal(pnp[j], id) < 0) is > 0 and var before ? $"#{before + 1}" : "")).ToArray();
    }

    static Func<bool, FactSheet> One(ManagementBaseObject a, string id, List<Setting> settings, NetworkInterface? ni) => main =>
    {
        string pnp = Str(a, "PnPDeviceID")!, about = Str(a, "InterfaceDescription") ?? "Network adapter";
        // NDIS_PHYSICAL_MEDIUM: 9 is Wi-Fi's.
        bool wifi = Num(a, "NdisPhysicalMedium") == 9 || ni?.NetworkInterfaceType == NetworkInterfaceType.Wireless80211;
        var s = new FactSheet("network", id, Clean(about), main, wifi ? "wifi" : "wired");
        void Say(string field, string? v, string say) { if (!string.IsNullOrWhiteSpace(v)) s.Put("network." + field, v); else s.Why("network." + field, No.Unsupported, say); }
        const string Quiet = "Windows doesn't say";

        uint? node = Try(() => DevNodes.Node(pnp));
        var pci = PciTree.Ids.Match(pnp);
        var usb = Regex.Match(pnp, @"^USB\\VID_([0-9A-F]{4})&PID_([0-9A-F]{4})", RegexOptions.IgnoreCase);
        Say("chip", Clean(about) + (pci.Success && pci.Groups[4].Success ? $", revision {pci.Groups[4].Value.ToUpperInvariant()}" : ""), Quiet);
        Say("maker", node is uint m ? DevNodes.Text(m, DevNodes.Maker) : null, Quiet);
        Say("name", Str(a, "Name"), Quiet);
        Say("kind", pnp.StartsWith("VMBUS", StringComparison.OrdinalIgnoreCase) ? "Made by a virtual machine" : $"{(wifi ? "Wi-Fi" : "Wired")}, {(usb.Success ? "on USB" : "on PCI Express")}", Quiet);
        Say("id", pci.Success ? $"{pci.Groups[1].Value}:{pci.Groups[2].Value}".ToUpperInvariant() + (pci.Groups[3].Success ? $", made for {pci.Groups[3].Value[4..]}:{pci.Groups[3].Value[..4]}".ToUpperInvariant().Replace("MADE FOR", "made for") : "") : usb.Success ? $"USB {usb.Groups[1].Value}:{usb.Groups[2].Value}".ToUpperInvariant() : null, "It isn't on PCI Express or USB");
        Say("mac", Mac(Str(a, "PermanentAddress")) ?? Mac(ni?.GetPhysicalAddress().ToString()), Quiet);

        bool up = Num(a, "MediaConnectState") == 1;
        s.Put("network.state", up);
        double? down = Num(a, "ReceiveLinkSpeed"), send = Num(a, "TransmitLinkSpeed");
        Say("speed", up ? Speed(down ?? send) : null, up ? Quiet : "Nothing is connected");
        Setting? Of(params string[] keys) => settings.FirstOrDefault(x => keys.Contains(x.Keyword, StringComparer.OrdinalIgnoreCase));
        var duplex = Of("*SpeedDuplex");
        Say("speedMax", duplex == null ? null : Speed(Fastest(duplex.Choices)), wifi ? "Wi-Fi's depends on the router as much as on it" : "The driver doesn't list its speeds");
        Say("duplex", !up || wifi ? null : NetFacts.Of(a, "FullDuplex") switch { true => "Yes, full duplex", false => "No, half duplex", _ => null }, wifi ? "Wi-Fi takes turns" : up ? Quiet : "Nothing is connected");
        Say("setting", duplex?.Now, wifi ? "Only wired adapters have it" : "The driver doesn't offer it");
        Say("mtu", (Num(a, "MtuSize") ?? Num(a, "ActiveMaximumTransmissionUnit")) is > 500 and < 100_000 and var mtu ? $"{mtu:0} bytes" : null, Quiet);
        var moved = ni == null ? null : Try(ni.GetIPStatistics);
        s.Put("network.received", moved?.BytesReceived is > 0 and var got ? (long?)got : null, No.Unsupported).Put("network.sent", moved?.BytesSent is > 0 and var gone ? (long?)gone : null, No.Unsupported);
        s.Why("network.received", No.Unsupported, "Nothing yet").Why("network.sent", No.Unsupported, "Nothing yet");
        var slot = pci.Success && node is uint n ? (Now: Link(n, DevNodes.Width, DevNodes.Speed), Most: Link(n, DevNodes.MaxWidth, DevNodes.MaxSpeed)) : default;
        string noSlot = pci.Success ? "It's built into the processor or chipset, or doesn't say" : "It isn't on PCI Express";
        Say("bus", slot.Now, noSlot);
        Say("busMax", slot.Most, noSlot);

        Say("driverVersion", node is uint d ? DevNodes.Text(d, DevNodes.DriverVersion) : null, "No driver is in");
        Say("driverDate", node is uint d2 ? DevNodes.Date(d2, DevNodes.DriverDate) : null, "No driver is in");
        Say("driverMaker", node is uint d3 ? DevNodes.Text(d3, DevNodes.DriverProvider) : null, "No driver is in");
        Say("driverFile", Str(a, "DriverName") is string file ? file[(file.LastIndexOf('\\') + 1)..] : null, Quiet);
        Say("firmware", node is uint f ? DevNodes.Text(f, DevNodes.FirmwareVersion) ?? DevNodes.Text(f, DevNodes.FirmwareRevision) : null, "Its driver doesn't tell Windows");
        Say("ndis", Num(a, "DriverMajorNdisVersion") is > 0 and < 100 and var major ? $"{major:0}.{Num(a, "DriverMinorNdisVersion") ?? 0:0}" : null, Quiet);

        Addresses(s, ni, up);
        Feature("wakeMagic", "*WakeOnMagicPacket"); Feature("wakePattern", "*WakeOnPattern"); Feature("powerSave", "*EEE", "EEE", "EEELinkAdvertisement", "AdvancedEEE"); Feature("jumbo", "*JumboPacket");
        Feature("checksum", "*TCPChecksumOffloadIPv4", "*TCPUDPChecksumOffloadIPv4"); Feature("lso", "*LsoV2IPv4"); Feature("rsc", "*RscIPv4"); Feature("rss", "*RSS"); Feature("moderation", "*InterruptModeration");
        void Feature(string field, params string[] keys) => Say(field, Of(keys)?.Now, "The driver doesn't offer it");
        Say("buffers", string.Join(", ", new[] { (Of("*ReceiveBuffers"), "in"), (Of("*TransmitBuffers"), "out") }.Where(x => x.Item1?.Now.Length > 0).Select(x => $"{x.Item1!.Now} {x.Item2}")), "The driver doesn't offer it");
        if (settings.Count > 0) s.Table("network.advanced", ["Setting", "Now", "Can be"], settings.OrderBy(x => x.Name, StringComparer.OrdinalIgnoreCase).Select(x => new object?[] { x.Name, x.Now, x.Choices.Length > 0 ? string.Join(", ", x.Choices.Take(24)) : null }));
        else s.Why("network.advanced", No.Unsupported, "The driver has none");

        if (wifi) WifiFacts.Fill(s, Str(a, "InterfaceGuid"), up); else s.Why("network.standard", No.Unsupported, "It isn't Wi-Fi");
        return s;
    };

    static void Addresses(FactSheet s, NetworkInterface? ni, bool up)
    {
        string say = up ? "None now" : "Nothing is connected";
        var ip = ni == null ? null : Try(ni.GetIPProperties);
        // IPv4 first: it's the one people type.
        static string? Join(IEnumerable<System.Net.IPAddress>? all) => all?.OrderBy(x => x.AddressFamily == AddressFamily.InterNetwork ? 0 : 1).Take(4).Select(x => x.ToString()).ToList() is { Count: > 0 } l ? string.Join(", ", l) : null;
        s.Put("network.ip", Join(ip?.UnicastAddresses.Select(x => x.Address)), No.Unsupported);
        s.Put("network.gateway", Join(ip?.GatewayAddresses.Select(x => x.Address)), No.Unsupported);
        s.Put("network.dns", ip?.DnsAddresses.Select(x => x.ToString()).ToList() is { Count: > 0 } dns ? dns : null, No.Unsupported);
        var four = ip == null ? null : Try(ip.GetIPv4Properties);
        s.Put("network.dhcp", four == null ? null : four.IsDhcpEnabled ? "The router (DHCP)" : "Typed in by hand", No.Unsupported);
        s.Put("network.metric", four == null ? null : Metric(four.Index), No.Unsupported);
        // Put says only that there's none; these are the words for it.
        foreach (string f in new[] { "ip", "gateway", "dns", "dhcp", "metric" }) s.Why("network." + f, No.Unsupported, say);
    }
    static double? Metric(int index) => Try(() => Wmi.Query(Cim, $"SELECT InterfaceMetric FROM MSFT_NetIPInterface WHERE InterfaceIndex = {index} AND AddressFamily = 2").Select(x => Num(x, "InterfaceMetric")).FirstOrDefault());

    static string? Link(uint node, DevNodes.Key width, DevNodes.Key speed) => DevNodes.Number(node, width) is >= 1 and <= 32 and var w && DevNodes.Number(node, speed) is >= 1 and <= 6 and var g ? PciTree.Link((int)w, (int)g) : null;

    /// "Intel(R) Ethernet Controller I226-V #2" without the marks and Windows' count.
    public static string Clean(string s) => Regex.Replace(Regex.Replace(s, @"\((R|TM|C)\)|®|™", "", RegexOptions.IgnoreCase), @"\s+#\d+$|\s{2,}", m => m.Value.Contains('#') ? "" : " ").Trim();

    public static string? Mac(string? raw) => raw == null ? null : Regex.Replace(raw, "[^0-9A-Fa-f]", "").ToUpperInvariant() is { Length: 12 } h && h.Trim('0').Length > 0 && h != "FFFFFFFFFFFF" ? string.Join(':', h.Chunk(2).Select(c => new string(c))) : null;

    /// Bits a second in words. Drivers with no answer give all ones.
    public static string? Speed(double? bits) => bits is >= 1e6 and <= 1e12 and var b ? b >= 1e9 ? $"{(b / 1e9).ToString("0.##", CultureInfo.InvariantCulture)} Gb/s" : $"{(b / 1e6).ToString("0.#", CultureInfo.InvariantCulture)} Mb/s" : null;

    /// The fastest speed a driver's list of choices names: "2.5 Gbps Full Duplex", "1.0 Gbps", "100 Mbps Half Duplex".
    public static double? Fastest(IEnumerable<string> choices) => choices.Select(c => Regex.Match(c, @"(\d+(?:[.,]\d+)?)\s*([GM])(?:bps|bit|b/s)", RegexOptions.IgnoreCase)).Where(m => m.Success)
        .Select(m => (double?)(double.Parse(m.Groups[1].Value.Replace(',', '.'), CultureInfo.InvariantCulture) * (m.Groups[2].Value.Equals("G", StringComparison.OrdinalIgnoreCase) ? 1e9 : 1e6))).Max();

    public static IEnumerable<string> SelfChecks()
    {
        if (Clean("Intel(R) Ethernet Connection (7) I219-V #2") != "Intel Ethernet Connection (7) I219-V") yield return $"an adapter's name was cleaned to \"{Clean("Intel(R) Ethernet Connection (7) I219-V #2")}\"";
        if (Mac("04-42-1a-00-11-22") != "04:42:1A:00:11:22" || Mac("000000000000") != null || Mac("") != null) yield return "a MAC address was written wrong";
        // An Intel I225-V, whose device id ends in its MAC address with FFFF in the middle, a USB adapter with a serial number, and one whose id Windows made up.
        string[] ids = Ids([@"PCI\VEN_8086&DEV_15F3&SUBSYS_87D21043&REV_03\04D4C4FFFF001122", @"PCI\VEN_8086&DEV_15F3&SUBSYS_87D21043&REV_03\04D4C4FFFF001123", @"USB\VID_0BDA&PID_8153\00E04C680001", @"PCI\VEN_8086&DEV_15B8&SUBSYS_7B481462&REV_00\3&11583659&0&FE"]);
        if (!ids.SequenceEqual([@"PCI\VEN_8086&DEV_15F3&SUBSYS_87D21043&REV_03", @"PCI\VEN_8086&DEV_15F3&SUBSYS_87D21043&REV_03#2", @"USB\VID_0BDA&PID_8153", @"PCI\VEN_8086&DEV_15B8&SUBSYS_7B481462&REV_00\3&11583659&0&FE"])) yield return $"network adapters go by {string.Join(", ", ids)}, which can hold a MAC address";
        if (Speed(2.5e9) != "2.5 Gb/s" || Speed(866.7e6) != "866.7 Mb/s" || Speed(ulong.MaxValue) != null || Speed(0) != null) yield return "a link speed was written wrong";
        if (Fastest(["Auto Negotiation", "100 Mbps Half Duplex", "2.5 Gbps Full Duplex", "1.0 Gbps Full Duplex"]) != 2.5e9 || Fastest(["Auto"]) != null) yield return "an adapter's fastest speed was read wrong";
        foreach (var p in WifiFacts.SelfChecks()) yield return p;
    }
}

/// What the WLAN API (wlanapi.h) says of a Wi-Fi adapter and the network it's on.
static unsafe class WifiFacts
{
    [DllImport("wlanapi.dll")] static extern int WlanOpenHandle(uint clientVersion, IntPtr reserved, out uint negotiated, out IntPtr handle);
    [DllImport("wlanapi.dll")] static extern int WlanCloseHandle(IntPtr handle, IntPtr reserved);
    [DllImport("wlanapi.dll")] static extern void WlanFreeMemory(IntPtr memory);
    [DllImport("wlanapi.dll")] static extern int WlanQueryInterface(IntPtr handle, ref Guid iface, int opCode, IntPtr reserved, out int size, out IntPtr data, IntPtr valueType);
    [DllImport("wlanapi.dll")] static extern int WlanGetInterfaceCapability(IntPtr handle, ref Guid iface, IntPtr reserved, out IntPtr capability);
    [DllImport("wlanapi.dll")] static extern int WlanGetNetworkBssList(IntPtr handle, ref Guid iface, byte[]? ssid, int bssType, bool security, IntPtr reserved, out IntPtr list);

    static readonly string[] Live = ["band", "channel", "width", "signal", "strength", "radio", "rates", "security", "ssid", "bssid"];

    /// WLAN_CONNECTION_ATTRIBUTES, by where each field sits in its 604 bytes.
    public sealed record Connection(string Ssid, byte[] Bssid, int Phy, int Signal, uint DownKbps, uint UpKbps, bool Secured, int Auth, int Cipher);
    public static Connection? Connected(ReadOnlySpan<byte> b)
    {
        if (b.Length < 604 || BitConverter.ToInt32(b) != 1) return null;
        int length = Math.Clamp(BitConverter.ToInt32(b[520..]), 0, 32);
        int I(ReadOnlySpan<byte> x, int at) => BitConverter.ToInt32(x[at..]);
        return new(Encoding.UTF8.GetString(b.Slice(524, length)), b.Slice(560, 6).ToArray(), I(b, 568), Math.Clamp(I(b, 576), 0, 100), (uint)I(b, 580), (uint)I(b, 584), I(b, 588) != 0, I(b, 596), I(b, 600));
    }

    /// WLAN_BSS_ENTRY: 360 bytes, with the access point's own words about itself (information elements) at an offset it names.
    public sealed record Bss(byte[] Bssid, int Rssi, uint Khz, byte[] Elements);
    public static Bss? Entry(ReadOnlySpan<byte> list, int at)
    {
        if (at < 0 || at + 360 > list.Length) return null;
        long from = at + (long)BitConverter.ToUInt32(list[(at + 352)..]), size = BitConverter.ToUInt32(list[(at + 356)..]);
        return new(list.Slice(at + 40, 6).ToArray(), BitConverter.ToInt32(list[(at + 56)..]), BitConverter.ToUInt32(list[(at + 92)..]), from > at && size <= 65536 && from + size <= list.Length ? list.Slice((int)from, (int)size).ToArray() : []);
    }

    public static (string? Band, int? Channel) Place(uint khz) => (khz / 1000) switch
    {
        2484 => ("2.4 GHz", 14), >= 2412 and <= 2472 and var f => ("2.4 GHz", (int)(f - 2407) / 5), >= 5955 and <= 7115 and var f => ("6 GHz", (int)(f - 5950) / 5), 5935 => ("6 GHz", 2), >= 5150 and <= 5895 and var f => ("5 GHz", (int)(f - 5000) / 5), _ => (null, null),
    };

    /// How wide the network's channel is, in MHz, from its beacon (IEEE 802.11: HT Operation 61, VHT Operation 192, HE Operation 255/36, EHT Operation 255/106). The newest one that says wins.
    public static int? Width(ReadOnlySpan<byte> e)
    {
        int? width = null;
        for (int i = 0; i + 2 <= e.Length && i + 2 + e[i + 1] <= e.Length; i += 2 + e[i + 1])
        {
            var d = e.Slice(i + 2, e[i + 1]);
            int? w = null;
            if (e[i] == 61 && d.Length >= 2) w = (d[1] & 3) is 1 or 3 && (d[1] & 4) != 0 ? 40 : 20;
            else if (e[i] == 192 && d.Length >= 3) w = Vht(d[0], d[1], d[2]);
            else if (e[i] == 255 && d.Length >= 7 && d[0] == 36)
            {
                // Three bytes of parameters, the color, two of rates, then what the parameters say follows: VHT's three bytes, one about shared radios, 6 GHz's five.
                int at = 7;
                if ((d[2] & 0x40) != 0) at += 3;
                if ((d[2] & 0x80) != 0) at += 1;
                if ((d[3] & 2) != 0 && d.Length >= at + 5) w = 20 << (d[at + 1] & 3);
            }
            else if (e[i] == 255 && d.Length >= 9 && d[0] == 106 && (d[1] & 1) != 0) w = (d[6] & 7) is <= 4 and var c ? 20 << c : null;
            if (w > (width ?? 0)) width = w;
        }
        return width;
        static int? Vht(byte kind, byte first, byte second) => kind switch { 1 => second != 0 && Math.Abs(second - first) is 8 or > 16 ? 160 : 80, 2 or 3 => 160, _ => null };
    }

    /// DOT11_PHY_TYPE by the names on the box. 6 GHz made Wi-Fi 6 into 6E.
    public static string? Standard(int phy, bool six = false) => phy switch { 11 => "Wi-Fi 7 (802.11be)", 10 => six ? "Wi-Fi 6E (802.11ax)" : "Wi-Fi 6 (802.11ax)", 8 => "Wi-Fi 5 (802.11ac)", 7 => "Wi-Fi 4 (802.11n)", 6 => "802.11g", 5 => "802.11b", 4 => "802.11a", _ => null };

    /// DOT11_AUTH_ALGORITHM and DOT11_CIPHER_ALGORITHM.
    public static string Security(bool secured, int auth, int cipher)
    {
        string how = auth switch { 1 => secured ? "WEP: old, and broken in minutes" : "None: anyone near can read it", 2 => "WEP: old, and broken in minutes", 3 => "WPA Enterprise", 4 => "WPA: old and weak", 6 => "WPA2 Enterprise", 7 => "WPA2 Personal", 8 or 11 => "WPA3 Enterprise", 9 => "WPA3 Personal", 10 => "Enhanced Open (no password, still private)", _ => "Another kind" };
        string? with = cipher switch { 2 => "TKIP", 4 => "AES", 8 => "AES-GCM", 9 => "AES-GCM 256", 10 => "AES 256", _ => null };
        return with != null && auth is not (1 or 2) ? $"{how}, {with}" : how;
    }

    static byte[]? Copy(IntPtr p, int size) { if (p == IntPtr.Zero) return null; try { return size is > 0 and < 1 << 24 ? new ReadOnlySpan<byte>((void*)p, size).ToArray() : null; } finally { WlanFreeMemory(p); } }

    public static void Fill(FactSheet s, string? guid, bool up)
    {
        string say = up ? "Windows' Wi-Fi service didn't say" : "It isn't on a network now";
        IntPtr h = IntPtr.Zero;
        try
        {
            if (!Guid.TryParse(guid, out var id) || WlanOpenHandle(2, IntPtr.Zero, out _, out h) != 0) return;
            // WLAN_INTERFACE_CAPABILITY: 276 bytes, how many radio types at 16, then the types.
            if (WlanGetInterfaceCapability(h, ref id, IntPtr.Zero, out IntPtr can) == 0 && Copy(can, 276) is byte[] caps)
                s.Put("network.standard", Standard(Enumerable.Range(0, Math.Clamp(BitConverter.ToInt32(caps, 16), 0, 64)).Select(i => BitConverter.ToInt32(caps, 20 + i * 4)).Where(p => p is >= 4 and <= 11).DefaultIfEmpty(0).Max()), No.Unsupported);
            int got = WlanQueryInterface(h, ref id, 7 /* current connection */, IntPtr.Zero, out int size, out IntPtr data, IntPtr.Zero);
            // Windows 11 24H2 counts a network's name as a way to tell where the PC is.
            if (got == 5) { say = "Windows' Location setting is off, and it covers Wi-Fi details too"; return; }
            if (got != 0 || Copy(data, size) is not byte[] raw || Connected(raw) is not { } c) return;
            s.Put("network.signal", (double)c.Signal).Put("network.security", Security(c.Secured, c.Auth, c.Cipher)).Put("network.ssid", c.Ssid, No.Unsupported).Put("network.bssid", NetFacts.Mac(Convert.ToHexString(c.Bssid)), No.Unsupported);
            if (NetFacts.Speed(c.DownKbps * 1000.0) is string down && NetFacts.Speed(c.UpKbps * 1000.0) is string rise) s.Put("network.rates", $"{down} down, {rise} up");
            bool six = false;
            if (WlanGetNetworkBssList(h, ref id, null, 3 /* any */, false, IntPtr.Zero, out IntPtr list) == 0 && list != IntPtr.Zero && Copy(list, *(int*)list) is byte[] all && all.Length >= 8)
                for (int i = 0; i < Math.Min(BitConverter.ToInt32(all, 4), 512); i++)
                    if (Entry(all, 8 + i * 360) is { } b && b.Bssid.AsSpan().SequenceEqual(c.Bssid))
                    {
                        var (band, channel) = Place(b.Khz);
                        six = band == "6 GHz";
                        s.Put("network.band", band, No.Unsupported).Put("network.channel", channel?.ToString(CultureInfo.InvariantCulture), No.Unsupported);
                        s.Put("network.width", Width(b.Elements) is int w ? $"{w} MHz" : null, No.Unsupported).Put("network.strength", b.Rssi is < -5 and > -120 ? $"{b.Rssi} dBm" : null, No.Unsupported);
                        break;
                    }
            s.Put("network.radio", Standard(c.Phy, six), No.Unsupported);
        }
        catch (Exception e) when (e is DllNotFoundException or EntryPointNotFoundException) { say = "This Windows has no Wi-Fi service"; }
        finally
        {
            if (h != IntPtr.Zero) WlanCloseHandle(h, IntPtr.Zero);
            foreach (string f in Live) s.Why("network." + f, No.Unsupported, say);
            s.Why("network.standard", No.Unsupported, "Windows' Wi-Fi service didn't say");
        }
    }

    public static IEnumerable<string> SelfChecks()
    {
        var c = new byte[604];
        void Put(int at, int v) => BitConverter.TryWriteBytes(c.AsSpan(at), v);
        Put(0, 1); Put(520, 4); "Home"u8.CopyTo(c.AsSpan(524)); new byte[] { 2, 0, 0, 0, 0, 1 }.CopyTo(c, 560); Put(568, 10); Put(576, 88); Put(580, 2_402_000); Put(584, 1_201_000); Put(588, 1); Put(596, 9); Put(600, 4);
        if (Connected(c) is not { Ssid: "Home", Phy: 10, Signal: 88, DownKbps: 2_402_000, Secured: true, Auth: 9, Cipher: 4 } on || on.Bssid[5] != 1) yield return "a Wi-Fi connection was read wrong";
        if (Connected(new byte[100]) != null || Connected(new byte[604]) != null) yield return "a Wi-Fi connection was made of nothing";
        if (Place(2_437_000) != ("2.4 GHz", 6) || Place(5_180_000) != ("5 GHz", 36) || Place(6_135_000) != ("6 GHz", 37) || Place(0).Band != null) yield return "a Wi-Fi channel was read wrong";
        // Beacons by hand: 40 MHz of Wi-Fi 4; 80 and 160 of Wi-Fi 5; 160 of Wi-Fi 6E; 320 of Wi-Fi 7; and one cut short.
        byte[] ht = [61, 3, 36, 5, 0], v80 = [192, 3, 1, 42, 0], v160 = [192, 3, 1, 42, 50], he = [255, 12, 36, 0, 0, 2, 0, 0, 0, 37, 3, 39, 47, 0], eht = [255, 9, 106, 1, 0, 0, 0, 0, 4, 31, 63];
        if (Width(ht) != 40 || Width([.. ht, .. v80]) != 80 || Width([.. ht, .. v160]) != 160 || Width(he) != 160 || Width(eht) != 320 || Width([61, 9, 1]) != null || Width([]) != null) yield return "a Wi-Fi channel's width was read wrong";
        if (Security(true, 9, 4) != "WPA3 Personal, AES" || !Security(false, 1, 0).StartsWith("None", StringComparison.Ordinal) || !Security(true, 1, 1).StartsWith("WEP", StringComparison.Ordinal)) yield return "a Wi-Fi network's security was told wrong";
        if (Standard(10, true) != "Wi-Fi 6E (802.11ax)" || Standard(99) != null) yield return "a Wi-Fi standard was named wrong";
        var entry = new byte[370];
        BitConverter.TryWriteBytes(entry.AsSpan(56), -48); BitConverter.TryWriteBytes(entry.AsSpan(92), 5_180_000u); BitConverter.TryWriteBytes(entry.AsSpan(352), 360u); BitConverter.TryWriteBytes(entry.AsSpan(356), 5u); v80.CopyTo(entry, 360);
        if (Entry(entry, 0) is not { Rssi: -48, Khz: 5_180_000 } b || Width(b.Elements) != 80 || Entry(entry, 20) != null) yield return "a Wi-Fi access point was read wrong";
    }
}
