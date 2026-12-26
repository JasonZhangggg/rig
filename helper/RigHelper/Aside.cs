// The slow reads, kept out of the sensors' way. The app and the helper talk over one line, one call at a time, so a read that
// takes three seconds (Windows' event log, the PC's parts) used to leave three seconds without a reading. The app starts those
// with "aside.start" now: they run here, on a thread of their own, one after another, and the app asks "aside.state" for the
// answer while the sensors go on being read in between.
//
// Nothing else changed for them: `Work` is held by whatever isn't a sensor reading, so a slow read never runs beside another
// one or beside a step that changes something. Only a snapshot runs beside them, and it shares nothing with them but the sensors
// themselves, which have their own lock (Sensors.cs), as the parts' facts have always been read (PartFacts.cs).

using System.Collections.Concurrent;
using System.Text.Json.Nodes;

namespace Rig.Helper;

public sealed class Aside(Func<string, JsonNode?, JsonNode?> handle)
{
    /// Reads only, none of which acts for the person. Kept in step with ASIDE in packages/core/src/aside.ts.
    static readonly HashSet<string> Slow = new(StringComparer.Ordinal)
    {
        "inventory", "facts", "events", "processes", "running", "storage", "partFacts", "fix.read", "devices", "drivers", "cleanup.sizes",
        "apps.look", "apps.services", "apps.startup", "apps.users",
    };
    /// An answer nobody came for is let go of after this long.
    const long KeepMs = 120_000;

    sealed class Job(string method, JsonNode? p) { public string Method => method; public JsonNode? Params => p; public JsonNode? Result; public Exception? Failed; public long? DoneAt; /** 0 until it runs: waiting its turn behind a step that takes hours isn't being stuck. */ public long BeganAt; }

    /// Held while anything but a sensor reading runs.
    public readonly object Work = new();
    readonly ConcurrentDictionary<int, Job> jobs = [];
    readonly BlockingCollection<Job> queue = [];
    Thread? thread;
    /// From a number of its own, so an ask for a read of the helper before this one never gets this one's answer.
    int last = Random.Shared.Next(1, 1_000_000_000);

    /// Something waits or runs, or has only just finished and its answer is still to be fetched.
    public bool Busy => jobs.Values.Any(j => j.DoneAt is not long at || Environment.TickCount64 - at < 10_000);
    /// A read that has run this long won't end, and holds up everything after it: only a fresh helper goes on.
    const long StuckMs = 5 * 60_000;
    public bool Stuck => jobs.Values.Any(j => j.DoneAt == null && j.BeganAt is > 0 and var at && Environment.TickCount64 - at > StuckMs);

    /// The read a call is for: an "aside.start" is as regular as what it starts.
    public static string Of(string method, JsonNode? p) => method == "aside.start" && p?["method"] is JsonValue v && v.TryGetValue(out string? inner) ? inner : method;

    public JsonNode Start(JsonNode? p)
    {
        string method = Of("aside.start", p);
        if (!Slow.Contains(method)) throw new RigException($"Rig's helper doesn't read \"{method}\" aside.");
        long now = Environment.TickCount64;
        foreach (var (old, j) in jobs) if (j.DoneAt is long at && now - at > KeepMs) jobs.TryRemove(old, out _);
        int id = ++last;
        var job = jobs[id] = new Job(method, p?["params"]?.DeepClone());
        if (thread == null) { thread = new Thread(Run) { IsBackground = true, Name = "slow reads" }; thread.Start(); }
        queue.Add(job);
        return new JsonObject { ["job"] = id };
    }

    /// {done: false} while it runs, then {done: true, result}, once. A read that failed throws here what it threw.
    public JsonNode State(JsonNode? p)
    {
        int id = (int)Json.Num(p?["job"], 0);
        // A helper that started afresh knows nothing of what the one before it was reading.
        if (!jobs.TryGetValue(id, out var job)) throw new RigException("Rig's helper started again. Try that again.");
        lock (job)
        {
            if (job.DoneAt == null) return new JsonObject { ["done"] = false };
            jobs.TryRemove(id, out _);
            if (job.Failed != null) System.Runtime.ExceptionServices.ExceptionDispatchInfo.Throw(job.Failed);
            return new JsonObject { ["done"] = true, ["result"] = job.Result };
        }
    }

    void Run()
    {
        foreach (var job in queue.GetConsumingEnumerable())
        {
            JsonNode? result = null;
            Exception? failed = null;
            try { lock (Work) { job.BeganAt = Environment.TickCount64; result = handle(job.Method, job.Params); } } catch (Exception e) { failed = e; }
            lock (job) (job.Result, job.Failed, job.DoneAt) = (result, failed, Environment.TickCount64);
        }
    }

    public static IEnumerable<string> SelfChecks()
    {
        using var go = new ManualResetEventSlim();
        var aside = new Aside((method, p) => { if (method == "events") throw new RigException("No log."); go.Wait(5000); return new JsonObject { ["of"] = method, ["n"] = p?["n"]?.DeepClone() }; });
        JsonNode? Wait(JsonNode job) { for (int i = 0; i < 500; i++) { var s = aside.State(job); if ((bool)s["done"]!) return s["result"]; Thread.Sleep(10); } return null; }
        var parts = aside.Start(JsonNode.Parse("""{"method":"inventory","params":{"n":7}}"""));
        var log = aside.Start(JsonNode.Parse("""{"method":"events"}"""));
        if ((bool)aside.State(parts)["done"]! || !aside.Busy) yield return "a slow read was called done before it was";
        go.Set();
        if (Wait(parts)?.ToJsonString() != """{"of":"inventory","n":7}""") yield return "a slow read gave the wrong answer";
        string? said = null, gone = null, refused = null;
        try { Wait(log); } catch (RigException e) { said = e.Message; }
        try { aside.State(parts); } catch (RigException e) { gone = e.Message; }
        try { aside.Start(JsonNode.Parse("""{"method":"step.apply"}""")); } catch (RigException e) { refused = e.Message; }
        if (said != "No log." || gone == null || refused == null || aside.Busy) yield return $"slow reads end wrong: {said ?? "no error"}, {gone ?? "still there"}, {refused ?? "a step was taken"}";
    }
}
