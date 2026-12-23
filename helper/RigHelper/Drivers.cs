// Drivers: which maker's driver each device uses, every maker's package in Windows' driver store, and when Windows set
// each device up with each driver (packages/core/src/drivers.ts). Read when the Devices tab or the graphics card's page
// asks; only reads. Then the two native ops that change drivers:
//
//   driverVersion  switches one device to a driver package that is already in the driver store, the documented way
//                  Device Manager's Roll Back Driver and Have Disk do it: the device's driver list built from that one
//                  .inf (SetupDiBuildDriverInfoList with DI_ENUMSINGLEINF), then DiInstallDevice. Undo does the same
//                  with the package it used before, which stays in the store. Nothing is downloaded.
//   driverCleanup  removes old versions no device uses with SetupUninstallOEMInf and no force flag, so Windows itself
//                  refuses a package a device still uses. Unless the person said not to, each package's folder is copied
//                  first to Rig's own admin-only folder, and Undo adds it back with SetupCopyOEMInf, which checks the
//                  package's signature again.
//
// Both need admin rights, so they run in the helper after Windows' permission prompt, like the firmware ops: Rig's own
// code calling Windows, loading nothing of anyone else's, taking from the op only a device id and store names.
//
// When each device got each driver comes from Windows' own logs: Kernel-PnP's "device was configured" events (400),
// which name the package and its version, and setupapi.dev.log's device installs, for what that log still holds. Both
// logs roll over, so each device's own install date comes along too: Windows sets it each time it installs or updates
// the device's driver (DEVPKEY_Device_InstallDate).

using System.Diagnostics;
using System.Diagnostics.Eventing.Reader;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static class Drivers
{
    /// A device and the driver Windows uses for it. The version, date and maker are what Windows says of the device itself,
    /// so they're known even when its package can't be read. Installed is when Windows last installed a driver for it, and
    /// Problem is Device Manager's code when Windows can't run it; both are null when Windows doesn't say.
    public record Device(string Id, string Name, string Class, string Inf, string Version = "", string Date = "", string Provider = "", long? Installed = null, int? Problem = null);
    /// The same with every hardware id the device answers to, as a driver offered for it names one.
    public sealed record InUseNow(Device Device, string[] Ids);
    public record Package(string Inf, string Original, string Version, string Date, string Provider, string Class, long Bytes, bool InUse)
    {
        /// The packages in use (oemNN.inf) whose device Windows would also take this one for. The same maker's driver can have another
        /// file name when it came another way: NVIDIA's own installer and Windows Update don't name theirs alike.
        public string[] Fits { get; init; } = [];
        /// The package's folder in the store, kept out of the answer.
        [System.Text.Json.Serialization.JsonIgnore] public string Folder { get; init; } = "";
    }
    public record Change(string Device, long At, string Version, string? Inf);

    public static readonly Regex InfName = new(@"^oem\d{1,5}\.inf\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    public static readonly Regex DeviceId = new(@"^[A-Za-z0-9_&.#{}\\-]{3,400}\z", RegexOptions.CultureInvariant);

    static readonly HashSet<string> Looked = new(StringComparer.OrdinalIgnoreCase) { "Net", "MEDIA", "Bluetooth" };
    /// A device on a bus of the PC's own, not one an app or Windows made up.
    static readonly Regex Hardware = new(@"^(PCI|USB|HDAUDIO)\\", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    static string Windir => Environment.GetFolderPath(Environment.SpecialFolder.Windows);
    public static string Published(string inf) => Path.Combine(Windir, "INF", inf);

    public static object Read()
    {
        var all = Using();
        var devices = all.Where(u => InfName.IsMatch(u.Device.Inf)).Select(u => u.Device).ToList();
        var packages = Packages(devices);
        // Sound, network and Bluetooth hardware that runs on a driver Windows brought itself: people look for these, and there's no maker's one to list.
        var windows = all.Select(u => u.Device).Where(d => !InfName.IsMatch(d.Inf) && Looked.Contains(d.Class) && Hardware.IsMatch(d.Id)).Select(d => new { d.Id, d.Name, d.Class }).ToList();
        return new { at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), devices, packages, history = History(devices, packages), windows };
    }

    // ----- Devices -----

    /// Every device plugged in now that uses a maker's driver.
    public static List<Device> Present() => Using().Where(u => InfName.IsMatch(u.Device.Inf)).Select(u => u.Device).ToList();

    /// Every device plugged in now that has a driver, a maker's or Windows' own.
    public static List<InUseNow> Using()
    {
        var list = new List<InUseNow>();
        IntPtr set = SetupDiGetClassDevsW(IntPtr.Zero, null, IntPtr.Zero, DIGCF_PRESENT | DIGCF_ALLCLASSES);
        if (set == Invalid) return list;
        try
        {
            var dev = NewDevInfo();
            for (uint i = 0; i < 4000 && SetupDiEnumDeviceInfo(set, i, ref dev); i++)
            {
                string? inf = Prop(set, ref dev, DriverInfPath);
                if (inf == null || InstanceId(set, ref dev) is not string id) continue;
                string name = Prop(set, ref dev, FriendlyName) ?? Prop(set, ref dev, DeviceDesc) ?? "";
                if (name.Length == 0) continue;
                // The name as Windows writes it, (R) and all; a card's one line cleans it for itself.
                var device = new Device(id, name, Prop(set, ref dev, ClassName) ?? "", inf.ToLowerInvariant(),
                    Prop(set, ref dev, DriverVersion) ?? "", DateText(set, ref dev), Clean(Prop(set, ref dev, DriverProvider) ?? "", 60),
                    Millis(FileTimeProp(set, ref dev, InstallDate)), ProblemOf(set, ref dev));
                list.Add(new InUseNow(device, [.. Texts(set, ref dev, HardwareIds), .. Texts(set, ref dev, CompatibleIds)]));
            }
        }
        finally { SetupDiDestroyDeviceInfoList(set); }
        return list;
    }

    /// Windows' own basic display driver, which runs any card until its maker's is in. Its name is translated, its .inf isn't.
    public static bool Basic(string inf, string name) =>
        inf.Equals("display.inf", StringComparison.OrdinalIgnoreCase) || name.Contains("Microsoft Basic Display", StringComparison.OrdinalIgnoreCase);

    /// The graphics chip with this PCI maker id among `all`, and the driver Windows uses for it, or null when there's none.
    /// One with its maker's driver comes first.
    public static Device? Graphics(IEnumerable<InUseNow> all, string pciMaker) =>
        all.Select(u => u.Device).Where(d => d.Class.Equals("Display", StringComparison.OrdinalIgnoreCase) && d.Id.Contains($"VEN_{pciMaker}", StringComparison.OrdinalIgnoreCase))
            .OrderBy(d => Basic(d.Inf, d.Name)).FirstOrDefault();

    /// What Windows says about one device now: its name, class, package, version, date and maker. Null when it isn't there.
    public sealed record Now(string Name, string Class, string Inf, string Version, string Date, string Provider);

    public static Now? Of(string id)
    {
        IntPtr set = SetupDiCreateDeviceInfoList(IntPtr.Zero, IntPtr.Zero);
        if (set == Invalid) return null;
        try
        {
            var dev = NewDevInfo();
            if (!SetupDiOpenDeviceInfoW(set, id, IntPtr.Zero, 0, ref dev)) return null;
            string name = Prop(set, ref dev, FriendlyName) ?? Prop(set, ref dev, DeviceDesc) ?? id;
            return new Now(Clean(name, 120), Prop(set, ref dev, ClassName) ?? "", (Prop(set, ref dev, DriverInfPath) ?? "").ToLowerInvariant(),
                Prop(set, ref dev, DriverVersion) ?? "", DateText(set, ref dev), Clean(Prop(set, ref dev, DriverProvider) ?? "", 60));
        }
        finally { SetupDiDestroyDeviceInfoList(set); }
    }

    /// Text that fits on the card's one line: no line breaks, and none of the marks the line itself uses.
    public static string Clean(string s, int max)
    {
        string t = Regex.Replace(s.Replace('(', ' ').Replace(')', ' ').Replace(';', ' '), @"\s+", " ").Trim();
        return t.Length <= max ? t : t[..max];
    }

    // ----- Packages in the store -----

    /// Every maker's package Windows published from its driver store, with whether a device, plugged in or remembered, uses it.
    public static List<Package> Packages(IReadOnlyList<Device>? devices = null)
    {
        var used = InUse();
        var list = new List<Package>();
        string dir = Path.Combine(Windir, "INF");
        IEnumerable<string> files;
        try { files = Directory.EnumerateFiles(dir, "oem*.inf").ToList(); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return list; }
        foreach (string published in files)
        {
            string inf = Path.GetFileName(published).ToLowerInvariant();
            if (!InfName.IsMatch(inf) || StoreLocation(published) is not string stored) continue;
            var parsed = ReadInf(stored);
            if (parsed == null) continue;
            string folder = Path.GetDirectoryName(stored) ?? "";
            list.Add(new Package(inf, Path.GetFileName(stored).ToLowerInvariant(), parsed.Version, parsed.Date, Clean(parsed.Provider, 60), parsed.Class, FolderBytes(folder), used.Contains(inf)) { Folder = folder });
        }
        return WithFits(list, devices ?? Present(), Fits);
    }

    /// Classes whose packages add to a device's driver, so one never takes another's place.
    static readonly HashSet<string> AddsOn = new(StringComparer.OrdinalIgnoreCase) { "Extension", "SoftwareComponent" };

    /// Each package with the ones in use it could stand in for: the same maker and class under another file name, that Windows
    /// itself lists as a driver for the device. Only those few are asked about, since each question reads the package's .inf.
    public static List<Package> WithFits(IReadOnlyList<Package> all, IReadOnlyList<Device> devices, Func<string, string, bool> fits)
    {
        int asked = 0;
        return all.Select(p =>
        {
            if (AddsOn.Contains(p.Class)) return p;
            var found = devices.Where(d => all.FirstOrDefault(u => u.Inf == d.Inf) is Package u && u.Inf != p.Inf && SameMaker(u, p) && !u.Original.Equals(p.Original, StringComparison.OrdinalIgnoreCase))
                .DistinctBy(d => d.Inf).Where(d => asked++ < 40 && fits(d.Id, p.Inf)).Select(d => d.Inf).ToArray();
            return found.Length > 0 ? p with { Fits = found } : p;
        }).ToList();
    }

    /// The package's .inf in the store, from its published name, or null when Windows has no such package.
    public static string? StoreLocation(string published)
    {
        var buf = new char[1024];
        return SetupGetInfDriverStoreLocationW(published, IntPtr.Zero, null, buf, buf.Length, out _) ? new string(buf).TrimEnd('\0') : null;
    }

    static long FolderBytes(string folder)
    {
        // One folder that can't be opened leaves only itself out of the count.
        try { return Directory.EnumerateFiles(folder, "*", new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint }).Sum(f => new FileInfo(f).Length); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return 0; }
    }

    /// The published packages each device's driver comes from, plugged in or remembered, from Windows' list of drivers.
    public static HashSet<string> InUse()
    {
        var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            using var classes = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class");
            foreach (string cls in classes?.GetSubKeyNames() ?? [])
            {
                using var c = SafeOpen(classes!, cls);
                foreach (string n in c?.GetSubKeyNames() ?? [])
                {
                    if (!Regex.IsMatch(n, @"^\d{4}\z")) continue;
                    using var k = SafeOpen(c!, n);
                    if (k?.GetValue("InfPath") is string inf && InfName.IsMatch(inf)) used.Add(inf.ToLowerInvariant());
                }
            }
        }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { }
        return used;
    }

    static RegistryKey? SafeOpen(RegistryKey parent, string name)
    {
        try { return parent.OpenSubKey(name); } catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException) { return null; }
    }

    public sealed record InfFacts(string Version, string Date, string Provider, string Class);

    /// What the .inf at `path` says about itself, or null when it can't be read or names no version. Read a line at a time and
    /// only as far as needed: a graphics driver's .inf is several MB, and its names are usually the last thing in it.
    static InfFacts? ReadInf(string path)
    {
        try
        {
            using var s = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 64 * 1024);
            return ReadInf(s);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }

    /// The same from a stream that can seek. An .inf is UTF-16 or ANSI; Latin-1 stands in for ANSI, so plain letters always read right.
    public static InfFacts? ReadInf(Stream s)
    {
        var head = new byte[8];
        int n = s.ReadAtLeast(head, head.Length, throwOnEndOfStream: false);
        var (enc, mark, unit) = LogParse.Bom(head.AsSpan(0, n));
        s.Position = mark;
        using var r = new StreamReader(s, mark == 0 && unit == 1 ? Encoding.Latin1 : enc, detectEncodingFromByteOrderMarks: false);
        return ParseInf(r);
    }

    public static InfFacts? ParseInf(string text) => ParseInf(new StringReader(text));

    static readonly Regex Token = new("%([^%]*)%", RegexOptions.CultureInvariant);

    /// The [Version] section of an .inf: DriverVer's version and date, the provider and the class, with %strings% filled in.
    /// A name the file never gives comes back empty, never as its %token%.
    public static InfFacts? ParseInf(TextReader text)
    {
        var version = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        // [Strings] is the one every language falls back to; a [Strings.0409] speaks only when that has no such name.
        var strings = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var other = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        Dictionary<string, string>? at = null;
        bool Known(string key) => !version.TryGetValue(key, out var v) || Token.Matches(v).All(m => m.Groups[1].Length == 0 || strings.ContainsKey(m.Groups[1].Value));
        while (text.ReadLine() is string raw)
        {
            // Most of a big .inf is lines of other sections: skipped without a copy.
            var start = raw.AsSpan().TrimStart();
            if (start.Length == 0 || (at == null && start[0] != '[')) continue;
            string line = StripComment(raw).Trim();
            if (line.StartsWith('[') && line.EndsWith(']'))
            {
                if (version.ContainsKey("DriverVer") && Known("DriverVer") && Known("Provider") && Known("Class")) break;
                string name = line[1..^1].Trim();
                at = name.Equals("Version", StringComparison.OrdinalIgnoreCase) ? version
                    : name.Equals("Strings", StringComparison.OrdinalIgnoreCase) ? strings
                    : name.StartsWith("Strings.", StringComparison.OrdinalIgnoreCase) ? other : null;
                continue;
            }
            int eq = line.IndexOf('=');
            if (at == null || eq <= 0) continue;
            at.TryAdd(line[..eq].Trim(), line[(eq + 1)..].Trim());
        }
        string Fill(string key)
        {
            if (!version.TryGetValue(key, out var v)) return "";
            v = Token.Replace(v, m => m.Groups[1].Length == 0 ? "%" : strings.GetValueOrDefault(m.Groups[1].Value) ?? other.GetValueOrDefault(m.Groups[1].Value) ?? "");
            return v.Trim().Trim('"').Trim();
        }
        var m = Regex.Match(Fill("DriverVer"), @"^(\d{1,2})/(\d{1,2})/(\d{4})\s*(?:,\s*([\d.]+))?");
        if (!m.Success || !m.Groups[4].Success) return null;
        string date = $"{m.Groups[3].Value}-{int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture):00}-{int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture):00}";
        return new InfFacts(m.Groups[4].Value.Trim('.'), date, Fill("Provider"), Fill("Class"));
    }

    /// A line without its ; comment, leaving a ; inside quotes.
    static string StripComment(string line)
    {
        bool quoted = false;
        for (int i = 0; i < line.Length; i++)
        {
            if (line[i] == '"') quoted = !quoted;
            else if (line[i] == ';' && !quoted) return line[..i];
        }
        return line;
    }

    /// Two Windows versions compared part by part: below 0 when a is older. compareVersions in drivers.ts gives the same.
    public static int Compare(string a, string b)
    {
        var x = a.Split('.').Select(s => long.TryParse(s, out long n) ? n : 0).ToArray();
        var y = b.Split('.').Select(s => long.TryParse(s, out long n) ? n : 0).ToArray();
        for (int i = 0; i < Math.Max(x.Length, y.Length); i++)
        {
            long d = (i < x.Length ? x[i] : 0) - (i < y.Length ? y[i] : 0);
            if (d != 0) return d < 0 ? -1 : 1;
        }
        return 0;
    }

    /// "Intel Corporation" and "Intel" are one maker: the first word of the name.
    static string Maker(string provider) => Regex.Match(provider, "[A-Za-z0-9]+").Value;
    static bool SameMaker(Package a, Package b) =>
        a.Class.Equals(b.Class, StringComparison.OrdinalIgnoreCase) && Maker(a.Provider).Length > 0 && Maker(a.Provider).Equals(Maker(b.Provider), StringComparison.OrdinalIgnoreCase);

    /// Two versions of one driver: the same file name from the same maker, or another name that Windows takes for the same device.
    static bool SameDriver(Package a, Package b) =>
        (a.Original.Equals(b.Original, StringComparison.OrdinalIgnoreCase) && a.Class.Equals(b.Class, StringComparison.OrdinalIgnoreCase) && a.Provider.Equals(b.Provider, StringComparison.OrdinalIgnoreCase))
        || (SameMaker(a, b) && (a.Fits.Contains(b.Inf) || b.Fits.Contains(a.Inf)));

    /// Why this package isn't an old version Rig may remove, or null when it is: no device uses it, and a device uses a
    /// newer version of the same driver. oldVersions in drivers.ts holds the same rule.
    public static string? NotOld(string inf, IReadOnlyList<Package> all)
    {
        var p = all.FirstOrDefault(x => x.Inf.Equals(inf, StringComparison.OrdinalIgnoreCase));
        if (p == null) return $"{inf} isn't in Windows' driver store now.";
        if (p.InUse) return $"A device uses {inf}, so Rig won't remove it.";
        if (!all.Any(u => u.InUse && SameDriver(u, p) && Compare(u.Version, p.Version) > 0)) return $"{inf} isn't an older version of a driver a device uses, so Rig leaves it.";
        return null;
    }

    // ----- When each device got each driver -----

    public static List<Change> History(IReadOnlyList<Device> devices, IReadOnlyList<Package> packages)
    {
        var ids = new HashSet<string>(devices.Select(d => d.Id), StringComparer.OrdinalIgnoreCase);
        var list = new List<Change>();
        try { list.AddRange(Configured(ids)); } catch (Exception e) when (e is EventLogException or UnauthorizedAccessException) { }
        try { list.AddRange(SetupLog(ids, packages)); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return list.GroupBy(c => (c.Device.ToUpperInvariant(), c.Version, c.At / 60_000)).Select(g => g.First()).OrderByDescending(c => c.At).Take(400).ToList();
    }

    /// Kernel-PnP's "device was configured" events: the device, the package and its version, newest first.
    static IEnumerable<Change> Configured(HashSet<string> ids)
    {
        var query = new EventLogQuery("Microsoft-Windows-Kernel-PnP/Configuration", PathType.LogName, "*[System[(EventID=400)]]") { ReverseDirection = true };
        using var reader = new EventLogReader(query);
        using var pick = new EventLogPropertySelector(["Event/EventData/Data[@Name='DeviceInstanceId']", "Event/EventData/Data[@Name='DriverName']", "Event/EventData/Data[@Name='DriverVersion']"]);
        var found = new List<Change>();
        for (int n = 0; n < 3000; n++)
        {
            using var rec = reader.ReadEvent() as EventLogRecord;
            if (rec == null) break;
            if (rec.TimeCreated is not DateTime at) continue;
            var v = rec.GetPropertyValues(pick);
            string id = v.ElementAtOrDefault(0)?.ToString() ?? "", inf = v.ElementAtOrDefault(1)?.ToString()?.ToLowerInvariant() ?? "", ver = v.ElementAtOrDefault(2)?.ToString() ?? "";
            if (!ids.Contains(id) || !Regex.IsMatch(ver, @"^\d{1,5}(\.\d{1,5}){1,3}\z")) continue;
            found.Add(new Change(id, new DateTimeOffset(at.ToUniversalTime()).ToUnixTimeMilliseconds(), ver, InfName.IsMatch(inf) ? inf : null));
        }
        return found;
    }

    /// The last part of setupapi.dev.log: each device install that worked, and the package Windows picked.
    static IEnumerable<Change> SetupLog(HashSet<string> ids, IReadOnlyList<Package> packages)
    {
        string path = Path.Combine(Windir, "INF", "setupapi.dev.log");
        if (!File.Exists(path)) return [];
        using var s = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        const long scan = 8L << 20;
        bool cut = s.Length > scan;
        if (cut) s.Seek(-scan, SeekOrigin.End);
        using var r = new StreamReader(s, Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
        return Installs(LogParse.Lines(r.ReadToEnd(), cut), ids, packages);
    }

    static readonly Regex UpdateStart = new(@"\{Update Device Driver - (?!exit\()(.+)\}", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex UpdateEnd = new(@"\{Update Device Driver - exit\((?:0x)?([0-9a-f]+)\)\}", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    /// The device installs in setupapi lines that worked, each with the package Windows selected. A section is one device's,
    /// named in its title, or a maker's installer's (DiInstallDriver, UpdateDriverForPlugAndPlayDevices): its title has the
    /// .inf or a hardware id, and each device it set up is in an "Update Device Driver" part of its own.
    public static List<Change> Installs(IEnumerable<string> lines, HashSet<string> ids, IReadOnlyList<Package> packages)
    {
        var found = new List<Change>();
        foreach (var sec in LogParse.SetupApi(lines, 0))
        {
            if (!sec.Title.StartsWith("Device Install", StringComparison.OrdinalIgnoreCase) || sec.Start is not DateTime start || sec.Status?.StartsWith("SUCCESS", StringComparison.OrdinalIgnoreCase) != true) continue;
            int dash = sec.Title.LastIndexOf(" - ", StringComparison.Ordinal);
            string titled = dash > 0 ? sec.Title[(dash + 3)..].Trim() : "";
            if (ids.Contains(titled)) { if (Picked(titled, start, sec.Text, packages) is Change c) found.Add(c); continue; }
            for (var m = UpdateStart.Match(sec.Text); m.Success; m = m.NextMatch())
            {
                string id = m.Groups[1].Value.Trim();
                if (!ids.Contains(id)) continue;
                var end = UpdateEnd.Match(sec.Text, m.Index + m.Length);
                // Anything but 0 means Windows left the device as it was, as when it already had a better driver.
                if (!end.Success || end.Groups[1].Value.Trim('0').Length > 0) continue;
                if (Picked(id, start, sec.Text[m.Index..end.Index], packages) is Change c) found.Add(c);
            }
        }
        return found;
    }

    /// The package Windows selected for the device in this part of the log, or null when it doesn't say.
    static Change? Picked(string id, DateTime start, string text, IReadOnlyList<Package> packages)
    {
        int sel = text.IndexOf("Selected Driver", StringComparison.OrdinalIgnoreCase);
        if (sel < 0) return null;
        string after = text[sel..];
        var infMatch = Regex.Match(after, @"(?:InfFile|Inf ?Name|Driver INF)\s*-\s*([^\r\n]+?\.inf)\b", RegexOptions.IgnoreCase);
        if (!infMatch.Success) return null;
        string named = infMatch.Groups[1].Value.Trim();
        string file = Path.GetFileName(named).ToLowerInvariant();
        var pkg = InfName.IsMatch(file)
            ? packages.FirstOrDefault(p => p.Inf == file)
            : packages.FirstOrDefault(p => p.Folder.Length > 0 && named.StartsWith(p.Folder, StringComparison.OrdinalIgnoreCase));
        // The version the log gives comes first: Windows gives a removed package's oemNN.inf name to a later one.
        string? ver = Regex.Match(after, @"(?:Driver Version|Version)\s*-\s*(?:\d{1,2}/\d{1,2}/\d{4}\s*,\s*)?(\d{1,5}(?:\.\d{1,5}){1,3})", RegexOptions.IgnoreCase) is { Success: true } vm ? vm.Groups[1].Value : pkg?.Version;
        return ver == null ? null : new Change(id, new DateTimeOffset(start).ToUnixTimeMilliseconds(), ver, pkg?.Inf ?? (InfName.IsMatch(file) ? file : null));
    }

    // ----- Switching a device's driver -----

    /// The device's driver list built from one store package, with the best of its drivers selected; false when Windows lists none for it.
    static bool Select(IntPtr set, ref SP_DEVINFO_DATA dev, string inf, out SP_DRVINFO_DATA drv)
    {
        drv = NewDrvInfo();
        var p = new SP_DEVINSTALL_PARAMS { cbSize = (uint)Marshal.SizeOf<SP_DEVINSTALL_PARAMS>(), DriverPath = "" };
        if (!SetupDiGetDeviceInstallParamsW(set, ref dev, ref p)) return false;
        p.DriverPath = Published(inf);
        p.Flags |= DI_ENUMSINGLEINF;
        p.FlagsEx |= DI_FLAGSEX_ALLOWEXCLUDEDDRVS;
        if (!SetupDiSetDeviceInstallParamsW(set, ref dev, ref p)) return false;
        if (!SetupDiBuildDriverInfoList(set, ref dev, SPDIT_COMPATDRIVER)) return false;
        return SetupDiSelectBestCompatDrv(set, ref dev) && SetupDiGetSelectedDriverW(set, ref dev, ref drv);
    }

    /// Whether Windows lists this store package as a driver for the device.
    public static bool Fits(string id, string inf)
    {
        IntPtr set = SetupDiCreateDeviceInfoList(IntPtr.Zero, IntPtr.Zero);
        if (set == Invalid) return false;
        try
        {
            var dev = NewDevInfo();
            return SetupDiOpenDeviceInfoW(set, id, IntPtr.Zero, 0, ref dev) && Select(set, ref dev, inf, out _);
        }
        finally { SetupDiDestroyDeviceInfoList(set); }
    }

    /// Installs a store package on the device. True when Windows needs a restart to finish.
    public static bool Install(string id, string inf)
    {
        IntPtr set = SetupDiCreateDeviceInfoList(IntPtr.Zero, IntPtr.Zero);
        if (set == Invalid) throw new RigException("Windows' device setup didn't answer.");
        try
        {
            var dev = NewDevInfo();
            if (!SetupDiOpenDeviceInfoW(set, id, IntPtr.Zero, 0, ref dev)) throw new RigException("Windows doesn't show this device now. Check it's plugged in, then look again.");
            if (!Select(set, ref dev, inf, out var drv)) throw new RigException($"Windows doesn't list {inf} as a driver for this device.");
            if (!DiInstallDevice(IntPtr.Zero, set, ref dev, ref drv, DIIDFLAG_NOFINISHINSTALLUI, out bool reboot))
                throw new RigException($"Windows didn't switch the driver: {Win32Words(Marshal.GetLastWin32Error())}");
            return reboot;
        }
        finally { SetupDiDestroyDeviceInfoList(set); }
    }

    public static string Win32Words(int code) => code switch
    {
        5 => "it said Rig isn't allowed to.",
        unchecked((int)0xE0000203) => "it has no such driver for this device.",
        unchecked((int)0xE000023D) => "a device still uses it.",
        unchecked((int)0xE0000247) => "the driver isn't signed in a way Windows accepts.",
        unchecked((int)0xE000022F) => "the driver's signature didn't check out.",
        _ => $"{new System.ComponentModel.Win32Exception(code).Message.TrimEnd('.')} (code 0x{code:X8}).",
    };

    // ----- Native calls -----

    static readonly IntPtr Invalid = new(-1);
    const uint DIGCF_PRESENT = 0x2, DIGCF_ALLCLASSES = 0x4, SPDIT_COMPATDRIVER = 2, DI_ENUMSINGLEINF = 0x00010000, DI_FLAGSEX_ALLOWEXCLUDEDDRVS = 0x00000800, DIIDFLAG_NOFINISHINSTALLUI = 2;
    const uint DEVPROP_TYPE_STRING = 0x12, DEVPROP_TYPE_FILETIME = 0x10, DEVPROP_TYPE_STRING_LIST = 0x2012, DEVPROP_TYPE_UINT32 = 0x7;

    [StructLayout(LayoutKind.Sequential)] public struct DEVPROPKEY { public Guid fmtid; public uint pid; }
    [StructLayout(LayoutKind.Sequential)] public struct SP_DEVINFO_DATA { public uint cbSize; public Guid ClassGuid; public uint DevInst; public IntPtr Reserved; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct SP_DEVINSTALL_PARAMS
    {
        public uint cbSize, Flags, FlagsEx;
        public IntPtr hwndParent, InstallMsgHandler, InstallMsgHandlerContext, FileQueue;
        public UIntPtr ClassInstallReserved;
        public uint Reserved;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string DriverPath;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct SP_DRVINFO_DATA
    {
        public uint cbSize, DriverType;
        public UIntPtr Reserved;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string Description;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string MfgName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string ProviderName;
        public long DriverDate;
        public ulong DriverVersion;
    }

    static SP_DEVINFO_DATA NewDevInfo() => new() { cbSize = (uint)Marshal.SizeOf<SP_DEVINFO_DATA>() };
    static SP_DRVINFO_DATA NewDrvInfo() => new() { cbSize = (uint)Marshal.SizeOf<SP_DRVINFO_DATA>(), Description = "", MfgName = "", ProviderName = "" };

    static readonly Guid DriverKeys = new("A8B865DD-2E3D-4094-AD97-E593A70C75D6"), DeviceKeys = new("A45C254E-DF1C-4EFD-8020-67D146A850E0");
    static readonly DEVPROPKEY DriverDate = new() { fmtid = DriverKeys, pid = 2 }, DriverVersion = new() { fmtid = DriverKeys, pid = 3 }, DriverInfPath = new() { fmtid = DriverKeys, pid = 5 }, DriverProvider = new() { fmtid = DriverKeys, pid = 9 };
    static readonly DEVPROPKEY DeviceDesc = new() { fmtid = DeviceKeys, pid = 2 }, HardwareIds = new() { fmtid = DeviceKeys, pid = 3 }, CompatibleIds = new() { fmtid = DeviceKeys, pid = 4 }, ClassName = new() { fmtid = DeviceKeys, pid = 9 }, FriendlyName = new() { fmtid = DeviceKeys, pid = 14 };

    // 100 is when Windows last installed or updated the device's driver. 101, beside it, is when the device was first set up
    // here, and 102 when it was last plugged in: neither says when this driver went in.
    static readonly DEVPROPKEY InstallDate = new() { fmtid = new("83DA6326-97A6-4088-9453-A1923F573B29"), pid = 100 }, ProblemCode = new() { fmtid = new("4340A6C5-93FA-4706-972C-7B648008A5A7"), pid = 3 };

    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr SetupDiGetClassDevsW(IntPtr classGuid, string? enumerator, IntPtr hwnd, uint flags);
    [DllImport("setupapi.dll", SetLastError = true)] static extern IntPtr SetupDiCreateDeviceInfoList(IntPtr classGuid, IntPtr hwnd);
    [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiEnumDeviceInfo(IntPtr set, uint index, ref SP_DEVINFO_DATA data);
    [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiDestroyDeviceInfoList(IntPtr set);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetupDiOpenDeviceInfoW(IntPtr set, string id, IntPtr hwnd, uint flags, ref SP_DEVINFO_DATA data);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetupDiGetDeviceInstanceIdW(IntPtr set, ref SP_DEVINFO_DATA data, [Out] char[] id, int size, out int required);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetupDiGetDevicePropertyW(IntPtr set, ref SP_DEVINFO_DATA data, ref DEVPROPKEY key, out uint type, [Out] byte[]? buffer, int size, out int required, uint flags);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetupDiGetDeviceInstallParamsW(IntPtr set, ref SP_DEVINFO_DATA data, ref SP_DEVINSTALL_PARAMS p);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetupDiSetDeviceInstallParamsW(IntPtr set, ref SP_DEVINFO_DATA data, ref SP_DEVINSTALL_PARAMS p);
    [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiBuildDriverInfoList(IntPtr set, ref SP_DEVINFO_DATA data, uint type);
    [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiSelectBestCompatDrv(IntPtr set, ref SP_DEVINFO_DATA data);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetupDiGetSelectedDriverW(IntPtr set, ref SP_DEVINFO_DATA data, ref SP_DRVINFO_DATA drv);
    [DllImport("newdev.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool DiInstallDevice(IntPtr hwnd, IntPtr set, ref SP_DEVINFO_DATA data, ref SP_DRVINFO_DATA drv, uint flags, out bool reboot);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetupGetInfDriverStoreLocationW(string fileName, IntPtr altPlatform, string? localeName, [Out] char[] buffer, int size, out int required);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern bool SetupUninstallOEMInfW(string infFileName, uint flags, IntPtr reserved);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern bool SetupCopyOEMInfW(string source, string? mediaLocation, uint mediaType, uint copyStyle, [Out] char[]? destName, int destSize, out int required, IntPtr destFilePart);

    static string? InstanceId(IntPtr set, ref SP_DEVINFO_DATA dev)
    {
        var buf = new char[512];
        return SetupDiGetDeviceInstanceIdW(set, ref dev, buf, buf.Length, out _) ? new string(buf).TrimEnd('\0') : null;
    }

    static byte[]? Raw(IntPtr set, ref SP_DEVINFO_DATA dev, DEVPROPKEY key, uint want)
    {
        SetupDiGetDevicePropertyW(set, ref dev, ref key, out _, null, 0, out int size, 0);
        if (size <= 0 || size > 8192) return null;
        var buf = new byte[size];
        return SetupDiGetDevicePropertyW(set, ref dev, ref key, out uint type, buf, size, out _, 0) && type == want ? buf : null;
    }

    static string? Prop(IntPtr set, ref SP_DEVINFO_DATA dev, DEVPROPKEY key) =>
        Raw(set, ref dev, key, DEVPROP_TYPE_STRING) is byte[] b && Encoding.Unicode.GetString(b).TrimEnd('\0').Trim() is { Length: > 0 } s ? s : null;

    static string[] Texts(IntPtr set, ref SP_DEVINFO_DATA dev, DEVPROPKEY key) =>
        Raw(set, ref dev, key, DEVPROP_TYPE_STRING_LIST) is byte[] b ? Encoding.Unicode.GetString(b).Split('\0', StringSplitOptions.RemoveEmptyEntries) : [];

    /// The date the maker gave the driver, "2026-10-22", or nothing.
    static string DateText(IntPtr set, ref SP_DEVINFO_DATA dev) =>
        FileTimeProp(set, ref dev, DriverDate) is DateTime d ? d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : "";

    static DateTime? FileTimeProp(IntPtr set, ref SP_DEVINFO_DATA dev, DEVPROPKEY key) =>
        Raw(set, ref dev, key, DEVPROP_TYPE_FILETIME) is { Length: 8 } b ? DateTime.FromFileTimeUtc(BitConverter.ToInt64(b, 0)) : null;

    static long? Millis(DateTime? utc) => utc is DateTime d && d.Year > 2000 ? new DateTimeOffset(d).ToUnixTimeMilliseconds() : null;

    /// Device Manager's problem code, or null when the device works.
    static int? ProblemOf(IntPtr set, ref SP_DEVINFO_DATA dev) =>
        Raw(set, ref dev, ProblemCode, DEVPROP_TYPE_UINT32) is { Length: 4 } b && BitConverter.ToInt32(b, 0) is > 0 and int code ? code : null;

    // ----- For --selftest -----

    /// A graphics driver's .inf in size and order: its [Version] first, 300 KB and more of other sections, then its names.
    static string BigInf(string strings) =>
        "; big\r\n[Version]\r\nSignature = \"$Windows NT$\"\r\nProvider = %NVIDIA%\r\nClass = Display\r\nDriverVer = 11/28/2026, 32.0.16.2147\r\n[Manufacturer]\r\n%NVIDIA_A% = NVIDIA_Devices,NTamd64.10.0...22000\r\n[NVIDIA_Devices.NTamd64.10.0...22000]\r\n"
        + string.Concat(Enumerable.Range(0, 6000).Select(i => $"%NVIDIA_DEV.{i:X4}% = Section{i:000}, PCI\\VEN_10DE&DEV_{i:X4} ; a card\r\n")) + strings;

    /// The rules against stand-ins like real .inf files and logs, then a real read of this PC.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        try
        {
            const string inf = "; NVIDIA display driver\r\n[Version]\r\nSignature = \"$Windows NT$\"\r\nProvider  = %NVIDIA%  ; who made it\r\nClass     = Display\r\nDriverVer = 10/22/2026, 32.0.15.6590\r\n[Strings]\r\nNVIDIA = \"NVIDIA\"\r\n";
            var f = ParseInf(inf);
            if (f is not { Version: "32.0.15.6590", Date: "2026-10-22", Provider: "NVIDIA", Class: "Display" }) problems.Add($"an .inf's version section read as {f}");
            if (ParseInf("[Version]\nDriverVer=1/2/2025,1.1.4.43\nProvider=Intel\nClass=Net\n") is not { Date: "2025-01-02", Version: "1.1.4.43" }) problems.Add("an .inf with a one-digit month and day read wrong");
            if (ParseInf("[Version]\nProvider=X\n") != null || ParseInf("[Strings]\nDriverVer=1/1/2025,1.0\n") != null) problems.Add("an .inf with no version read as if it had one");
            const string named = "[Strings]\r\nNVIDIA_DEV.0001 = \"NVIDIA GeForce\"\r\nNVIDIA = \"NVIDIA\"\r\n";
            foreach (var (what, enc, bom) in new[] { ("ANSI", Encoding.Latin1, false), ("UTF-16", Encoding.Unicode, true), ("UTF-16 with no mark", Encoding.Unicode, false) })
            {
                byte[] bytes = (bom ? enc.GetPreamble() : Array.Empty<byte>()).Concat(enc.GetBytes(BigInf(named))).ToArray();
                if (bytes.Length < 300 * 1024) problems.Add("the big .inf for the self-test isn't big");
                if (ReadInf(new MemoryStream(bytes)) is not { Version: "32.0.16.2147", Date: "2026-11-28", Provider: "NVIDIA", Class: "Display" }) problems.Add($"a big {what} .inf with its names at the end read as {ReadInf(new MemoryStream(bytes))}");
            }
            if (ParseInf(BigInf("[Strings.0407]\r\nNVIDIA = \"NVIDIA\"\r\n"))?.Provider != "NVIDIA") problems.Add("an .inf with names in one language only lost its maker");
            if (ParseInf(BigInf("[Strings]\r\nX = \"Y\"\r\n"))?.Provider != "") problems.Add("an .inf that never gives its maker's name let the %token% out");
            if (ParseInf("[Strings]\nV = \"1/2/2025,3.4\"\nMfg = \"A maker\"\n[Version]\nProvider=%mfg%\nDriverVer=%V%\n") is not { Version: "3.4", Provider: "A maker" }) problems.Add("an .inf with its names first read wrong");
            if (Compare("32.0.15.6094", "32.0.15.6590") >= 0 || Compare("10.1", "9.9.9") <= 0 || Compare("1.0", "1.0.0.0") != 0) problems.Add("comparing driver versions is off");
            if (Clean("Intel(R) Ethernet; Controller\r\n(I226-V)", 120) != "Intel R Ethernet Controller I226-V") problems.Add("cleaning a name for the card's line is off");

            Package P(string i, string v, bool used, string orig = "nv_dispi.inf") => new(i, orig, v, "2026-01-01", "NVIDIA", "Display", 1, used);
            var store = new List<Package> { P("oem45.inf", "32.0.15.6590", true), P("oem31.inf", "32.0.15.6094", false), P("oem50.inf", "32.0.15.7000", false), P("oem9.inf", "1.0", false, "printer.inf") };
            if (NotOld("oem31.inf", store) != null) problems.Add("an older version no device uses wasn't counted as old");
            if (NotOld("oem45.inf", store) is not string inUse || !inUse.Contains("A device uses")) problems.Add("a package a device uses was counted as old");
            if (NotOld("oem50.inf", store) == null) problems.Add("a newer version than the one in use was counted as old");
            if (NotOld("oem9.inf", store) == null) problems.Add("a driver no device uses at all was counted as an old version");
            if (NotOld("oem77.inf", store) is not string gone || !gone.Contains("isn't in Windows' driver store")) problems.Add("a package that isn't in the store wasn't said to be missing");

            // NVIDIA's installer over Windows Update's driver: two file names, one card. Another card's driver isn't its older version.
            var twoNames = WithFits([P("oem45.inf", "32.0.16.2147", true), P("oem31.inf", "32.0.16.1088", false, "nv_dispig.inf"), P("oem9.inf", "31.0.15.3623", false, "nv_other.inf")],
                [new Device(@"PCI\VEN_10DE&DEV_2484\1", "NVIDIA GeForce RTX 3070", "Display", "oem45.inf")], (_, i) => i == "oem31.inf");
            if (NotOld("oem31.inf", twoNames) != null) problems.Add("an older driver Windows Update put in under another name wasn't counted as old");
            if (NotOld("oem9.inf", twoNames) == null) problems.Add("another card's driver was counted as an old version");

            string gpu = @"PCI\VEN_10DE&DEV_2783&SUBSYS_51741462&REV_A1\4&2283F625&0&0019";
            // Which driver runs a card is what Windows uses for it, never an app or a file.
            InUseNow U(string dev, string name, string i, string v) => new(new Device(dev, name, "Display", i, v, "2026-10-22", "NVIDIA"), []);
            var own = U(gpu, "NVIDIA GeForce RTX 4070 SUPER", "oem45.inf", "32.0.15.6590");
            var basic = U(gpu, "Carte vid\u00e9o de base Microsoft", "display.inf", "10.0.26100.1");
            var iris = U(@"PCI\VEN_8086&DEV_3E92\3&1", "Intel R UHD Graphics 630", "oem3.inf", "31.0.101.2130");
            if (Graphics([iris, basic, own], "10DE") != own.Device || Graphics([iris], "10DE") != null || Graphics([iris, own], "8086") != iris.Device) problems.Add("finding a graphics chip's own driver is off");
            foreach (var m in new[] { DriverDll.Nvidia, DriverDll.Amd, DriverDll.Intel })
            {
                InUseNow Card(string i) => U($@"PCI\VEN_{m.Pci}&DEV_1234\1", "A card", i, "32.0.15.6590");
                string there = DriverDll.MissingWords(m, [Card("oem45.inf")]), notYet = DriverDll.MissingWords(m, [Card("display.inf")]);
                if (!there.StartsWith($"{m.Who}'s graphics driver is installed (version {(m == DriverDll.Nvidia ? "565.90" : "32.0.15.6590")})", StringComparison.Ordinal)) problems.Add($"with {m.Who}'s driver in use Rig said: {there}");
                if (!notYet.Contains("Windows' own basic", StringComparison.Ordinal)) problems.Add($"with Windows' basic driver on {m.Who}'s card Rig said: {notYet}");
                var stopped = Card("oem45.inf") with { Device = Card("oem45.inf").Device with { Problem = 43 } };
                if (!DriverDll.MissingWords(m, [stopped]).Contains("Windows reports a problem with the card (code 43", StringComparison.Ordinal)) problems.Add($"with {m.Who}'s card stopped Rig said: {DriverDll.MissingWords(m, [stopped])}");
                if (DriverDll.MissingWords(m, []).Contains("no ", StringComparison.Ordinal)) problems.Add($"with nothing read Rig said there's no {m.Who} card or driver");
            }
            var pkgs = new List<Package> { P("oem45.inf", "32.0.15.6590", true) with { Folder = @"C:\Windows\System32\DriverStore\FileRepository\nv_dispi.inf_amd64_9b3f1c3fbb6e3a0d" } };
            var installs = Installs([
                $">>>  [Device Install (DiInstallDevice) - {gpu}]",
                ">>>  Section start 2026/12/09 21:10:05.120",
                "     dvi:      Selected Driver:",
                "     dvi:           Description - NVIDIA GeForce RTX 4070 SUPER",
                @"     dvi:           InfFile     - C:\Windows\System32\DriverStore\FileRepository\nv_dispi.inf_amd64_9b3f1c3fbb6e3a0d\nv_dispi.inf",
                "<<<  Section end 2026/12/09 21:10:40.003",
                "<<<  [Exit status: SUCCESS]",
                $">>>  [Device Install (Hardware initiated) - {gpu}]",
                ">>>  Section start 2026/12/10 08:00:00.000",
                "     dvi:      Selected Driver:",
                "     dvi:           Driver INF     - oem31.inf (C:\\Windows\\System32\\DriverStore\\FileRepository\\nv_dispi.inf_amd64_0000000000000000\\nv_dispi.inf)",
                "     dvi:           Driver Version - 08/27/2026,32.0.15.6094",
                "<<<  [Exit status: FAILURE(0xe0000203)]",
            ], new HashSet<string>([gpu], StringComparer.OrdinalIgnoreCase), pkgs);
            if (installs.Count != 1 || installs[0] is not { Version: "32.0.15.6590", Inf: "oem45.inf" }) problems.Add($"setupapi's device installs read as {string.Join(", ", installs)}");

            // NVIDIA's own installer: the title has the .inf's path, and the card is named inside.
            string hd = @"HDAUDIO\FUNC_01&VEN_10DE&DEV_00A5\5&1";
            var direct = Installs([
                @">>>  [Device Install (DiInstallDriver) - C:\NVIDIA\DisplayDriver\621.47\Display.Driver\nv_dispi.inf]",
                ">>>  Section start 2026/12/02 19:04:11.402",
                $"     ndv: {{Update Device Driver - {gpu}}}",
                "     dvi:                Selected Driver:",
                "     dvi:                     Description - NVIDIA GeForce RTX 4070 SUPER",
                @"     dvi:                     InfFile     - c:\windows\system32\driverstore\filerepository\nv_dispi.inf_amd64_9b3f1c3fbb6e3a0d\nv_dispi.inf",
                "     ndv: {Update Device Driver - exit(0x00000000)}",
                $"     ndv: {{Update Device Driver - {hd}}}",
                "     dvi:                Selected Driver:",
                @"     dvi:                     InfFile     - c:\windows\system32\driverstore\filerepository\nv_dispi.inf_amd64_9b3f1c3fbb6e3a0d\nv_dispi.inf",
                "     ndv: {Update Device Driver - exit(0x00000103)}",
                "<<<  Section end 2026/12/02 19:05:02.118",
                "<<<  [Exit status: SUCCESS]",
            ], new HashSet<string>([gpu, hd], StringComparer.OrdinalIgnoreCase), pkgs);
            if (direct.Count != 1 || direct[0].Device != gpu || direct[0] is not { Version: "32.0.15.6590", Inf: "oem45.inf" }) problems.Add($"an install by the maker's own installer read as {string.Join(", ", direct)}");

            if (SwitchLine("NVIDIA GeForce RTX 4070 SUPER", new Now("", "", "oem45.inf", "32.0.15.6590", "2026-10-22", "NVIDIA"), "oem31.inf", new InfFacts("32.0.15.6094", "2026-08-27", "NVIDIA", "Display"))
                != "NVIDIA GeForce RTX 4070 SUPER: driver 32.0.15.6590 (2026-10-22, oem45.inf, NVIDIA); oem31.inf is 32.0.15.6094 (2026-08-27, NVIDIA)") problems.Add("a driver switch's line isn't the one drivers.ts reads");

            const string svc = @"\SystemRoot\System32\DriverStore\FileRepository\nv_dispi.inf_amd64_9b3f1c3fbb6e3a0d\Display.NvContainer\NVDisplay.Container.exe -s NVDisplay.ContainerLocalSystem";
            if (Sentinels.DriverStoreNeutral(svc) != Sentinels.DriverStoreNeutral(svc.Replace("9b3f1c3fbb6e3a0d", "0123456789abcdef"))) problems.Add("a driver service moving to another version's store folder reads as a change");
            if (Sentinels.DriverStoreNeutral(svc) == Sentinels.DriverStoreNeutral(svc.Replace("nv_dispi.inf", "evil.inf"))
                || Sentinels.DriverStoreNeutral(svc) == Sentinels.DriverStoreNeutral(@"C:\Users\Public\NVDisplay.Container.exe")
                || Sentinels.DriverStoreNeutral(@"C:\Tools\FileRepository\x.inf_amd64_9b3f1c3fbb6e3a0d\a.exe").Contains('*')) problems.Add("a driver service moving to another package or out of the store doesn't read as a change");
            problems.AddRange(DriverVersionStep.SelfChecks());
            problems.AddRange(DriverCleanupStep.SelfChecks());

            var started = Stopwatch.StartNew();
            var read = Packages();
            var present = Present();
            History(present, read);
            if (present.Any(d => d.Version.Length == 0)) problems.Add("a device with a maker's driver has no driver version");
            if (read.Any(p => Token.IsMatch(p.Provider) || Token.IsMatch(p.Class))) problems.Add("a package's maker or class is still a %token%");
            var all = Using();
            if (all.All(u => u.Ids.Length == 0)) problems.Add("no device gave its hardware ids");
            if (all.All(u => u.Device.Installed == null)) problems.Add("no device gave the date its driver was installed");
            if (all.Any(u => u.Device.Installed > DateTimeOffset.UtcNow.AddDays(1).ToUnixTimeMilliseconds())) problems.Add("a device's install date is in the future");
            if (started.ElapsedMilliseconds > 20_000) problems.Add($"the drivers read took {started.ElapsedMilliseconds} ms");
            if (present.Any(d => !InfName.IsMatch(d.Inf)) || read.Any(p => !InfName.IsMatch(p.Inf))) problems.Add("the drivers read kept a package that isn't a store name");
        }
        catch (Exception e) { problems.Add($"drivers self-test hit a problem: {e.Message}"); }
        return problems;
    }

    /// The line a switch's Preview gives: the device, the package it uses, and the one the op names. parseSwitchLine in drivers.ts reads it.
    public static string SwitchLine(string device, Now now, string inf, InfFacts? to) =>
        $"{Clean(device, 120)}: driver {now.Version} ({now.Date}, {now.Inf}, {Clean(now.Provider, 60)})" + (to == null ? "" : $"; {inf} is {to.Version} ({to.Date}, {Clean(to.Provider, 60)})");

    /// What one store package says about itself, or null when it isn't there.
    public static InfFacts? Facts(string inf) => StoreLocation(Published(inf)) is string stored ? ReadInf(stored) : null;
}

/// Switches one device to a driver package already in the driver store: the native op `driverVersion`.
sealed class DriverVersionStep : INativeStep
{
    public const string OpName = "driverVersion";
    public const string Why = "Uses a driver Windows already has. Rig notes the one in use now, and Undo switches back to it.";
    public string Name => OpName;
    public bool Admin => true;

    /// Classes whose driver Windows needs to start, or that update a part's firmware. switchable in drivers.ts holds the same list.
    static readonly HashSet<string> Never = new(StringComparer.OrdinalIgnoreCase) { "SCSIAdapter", "HDC", "System", "Processor", "Computer", "DiskDrive", "Volume", "VolumeSnapshot", "Firmware", "SecurityDevices" };

    /// Devices whose switch Windows said needs a restart to finish, so a read that still shows the old one isn't a failure.
    static readonly HashSet<string> Restarting = new(StringComparer.OrdinalIgnoreCase);

    static string Text(JsonObject op, string key) => op[key] is JsonValue v && v.TryGetValue(out string? s) ? s : "";

    /// The op as Rig keeps it, checked only for its shape. Check reads the device on top of this.
    public static JsonObject Shape(JsonObject op)
    {
        string device = Text(op, "device").Trim(), inf = Text(op, "inf").Trim().ToLowerInvariant();
        if (!Drivers.DeviceId.IsMatch(device)) throw new RigException("device must be the device's instance id, as Windows lists it.");
        if (!Drivers.InfName.IsMatch(inf)) throw new RigException("inf must be the driver package's published name in the driver store, like oem31.inf.");
        return new JsonObject { ["name"] = OpName, ["device"] = device, ["inf"] = inf };
    }

    public NativeCheck Check(JsonObject op)
    {
        var kept = Shape(op);
        string device = Text(kept, "device"), inf = Text(kept, "inf");
        var now = Drivers.Of(device) ?? throw new RigException("Windows doesn't show this device now. Check it's plugged in, then look again.");
        if (Never.Contains(now.Class)) throw new RigException(now.Class.Equals("Firmware", StringComparison.OrdinalIgnoreCase)
            ? "This driver updates a part's firmware, so Rig never switches it."
            : "Windows needs this device's driver to start, so Rig never switches it. Device Manager can.");
        if (Drivers.Present().Count(d => d.Inf == now.Inf) > 1) throw new RigException("Other devices share this driver, so Rig leaves switching it to Device Manager.");
        if (Drivers.StoreLocation(Drivers.Published(inf)) == null) throw new RigException($"{inf} isn't in Windows' driver store now.");
        if (!Drivers.Fits(device, inf)) throw new RigException($"Windows doesn't list {inf} as a driver for {now.Name}.");
        return new NativeCheck(kept, 2, [Why], []);
    }

    public string Preview(JsonObject op)
    {
        string device = Text(op, "device"), inf = Text(op, "inf");
        var now = Drivers.Of(device) ?? throw new RigException("Windows doesn't show this device now. Check it's plugged in, then look again.");
        return Drivers.SwitchLine(now.Name, now, inf, Drivers.Facts(inf));
    }

    public JsonObject Apply(JsonObject op)
    {
        string device = Text(op, "device"), inf = Text(op, "inf");
        var was = Drivers.Of(device)?.Inf ?? throw new RigException("Windows doesn't show this device now. Check it's plugged in, then look again.");
        if (was == inf) throw new RigException($"The device already uses {inf}, so nothing changed.");
        bool restart = Drivers.Install(device, inf);
        lock (Restarting) { if (restart) Restarting.Add(device); else Restarting.Remove(device); }
        return new JsonObject { ["inf"] = was, ["restart"] = restart };
    }

    public string? Verify(JsonObject op)
    {
        string device = Text(op, "device"), inf = Text(op, "inf");
        string? now = Drivers.Of(device)?.Inf;
        if (now == inf) return null;
        lock (Restarting) { if (Restarting.Contains(device)) return null; }
        return $"Windows still shows {now ?? "no driver"} for the device.";
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        string device = Text(op, "device"), was = back["inf"] is JsonValue v && v.TryGetValue(out string? s) ? s : "";
        if (!Drivers.InfName.IsMatch(was)) throw new RigException("Rig has no record of the driver it used before, so it can't switch back.");
        if (Drivers.StoreLocation(Drivers.Published(was)) == null) throw new RigException($"{was} isn't in Windows' driver store any more, so Rig can't switch back to it.");
        bool restart = Drivers.Install(device, was);
        lock (Restarting) { if (restart) Restarting.Add(device); else Restarting.Remove(device); }
    }

    /// For --selftest: only the device and the package are kept, anything else in their place is refused, and a device
    /// that isn't there is refused in plain words.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        string gpu = @"PCI\VEN_10DE&DEV_2783\4&1";
        var kept = Shape(new JsonObject { ["name"] = OpName, ["device"] = gpu, ["inf"] = "OEM31.INF", ["force"] = true });
        if (kept.Count != 3 || kept["force"] != null || Text(kept, "inf") != "oem31.inf") problems.Add("driverVersion kept more than the device and the package");
        foreach (var (d, i) in new[] { (gpu, @"C:\Drivers\nv_dispi.inf"), (gpu, "nv_dispi.inf"), (gpu, "oem31.inf /force"), ("PCI\\VEN;x", "oem31.inf"), ("", "oem31.inf") })
        {
            try { Shape(new JsonObject { ["name"] = OpName, ["device"] = d, ["inf"] = i }); problems.Add($"driverVersion took device '{d}' and inf '{i}'"); }
            catch (RigException) { }
        }
        try { new DriverVersionStep().Check(new JsonObject { ["name"] = OpName, ["device"] = @"ROOT\RIGSELFTEST\0000", ["inf"] = "oem99999.inf" }); problems.Add("driverVersion took a device that isn't there"); }
        catch (RigException e) { if (!e.Message.StartsWith("Windows doesn't show this device", StringComparison.Ordinal)) problems.Add($"driverVersion's missing device said: {e.Message}"); }
        try { new DriverVersionStep().Undo(kept, []); problems.Add("driverVersion's undo ran with no record of the driver before"); } catch (RigException) { }
        return problems;
    }
}

/// Removes old driver packages no device uses: the native op `driverCleanup`.
sealed class DriverCleanupStep : INativeStep
{
    public const string OpName = "driverCleanup";
    public const string KeepWhy = "Rig keeps a copy of each in its own folder first, so Undo can add them back. The copy takes the same space until you remove it.";
    public const string GoneWhy = "Removed drivers can't come back unless you download them again from the maker.";
    public string Name => OpName;
    public bool Admin => true;

    /// Where the copies go: a folder only admins can change, like Rig's command store beside it.
    public static string Copies => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Rig", "Old drivers");

    /// The op as Rig keeps it, checked only for its shape: the names sorted by number, no repeats, and whether a copy is kept.
    public static JsonObject Shape(JsonObject op)
    {
        if (op["infs"] is not JsonArray list) throw new RigException("infs must list 1 to 30 driver packages by their published names, like oem31.inf.");
        var infs = list.Select(n => n is JsonValue v && v.TryGetValue(out string? s) ? s.Trim().ToLowerInvariant() : "").Distinct().ToList();
        if (infs.Count == 0 || infs.Count > 30 || infs.Any(i => !Drivers.InfName.IsMatch(i))) throw new RigException("infs must list 1 to 30 driver packages by their published names, like oem31.inf.");
        if (op["keep"] is not JsonValue k || !k.TryGetValue(out bool keep)) throw new RigException("keep must say whether Rig keeps a copy for undo.");
        infs.Sort((a, b) => int.Parse(a[3..^4], CultureInfo.InvariantCulture).CompareTo(int.Parse(b[3..^4], CultureInfo.InvariantCulture)));
        return new JsonObject { ["name"] = OpName, ["infs"] = new JsonArray(infs.Select(i => (JsonNode)i).ToArray()), ["keep"] = keep };
    }

    static List<string> Infs(JsonObject op) => (op["infs"] as JsonArray ?? []).Select(n => n?.ToString() ?? "").ToList();
    static bool Keep(JsonObject op) => op["keep"] is JsonValue v && v.TryGetValue(out bool b) && b;

    public NativeCheck Check(JsonObject op)
    {
        var kept = Shape(op);
        var store = Drivers.Packages();
        foreach (string inf in Infs(kept))
            if (Drivers.NotOld(inf, store) is string why) throw new RigException(why);
        bool keep = Keep(kept);
        return new NativeCheck(kept, keep ? 2 : 3, [keep ? KeepWhy : GoneWhy], []);
    }

    /// Before an undo the packages are gone from the store, so only the op's shape is checked again.
    public NativeCheck Recheck(JsonObject op, JsonObject held)
    {
        var kept = Shape(op);
        bool keep = Keep(kept);
        return new NativeCheck(kept, keep ? 2 : 3, [keep ? KeepWhy : GoneWhy], []);
    }

    /// "oem19.inf: nv_dispi.inf 32.0.15.5612, 1352000000 bytes; oem8.inf: gone". parseCleanupLine in drivers.ts reads it.
    public string Preview(JsonObject op)
    {
        var store = Drivers.Packages();
        return string.Join("; ", Infs(op).Select(inf => store.FirstOrDefault(p => p.Inf == inf) is Drivers.Package p ? $"{inf}: {p.Original} {p.Version}, {p.Bytes} bytes" : $"{inf}: gone"));
    }

    public JsonObject Apply(JsonObject op)
    {
        bool keep = Keep(op);
        var store = Drivers.Packages();
        var copies = new JsonArray();
        if (keep)
        {
            CommandStore.Secure(Copies);
            foreach (string inf in Infs(op))
            {
                var p = store.FirstOrDefault(x => x.Inf == inf) ?? throw new RigException($"{inf} isn't in Windows' driver store now.");
                string to = Path.Combine(Copies, Path.GetFileName(p.Folder));
                if (Directory.Exists(to)) Directory.Delete(to, recursive: true);
                CopyTree(p.Folder, to);
                copies.Add(new JsonObject { ["inf"] = inf, ["copy"] = Path.Combine(to, p.Original) });
            }
        }
        var removed = new JsonArray();
        var refused = new List<string>();
        foreach (string inf in Infs(op))
        {
            if (Drivers.SetupUninstallOEMInfW(inf, 0, IntPtr.Zero)) removed.Add(inf);
            else refused.Add($"{inf} ({Drivers.Win32Words(Marshal.GetLastWin32Error()).TrimEnd('.')})");
        }
        if (removed.Count == 0) throw new RigException($"Windows didn't remove any of them: {string.Join(", ", refused)}.");
        return new JsonObject { ["keep"] = keep, ["copies"] = copies, ["removed"] = removed };
    }

    public string? Verify(JsonObject op)
    {
        var left = Infs(op).Where(inf => Drivers.StoreLocation(Drivers.Published(inf)) != null).ToList();
        return left.Count == 0 ? null : $"Windows kept {string.Join(", ", left)}.";
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        if (!Keep(op) || back["copies"] is not JsonArray copies || copies.Count == 0) throw new RigException(GoneWhy);
        if (!AdminFile.TrustedTree(Copies)) throw new RigException("Someone other than an admin changed Rig's copies of the old drivers, so Rig won't add them back.");
        var failed = new List<string>();
        foreach (var c in copies.OfType<JsonObject>())
        {
            string path = c["copy"]?.ToString() ?? "";
            if (!path.StartsWith(Copies + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !File.Exists(path)) { failed.Add(c["inf"]?.ToString() ?? "a package"); continue; }
            // Adds the package to the store again only; Windows checks its signature, and no device is switched to it.
            if (!Drivers.SetupCopyOEMInfW(path, null, 1, 0, null, 0, out _, IntPtr.Zero)) { failed.Add($"{c["inf"]} ({Drivers.Win32Words(Marshal.GetLastWin32Error()).TrimEnd('.')})"); continue; }
            try { Directory.Delete(Path.GetDirectoryName(path)!, recursive: true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        if (failed.Count > 0) throw new RigException($"Rig couldn't add these back: {string.Join(", ", failed)}.");
    }

    static void CopyTree(string from, string to)
    {
        Directory.CreateDirectory(to);
        foreach (string f in Directory.EnumerateFiles(from)) File.Copy(f, Path.Combine(to, Path.GetFileName(f)));
        foreach (string d in Directory.EnumerateDirectories(from))
        {
            if (File.GetAttributes(d).HasFlag(FileAttributes.ReparsePoint)) continue;
            CopyTree(d, Path.Combine(to, Path.GetFileName(d)));
        }
    }

    /// For --selftest: the names come back sorted with no repeats, a pattern or a path is refused, keep must be said, the
    /// tiers match drivers.ts, and an undo with no copy refuses.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var kept = Shape(new JsonObject { ["name"] = OpName, ["infs"] = new JsonArray("oem31.inf", "OEM19.inf", "oem19.inf"), ["keep"] = true, ["force"] = true });
        if (kept.Count != 3 || string.Join(",", Infs(kept)) != "oem19.inf,oem31.inf" || !Keep(kept)) problems.Add($"driverCleanup kept {kept.ToJsonString()}");
        foreach (var bad in new[] { new JsonObject { ["infs"] = new JsonArray("oem*.inf"), ["keep"] = true }, new JsonObject { ["infs"] = new JsonArray(@"C:\Windows\INF\oem1.inf"), ["keep"] = true }, new JsonObject { ["infs"] = new JsonArray("oem1.inf") }, new JsonObject { ["infs"] = new JsonArray(), ["keep"] = false } })
        {
            try { Shape(bad); problems.Add($"driverCleanup took {bad.ToJsonString()}"); } catch (RigException) { }
        }
        var step = new DriverCleanupStep();
        if (step.Recheck(kept, []).Tier != 2) problems.Add("driverCleanup with a copy isn't tier 2");
        var gone = Shape(new JsonObject { ["infs"] = new JsonArray("oem19.inf"), ["keep"] = false });
        if (step.Recheck(gone, []).Tier != 3) problems.Add("driverCleanup without a copy isn't tier 3");
        try { step.Undo(gone, []); problems.Add("driverCleanup's undo ran with no copy kept"); } catch (RigException) { }
        try { step.Check(new JsonObject { ["infs"] = new JsonArray("oem99999.inf"), ["keep"] = true }); problems.Add("driverCleanup took a package that isn't in the store"); }
        catch (RigException e) { if (!e.Message.Contains("isn't in Windows' driver store", StringComparison.Ordinal)) problems.Add($"driverCleanup's missing package said: {e.Message}"); }
        return problems;
    }
}
