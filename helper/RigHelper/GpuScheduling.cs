// Whether a graphics card schedules its own work now (hardware-accelerated GPU scheduling), as Windows' graphics kernel
// says of the card itself. The registry value Settings writes (HwSchMode) is often missing while it's on, because a newer
// driver turns it on by default, so its absence says nothing.
//
// The answer is D3DKMT_WDDM_2_7_CAPS (d3dkmdt.h): HwSchSupported, HwSchEnabled and HwSchEnabledByDefault, asked with
// D3DKMTQueryAdapterInfo of the adapter opened by its display device interface. Only reads.
// https://learn.microsoft.com/windows-hardware/drivers/ddi/d3dkmdt/ns-d3dkmdt-d3dkmt_wddm_2_7_caps

namespace Rig.Helper;

public static class GpuScheduling
{
    const int KMTQAITYPE_WDDM_2_7_CAPS = 70;

    public sealed record Now(bool Supported, bool On);

    /// The answer's bits: the card and its driver can (bit 0), and it's on now (bit 1).
    public static Now Read(uint caps) => new((caps & 1) != 0, (caps & 2) != 0);

    /// What Windows says of the graphics chip with this PNPDeviceID, or null when it doesn't: before Windows 10 2004, or no maker's driver.
    public static Now? Of(string pnp)
    {
        using var card = Kmt.Open(pnp);
        return card?.Ask(KMTQAITYPE_WDDM_2_7_CAPS, 4) is byte[] caps ? Read(BitConverter.ToUInt32(caps)) : null;
    }

    public static IEnumerable<string> SelfChecks()
    {
        if (Read(0b111) != new Now(true, true) || Read(0b001) != new Now(true, false) || Read(0) != new Now(false, false)) yield return "graphics scheduling's bits read wrong";
        if (Of(@"PCI\VEN_0000&DEV_0000\RIGSELFTEST") != null) yield return "graphics scheduling answered for a card that isn't there";
        foreach (var card in Drivers.Using().Where(u => u.Device.Class.Equals("Display", StringComparison.OrdinalIgnoreCase) && u.Device.Id.StartsWith("PCI", StringComparison.OrdinalIgnoreCase)))
            if (Of(card.Device.Id) is { Supported: false, On: true }) yield return $"{card.Device.Name} reads as scheduling its own work without being able to";
    }
}
