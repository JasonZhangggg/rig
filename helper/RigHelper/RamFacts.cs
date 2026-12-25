// The memory's facts for its sheet, as CPU-Z's Memory and SPD tabs and HWiNFO show them: one unit for all of it and one
// for each stick. The board's SMBIOS table says what is in which slot and how fast it runs; the sticks' own SPD chips
// (SpdRead, Spd) say the rest. Laptops with memory soldered on have no such chip, and say so.

using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using LibreHardwareMonitor.Hardware;

namespace Rig.Helper;

public static class RamFacts
{
    [StructLayout(LayoutKind.Sequential)] struct MEMORYSTATUSEX { public uint length, load; public ulong total, available, totalPage, availablePage, totalVirtual, availableVirtual, extended; }
    [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX status);

    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner)
    {
        var status = new MEMORYSTATUSEX { length = (uint)Marshal.SizeOf<MEMORYSTATUSEX>() };
        long? usable = GlobalMemoryStatusEx(ref status) ? (long)(status.total >> 20) : null;
        var table = SmBios.Read();
        var devices = Devices(table);
        bool removable = devices.Any(d => !d.Soldered);
        var chips = removable ? SpdRead.Chips(devices.Where(d => !d.Soldered).Select(d => d.Type).FirstOrDefault(t => t != null)) : [];
        var why = !removable ? (No.Unsupported, Soldered)
            : !Native.IsAdmin() ? (No.Admin, null)
            : !Sensors.Driver().Installed ? (No.PawnIO, null)
            : (No.Unsupported, (string?)"This board doesn't let programs read the stick's own chip");
        CpuId? cpu = null;
        try { cpu = CpuId.Here(); } catch (Exception) { }
        string? rate = cpu != null && Native.IsAdmin() && devices.All(d => d.Type is "DDR4" or "DDR5") ? AmdMemory.Read(cpu, devices.Select(d => d.Now).Where(x => x != null).DefaultIfEmpty(null).Min()) : null;
        var clocks = cpu?.Amd == true ? hw.Hardware.Where(h => h.HardwareType == HardwareType.Cpu).SelectMany(h => h.Sensors).Where(s => s.SensorType == SensorType.Clock).Select(s => (s.Name, s.Value)) : [];
        return Units(table, chips, why, usable, cpu?.Amd == true, rate, ControllerClock(clocks));
    }

    /// The memory controller's and the fabric's clock, on Ryzens whose table the sensor library knows. Null when it gives neither.
    public static string? ControllerClock(IEnumerable<(string Name, float? Value)> clocks)
    {
        float? Of(string name) => clocks.Where(c => c.Name == name && c.Value is > 100 and < 10_000).Select(c => c.Value).FirstOrDefault();
        var said = new[] { ("UCLK", Of("Uncore")), ("FCLK", Of("Fabric")) }.Where(x => x.Item2 != null).Select(x => $"{x.Item1} {Math.Round(x.Item2!.Value)} MHz").ToList();
        return said.Count > 0 ? string.Join(", ", said) : null;
    }

    const string Soldered = "Soldered memory has no chip of its own to read this from";

    // ----- What the board says (SMBIOS types 16 and 17, DSP0134 7.17 and 7.18) -----

    /// A filled slot. The speed is the one it runs at, in MT/s; volts are the board's own claim. SMBIOS has a "maximum
    /// capable" speed too, but boards write the overclocked one there, so nothing is taken from it: core works out the
    /// rated speed from the stick's own lists or its part number (derive/ram.ts).
    public sealed record Device(string? Slot, string? Bank, long SizeMb, string? Type, string? Form, bool Soldered, int? DataWidth, int? Ranks, int? Now, string? Maker, string? Serial, string? Part, double? MinVolts, double? MaxVolts, double? Volts);

    public static List<Device> Devices(SmBios.Table? table) => table?.Of(17).Select(Of).Where(d => d != null).Select(d => d!).ToList() ?? [];

    static Device? Of(SmBios.Structure s)
    {
        // 7FFFh: too big for the field, so it's in the longer one, in MB. The top bit says the figure is in KB.
        long size = s.W(12) switch { null or 0 or 0xFFFF => 0, 0x7FFF => (s.D(28) ?? 0) & 0x7FFFFFFF, ushort w when (w & 0x8000) != 0 => (w & 0x7FFF) / 1024, ushort w => w };
        if (size <= 0) return null;
        string? type = s.B(18) switch { 0x12 => "DDR", 0x13 => "DDR2", 0x18 => "DDR3", 0x1A => "DDR4", 0x1B => "LPDDR", 0x1C => "LPDDR2", 0x1D => "LPDDR3", 0x1E => "LPDDR4", 0x20 => "HBM", 0x21 => "HBM2", 0x22 => "DDR5", 0x23 => "LPDDR5", 0x24 => "HBM3", _ => null };
        string? form = s.B(14) switch { 3 => "SIMM", 5 => "Chip", 8 => "Proprietary card", 9 => "DIMM", 11 => "Row of chips", 13 => "SO-DIMM", 15 => "FB-DIMM", 16 => "Die", 17 => "CAMM", _ => null };
        // Low-power memory comes on sticks only as a CAMM; everything else with it is soldered on.
        bool soldered = s.B(14) is 5 or 11 or 16 || type?.StartsWith("LP", StringComparison.Ordinal) == true && s.B(14) != 17;
        int? Speed(int at, int wide) => s.W(at) switch { null or 0 => null, 0xFFFF => (int?)(s.D(wide) & 0x7FFFFFFF), ushort w => w } is int v && v is > 0 and < 30000 ? Mts(v, type) : null;
        double? Volt(int at) => s.W(at) is ushort mv && mv is >= 500 and <= 3000 ? mv / 1000.0 : null;
        int? width = s.W(10) is ushort b && b is >= 8 and <= 128 ? b : null, ranks = (s.B(27) & 15) is int r and > 0 ? r : null;
        return new Device(s.S(16), s.S(17), size, type, form, soldered, width, ranks, Speed(32, 88), s.S(23), s.S(24), s.S(26), Volt(34), Volt(36), Volt(38));
    }

    /// The slots a stick can go in, in the board's order, each with what it holds. Empty when the board leaves any without a name.
    public static List<(string Slot, string? Bank, Device? Held)> Slots(SmBios.Table? table)
    {
        var arrays = table?.Of(16).Where(a => a.B(5) == 3).ToList() ?? [];
        // An empty slot can't say its form, so the ones that hold a soldered chip decide: a board with any has its slots listed only when they hold a stick.
        var all = table?.Of(17).Select(s => (s.S(16), s.S(17), Of(s))).Where(x => x.Item3?.Soldered != true).ToList() ?? [];
        if (all.All(x => x.Item3 == null) || all.Count > arrays.Sum(a => a.W(13) ?? 0) || all.Any(x => x.Item1 == null) || all.Select(x => (x.Item1, x.Item2)).Distinct().Count() < all.Count) return [];
        return all.Select(x => (x.Item1!, x.Item2, x.Item3)).ToList();
    }

    /// Older firmware gives the clock in MHz where the standard asks for transfers, twice as many. DDR4 starts at 1600 and
    /// DDR5 at 3200, so anything lower is a clock.
    static int Mts(int v, string? type) => type is "DDR4" && v < 1600 || type is "DDR5" && v < 3200 ? v * 2 : v;

    /// Which channel a slot is on, from the names boards give them: "ChannelA-DIMM1", "DIMM_A2", "P0 CHANNEL B",
    /// "Controller1-ChannelA". Null when the names don't say.
    public static string? Channel(string? slot, string? bank)
    {
        foreach (string? s in new[] { slot, bank })
        {
            if (s == null) continue;
            var m = Regex.Match(s, @"Channel[ _-]?([A-H]|\d)|DIMM[ _-]?([A-H])[ _-]?\d?\b|^([A-H])\d$", RegexOptions.IgnoreCase);
            if (!m.Success) continue;
            var c = Regex.Match(s, @"(?:Controller|MC|Node|CPU|\bP)[ _-]?(\d)", RegexOptions.IgnoreCase);
            return $"{(c.Success ? c.Groups[1].Value : "0")}{m.Groups.Values.Skip(1).First(g => g.Success).Value.ToUpperInvariant()}";
        }
        return null;
    }

    /// How wide the road to the processor is, in bits, and how it's put. Null when the slots' names don't say.
    public static (int Bits, string Words)? Width(IReadOnlyList<Device> devices)
    {
        var channels = devices.Select(d => Channel(d.Slot, d.Bank)).ToList();
        if (devices.Count == 0 || channels.Contains(null)) return null;
        int count = channels.Distinct().Count();
        bool low = devices[0].Type?.StartsWith("LP", StringComparison.Ordinal) == true;
        // A stick is 64 bits wide whatever else it carries; soldered chips are narrower, and only the board knows how much.
        if (low && devices[0].DataWidth == null) return null;
        int each = low ? devices[0].DataWidth!.Value : 64, bits = count * each;
        string? mode = bits switch { 64 => "Single channel", 128 => "Dual channel", 192 => "Triple channel", 256 => "Quad channel", 384 when !low => "Six channels", 512 when !low => "Eight channels", 768 when !low => "Twelve channels", _ => null };
        if (mode == null) return null;
        // DDR5 splits each stick's 64 bits into two halves that work on their own.
        return (bits, devices[0].Type == "DDR5" ? $"{mode} ({count * 2} × 32-bit)" : $"{mode} ({count} × {each}-bit)");
    }

    // ----- Putting the two together -----

    static string Hex(string? s) => Regex.Replace(s ?? "", "[^0-9A-Fa-f]", "").TrimStart('0').ToUpperInvariant();

    /// Which SPD chip is which slot's: by serial number, which boards write either way round, and otherwise in order among
    /// sticks with the same part number. A slot with no sure match gets none.
    public static Spd.Stick?[] Match(IReadOnlyList<Device> devices, IReadOnlyList<Spd.Stick> chips)
    {
        var found = new Spd.Stick?[devices.Count];
        var left = chips.ToList();
        for (int i = 0; i < devices.Count; i++)
        {
            string serial = Hex(devices[i].Serial);
            var hit = serial.Length < 4 ? null : left.FirstOrDefault(c => c.Serial != null && (Hex(c.Serial) == serial || Hex(string.Concat(c.Serial.Chunk(2).Reverse().Select(x => new string(x)))) == serial));
            if (hit != null) { found[i] = hit; left.Remove(hit); }
        }
        foreach (var part in devices.Select((d, i) => (d, i)).Where(x => found[x.i] == null).GroupBy(x => x.d.Part))
        {
            var slots = part.ToList();
            var same = left.Where(c => part.Key != null ? c.Part != null && (c.Part.StartsWith(part.Key, StringComparison.OrdinalIgnoreCase) || part.Key.StartsWith(c.Part, StringComparison.OrdinalIgnoreCase)) : devices.Count == chips.Count).ToList();
            if (same.Count != slots.Count) continue;
            for (int i = 0; i < slots.Count; i++) { found[slots[i].i] = same[i]; left.Remove(same[i]); }
        }
        return found;
    }

    /// The stick's own profile for the speed the memory runs at. When a faster profile and a standard speed share one, the
    /// voltage tells them apart, and with neither saying it's null. A stick with both XMP and EXPO is on the one its
    /// processor's maker made, which is what boards offer.
    public static Spd.Speed? InUse(int? now, double? volts, Spd.Stick? stick, bool amd = false)
    {
        if (now is not int rate || stick == null) return null;
        bool Near(Spd.Speed s) => Math.Abs(s.Rate - rate) <= rate * 0.012;
        var fast = stick.Profiles.Where(Near).OrderByDescending(p => p.Name.StartsWith("EXPO", StringComparison.Ordinal) == amd).ToList();
        var plain = stick.Jedec.FirstOrDefault(Near);
        if (fast.Count == 0) return plain;
        if (plain != null)
        {
            if (volts == null || fast[0].Volts is not double v || v - plain.Volts < 0.04) return null;
            if (Math.Abs(volts.Value - v) > 0.03) return null;
        }
        return fast[0];
    }

    static string Listed(Spd.Stick s, Spd.Speed p) => $"{s.Type}-{p.Rate}";

    static readonly string[] fromChip =
    [
        "ram.made", "ram.place", "ram.revision", "ram.chipMaker", "ram.chipRevision", "ram.die", "ram.dies", "ram.width", "ram.banks", "ram.address", "ram.stickEcc", "ram.xmp", "ram.expo", "ram.profiles",
        "ram.jedecMax", "ram.jedec", "ram.cas", "ram.nominal", "ram.pmic", "ram.sensor", "ram.spreader", "ram.height", "ram.thickness", "ram.times", "ram.spdRevision", "ram.checksum", "ram.bus", "ram.ranks", "ram.serial",
    ];

    /// The units from what was read, so the self-test can check them on made-up PCs.
    public static List<FactSheet> Units(SmBios.Table? table, IReadOnlyList<SpdRead.Chip> chips, (string Why, string? Say) noChip, long? usableMb, bool amd = false, string? commandRate = null, string? controller = null)
    {
        var devices = Devices(table);
        var read = chips.Select(c => (chip: c, stick: Spd.Read(c.Data))).Where(x => x.stick != null).ToList();
        var sticks = devices.Where(d => !d.Soldered).ToList();
        var match = Match(sticks, read.Select(x => x.stick!).ToList());
        var units = new List<FactSheet> { Whole(table, devices, match, noChip, usableMb, amd, commandRate, controller) };
        for (int i = 0; i < sticks.Count; i++)
        {
            var own = match[i];
            string name = string.Join(" ", new[] { own?.Maker ?? Maker(sticks[i].Maker), own?.Part ?? sticks[i].Part }.Where(x => x != null));
            var u = new FactSheet("ram", sticks[i].Slot is string slot ? $"{slot} {sticks[i].Bank}".Trim() : $"stick {i + 1}", name.Length > 0 ? name : sticks[i].Slot ?? $"Stick {i + 1}", kind: "stick");
            Stick(u, sticks[i], own, own == null ? null : read.First(x => ReferenceEquals(x.stick, own)).chip, chips.Count == 0 ? noChip : (No.Failed, "The board and the stick's own chip don't agree on which is which"));
            units.Add(u);
        }
        // Soldered chips have nothing of their own to tell apart: one unit for all of them.
        var on = devices.Where(d => d.Soldered).ToList();
        if (on.Count > 0)
        {
            var u = new FactSheet("ram", "soldered", "Soldered memory", kind: "soldered");
            Stick(u, on[0] with { Slot = "Soldered to the board", Bank = null, SizeMb = on.Sum(d => d.SizeMb), Form = on.Count > 1 ? $"{on.Count} parts of {Gb(on[0].SizeMb)} each" : on[0].Form, Serial = null }, null, null, (No.Unsupported, Soldered));
            units.Add(u);
        }
        return units;
    }

    static string Gb(long mb) => mb >= 1024 ? $"{mb / 1024.0:0.#} GB" : $"{mb} MB";

    /// A board often gives the maker as its code ("04CD") or not at all.
    static string? Maker(string? s) => s == null || s.StartsWith("Unknown", StringComparison.OrdinalIgnoreCase) ? null
        : Regex.IsMatch(s, "^[0-9A-Fa-f]{4}(0{4,})?$") ? Spd.MakerOf(Convert.ToInt32(s[..2], 16), Convert.ToInt32(s[2..4], 16)) : s;

    // Intel's need PawnIO's IntelMCHBAR module, whose signed build the sensors' library doesn't carry (0.2.11). AMD's command
    // rate is read (AmdMemory); where the rest are kept isn't in a source Rig can cite.
    const string InProcessor = "Kept in the processor's memory controller, which Rig can't read yet";

    static FactSheet Whole(SmBios.Table? table, List<Device> all, Spd.Stick?[] match, (string Why, string? Say) noChip, long? usableMb, bool amdCpu, string? commandRate, string? controller)
    {
        var u = new FactSheet("ram", "all", "Memory", main: true, kind: "all");
        const string quiet = "The board doesn't say what memory is in it";
        long total = all.Sum(d => d.SizeMb);
        u.Put("ram.total", total > 0 ? total : usableMb);
        void Say(string field, string? v, string why, string? say = null) { if (v != null) u.Put(field, v); else u.Why(field, why, say); }
        var first = all.FirstOrDefault();
        Say("ram.type", first?.Type ?? match.FirstOrDefault(m => m != null)?.Type, No.Unsupported, quiet);
        Say("ram.sticks", all.Count == 0 ? null : string.Join(" + ", all.GroupBy(d => d.SizeMb).Select(g => $"{g.Count()} × {Gb(g.Key)}")) + (all.All(d => d.Soldered) ? ", soldered on" : ""), No.Unsupported, quiet);
        // Only the system's own memory counts, not a graphics chip's or a cache's (use 3), and soldered chips aren't slots.
        var arrays = table?.Of(16).Where(a => a.B(5) == 3).ToList() ?? [];
        int slots = arrays.Sum(a => a.W(13) ?? 0), used = all.Count(d => !d.Soldered);
        Say("ram.slots", used > 0 && slots >= used ? $"{used} of {slots}" : null, No.Unsupported, all.Count > 0 && used == 0 ? "None: the memory is soldered on" : "The board doesn't say how many slots it has");
        // Every slot by the board's own name, free ones too, so the page can say which are free.
        var named = Slots(table);
        if (named.Count > 0) u.Table("ram.slotMap", ["Slot", "Bank", "MB", "Stick"], named.Select(x => new object?[] { x.Slot, x.Bank, x.Held?.SizeMb, x.Held?.Part }));
        else u.Why("ram.slotMap", No.Unsupported, all.Count > 0 && used == 0 ? "None: the memory is soldered on" : "The board doesn't name its slots");
        var width = Width(all);
        Say("ram.channels", width?.Words, No.Unsupported, "The board's slot names don't say which channel each is on");
        // Boards run every stick at one speed; when they claim different ones, the slowest is the real one.
        int? now = all.Select(d => d.Now).Where(x => x != null).DefaultIfEmpty(null).Min();
        if (now is int s) u.Put("ram.speed", (long)s); else u.Why("ram.speed", No.Unsupported, "The board doesn't say how fast the memory runs");
        double? volts = all.Select(d => d.Volts).FirstOrDefault(v => v != null);
        if (volts is double vv) u.Put("ram.voltage", vv); else u.Why("ram.voltage", No.Unsupported, "The board doesn't say");

        var stick = match.FirstOrDefault(m => m != null);
        if (stick == null) u.WhyAll(["ram.profile", "ram.fast", "ram.timings"], noChip.Why, noChip.Say);
        else
        {
            var best = stick.Profiles.OrderByDescending(p => p.Rate).FirstOrDefault();
            bool amd = Regex.IsMatch(table?.First(4)?.S(7) ?? "", "AMD|Advanced Micro", RegexOptions.IgnoreCase);
            // One profile is said for all of it only where every stick read lists the same one for this speed.
            var each = match.Where(m => m != null).Select(m => InUse(now, volts, m, amd)).ToList();
            bool alike = each.All(x => x?.Name == each[0]?.Name && x?.Timings == each[0]?.Timings);
            if (alike && each[0] is { } p)
            {
                bool fast = p.Name != "JEDEC";
                u.Put("ram.profile", fast ? $"{p.Name}, {Listed(stick, p)}" : best != null ? $"Standard speed, {Listed(stick, p)}. {best.Name} is {Listed(stick, best)}" : $"Standard speed, {Listed(stick, p)}");
                u.Put("ram.timings", p.Timings);
                if (best != null) u.Put("ram.fast", fast); else u.Why("ram.fast", No.Unsupported, "These sticks have no faster profile");
            }
            else
            {
                // Between profiles, or on two at once.
                string say = now == null ? "The board doesn't say how fast the memory runs"
                    : !alike ? "The sticks list different timings for this speed"
                    : stick.Profiles.Any(p => Math.Abs(p.Rate - now.Value) < 50) ? "Two of the sticks' profiles share this speed, and the board doesn't say which is on"
                    : "The speed now is in none of the sticks' profiles, so it was likely set by hand";
                u.WhyAll(["ram.profile", "ram.timings"], No.Unsupported, say);
                // Faster than its standard speeds isn't a profile: it can be set by hand.
                u.Why("ram.fast", No.Unsupported, best == null ? "These sticks have no faster profile" : say);
            }
        }
        if (used > 1) u.Put("ram.alike", all.Where(d => !d.Soldered).Select(d => (d.SizeMb, d.Part, d.Maker)).Distinct().Count() == 1);
        else u.Why("ram.alike", No.Unsupported, used == 1 ? "There is only one stick" : all.Count > 0 ? "The memory is soldered on" : quiet);

        u.Put("ram.usable", usableMb);
        if (usableMb is long can && total >= can) u.Put("ram.reserved", total - can); else u.Why("ram.reserved", No.Unsupported, quiet);

        // In KB, or 80000000h when it's in the longer field, in bytes.
        long max = arrays.Sum(a => a.D(7) switch { null => 0L, 0x80000000 => (long)((a.Q(15) ?? 0) >> 20), uint kb => kb >> 10 });
        if (max >= total && max is > 0 and <= 64L << 20) u.Put("ram.max", max); else u.Why("ram.max", No.Unsupported, "The board doesn't say");
        Say("ram.ecc", (arrays.FirstOrDefault()?.B(6)) switch { 3 => "None", 4 => "Parity", 5 => "Fixes single-bit errors", 6 => "Fixes multi-bit errors", 7 => "Checksum", _ => null }, No.Unsupported, "The board doesn't say");
        if (commandRate != null) u.Put("ram.cr", commandRate);
        if (controller != null) u.Put("ram.uncore", controller);
        if (amdCpu) u.Why("ram.gear", No.Unsupported, "Gears are Intel's");
        u.WhyAll(["ram.live", "ram.cr", "ram.gear", "ram.uncore"], No.Unsupported, InProcessor);
        return u;
    }

    static void Stick(FactSheet u, Device d, Spd.Stick? s, SpdRead.Chip? chip, (string Why, string? Say) noChip)
    {
        const string silent = "The board doesn't say", unsaid = "The stick doesn't say";
        void Board(string field, string? v) { if (v != null) u.Put(field, v); else u.Why(field, No.Unsupported, silent); }
        void Volts(string field, double? v) { if (v is double x) u.Put(field, x); else u.Why(field, No.Unsupported, silent); }
        void Rate(string field, int? v) { if (v is int x) u.Put(field, (long)x); else u.Why(field, No.Unsupported, silent); }
        Board("ram.slot", d.Slot);
        Board("ram.bank", d.Bank);
        u.Put("ram.size", d.SizeMb);
        Board("ram.kind", d.Type ?? s?.Type);
        Board("ram.form", s?.Form ?? d.Form);
        Rate("ram.now", d.Now);
        Board("ram.maker", s?.Maker ?? Maker(d.Maker));
        Board("ram.part", s?.Part ?? d.Part);
        // The rest is about a stick's own chip, which soldered memory doesn't have.
        if (u.Kind == "soldered") { u.WhyAll(PartFacts.Fields("ram", u.Kind), noChip.Why, noChip.Say); return; }
        if (d.Ranks is int ranks && s == null) u.Put("ram.ranks", (long)ranks);
        if ((s?.Serial ?? d.Serial) is string serial) u.Put("ram.serial", serial);
        Volts("ram.volts", d.Volts);
        Board("ram.range", d.MinVolts is double lo && d.MaxVolts is double hi ? lo == hi ? $"{lo:0.###} V" : $"{lo:0.###} to {hi:0.###} V" : null);
        if (s == null || chip == null) { u.WhyAll(fromChip, noChip.Why, noChip.Say); return; }

        void Own(string field, string? v, string say = unsaid) { if (v != null) u.Put(field, v); else u.Why(field, No.Unsupported, say); }
        void Flag(string field, bool? v, string say = unsaid) { if (v is bool x) u.Put(field, x); else u.Why(field, No.Unsupported, say); }
        void Count(string field, int? v) { if (v is int x) u.Put(field, (long)x); else u.Why(field, No.Unsupported, unsaid); }
        Own("ram.made", s.Made);
        Own("ram.place", s.Location);
        Own("ram.revision", s.Revision);
        Own("ram.chipMaker", s.ChipMaker);
        Own("ram.chipRevision", s.ChipRevision);
        Own("ram.die", s.DieGbit is int gbit ? $"{gbit} Gbit" : null);
        Count("ram.dies", s.Dies);
        Own("ram.width", s.ChipWidth is int w ? $"x{w}" : null);
        Count("ram.ranks", s.Ranks);
        Own("ram.banks", s.BankGroups is int bg && s.Banks is int b ? $"{bg} groups of {b}" : null);
        Own("ram.address", s.Rows is int r && s.Columns is int c ? $"{r} row bits, {c} column bits" : null);
        Flag("ram.stickEcc", s.Ecc);
        Own("ram.xmp", s.Xmp, "This stick has no XMP profile");
        Own("ram.expo", s.Expo, s.Type == "DDR5" ? "This stick has no EXPO profile" : "EXPO came with DDR5");
        if (s.Profiles.Count > 0) Speeds("ram.profiles", s.Profiles); else u.Why("ram.profiles", No.Unsupported, "This stick has only the standard speeds");
        if (s.Jedec.Count > 0) { u.Put("ram.jedecMax", (long)s.Jedec[0].Rate); Speeds("ram.jedec", s.Jedec); } else u.WhyAll(["ram.jedecMax", "ram.jedec"], No.Unsupported, unsaid);
        if (s.Cas.Count > 0) u.Put("ram.cas", s.Cas.Select(x => x.ToString())); else u.Why("ram.cas", No.Unsupported, unsaid);
        if (s.Volts is double v) u.Put("ram.nominal", v); else u.Why("ram.nominal", No.Unsupported, unsaid);
        Own("ram.pmic", s.Pmic, s.Type == "DDR5" ? unsaid : "Only DDR5 sticks have one");
        u.Put("ram.sensor", s.Sensor == true || chip.Sensor);
        Flag("ram.spreader", s.Spreader, "DDR4 sticks for home PCs don't record it");
        Own("ram.height", s.Height);
        Own("ram.thickness", s.Thickness);
        var times = s.Times.Where(t => t.Ns > 0).ToList();
        if (times.Count > 0) u.Table("ram.times", ["Time", "Nanoseconds"], times.Select(t => new object?[] { t.Name, Math.Round(t.Ns, 3) })); else u.Why("ram.times", No.Unsupported, unsaid);
        Own("ram.spdRevision", s.SpdRevision);
        Flag("ram.checksum", s.ChecksumOk);
        u.Put("ram.bus", $"{chip.Address:X2}h");
        u.Why("ram.serial", No.Unsupported, unsaid);

        void Speeds(string field, List<Spd.Speed> list) => u.Table(field, ["Profile", "Speed", "CL-tRCD-tRP-tRAS", "tRC", "tRFC", list.Any(p => p.Rails != null) ? "VDD / VDDQ / VPP" : "Voltage", "Real wait"],
            list.Select(p => new object?[] { p.Name == "JEDEC" ? "Standard" : p.Name, $"{s.Type}-{p.Rate}", p.Timings, p.Rc > 0 ? p.Rc : null, p.Rfc, p.Rails ?? (p.Volts is double x ? $"{x:0.00#} V" : null), $"{p.Latency:0.##} ns" }));
    }

    // ----- Self-checks -----

    /// A filled slot for the self-tests, in DSP0134's order from offset 04h.
    static byte[] Slot(ushort handle, int mb, byte form, byte type, int rated, int now, int mv, string slot, string bank, string maker, string serial, string part, int width = 64)
    {
        static byte[] W(int v) => BitConverter.GetBytes((ushort)v);
        return SmBios.Build(17, handle, [.. W(7), .. W(0xFFFE), .. W(width), .. W(width), .. W(mb), form, 0, 1, 2, type, .. W(0x80), .. W(rated), 3, 4, 0, 5, 1, 0, 0, 0, 0, .. W(now), .. W(1200), .. W(1350), .. W(mv)], slot, bank, maker, serial, part);
    }
    static byte[] Array(int count, uint maxKb) => SmBios.Build(16, 7, [3, 3, 3, .. BitConverter.GetBytes(maxKb), 0xFE, 0xFF, (byte)count, 0]);

    public static IEnumerable<string> SelfChecks()
    {
        foreach (var (slot, bank, want) in new (string?, string?, string?)[] { ("ChannelA-DIMM1", "BANK 0", "0A"), ("DIMMA2", "P0_Node0_Channel0_Dimm1", "0A"), ("DIMM_B1", null, "0B"), ("DIMM 1", "P0 CHANNEL B", "0B"), ("Controller1-ChannelA-DIMM0", "BANK 0", "1A"), ("B2", null, "0B"), ("DIMM 0", "BANK 0", null), (null, null, null) })
            if (Channel(slot, bank) != want) yield return $"the memory slot \"{slot}\" ({bank}) is on channel {Channel(slot, bank) ?? "none"}, not {want ?? "none"}";

        string Of(FactSheet u, string f) => u.Facts.TryGetValue(f, out var v) ? v.ToJsonString() : "missing";
        IEnumerable<string> Gaps(string pc, List<FactSheet> units) => units.SelectMany(u => PartFacts.Fields("ram", u.Kind).Where(f => !u.Facts.ContainsKey(f)).Select(f => $"{pc}: memory \"{u.Id}\" left out {f}"));

        // Two sticks of a DDR4-3000 kit on an MSI board, which gives their clock in MHz and their serial numbers backwards.
        var kit = SmBios.Parse(SmBios.Wrap(3, 2, Array(4, 64 << 20),
            Slot(8, 8192, 9, 0x1A, 2133, 1500, 1350, "ChannelA-DIMM1", "BANK 1", "Corsair", "04030201", "CMK16GX4M2B3000C15"),
            SmBios.Build(17, 9, [7, 0, 0xFE, 0xFF, 0, 0, 0, 0, 0, 0, 2, 0, 1, 0, 2], "ChannelA-DIMM0"),
            Slot(10, 8192, 9, 0x1A, 2133, 1500, 1350, "ChannelB-DIMM1", "BANK 3", "Corsair", "14030201", "CMK16GX4M2B3000C15")));
        SpdRead.Chip[] chips = [new(0x51, Spd.SampleDdr4("01020314"), true), new(0x53, Spd.SampleDdr4("01020304"), false)];
        var units = Units(kit, chips, (No.Failed, null), 16_310);
        foreach (string p in Gaps("a DDR4 kit", units)) yield return p;
        if (units.Count != 3) yield return $"a kit of two sticks gave {units.Count} units";
        else
        {
            foreach (var (f, want) in new[] { ("ram.total", "16384"), ("ram.speed", "3000"), ("ram.timings", "\"15-17-17-35\""), ("ram.profile", "\"XMP 1, DDR4-3000\""), ("ram.fast", "true"), ("ram.alike", "true"), ("ram.slots", "\"2 of 4\""), ("ram.reserved", "74"), ("ram.max", "65536"), ("ram.ecc", "\"None\"") })
                if (Of(units[0], f) != want) yield return $"the DDR4 kit's {f} is {Of(units[0], f)}, not {want}";
            if (!Of(units[0], "ram.channels").Contains("Dual channel")) yield return $"the DDR4 kit's channels read as {Of(units[0], "ram.channels")}";
            if (Slots(kit) is not [{ Slot: "ChannelA-DIMM1", Held.SizeMb: 8192 }, { Slot: "ChannelA-DIMM0", Held: null }, { Slot: "ChannelB-DIMM1" }]) yield return "the board's slots read wrong";
            // The stick in the first slot is the one at 53h: its serial number says so.
            if (Of(units[1], "ram.bus") != "\"53h\"" || Of(units[1], "ram.serial") != "\"01020304\"" || Of(units[2], "ram.bus") != "\"51h\"") yield return "the sticks' own chips went to the wrong slots";
            if (Of(units[1], "ram.jedecMax") != "2133" || Of(units[1], "ram.sensor") != "false" || Of(units[2], "ram.sensor") != "true") yield return "the DDR4 stick's own figures read wrong";
        }
        // The same kit left at its standard speed, and with no way to its chips.
        var slow = kit! with { All = kit!.All.Select(s => { if (s.Type != 17 || s.W(12) == 0) return s; var d = s.Data.ToArray(); BitConverter.GetBytes((ushort)2133).CopyTo(d, 32); BitConverter.GetBytes((ushort)1200).CopyTo(d, 38); return s with { Data = d }; }).ToList() };
        if (Units(slow, chips, (No.Failed, null), 16_310)[0] is var w && (Of(w, "ram.fast") != "false" || !Of(w, "ram.profile").Contains("XMP 1 is DDR4-3000"))) yield return $"a kit at its standard speed reads as {Of(w, "ram.profile")}";
        if (Maker("859B") != "Crucial" || Maker("04CD") != "G.Skill") yield return $"the maker code 859B reads as {Maker("859B")}";
        // The same kit set by hand past its profile, on a board that writes that speed as the sticks' own too.
        var pushed = kit with { All = kit.All.Select(s => { if (s.Type != 17 || s.W(12) == 0) return s; var d = s.Data.ToArray(); BitConverter.GetBytes((ushort)3333).CopyTo(d, 21); BitConverter.GetBytes((ushort)3333).CopyTo(d, 32); return s with { Data = d }; }).ToList() };
        var hand = Units(pushed, chips, (No.Failed, null), 16_310);
        if (Of(hand[0], "ram.speed") != "3333" || !Of(hand[0], "ram.fast").Contains("set by hand") || !Of(hand[0], "ram.profile").Contains("set by hand")) yield return $"a kit overclocked by hand reads as {Of(hand[0], "ram.profile")}, XMP {Of(hand[0], "ram.fast")}";
        if (hand.Any(u => u.Facts.ContainsKey("ram.ratedSpeed"))) yield return "the board's speed was given as the sticks' rated one";
        if (ControllerClock([("Core #1", 5000f), ("Uncore", 3000.2f), ("Fabric", 2000f)]) != "UCLK 3000 MHz, FCLK 2000 MHz" || ControllerClock([("Uncore", 0f), ("Fabric", null)]) != null) yield return "the memory controller's clock reads wrong";
        var none = Units(kit, [], (No.PawnIO, null), 16_310);
        foreach (string p in Gaps("no sensor driver", none)) yield return p;
        if (none.Count != 3 || !Of(none[1], "ram.chipMaker").Contains("pawnio") || Of(none[1], "ram.part") != "\"CMK16GX4M2B3000C15\"") yield return "sticks without their own chip lost what the board says";

        // A laptop with eight soldered LPDDR5 parts of 2 GB, 16 bits each.
        var laptop = SmBios.Parse(SmBios.Wrap(3, 6, [Array(8, 16 << 20), .. Enumerable.Range(0, 8).Select(i => Slot((ushort)(8 + i), 2048, 11, 0x23, 7467, 7467, 500, $"Controller{i / 4}-Channel{(char)('A' + i % 4)}", "BANK 0", "Samsung", "00000000", "K3KL8L80CM-MGCT", 16))]));
        var on = Units(laptop, [], (No.Unsupported, Soldered), 15_900);
        foreach (string p in Gaps("a laptop", on)) yield return p;
        if (on.Count != 2 || !Of(on[0], "ram.channels").Contains("Dual channel (8") || Of(on[1], "ram.size") != "16384" || !Of(on[1], "ram.made").Contains("Soldered memory")) yield return $"the laptop's soldered memory reads as {on.Count} units, {Of(on[0], "ram.channels")}";
        // A PC whose firmware says nothing still gets an answer for every row.
        var bare = Units(null, [], (No.Unsupported, null), 8000);
        foreach (string p in Gaps("no SMBIOS", bare)) yield return p;
        if (bare.Count != 1 || Of(bare[0], "ram.total") != "8000") yield return "a PC with no SMBIOS lost its memory";
        // Two profiles at one speed, one of them a standard speed: only the voltage can tell.
        var both = Spd.Read(Spd.SampleDdr4())! with { Jedec = [new("JEDEC", 3000, 21, 21, 21, 48, 69, 525, 1.2)] };
        if (InUse(6000, 1.35, Spd.Read(Spd.SampleDdr5()), amd: true)?.Name != "EXPO 1" || InUse(6000, 1.4, Spd.Read(Spd.SampleDdr5()))?.Name != "XMP 1") yield return "a DDR5 stick's profile isn't the one its processor's maker made";
        if (InUse(3000, 1.2, both) != null || InUse(3000, 1.35, both)?.Name != "XMP 1" || InUse(2800, 1.35, both) != null) yield return "a speed shared by two memory profiles was put on one of them";
    }
}
