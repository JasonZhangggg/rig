// The live readings LibreHardwareMonitor doesn't have, added after its own by the app's helper (Sensors.cs): a graphics
// card's power rails, what holds its speed back, its decoder and its link (GpuSensors.cs), an Intel processor's limits and
// effective clocks, any processor's clock as Windows counts it, Windows' page file, the figures of Task Manager's Performance
// page (PerfSensors.cs), and what the network adapters move (NetSensors.cs). The background recorder doesn't load this. Only reads, and nothing here is asked
// of a graphics chip that Windows says is powered down.

using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using LibreHardwareMonitor.Hardware;
using LibreHardwareMonitor.PawnIo;

namespace Rig.Helper;

/// One extra reading: its kind and name as in SensorDto, and `Text` for one that answers in words.
public readonly record struct Extra(string Type, string Name, double? Value, string? Text = null);

public sealed class ExtraSensors : IDisposable
{
    public double LastMs { get; private set; }

    readonly Dictionary<IHardware, Unit> units = [];
    IntelLimits? cpu;
    CpuClock? clock;
    bool cpuTried;
    readonly NetSensors net = new();
    readonly PerfSensors perf = new();

    /// One part's extra sensors. A sensor seen once stays in the list, with no value when it gives none, so the page's rows
    /// don't come and go.
    internal sealed class Unit(string id, string hw, string name)
    {
        readonly List<SensorDto> seen = [];
        readonly Dictionary<(string, string), int> at = [];

        public void Add(List<SensorDto> list, IEnumerable<Extra> now)
        {
            for (int i = 0; i < seen.Count; i++) seen[i] = seen[i] with { Value = null, Text = null };
            foreach (var x in now)
            {
                double? v = x.Value is double d && double.IsFinite(d) ? Math.Round(d, Sensors.Digits(x.Type), MidpointRounding.AwayFromZero) : null;
                if (at.TryGetValue((x.Type, x.Name), out int i)) seen[i] = seen[i] with { Value = v, Text = x.Text };
                else if (v != null)
                {
                    at[(x.Type, x.Name)] = seen.Count;
                    // "/rig/" in the id is how the app tells these from the ones the recorder logs too (recorded.ts isExtra).
                    seen.Add(new SensorDto($"{id}/rig/{x.Type}/{Regex.Replace(x.Name.ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-')}", hw, name, x.Type, x.Name, v, null, null, x.Text));
                }
            }
            list.AddRange(seen);
        }

        /// What it gave last, for a part that isn't due.
        public void Again(List<SensorDto> list) => list.AddRange(seen);
    }

    Unit UnitOf(IHardware h, string hw)
    {
        if (!units.TryGetValue(h, out var u)) units[h] = u = new Unit(h.Identifier.ToString(), hw, h.Name);
        return u;
    }

    /// Adds to LibreHardwareMonitor's readings of the same moment. `asleep`: the parts that weren't read, so nothing here asks them either.
    public void Add(List<SensorDto> list, IEnumerable<IHardware> hardware, IReadOnlySet<IHardware> asleep, Pace pace, long now)
    {
        long began = System.Diagnostics.Stopwatch.GetTimestamp();
        var all = hardware.ToList();
        foreach (var gone in units.Keys.Where(k => !all.Contains(k)).ToList()) units.Remove(gone);
        // All of these are live: the speeds, limits and clocks that move from second to second.
        void Live(object key, string name, Action read, Action? again = null) { if (pace.Due(key, name, live: true, now)) pace.Time(key, now, read); else again?.Invoke(); }
        try { Live("counts", "Windows' counts", perf.Collect); } catch (Exception e) when (e is DllNotFoundException or EntryPointNotFoundException) { }
        foreach (var h in all)
        {
            try
            {
                var key = (h, "extra");
                if (GpuPlace.Is(h))
                {
                    var u = UnitOf(h, "gpu");
                    if (asleep.Contains(h) || Beside(h, all, asleep)) { pace.Rest(key); u.Add(list, []); }
                    else Live(key, $"{h.Name} (extra)", () => u.Add(list, GpuSensors.Read(h, list)), () => u.Again(list));
                }
                else if (h.HardwareType == HardwareType.Cpu)
                {
                    var u = UnitOf(h, "cpu");
                    Live(key, $"{h.Name} (extra)", () => u.Add(list, Cpu(h, list).Concat(h == all.First(x => x.HardwareType == HardwareType.Cpu) ? perf.Cpu() : [])), () => u.Again(list));
                }
                else if (h.HardwareType == HardwareType.Memory && h.Name == "Total Memory") UnitOf(h, "memory").Add(list, PageFile.Read().Concat(perf.Memory()));
                else if (h.HardwareType == HardwareType.Storage && DiskList.LhmNumber(h.Identifier.ToString()) is int n)
                {
                    if (!asleep.Contains(h)) perf.PutActivity(list, h.Identifier.ToString() + "/", n);
                    UnitOf(h, "storage").Add(list, perf.DriveOf(n, speeds: !HasSpeeds(h, list)));
                }
            }
            // One part that can't be asked leaves the others and LibreHardwareMonitor's own readings as they are.
            catch (Exception e) when (e is RigException or DllNotFoundException or EntryPointNotFoundException or BadImageFormatException or IOException or UnauthorizedAccessException or InvalidOperationException or ArgumentException) { }
        }
        try { Live("network", "Network adapters", () => net.Add(list), () => net.Again(list)); }
        catch (Exception e) when (e is NetworkInformationException or IOException or UnauthorizedAccessException or InvalidOperationException) { }
        LastMs = System.Diagnostics.Stopwatch.GetElapsedTime(began).TotalMilliseconds;
    }

    /// Whether LibreHardwareMonitor has the drive's own speeds.
    static bool HasSpeeds(IHardware h, List<SensorDto> list) => h.Identifier.ToString() + "/" is var own && list.Any(s => s.Type == "throughput" && s.Id.StartsWith(own, StringComparison.Ordinal) && !s.Id.Contains("/rig/", StringComparison.Ordinal));

    /// Starting a maker's library asks every chip of that maker, so an awake one isn't asked while its sibling rests.
    static bool Beside(IHardware h, List<IHardware> all, IReadOnlySet<IHardware> asleep) => all.Any(x => x != h && x.HardwareType == h.HardwareType && asleep.Contains(x));

    /// A driver was put in or updated: what was opened through the old one is let go of.
    public void GraphicsChanged() => GpuSensors.Forget();

    IEnumerable<Extra> Cpu(IHardware h, IReadOnlyList<SensorDto> list)
    {
        if (!cpuTried)
        {
            cpuTried = true;
            clock = CpuClock.Open();
            if (h.Identifier.ToString().StartsWith("/intelcpu/", StringComparison.Ordinal)) cpu = IntelLimits.Open();
        }
        return (clock?.Read(IntelLimits.Names(list, clock.Cores)) ?? []).Concat(cpu?.Read(list) ?? []);
    }

    public void Dispose() { cpu?.Dispose(); clock?.Dispose(); net.Dispose(); perf.Dispose(); GpuSensors.Forget(); }

    public static IEnumerable<string> SelfChecks()
    {
        var unit = new Unit("/gpu-nvidia/0", "gpu", "NVIDIA GeForce RTX 3070");
        var list = new List<SensorDto>();
        unit.Add(list, [new("power", "PCIe Slot Power", 5.12), new("state", "PerfCap Reason", 16, "Idle"), new("voltage", "Nothing", null)]);
        if (list.Count != 2 || list[0] is not { Id: "/gpu-nvidia/0/rig/power/pcie-slot-power", Value: 5.1 } || list[1] is not { Text: "Idle" }) yield return $"extra sensors are off: {string.Join("; ", list)}";
        // Asleep, the same sensors in the same order, with nothing in them.
        var asleep = new List<SensorDto>();
        unit.Add(asleep, []);
        if (!asleep.Select(s => s.Id).SequenceEqual(list.Select(s => s.Id)) || asleep.Any(s => s.Value != null || s.Text != null)) yield return "a resting chip's extra sensors changed or kept a value";
        // An RTX 3070's memory at rest, 405 over 4, which GPU-Z shows as 101.3.
        var clock = new List<SensorDto>();
        new Unit("/gpu-nvidia/0", "gpu", "x").Add(clock, [new("clock", "GPU Memory Clock", 101.25)]);
        if (clock[0].Value != 101.3) yield return $"a clock of 101.25 MHz was rounded to {clock[0].Value}";
        foreach (var p in StandIn.Checks()) yield return p;
        foreach (var p in IntelLimits.SelfChecks()) yield return p;
        foreach (var p in CpuClock.SelfChecks()) yield return p;
        foreach (var p in PageFile.SelfChecks()) yield return p;
        foreach (var p in NetSensors.SelfChecks()) yield return p;
        foreach (var p in PerfSensors.SelfChecks()) yield return p;
        foreach (var p in GpuSensors.SelfChecks()) yield return p;
    }

    /// A graphics chip that isn't there, to prove that a resting one is never updated.
    sealed class StandIn : IHardware
    {
        public int Updates;
        public ISensor[] Sensors { get; private init; } = [];
        public HardwareType HardwareType => HardwareType.GpuNvidia;
        public Identifier Identifier { get; } = new("gpu-nvidia", "0");
        public string Name { get => "A chip"; set { } }
        public IHardware Parent => null!;
        public IDictionary<string, string> Properties { get; } = new Dictionary<string, string>();
        public IHardware[] SubHardware => [];
        public string GetReport() => "";
        public void Update() => Updates++;
        public void Accept(IVisitor visitor) { }
        public void Traverse(IVisitor visitor) { }
        public event SensorEventHandler? SensorAdded { add { } remove { } }
        public event SensorEventHandler? SensorRemoved { add { } remove { } }

        sealed class Reading(IHardware h, SensorType type, string name, float value) : ISensor
        {
            public IControl Control => null!;
            public IHardware Hardware => h;
            public Identifier Identifier { get; } = new(h.Identifier, type.ToString().ToLowerInvariant(), "0");
            public int Index => 0;
            public bool IsDefaultHidden => false;
            public float? Max => value;
            public float? Min => value;
            public string Name { get => name; set { } }
            public IReadOnlyList<IParameter> Parameters => [];
            public SensorType SensorType => type;
            public float? Value => value;
            public IEnumerable<SensorValue> Values => [];
            public TimeSpan ValuesTimeWindow { get; set; }
            public void ResetMin() { }
            public void ResetMax() { }
            public void ClearValues() { }
            public void Accept(IVisitor visitor) { }
            public void Traverse(IVisitor visitor) { }
        }

        public static IEnumerable<string> Checks()
        {
            ISensor[] sensors = [];
            var chip = new StandIn { Sensors = new ISensor[4] };
            sensors = chip.Sensors;
            sensors[0] = new Reading(chip, SensorType.Temperature, "GPU Core", 45);
            sensors[1] = new Reading(chip, SensorType.SmallData, "GPU Memory Used", 1001);
            sensors[2] = new Reading(chip, SensorType.Voltage, "GPU Core Voltage", 0.8752f);
            sensors[3] = new Reading(chip, SensorType.Load, "D3D 3D", 12);
            List<SensorDto> awake = [], asleep = [];
            Rig.Helper.Sensors.Read(chip, null, awake);
            Rig.Helper.Sensors.Read(chip, null, asleep, resting: true);
            if (chip.Updates != 1) yield return "a resting graphics chip was asked for its readings, which would wake it";
            if (!awake.Select(s => s.Id).SequenceEqual(asleep.Select(s => s.Id)) || asleep.Any(s => s.Name != "D3D 3D" && s.Value != null) || asleep[3].Value != 0) yield return "a resting graphics chip's sensors changed or kept their old values";
            if (awake is not [{ Value: 45 }, { Type: "data", Value: 0.978 }, { Value: 0.875 }, { Value: 12 }]) yield return $"readings are rounded or scaled wrong: {string.Join("; ", awake)}";
        }
    }
}

/// Windows' page files together: how much of them holds something now (EnumPageFiles, psapi.h).
static class PageFile
{
    [StructLayout(LayoutKind.Sequential)] struct Info { public uint Size, Reserved; public nuint Total, InUse, Peak; }
    [UnmanagedFunctionPointer(CallingConvention.Winapi)] [return: MarshalAs(UnmanagedType.Bool)] delegate bool Each(IntPtr context, ref Info info, IntPtr name);
    [DllImport("kernel32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] static extern bool K32EnumPageFilesW(Each each, IntPtr context);

    public static IEnumerable<Extra> Read()
    {
        ulong total = 0, used = 0;
        bool Add(IntPtr context, ref Info i, IntPtr name) { total += i.Total; used += i.InUse; return true; }
        Each add = Add;
        bool ok = K32EnumPageFilesW(add, IntPtr.Zero);
        GC.KeepAlive(add);
        return ok ? Of(total, used, Environment.SystemPageSize) : [];
    }

    internal static IEnumerable<Extra> Of(ulong total, ulong used, int page)
    {
        if (total == 0) yield break;
        const double GB = 1L << 30;
        yield return new("data", "Page File Used", used * (double)page / GB);
        yield return new("data", "Page File Total", total * (double)page / GB);
        yield return new("load", "Page File", 100.0 * used / total);
    }

    public static IEnumerable<string> SelfChecks()
    {
        if (Of(1 << 20, 1 << 18, 4096).ToList() is not [{ Value: 1 }, { Value: 4 }, { Value: 25 }]) yield return "the page file's size reads wrong";
        if (Of(0, 0, 4096).Any()) yield return "a PC with no page file gave one";
    }
}

/// What holds an Intel processor back, and how fast its cores really run on average. Read from registers the PawnIO module in
/// LibreHardwareMonitor lets through: IA32_THERM_STATUS (19Ch), IA32_PACKAGE_THERM_STATUS (1B1h), and the clock counters
/// IA32_MPERF (E7h) and IA32_APERF (E8h), all in Intel's SDM volume 4. It doesn't let MSR_CORE_PERF_LIMIT_REASONS (64Fh)
/// through, which would tell the two power limits apart.
sealed class IntelLimits : IDisposable
{
    readonly IntelMsr msr = new();
    readonly List<CpuTopology.Core> cores;
    readonly Dictionary<int, (long At, ulong Aperf)> before = [];
    readonly double? baseMhz;

    IntelLimits(List<CpuTopology.Core> cores)
    {
        this.cores = cores;
        // MSR_PLATFORM_INFO bits 15:8: the speed it's sold at, over a 100 MHz bus.
        baseMhz = msr.ReadMsr(0xCE, out ulong info) && (info >> 8 & 0xFF) is > 4 and < 100 and var ratio ? ratio * 100.0 : null;
    }

    public static IntelLimits? Open()
    {
        if (!PawnIo.IsInstalled || !Native.IsAdmin() || CpuTopology.Read() is not { Cores.Count: > 0 } top) return null;
        try { return new IntelLimits(top.Cores); }
        catch (Exception) { return null; } // The module didn't load: LibreHardwareMonitor has no core temperatures either.
    }

    /// The status bits of both registers: what holds the clocks down this moment. The bits between are "since it was last cleared".
    const ulong Heat = 1 << 0, Told = 1 << 2, Critical = 1 << 4, Power = 1 << 10, Current = 1 << 12, Shared = 1 << 14;
    const ulong Now = Heat | Told | Critical | Power | Current | Shared;

    internal static string Words(ulong bits)
    {
        var said = new List<string>();
        if ((bits & Critical) != 0) said.Add("Critical temperature");
        else if ((bits & Heat) != 0) said.Add("Temperature limit");
        if ((bits & Told) != 0) said.Add("Told to slow down by the board (PROCHOT)");
        if ((bits & Power) != 0) said.Add("Power limit");
        if ((bits & Current) != 0) said.Add("Current limit");
        if ((bits & Shared) != 0) said.Add("A limit on another part of the chip");
        return said.Count == 0 ? "None" : string.Join(", ", said);
    }

    /// What a clock counter that ran from `a` to `b` in this many milliseconds makes in MHz. It counts only while the core works, so this is the speed with the naps taken out.
    internal static double? Effective(ulong a, ulong b, double ms) => ms > 100 && unchecked(b - a) / ms / 1000 is >= 0 and < 10_000 and var mhz ? mhz : null;

    /// The cores' names as LibreHardwareMonitor gives them ("P-Core #1"), in its order, when it lists as many as Windows does.
    internal static List<string> Names(IReadOnlyList<SensorDto> list, int count)
    {
        var names = list.Where(s => s.Hw == "cpu" && s.Type == "clock" && Regex.IsMatch(s.Name, @"^(?:[PE]-|CPU )?Core #\d+$")).Select(s => s.Name).ToList();
        return names.Count == count ? names : Enumerable.Range(1, count).Select(i => $"Core #{i}").ToList();
    }

    public IEnumerable<Extra> Read(IReadOnlyList<SensorDto> list)
    {
        var names = Names(list, cores.Count);
        var limits = new List<(string Name, ulong Bits)>();
        var speeds = new List<(string Name, double? Mhz)>();
        ulong package = 0;
        bool gotPackage = false;
        for (int i = 0; i < cores.Count; i++)
        {
            int n = i;
            CpuTopology.RunOn(cores[n].On, () =>
            {
                if (n == 0 && msr.ReadMsr(0x1B1, out ulong p) && p != 0) { package = p; gotPackage = true; }
                if (msr.ReadMsr(0x19C, out ulong s) && s != 0) limits.Add((names[n], s & Now));
                if (!msr.ReadMsr(0xE8, out ulong a) || a == 0) return;
                long at = System.Diagnostics.Stopwatch.GetTimestamp();
                speeds.Add((names[n], before.TryGetValue(n, out var was) ? Effective(was.Aperf, a, System.Diagnostics.Stopwatch.GetElapsedTime(was.At, at).TotalMilliseconds) : null));
                before[n] = (at, a);
            });
        }
        return Say(gotPackage ? package & Now : null, limits, speeds, baseMhz, list);
    }

    internal static IEnumerable<Extra> Say(ulong? package, List<(string Name, ulong Bits)> limits, List<(string Name, double? Mhz)> speeds, double? baseMhz, IReadOnlyList<SensorDto> list)
    {
        if (package != null || limits.Count > 0)
        {
            ulong all = limits.Aggregate(package ?? 0, (a, x) => a | x.Bits);
            yield return new("state", "CPU Limit Reasons", all, Words(all));
        }
        if (limits.Count > 1)
        {
            var held = limits.Where(x => x.Bits != 0).ToList();
            yield return new("factor", "Cores Held Back", held.Count);
            var hot = limits.Where(x => (x.Bits & (Heat | Critical)) != 0).ToList();
            yield return new("state", "Cores Too Hot", hot.Count, hot.Count == 0 ? "None" : hot.Count == limits.Count ? "All of them" : string.Join(", ", hot.Select(x => x.Name)));
        }
        foreach (var (name, mhz) in speeds) if (mhz != null) yield return new("clock", $"{name} (Effective)", mhz);
        var known = speeds.Where(x => x.Mhz != null).Select(x => x.Mhz!.Value).ToList();
        if (known.Count > 0)
        {
            yield return new("clock", "Cores (Average Effective)", known.Average());
            // Windows' own "processor utility": the work done against the speed it's sold at, so boosting goes past 100%.
            if (baseMhz is double b) yield return new("load", "CPU Utility", known.Average() / b * 100);
        }
        // AMD's come from LibreHardwareMonitor. Intel's multiplier is the clock over the bus.
        if (list.FirstOrDefault(s => s.Hw == "cpu" && s.Type == "clock" && s.Name == "Bus Speed")?.Value is > 50 and < 250 and double bus)
            foreach (var s in list.Where(s => s.Hw == "cpu" && s.Type == "clock" && Regex.IsMatch(s.Name, @"Core #\d+$")))
                if (s.Value is double mhz) yield return new("factor", $"{s.Name} Multiplier", Math.Round(mhz / bus * 2) / 2);
    }

    public void Dispose() => msr.Close();

    public static IEnumerable<string> SelfChecks()
    {
        if (Words(0) != "None" || Words(Heat | Power) != "Temperature limit, Power limit" || Words(Heat | Critical) != "Critical temperature") yield return "a processor's limits read wrong";
        // 3.6 GHz of counting in half of two seconds.
        if (Effective(ulong.MaxValue - 9, unchecked(ulong.MaxValue - 9 + 3_600_000_000), 2000) != 1800 || Effective(5, 4, 2000) != null || Effective(0, 1000, 1) != null) yield return "an effective clock is worked out wrong";
        SensorDto Clock(string name, double mhz) => new("/intelcpu/0/clock/" + name, "cpu", "Intel Core i7-9700", "clock", name, mhz, null, null);
        var list = new List<SensorDto> { Clock("Bus Speed", 100), Clock("Core #1", 4500), Clock("Core #2", 800) };
        if (!Names(list, 2).SequenceEqual(["Core #1", "Core #2"]) || Names(list, 8).Count != 8) yield return "a processor's core names are off";
        // As an i7-9700 answers 88320000h with nothing wrong, and 88320401h at its power and heat limits.
        var said = Say(0x88320000 & Now, [("Core #1", 0x88320401 & Now), ("Core #2", 0)], [("Core #1", 1500), ("Core #2", null)], 3000, list).ToDictionary(x => x.Name);
        if (said["CPU Limit Reasons"].Text != "Temperature limit, Power limit" || said["Cores Held Back"].Value != 1 || said["Cores Too Hot"].Text != "Core #1" || said["CPU Utility"].Value != 50
            || said["Core #1 Multiplier"].Value != 45 || said["Core #2 Multiplier"].Value != 8 || said.ContainsKey("Core #2 (Effective)")) yield return $"an Intel processor's extra readings are off: {string.Join("; ", said.Values)}";
        if (Say(null, [], [], null, []).Any()) yield return "a processor that answered nothing gave readings";
    }
}
