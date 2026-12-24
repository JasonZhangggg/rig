// Windows' own sheet: its version, how it starts, what guards it, its runtimes, page file and timers, as HWiNFO's
// Computer tree and AIDA64's Windows pages list them. All from Windows itself, nearly all without admin rights.

using System.Diagnostics;
using System.Diagnostics.Eventing.Reader;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static class WindowsFacts
{
    static T? Try<T>(Func<T?> read) { try { return read(); } catch (Exception) { return default; } }
    static object? Reg(string path, string value) => Try(() => { using var k = Registry.LocalMachine.OpenSubKey(path); return k?.GetValue(value); });
    const string Current = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion";

    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner)
    {
        int build = int.TryParse(Reg(Current, "CurrentBuildNumber") as string, out int b) ? b : Environment.OSVersion.Version.Build;
        string edition = Edition(Reg(Current, "ProductName") as string, build);
        var s = new FactSheet("windows", "windows", edition, main: true);
        s.Put("windows.edition", edition).Put("windows.version", Reg(Current, "DisplayVersion") as string ?? Reg(Current, "ReleaseId") as string, No.Unsupported);
        s.Put("windows.build", Reg(Current, "UBR") is int ubr ? $"{build}.{ubr}" : $"{build}");
        s.Put("windows.bits", Environment.Is64BitOperatingSystem ? RuntimeInformation.OSArchitecture == Architecture.Arm64 ? "64-bit, on Arm" : "64-bit" : "32-bit");
        s.Put("windows.channel", Reg(@"SOFTWARE\Microsoft\WindowsSelfHost\Applicability", "BranchName") is string { Length: > 0 } branch ? $"Insider ({branch})" : "Standard releases");
        s.Put("windows.installed", Reg(Current, "InstallDate") is int t && t > 0 ? DateTimeOffset.FromUnixTimeSeconds(t).LocalDateTime.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null);
        s.Put("windows.uptime", Uptime(TimeSpan.FromMilliseconds(Environment.TickCount64), DateTime.Now));
        s.Put("windows.computer", Environment.MachineName).Put("windows.user", owner is { Length: > 0 } sid ? Try(() => new System.Security.Principal.SecurityIdentifier(sid).Translate(typeof(System.Security.Principal.NTAccount)).Value) : null).Put("windows.user", Environment.UserName);

        Guards(s);
        Runtimes(s, build);
        PageFile(s);
        Timers(s);
        Errors(s);
        yield return s;
    }

    /// Windows 11 still calls itself Windows 10 in the registry; the build number settles it.
    public static string Edition(string? product, int build) => product is not { Length: > 0 } ? "Windows" : build >= 22000 ? product.Replace("Windows 10", "Windows 11") : product;
    public static string Uptime(TimeSpan up, DateTime now) => $"{(now - up).ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)} ({(up.TotalDays >= 1 ? $"{(int)up.TotalDays} {((int)up.TotalDays == 1 ? "day" : "days")} " : "")}{up.Hours} h {up.Minutes} min)";

    // ----- What guards it -----

    static void Guards(FactSheet s)
    {
        string mode = Try(Firmware.BootMode) ?? "", secure = Try(Firmware.SecureBoot) ?? "";
        s.Put("windows.bootMode", mode switch { "UEFI" => "UEFI", "legacy" => "Legacy BIOS (CSM)", _ => null });
        s.Put("windows.secureBoot", secure switch { "on" => "On", "off" => "Off", "not supported" => "Not possible in Legacy mode", _ => null });

        // Win32_DeviceGuard, as Microsoft documents it: status 0 off, 1 set but not running, 2 running; services 1 Credential Guard, 2 memory integrity, 5 kernel stack protection.
        var g = Try(() => Wmi.Query(@"root\Microsoft\Windows\DeviceGuard", "SELECT * FROM Win32_DeviceGuard").FirstOrDefault());
        string[] sealedBy = ["windows.vbs", "windows.hvci", "windows.credentialGuard", "windows.stackProtection"];
        if (g == null) s.WhyAll(sealedBy, Try(() => Native.IsAdmin()) ? No.Unsupported : No.Admin);
        else
        {
            uint[] Of(string p) => Try(() => g[p] switch { uint[] a => a, _ => null }) ?? [];
            uint[] running = Of("SecurityServicesRunning"), set = Of("SecurityServicesConfigured");
            string State(uint service) => running.Contains(service) ? "On" : set.Contains(service) ? "Set, but not running" : "Off";
            s.Put("windows.vbs", Try(() => Convert.ToInt32(g["VirtualizationBasedSecurityStatus"], CultureInfo.InvariantCulture) switch { 0 => "Off", 1 => "Set, but not running", 2 => "Running", _ => null }));
            s.Put("windows.hvci", State(2)).Put("windows.credentialGuard", State(1)).Put("windows.stackProtection", State(5));
        }

        var id = Try(CpuId.Here);
        bool vm = CpuFacts.Vm(id);
        s.Put("windows.hypervisor", id?.HypervisorRoot == true ? "Running" : vm ? $"This Windows is itself a guest of one ({CpuFacts.VmText(id)})" : "Not running");
        s.Put("windows.vm", vm ? $"Yes ({CpuFacts.VmText(id)})" : "No");

        // The board only hands Windows this table when the setting is on: DMAR for Intel, IVRS for AMD. DMAR's flags byte at 25h, bit 2: it asks for DMA protection.
        byte[]? dmar = Try(() => SmBios.Firmware("ACPI", "DMAR")), ivrs = Try(() => SmBios.Firmware("ACPI", "IVRS"));
        s.Put("windows.iommu", dmar is { Length: > 0x25 } ? (dmar[0x25] & 4) != 0 ? "On (VT-d), and the BIOS asks for DMA protection" : "On (VT-d)" : ivrs is { Length: > 0 } ? "On (AMD-Vi)" : "Off in the BIOS, or this PC has none");
    }

    // ----- Runtimes -----

    static string? FileVersion(string name)
    {
        string path = Path.Combine(Environment.SystemDirectory, name);
        if (!File.Exists(path)) return null;
        var v = FileVersionInfo.GetVersionInfo(path);
        return $"{v.FileMajorPart}.{v.FileMinorPart}.{v.FileBuildPart}.{v.FilePrivatePart}";
    }

    static void Runtimes(FactSheet s, int build)
    {
        // Direct3D 12 is part of every Windows since the first Windows 10.
        string? d3d = Try(() => FileVersion("D3D12.dll")), gl = Try(() => FileVersion("opengl32.dll")), vk = Try(() => FileVersion("vulkan-1.dll"));
        s.Put("windows.directx", build >= 10240 ? $"DirectX 12{(d3d != null ? $" (runtime {d3d})" : "")}" : "DirectX 11", No.Unsupported);
        s.Put("windows.opengl", string.Join(", ", new[] { gl != null ? $"OpenGL {gl}" : null, vk != null ? $"Vulkan loader {vk}" : "no Vulkan loader" }.OfType<string>()));

        var net = new List<string>();
        // One entry stands for every 4.x: they replace each other in place.
        if (Reg(@"SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full", "Version") is string full) net.Add($".NET Framework {full}");
        if (Reg(@"SOFTWARE\Microsoft\NET Framework Setup\NDP\v3.5", "Install") is 1) net.Add(".NET Framework 3.5");
        foreach (var (dir, label) in new[] { ("Microsoft.WindowsDesktop.App", ".NET Desktop"), ("Microsoft.NETCore.App", ".NET"), ("Microsoft.AspNetCore.App", "ASP.NET Core") })
        {
            string at = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "dotnet", "shared", dir);
            net.AddRange(Try(() => Directory.Exists(at) ? Directory.GetDirectories(at).Select(Path.GetFileName).Where(v => char.IsAsciiDigit(v![0])).OrderBy(v => Version.TryParse(v!.Split('-')[0], out var n) ? n : new Version()).Select(v => $"{label} {v}").ToList() : null) ?? []);
        }
        s.Put("windows.dotnet", net.Count > 0 ? net : null, No.Unsupported).Why("windows.dotnet", No.Unsupported, "None installed");
    }

    // ----- Page file -----

    static void PageFile(FactSheet s)
    {
        var files = Try(() => Wmi.Query(@"root\cimv2", "SELECT Name, AllocatedBaseSize, CurrentUsage, PeakUsage FROM Win32_PageFileUsage"));
        if (files == null) { s.WhyAll(["windows.pageFile", "windows.pageFileUse"], No.Failed); return; }
        if (files.Count == 0) { s.Put("windows.pageFile", "None").Why("windows.pageFileUse", No.Unsupported, "There is no page file"); return; }
        bool auto = Try(() => Wmi.Query(@"root\cimv2", "SELECT AutomaticManagedPagefile FROM Win32_ComputerSystem").FirstOrDefault()?["AutomaticManagedPagefile"] is true);
        double Mb(string p) => files.Sum(f => Try(() => Convert.ToDouble(f[p], CultureInfo.InvariantCulture)));
        s.Put("windows.pageFile", $"{string.Join(", ", files.Select(f => f["Name"]))}, {Gb(Mb("AllocatedBaseSize"))}{(auto ? ", Windows picks the size" : ", set by hand")}");
        s.Put("windows.pageFileUse", $"{Gb(Mb("CurrentUsage"))} now, {Gb(Mb("PeakUsage"))} at most");
    }
    static string Gb(double mb) => mb >= 1024 ? $"{(mb / 1024).ToString("0.#", CultureInfo.InvariantCulture)} GB" : $"{mb:0} MB";

    // ----- Timers -----

    [DllImport("ntdll.dll")] static extern int NtQueryTimerResolution(out uint coarsest, out uint finest, out uint now);

    static void Timers(FactSheet s)
    {
        s.Put("windows.clock", Clock(Stopwatch.Frequency));
        s.Put("windows.hpet", Try(() => SmBios.Firmware("ACPI", "HPET")) is { Length: > 0 } ? "The board has one" : "The board shows none to Windows");
        // In units of 100 nanoseconds.
        uint fine = 0, now = 0;
        bool ok = Try(() => NtQueryTimerResolution(out _, out fine, out now) == 0);
        static string Ms(uint v) => (v / 10000.0).ToString("0.###", CultureInfo.InvariantCulture);
        s.Put("windows.timer", ok && now is > 0 and < 1_000_000 && fine > 0 ? $"{Ms(now)} ms, {Ms(fine)} ms at best" : null, No.Unsupported);
        // The FADT ('FACP') has the major version in its header's revision at 8, and since ACPI 5 the minor in the low half of 83h.
        var fadt = Try(() => SmBios.Firmware("ACPI", "FACP"));
        s.Put("windows.acpi", fadt is { Length: > 8 } && fadt[8] is > 0 and < 20 ? fadt.Length > 0x83 && fadt[8] >= 5 ? $"{fadt[8]}.{fadt[0x83] & 15}" : $"{fadt[8]}.0" : null, No.Unsupported);
    }

    /// What Windows measures time with, told by how fast it ticks: the HPET at 14.318 MHz, the ACPI timer at 3.58 MHz, and
    /// 10 MHz or an odd figure from the processor's own counter.
    public static string Clock(long hz)
    {
        string mhz = (hz / 1e6).ToString("0.###", CultureInfo.InvariantCulture);
        return hz is >= 14_318_000 and <= 14_318_400 ? $"The HPET, {mhz} MHz: slower than the usual one" : hz is >= 3_579_500 and <= 3_579_600 ? $"The ACPI timer, {mhz} MHz: slower than the usual one" : $"The processor's own counter (TSC), {mhz} MHz";
    }

    // ----- Hardware errors -----

    static void Errors(FactSheet s)
    {
        var rows = new List<object?[]>();
        int count = 0, days = 30;
        try
        {
            var query = new EventLogQuery("System", PathType.LogName, $"*[System[Provider[@Name='Microsoft-Windows-WHEA-Logger'] and (Level=1 or Level=2 or Level=3) and TimeCreated[timediff(@SystemTime) <= {days * 86_400_000L}]]]") { ReverseDirection = true };
            using var reader = new EventLogReader(query);
            for (; count < 5000 && reader.ReadEvent() is { } e; count++)
                using (e) if (rows.Count < 20) rows.Add([e.TimeCreated?.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture), Error(e.Id, e.Level), Device(e.ToXml())]);
        }
        catch (Exception) { s.WhyAll(["windows.whea", "windows.wheaList"], No.Failed, "Windows' log didn't answer"); return; }
        s.Put("windows.whea", count == 0 ? $"None in the last {days} days" : $"{count}{(count == 5000 ? " or more" : "")} in the last {days} days");
        if (rows.Count > 0) s.Table("windows.wheaList", ["When", "What", "Device"], rows); else s.Why("windows.wheaList", No.Unsupported, "None to show");
    }

    // The ids of Microsoft-Windows-WHEA-Logger's events a PC meets.
    public static string Error(int id, int? level) => id switch
    {
        17 => "A PCI Express error, corrected", 18 => "A fatal processor error", 19 => "A processor error, corrected", 20 => "A fatal hardware error", 47 => "A memory error, corrected", 46 => "A fatal memory error",
        _ => level == 3 ? "A hardware error, corrected" : "A hardware error",
    };
    static string? Device(string xml) => Regex.Match(xml, "Name=['\"]PrimaryDeviceName['\"]>([^<]+)<") is { Success: true } m && DevNodes.Node(System.Net.WebUtility.HtmlDecode(m.Groups[1].Value)) is uint n ? DevNodes.Name(n) : null;

    public static IEnumerable<string> SelfChecks()
    {
        if (Edition("Windows 10 Pro", 26100) != "Windows 11 Pro" || Edition("Windows 10 Home", 19045) != "Windows 10 Home" || Edition(null, 26100) != "Windows") yield return "Windows' edition reads wrong";
        if (Uptime(new TimeSpan(2, 4, 5, 0), new DateTime(2026, 12, 24, 13, 19, 0)) != "2026-12-22 09:14 (2 days 4 h 5 min)") yield return "how long Windows has run reads wrong";
        if (!Clock(10_000_000).StartsWith("The processor's own counter", StringComparison.Ordinal) || !Clock(14_318_180).StartsWith("The HPET", StringComparison.Ordinal) || !Clock(3_579_545).StartsWith("The ACPI timer", StringComparison.Ordinal)) yield return "Windows' main timer is told wrong";
        if (Error(17, 3) != "A PCI Express error, corrected" || Error(1, 2) != "A hardware error") yield return "a hardware error is told wrong";
    }
}
