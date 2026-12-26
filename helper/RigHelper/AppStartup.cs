// What starts with Windows, with what Task Manager's Startup apps shows for each (StartupEntry in
// packages/core/src/appMore.ts): who made it, whether it's on and when it was turned off, the command, whether it runs now,
// and what it cost the last time Windows started, as Windows itself measured it. Read-only. The names are the ones the
// startup switch goes by (Facts.StartupEntries, Actions.cs); a Store app's task and what runs once at the next sign-in are
// listed too, and the switch doesn't know those.

using System.Globalization;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using Microsoft.Win32;

namespace Rig.Helper;

public sealed record StartupDto(string Name, string? Title, string? Publisher, bool Enabled, string Scope, string? Impact, double? CpuMs, double? DiskKB, string? Command, string? Path, string From, long? OffAt, bool? Running, string? Icon);

public static class AppStartup
{
    const string FromRegistry = "Registry", FromOnce = "Registry, next sign-in only", FromFolder = "Startup folder", FromStore = "Store app";

    /// `owner` is the SID of the person behind the Rig app: Windows measures each account's start apart.
    public static List<StartupDto> Read(string? owner)
    {
        var cost = Measured(owner ?? Person.Mine());
        var table = ProcTable.Read();
        var running = ProcTable.About(table).Values.Select(a => a.Is.Path).OfType<string>().ToHashSet(StringComparer.OrdinalIgnoreCase);
        var list = new List<StartupDto>();
        foreach (var e in Facts.StartupEntries())
        {
            bool folder = e.ApprovedKey == "StartupFolder";
            var (command, path) = folder ? Link(e.App.Command) : (e.App.Command, Program(e.App.Command));
            list.Add(Make(e.App.Name, null, null, e.App.Enabled, e.App.Scope, command, path, folder ? FromFolder : FromRegistry, e.App.Enabled ? null : OffAt(e), cost, running));
        }
        foreach (var (name, command, scope) in Once())
            // One of these has a name of its own only until it has run, and may share it with a lasting one.
            if (list.All(x => !x.Name.Equals(name, StringComparison.OrdinalIgnoreCase))) list.Add(Make(name, null, null, true, scope, command, Program(command), FromOnce, null, cost, running));
        foreach (var t in StoreTasks())
            list.Add(Make(t.Name, t.Title, t.Publisher, t.Enabled, "user", null, t.Path, FromStore, t.OffAt, cost, running));
        return list;
    }

    static StartupDto Make(string name, string? title, string? publisher, bool enabled, string scope, string? command, string? path, string from, long? offAt, Dictionary<string, (double CpuMs, double DiskKB)> cost, HashSet<string> running)
    {
        bool there = path != null && File.Exists(path);
        var (description, company) = there ? ProcTable.File(path!) : (null, null);
        // A script's or a library's host says what the host is, not what it's here to run.
        bool host = path != null && Regex.IsMatch(Path.GetFileName(path), @"^(rundll32|regsvr32|cmd|powershell|pwsh|wscript|cscript|mshta|conhost|msiexec|explorer|svchost)\.exe$", RegexOptions.IgnoreCase);
        (double CpuMs, double DiskKB)? used = enabled && path != null && !host && cost.TryGetValue(path, out var c) ? c : null;
        return new StartupDto(name, title ?? (host ? null : description), publisher ?? company, enabled, scope, !enabled ? "None" : used is { } u ? Impact(u.CpuMs, u.DiskKB) : null,
            used is { } a ? Math.Round(a.CpuMs) : null, used is { } b ? Math.Round(b.DiskKB) : null, string.IsNullOrWhiteSpace(command) ? null : command, path, from, offAt,
            path != null && !host ? running.Contains(path) : null, there ? Icons.Of(path!) : null);
    }

    /// Task Manager's own lines: over a second of processor or 3 MB of the drive is high, from 300 ms or 300 KB is medium.
    internal static string Impact(double cpuMs, double diskKB) => cpuMs > 1000 || diskKB > 3 * 1024 ? "High" : cpuMs >= 300 || diskKB >= 300 ? "Medium" : "Low";

    /// When it was turned off, from the time Task Manager keeps beside the switch.
    static long? OffAt(StartupEntry e)
    {
        try
        {
            using var k = e.Hive.OpenSubKey(Facts.Approved + e.ApprovedKey);
            return TurnedOff(k?.GetValue(e.ValueName) as byte[]);
        }
        catch (Exception x) when (x is System.Security.SecurityException or UnauthorizedAccessException or IOException) { return null; }
    }
    static long? TurnedOff(byte[]? value) => value is { Length: >= 12 } && (value[0] & 1) != 0 && BitConverter.ToInt64(value, 4) is > 116_444_736_000_000_000 and < 2_650_467_743_990_000_000 and var at ? DateTimeOffset.FromFileTime(at).ToUnixTimeMilliseconds() : null;

    /// What runs once, at the next sign-in, and is gone from the list then.
    static IEnumerable<(string Name, string Command, string Scope)> Once()
    {
        foreach (var (hive, path, scope) in new[] { (Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\RunOnce", "user"), (Registry.LocalMachine, @"Software\Microsoft\Windows\CurrentVersion\RunOnce", "machine"), (Registry.LocalMachine, @"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\RunOnce", "machine") })
        {
            using var k = Open(hive, path);
            foreach (string name in k?.GetValueNames() ?? [])
                if (name.Length > 0 && k!.GetValue(name)?.ToString() is { Length: > 0 } command) yield return (name, command, scope);
        }
    }

    static RegistryKey? Open(RegistryKey hive, string path)
    {
        try { return hive.OpenSubKey(path); }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { return null; }
    }

    /// The program in a startup command, also when it's named without its folder.
    static string? Program(string command)
    {
        if (AppServices.Exe(command) is string path) return path;
        string name = Environment.ExpandEnvironmentVariables(command.Trim()).Split(command.TrimStart().StartsWith('"') ? '"' : ' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "";
        if (name.Length == 0 || name.IndexOfAny(['\\', '/', ':', '*', '?', '"', '<', '>', '|']) >= 0) return null;
        if (Path.GetExtension(name).Length == 0) name += ".exe";
        return new[] { Environment.SystemDirectory, Environment.GetFolderPath(Environment.SpecialFolder.Windows) }.Select(f => Path.Combine(f, name)).FirstOrDefault(File.Exists);
    }

    /// Where a shortcut in the Startup folder leads, as Windows itself reads it, and the command that makes. Anything else
    /// in there is its own program.
    static (string? Command, string? Path) Link(string file)
    {
        if (!file.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase)) return (file, file);
        object? link = null;
        try
        {
            link = Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("00021401-0000-0000-C000-000000000046"))!)!;
            ((IPersistFile)link).Load(file, 0);
            var at = (IShellLinkW)link;
            StringBuilder path = new(1024), args = new(2048);
            at.GetPath(path, path.Capacity, IntPtr.Zero, 0);
            at.GetArguments(args, args.Capacity);
            string to = Environment.ExpandEnvironmentVariables(path.ToString());
            return to.Length == 0 ? (file, null) : (args.Length > 0 ? $"\"{to}\" {args}" : to, to);
        }
        catch (Exception e) when (e is COMException or IOException or InvalidCastException or UnauthorizedAccessException) { return (file, null); }
        finally { if (link != null) Marshal.ReleaseComObject(link); }
    }

    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellLinkW
    {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int max, IntPtr found, uint flags);
        void GetIDList(out IntPtr ids);
        void SetIDList(IntPtr ids);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder name, int max);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string name);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder dir, int max);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string dir);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder args, int max);
    }

    // ----- Store apps -----

    sealed record StoreTask(string Name, string? Title, string? Publisher, bool Enabled, string? Path, long? OffAt);
    const string Model = @"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel";

    /// The startup tasks of the person's Store apps. Windows keeps each one's switch under its app, and the app's manifest
    /// says what it starts.
    static List<StoreTask> StoreTasks()
    {
        var list = new List<StoreTask>();
        using var data = Open(Registry.CurrentUser, Model + @"\SystemAppData");
        using var packages = Open(Registry.CurrentUser, Model + @"\Repository\Packages");
        if (data == null || packages == null) return list;
        // "Name_1.2.3.0_x64__hash" belongs to the family "Name_hash".
        var full = packages.GetSubKeyNames().Select(n => (Full: n, Parts: n.Split('_'))).Where(p => p.Parts.Length == 5).GroupBy(p => $"{p.Parts[0]}_{p.Parts[4]}", StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.Select(p => p.Full).ToList(), StringComparer.OrdinalIgnoreCase);
        foreach (string family in data.GetSubKeyNames())
        {
            if (!full.TryGetValue(family, out var named)) continue;
            using var app = Open(data, family);
            foreach (string id in app?.GetSubKeyNames() ?? [])
            {
                using var task = Open(app!, id);
                if (task?.GetValue("State") is not int state || state is < 0 or > 4) continue;
                foreach (string package in named)
                {
                    using var k = Open(packages, package);
                    if (k?.GetValue("PackageRootFolder") is not string root || Manifest(root, id) is not var (file, title, publisher)) continue;
                    // 2 and 4 are on, by the person or by an organization; 0, 1 and 3 are off.
                    bool on = state is 2 or 4;
                    long secs = task.GetValue("LastDisabledTime") switch { int i => (uint)i, long l => l, _ => 0 };
                    long? off = !on && secs is > 1_300_000_000 and < 4_000_000_000 ? secs * 1000 : null;
                    list.Add(new($"{family}!{id}", Said(title, package) ?? Said(k.GetValue("DisplayName") as string, package) ?? family.Split('_')[0], Said(publisher, package), on, file, off));
                    break;
                }
            }
        }
        return list;
    }

    /// A Store app's own name, by its package or its family. Null when it isn't here any more.
    public static string? StoreName(string package)
    {
        using var packages = Open(Registry.CurrentUser, Model + @"\Repository\Packages");
        var parts = package.Split('_');
        string? full = packages?.GetSubKeyNames().FirstOrDefault(n => n.StartsWith(parts[0] + "_", StringComparison.OrdinalIgnoreCase) && n.EndsWith("_" + parts[^1], StringComparison.OrdinalIgnoreCase));
        if (full == null) return null;
        using var k = Open(packages!, full);
        return Said(k?.GetValue("DisplayName") as string, full);
    }

    /// The program a package's startup task starts, and the names it gives itself. Null when it has no such task.
    static (string? File, string? Title, string? Publisher)? Manifest(string root, string task)
    {
        try
        {
            using var r = XmlReader.Create(Path.Combine(root, "AppxManifest.xml"), new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null });
            var doc = XDocument.Load(r);
            var at = doc.Descendants().FirstOrDefault(e => e.Name.LocalName == "StartupTask" && string.Equals((string?)e.Attribute("TaskId"), task, StringComparison.OrdinalIgnoreCase));
            if (at == null) return null;
            string? exe = (string?)at.Parent?.Attribute("Executable") ?? (string?)at.Ancestors().FirstOrDefault(e => e.Name.LocalName == "Application")?.Attribute("Executable");
            string? file = exe != null ? Path.GetFullPath(Path.Combine(root, exe)) : null;
            return (file != null && file.StartsWith(root, StringComparison.OrdinalIgnoreCase) ? file : null, (string?)at.Attribute("DisplayName"), doc.Descendants().FirstOrDefault(e => e.Name.LocalName == "PublisherDisplayName")?.Value);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or XmlException or ArgumentException) { return null; }
    }

    /// A Store app's text: plain, or a name to look up in the app's own words ("ms-resource:AppName").
    static string? Said(string? text, string package)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        if (!text.StartsWith("ms-resource:", StringComparison.OrdinalIgnoreCase) && !text.StartsWith("@{", StringComparison.Ordinal)) return text.Trim();
        string name = package.Split('_')[0], rest = text.StartsWith("ms-resource:", StringComparison.OrdinalIgnoreCase) ? text[12..].TrimStart('/') : "";
        var tries = text.StartsWith("@{", StringComparison.Ordinal) ? [text] : text.StartsWith("ms-resource://", StringComparison.OrdinalIgnoreCase) ? new[] { $"@{{{package}?{text}}}" } : [$"@{{{package}?ms-resource://{name}/resources/{rest}}}", $"@{{{package}?ms-resource://{name}/{rest}}}"];
        foreach (string source in tries)
        {
            var sb = new StringBuilder(512);
            if (SHLoadIndirectString(source, sb, sb.Capacity, IntPtr.Zero) == 0 && sb.Length > 0) return sb.ToString().Trim();
        }
        return null;
    }
    [DllImport("shlwapi.dll", CharSet = CharSet.Unicode)] static extern int SHLoadIndirectString(string source, StringBuilder text, int size, IntPtr reserved);

    // ----- What each cost at the last start -----

    /// Each program's processor time and drive use over the last sign-in, by its path, from the newest of the files Windows
    /// keeps for this account. Empty without admin rights, and on a PC that hasn't measured one.
    static Dictionary<string, (double, double)> Measured(string sid)
    {
        string folder = Path.Combine(Environment.SystemDirectory, @"WDI\LogFiles\StartupInfo");
        try
        {
            var newest = new DirectoryInfo(folder).EnumerateFiles($"{sid}_StartupInfo*.xml").OrderByDescending(f => f.LastWriteTimeUtc).FirstOrDefault();
            if (newest == null || newest.Length > 16 << 20) return [];
            using var f = new FileStream(newest.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            return Measured(f);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or XmlException) { return []; }
    }

    static Dictionary<string, (double, double)> Measured(Stream xml)
    {
        // Windows writes these in UTF-16, with or without a mark that says so.
        using var text = new StreamReader(xml, Encoding.Unicode, detectEncodingFromByteOrderMarks: true);
        using var r = XmlReader.Create(text, new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null });
        var all = new Dictionary<string, (double, double)>(StringComparer.OrdinalIgnoreCase);
        foreach (var p in XDocument.Load(r).Descendants().Where(e => e.Name.LocalName == "Process"))
        {
            if ((string?)p.Attribute("Name") is not { Length: > 0 } name) continue;
            double Of(string what, Func<string, double> per) => p.Elements().FirstOrDefault(e => e.Name.LocalName == what) is { } e && double.TryParse(e.Value.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out double v) ? v * per(((string?)e.Attribute("Units") ?? "").ToLowerInvariant()) : 0;
            double cpu = Of("CpuUsage", u => u switch { "ms" => 1, "s" => 1000, _ => 1 / 1000.0 }), disk = Of("DiskUsage", u => u switch { "kb" => 1, "mb" => 1024, _ => 1 / 1024.0 });
            var was = all.GetValueOrDefault(name);
            all[name] = (was.Item1 + cpu, was.Item2 + disk);
        }
        return all;
    }

    public static IEnumerable<string> SelfChecks()
    {
        const string xml = """
            <StartupData><Process Name="C:\Apps\Big\big.exe" PID="4120" StartedInTraceSec="9.1"><StartTime>2026/11/18:08:01:02.1</StartTime><CommandLine><![CDATA["C:\Apps\Big\big.exe" --tray]]></CommandLine><DiskUsage Units="bytes">4194304</DiskUsage><CpuUsage Units="us">420000</CpuUsage></Process>
            <Process Name="C:\Apps\Big\big.exe" PID="4400"><DiskUsage Units="bytes">1048576</DiskUsage><CpuUsage Units="us">80000</CpuUsage></Process></StartupData>
            """;
        var read = Measured(new MemoryStream(Encoding.Unicode.GetBytes(xml)));
        if (read.Count != 1 || read[@"c:\apps\big\BIG.exe"] != (500, 5120)) yield return $"what a startup app cost reads as {string.Join("; ", read)}";
        if (Impact(1001, 0) != "High" || Impact(0, 3073) != "High" || Impact(1000, 100) != "Medium" || Impact(10, 300) != "Medium" || Impact(299, 299) != "Low") yield return "a startup app's impact is off";
        var at = new DateTime(2026, 11, 18, 8, 0, 0, DateTimeKind.Utc);
        if (TurnedOff([3, 0, 0, 0, .. BitConverter.GetBytes(at.ToFileTimeUtc())]) != new DateTimeOffset(at).ToUnixTimeMilliseconds() || TurnedOff([2, 0, 0, 0, .. BitConverter.GetBytes(at.ToFileTimeUtc())]) != null || TurnedOff([3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) != null || TurnedOff(null) != null) yield return "when a startup app was turned off reads wrong";
        if (Program("notepad")?.EndsWith(@"\notepad.exe", StringComparison.OrdinalIgnoreCase) != true || Program("no such program at all") != null) yield return "a startup command's program reads wrong";

        // A shortcut and a Run value of the test's own, off since a moment ago, read back and taken away again.
        const string run = @"Software\Microsoft\Windows\CurrentVersion\Run", once = run + "Once", mine = "RigSelftestStartup", mineOnce = "RigSelftestOnce";
        string cmd = Path.Combine(Environment.SystemDirectory, "PING.EXE");
        using var runs = Registry.CurrentUser.CreateSubKey(run);
        using var onces = Registry.CurrentUser.CreateSubKey(once);
        using var approved = Registry.CurrentUser.CreateSubKey(Facts.Approved + "Run");
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        try
        {
            runs.SetValue(mine, $"\"{cmd}\" -n 1 127.0.0.1");
            onces.SetValue(mineOnce, $"{cmd} -n 1 127.0.0.1");
            approved.SetValue(mine, (byte[])[3, 0, 0, 0, .. BitConverter.GetBytes(DateTime.UtcNow.ToFileTimeUtc())], RegistryValueKind.Binary);
            var clock = System.Diagnostics.Stopwatch.StartNew();
            var all = Read(null);
            Running.Note["startup"] = $"{all.Count(a => a.From == FromRegistry)} in the registry, {all.Count(a => a.From == FromFolder)} in folders, {all.Count(a => a.From == FromStore)} of Store apps, {Measured(Person.Mine()).Count} programs measured at the last start, in {clock.ElapsedMilliseconds} ms";
            if (all.FirstOrDefault(a => a.Name == mine) is not { Enabled: false, Impact: "None", Scope: "user", From: FromRegistry, Running: false, Publisher: { } by, OffAt: long off } one || !by.StartsWith("Microsoft", StringComparison.Ordinal) || Math.Abs(off - now) > 60_000 || !string.Equals(one.Path, cmd, StringComparison.OrdinalIgnoreCase)) yield return $"a startup app turned off reads as {(all.FirstOrDefault(a => a.Name == mine) is { } off1 ? off1 with { Icon = null } : null)}";
            if (all.FirstOrDefault(a => a.Name == mineOnce) is not { Enabled: true, From: FromOnce, OffAt: null }) yield return "what runs once at the next sign-in isn't listed";
            foreach (var e in Facts.StartupEntries()) if (all.Count(a => a.Name == e.App.Name && a.Enabled == e.App.Enabled) != 1) yield return $"{e.App.Name} isn't listed the way the startup switch knows it";
            string? link = Directory.EnumerateFiles(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), "*.lnk", new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true }).FirstOrDefault(f => Link(f).Path is string p && File.Exists(p));
            if (link == null) yield return "no shortcut on the Start menu leads to a program";
        }
        finally
        {
            runs.DeleteValue(mine, false);
            onces.DeleteValue(mineOnce, false);
            approved.DeleteValue(mine, false);
        }
    }
}
