// Whether a graphics card schedules its own work now (hardware-accelerated GPU scheduling), as Windows' graphics kernel
// says of the card itself. The registry value Settings writes (HwSchMode) is often missing while it's on, because a newer
// driver turns it on by default, so its absence says nothing.
//
// The answer is D3DKMT_WDDM_2_7_CAPS (d3dkmdt.h): HwSchSupported, HwSchEnabled and HwSchEnabledByDefault, asked with
// D3DKMTQueryAdapterInfo of the adapter opened by its display device interface. Only reads.
// https://learn.microsoft.com/windows-hardware/drivers/ddi/d3dkmdt/ns-d3dkmdt-d3dkmt_wddm_2_7_caps

using System.Runtime.InteropServices;

namespace Rig.Helper;

public static class GpuScheduling
{
    // GUID_DISPLAY_DEVICE_ARRIVAL (ntddvdeo.h): the interface every display adapter has.
    static readonly Guid DisplayAdapter = new("1CA05180-A699-450A-9A0C-DE4FBE3DDD89");
    const int KMTQAITYPE_WDDM_2_7_CAPS = 70;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct OpenByName { [MarshalAs(UnmanagedType.LPWStr)] public string Name; public uint Adapter; public Native.LUID Luid; }
    [StructLayout(LayoutKind.Sequential)] struct Query { public uint Adapter; public int Type; public IntPtr Data; public uint Size; }
    [StructLayout(LayoutKind.Sequential)] struct Close { public uint Adapter; }

    [DllImport("gdi32.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern int D3DKMTOpenAdapterFromDeviceName(ref OpenByName open);
    [DllImport("gdi32.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern int D3DKMTQueryAdapterInfo(ref Query query);
    [DllImport("gdi32.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern int D3DKMTCloseAdapter(ref Close close);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_Interface_List_SizeW(out uint length, ref Guid kind, string device, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_Interface_ListW(ref Guid kind, string device, char[] buffer, uint length, uint flags);

    public sealed record Now(bool Supported, bool On);

    /// The answer's bits: the card and its driver can (bit 0), and it's on now (bit 1).
    public static Now Read(uint caps) => new((caps & 1) != 0, (caps & 2) != 0);

    /// What Windows says of the graphics chip with this PNPDeviceID, or null when it doesn't: before Windows 10 2004, or no maker's driver.
    public static Now? Of(string pnp)
    {
        try
        {
            var kind = DisplayAdapter;
            if (CM_Get_Device_Interface_List_SizeW(out uint length, ref kind, pnp, 0) != 0 || length < 2) return null;
            var names = new char[length];
            if (CM_Get_Device_Interface_ListW(ref kind, pnp, names, length, 0) != 0) return null;
            string name = new string(names).Split('\0')[0];
            if (name.Length == 0) return null;
            var open = new OpenByName { Name = name };
            if (D3DKMTOpenAdapterFromDeviceName(ref open) != 0) return null;
            IntPtr caps = Marshal.AllocHGlobal(4);
            try
            {
                Marshal.WriteInt32(caps, 0);
                var query = new Query { Adapter = open.Adapter, Type = KMTQAITYPE_WDDM_2_7_CAPS, Data = caps, Size = 4 };
                return D3DKMTQueryAdapterInfo(ref query) == 0 ? Read((uint)Marshal.ReadInt32(caps)) : null;
            }
            finally
            {
                Marshal.FreeHGlobal(caps);
                var close = new Close { Adapter = open.Adapter };
                D3DKMTCloseAdapter(ref close);
            }
        }
        catch (Exception e) when (e is DllNotFoundException or EntryPointNotFoundException or MarshalDirectiveException) { return null; }
    }

    public static IEnumerable<string> SelfChecks()
    {
        if (Read(0b111) != new Now(true, true) || Read(0b001) != new Now(true, false) || Read(0) != new Now(false, false)) yield return "graphics scheduling's bits read wrong";
        if (Of(@"PCI\VEN_0000&DEV_0000\RIGSELFTEST") != null) yield return "graphics scheduling answered for a card that isn't there";
        foreach (var card in Drivers.Using().Where(u => u.Device.Class.Equals("Display", StringComparison.OrdinalIgnoreCase) && u.Device.Id.StartsWith("PCI", StringComparison.OrdinalIgnoreCase)))
            if (Of(card.Device.Id) is { Supported: false, On: true }) yield return $"{card.Device.Name} reads as scheduling its own work without being able to";
    }
}
