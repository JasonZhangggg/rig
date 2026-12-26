// What runs the PC's fans: the board's sensor chip and any cooler or fan hub on USB, as LibreHardwareMonitor finds them.
// How fast each turns now is the live sensors' to say. A header can't tell Rig what's plugged into it, the slowest that fan
// can go, or whether it may stop.

using LibreHardwareMonitor.Hardware;

namespace Rig.Helper;

public static class FanFacts
{
    static T? Try<T>(Func<T?> read) { try { return read(); } catch (Exception) { return default; } }

    /// A fan sensor: its name, what reads it, and whether that part has a matching control (how much power the fan gets).
    public sealed record Fan(string Name, string By, bool Power, bool OnBoard);

    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner)
    {
        var all = Try(() => hw.Hardware.ToList()) ?? [];
        var chips = all.Where(h => h.HardwareType == HardwareType.Motherboard).SelectMany(h => h.SubHardware).Where(h => h.HardwareType is HardwareType.SuperIO or HardwareType.EmbeddedController).ToList();
        var coolers = all.Where(h => h.HardwareType == HardwareType.Cooler).ToList();
        static IEnumerable<Fan> Of(IHardware h, bool board) => h.Sensors.Where(x => x.SensorType == SensorType.Fan).Select(x => new Fan(x.Name, h.Name, h.Sensors.Any(y => y.SensorType == SensorType.Control && y.Index == x.Index), board));
        var fans = chips.SelectMany(h => Of(h, true)).Concat(coolers.SelectMany(h => Of(h, false))).Concat(all.Where(h => h.HardwareType is HardwareType.GpuNvidia or HardwareType.GpuAmd or HardwareType.GpuIntel).SelectMany(h => Of(h, false))).ToList();
        // The chip is found only through the sensor driver, with admin rights.
        var why = !Try(() => Native.IsAdmin()) ? (No.Admin, null) : Try(() => Sensors.Driver().Installed) != true ? (No.PawnIO, null) : (No.Unsupported, (string?)"This PC's board doesn't let programs read its fans. Most laptops don't");
        yield return Sheet(chips.Select(h => h.Name).ToList(), coolers.Select(h => h.Name).ToList(), fans, why);
    }

    public static FactSheet Sheet(List<string> chips, List<string> coolers, List<Fan> fans, (string Why, string? Say) none)
    {
        var s = new FactSheet("fans", "fans", "Fans", main: true);
        if (chips.Count > 0) s.Put("fans.chip", string.Join(", ", chips)); else s.Why("fans.chip", none.Why, none.Say);
        if (fans.Any(f => f.OnBoard)) s.Put("fans.headers", (double)fans.Count(f => f.OnBoard)); else s.Why("fans.headers", chips.Count > 0 ? No.Unsupported : none.Why, chips.Count > 0 ? "The chip lists none" : none.Say);
        if (coolers.Count > 0) s.Put("fans.cooler", string.Join(", ", coolers)); else s.Why("fans.cooler", No.Unsupported, "None that Rig knows how to read");
        if (fans.Count > 0) s.Table("fans.list", ["Fan", "Read by", "Power shown"], fans.Select(f => new object?[] { f.Name, f.By, f.Power })); else s.Why("fans.list", none.Why, none.Say);
        return s;
    }

    public static IEnumerable<string> SelfChecks()
    {
        var s = Sheet(["Nuvoton NCT6797D"], [], [new("Fan #1", "Nuvoton NCT6797D", true, true), new("GPU Fan 1", "NVIDIA GeForce RTX 3070", true, false)], (No.Admin, null));
        if (s.Facts["fans.headers"].ToString() != "1" || !s.Has("fans.list")) yield return "the board's fan headers were counted wrong";
        var bare = Sheet([], [], [], (No.PawnIO, null));
        if (PartFacts.Fields("fans").Any(f => !s.Facts.ContainsKey(f) || !bare.Facts.ContainsKey(f))) yield return "a fan fact was left out";
    }
}
