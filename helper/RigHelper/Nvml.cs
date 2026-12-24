// What NVIDIA's own management library says of a card: the hottest it's made to run (GPU_MAX), where it slows itself down
// (SLOWDOWN), and its power limit now against the one it comes with. The same figures nvidia-smi prints as "GPU Max
// Operating Temp", "GPU Slowdown Temp", "Current Power Limit" and "Default Power Limit". Only reads; Rig never sets one.
//
// nvml.dll comes with the driver, in System32, and is loaded only once Windows says it's NVIDIA's (DriverDll). The calls
// and numbers are NVIDIA's published ones (nvml.h). A card that doesn't answer one leaves it out.

using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

namespace Rig.Helper;

public static unsafe partial class Nvml
{
    public sealed record Limits(int? MaxC, int? SlowdownC, double? PowerW, double? DefaultPowerW);

    static readonly DriverDll.Maker Dll = new("nvml.dll", ["NVIDIA Corporation"], "NVIDIA", "10DE");
    const uint SLOWDOWN = 1, GPU_MAX = 3;
    // nvmlPciInfo_t: char busIdLegacy[16], five uints (domain, bus, device, pciDeviceId, pciSubSystemId), char busId[32].
    const int PciSize = 68, BusAt = 20, DeviceIdAt = 28, SubsystemAt = 32;

    static readonly object Gate = new();
    static IntPtr lib;

    /// Two ids as nvml writes them, the device's then its maker's in one number, from a PNPDeviceID. Null when it isn't an NVIDIA card's.
    public static (uint Device, uint Subsystem)? Ids(string pnp)
    {
        var m = Regex.Match(pnp, @"VEN_10DE&DEV_([0-9A-F]{4})&SUBSYS_([0-9A-F]{8})", RegexOptions.IgnoreCase);
        return m.Success ? (Convert.ToUInt32(m.Groups[1].Value + "10DE", 16), Convert.ToUInt32(m.Groups[2].Value, 16)) : null;
    }

    /// The figures with what no card has left out: a temperature outside 60 to 120°C, or a power limit outside 5 to 1500 W.
    public static Limits? Clean(uint? max, uint? slowdown, uint? powerMw, uint? defaultMw)
    {
        static int? Temp(uint? c) => c is >= 60 and <= 120 ? (int)c : null;
        static double? Watts(uint? mw) => mw is >= 5_000 and <= 1_500_000 ? Math.Round(mw.Value / 1000.0, 1) : null;
        var l = new Limits(Temp(max), Temp(slowdown), Watts(powerMw), Watts(defaultMw));
        return l == new Limits(null, null, null, null) ? null : l;
    }

    /// The limits of the NVIDIA card with this PNPDeviceID, or null when there's no such card or its library can't be used.
    public static Limits? Of(string pnp)
    {
        Limits? got = null;
        On(pnp, null, card => got = Clean(Threshold(card, GPU_MAX), Threshold(card, SLOWDOWN), Milliwatts("nvmlDeviceGetPowerManagementLimit", card), Milliwatts("nvmlDeviceGetPowerManagementDefaultLimit", card)));
        return got;
    }

    /// Asks the library about the NVIDIA card with this PNPDeviceID, on this PCI bus when two are alike. Why it couldn't, or null.
    static string? On(string pnp, uint? bus, Action<IntPtr> ask)
    {
        if (Ids(pnp) is not (uint device, uint subsystem)) return "This isn't an NVIDIA card";
        if (!File.Exists(DriverDll.PathOf(Dll))) return "NVIDIA's driver isn't in";
        lock (Gate)
        {
            try
            {
                if (lib == IntPtr.Zero) lib = DriverDll.Load(Dll);
                if (((delegate* unmanaged[Cdecl]<int>)At("nvmlInit_v2"))() != 0) return "NVIDIA's driver didn't answer";
                try
                {
                    if (Find(device, subsystem, bus, out bool answered) is IntPtr card) { ask(card); return null; }
                    if (!answered) return "NVIDIA's driver didn't answer";
                    return "NVIDIA's driver doesn't list this card";
                }
                finally { ((delegate* unmanaged[Cdecl]<int>)At("nvmlShutdown"))(); }
            }
            catch (RigException e) { return e.Message.TrimEnd('.'); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or EntryPointNotFoundException) { return "NVIDIA's driver didn't answer"; }
        }
    }

    /// The card with these ids, once the library has started. Null when it lists none like it, or didn't `answered`.
    static IntPtr? Find(uint device, uint subsystem, uint? bus, out bool answered)
    {
        uint count;
        answered = ((delegate* unmanaged[Cdecl]<uint*, int>)At("nvmlDeviceGetCount_v2"))(&count) == 0;
        if (!answered) return null;
        var info = stackalloc byte[PciSize];
        for (uint i = 0; i < Math.Min(count, 16); i++)
        {
            IntPtr card;
            if (((delegate* unmanaged[Cdecl]<uint, IntPtr*, int>)At("nvmlDeviceGetHandleByIndex_v2"))(i, &card) != 0) continue;
            if (((delegate* unmanaged[Cdecl]<IntPtr, byte*, int>)At("nvmlDeviceGetPciInfo_v3"))(card, info) != 0) continue;
            if (*(uint*)(info + DeviceIdAt) == device && *(uint*)(info + SubsystemAt) == subsystem && (bus is not uint b || *(uint*)(info + BusAt) == b)) return card;
        }
        return null;
    }

    static IntPtr At(string call) => NativeLibrary.GetExport(lib, call);

    static uint? Threshold(IntPtr card, uint kind)
    {
        uint c;
        return ((delegate* unmanaged[Cdecl]<IntPtr, uint, uint*, int>)At("nvmlDeviceGetTemperatureThreshold"))(card, kind, &c) == 0 ? c : null;
    }

    static uint? Milliwatts(string call, IntPtr card)
    {
        uint mw;
        return ((delegate* unmanaged[Cdecl]<IntPtr, uint*, int>)At(call))(card, &mw) == 0 ? mw : null;
    }

    public static IEnumerable<string> SelfChecks()
    {
        if (Ids(@"PCI\VEN_10DE&DEV_2484&SUBSYS_146B10DE&REV_A1\4&2283F625&0&0008") != (0x248410DEu, 0x146B10DEu) || Ids(@"PCI\VEN_1002&DEV_73DF&SUBSYS_E4451DA2\1") != null) yield return "an NVIDIA card's ids read wrong";
        if (Clean(93, 95, 231_000, 220_000) != new Limits(93, 95, 231, 220)) yield return "an NVIDIA card's limits read wrong";
        if (Clean(0, 500, 0, null) != null) yield return "limits no card has were kept";
        if (Of(@"PCI\VEN_10DE&DEV_0000&SUBSYS_00000000\RIGSELFTEST") != null) yield return "an NVIDIA card that isn't there gave limits";
    }
}
