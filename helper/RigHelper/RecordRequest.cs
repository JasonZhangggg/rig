// A recording someone asked for, kept by the background recorder. The Rig app asks through the helper ("recorder.record"),
// which writes record.json next to the log; the service reads it each round and, until the recording's end, takes a
// closer look: a reading every five seconds with the busiest apps, as it does by itself after something odd. So a
// recording keeps going while Rig is closed and through a restart, and Rig reads it back from the log like any other.
//
// record.json lives in %ProgramData%\Rig\Recorder, which only admins and the system can change. It holds one recording
// at most: {id, from, until}. Stopping early writes the same id with until set to now.

using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

public sealed record RecordAsk(string Id, long From, long Until)
{
    /// The longest a recording runs, with a little room: Rig offers an hour at most.
    public const long MaxMs = 2 * 3600_000;
    static readonly Regex IdOk = new(@"^[A-Za-z0-9_-]{1,64}$");

    public static string PathIn(string data) => Path.Combine(data, "record.json");

    /// Null when the file is missing, can't be read or doesn't hold a recording Rig could have asked for.
    public static RecordAsk? Parse(JsonNode? n)
    {
        string id = n?["id"] is JsonValue v && v.TryGetValue(out string? s) ? s : "";
        long from = (long)Json.Num(n?["from"], 0), until = (long)Json.Num(n?["until"], 0);
        if (!IdOk.IsMatch(id) || from <= 0 || until < from || until - from > MaxMs) return null;
        return new RecordAsk(id, from, until);
    }

    public static RecordAsk? Load(string data)
    {
        try { return Parse(JsonNode.Parse(File.ReadAllText(PathIn(data)))); }
        catch { return null; }
    }

    public JsonObject ToJson() => new() { ["id"] = Id, ["from"] = From, ["until"] = Until };

    static readonly object gate = new();

    public static void Save(string data, RecordAsk ask)
    {
        string path = PathIn(data), tmp = path + ".tmp";
        lock (gate)
        {
            Directory.CreateDirectory(data);
            File.WriteAllText(tmp, ask.ToJson().ToJsonString());
            File.Move(tmp, path, overwrite: true);
        }
    }

    /// The helper's "recorder.record" call: {op: "start", id, minutes} or {op: "stop", id}. Returns what record.json now holds.
    public static JsonNode Edit(JsonNode? p) => Change(RecorderPaths.Data, p, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), checkService: true);

    public static JsonNode Change(string data, JsonNode? p, long now, bool checkService = false)
    {
        if (checkService)
        {
            if (!Native.IsAdmin()) throw new RigException("Rig needs Windows permission to start a recording in the background log.");
            if (!RecorderSetup.IsInstalled()) throw new RigException("Recordings are kept by the background log. Turn it on in Settings first.");
        }
        string op = p?["op"] is JsonValue o && o.TryGetValue(out string? s) ? s : "";
        string id = p?["id"] is JsonValue v && v.TryGetValue(out string? t) ? t : "";
        if (!IdOk.IsMatch(id)) throw new RigException("That recording's id isn't one Rig makes.");
        var had = Load(data);
        switch (op)
        {
            case "start":
            {
                double minutes = Json.Num(p?["minutes"], 0);
                if (minutes < 1 || minutes * 60_000 > MaxMs) throw new RigException("A recording runs from 1 minute to 2 hours.");
                // Asking again for the one that runs changes nothing; another one waits until it ends.
                if (had is { } h && h.Until > now) return h.Id == id ? h.ToJson() : throw new RigException("Rig is already recording. Stop that one first, or wait for it to finish.");
                var ask = new RecordAsk(id, now, now + (long)(minutes * 60_000));
                Save(data, ask);
                return ask.ToJson();
            }
            case "stop":
            {
                if (had is not { } h || h.Id != id || h.Until <= now) return had?.ToJson() ?? new JsonObject();
                var ask = h with { Until = now };
                Save(data, ask);
                return ask.ToJson();
            }
            default: throw new RigException($"Rig's helper doesn't know the recording step \"{op}\".");
        }
    }
}

/// What the service holds of record.json: read again only when the file changes.
public sealed class RecordWatch(string data)
{
    DateTime seen = DateTime.MinValue;
    RecordAsk? ask;
    string? marked;

    /// The recording asked for, as of now.
    public RecordAsk? Current()
    {
        DateTime at;
        try { at = File.GetLastWriteTimeUtc(RecordAsk.PathIn(data)); } catch { return ask; }
        if (at != seen) { seen = at; ask = RecordAsk.Load(data); }
        return ask;
    }

    /// True once for each recording (and again when its end moves), so the log says when it started and ends.
    public bool NeedsMark(RecordAsk a)
    {
        string key = $"{a.Id}|{a.Until}";
        if (marked == key) return false;
        marked = key;
        return true;
    }
}
