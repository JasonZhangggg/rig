// What goes in and out of each connected network adapter right now, from the bytes Windows counts, and how strong its
// Wi-Fi is. LibreHardwareMonitor has these too, for every adapter there is, the ones programs make included; this reads only
// the PC's own, by the names its facts have (NetFacts.cs).

using System.Diagnostics;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

sealed class NetSensors : IDisposable
{
    /// The adapters are listed anew this often, so one that connects or goes shows soon. Their bytes are asked for each time.
    static readonly TimeSpan ListEvery = TimeSpan.FromSeconds(10);

    sealed record Adapter(NetworkInterface At, string Name, bool Wifi, ExtraSensors.Unit Unit) { public (long In, long Out, long When)? Last { get; set; } }
    readonly Dictionary<string, Adapter> adapters = [];
    long listed;
    readonly WifiSignal wifi = new();

    public void Add(List<SensorDto> list)
    {
        if (listed == 0 || Stopwatch.GetElapsedTime(listed) > ListEvery) { List(); listed = Stopwatch.GetTimestamp(); }
        foreach (var a in adapters.Values)
        {
            try { a.Unit.Add(list, Read(a)); }
            // Pulled out since it was listed: it's gone from the next list.
            catch (NetworkInformationException) { a.Unit.Add(list, []); }
        }
    }

    /// What each adapter gave last (Pace.cs).
    public void Again(List<SensorDto> list) { foreach (var a in adapters.Values) a.Unit.Again(list); }

    void List()
    {
        NetworkInterface[] all;
        try { all = NetworkInterface.GetAllNetworkInterfaces(); } catch (NetworkInformationException) { return; }
        var up = all.Where(n => n.OperationalStatus == OperationalStatus.Up && IsOwn(PnpOf(n.Id))).ToDictionary(n => n.Id);
        foreach (var gone in adapters.Keys.Where(k => !up.ContainsKey(k)).ToList()) adapters.Remove(gone);
        foreach (var (id, n) in up)
        {
            if (adapters.ContainsKey(id)) continue;
            string name = NetFacts.Clean(n.Description);
            adapters[id] = new(n, name, n.NetworkInterfaceType == NetworkInterfaceType.Wireless80211, new($"/nic/{id.Trim('{', '}').Split('-')[0].ToLowerInvariant()}", "network", name));
        }
    }

    IEnumerable<Extra> Read(Adapter a)
    {
        var s = a.At.GetIPStatistics();
        long got = s.BytesReceived, sent = s.BytesSent, now = Stopwatch.GetTimestamp();
        var was = a.Last;
        a.Last = (got, sent, now);
        double secs = was is { } w ? Stopwatch.GetElapsedTime(w.When, now).TotalSeconds : 0;
        return Of(was?.In, was?.Out, got, sent, secs, a.Wifi ? wifi.Percent(a.At.Id) : null, s.IncomingPacketsWithErrors + s.OutgoingPacketsWithErrors);
    }

    /// From what was counted before and now, and the seconds between. A count that went back is an adapter that started over.
    static IEnumerable<Extra> Of(long? inBefore, long? outBefore, long got, long sent, double secs, double? signal, long errors = 0)
    {
        double? Rate(long? before, long now) => before is long b && secs > 0 && now >= b ? (now - b) / secs : null;
        const double GB = 1L << 30;
        return [new("throughput", "Download Speed", Rate(inBefore, got)), new("throughput", "Upload Speed", Rate(outBefore, sent)), new("data", "Data Downloaded", got / GB), new("data", "Data Uploaded", sent / GB), new("level", "Signal", signal), new("factor", "Errors", errors)];
    }

    /// Windows' id of the device behind a connection. Programs' own adapters (VPNs, virtual switches) have one that isn't on a bus, or none.
    static string? PnpOf(string id)
    {
        try { using var k = Registry.LocalMachine.OpenSubKey($@"SYSTEM\CurrentControlSet\Control\Network\{{4D36E972-E325-11CE-BFC1-08002BE10318}}\{id}\Connection"); return k?.GetValue("PnPInstanceId") as string; }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { return null; }
    }
    static bool IsOwn(string? pnp) => pnp != null && Regex.IsMatch(pnp, @"^(PCI|USB|VMBUS)\\", RegexOptions.IgnoreCase);

    public void Dispose() => wifi.Dispose();

    public static IEnumerable<string> SelfChecks()
    {
        if (Of(null, null, 1L << 30, 0, 0, null).ToList() is not [{ Value: null }, { Value: null }, { Value: 1 }, { Value: 0 }, { Value: null }, { Value: 0 }]) yield return "a network adapter's first reading gave a speed";
        if (Of(1000, 500, 5000, 500, 2, 70, 3).ToList() is not [{ Value: 2000 }, { Value: 0 }, _, _, { Value: 70 }, { Value: 3 }]) yield return "a network adapter's speed reads wrong";
        if (Of(5000, 5000, 10, 10, 2, null).First().Value != null) yield return "a network adapter that started over gave a speed";
        if (!IsOwn(@"PCI\VEN_8086&DEV_15BC") || !IsOwn(@"USB\VID_0BDA&PID_8153") || IsOwn(@"ROOT\NET\0000") || IsOwn(@"SWD\MSRRAS\MS_NDISWANIP") || IsOwn(null)) yield return "the PC's own network adapters are told apart wrong";
        if (WifiSignal.Percent(-60) != 80 || WifiSignal.Percent(-120) != 0 || WifiSignal.Percent(-30) != 100 || WifiSignal.Percent(0) != null) yield return "Wi-Fi's strength reads wrong";
    }
}

/// How strong a Wi-Fi adapter's network is, by one open line to Windows' Wi-Fi service.
sealed class WifiSignal : IDisposable
{
    [DllImport("wlanapi.dll")] static extern int WlanOpenHandle(uint clientVersion, IntPtr reserved, out uint negotiated, out IntPtr handle);
    [DllImport("wlanapi.dll")] static extern int WlanCloseHandle(IntPtr handle, IntPtr reserved);
    [DllImport("wlanapi.dll")] static extern void WlanFreeMemory(IntPtr memory);
    [DllImport("wlanapi.dll")] static extern int WlanQueryInterface(IntPtr handle, ref Guid iface, int opCode, IntPtr reserved, out int size, out IntPtr data, IntPtr valueType);
    /// wlan_intf_opcode_rssi: the strength alone, in dBm. Asking for the connection itself would count as asking where the PC is.
    const int Rssi = 0x10000102;

    IntPtr handle;
    bool none;

    public double? Percent(string guid)
    {
        if (none || !Guid.TryParse(guid, out var id)) return null;
        try
        {
            if (handle == IntPtr.Zero && WlanOpenHandle(2, IntPtr.Zero, out _, out handle) != 0) { handle = IntPtr.Zero; return null; }
            int got = WlanQueryInterface(handle, ref id, Rssi, IntPtr.Zero, out int size, out IntPtr data, IntPtr.Zero);
            // The service was stopped or started anew: the line is opened again next time.
            if (got != 0) { Dispose(); return null; }
            try { return size >= 4 ? Percent(Marshal.ReadInt32(data)) : null; } finally { WlanFreeMemory(data); }
        }
        catch (Exception e) when (e is DllNotFoundException or EntryPointNotFoundException) { none = true; return null; }
    }

    /// Windows' own scale for a signal's percent (WLAN_ASSOCIATION_ATTRIBUTES): -100 dBm is 0 and -50 is 100.
    public static double? Percent(int dbm) => dbm is < 0 and > -200 ? Math.Clamp(2 * (dbm + 100), 0, 100) : null;

    public void Dispose() { if (handle != IntPtr.Zero) WlanCloseHandle(handle, IntPtr.Zero); handle = IntPtr.Zero; }
}
