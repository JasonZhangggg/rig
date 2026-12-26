// What each app asks of the graphics chips right now, from the counters Task Manager reads: how busy it keeps each engine
// (3D, copy, video decode and encode, compute) and how much of a card's own memory it holds. A chip's engines work side by
// side, so an app's share is that of the engine it uses most, never their sum: a video export that fills the encoder and
// leaves 3D idle is at 100%, not 0.

using System.Text.RegularExpressions;

namespace Rig.Helper;

/// What one process, or an app's processes together, asks of each engine, by chip and engine, and the memory it holds.
sealed class GraphicsUse
{
    public Dictionary<string, double> Engines { get; } = new(StringComparer.Ordinal);
    public double MemBytes { get; set; }

    public void Add(GraphicsUse other)
    {
        foreach (var (e, v) in other.Engines) Engines[e] = Engines.GetValueOrDefault(e) + v;
        MemBytes += other.MemBytes;
    }

    /// The busiest engine's share, 0 to 100.
    public double Share => Engines.Count > 0 ? Math.Min(100, Engines.Values.Max()) : 0;
    /// The busiest engine's plain name, or null when it asks for nothing.
    public string? Engine => Engines.Count > 0 && Engines.MaxBy(e => e.Value) is { Value: >= 0.05 } e ? AppGraphics.EngineName(e.Key) : null;
}

sealed class AppGraphics : IDisposable
{
    const string Busy = @"\GPU Engine(*)\Utilization Percentage", Memory = @"\GPU Process Memory(*)\Dedicated Usage";
    PdhQuery? query;
    long tried;

    /// Each process's use since the last reading, by process id. Null on the first, and on a PC with no such counters.
    public Dictionary<int, GraphicsUse>? Read()
    {
        if (query == null)
        {
            // A PC with no graphics driver yet is asked again now and then, not with every read.
            if (tried != 0 && System.Diagnostics.Stopwatch.GetElapsedTime(tried).TotalSeconds < 60) return null;
            tried = System.Diagnostics.Stopwatch.GetTimestamp();
            query = PdhQuery.Open(Busy, Memory);
            return null;
        }
        if (!query.Collect()) { Dispose(); return null; }
        return Of(query.Values(Busy), query.Values(Memory));
    }

    static Dictionary<int, GraphicsUse> Of(Dictionary<string, double> busy, Dictionary<string, double> memory)
    {
        var all = new Dictionary<int, GraphicsUse>();
        GraphicsUse At(int pid) => all.TryGetValue(pid, out var u) ? u : all[pid] = new();
        foreach (var (instance, v) in busy)
            // "pid_1234_luid_0x00000000_0x0000D1B2_phys_0_eng_3_engtype_VideoDecode": what's after the process is the engine.
            if (v > 0 && Processes.GpuPid(instance) is >= 0 and int pid && instance.IndexOf("_luid_", StringComparison.OrdinalIgnoreCase) is > 0 and int from) At(pid).Engines[instance[(from + 1)..]] = v;
        foreach (var (instance, v) in memory)
            if (v > 0 && Processes.GpuPid(instance) is >= 0 and int pid) At(pid).MemBytes += v;
        return all;
    }

    /// The whole PC's: the busiest engine, everything that uses it together.
    public static double Total(IEnumerable<GraphicsUse> all)
    {
        var sum = new GraphicsUse();
        foreach (var u in all) sum.Add(u);
        return sum.Share;
    }

    /// An engine as people know it. Makers name theirs a little differently ("Compute_0", "Compute 1", "Cuda", "VideoDecode",
    /// "Video Codec Engine"), and one Rig doesn't know keeps the maker's word.
    public static string EngineName(string engine)
    {
        int at = engine.IndexOf("engtype_", StringComparison.OrdinalIgnoreCase);
        string type = at >= 0 ? engine[(at + 8)..] : "", bare = type.Replace(" ", "").Replace("_", "").ToLowerInvariant();
        if (bare.Contains("3d")) return "3D";
        if (bare.Contains("decode") || bare.Contains("codec")) return "Video decode";
        if (bare.Contains("encode")) return "Video encode";
        if (bare.Contains("videoprocessing")) return "Video processing";
        if (bare.Contains("copy") || bare.Contains("dma")) return "Copy";
        if (bare.Contains("compute") || bare.Contains("cuda")) return "Compute";
        type = Regex.Replace(type.Replace('_', ' '), @"\s*\d+$", "").Trim();
        return type.Length is > 0 and <= 40 ? type : "Other";
    }

    public void Dispose() { query?.Dispose(); query = null; }

    public static IEnumerable<string> SelfChecks()
    {
        const string card = "luid_0x00000000_0x0000D1B2_phys_0_eng_";
        var use = Of(new() { [$"pid_40_{card}0_engtype_3D"] = 12, [$"pid_40_{card}3_engtype_VideoEncode"] = 71, [$"pid_41_{card}3_engtype_VideoEncode"] = 20, [$"pid_41_{card}0_engtype_3D"] = 0, ["_Total"] = 5 },
            new() { ["pid_40_luid_0x00000000_0x0000D1B2_phys_0"] = 3 << 20 });
        if (use.Count != 2 || use[40] is not { Share: 71, Engine: "Video encode", MemBytes: 3 << 20 }) yield return "an app's busiest graphics engine is worked out wrong";
        var both = new GraphicsUse();
        both.Add(use[40]); both.Add(use[41]);
        if (both.Share != 91 || Total(use.Values) != 91 || new GraphicsUse().Engine != null) yield return "graphics use adds up wrong";
        foreach (var (type, name) in new[] { ("3D", "3D"), ("High Priority 3D", "3D"), ("Copy", "Copy"), ("VideoDecode", "Video decode"), ("Video Codec Engine", "Video decode"), ("Compute_1", "Compute"), ("Cuda", "Compute"), ("Security_1", "Security"), ("", "Other") })
            if (EngineName($"{card}1_engtype_{type}") != name) yield return $"the graphics engine {type} reads as {EngineName($"{card}1_engtype_{type}")}";
        using var live = new AppGraphics();
        live.Read();
        Thread.Sleep(200);
        var now = live.Read();
        Running.Note["graphics"] = now == null ? "this PC has no graphics counters" : $"{now.Count} processes, {string.Join(", ", now.Values.SelectMany(u => u.Engines.Keys).Select(EngineName).Distinct())}";
        if (now != null && now.Values.Any(u => u.Share is < 0 or > 100)) yield return "a graphics share is out of range";
    }
}
