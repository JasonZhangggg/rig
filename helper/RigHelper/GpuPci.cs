// Where a PCI device's memory windows (its BARs) are, whether the board has room for them above 4 GB, and whether the
// device is resting. All of it is what Windows already knows (cfgmgr32), so nothing is asked of the device itself.

using System.Runtime.InteropServices;

namespace Rig.Helper;

public static class GpuPci
{
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_First_Log_Conf(out IntPtr conf, uint node, uint flags);
    [DllImport("cfgmgr32.dll")] static extern int CM_Free_Log_Conf_Handle(IntPtr conf);
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_Next_Res_Des(out IntPtr next, IntPtr from, uint kind, out uint got, uint flags);
    [DllImport("cfgmgr32.dll")] static extern int CM_Free_Res_Des_Handle(IntPtr res);
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_Res_Des_Data_Size(out uint size, IntPtr res, uint flags);
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_Res_Des_Data(IntPtr res, byte[] buffer, uint size, uint flags);

    const uint ALLOC_LOG_CONF = 2, ResType_All = 0, ResType_Mem = 1, ResType_MemLarge = 7;
    const ulong FourGB = 1UL << 32;
    static readonly Guid Device = new("A45C254E-DF1C-4EFD-8020-67D146A850E0");

    public readonly record struct Range(ulong Base, ulong Size);

    /// MEM_DES and MEM_LARGE_DES (cfgmgr32.h) both hold where a range starts at byte 8 and its last byte's address at 16.
    public static Range? Parse(byte[] d)
    {
        if (d.Length < 24) return null;
        ulong from = BitConverter.ToUInt64(d, 8), last = BitConverter.ToUInt64(d, 16);
        return last > from && last - from < 1UL << 48 ? new Range(from, last - from + 1) : null;
    }

    /// The memory ranges Windows gave a device, in its own order, which for a PCI device is that of its BARs.
    public static List<Range> Ranges(uint node)
    {
        var list = new List<Range>();
        if (CM_Get_First_Log_Conf(out IntPtr conf, node, ALLOC_LOG_CONF) != 0) return list;
        IntPtr at = conf;
        try
        {
            for (int i = 0; i < 64 && CM_Get_Next_Res_Des(out IntPtr next, at, ResType_All, out uint kind, 0) == 0; i++)
            {
                if (at != conf) CM_Free_Res_Des_Handle(at);
                at = next;
                if (kind is not (ResType_Mem or ResType_MemLarge) || CM_Get_Res_Des_Data_Size(out uint size, at, 0) != 0 || size is 0 or > 65536) continue;
                var data = new byte[size];
                if (CM_Get_Res_Des_Data(at, data, size, 0) == 0 && Parse(data) is Range r) list.Add(r);
            }
        }
        finally
        {
            if (at != conf) CM_Free_Res_Des_Handle(at);
            CM_Free_Log_Conf_Handle(conf);
        }
        return list;
    }

    /// A graphics chip's BARs in MB. The first megabyte of memory is the old VGA window, which is no BAR, and a BAR's size is
    /// always a power of two.
    public static double[] Bars(IEnumerable<Range> ranges) =>
        ranges.Where(r => r.Base >= 0x100000 && System.Numerics.BitOperations.IsPow2(r.Size)).Select(r => r.Size / 1048576.0).ToArray();

    /// Whether the board gives PCI devices room above 4 GB ("Above 4G Decoding"): the root bridge Windows found has a window
    /// there, or a device on the way to it does. Null when Windows lists no windows at all.
    public static bool? Above4G(uint node)
    {
        bool any = false;
        for (uint? at = node; at is uint n; at = PciLink.Parent(n))
        {
            var ranges = Ranges(n);
            any |= ranges.Count > 0;
            if (ranges.Any(r => r.Base >= FourGB)) return true;
            // The ACPI root bridge is the last that hands out PCI memory.
            if (PciLink.IdOf(n)?.StartsWith(@"ACPI\PNP0A0", StringComparison.OrdinalIgnoreCase) == true) break;
        }
        return any ? false : null;
    }

    /// Whether the device is powered down now, as a laptop's second graphics chip is most of the time: PD_MostRecentPowerState
    /// of its CM_POWER_DATA is D3 (4). Asking a maker's driver about it would wake it.
    public static bool Resting(uint node) => PciLink.Property(node, Device, 32) is byte[] d && Resting(d);
    public static bool Resting(byte[] powerData) => powerData.Length >= 8 && BitConverter.ToInt32(powerData, 4) == 4;

    /// Bus, device and function: DEVPKEY_Device_BusNumber, and DEVPKEY_Device_Address with the device in its high half.
    public static (uint Bus, uint Device, uint Function)? Location(uint node) =>
        PciLink.Property(node, Device, 23) is { Length: 4 } bus && PciLink.Property(node, Device, 30) is { Length: 4 } address
            ? (BitConverter.ToUInt32(bus), (uint)BitConverter.ToUInt16(address, 2), (uint)BitConverter.ToUInt16(address, 0)) : null;

    /// The device's key under Control\Class, like "{4d36e968-e325-11ce-bfc1-08002be10318}\0000".
    public static string? DriverKey(uint node) =>
        PciLink.Property(node, Device, 11) is byte[] b && System.Text.Encoding.Unicode.GetString(b).TrimEnd('\0') is { Length: > 0 } s ? s : null;

    public static IEnumerable<string> SelfChecks()
    {
        static byte[] Des(ulong from, ulong last) { var d = new byte[32]; BitConverter.TryWriteBytes(d.AsSpan(8), from); BitConverter.TryWriteBytes(d.AsSpan(16), last); return d; }
        // An RTX 3070's windows, with the old VGA one Windows lists for the card the PC starts on.
        var card = new[] { Des(0xDE000000, 0xDEFFFFFF), Des(0x6000000000, 0x600FFFFFFF), Des(0x6010000000, 0x6011FFFFFF), Des(0xA0000, 0xBFFFF) }.Select(d => Parse(d)!.Value);
        if (!Bars(card).SequenceEqual([16.0, 256.0, 32.0])) yield return $"a card's BARs read as {string.Join(", ", Bars(card))} MB";
        if (Parse(new byte[8]) != null || Parse(Des(5, 5)) != null) yield return "a memory range that isn't one was read";
        var power = new byte[56];
        power[4] = 4;
        if (!Resting(power)) yield return "a powered-down graphics chip counted as awake";
        power[4] = 1;
        if (Resting(power) || Resting([1, 0])) yield return "an awake graphics chip counted as powered down";
    }
}
