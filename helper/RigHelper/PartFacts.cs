// Every fact of every part, for the sheets Rig shows (packages/core/src/sheet): what GPU-Z, CPU-Z, HWiNFO and
// CrystalDiskInfo list. The tables say which facts a part has; the readers in the *Facts.cs files answer them. A fact a
// reader leaves out isn't dropped: it's sent as asked without an answer, and the self-test fails, so a gap is found here
// and not by the person.
//
// Some of it takes seconds (starting Direct3D, reading the memory sticks), so it runs on its own thread and the call
// answers with what there is so far.

using System.Diagnostics;
using System.Reflection;
using System.Text.Json.Nodes;

namespace Rig.Helper;

/// Why a fact has no value, as core names the reasons (Why in packages/core/src/sheet/model.ts).
public static class No
{
    public const string Unsupported = "unsupported", Admin = "admin", PawnIO = "pawnio", Driver = "driver", Asleep = "asleep", Failed = "failed";
}

/// One unit's answers: a graphics chip, a memory stick, a drive. Written by its reader on one thread.
public sealed class FactSheet(string part, string id, string name, bool main = false, string? kind = null)
{
    public string Part => part;
    public string Id => id;
    public string Name => name;
    /// Which sort of unit it is, for a part whose table has groups only some have (FieldGroup.only in core's model.ts).
    public string? Kind => kind;
    readonly Dictionary<string, JsonNode> facts = new(StringComparer.Ordinal);
    public IReadOnlyDictionary<string, JsonNode> Facts => facts;

    /// Answered with a value, not a reason.
    public bool Has(string field) => facts.TryGetValue(field, out var v) && !(v is JsonObject o && o.ContainsKey("why"));

    void Set(string field, JsonNode? v, string whyNot)
    {
        if (v != null) facts[field] = v;
        else if (!facts.ContainsKey(field)) Why(field, whyNot);
    }

    /// A value, or `whyNot` when it's null. The first real value stays: a second source only fills what the first couldn't.
    public FactSheet Put(string field, string? v, string whyNot = No.Failed) { if (!Has(field)) Set(field, string.IsNullOrWhiteSpace(v) ? null : JsonValue.Create(v.Trim()), whyNot); return this; }
    public FactSheet Put(string field, double? v, string whyNot = No.Failed) { if (!Has(field)) Set(field, v is double d && double.IsFinite(d) ? JsonValue.Create(d) : null, whyNot); return this; }
    public FactSheet Put(string field, long? v, string whyNot = No.Failed) { if (!Has(field)) Set(field, v is long n ? JsonValue.Create(n) : null, whyNot); return this; }
    public FactSheet Put(string field, bool? v, string whyNot = No.Failed) { if (!Has(field)) Set(field, v is bool b ? JsonValue.Create(b) : null, whyNot); return this; }
    public FactSheet Put(string field, IEnumerable<string>? v, string whyNot = No.Failed) { if (!Has(field)) Set(field, v == null ? null : new JsonArray(v.Select(x => (JsonNode)JsonValue.Create(x)!).ToArray()), whyNot); return this; }

    public FactSheet Table(string field, string[] cols, IEnumerable<object?[]> rows)
    {
        facts[field] = new JsonObject
        {
            ["cols"] = new JsonArray(cols.Select(c => (JsonNode)JsonValue.Create(c)!).ToArray()),
            ["rows"] = new JsonArray(rows.Select(r => (JsonNode)new JsonArray(r.Select(Cell).ToArray())).ToArray()),
        };
        return this;
    }
    static JsonNode? Cell(object? v) => v switch { null => null, string s => JsonValue.Create(s), bool b => JsonValue.Create(b ? "Yes" : "No"), IConvertible n => JsonValue.Create(Convert.ToDouble(n, System.Globalization.CultureInfo.InvariantCulture)), _ => JsonValue.Create(v.ToString()) };

    /// No value, and the reason. `say` is the reason in the part's own terms, shown as is. Never replaces a value.
    public FactSheet Why(string field, string why, string? say = null)
    {
        if (Has(field)) return this;
        var o = new JsonObject { ["why"] = why };
        if (say != null) o["say"] = say;
        facts[field] = o;
        return this;
    }
    public FactSheet WhyAll(IEnumerable<string> fields, string why, string? say = null) { foreach (var f in fields) if (!facts.ContainsKey(f)) Why(f, why, say); return this; }

    public JsonObject ToJson()
    {
        var o = new JsonObject { ["part"] = part, ["id"] = id, ["name"] = name, ["facts"] = new JsonObject(facts.Select(kv => KeyValuePair.Create(kv.Key, (JsonNode?)kv.Value.DeepClone()))) };
        if (main) o["main"] = true;
        if (kind != null) o["kind"] = kind;
        return o;
    }
}

public static class PartFacts
{
    /// One reader per part. Each gives its units with every field its table lists answered. Add a part's reader here.
    static readonly (string Part, Func<Sensors, string?, IEnumerable<FactSheet>> Read)[] Readers =
    [
        ("gpu", GpuFacts.Read),
        ("cpu", CpuFacts.Read),
        ("motherboard", BoardFacts.Read),
        ("ram", RamFacts.Read),
        ("ssd", DriveFacts.Read),
        ("windows", WindowsFacts.Read),
        ("display", ScreenFacts.Read),
        ("battery", BatteryFacts.Read),
        ("network", NetFacts.Read),
        ("audio", SoundFacts.Read),
        ("psu", PsuFacts.Read),
        ("fans", FanFacts.Read),
    ];

    static readonly Dictionary<string, (string Id, string[]? Only)[]> tables = LoadTables();

    /// The facts the helper answers for a part: the ones its table says are read on the PC. `kind` leaves out the groups
    /// that aren't for that sort of unit.
    public static string[] Fields(string part, string? kind = null) => (tables.GetValueOrDefault(part) ?? []).Where(f => f.Only == null || f.Only.Contains(kind)).Select(f => f.Id).ToArray();

    static Dictionary<string, (string Id, string[]? Only)[]> LoadTables()
    {
        const string prefix = "Rig.Fields.";
        var asm = Assembly.GetExecutingAssembly();
        var all = new Dictionary<string, (string, string[]?)[]>(StringComparer.Ordinal);
        foreach (string name in asm.GetManifestResourceNames().Where(n => n.StartsWith(prefix, StringComparison.Ordinal)))
        {
            using var s = asm.GetManifestResourceStream(name)!;
            var o = JsonNode.Parse(s)!;
            all[(string)o["part"]!] = o["groups"]!.AsArray().SelectMany(g => g!["fields"]!.AsArray()
                .Where(f => f!["from"]!.AsArray().Any(x => (string?)x == "pc"))
                .Select(f => ((string)f!["id"]!, g["only"]?.AsArray().Select(x => (string)x!).ToArray()))).ToArray();
        }
        return all;
    }

    /// Reads one part. What its reader left unanswered is sent as asked without an answer, and named in `gaps`.
    static List<JsonObject> Of(string part, Func<Sensors, string?, IEnumerable<FactSheet>> read, Sensors hw, string? owner, List<string>? gaps)
    {
        List<FactSheet> sheets;
        try { sheets = read(hw, owner).ToList(); }
        catch (Exception e) { gaps?.Add($"reading the {part}'s facts failed: {e.GetType().Name}: {e.Message}"); return []; }
        foreach (var s in sheets)
        {
            var mine = Fields(part, s.Kind);
            var missing = mine.Where(f => !s.Facts.ContainsKey(f)).ToList();
            var unknown = s.Facts.Keys.Where(f => !mine.Contains(f)).ToList();
            if (missing.Count > 0) gaps?.Add($"{part} \"{s.Id}\" left out {string.Join(", ", missing)}");
            if (unknown.Count > 0) gaps?.Add($"{part} answered facts its table doesn't list: {string.Join(", ", unknown)}");
            foreach (var f in missing) s.Why(f, No.Failed);
        }
        return sheets.Select(s => s.ToJson()).ToList();
    }

    static readonly object gate = new();
    static Dictionary<string, List<JsonObject>> units = [];
    static long at;
    static bool reading, read;

    /// What's known now. The first call, and one with `again`, starts a read on its own thread.
    public static JsonObject Read(Sensors hw, string? owner, bool again)
    {
        lock (gate)
        {
            if (!reading && (!read || again))
            {
                reading = true;
                new Thread(() => ReadAll(hw, owner)) { IsBackground = true, Name = "part facts", Priority = ThreadPriority.BelowNormal }.Start();
            }
            return Reply();
        }
    }

    static JsonObject Reply() => new() { ["reading"] = reading, ["at"] = at, ["units"] = new JsonArray(units.Values.SelectMany(x => x).Select(x => (JsonNode)x.DeepClone()).ToArray()) };

    static void ReadAll(Sensors hw, string? owner)
    {
        try
        {
            foreach (var (part, one) in Readers)
            {
                var got = Of(part, one, hw, owner, null);
                lock (gate) if (got.Count > 0 || !units.ContainsKey(part)) units[part] = got;
            }
        }
        finally { lock (gate) { reading = false; read = true; at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); } }
    }

    /// For the self-test: reads everything on this thread, and says what wasn't answered and what took long.
    public static JsonObject Now(Sensors hw, string? owner, List<string> problems)
    {
        var all = new JsonArray();
        var took = new JsonObject();
        foreach (var (part, one) in Readers)
        {
            var t = Stopwatch.StartNew();
            foreach (var u in Of(part, one, hw, owner, problems)) all.Add((JsonNode)u);
            took[part] = t.ElapsedMilliseconds;
            if (t.ElapsedMilliseconds > 60_000) problems.Add($"reading the {part}'s facts took {t.ElapsedMilliseconds / 1000} seconds");
        }
        return new JsonObject { ["units"] = all, ["ms"] = took };
    }
}
