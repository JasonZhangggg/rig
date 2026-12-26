// A laptop battery's facts for its sheet, as HWiNFO's Smart Battery page and Windows' own battery report show them. They
// come from the battery itself through Windows' battery driver (poclass.h, IOCTL_BATTERY_QUERY_INFORMATION), what the maker
// wrote about it in the SMBIOS table, and `powercfg /batteryreport` for how it held up. What it does now (charge, watts,
// volts) is the live sensors' to say. A USB backup battery answers the same driver: it's the power supply's (PsuFacts.cs).

using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Xml;
using System.Xml.Linq;
using Microsoft.Win32.SafeHandles;

namespace Rig.Helper;

public static class BatteryFacts
{
    static T? Try<T>(Func<T?> read) { try { return read(); } catch (Exception) { return default; } }

    /// One battery as its driver tells it. Capacities are milliwatt-hours, or shares of a whole when `Relative`. `Runs`: seconds left.
    public sealed record Cell(string Path, uint Capabilities, string Chemistry, uint Design, uint Full, uint Low, uint Critical, uint Cycles, string? Name, string? Maker, string? Serial, string? UniqueId, string? Made, uint? Runs)
    {
        public bool Relative => (Capabilities & 0x40000000) != 0;
        /// BATTERY_IS_SHORT_TERM: a UPS. Some don't set it, but run on lead-acid cells and say what they are.
        public bool Ups => (Capabilities & 0x20000000) != 0 || Chemistry.Equals("PbAc", StringComparison.OrdinalIgnoreCase) || Name != null && !PcKind.Internal(new(Name, 0));
    }

    static readonly Guid BatteryInterface = new("72631E54-78A4-11D0-BCF7-00AA00B7B32A");
    // CTL_CODE(FILE_DEVICE_BATTERY 29h, 10h and 11h, METHOD_BUFFERED, FILE_READ_ACCESS).
    const uint QUERY_TAG = 0x294040, QUERY_INFORMATION = 0x294044;

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern uint CM_Get_Device_Interface_List_SizeW(out uint length, ref Guid cls, string? device, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern uint CM_Get_Device_Interface_ListW(ref Guid cls, string? device, [Out] char[] buffer, uint length, uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool DeviceIoControl(SafeFileHandle device, uint code, byte[] input, int inputSize, byte[] output, int outputSize, out int returned, IntPtr overlapped);

    /// Every battery there now, UPSes too.
    public static List<Cell> Cells()
    {
        var cls = BatteryInterface;
        var all = new List<Cell>();
        if (CM_Get_Device_Interface_List_SizeW(out uint size, ref cls, null, 0) != 0 || size is <= 1 or > 65536) return all;
        var buf = new char[size];
        if (CM_Get_Device_Interface_ListW(ref cls, null, buf, size, 0) != 0) return all;
        foreach (string path in new string(buf).Split('\0', StringSplitOptions.RemoveEmptyEntries).Take(8)) if (One(path) is { } c) all.Add(c);
        return all;
    }

    static Cell? One(string path)
    {
        // Reading, and the write access the battery driver asks for even so. Nothing is written.
        using var h = CreateFileW(path, 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
        if (h.IsInvalid) return null;
        var tag = new byte[4];
        // The tag is 0 while there's no battery in the bay.
        if (!DeviceIoControl(h, QUERY_TAG, new byte[4], 4, tag, 4, out _, IntPtr.Zero) || BitConverter.ToUInt32(tag) == 0) return null;
        byte[]? Ask(int level, int room)
        {
            var q = new byte[12];
            tag.CopyTo(q, 0);
            BitConverter.TryWriteBytes(q.AsSpan(4), level);
            var o = new byte[room];
            return DeviceIoControl(h, QUERY_INFORMATION, q, q.Length, o, o.Length, out int got, IntPtr.Zero) && got > 0 && got <= room ? o[..got] : null;
        }
        string? Text(int level) => Ask(level, 512) is { } b ? SmBios.Clean(Encoding.Unicode.GetString(b).Split('\0')[0]) : null;
        return Of(path, Ask(0, 36), Text(4), Text(6), Text(8), Text(7), Ask(5, 4), Ask(3, 4));
    }

    /// From the driver's own structures: BATTERY_INFORMATION (36 bytes), BATTERY_MANUFACTURE_DATE (day, month, year) and the estimated seconds. The first of its two alerts, at 20, is the lower one: Windows takes it for its critical alarm and the second for its low one. Public for the self-test.
    public static Cell? Of(string path, byte[]? info, string? name, string? maker, string? serial, string? id, byte[]? date, byte[]? left)
    {
        if (info is not { Length: >= 36 }) return null;
        uint U(int at) => BitConverter.ToUInt32(info, at);
        string? made = date is { Length: >= 4 } && BitConverter.ToUInt16(date, 2) is >= 1995 and <= 2100 and var y && date[1] is >= 1 and <= 12 && date[0] is >= 1 and <= 31 ? $"{y:0000}-{date[1]:00}-{date[0]:00}" : null;
        uint? runs = left is { Length: >= 4 } && BitConverter.ToUInt32(left) is > 0 and < 7 * 86400 and var r ? r : null;
        return new(path, U(0), Encoding.ASCII.GetString(info, 8, 4).Trim('\0', ' '), U(12), U(16), U(24), U(20), U(32), name, maker, serial, id, made, runs);
    }

    /// The chemistry's four letters (ACPI _BIF and the Smart Battery specification) in words.
    public static string? Kind(string code) => code.Trim().ToUpperInvariant() switch
    {
        "LION" or "LI-I" or "LII" or "LIIO" => "Lithium-ion", "LIP" or "LIPO" or "LI-P" or "LPOL" => "Lithium polymer", "NIMH" => "Nickel metal hydride", "NICD" => "Nickel cadmium", "PBAC" => "Lead-acid", "NIZN" => "Nickel zinc", "RAM" => "Rechargeable alkaline",
        "" => null, var x => x.All(char.IsAsciiLetterOrDigit) ? code.Trim() : null,
    };

    /// 0 and all ones are the driver's "don't know".
    static bool Known(uint v) => v is > 0 and < 0xFFFFFFF0;
    static string Wh(uint mwh) => $"{(mwh / 1000.0).ToString("0.0", CultureInfo.InvariantCulture)} Wh";

    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner)
    {
        var mine = (Try(Cells) ?? []).Where(c => !c.Ups).ToList();
        if (mine.Count == 0) yield break;
        var said = (Try(SmBios.Read)?.Of(22) ?? []).ToList();
        var report = Try(Report);
        for (int i = 0; i < mine.Count; i++) yield return Sheet(mine[i], i, mine.Count, mine.Count == said.Count ? said[i] : said.Count == 1 && mine.Count == 1 ? said[0] : null, report);
    }

    /// One battery's sheet. Public for the self-test.
    public static FactSheet Sheet(Cell c, int number, int count, SmBios.Structure? smbios, XDocument? report)
    {
        // The battery's own serial would tell two apart best, but it's private, and an id isn't.
        var s = new FactSheet("battery", $"battery{number}", count > 1 ? $"Battery {number + 1}" : "Battery", main: number == 0);
        void Say(string field, string? v, string say = "This battery doesn't say") { if (v != null) s.Put("battery." + field, v); else s.Why("battery." + field, No.Unsupported, say); }
        void Figure(string field, double? v, string say) { if (v != null) s.Put("battery." + field, v); else s.Why("battery." + field, No.Unsupported, say); }
        string Size(uint v) => c.Relative ? $"{v}" : Wh(v);
        bool sane = Known(c.Full) && Known(c.Design) && c.Full <= c.Design * 2.0;
        Say("full", sane && !c.Relative ? Size(c.Full) : null, c.Relative ? "It counts in shares of itself, not watt-hours" : "This battery doesn't say");
        // Its own figure from the driver; a maker's SMBIOS one only when the driver has none. Type 22: design capacity at 0Ah times 15h, volts at 0Ch in millivolts.
        long? fromMaker = smbios?.W(0x0A) is > 0 and < 0xFFFF and var cap ? cap * (long)Math.Max((byte)1, smbios.B(0x15) ?? 1) : null;
        Say("design", Known(c.Design) && !c.Relative ? Size(c.Design) : fromMaker is > 5000 and < 200_000 and var mwh ? Wh((uint)mwh) : null);
        Figure("cycles", c.Cycles is > 0 and < 20_000 ? c.Cycles : null, "This laptop doesn't count them for Windows");
        Say("name", c.Name ?? smbios?.S(8));
        Say("maker", MakerOf(c.Maker ?? smbios?.S(5)));
        Say("chemistry", Kind(c.Chemistry));
        Figure("voltage", smbios?.W(0x0C) is >= 3000 and <= 30_000 and var mv ? Math.Round(mv / 1000.0, 2) : null, "The laptop's maker didn't write it down");
        Say("made", c.Made, "Few batteries say");
        Say("serial", c.Serial);
        Say("id", c.UniqueId);
        string Alert(uint v) => Known(c.Full) ? $"{Math.Round(100.0 * v / c.Full):0}% ({Size(v)})" : Size(v);
        Say("low", Known(c.Low) && c.Low < c.Full ? Alert(c.Low) : null);
        Say("critical", Known(c.Critical) && c.Critical < c.Full ? Alert(c.Critical) : null);
        s.Put("battery.relative", c.Relative ? "Shares of itself, not watt-hours" : "Watt-hours");

        var weeks = report == null ? [] : History(report);
        if (weeks.Count > 0) s.Table("battery.history", ["Week from", "Held when full", "Charge cycles"], weeks.Select(w => new object?[] { w.From, Wh(w.Full), w.Cycles }));
        else s.Why("battery.history", report == null ? No.Failed : No.Unsupported, report == null ? "Windows' battery report didn't come" : "Windows has no history of it yet");
        foreach (var (field, which) in new[] { ("reportEstimate", "FullChargeCapacity"), ("reportNew", "DesignCapacity") })
            Say(field, report == null ? null : Lasts(report, which), "Windows hasn't seen it on battery long enough to tell");
        return s;
    }

    static string? MakerOf(string? m) => m == null ? null : m.ToUpperInvariant() switch { "SMP" => "Simplo (SMP)", "SDI" => "Samsung SDI", "LGC" or "LGES" => "LG", "SANYO" => "Sanyo (Panasonic)", "BYD" => "BYD", "ATL" => "ATL", "SUNWODA" or "SWD" => "Sunwoda", "ASUSTEK" => "ASUS", "CPT-COS" or "COSMX" => "CosMX", _ => m };

    // ----- Windows' battery report -----

    /// `powercfg /batteryreport /xml`, written to a folder only admins can open and read back. Null when it didn't come.
    static XDocument? Report()
    {
        string dir = Path.Combine(Path.GetTempPath(), "rig-battery-" + Guid.NewGuid().ToString("N"));
        if (Native.IsAdmin())
        {
            var rights = new DirectorySecurity();
            rights.SetAccessRuleProtection(true, false);
            foreach (var who in new[] { WellKnownSidType.BuiltinAdministratorsSid, WellKnownSidType.LocalSystemSid })
                rights.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(who, null), FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
            new DirectoryInfo(dir).Create(rights);
        }
        else Directory.CreateDirectory(dir);
        try
        {
            string file = Path.Combine(dir, "report.xml");
            if (Power.Powercfg("/batteryreport", "/xml", "/output", file).Code != 0 || !File.Exists(file) || new FileInfo(file).Length > 64 << 20) return null;
            using var reader = XmlReader.Create(file, new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null });
            return XDocument.Load(reader);
        }
        finally { try { Directory.Delete(dir, true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }
    }

    static string? Attribute(XElement e, params string[] names) => names.Select(n => e.Attributes().FirstOrDefault(a => a.Name.LocalName == n)?.Value).FirstOrDefault(v => v != null);

    /// What it held when full, week by week, a year at most. Public for the self-test.
    public static List<(string From, uint Full, double? Cycles)> History(XDocument report)
    {
        var weeks = new List<(string, uint, double?)>();
        foreach (var e in report.Descendants().Where(e => e.Name.LocalName == "HistoryEntry"))
            if (Attribute(e, "LocalStartDate", "StartDate") is { Length: >= 10 } from && DateTime.TryParse(from[..10], CultureInfo.InvariantCulture, DateTimeStyles.None, out _)
                && uint.TryParse(Attribute(e, "FullChargeCapacity"), out uint full) && full is > 1000 and < 500_000)
                weeks.Add((from[..10], full, double.TryParse(Attribute(e, "CycleCount"), NumberStyles.Integer, CultureInfo.InvariantCulture, out double n) && n > 0 ? n : null));
        return weeks.TakeLast(60).Reverse().ToList();
    }

    /// How long a full battery lasts as the report reckons it, at what it holds now or held new. Public for the self-test.
    public static string? Lasts(XDocument report, string which)
    {
        var e = report.Descendants().FirstOrDefault(e => e.Name.LocalName == "RuntimeEstimates")?.Elements().FirstOrDefault(e => e.Name.LocalName == which);
        string? raw = e?.Elements().FirstOrDefault(x => x.Name.LocalName == "ActiveRuntime")?.Value ?? (e == null ? null : Attribute(e, "ActiveRuntime"));
        TimeSpan t;
        try { if (raw == null) return null; t = XmlConvert.ToTimeSpan(raw.Trim()); } catch (Exception x) when (x is FormatException or OverflowException) { return null; }
        return t.TotalMinutes is >= 10 and < 72 * 60 ? $"{(int)t.TotalHours} h {t.Minutes} min" : null;
    }

    public static IEnumerable<string> SelfChecks()
    {
        // A 57 Wh Dell battery: BATTERY_INFORMATION by hand, with its alerts and cycles.
        byte[] Info(uint can, string kind, params uint[] rest) => [.. BitConverter.GetBytes(can), 1, 0, 0, 0, .. Encoding.ASCII.GetBytes(kind.PadRight(4, '\0')), .. rest.SelectMany(BitConverter.GetBytes)];
        var cell = Of("", Info(0x80000000, "LiP", 57_000, 49_210, 1_720, 5_700, 0, 212), "DELL 0VG93N7", "SMP", "1234", null, [2, 5, 0xE7, 7], null);
        var maker = SmBios.Structures(SmBios.Build(22, 1, [1, 2, 0, 0, 3, 6, 0x88, 0x13, 0x64, 0x2D, 0, 0, 0, 0, 0, 0, 0, 10, 0, 0, 0, 0], "Bay", "SMP", "0VG93N7")).FirstOrDefault();
        var doc = XDocument.Parse("""<BatteryReport xmlns="http://schemas.microsoft.com/battery/2012"><RuntimeEstimates><FullChargeCapacity><ActiveRuntime>PT5H12M3S</ActiveRuntime></FullChargeCapacity></RuntimeEstimates><History><HistoryEntry LocalStartDate="2026-11-02T00:00:00" FullChargeCapacity="50020" CycleCount="205"/><HistoryEntry LocalStartDate="2026-11-09T00:00:00" FullChargeCapacity="49210" CycleCount="212"/><HistoryEntry LocalStartDate="bad" FullChargeCapacity="1"/></History></BatteryReport>""");
        if (cell == null || cell.Ups) { yield return "a laptop battery wasn't read"; yield break; }
        var s = Sheet(cell, 0, 1, maker, doc);
        foreach (var (field, want) in new[] { ("full", "49.2 Wh"), ("design", "57.0 Wh"), ("cycles", "212"), ("name", "DELL 0VG93N7"), ("maker", "Simplo (SMP)"), ("chemistry", "Lithium polymer"), ("voltage", "11.62"), ("made", "2023-05-02"), ("serial", "1234"), ("low", "12% (5.7 Wh)"), ("critical", "3% (1.7 Wh)"), ("reportEstimate", "5 h 12 min") })
            if (s.Facts["battery." + field].ToString() is var got && got != want) yield return $"a battery's {field} read \"{got}\", not \"{want}\"";
        if (s.Facts["battery.history"]["rows"]?.AsArray() is not { Count: 2 } rows || rows[0]![0]!.ToString() != "2026-11-09") yield return "a battery's history read wrong";
        // A battery that knows nothing of itself, and two UPSes: one that says so and one that only its name gives away.
        var bare = Of("", Info(0xC0000000, "", 100, 97, 0, 0, 0, 0), null, null, null, null, null, null)!;
        if (Sheet(bare, 0, 1, null, null) is var b && (b.Has("battery.full") || b.Has("battery.cycles") || b.Has("battery.made"))) yield return "a battery that says nothing was given figures";
        if (!Of("", Info(0xA0000000, "PbAc", 100, 100, 0, 0, 0, 0), "Back-UPS ES 700G", null, null, null, null, null)!.Ups || !Of("", Info(0x80000000, "", 100, 100, 0, 0, 0, 0), "CyberPower UPS", null, null, null, null, null)!.Ups) yield return "a UPS was taken for a laptop's battery";
        if (Of("", [1, 2, 3], null, null, null, null, null, null) != null) yield return "half a battery's answer was read";
    }
}
