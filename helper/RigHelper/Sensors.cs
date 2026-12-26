// Live readings from LibreHardwareMonitor, in the shape Rig's Snapshot uses
// (packages/core/src/telemetry.ts). CPU temperatures and motherboard fans
// need admin rights and the PawnIO driver; graphics, drives and battery work
// without them.

using System.Diagnostics;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Text;
using LibreHardwareMonitor.Hardware;
using Microsoft.Win32;

namespace Rig.Helper;

public record SensorDto(string Id, string Hw, string HwName, string Type, string Name, double? Value, double? Min, double? Max,
    /// What it says, for a "state" sensor: what holds a chip's speed back. Its value is only a number behind the words.
    string? Text = null);
public record DriverDto(bool Installed, string? Version);
/// Graphics changes when Windows' graphics drivers do, so the app reads the PC's parts again right then.
public record SnapshotDto(long At, List<SensorDto> Sensors, string? Game, bool Elevated, DriverDto Driver, string? Graphics = null);

/// What reading the sensors costs: how many snapshots, how long one takes on average and at most, how much of one core they
/// kept busy, and the slowest parts with how often each is read (Pace.cs).
public record CostDto(int Snapshots, double Ms, double WorstMs, double CorePercent, List<PartCostDto> Parts)
{
    public override string ToString() => FormattableString.Invariant($"{Snapshots} snapshots of {Ms} ms, {WorstMs} ms at most, {CorePercent}% of one core; ")
        + string.Join(", ", Parts.Select(p => FormattableString.Invariant($"{p.Name} {p.Ms} ms ({p.CpuMs} of work) every {p.EveryMs / 1000.0:0.#} s")));
}
public record PartCostDto(string Name, double Ms, double CpuMs, int EveryMs);

/// Says once when Windows' graphics drivers changed. An install writes its keys over some seconds, so a change counts only
/// when two looks in a row find the same.
public sealed class GraphicsWatch(Func<string?> read)
{
    string? seen;
    /// The drivers as last settled, or null before the first look that worked.
    public string? Known { get; private set; }

    public bool Changed()
    {
        string? now = read();
        if (now == null) return false;
        bool settled = Known != null && now != Known && now == seen;
        if (Known == null || settled) Known = now;
        seen = now;
        return settled;
    }

    /// Every graphics chip's driver as Windows keeps it in the registry, put in one short text. A few small registry reads.
    public static string? Drivers()
    {
        try
        {
            using var display = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}");
            if (display == null) return null;
            var all = new StringBuilder();
            foreach (string n in display.GetSubKeyNames().Where(x => x.Length == 4 && x.All(char.IsAsciiDigit)))
            {
                using var k = display.OpenSubKey(n);
                foreach (string v in new[] { "MatchingDeviceId", "InfPath", "DriverVersion", "DriverDate" }) all.Append(k?.GetValue(v)).Append('|');
            }
            return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(all.ToString())))[..16].ToLowerInvariant();
        }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { return null; }
    }
}

/// Which graphics chips give a temperature, so that after a driver change Rig waits for every one that did before: with two
/// makers' chips in a PC, the other one reading says nothing about the card whose driver changed. Counted by maker, since a
/// new driver can give a chip a slightly different name.
public sealed class CardTemps
{
    readonly Dictionary<string, int> seen = [], wanted = [];

    /// Some chip gave a temperature since the driver last changed.
    public bool Any => seen.Count > 0;
    /// A chip gave a temperature before the driver changed and hasn't since. A sleeping one that has been read since counts as back.
    public bool Missing => wanted.Any(w => seen.GetValueOrDefault(w.Key) < w.Value);

    public void Saw(IEnumerable<SensorDto> readings)
    {
        // "/gpu-nvidia/0/temperature/0": the maker, then which of its chips.
        foreach (var maker in readings.Where(s => s.Hw == "gpu" && s.Type == "temperature" && s.Value > 0)
            .Select(s => s.Id.Split('/', StringSplitOptions.RemoveEmptyEntries)).Where(p => p.Length > 1).GroupBy(p => p[0]))
            seen[maker.Key] = Math.Max(seen.GetValueOrDefault(maker.Key), maker.Select(p => p[1]).Distinct().Count());
    }

    /// An install can change the drivers twice, the old one out and the new one in, so what was missing after the first stays wanted.
    public void DriverChanged()
    {
        foreach (var (maker, count) in seen) wanted[maker] = Math.Max(wanted.GetValueOrDefault(maker), count);
        seen.Clear();
    }
}

public sealed class Sensors : IDisposable
{
    readonly Computer pc;
    readonly object gate = new();

    readonly Predicate<IHardware>? keepDrive;
    readonly ExtraSensors? extra;
    readonly Pace pace;

    /// storage: false leaves drives out. keepDrive, when given, picks the drives that are read at all: the background
    /// recorder keeps only SSDs, so reading never wakes a sleeping hard drive. LibreHardwareMonitor still asks each drive
    /// what it is once, when the sensors open; the recorder opens drives only on a PC that has an SSD.
    /// extra: also what LibreHardwareMonitor doesn't read (ExtraSensors). Only the app's helper asks for it, so the recorder
    /// loads no more driver files than it did and takes no longer.
    public Sensors(bool storage = true, Predicate<IHardware>? keepDrive = null, bool extra = false)
    {
        if (extra) this.extra = new ExtraSensors();
        pace = new Pace(spread: extra);
        this.keepDrive = keepDrive;
        pc = new Computer
        {
            IsCpuEnabled = true, IsGpuEnabled = true, IsMemoryEnabled = true, IsMotherboardEnabled = true,
            IsControllerEnabled = true, IsStorageEnabled = storage, IsBatteryEnabled = true, IsPsuEnabled = true,
        };
        pc.Open();
        graphics.Changed();
        graphicsAt = Environment.TickCount64;
    }

    // ----- A graphics driver put in while Rig is open -----
    //
    // LibreHardwareMonitor looks for graphics cards once, as it opens. Turning its graphics group off and on makes it look
    // again: its NvidiaGroup starts NVAPI and NVML afresh each time, so a first driver's readings appear without a restart.
    // An update is different: this program keeps the old nvapi64.dll loaded until it ends, which may not work with the new
    // driver. When a card that had a temperature still has none after a few tries, only a fresh helper can read it.

    const long GraphicsLookMs = 15_000;
    const int GraphicsTries = 3;
    readonly GraphicsWatch graphics = new(GraphicsWatch.Drivers);
    long graphicsAt;
    int triesLeft;
    readonly CardTemps cards = new();
    bool driverChanged;

    /// A card that could be read before its driver changed can't be now, and only starting this program again would help.
    public bool NeedsFreshStart { get; private set; }

    void FollowGraphics()
    {
        long now = Environment.TickCount64;
        if (now - graphicsAt < GraphicsLookMs) return;
        graphicsAt = now;
        if (graphics.Changed()) { driverChanged = true; cards.DriverChanged(); triesLeft = GraphicsTries; }
        else if (triesLeft == 0) return;
        else if (cards.Any && !cards.Missing) { triesLeft = 0; return; }
        else if (--triesLeft == 0) { NeedsFreshStart = cards.Missing; return; }
        extra?.GraphicsChanged();
        try { pc.IsGpuEnabled = false; pc.IsGpuEnabled = true; }
        catch (Exception) { /* the driver is still starting: the next look tries again */ }
    }

    public IEnumerable<IHardware> Hardware { get { lock (gate) return pc.Hardware.ToList(); } }

    public SnapshotDto Snapshot()
    {
        var work = Work.Start();
        var readings = Readings();
        // Windows Update's list says which offered drivers are newer than the one in use, so it's read again too.
        if (driverChanged) { driverChanged = false; WindowsUpdates.Again(); }
        var snapshot = new SnapshotDto(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), readings, Foreground.Game(), Elevated, CachedDriver(), graphics.Known);
        var (ms, cpuMs) = work.Done();
        lock (gate) { took.Count++; took.Ms += ms; took.CpuMs += cpuMs; took.Worst = Math.Max(took.Worst, ms); }
        return snapshot;
    }

    (int Count, double Ms, double CpuMs, double Worst) took;
    long tookSince = Stopwatch.GetTimestamp();

    /// What the snapshots since the last call took: SnapshotCost in telemetry.ts. The app writes it in its log now and then.
    public CostDto Cost()
    {
        lock (gate)
        {
            double over = Stopwatch.GetElapsedTime(tookSince).TotalMilliseconds;
            int n = Math.Max(1, took.Count);
            var cost = new CostDto(took.Count, Math.Round(took.Ms / n, 1), Math.Round(took.Worst, 1), Math.Round(100 * took.CpuMs / Math.Max(1, over), 2),
                pace.Costs().Take(6).Select(p => new PartCostDto(p.Name, Math.Round(p.Ms, 1), Math.Round(p.CpuMs, 1), p.EveryMs)).ToList());
            took = default;
            tookSince = Stopwatch.GetTimestamp();
            return cost;
        }
    }

    // Whether this process runs as admin can't change while it runs; the driver only changes when PawnIO is set up,
    // so it's looked at once a minute rather than with every reading.
    static readonly bool Elevated = Native.IsAdmin();
    static DriverDto? driver;
    static long driverAt;
    static DriverDto CachedDriver()
    {
        long now = Environment.TickCount64;
        if (driver == null || now - driverAt > 60_000) { driver = Driver(); driverAt = now; }
        return driver;
    }

    /// Just the sensors, for the background recorder, which has no use for the game in front or the driver's version.
    public List<SensorDto> Readings()
    {
        var list = new List<SensorDto>();
        lock (gate)
        {
            FollowGraphics();
            var asleep = new HashSet<IHardware>();
            var all = pc.Hardware.ToList();
            long now = Environment.TickCount64;
            pace.Begin(k => (k is (IHardware of, string) ? of : k) is not IHardware h || all.Contains(h));
            foreach (var h in all)
            {
                if (h.HardwareType == HardwareType.Storage && keepDrive != null && !keepDrive(h)) continue;
                if (Resting(h)) { asleep.Add(h); pace.Rest(h); Read(h, null, list, resting: true); }
                else if (pace.Due(h, h.Name, live: h.HardwareType == HardwareType.Cpu || GpuPlace.Is(h), now)) pace.Time(h, now, () => Read(h, null, list));
                else Read(h, null, list, ask: false);
            }
            extra?.Add(list, all, asleep, pace, now);
            cards.Saw(list);
            if (!cards.Missing) NeedsFreshStart = false;
        }
        return list;
    }

    /// How long the last extra readings took, in milliseconds, for the self-test.
    public double ExtraMs => extra?.LastMs ?? 0;

    /// A hard drive Windows has turned off is left to rest: only its first reading ever wakes it. So is a laptop's graphics
    /// chip that is powered down: LibreHardwareMonitor asks the maker's driver, which would switch it on.
    readonly HashSet<string> drivesRead = new();
    bool Resting(IHardware h) => GpuPlace.Is(h) ? GpuPlace.Of(h)?.Resting == true :
        h.HardwareType == HardwareType.Storage && h.Identifier.ToString() is var id && id.StartsWith("/hdd/", StringComparison.Ordinal)
        && !drivesRead.Add(id) && DiskList.LhmNumber(id) is int n && Native.DiskAsleep(n);

    /// What the drives' sleep handling must hold, on this PC's own drives.
    public IEnumerable<string> RestChecks()
    {
        if (Native.DiskAsleep(9999)) yield return "a disk that isn't there counted as asleep";
        foreach (var h in Hardware.Where(x => x.HardwareType == HardwareType.Storage))
        {
            List<SensorDto> awake = [], asleep = [];
            lock (gate) { Read(h, null, awake); Read(h, null, asleep, resting: true); }
            if (!awake.Select(s => s.Id).SequenceEqual(asleep.Select(s => s.Id))) yield return $"{h.Name} asleep gave other sensors than awake";
            if (asleep.Any(s => s.Type is "temperature" or "throughput" && s.Value != null)) yield return $"{h.Name} asleep still gave its old temperature or speed";
        }
    }

    /// Sensors that would keep their own history of readings in memory. Rig wants none.
    public int KeepingHistory()
    {
        int n = 0;
        void Count(IHardware h) { n += h.Sensors.Count(s => s.ValuesTimeWindow != TimeSpan.Zero); foreach (var sub in h.SubHardware) Count(sub); }
        lock (gate) foreach (var h in pc.Hardware) Count(h);
        return n;
    }

    /// PawnIO is the driver LibreHardwareMonitor reads processor temperatures and board fans through.
    public static DriverDto Driver() =>
        LibreHardwareMonitor.PawnIo.PawnIo.IsInstalled ? new(true, LibreHardwareMonitor.PawnIo.PawnIo.Version?.ToString()) : new(false, null);

    // A sensor's id never changes, but LibreHardwareMonitor builds it afresh each time it's asked for.
    // Held weakly, so a part that goes away takes its ids with it.
    static readonly ConditionalWeakTable<ISensor, string> ids = new();
    static string IdOf(ISensor s) => ids.GetValue(s, x => x.Identifier.ToString());

    /// `resting`: a drive or a graphics chip that's asleep isn't asked anything. What a drive counts stays as it was; what it measures isn't known.
    /// `ask`: false for a part that isn't due (Pace.cs), which gives what it said last.
    internal static void Read(IHardware h, IHardware? parent, List<SensorDto> list, bool resting = false, bool ask = true)
    {
        if (!resting && ask) h.Update();
        string kind = Kind(parent?.HardwareType ?? h.HardwareType);
        foreach (var s in h.Sensors)
        {
            // LibreHardwareMonitor keeps a day of every sensor's readings by default, about 250 KB a sensor.
            // Rig keeps its own history, so it needs none of that.
            if (s.ValuesTimeWindow != TimeSpan.Zero) s.ValuesTimeWindow = TimeSpan.Zero;
            string? type = Type(s.SensorType);
            if (type == null) continue;
            bool known = !resting || kind == "storage" && type is "data" or "level" or "factor";
            // SmallData is in MB and Data in GB. Rig has one kind for both, in GB.
            float per = s.SensorType == SensorType.SmallData ? 1024 : 1;
            // A graphics chip that's off does nothing, so Windows' own count of its work is 0, as it reads without waking it.
            double? value = known ? Round(s.Value / per, type) : kind == "gpu" && type == "load" && s.Name.StartsWith("D3D ", StringComparison.Ordinal) ? 0 : null;
            list.Add(new SensorDto(IdOf(s), kind, parent?.Name ?? h.Name, type, s.Name, value, Round(s.Min / per, type), Round(s.Max / per, type)));
        }
        foreach (var sub in h.SubHardware) Read(sub, parent ?? h, list, ask: ask);
    }

    /// As fine as each kind is worth: a core at 0.875 V or 1.001 GB in use says nothing at one decimal. The kinds the recorder
    /// logs keep the one decimal they had.
    internal static int Digits(string type) => type switch { "voltage" or "data" or "factor" => 3, "current" => 2, _ => 1 };
    static double? Round(float? v, string type) => v is float f && !float.IsNaN(f) && !float.IsInfinity(f) ? Math.Round(f, Digits(type)) : null;

    public static string Kind(HardwareType t) => t switch
    {
        HardwareType.Cpu => "cpu",
        HardwareType.GpuNvidia or HardwareType.GpuAmd or HardwareType.GpuIntel => "gpu",
        HardwareType.Motherboard or HardwareType.SuperIO or HardwareType.EmbeddedController => "board",
        HardwareType.Memory => "memory",
        HardwareType.Storage => "storage",
        HardwareType.Battery => "battery",
        HardwareType.Psu => "psu",
        HardwareType.Cooler => "cooler",
        HardwareType.Network => "network",
        _ => "other",
    };

    static string? Type(SensorType t) => t switch
    {
        SensorType.Temperature => "temperature",
        SensorType.Load => "load",
        SensorType.Fan => "fan",
        SensorType.Clock => "clock",
        SensorType.Power => "power",
        SensorType.Voltage => "voltage",
        SensorType.Data or SensorType.SmallData => "data",
        SensorType.Level => "level",
        SensorType.Control => "control",
        SensorType.Throughput => "throughput",
        SensorType.Current => "current",
        SensorType.Factor => "factor",
        SensorType.Energy => "energy",
        SensorType.TimeSpan => "timespan",
        SensorType.Flow => "flow",
        SensorType.Humidity => "humidity",
        SensorType.Noise => "noise",
        SensorType.Frequency => "frequency",
        SensorType.Conductivity => "conductivity",
        // Timing is what a memory stick's label promises, which never moves: it's in the memory's own facts (RamFacts.cs).
        _ => null,
    };

    public void Dispose() { lock (gate) { extra?.Dispose(); pc.Close(); } }
}

/// The game in front, when there is one: a full-screen window that isn't the desktop, Windows' own screens or a browser.
/// Anything run from the Windows folder (the screenshot overlay, the lock screen, Start, Settings) is Windows' own, never a game,
/// so that rule covers what a list of names would miss. Core also drops a "game" that left the graphics card idle.
static class Foreground
{
    static readonly string WindowsDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows).TrimEnd('\\') + "\\";

    /// True when the process's program is under the Windows folder. False when Windows won't say, so a game is never lost to an error.
    static bool IsWindowsOwn(System.Diagnostics.Process p)
    {
        try
        {
            string? file = p.MainModule?.FileName;
            return WindowsDir.Length > 1 && file != null && file.StartsWith(WindowsDir, StringComparison.OrdinalIgnoreCase);
        }
        catch { return false; }
    }

    static readonly HashSet<string> NotGames = new(StringComparer.OrdinalIgnoreCase)
    {
        "explorer", "chrome", "msedge", "firefox", "brave", "opera", "vlc", "mpc-hc64", "applicationframehost", "rig", "powerpnt", "zoom", "teams", "ms-teams",
        // The lock screen, the sign-in screen, Start and search fill the screen too. Core (gameOf) leaves them out of history already recorded.
        "lockapp", "logonui", "shellexperiencehost", "startmenuexperiencehost", "searchhost", "searchapp", "searchui", "textinputhost", "dwm",
    };

    public static string? Game()
    {
        try
        {
            IntPtr w = Native.GetForegroundWindow();
            if (w == IntPtr.Zero || !Native.IsFullScreen(w)) return null;
            Native.GetWindowThreadProcessId(w, out uint pid);
            using var p = System.Diagnostics.Process.GetProcessById((int)pid);
            if (NotGames.Contains(p.ProcessName) || IsWindowsOwn(p)) return null;
            string title = p.MainWindowTitle;
            return string.IsNullOrWhiteSpace(title) ? p.ProcessName : title;
        }
        catch { return null; }
    }
}
