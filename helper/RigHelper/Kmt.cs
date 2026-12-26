// Windows' graphics kernel, asked about one graphics chip (D3DKMTQueryAdapterInfo). It answers for every maker's chip,
// from what the driver told it when it started, so a resting laptop chip isn't woken. Only reads.
// https://learn.microsoft.com/windows-hardware/drivers/ddi/d3dkmthk/ne-d3dkmthk-_kmtqueryadapterinfotype

using System.Runtime.InteropServices;

namespace Rig.Helper;

public sealed class Kmt : IDisposable
{
    // GUID_DISPLAY_DEVICE_ARRIVAL (ntddvdeo.h): the interface every display adapter has.
    static readonly Guid DisplayAdapter = new("1CA05180-A699-450A-9A0C-DE4FBE3DDD89");

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct OpenByName { [MarshalAs(UnmanagedType.LPWStr)] public string Name; public uint Adapter; public Native.LUID Luid; }
    [StructLayout(LayoutKind.Sequential)] struct Query { public uint Adapter; public int Type; public IntPtr Data; public uint Size; }
    [StructLayout(LayoutKind.Sequential)] struct Close { public uint Adapter; }

    [DllImport("gdi32.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern int D3DKMTOpenAdapterFromDeviceName(ref OpenByName open);
    [DllImport("gdi32.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern int D3DKMTQueryAdapterInfo(ref Query query);
    [DllImport("gdi32.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern int D3DKMTCloseAdapter(ref Close close);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_Interface_List_SizeW(out uint length, ref Guid kind, string device, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_Interface_ListW(ref Guid kind, string device, char[] buffer, uint length, uint flags);

    readonly uint adapter;
    /// The id Direct3D and Vulkan know the chip by, until the next restart.
    internal Native.LUID Luid { get; }
    Kmt(uint adapter, Native.LUID luid) { this.adapter = adapter; Luid = luid; }

    /// The graphics chip with this PNPDeviceID, or null when Windows' graphics kernel doesn't run it.
    public static Kmt? Open(string pnp)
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
            return D3DKMTOpenAdapterFromDeviceName(ref open) == 0 ? new Kmt(open.Adapter, open.Luid) : null;
        }
        catch (Exception e) when (e is DllNotFoundException or EntryPointNotFoundException or MarshalDirectiveException) { return null; }
    }

    /// One KMTQUERYADAPTERINFOTYPE's answer, or null when this Windows or driver has none.
    public byte[]? Ask(int type, int size)
    {
        IntPtr data = Marshal.AllocHGlobal(size);
        try
        {
            var bytes = new byte[size];
            Marshal.Copy(bytes, 0, data, size);
            var query = new Query { Adapter = adapter, Type = type, Data = data, Size = (uint)size };
            if (D3DKMTQueryAdapterInfo(ref query) != 0) return null;
            Marshal.Copy(data, bytes, 0, size);
            return bytes;
        }
        finally { Marshal.FreeHGlobal(data); }
    }

    public void Dispose()
    {
        var close = new Close { Adapter = adapter };
        D3DKMTCloseAdapter(ref close);
    }
}
