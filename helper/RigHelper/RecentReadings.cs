// The last five minutes, for the app's lines when it opens. The background recorder reads the sensors every five seconds and
// holds the last sixty readings in memory, but its log gets only one every half minute, so the app asks for them here, through
// the helper ("recorder.recent"): the helper leaves recent.ask beside the log, and the service answers on its next round with
// recent.jsonl, in the log's own lines. Written only when asked, so it costs the recorder nothing the rest of the time.
//
// Both files live in %ProgramData%\Rig\Recorder, which only admins and the system can change. The ask holds nothing, so there's
// nothing in it to check, and the answer holds what the log holds.

using System.Text.Json.Nodes;

namespace Rig.Helper;

public static class RecentReadings
{
    const long MaxBytes = 4 << 20;
    static string AskIn(string data) => Path.Combine(data, "recent.ask");
    static string AnswerIn(string data) => Path.Combine(data, "recent.jsonl");

    /// The helper's call. {ask: true} asks afresh; without it, {lines} once the recorder has answered, and {} until then.
    /// {off: true} where there's no recorder to ask.
    public static JsonNode Read(JsonNode? p) =>
        !Native.IsAdmin() || !RecorderSetup.IsInstalled() ? new JsonObject { ["off"] = true } : Read(RecorderPaths.Data, p?["ask"] is JsonValue v && v.TryGetValue(out bool ask) && ask);

    internal static JsonNode Read(string data, bool ask)
    {
        try
        {
            if (ask)
            {
                File.Delete(AnswerIn(data));
                File.WriteAllText(AskIn(data), "");
                return new JsonObject();
            }
            var answer = new FileInfo(AnswerIn(data));
            if (!answer.Exists || answer.Length > MaxBytes) return new JsonObject();
            return new JsonObject { ["lines"] = new JsonArray(File.ReadAllLines(answer.FullName).Where(l => l.Length > 0).Select(l => JsonNode.Parse(l)).ToArray()) };
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Text.Json.JsonException) { return new JsonObject(); }
    }

    /// The recorder's side, once a round: answers when it was asked. `sensors`: the list the readings held now were read with.
    public static void Answer(string data, IEnumerable<Ring.Entry> held, IReadOnlyList<SensorDto> sensors)
    {
        if (!File.Exists(AskIn(data))) return;
        File.Delete(AskIn(data));
        var rows = held.ToList();
        if (rows.Count == 0) return;
        string path = AnswerIn(data), tmp = path + ".tmp";
        File.WriteAllLines(tmp, rows.Select(e => LogLine.Sample(e.T, e.Values, null, detail: true)).Prepend(LogLine.Sensors(rows[0].T, sensors)).Select(l => l.ToJsonString()));
        File.Move(tmp, path, overwrite: true);
    }

    public static IEnumerable<string> SelfChecks()
    {
        string dir = Path.Combine(Path.GetTempPath(), $"rig-selftest-{Guid.NewGuid():N}");
        Directory.CreateDirectory(dir);
        var problems = new List<string>();
        try
        {
            var sensors = new List<SensorDto> { new("/intelcpu/0/temperature/0", "cpu", "CPU", "temperature", "CPU Package", 50, null, null) };
            var ring = new Ring(60);
            for (int i = 0; i < 70; i++) ring.Add(new Ring.Entry(1000 + i * 5000, [40 + i], null, i < 12 ? 1 : 2));
            Answer(dir, ring.Of(2), sensors);
            if (Read(dir, ask: false)["lines"] != null) problems.Add("the recorder wrote its last readings down without being asked");
            Read(dir, ask: true);
            Answer(dir, ring.Of(2), sensors);
            // The 58 read with this sensor list, after the list itself.
            if (Read(dir, ask: false)["lines"] is not JsonArray { Count: 59 } lines || (string?)lines[0]?["k"] != "sensors" || Json.Num(lines[1]?["t"], 0) != 61_000 || Json.Num(lines[58]?["v"]?[0], 0) != 109) problems.Add("the recorder's last readings came back wrong");
            if (File.Exists(AskIn(dir))) problems.Add("the recorder would answer the same question again");
            Read(dir, ask: true);
            if (Read(dir, ask: false)["lines"] != null) problems.Add("asking again gave the last answer");
        }
        catch (Exception e) { problems.Add($"the recorder's last readings: {e.Message}"); }
        finally { try { Directory.Delete(dir, recursive: true); } catch { } }
        return problems;
    }
}
