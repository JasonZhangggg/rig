// The live readings of a graphics chip that LibreHardwareMonitor doesn't have, from the maker's own driver. Only reads.
//
// NVIDIA: NVML (nvml.h) for what holds the clocks, the encoder and decoder and the link, and NVAPI for the reason GPU-Z calls
// PerfCap and for the power rails. NVAPI's calls for those two aren't in its public header: their numbers and layouts are as
// nvapi-rs and pynvraw (both MIT) document them, whose rails were checked against GPU-Z's. What comes back is held to what a
// card can draw, and to watts being volts times amps, or no rail is shown at all.
// AMD: ADL's PMLog (adl_defines.h, ADL_PMLOG_SENSORS) beyond what LibreHardwareMonitor takes from it.
// Intel: IGCL's telemetry (igcl_api.h, ctl_power_telemetry_t). LibreHardwareMonitor 0.9.6 reads the second half of that
// structure 16 to 32 bytes off, since it counts the flags in it as four bytes each, so those readings are replaced here.

using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using LibreHardwareMonitor.Hardware;
using LibreHardwareMonitor.Hardware.Gpu;

namespace Rig.Helper;

/// Where a graphics chip LibreHardwareMonitor lists sits in Windows, so it can be asked whether it's powered down without waking it.
public sealed record GpuPlace(string Pnp, uint Node, uint Bus, uint Device)
{
    static readonly ConditionalWeakTable<IHardware, StrongBox<GpuPlace?>> known = new();

    public static bool Is(IHardware h) => h.HardwareType is HardwareType.GpuNvidia or HardwareType.GpuAmd or HardwareType.GpuIntel;
    public bool Resting => GpuPci.Resting(Node);

    /// Null when Windows' list can't be matched to it for sure: then it's read as before.
    public static GpuPlace? Of(IHardware h) => known.GetValue(h, static x => new StrongBox<GpuPlace?>(Find(x))).Value;

    static GpuPlace? Find(IHardware h)
    {
        string vendor = h.HardwareType switch { HardwareType.GpuNvidia => "10DE", HardwareType.GpuAmd => "1002", _ => "8086" };
        var chips = Drivers.Using().Select(u => u.Device).Where(d => d.Id.StartsWith(@"PCI\VEN_" + vendor, StringComparison.OrdinalIgnoreCase) && d.Class.Equals("Display", StringComparison.OrdinalIgnoreCase)).Select(d => (d.Id, d.Name)).ToList();
        if (Pick(chips, (h as GenericGpu)?.DeviceId, h.Name) is not string pnp || PciLink.Node(pnp) is not uint node || GpuPci.Location(node) is not var (bus, device, _)) return null;
        return new(pnp, node, bus, device);
    }

    /// Which of one maker's chips a LibreHardwareMonitor chip is: by its device id where that is Windows' own, else the only one, else the only one by that name.
    internal static string? Pick(IReadOnlyList<(string Id, string Name)> chips, string? deviceId, string name)
    {
        if (deviceId is { Length: > 8 } && chips.Where(c => c.Id.Equals(deviceId, StringComparison.OrdinalIgnoreCase)).ToList() is [var own]) return own.Id;
        if (chips.Count == 1) return chips[0].Id;
        if (deviceId is { Length: 6 } && chips.Where(c => c.Id.Contains("DEV_" + deviceId[2..], StringComparison.OrdinalIgnoreCase)).ToList() is [var model]) return model.Id;
        static string Plain(string s) => Regex.Replace(s, @"\((TM|R)\)|\s+", "", RegexOptions.IgnoreCase);
        return chips.Where(c => Plain(c.Name).Equals(Plain(name), StringComparison.OrdinalIgnoreCase)).ToList() is [var named] ? named.Id : null;
    }
}

/// What a maker's library was opened to, kept between readings.
interface ILiveGpu : IDisposable
{
    /// `list` holds LibreHardwareMonitor's readings of the same moment, for the ones to put right.
    IEnumerable<Extra> Read(List<SensorDto> list);
}

public static class GpuSensors
{
    static readonly Dictionary<IHardware, ILiveGpu?> open = [];

    public static IEnumerable<Extra> Read(IHardware h, List<SensorDto> list)
    {
        if (!open.TryGetValue(h, out var gpu)) open[h] = gpu = Open(h);
        return gpu?.Read(list) ?? [];
    }

    static ILiveGpu? Open(IHardware h)
    {
        if (GpuPlace.Of(h) is not { } at) return null;
        try
        {
            return h.HardwareType switch
            {
                HardwareType.GpuNvidia => new NvidiaLive(Nvml.Keep(at.Pnp, at.Bus), NvApi.Rails.Open(at.Bus, at.Device, h.Name), h.Identifier.ToString()),
                HardwareType.GpuAmd => Adl.Live.Open(at.Bus, at.Device),
                _ => Igcl.Live.Open(Convert.ToUInt32(at.Pnp.Substring(at.Pnp.IndexOf("DEV_", StringComparison.OrdinalIgnoreCase) + 4, 4), 16), h.Identifier.ToString()),
            };
        }
        catch (Exception e) when (e is RigException or DllNotFoundException or EntryPointNotFoundException or BadImageFormatException or IOException or UnauthorizedAccessException) { return null; }
    }

    public static void Forget()
    {
        foreach (var g in open.Values) g?.Dispose();
        open.Clear();
    }

    /// Every reason in words, or "None".
    internal static string Reasons(params (bool On, string Say)[] all) => all.Where(x => x.On).Select(x => x.Say).Distinct().ToList() is { Count: > 0 } said ? string.Join(", ", said) : "None";

    public static IEnumerable<string> SelfChecks()
    {
        const string Nv = @"PCI\VEN_10DE&DEV_2484&SUBSYS_146B10DE&REV_A1\4&2283F625&0&0008", Other = @"PCI\VEN_10DE&DEV_2504&SUBSYS_00000000&REV_A1\4&1&0&0010";
        (string, string)[] two = [(Nv, "NVIDIA GeForce RTX 3070"), (Other, "NVIDIA GeForce RTX 3060")];
        if (GpuPlace.Pick(two, Nv.ToLowerInvariant(), "x") != Nv || GpuPlace.Pick(two, null, "NVIDIA GeForce RTX 3060") != Other || GpuPlace.Pick(two, null, "Something else") != null || GpuPlace.Pick([two[0]], null, "x") != Nv
            || GpuPlace.Pick([(@"PCI\VEN_8086&DEV_56A0&X\1", "Arc"), (@"PCI\VEN_8086&DEV_4680&X\2", "UHD")], "0x56A0", "x") != @"PCI\VEN_8086&DEV_56A0&X\1") yield return "a graphics chip was matched to the wrong device";
        foreach (var p in NvidiaLive.Checks()) yield return p;
        foreach (var p in NvApi.Rails.Checks()) yield return p;
        foreach (var p in Adl.LiveChecks()) yield return p;
        foreach (var p in Igcl.LiveChecks()) yield return p;
    }
}

// ----- NVIDIA -----

sealed class NvidiaLive(Nvml.Kept? nvml, NvApi.Rails? rails, string id) : ILiveGpu
{
    public IEnumerable<Extra> Read(List<SensorDto> list)
    {
        var said = new List<Extra>();
        uint? cap = rails?.PerfCap();
        ulong? why = nvml?.Reasons();
        if (cap != null || why != null) said.Add(new("state", "PerfCap Reason", (double)((cap ?? 0) | (why ?? 0) << 8), PerfCap(cap ?? 0, why ?? 0)));
        nvml?.Read(said);
        rails?.Read(said);
        if (rails != null && list.FirstOrDefault(s => s.Hw == "gpu" && s.Type == "clock" && s.Name == "GPU Memory" && s.Id.StartsWith(id + "/", StringComparison.Ordinal))?.Value is double mhz && Beats(rails.Memory) is int per)
            said.Add(new("clock", "GPU Memory Clock", mhz / per));
        return said;
    }

    /// NVIDIA's driver counts half of what each memory pin moves (7,000 MHz on 14 Gbps memory). The memory's own clock, which
    /// GPU-Z shows (1,750 MHz) and Rig's facts do too, is that over this, by the driver's number for the kind of memory:
    /// GDDR5, GDDR5X, GDDR6, GDDR6X, GDDR7. Null for a kind whose number isn't documented.
    internal static int? Beats(uint? memory) => memory switch { 8 => 2, 10 or 14 => 4, 15 or 16 => 8, _ => null };

    /// NVAPI's reasons are the ones GPU-Z names (1 power, 2 temperature, 4 reliability voltage, 8 operating voltage, 16 idle, 32
    /// SLI). NVML's add the ones it has no word for (nvmlClocksEventReason*, nvml.h).
    internal static string PerfCap(uint cap, ulong why) => GpuSensors.Reasons(
        ((cap & 1) != 0 || (why & 0x4) != 0, "Power limit"),
        ((cap & 2) != 0 || (why & 0x60) != 0, "Temperature limit"),
        ((cap & 4) != 0 || (why & 0x400) != 0, "Reliability voltage"),
        ((cap & 8) != 0, "Highest voltage allowed"),
        ((why & 0x80) != 0, "The power supply's own warning (power brake)"),
        // 8 is any slowdown by the hardware; heat (40) and the power brake (80) say more.
        ((why & 0x8) != 0 && (why & 0xC0) == 0, "Slowed by the card's own hardware"),
        ((why & 0x200) != 0, "Board limit"),
        ((cap & 32) != 0 || (why & 0x10) != 0, "Kept in step with another card"),
        ((why & 0x2) != 0, "Clocks set by an app"),
        ((why & 0x100) != 0, "Clock set for the screens"),
        ((cap & 16) != 0 || (why & 0x1) != 0, "Idle"));

    public void Dispose() => nvml?.Dispose();

    public static IEnumerable<string> Checks()
    {
        if (PerfCap(0, 0) != "None" || PerfCap(16, 1) != "Idle" || PerfCap(1, 4) != "Power limit" || PerfCap(4, 0) != "Reliability voltage" || PerfCap(2, 0x48) != "Temperature limit"
            || PerfCap(0, 0x88) != "The power supply's own warning (power brake)" || PerfCap(0, 8) != "Slowed by the card's own hardware" || PerfCap(5, 0) != "Power limit, Reliability voltage") yield return "a card's PerfCap reasons read wrong";
        // GPU-Z's 101.3 MHz at rest on an RTX 3070 is the driver's 405.
        if (405 / (double)Beats(14)! != 101.25 || Beats(15) != 8 || Beats(null) != null) yield return "an NVIDIA card's memory clock is worked out wrong";
    }
}

public static unsafe partial class Nvml
{
    /// The library started once and kept, with one card in it.
    public sealed class Kept(IntPtr card) : IDisposable
    {
        public ulong? Reasons()
        {
            IntPtr f = F("nvmlDeviceGetCurrentClocksEventReasons");
            if (f == IntPtr.Zero) f = F("nvmlDeviceGetCurrentClocksThrottleReasons");
            ulong r;
            return f != IntPtr.Zero && ((delegate* unmanaged[Cdecl]<IntPtr, ulong*, int>)f)(card, &r) == 0 ? r : null;
        }

        /// A share of the time over the driver's own sampling period.
        double? Busy(string call)
        {
            uint percent, period;
            IntPtr f = F(call);
            return f != IntPtr.Zero && ((delegate* unmanaged[Cdecl]<IntPtr, uint*, uint*, int>)f)(card, &percent, &period) == 0 && percent <= 100 ? percent : null;
        }

        public void Read(List<Extra> said)
        {
            said.Add(new("load", "GPU Video Encoder", Busy("nvmlDeviceGetEncoderUtilization")));
            said.Add(new("load", "GPU Video Decoder", Busy("nvmlDeviceGetDecoderUtilization")));
            if (U("nvmlDeviceGetPerformanceState", card) is uint p and < 16) said.Add(new("state", "Performance State", p, $"P{p}"));
            if (U("nvmlDeviceGetCurrPcieLinkGeneration", card) is uint gen and > 0 and < 10 && U("nvmlDeviceGetCurrPcieLinkWidth", card) is uint lanes and > 0 and <= 32)
                said.Add(new("state", "PCIe Link", gen * 100 + lanes, $"PCIe x{lanes} {(gen == 1 ? "1.1" : $"{gen}.0")}"));
            if (U("nvmlDeviceGetPcieReplayCounter", card) is uint again) said.Add(new("factor", "PCIe Replays", again));
        }

        public void Dispose()
        {
            lock (Gate) { IntPtr f = F("nvmlShutdown"); if (f != IntPtr.Zero) ((delegate* unmanaged[Cdecl]<int>)f)(); }
        }
    }

    public static Kept? Keep(string pnp, uint bus)
    {
        if (Ids(pnp) is not (uint device, uint subsystem) || !File.Exists(DriverDll.PathOf(Dll))) return null;
        lock (Gate)
        {
            if (lib == IntPtr.Zero) lib = DriverDll.Load(Dll);
            if (((delegate* unmanaged[Cdecl]<int>)At("nvmlInit_v2"))() != 0) return null;
            if (Find(device, subsystem, bus, out _) is IntPtr card) return new Kept(card);
            ((delegate* unmanaged[Cdecl]<int>)At("nvmlShutdown"))();
            return null;
        }
    }
}

public sealed unsafe partial class NvApi
{
    /// One card's power rails and PerfCap flags.
    public sealed class Rails
    {
        const uint GetInfo = 0xC12EB19E, GetStatus = 0xF40238EF, PerfStatus = 0x3D358A0C;
        // Info, version 3: a 40-byte head with the channels there are at 16, then 32 channels of 60 bytes, each with its kind at 12
        // and its rail at 16. Status, version 1: the channels asked for at 4, then from 28 on 32 of 44 bytes: milliwatts, their
        // lowest and highest, milliamps, microvolts.
        const int InfoSize = 3240, InfoAt = 40, InfoEach = 60, StatusSize = 1436, StatusAt = 28, StatusEach = 44;

        readonly NvApi api;
        readonly IntPtr card;
        readonly uint mask;
        readonly List<(int Channel, string Name)> rails;
        bool wrong;
        /// The driver's number for the kind of memory on the card.
        public uint? Memory { get; }

        Rails(NvApi api, IntPtr card, uint mask, List<(int, string)> rails) { this.api = api; this.card = card; this.mask = mask; this.rails = rails; Memory = api.U(0x57F7CAAC, card); }

        public static Rails? Open(uint bus, uint device, string name)
        {
            NvApi api;
            try { api = NvApi.Open(); } catch (RigException) { return null; }
            IntPtr* cards = stackalloc IntPtr[64];
            uint count;
            if (((delegate* unmanaged<IntPtr*, uint*, int>)api.Fn(0xE5AC921F))(cards, &count) != 0) return null;
            for (uint i = 0; i < Math.Min(count, 64); i++)
                if (api.U(0x1BE0B8E5, cards[i]) == bus && api.U(0x2A0A350F, cards[i]) == device)
                {
                    byte[]? info = api.Struct(GetInfo, cards[i], InfoSize, 3);
                    return new(api, cards[i], info != null ? BitConverter.ToUInt32(info, 16) : 0, info != null ? Named(info, name) : []);
                }
            return null;
        }

        /// The rails worth a row, by the names GPU-Z gives them. The board's total is left out: NVML gives that one, averaged as
        /// GPU-Z shows it. Kinds go up to 8, and 0 is an unused channel. When a kind is anything else, this isn't the layout Rig knows.
        internal static List<(int Channel, string Name)> Named(byte[] info, string card)
        {
            uint mask = BitConverter.ToUInt32(info, 16);
            var all = new List<(int Channel, uint Rail)>();
            for (int i = 0; i < 32; i++)
            {
                if ((mask >> i & 1) == 0) continue;
                uint kind = BitConverter.ToUInt32(info, InfoAt + i * InfoEach + 12), rail = BitConverter.ToUInt32(info, InfoAt + i * InfoEach + 16);
                if (kind > 8 || rail is > 11 and < 200 or > 255) return [];
                if (kind != 0 && rail is not (0 or 223 or 245)) all.Add((i, rail));
            }
            // The plugs in the order of the driver's own list. NVIDIA's 40 and 50 series cards have a 16-pin plug or 8-pin ones, and the driver numbers both alike.
            uint[] eight = [250, 251, 228, 229, 230, 231], six = [252, 253];
            string plug = Regex.IsMatch(card, @"RTX\s*[45]0\d0") ? "Power Plug" : "8-Pin";
            string? Of(uint r) => r switch
            {
                1 => "GPU Chip Output", 246 or 226 => "GPU Chip", 227 => "GPU Chip 2", 247 => "MVDDC", 248 or 249 => "FBVDDQ", 241 => "PWR_SRC", 255 or 222 => "PCIe Slot", 254 => "PCIe Slot 3.3V",
                2 => "Memory Output", 8 => "GPU Total Output", 240 => "SRAM", 11 => "SRAM Output", 238 or 239 => "Card Fan", 236 or 237 => "USB-C",
                _ when Array.IndexOf(eight, r) >= 0 => $"{plug} #{all.Where(x => eight.Contains(x.Rail)).Select(x => x.Rail).Distinct().OrderBy(x => Array.IndexOf(eight, x)).ToList().IndexOf(r) + 1}",
                _ when Array.IndexOf(six, r) >= 0 => $"6-Pin #{Array.IndexOf(six, r) + 1}",
                _ => $"Rail {r}",
            };
            // Two channels on one rail are the same power read two ways: the first is kept.
            return all.OrderBy(x => x.Channel).Select(x => (x.Channel, Name: Of(x.Rail)!)).DistinctBy(x => x.Name).ToList();
        }

        /// GPU-Z's PerfCap flags, at 16 in a structure of 550h bytes.
        public uint? PerfCap() => api.Struct(PerfStatus, card, 0x550, 1) is byte[] b && BitConverter.ToUInt32(b, 16) is < 64 and var flags ? flags : null;

        public void Read(List<Extra> said)
        {
            if (wrong || rails.Count == 0 || api.Struct(GetStatus, card, StatusSize, 1, mask) is not byte[] b) return;
            if (Parse(b, rails) is { } got) said.AddRange(got); else wrong = true;
        }

        /// Watts, volts and amps of each rail, or null when they can't be true: a rail over 1500 W, or watts that aren't volts times amps on most of the rails that give all three.
        internal static List<Extra>? Parse(byte[] b, IReadOnlyList<(int Channel, string Name)> rails)
        {
            var said = new List<Extra>();
            int full = 0, off = 0;
            foreach (var (channel, name) in rails)
            {
                int at = StatusAt + channel * StatusEach;
                double watts = BitConverter.ToUInt32(b, at) / 1000.0, amps = BitConverter.ToUInt32(b, at + 12) / 1000.0, volts = BitConverter.ToUInt32(b, at + 16) / 1e6;
                if (watts > 1500 || volts > 60) return null;
                if (watts >= 2 && amps > 0 && volts > 0) { full++; if (watts / (amps * volts) is < 0.6 or > 1.6) off++; }
                said.Add(new("power", $"{name} Power", watts));
                if (volts >= 0.2) said.Add(new("voltage", $"{name} Voltage", volts));
                if (amps > 0 && amps < 200) said.Add(new("current", $"{name} Current", amps));
            }
            return off * 2 > full ? null : said;
        }

        public static IEnumerable<string> Checks()
        {
            // An RTX 3070 as the screenshot of GPU-Z has it: 5.1 W from the slot, 16.3 W and 12.1 V at PWR_SRC, 6.4 W into the chip. Which channel each is on is made up.
            var info = new byte[InfoSize];
            var status = new byte[StatusSize];
            void Put(byte[] to, int at, uint v) => BitConverter.TryWriteBytes(to.AsSpan(at), v);
            (uint Rail, uint Mw, uint Ma, uint Uv)[] on = [(245, 22_700, 0, 0), (246, 6_400, 529, 12_100_000), (241, 16_300, 1_347, 12_100_000), (255, 5_100, 421, 12_100_000), (250, 17_600, 1_443, 12_200_000)];
            Put(info, 16, 0b11111);
            for (int i = 0; i < on.Length; i++)
            {
                Put(info, InfoAt + i * InfoEach + 12, 6); Put(info, InfoAt + i * InfoEach + 16, on[i].Rail);
                Put(status, StatusAt + i * StatusEach, on[i].Mw); Put(status, StatusAt + i * StatusEach + 12, on[i].Ma); Put(status, StatusAt + i * StatusEach + 16, on[i].Uv);
            }
            var rails = Named(info, "NVIDIA GeForce RTX 3070");
            var said = Parse(status, rails)?.ToDictionary(x => x.Name);
            if (string.Join(", ", rails.Select(r => r.Name)) != "GPU Chip, PWR_SRC, PCIe Slot, 8-Pin #1" || said?["PWR_SRC Voltage"].Value != 12.1 || said["PCIe Slot Power"].Value != 5.1 || said["8-Pin #1 Power"].Value != 17.6)
                yield return $"an NVIDIA card's power rails read wrong: {string.Join("; ", said?.Values.Select(x => x.ToString()) ?? [])}";
            if (Named(info, "NVIDIA GeForce RTX 4070")[^1].Name != "Power Plug #1") yield return "a newer NVIDIA card's plug is named for sure";
            // Another layout is no reading at all.
            Put(info, InfoAt + 12, 4096);
            if (Named(info, "x").Count != 0) yield return "power rails in a layout Rig doesn't know were read";
            Put(status, StatusAt + 2 * StatusEach + 12, 90_000); Put(status, StatusAt + 3 * StatusEach + 12, 90_000); Put(status, StatusAt + 1 * StatusEach + 12, 90_000);
            if (Parse(status, rails) != null) yield return "power rails whose watts aren't volts times amps were shown";
            Put(status, StatusAt + StatusEach, 4_000_000_000);
            if (Parse(status, rails) != null) yield return "a rail of four million watts was shown";
        }
    }
}

// ----- AMD -----

public static unsafe partial class Adl
{
    /// PMLog's sensors that LibreHardwareMonitor leaves out, by AMD's own numbers for them (ADL_PMLOG_SENSORS). The shares of each
    /// limit (52 on) are left out: the numbers for those changed between versions of AMD's own header.
    static readonly (int Id, string Type, string Name, double High)[] More =
    [
        (4, "clock", "GPU Video 1", 10_000), (5, "clock", "GPU Video 2", 10_000), (6, "clock", "GPU Video Encoder", 10_000), (7, "clock", "GPU Video (VCN)", 10_000),
        (36, "clock", "GPU Video (VCN 1)", 10_000), (37, "clock", "GPU Video (VCN 1) 2", 10_000), (44, "clock", "GPU Fabric", 10_000),
        (24, "temperature", "GPU SoC VRM", 150), (25, "temperature", "GPU VRAM VRM 1", 150), (26, "temperature", "GPU VRAM VRM 2", 150), (28, "temperature", "GPU Shader Block", 150),
        (42, "temperature", "GPU Liquid 1", 150), (43, "temperature", "GPU Liquid 2", 150), (50, "temperature", "GPU Hottest Spot, Main Die", 150), (51, "temperature", "GPU Hottest Spot, Memory Dies", 150), (74, "temperature", "GPU Intake Air", 100),
        (18, "current", "GPU SoC", 1000), (31, "current", "GPU Core", 1500), (23, "power", "GPU ASIC", 1500), (73, "power", "GPU Whole Card", 1500), (47, "power", "GPU Shared Limit", 1500),
    ];

    /// ADL_THROTTLE_NOTIFICATION: 1 power, 2 heat, 4 current. Older drivers put other bits here, which have no published meaning.
    internal static string Throttle(uint bits) => (bits & ~7u) != 0 ? "Slowed down, and the driver doesn't say why" : GpuSensors.Reasons(((bits & 1) != 0, "Power limit"), ((bits & 2) != 0, "Temperature limit"), ((bits & 4) != 0, "Current limit"));

    /// ADLPMLogDataOutput: a size, then for each number whether it's there and its value.
    internal static IEnumerable<Extra> Pm(byte[] log)
    {
        int? Of(int id) => BitConverter.ToInt32(log, 4 + id * 8) != 0 ? BitConverter.ToInt32(log, 8 + id * 8) : null;
        foreach (var (id, type, name, high) in More)
            if (Of(id) is int v && v >= 0 && v <= high && (v > 0 || type is "clock" or "current")) yield return new(type, name, v);
        if (Of(35) is int t) yield return new("state", "PerfCap Reason", (uint)t, Throttle((uint)t));
    }

    internal sealed class Live : ILiveGpu
    {
        const int LogSize = 4 + 256 * 8;
        readonly IntPtr context;
        readonly int adapter;
        Live(IntPtr context, int adapter) { this.context = context; this.adapter = adapter; }

        public static Live? Open(uint bus, uint device)
        {
            if (Start(out IntPtr context) != null) return null;
            if (Adapter(context, bus, device, out int adapter) == null && Struct("ADL2_New_QueryPMLogData_Get", context, adapter, LogSize) != null) return new(context, adapter);
            Stop(context);
            return null;
        }

        public IEnumerable<Extra> Read(List<SensorDto> list) => Struct("ADL2_New_QueryPMLogData_Get", context, adapter, LogSize) is byte[] log ? Pm(log) : [];
        public void Dispose() => Stop(context);
    }

    internal static IEnumerable<string> LiveChecks()
    {
        var log = new byte[4 + 256 * 8];
        void Put(int id, int v) { BitConverter.TryWriteBytes(log.AsSpan(4 + id * 8), 1); BitConverter.TryWriteBytes(log.AsSpan(8 + id * 8), v); }
        Put(31, 142); Put(24, 48); Put(28, 0); Put(35, 1); Put(44, 1940); Put(47, 99_999);
        var said = Pm(log).ToList();
        if (string.Join("; ", said.Select(x => $"{x.Name} {x.Value} {x.Text}".Trim())) != "GPU Fabric 1940; GPU SoC VRM 48; GPU Core 142; PerfCap Reason 1 Power limit") yield return $"an AMD card's extra readings are off: {string.Join("; ", said)}";
        if (Throttle(0) != "None" || Throttle(6) != "Temperature limit, Current limit" || Throttle(0x10000) != "Slowed down, and the driver doesn't say why") yield return "an AMD card's limit reads wrong";
    }
}

// ----- Intel -----

public static unsafe partial class Igcl
{
    /// ctl_power_telemetry_t, version 1: 1024 bytes. Each item is 24: whether it's there, its unit at 4, its kind at 8 and its value at 16.
    const int TelemetrySize = 1024, Psu = 408, PsuEach = 56;

    internal static double? Item(byte[] b, int at)
    {
        if (b[at] == 0) return null;
        double v = BitConverter.ToInt32(b, at + 8) switch
        {
            0 => (sbyte)b[at + 16], 1 => b[at + 16], 2 => BitConverter.ToInt16(b, at + 16), 3 => BitConverter.ToUInt16(b, at + 16), 4 => BitConverter.ToInt32(b, at + 16), 5 => BitConverter.ToUInt32(b, at + 16),
            6 => BitConverter.ToInt64(b, at + 16), 7 => BitConverter.ToUInt64(b, at + 16), 8 => BitConverter.ToSingle(b, at + 16), 9 => BitConverter.ToDouble(b, at + 16), _ => double.NaN,
        };
        // ctl_units_t: milliwatts (10) and millivolts (13) as watts and volts, gigabytes (12) and megabytes (14) a second as bytes.
        double by = BitConverter.ToInt32(b, at + 4) switch { 10 or 13 => 0.001, 12 => 1e9, 14 => 1e6, _ => 1 };
        return double.IsFinite(v) ? v * by : null;
    }

    /// The readings LibreHardwareMonitor takes from the wrong place, by its own names for them.
    static readonly (string Type, string Name)[] Misread = [("temperature", "GPU Memory"), ("voltage", "GPU Memory"), ("power", "GPU Total"), ("throughput", "GPU Memory Read"), ("throughput", "GPU Memory Write")];

    /// Every reading in one snapshot, with watts from how far the energy counters came since the one before.
    internal static IEnumerable<Extra> Telemetry(byte[] b, byte[]? before)
    {
        double? seconds = before != null ? Item(b, 8) - Item(before, 8) : null;
        double? Watts(int at) => seconds is > 0.1 and < 600 && Item(b, at) - Item(before!, at) is >= 0 and var joules && joules / seconds is < 1500 and var w ? w : null;
        double? In(int at, double low, double high) => Item(b, at) is double v && v >= low && v <= high ? v : null;
        yield return new("temperature", "GPU Memory", In(352, 1, 150));
        yield return new("voltage", "GPU Memory", In(232, 0.2, 5));
        yield return new("power", "GPU Total", Watts(384));
        yield return new("throughput", "GPU Memory Read", In(976, 0, 1e13));
        yield return new("throughput", "GPU Memory Write", In(1000, 0, 1e13));
        yield return new("power", "GPU Memory", Watts(208));
        yield return new("temperature", "GPU Core VRM", In(808, 1, 150));
        yield return new("temperature", "GPU VRAM VRM", In(832, 1, 150));
        yield return new("temperature", "GPU SA VRM", In(856, 1, 150));
        yield return new("clock", "GPU Core (Effective)", In(880, 0, 10_000));
        yield return new("load", "GPU Extra Voltage Used", In(904, 0, 100));
        yield return new("load", "GPU Power", In(928, 0, 300));
        yield return new("load", "GPU Temperature Limit Used", In(952, 0, 200));
        // ctl_psu_info_t: the slot (1), 6-pin (2) and 8-pin (3) plugs, each with its own energy and voltage.
        int[] seen = new int[4];
        for (int i = 0; i < 5; i++)
        {
            int at = Psu + i * PsuEach, type = BitConverter.ToInt32(b, at + 4);
            if (b[at] == 0 || type is < 1 or > 3) continue;
            string name = type switch { 1 => "PCIe Slot", 2 => $"6-Pin #{++seen[2]}", _ => $"8-Pin #{++seen[3]}" };
            yield return new("power", $"{name} Power", Watts(at + 8));
            yield return new("voltage", $"{name} Voltage", In(at + 32, 1, 60));
        }
        uint flags = (uint)Enumerable.Range(0, 5).Sum(i => b[200 + i] != 0 ? 1 << i : 0);
        yield return new("state", "PerfCap Reason", flags, GpuSensors.Reasons((b[200] != 0, "Power limit"), (b[201] != 0, "Temperature limit"), (b[202] != 0, "Current limit"), (b[203] != 0, "Highest voltage allowed"), (b[204] != 0, "Idle")));
    }

    internal sealed class Live : ILiveGpu
    {
        readonly IntPtr api, chip;
        /// LibreHardwareMonitor's own id for the chip, which its readings' ids start with.
        readonly string id;
        byte[]? before;
        Live(IntPtr api, IntPtr chip, string id) { this.api = api; this.chip = chip; this.id = id; }

        static byte[]? Ask(IntPtr chip) => Struct("ctlPowerTelemetryGet", chip, TelemetrySize, 1);

        public static Live? Open(uint device, string id)
        {
            if (Start(out IntPtr api) != null) return null;
            foreach (var chip in All("ctlEnumerateDevices", api))
                if (Properties(chip) is byte[] p && BitConverter.ToUInt32(p, 68) == device && Ask(chip) != null) return new(api, chip, id);
            Stop(api);
            return null;
        }

        public IEnumerable<Extra> Read(List<SensorDto> list)
        {
            if (Ask(chip) is not byte[] b) return [];
            var said = Telemetry(b, before).ToList();
            before = b;
            return PutRight(list, said, id);
        }

        public void Dispose() => Stop(api);
    }

    /// Puts the right value into LibreHardwareMonitor's own sensor where it has one, so it keeps its place, and gives back the rest.
    internal static List<Extra> PutRight(List<SensorDto> list, List<Extra> said, string id)
    {
        foreach (var (type, name) in Misread)
        {
            var right = said.FirstOrDefault(x => x.Type == type && x.Name == name);
            int at = list.FindIndex(s => s.Type == type && s.Name == name && s.Id.StartsWith(id + "/", StringComparison.Ordinal));
            if (at < 0) continue;
            list[at] = list[at] with { Value = right.Value is double v ? Math.Round(v, Sensors.Digits(type)) : null, Min = null, Max = null };
            said.RemoveAll(x => x.Type == type && x.Name == name);
        }
        return said;
    }

    internal static IEnumerable<string> LiveChecks()
    {
        // An Arc A770 a second apart, by numbers made up in its driver's layout: 46°C memory, 60 J on the whole card, 25 J on the 8-pin plug.
        static byte[] At(double t)
        {
            var b = new byte[TelemetrySize];
            void Put(int at, double v, int unit = 0) { b[at] = 1; BitConverter.TryWriteBytes(b.AsSpan(at + 4), unit); BitConverter.TryWriteBytes(b.AsSpan(at + 8), 9); BitConverter.TryWriteBytes(b.AsSpan(at + 16), v); }
            Put(8, t, 7); Put(352, 46, 5); Put(384, 1000 + t * 60, 6); Put(976, 1500, 14); Put(232, 1350, 13);
            b[Psu] = 1; b[Psu + 4] = 3; Put(Psu + 8, 500 + t * 25, 6); Put(Psu + 32, 12.05, 3);
            b[200] = 1;
            return b;
        }
        var said = Telemetry(At(11), At(10)).Where(x => x.Value != null).ToList();
        if (string.Join("; ", said.Select(x => $"{x.Name} {x.Value:0.###} {x.Text}".Trim())) != "GPU Memory 46; GPU Memory 1.35; GPU Total 60; GPU Memory Read 1500000000; 8-Pin #1 Power 25; 8-Pin #1 Voltage 12.05; PerfCap Reason 1 Power limit") yield return $"an Intel card's extra readings are off: {string.Join("; ", said)}";
        if (Telemetry(At(11), null).Any(x => x.Type == "power" && x.Value != null)) yield return "an Intel card's power was worked out from one reading";
        SensorDto Theirs(string card) => new($"{card}/temperature/1", "gpu", "Intel Arc A770", "temperature", "GPU Memory", 3, 3, 3);
        var list = new List<SensorDto> { Theirs("/gpu-intel/0"), Theirs("/gpu-intel/1") };
        var rest = PutRight(list, said, "/gpu-intel/1");
        if (list[1] is not { Value: 46, Id: "/gpu-intel/1/temperature/1" } || list[0].Value != 3 || rest.Any(x => x is { Type: "temperature", Name: "GPU Memory" })) yield return "an Intel card's memory temperature wasn't put right in its place";
    }
}
