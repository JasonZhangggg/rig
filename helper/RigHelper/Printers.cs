// Printers for My PC's Devices tab (packages/core/src/printers.ts): the read, and the two native ops.
//
// Read      Win32_Printer and Win32_PrintJob: each printer's state, what it reports (paper, ink, a jam), its port, its
//           queue and which jobs are stuck; whether Windows picks the default printer itself (LegacyDefaultPrinterMode
//           in the person's own settings) and whether the print service runs. Only reads.
// printer   as the person, in the worker (PrinterStep):
//             default   SetDefaultPrinter, and LegacyDefaultPrinterMode 1 so Windows doesn't change it back at the next
//                       print. Apply returns both as they were; Undo puts both back exactly. Tier 1.
//             testPage  Win32_Printer's PrintTestPage: Windows prints its own test page. Nothing to undo. Tier 1.
// printerAdmin  with admin rights, in the helper after Windows' prompt (PrinterAdminStep):
//             clearJobs  cancels each job waiting at that printer. When Windows still holds them after ten seconds, and
//                        no other printer has jobs waiting, it stops the print service, deletes only the waiting job
//                        files (.SPL and .SHD) in the print service's own folder, never following a link, and starts it
//                        again with what depended on it. Tier 2: the jobs can't come back.
//             remove     deletes the printer (Win32_Printer.Delete). Not one that comes with Windows, and not one shared
//                        from another PC, which Windows' own settings remove. Tier 3: it's added again in Windows.

using System.Globalization;
using System.Management;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static class Printers
{
    public record Printer(string Name, bool IsDefault, string State, string? Problem, int Jobs, int Stuck, string Port, bool BuiltIn);

    const string WindowsKey = @"Software\Microsoft\Windows NT\CurrentVersion\Windows";

    /// The printers Windows comes with, by name or by driver: BUILT_IN_PRINTERS in printers.ts, plus their drivers.
    static readonly Regex BuiltInName = new(@"^(microsoft print to pdf|microsoft xps document writer|onenote( \(desktop\)| for windows 10)?|send to onenote( 20\d\d)?|fax)\z", RegexOptions.IgnoreCase);
    static readonly Regex BuiltInDriver = new(@"^(microsoft print to pdf|microsoft xps document writer( v4)?|microsoft shared fax driver|send to microsoft onenote.*|microsoft software printer driver)\z", RegexOptions.IgnoreCase);
    internal static bool BuiltIn(string name, string driver) => BuiltInName.IsMatch(name) || BuiltInDriver.IsMatch(driver);

    /// A printer's name as Windows lets one be named: printerName in printers.ts.
    internal static string? CleanName(string? raw)
    {
        if (raw == null) return null;
        string n = raw.Trim();
        if (n.Length is 0 or > 220 || n != raw || n.Any(c => c < 0x20 || c == 0x7f)) return null;
        if (n.Contains('\\')) return Regex.IsMatch(n, @"^\\\\[^\\]+\\[^\\]+\z") ? n : null;
        return n;
    }

    /// Win32_Printer's ExtendedPrinterStatus and WorkOffline as Rig's five states.
    internal static string StateOf(bool offline, int status, int extended, uint printerState) =>
        offline || status == 7 || extended == 7 ? "offline"
        : extended == 8 || (printerState & 1) != 0 ? "paused"
        : extended is 6 or 9 or 11 ? "error"
        : extended is 4 or 10 or 13 or 17 || status == 4 ? "printing"
        : "ready";

    /// Win32_Printer's DetectedErrorState as what the printer reports, or null.
    internal static string? ProblemOf(int detected) => detected switch
    {
        3 => "lowPaper", 4 => "noPaper", 5 => "lowToner", 6 => "noToner", 7 => "doorOpen", 8 => "jammed", 10 => "service", 11 => "binFull", _ => null,
    };

    /// A port name as the kind of connection: USB001 is USB, a WSD or TCP/IP port is the network, FILE: and the like a file.
    internal static string PortOf(string port, bool network) =>
        Regex.IsMatch(port, @"^USB\d+", RegexOptions.IgnoreCase) ? "usb"
        : network || Regex.IsMatch(port, @"^(WSD-|IP_|\d{1,3}(\.\d{1,3}){3})", RegexOptions.IgnoreCase) || port.StartsWith(@"\\", StringComparison.Ordinal) ? "network"
        : Regex.IsMatch(port, @"^(FILE:|PORTPROMPT:|NUL:?|XPSPort:|SHRFAX:|PDF|nul$)|onenote", RegexOptions.IgnoreCase) ? "file"
        : "other";

    /// A job that won't print by itself: in error, offline, out of paper, blocked or waiting for someone (Win32_PrintJob StatusMask).
    internal static bool JobStuck(uint mask) => (mask & (2 | 32 | 64 | 512 | 1024)) != 0;

    static List<ManagementObject> Query(string wql)
    {
        try { return Wmi.Query(@"root\cimv2", wql); }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException) { return []; }
    }

    static string Str(ManagementBaseObject o, string p) => o[p]?.ToString()?.Trim() ?? "";
    static long Num(ManagementBaseObject o, string p) { try { return Convert.ToInt64(o[p] ?? 0L, CultureInfo.InvariantCulture); } catch { return 0; } }

    /// The printer a job belongs to: Win32_PrintJob names a job "Printer name, 12".
    internal static string JobPrinter(string jobName) => jobName.LastIndexOf(", ", StringComparison.Ordinal) is int at and > 0 ? jobName[..at] : jobName;

    /// Each printer's jobs waiting and how many are stuck, by printer name.
    internal static Dictionary<string, (int Jobs, int Stuck)> Queues()
    {
        var map = new Dictionary<string, (int, int)>(StringComparer.OrdinalIgnoreCase);
        var now = DateTime.Now;
        foreach (var j in Query("SELECT Name, StatusMask, TimeSubmitted FROM Win32_PrintJob"))
        {
            using (j)
            {
                string printer = JobPrinter(Str(j, "Name"));
                bool old = Str(j, "TimeSubmitted") is { Length: > 0 } t && TryCim(t, out var at) && now - at > TimeSpan.FromMinutes(10);
                var (n, s) = map.GetValueOrDefault(printer);
                map[printer] = (n + 1, s + (JobStuck((uint)Num(j, "StatusMask")) || old ? 1 : 0));
            }
        }
        return map;
    }

    static bool TryCim(string cim, out DateTime at)
    {
        try { at = ManagementDateTimeConverter.ToDateTime(cim); return true; }
        catch { at = default; return false; }
    }

    /// The person's own settings: their hive by SID when the helper knows it, else this process's own.
    static RegistryKey? PersonKey(string? owner, string path, bool write = false) =>
        owner != null ? Registry.Users.OpenSubKey($@"{owner}\{path}", write) : Registry.CurrentUser.OpenSubKey(path, write);

    /// Whether Windows picks the default printer: LegacyDefaultPrinterMode missing or 0. Null when it can't be read.
    internal static bool? WindowsPicks(string? owner)
    {
        try
        {
            using var k = PersonKey(owner, WindowsKey);
            if (k == null) return null;
            return k.GetValue("LegacyDefaultPrinterMode") is int v ? v == 0 : true;
        }
        catch (Exception e) when (e is UnauthorizedAccessException or System.Security.SecurityException or IOException) { return null; }
    }

    /// The person's default printer from their own settings ("Name,winspool,Ne01:"), or null.
    static string? DefaultOf(string? owner)
    {
        try
        {
            using var k = PersonKey(owner, WindowsKey);
            return k?.GetValue("Device") is string d && d.Split(',')[0].Trim() is { Length: > 0 } n ? n : null;
        }
        catch (Exception e) when (e is UnauthorizedAccessException or System.Security.SecurityException or IOException) { return null; }
    }

    static string? Spooler()
    {
        try { using var s = new ServiceController("Spooler"); return s.Status == ServiceControllerStatus.Running ? "running" : "stopped"; }
        catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception) { return null; }
    }

    /// The printers for the devices read, or null when Windows' printer list didn't answer.
    public static object? Read(string? owner)
    {
        var rows = Query("SELECT Name, Default, WorkOffline, PrinterStatus, ExtendedPrinterStatus, PrinterState, DetectedErrorState, PortName, DriverName, Network FROM Win32_Printer");
        var queues = Queues();
        string? def = DefaultOf(owner);
        var list = new List<Printer>();
        foreach (var o in rows)
        {
            using (o)
            {
                string name = Str(o, "Name");
                if (CleanName(name) == null) continue;
                string state = StateOf(o["WorkOffline"] is true, (int)Num(o, "PrinterStatus"), (int)Num(o, "ExtendedPrinterStatus"), (uint)Num(o, "PrinterState"));
                var (jobs, stuck) = queues.GetValueOrDefault(name);
                // Every job at a printer that can't print now is stuck.
                if (state is "offline" or "error" or "paused") stuck = jobs;
                bool isDefault = def != null ? string.Equals(def, name, StringComparison.OrdinalIgnoreCase) : o["Default"] is true;
                list.Add(new Printer(name, isDefault, state, ProblemOf((int)Num(o, "DetectedErrorState")), jobs, Math.Min(stuck, jobs), PortOf(Str(o, "PortName"), o["Network"] is true), BuiltIn(name, Str(o, "DriverName"))));
            }
        }
        return new { list, windowsPicks = WindowsPicks(owner), spooler = Spooler() };
    }

    // ----- Shared by the two ops -----

    /// The printer with exactly this name, as Windows lists it now, or null.
    internal static ManagementObject? Find(string name)
    {
        ManagementObject? found = null;
        foreach (var o in Query("SELECT * FROM Win32_Printer"))
        {
            if (found == null && string.Equals(Str(o, "Name"), name, StringComparison.OrdinalIgnoreCase)) found = o;
            else o.Dispose();
        }
        return found;
    }

    /// The state in a Preview line. Printing reads as Ready, so a job starting between the card and Apply doesn't count as
    /// a change: the line is compared before anything runs.
    internal static string StateWords(ManagementBaseObject o) => StateOf(o["WorkOffline"] is true, (int)Num(o, "PrinterStatus"), (int)Num(o, "ExtendedPrinterStatus"), (uint)Num(o, "PrinterState")) switch
    {
        "offline" => "Offline", "paused" => "Paused", "error" => "Has a problem", _ => "Ready",
    };

    /// The jobs waiting at one printer.
    internal static List<ManagementObject> JobsOf(string name) =>
        Query("SELECT * FROM Win32_PrintJob").Where(j => { bool mine = string.Equals(JobPrinter(Str(j, "Name")), name, StringComparison.OrdinalIgnoreCase); if (!mine) j.Dispose(); return mine; }).ToList();

    internal static string JobsText(int n) => n == 1 ? "1 job waiting" : $"{n} jobs waiting";

    internal static string Text(JsonObject op, string key) => op[key] is JsonValue v && v.TryGetValue(out string? s) ? s : "";

    internal static string NameIn(JsonObject op) => CleanName(Text(op, "printer")) ?? throw new RigException("printer must be the printer's name, as the devices read gives it.");

    internal static ManagementObject Must(string name) => Find(name) ?? throw new RigException($"Windows doesn't list a printer called {name} now. Look again in a moment.");

    /// For --selftest: names, states, ports and the ops' checks, then a real read, and on a runner with two printers a
    /// default printer switched and put back through the op's own code.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        try
        {
            if (CleanName("HP OfficeJet Pro 9015e") == null || CleanName(@"\\office-pc\HP") == null || CleanName(@"C:\x") != null || CleanName(" HP") != null || CleanName("HP\n") != null)
                problems.Add("reading a printer's name is off");
            if (StateOf(true, 3, 3, 0) != "offline" || StateOf(false, 3, 8, 0) != "paused" || StateOf(false, 3, 9, 0) != "error" || StateOf(false, 4, 4, 0) != "printing" || StateOf(false, 3, 3, 0) != "ready")
                problems.Add("reading a printer's state is off");
            if (PortOf("USB001", false) != "usb" || PortOf("WSD-1a2b", false) != "network" || PortOf("192.168.1.20", false) != "network" || PortOf("PORTPROMPT:", false) != "file" || PortOf("LPT1:", false) != "other")
                problems.Add("reading a printer's port is off");
            if (JobPrinter("HP OfficeJet, Pro, 12") != "HP OfficeJet, Pro" || !JobStuck(2) || JobStuck(16)) problems.Add("reading a print job is off");
            if (!BuiltIn("Microsoft Print to PDF", "") || !BuiltIn("Anything", "Microsoft XPS Document Writer v4") || BuiltIn("HP OfficeJet", "HP OfficeJet Pro 9010 series PCL-3")) problems.Add("telling Windows' own printers is off");

            var person = new PrinterStep();
            var admin = new PrinterAdminStep();
            if (person.Check(new JsonObject { ["name"] = "printer", ["printer"] = "HP", ["action"] = "default", ["x"] = 1 }) is var d && (d.Tier != 1 || d.Op.Count != 3)) problems.Add("printer's check kept more than the printer and action, or isn't tier 1");
            if (admin.Check(new JsonObject { ["name"] = "printerAdmin", ["printer"] = "HP", ["action"] = "clearJobs" }).Tier != 2) problems.Add("clearing print jobs isn't tier 2");
            if (admin.Check(new JsonObject { ["name"] = "printerAdmin", ["printer"] = "HP", ["action"] = "remove" }).Tier != 3) problems.Add("removing a printer isn't tier 3");
            foreach (var (step, name, action) in new (INativeStep, string, string)[] { (person, "HP", "delete"), (admin, "Microsoft Print to PDF", "remove"), (admin, @"\\office-pc\HP", "remove"), (admin, @"C:\Windows\x", "clearJobs") })
            {
                try { step.Check(new JsonObject { ["name"] = step.Name, ["printer"] = name, ["action"] = action }); problems.Add($"{step.Name} took {name} with {action}"); }
                catch (RigException) { }
            }
            try { admin.Undo(new JsonObject { ["name"] = "printerAdmin", ["printer"] = "HP", ["action"] = "clearJobs" }, []); problems.Add("clearing jobs offered an undo"); } catch (RigException) { }

            var started = System.Diagnostics.Stopwatch.StartNew();
            var read = Json.From(Read(null));
            if (started.ElapsedMilliseconds > 8000) problems.Add($"the printer read took {started.ElapsedMilliseconds} ms");
            var list = read?["list"] as JsonArray ?? [];
            // Windows' own PDF printer: its queue reads, and Rig won't remove it.
            if (list.Any(p => p?["name"]?.GetValue<string>() == "Microsoft Print to PDF"))
            {
                string line = admin.Preview(new JsonObject { ["name"] = "printerAdmin", ["printer"] = "Microsoft Print to PDF", ["action"] = "clearJobs" });
                if (!Regex.IsMatch(line, @"^Microsoft Print to PDF: \d+ jobs? waiting\z")) problems.Add($"the PDF printer's queue reads \"{line}\"");
                if (list.First(p => p?["name"]?.GetValue<string>() == "Microsoft Print to PDF")?["builtIn"]?.GetValue<bool>() != true) problems.Add("the PDF printer isn't read as Windows' own");
            }
            // Switching the default and back, through the op's own Apply, Verify and Undo.
            var names = list.Select(p => p?["name"]?.GetValue<string>()).OfType<string>().Where(n => !n.StartsWith(@"\\", StringComparison.Ordinal)).ToList();
            if (names.Count >= 2)
            {
                string was = PrinterStep.DefaultNow() ?? "";
                bool? picksWas = WindowsPicks(null);
                string other = names.First(n => !string.Equals(n, was, StringComparison.OrdinalIgnoreCase));
                var op = person.Check(new JsonObject { ["name"] = "printer", ["printer"] = other, ["action"] = "default" }).Op;
                string before = person.Preview(op);
                if (!before.StartsWith("Default: ", StringComparison.Ordinal) || !before.EndsWith($"| Picked: {other} ({StateWords(Must(other))})", StringComparison.Ordinal)) problems.Add($"the default printer's line reads \"{before}\"");
                var back = person.Apply(op);
                if (person.Verify(op) is string v) problems.Add($"the default printer didn't hold: {v}");
                person.Undo(op, back);
                if (!string.Equals(PrinterStep.DefaultNow() ?? "", was, StringComparison.OrdinalIgnoreCase) || WindowsPicks(null) != picksWas) problems.Add("Undo didn't put the default printer back exactly");
            }
        }
        catch (Exception e) { problems.Add($"printer self-test hit a problem: {e.Message}"); }
        return problems;
    }
}

/// The default printer and a test page, as the person: the native op `printer` (printers.ts).
sealed class PrinterStep : INativeStep
{
    public const string OpName = "printer";
    public string Name => OpName;

    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool GetDefaultPrinterW(StringBuilder? buffer, ref int size);
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetDefaultPrinterW(string name);

    const string WindowsKey = @"Software\Microsoft\Windows NT\CurrentVersion\Windows";

    public NativeCheck Check(JsonObject op)
    {
        string name = Printers.NameIn(op), action = Printers.Text(op, "action");
        string why = action switch
        {
            "default" => "Rig noted the default printer and whether Windows picks it, and puts both back exactly on Undo.",
            "testPage" => "Prints one page. Nothing on the PC changes, so there's nothing to undo.",
            _ => throw new RigException("action must be default or testPage."),
        };
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["printer"] = name, ["action"] = action }, 1, [why], []);
    }

    /// This account's default printer now, or null when it has none.
    internal static string? DefaultNow()
    {
        int size = 0;
        GetDefaultPrinterW(null, ref size);
        if (size <= 0 || size > 1024) return null;
        var b = new StringBuilder(size);
        return GetDefaultPrinterW(b, ref size) && b.ToString() is { Length: > 0 } n ? n : null;
    }

    static int? Mode()
    {
        using var k = Registry.CurrentUser.OpenSubKey(WindowsKey);
        return k?.GetValue("LegacyDefaultPrinterMode") is int v ? v : null;
    }

    static void SetMode(int? v)
    {
        using var k = Registry.CurrentUser.CreateSubKey(WindowsKey);
        if (v is int n) k.SetValue("LegacyDefaultPrinterMode", n, RegistryValueKind.DWord);
        else k.DeleteValue("LegacyDefaultPrinterMode", throwOnMissingValue: false);
    }

    public string Preview(JsonObject op)
    {
        string name = Printers.NameIn(op);
        using var p = Printers.Must(name);
        string state = Printers.StateWords(p);
        if (Printers.Text(op, "action") == "testPage") return $"{p["Name"]}: {state}";
        return $"Default: {DefaultNow() ?? "None"} | Windows picks: {(Mode() is 1 ? "off" : "on")} | Picked: {p["Name"]} ({state})";
    }

    public JsonObject Apply(JsonObject op)
    {
        string name = Printers.NameIn(op);
        using var p = Printers.Must(name);
        string real = p["Name"]?.ToString() ?? name;
        if (Printers.Text(op, "action") == "testPage")
        {
            var done = p.InvokeMethod("PrintTestPage", null);
            uint code = done is uint u ? u : Convert.ToUInt32(done ?? 1u, CultureInfo.InvariantCulture);
            if (code != 0) throw new RigException($"Windows didn't send the test page (code {code}). Check the printer is on and ready, then try again.");
            return new JsonObject();
        }
        string? was = DefaultNow();
        int? mode = Mode();
        // Windows picks the default itself unless this is 1, and would change it back at the next print.
        SetMode(1);
        if (!SetDefaultPrinterW(real))
        {
            SetMode(mode);
            throw new RigException($"Windows didn't make {real} the default (code {Marshal.GetLastWin32Error()}).");
        }
        var back = new JsonObject { ["was"] = was };
        if (mode is int m) back["mode"] = m;
        return back;
    }

    public string? Verify(JsonObject op)
    {
        if (Printers.Text(op, "action") == "testPage") return null;
        string name = Printers.NameIn(op);
        if (!string.Equals(DefaultNow(), name, StringComparison.OrdinalIgnoreCase)) return $"The default printer is still {DefaultNow() ?? "none"}.";
        return Mode() is 1 ? null : "Windows is still set to pick the default printer itself.";
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        if (Printers.Text(op, "action") == "testPage") throw new RigException("There's nothing to undo: the page was printed and nothing on the PC changed.");
        SetMode(back["mode"] is JsonValue v && v.TryGetValue(out int m) ? m : null);
        if (back["was"] is JsonValue w && w.TryGetValue(out string? was) && was is { Length: > 0 })
        {
            if (Printers.Find(was) is not ManagementObject old) throw new RigException($"{was}, the default before, isn't on this PC now, so Windows picks the default.");
            old.Dispose();
            if (!SetDefaultPrinterW(was)) throw new RigException($"Windows didn't make {was} the default again (code {Marshal.GetLastWin32Error()}).");
        }
    }
}

/// Clearing a printer's stuck jobs and removing a printer, with admin rights: the native op `printerAdmin` (printers.ts).
sealed class PrinterAdminStep : INativeStep
{
    public const string OpName = "printerAdmin";
    public string Name => OpName;
    public bool Admin => true;

    public NativeCheck Check(JsonObject op)
    {
        string name = Printers.NameIn(op), action = Printers.Text(op, "action");
        var (tier, why) = action switch
        {
            "clearJobs" => (2, "The jobs are cancelled and can't come back: print them again from their app. Nothing else changes."),
            "remove" => (3, "Rig can't add it back: add it again from Settings, Bluetooth & devices, Printers & scanners, Add device."),
            _ => throw new RigException("action must be clearJobs or remove."),
        };
        if (action == "remove" && Printers.BuiltIn(name, "")) throw new RigException($"{name} comes with Windows, so Rig doesn't remove it. Turn it off in Windows features instead.");
        if (action == "remove" && name.StartsWith(@"\\", StringComparison.Ordinal)) throw new RigException("This printer is shared from another PC. Remove it in Settings, Bluetooth & devices, Printers & scanners.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["printer"] = name, ["action"] = action }, tier, [why], []);
    }

    public string Preview(JsonObject op)
    {
        string name = Printers.NameIn(op);
        using var p = Printers.Find(name);
        if (Printers.Text(op, "action") == "clearJobs")
        {
            if (p == null) throw new RigException($"Windows doesn't list a printer called {name} now. Look again in a moment.");
            var jobs = Printers.JobsOf(name);
            foreach (var j in jobs) j.Dispose();
            return $"{name}: {Printers.JobsText(jobs.Count)}";
        }
        if (p == null) return $"{name}: not installed";
        if (Printers.BuiltIn(name, p["DriverName"]?.ToString() ?? "")) throw new RigException($"{name} comes with Windows, so Rig doesn't remove it. Turn it off in Windows features instead.");
        var waiting = Printers.JobsOf(name);
        foreach (var j in waiting) j.Dispose();
        return $"{name}: installed, {Printers.JobsText(waiting.Count)}";
    }

    /// The print service's own folder for waiting jobs, only when it's Windows' usual one.
    internal static string SpoolFolder()
    {
        string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        string usual = Path.Combine(windows, "System32", "spool", "PRINTERS");
        using var k = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Print\Printers");
        string set = k?.GetValue("DefaultSpoolDirectory") as string is { Length: > 0 } s ? Environment.ExpandEnvironmentVariables(s) : usual;
        if (!string.Equals(Path.GetFullPath(set).TrimEnd('\\'), Path.GetFullPath(usual).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
            throw new RigException("Windows keeps print jobs in a folder of its own choosing on this PC, so Rig didn't delete anything there.");
        var info = new DirectoryInfo(usual);
        if (!info.Exists || (info.Attributes & FileAttributes.ReparsePoint) != 0) throw new RigException("The print service's folder isn't where Windows keeps it, so Rig didn't delete anything there.");
        return usual;
    }

    /// The waiting job files in the print service's folder: .SPL and .SHD files right in it, never a link.
    internal static IEnumerable<FileInfo> JobFiles(string folder) =>
        new DirectoryInfo(folder).EnumerateFiles("*", SearchOption.TopDirectoryOnly)
            .Where(f => (f.Attributes & FileAttributes.ReparsePoint) == 0 && (f.Extension.Equals(".SPL", StringComparison.OrdinalIgnoreCase) || f.Extension.Equals(".SHD", StringComparison.OrdinalIgnoreCase)));

    static int Count(string name) { var jobs = Printers.JobsOf(name); foreach (var j in jobs) j.Dispose(); return jobs.Count; }

    public JsonObject Apply(JsonObject op)
    {
        string name = Printers.NameIn(op);
        if (Printers.Text(op, "action") == "remove")
        {
            using var p = Printers.Must(name);
            if (Printers.BuiltIn(name, p["DriverName"]?.ToString() ?? "")) throw new RigException($"{name} comes with Windows, so Rig doesn't remove it.");
            try { p.Delete(); }
            catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException) { throw new RigException($"Windows didn't remove {name}: {e.Message.TrimEnd('.')}."); }
            return new JsonObject();
        }
        using (Printers.Must(name)) { }
        int was = 0;
        foreach (var j in Printers.JobsOf(name))
        {
            using (j)
            {
                was++;
                try { j.Delete(); } catch (Exception e) when (e is ManagementException or COMException) { }
            }
        }
        for (int i = 0; i < 20 && Count(name) > 0; i++) Thread.Sleep(500);
        int left = Count(name);
        if (left == 0) return new JsonObject { ["cancelled"] = was, ["restarted"] = false };

        // Windows held on to them. Restart the print service and delete only the waiting files, when they're all this printer's.
        int others = Printers.Queues().Where(q => !string.Equals(q.Key, name, StringComparison.OrdinalIgnoreCase)).Sum(q => q.Value.Jobs);
        if (others > 0) throw new RigException($"Windows held on to {Printers.JobsText(left).Replace(" waiting", "")}, and other printers have jobs waiting too, so Rig didn't restart the print service. Restart the PC to clear them.");
        string folder = SpoolFolder();
        using var spooler = new ServiceController("Spooler");
        var dependents = spooler.DependentServices.Where(d => d.Status == ServiceControllerStatus.Running).Select(d => d.ServiceName).ToList();
        try
        {
            if (spooler.Status != ServiceControllerStatus.Stopped)
            {
                spooler.Stop();
                spooler.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(30));
            }
            foreach (var f in JobFiles(folder))
            {
                try { f.Delete(); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            }
        }
        finally
        {
            spooler.Refresh();
            if (spooler.Status != ServiceControllerStatus.Running)
            {
                spooler.Start();
                spooler.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(30));
            }
            foreach (var d in dependents)
            {
                try { using var s = new ServiceController(d); if (s.Status == ServiceControllerStatus.Stopped) s.Start(); } catch (InvalidOperationException) { }
            }
        }
        return new JsonObject { ["cancelled"] = was, ["restarted"] = true };
    }

    public string? Verify(JsonObject op)
    {
        string name = Printers.NameIn(op);
        if (Printers.Text(op, "action") == "remove")
        {
            using var p = Printers.Find(name);
            return p == null ? null : $"Windows still lists {name}.";
        }
        int left = Count(name);
        return left == 0 ? null : $"{Printers.JobsText(left)} at {name} still. Restart the PC to clear them.";
    }

    public void Undo(JsonObject op, JsonObject back) =>
        throw new RigException(Printers.Text(op, "action") == "remove"
            ? "Rig can't add the printer back: add it again from Settings, Bluetooth & devices, Printers & scanners."
            : "Cancelled print jobs can't come back: print them again from their app.");
}
