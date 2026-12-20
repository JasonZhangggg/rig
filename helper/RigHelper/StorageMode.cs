// How the board's SATA controller runs, and which of Intel's storage apps are installed, for Intel Optane Memory
// (packages/core/src/optane.ts). Optane acceleration needs the controller in RAID ("Intel RST Premium") mode with
// Intel's RST driver (Intel support article 000056844); in AHCI mode Windows uses its own driver and the module is a
// plain small drive. Rig only reads this: it never changes the controller's mode (the never list), and never runs
// Intel's tools.
//
// The mode comes from the controller's PCI class code, which Windows lists in each device's compatible ids
// ("PCI\CC_0104" a RAID controller, "PCI\CC_0106" a SATA controller, "PCI\CC_010601" in AHCI). Its driver is the
// device's Windows service: storahci (Windows' own AHCI driver), or Intel's iaStorAC, iaStorAVC, iaStorVD or iaStorA.

using System.Diagnostics;
using System.Management;
using Microsoft.Win32;

namespace Rig.Helper;

public static class StorageMode
{
    /// A storage controller as Win32_PnPEntity lists it.
    public record Controller(string Name, string Service, string PnpId, string[] CompatibleIds);

    /// "raid" for a RAID-class controller (RAID or Intel RST Premium mode), "ahci" for a SATA-class one, null for any other
    /// (an NVMe controller, a USB bridge).
    public static string? ModeOf(Controller c)
    {
        var ids = c.CompatibleIds.Select(i => i.ToUpperInvariant()).ToList();
        if (ids.Any(i => i.StartsWith(@"PCI\CC_0104"))) return "raid";
        if (ids.Any(i => i.StartsWith(@"PCI\CC_0106"))) return "ahci";
        if (ids.Count > 0) return null;
        // No compatible ids (an older Windows): the driver says it, where it's Windows' own AHCI one.
        return c.Service.Equals("storahci", StringComparison.OrdinalIgnoreCase) ? "ahci" : null;
    }

    static bool Intel(Controller c) => c.PnpId.StartsWith(@"PCI\VEN_8086", StringComparison.OrdinalIgnoreCase);

    /// The board's SATA controller: Intel's first, since Optane works only with Intel's; null when there's none.
    public static (string mode, Controller c)? Pick(IReadOnlyList<Controller> list)
    {
        var sata = list.Select(c => (mode: ModeOf(c), c)).Where(x => x.mode != null).ToList();
        var pick = sata.Where(x => Intel(x.c)).Concat(sata).FirstOrDefault();
        return pick.mode is string m ? (m, pick.c) : null;
    }

    /// Intel's apps that manage Optane: "oms" the Intel Optane Memory and Storage Management app (from the Microsoft
    /// Store), "rst" the older Intel Rapid Storage Technology app, "optane" the older Intel Optane Memory app.
    public static List<string> AppsOf(IEnumerable<string> packages, IEnumerable<string> programs)
    {
        var apps = new List<string>();
        if (packages.Any(p => p.StartsWith("AppUp.IntelOptaneMemoryandStorageManagement", StringComparison.OrdinalIgnoreCase))) apps.Add("oms");
        var names = programs.ToList();
        if (names.Any(n => n.StartsWith("Intel(R) Rapid Storage Technology", StringComparison.OrdinalIgnoreCase))) apps.Add("rst");
        if (names.Any(n => n.StartsWith("Intel(R) Optane(TM) Memory", StringComparison.OrdinalIgnoreCase))) apps.Add("optane");
        return apps;
    }

    /// The read for the inventory: null when Windows lists no SATA controller (or the read fails).
    public static object? Read()
    {
        try
        {
            var list = new List<Controller>();
            var options = new System.Management.EnumerationOptions { Timeout = TimeSpan.FromSeconds(5), ReturnImmediately = true, Rewindable = false };
            using (var s = new ManagementObjectSearcher(new ManagementScope(@"root\cimv2"),
                new ObjectQuery("SELECT Name, Service, PNPDeviceID, CompatibleID FROM Win32_PnPEntity WHERE PNPClass = 'SCSIAdapter' OR PNPClass = 'HDC'"), options))
            using (var found = s.Get())
                foreach (var o in found.Cast<ManagementBaseObject>())
                    list.Add(new Controller(o["Name"]?.ToString() ?? "", o["Service"]?.ToString() ?? "", o["PNPDeviceID"]?.ToString() ?? "", o["CompatibleID"] as string[] ?? []));
            if (Pick(list) is not var (mode, c)) return null;
            return new { mode, controller = c.Name.Length > 0 ? c.Name : null, driver = c.Service.Length > 0 ? c.Service : null, driverVersion = DriverVersion(c.Service), apps = AppsOf(Packages(), Programs()) };
        }
        catch { return null; }
    }

    /// The driver file's version ("17.11.3.1010"), from System32\drivers.
    static string? DriverVersion(string service)
    {
        if (service.Length == 0 || service.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return null;
        try
        {
            string file = Path.Combine(Environment.SystemDirectory, "drivers", service + ".sys");
            return File.Exists(file) && FileVersionInfo.GetVersionInfo(file).FileVersion is string v && v.Split(' ')[0] is var n && n.Length > 0 ? n : null;
        }
        catch { return null; }
    }

    /// Installed Store packages' full names, for every user on the PC.
    static IEnumerable<string> Packages()
    {
        using var k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\PackageRepository\Packages");
        return k?.GetSubKeyNames() ?? [];
    }

    /// Installed programs' names, as Apps & features lists them.
    static IEnumerable<string> Programs()
    {
        foreach (var path in new[] { @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall" })
        {
            using var k = Registry.LocalMachine.OpenSubKey(path);
            foreach (var name in k?.GetSubKeyNames() ?? [])
            {
                using var app = k!.OpenSubKey(name);
                if (app?.GetValue("DisplayName") is string d) yield return d;
            }
        }
    }

    /// The rules against controllers as Windows lists them, for --selftest, then the real read on this PC.
    public static IEnumerable<string> SelfChecks()
    {
        var ahci = new Controller("Standard SATA AHCI Controller", "storahci", @"PCI\VEN_8086&DEV_A282&SUBSYS_7B481462&REV_00\3&11583659&0&B8", [@"PCI\VEN_8086&DEV_A282&REV_00", @"PCI\VEN_8086&DEV_A282", @"PCI\VEN_8086&CC_010601", @"PCI\CC_010601", @"PCI\CC_0106"]);
        var rst = new Controller("Intel(R) Chipset SATA/PCIe RST Premium Controller", "iaStorAC", @"PCI\VEN_8086&DEV_2822&SUBSYS_7B481462&REV_00\3&11583659&0&B8", [@"PCI\VEN_8086&DEV_2822&REV_00", @"PCI\VEN_8086&DEV_2822", @"PCI\VEN_8086&CC_010400", @"PCI\CC_010400", @"PCI\CC_0104"]);
        var nvme = new Controller("Standard NVM Express Controller", "stornvme", @"PCI\VEN_8086&DEV_2522&SUBSYS_38018086&REV_00\4&2F3B4C5D&0&00E4", [@"PCI\VEN_8086&DEV_2522", @"PCI\CC_010802", @"PCI\CC_0108"]);
        var amd = new Controller("Standard SATA AHCI Controller", "storahci", @"PCI\VEN_1022&DEV_7901&SUBSYS_7D751462&REV_51\3&2411E6FE&1&91", [@"PCI\CC_010601", @"PCI\CC_0106"]);
        var old = new Controller("Standard SATA AHCI Controller", "storahci", @"PCI\VEN_8086&DEV_A282", []);
        string Show((string mode, Controller c)? p) => p is var (m, c) ? $"{m}:{c.Service}" : "none";
        var cases = new (string what, Controller[] list, string want)[]
        {
            ("an Intel board in AHCI mode beside an Optane module", [nvme, ahci], "ahci:storahci"),
            ("an Intel board in RAID mode with Intel's RST driver", [nvme, rst], "raid:iaStorAC"),
            ("an Intel board beside an AMD controller on a card", [amd, ahci], "ahci:storahci"),
            ("an AMD board", [amd], "ahci:storahci"),
            ("only NVMe controllers", [nvme], "none"),
            ("a controller with no compatible ids", [old], "ahci:storahci"),
        };
        foreach (var c in cases)
            if (Show(Pick(c.list)) is var got && got != c.want) yield return $"storage controller mode for {c.what} is {got}, not {c.want}";
        var apps = string.Join(",", AppsOf(["AppUp.IntelOptaneMemoryandStorageManagement_18.1.1033.0_x64__8j3eq9eme6ctt", "Microsoft.WindowsCalculator_11.2405.2.0_x64__8wekyb3d8bbwe"],
            ["Intel(R) Rapid Storage Technology", "Intel(R) Optane(TM) Memory", "Intel(R) Management Engine Components"]));
        if (apps != "oms,rst,optane") yield return $"Intel's storage apps read as {apps}, not oms,rst,optane";
        if (AppsOf([], ["Intel(R) Management Engine Components"]).Count != 0) yield return "an unrelated Intel program counted as a storage app";
        // The real read answers on any PC, or says nothing; it never throws.
        var real = Read();
        if (real != null && Json.From(real) is var node && node?["mode"]?.ToString() is not ("raid" or "ahci")) yield return $"the storage controller read gave {node?.ToJsonString()}";
    }
}
