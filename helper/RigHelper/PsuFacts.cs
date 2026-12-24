// The power supply's facts. An ordinary one has no data cable, so nothing in the PC can ask it anything; the few with a USB
// cable to the board (Corsair's HXi and AXi, MSI's Ai) are read by LibreHardwareMonitor. A USB backup battery (UPS) is a
// unit of its own here, read through Windows' battery driver (BatteryFacts.cs).

using System.Globalization;
using LibreHardwareMonitor.Hardware;

namespace Rig.Helper;

public static class PsuFacts
{
    static T? Try<T>(Func<T?> read) { try { return read(); } catch (Exception) { return default; } }

    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner)
    {
        var cells = Try(BatteryFacts.Cells) ?? [];
        var linked = (Try(() => hw.Hardware.ToList()) ?? []).Where(h => h.HardwareType == HardwareType.Psu).ToList();
        // A laptop runs from its battery and charger, and has no power supply to list.
        if (linked.Count > 0) foreach (var h in linked) yield return Linked(h.Identifier.ToString(), h.Name, h.Sensors.Select(x => x.SensorType));
        else if (cells.All(c => c.Ups)) yield return Unseen();
        int n = 0;
        foreach (var c in cells.Where(c => c.Ups)) yield return Ups(c, n++);
    }

    public static FactSheet Linked(string id, string name, IEnumerable<SensorType> has)
    {
        var s = new FactSheet("psu", id, name, main: true, kind: "supply");
        var kinds = has.ToHashSet();
        string[] reports = new[] { (SensorType.Power, "Watts"), (SensorType.Voltage, "Volts"), (SensorType.Current, "Amps"), (SensorType.Temperature, "Temperature"), (SensorType.Fan, "Fan speed"), (SensorType.TimeSpan, "Hours it has run"), (SensorType.Level, "Efficiency") }.Where(x => kinds.Contains(x.Item1)).Select(x => x.Item2).ToArray();
        return s.Put("psu.model", name).Put("psu.link", "Yes, over USB").Put("psu.reports", reports.Length > 0 ? reports : null, No.Unsupported);
    }

    public static FactSheet Unseen()
    {
        const string Say = "Windows can't see a power supply without a USB cable to the board. Its label has the model";
        return new FactSheet("psu", "psu", "Power supply", main: true, kind: "supply").Why("psu.model", No.Unsupported, Say).Put("psu.link", "No, as most don't").Why("psu.reports", No.Unsupported, Say);
    }

    public static FactSheet Ups(BatteryFacts.Cell c, int n)
    {
        var s = new FactSheet("psu", $"ups{n}", c.Name ?? "Backup battery (UPS)", kind: "ups");
        void Say(string field, string? v) { if (v != null) s.Put("psu." + field, v); else s.Why("psu." + field, No.Unsupported, "This one doesn't say"); }
        Say("upsName", c.Name);
        Say("upsMaker", c.Maker);
        Say("upsKind", BatteryFacts.Kind(c.Chemistry));
        // Most count in percent of themselves, which says nothing of their size.
        Say("upsHolds", !c.Relative && c.Full is > 5000 and < 5_000_000 ? $"{(c.Full / 1000.0).ToString("0", CultureInfo.InvariantCulture)} Wh" : null);
        Say("upsLeft", c.Runs is uint r ? r >= 3600 ? $"{r / 3600} h {r % 3600 / 60} min" : $"{Math.Max(1, r / 60)} min" : null);
        return s;
    }

    public static IEnumerable<string> SelfChecks()
    {
        foreach (var s in new[] { Linked("/psu/corsair/0", "Corsair HX1000i", [SensorType.Power, SensorType.Fan]), Unseen(), Ups(new("", 0x60000000, "PbAc", 100, 100, 0, 0, 0, "Back-UPS 700", null, null, null, null, 1500), 0) })
        {
            var left = PartFacts.Fields("psu", s.Kind).Where(f => !s.Facts.ContainsKey(f)).ToList();
            if (left.Count > 0) yield return $"the power supply \"{s.Name}\" left out {string.Join(", ", left)}";
            if (s.Name == "Back-UPS 700" && (s.Facts["psu.upsLeft"].ToString() != "25 min" || s.Has("psu.upsHolds"))) yield return "a UPS was read wrong";
        }
    }
}
