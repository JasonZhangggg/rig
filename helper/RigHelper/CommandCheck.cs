// The helper's side of the command check: the same rules file as
// packages/core/src/check.ts and checkStep in change.ts, applied to what
// PowerShell's own parser found (CommandAst.ps1) instead of to the TypeScript
// reader's tokens. Each function here is the one of the same name there; the
// rules file's `about` says what each test means. The verdicts have the same
// shape, and this one is the one the card shows. Nothing here runs anything:
// the parser's answer comes in as JSON.

using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

public sealed record Touch(string Kind, string Text, string? Value)
{
    public bool Snapshotted => Kind is "registry" or "file" or "service";

    /// What the rules test: the key and value, the path or the name.
    public string RuleText => Kind == "registry" ? $@"{Text}\{Value ?? ""}" : Text;

    public JsonObject ToJson()
    {
        var o = new JsonObject { ["kind"] = Kind, [Kind == "registry" ? "key" : Kind == "file" ? "path" : "name"] = Text };
        if (Kind == "registry" && Value != null) o["value"] = Value;
        return o;
    }
}

/// A change request as the helper keeps it: canonicalCommand in change.ts.
public sealed record Command(string Does, string Read, string Run, string? Undo, IReadOnlyList<Touch> Touches)
{
    const string Missing = "This change request is missing a part: it needs a sentence, a read script, a change script and a list of what it changes.";
    static readonly Regex Hive = new(@"^(?:registry::)?(hkey_current_user|hkcu|hkey_local_machine|hklm)(?::\\|:\z|\\|\z)(.*)\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public static Command? From(JsonNode? n, out string? problem)
    {
        problem = Missing;
        if (n is not JsonObject o || Str(o["does"]) is not string does || does.Trim().Length == 0 || Str(o["read"]) is not string read || Str(o["run"]) is not string run || o["touches"] is not JsonArray list) return null;
        string? undo = Str(o["undo"]);
        if (o["undo"] != null && undo == null) return null;
        var touches = list.Select(TouchOf).ToList();
        if (touches.Contains(null))
        {
            problem = $"{CommandCheck.Words("touch")}.";
            return null;
        }
        problem = null;
        return new Command(does, read, run, undo, touches!);
    }

    static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s : null;
    static bool Wild(string text) => text.IndexOfAny(['*', '?', '[']) >= 0;

    /// A touch as Rig stores it, or null when Rig can't use it.
    public static Touch? TouchOf(JsonNode? n)
    {
        if (n is not JsonObject o || Str(o["kind"]) is not string kind) return null;
        string? text = Str(o[kind == "registry" ? "key" : kind == "file" ? "path" : "name"]);
        if (text == null || text.Trim().Length == 0 || text.Contains(@"\\") || text.StartsWith("//") || Wild(text)) return null;
        switch (kind)
        {
            case "registry":
                string? value = Str(o["value"]);
                if (o["value"] != null && (value == null || Wild(value))) return null;
                var m = Hive.Match(text);
                string rest = m.Success ? m.Groups[2].Value.TrimEnd('\\') : "";
                if (rest.Length == 0) return null;
                return new Touch("registry", $@"{(m.Groups[1].Value.ToLowerInvariant() is "hkey_current_user" or "hkcu" ? "HKCU" : "HKLM")}\{rest}", value);
            case "file":
                return LocalFile(text) ? new Touch("file", text, null) : null;
            case "service" or "task" or "firewall" or "other" or "device":
                return new Touch(kind, text, null);
            default:
                return null;
        }
    }

    /// A file by its full local path, written the way Windows writes it: localFile in check.ts, and Windows' own full form of
    /// the path must be the path itself.
    public static bool LocalFile(string text)
    {
        if (!Regex.IsMatch(text, @"^[a-zA-Z]:\\") || text.Contains(@"\\") || text.Contains('/') || Wild(text) || Regex.IsMatch(text, @"[a-zA-Z0-9]~[0-9]")) return false;
        var parts = text[3..].Split('\\');
        for (int i = 0; i < parts.Length; i++)
            if (parts[i].Length == 0 ? i != parts.Length - 1 : parts[i] is "." or ".." || parts[i].EndsWith('.') || parts[i].EndsWith(' ')) return false;
        try { return Path.GetFullPath(text) == text; }
        catch (Exception e) when (e is ArgumentException or NotSupportedException or PathTooLongException) { return false; }
    }

    public JsonObject ToJson()
    {
        var o = new JsonObject { ["does"] = Does, ["read"] = Read, ["run"] = Run };
        if (Undo != null) o["undo"] = Undo;
        o["touches"] = new JsonArray(Touches.Select(t => (JsonNode)t.ToJson()).ToArray());
        return o;
    }

    /// What an approval is of: every part of the command, each with its length in front so no two commands share one.
    /// packages/core/src/change.ts commandHash gives the same answer.
    public string Hash()
    {
        var parts = new List<string> { "rig-command-1", Does, Read, Run, Undo == null ? "-" : "+" + Undo };
        foreach (var t in Touches) parts.AddRange([t.Kind, t.Text, t.Value == null ? "-" : "+" + t.Value]);
        string text = string.Join("\n", parts.Select(p => $"{p.Length}:{p}"));
        return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(text))).ToLowerInvariant();
    }
}

/// One command found in a script, and which of the step's scripts it is in. `Expects`: the never-list places the rule it
/// matched lets it change (the rules' `expects`), null when that rule has none. `Changes`: the watched places the change on
/// the card is meant to move (the rules' `changes`). `Unknown`: a command Rig has no entry for, which may add to the places
/// in the rules' `unknownCommand.changes` but not change what is there. `Guards`: what Guards.cs checks on this PC before
/// the card is shown and again before it runs (the rules' `guard`), as "disk:1", "letter:e", "account:name", "bcd", or
/// "unreadable" when the rule's values couldn't be read.
public sealed record FoundCommand(string Name, string Says, int Tier, string Script, IReadOnlyList<string>? Expects = null, IReadOnlyList<string>? Changes = null, bool Unknown = false, IReadOnlyList<string>? Guards = null);

/// An undo command that only takes back the run's own command of one of `Verbs` with the same `Key` (the arguments after the verb, up to the app's id).
public sealed record Undoes(string Name, IReadOnlyList<string> Verbs, IReadOnlyList<string> Key);

/// A command a script runs, by its rules name, with its written-out arguments folded.
public sealed record Used(string Name, IReadOnlyList<string> Args);

public sealed record Verdict(bool Allowed, int Tier, bool Admin, string Why, string Refused, IReadOnlyList<FoundCommand> Commands, IReadOnlyList<string> Reasons)
{
    public static Verdict Refuse(string words, string why = "refused", IReadOnlyList<FoundCommand>? commands = null) => new(false, 0, false, why, words, commands ?? [], []);

    public JsonObject ToJson()
    {
        var commands = new JsonArray(Commands.Select(c => (JsonNode)new JsonObject { ["name"] = c.Name, ["says"] = c.Says, ["tier"] = c.Tier, ["script"] = c.Script }).ToArray());
        return Allowed
            ? new JsonObject { ["status"] = "allowed", ["tier"] = Tier, ["admin"] = Admin, ["commands"] = commands, ["reasons"] = new JsonArray(Reasons.Select(r => (JsonNode)r).ToArray()), ["rulesVersion"] = CommandCheck.RulesVersion }
            : new JsonObject { ["status"] = "refused", ["why"] = Why, ["refused"] = Refused, ["commands"] = commands, ["rulesVersion"] = CommandCheck.RulesVersion };
    }

    public static Verdict? From(JsonNode? n)
    {
        if (n is not JsonObject o) return null;
        var commands = (o["commands"] as JsonArray ?? []).Select(c => new FoundCommand(c?["name"]?.ToString() ?? "", c?["says"]?.ToString() ?? "", (int)Json.Num(c?["tier"], 3), c?["script"]?.ToString() ?? "")).ToList();
        return o["status"]?.ToString() == "allowed"
            ? new Verdict(true, (int)Json.Num(o["tier"], 3), o["admin"]?.GetValueKind() == JsonValueKind.True, "", "", commands, (o["reasons"] as JsonArray ?? []).Select(r => r?.ToString() ?? "").ToList())
            : Refuse(o["refused"]?.ToString() ?? "", o["why"]?.ToString() ?? "refused", commands);
    }
}

/// What one change in a script acts on. `none`: something Rig can't name, so no touch can cover it.
public sealed record Write(string Kind, IReadOnlyList<string> Places)
{
    public static readonly Write None = new("none", []);
}

public static class CommandCheck
{
    class Outcome { public string? Says { get; set; } public int? Tier { get; set; } public bool? Admin { get; set; } public string? Never { get; set; } public string? Refused { get; set; } public bool? Item { get; set; } public string[]? Runs { get; set; } public string[]? Given { get; set; } public string[]? Only { get; set; } }
    sealed class GuardRule { public string[]? Disks { get; set; } public string[]? Letters { get; set; } public string[]? Accounts { get; set; } public string[]? Infs { get; set; } public bool Bcd { get; set; } public string[]? Elevated { get; set; } }
    sealed class HostRule { public string Says { get; set; } = ""; public string[] Contains { get; set; } = []; public string[] Is { get; set; } = []; public string[] Describes { get; set; } = []; }
    sealed class UnknownRules
    {
        public string[] Changes { get; set; } = [];
        public TextRule[] Never { get; set; } = [];
        public HostRule Hosts { get; set; } = new();
        public string[] Code { get; set; } = [];
        public string[] Inline { get; set; } = [];
        public string[] Launch { get; set; } = [];
        public string[] Remote { get; set; } = [];
        public string[] Fetched { get; set; } = [];
    }
    sealed class When : Outcome { public string[]? Use { get; set; } public string[]? Undoes { get; set; } public string[]? Expects { get; set; } public string[]? Changes { get; set; } public GuardRule? Guard { get; set; } public string[]? Starts { get; set; } public string[]? Has { get; set; } public string[]? Prefix { get; set; } public string[]? Contains { get; set; } public bool Piped { get; set; } public string[]? After { get; set; } public string[]? Params { get; set; } public string[]? Built { get; set; } public bool Single { get; set; } public bool Positional { get; set; } public Dictionary<string, string>? Fit { get; set; } }
    sealed class Form { public string[]? Starts { get; set; } public string[]? Has { get; set; } public string[]? Params { get; set; } public string[]? Prefix { get; set; } public bool Free { get; set; } public bool Bare { get; set; } }
    sealed class Targets { public string Kind { get; set; } = "path"; public string[]? Values { get; set; } public string[]? Names { get; set; } public string[]? Renames { get; set; } public bool Leaves { get; set; } public int[]? At { get; set; } public bool Write { get; set; } public bool Places { get; set; } public bool Content { get; set; } }
    sealed class Entry : Outcome { public string Name { get; set; } = ""; public bool Exe { get; set; } public bool Literal { get; set; } public bool Blocks { get; set; } public Form[]? Read { get; set; } public When[]? When { get; set; } public Targets? Targets { get; set; } public string[]? Target { get; set; } }
    sealed class PlaceRule { public string Says { get; set; } = ""; public string[] Places { get; set; } = []; public bool Inside { get; set; } public bool Within { get; set; } }
    sealed class TextRule { public string Says { get; set; } = ""; public string[] Contains { get; set; } = []; public string Applies { get; set; } = "change"; public string[]? Changes { get; set; } public string[]? Runs { get; set; } public string[]? Writers { get; set; } public string[]? Makers { get; set; } public string[]? Others { get; set; } public string[]? Args { get; set; } public bool Empty { get; set; } }
    sealed class ReadRoot { public string Root { get; set; } = ""; public string[]? Ends { get; set; } }
    sealed class FileEditRules
    {
        public Dictionary<string, string[]> Formats { get; set; } = [];
        public TextRule[] Never { get; set; } = [];
        public TextRule[] Tier3 { get; set; } = [];
        public string[] At { get; set; } = [];
        public string[] IniValue { get; set; } = [];
        public string[] Hidden { get; set; } = [];
    }
    sealed class RemoteRule { public string[] Params { get; set; } = []; public string Refused { get; set; } = ""; }
    sealed class RootList { public string[] Known { get; set; } = []; public string[] Flat { get; set; } = []; public string[] Inside { get; set; } = []; }
    sealed class PathRules
    {
        public string[] Literal { get; set; } = [];
        public string LiteralPrefix { get; set; } = "";
        public string[] Values { get; set; } = [];
        public string[] Constants { get; set; } = [];
        public string[] Wildcards { get; set; } = [];
        public string[] Programs { get; set; } = [];
        public string[] ReadKinds { get; set; } = [];
        public ReadRoot[] ReadRoots { get; set; } = [];
        public string System { get; set; } = "";
    }
    sealed class RuleSet
    {
        public int Version { get; set; }
        public int MaxLength { get; set; }
        public string[] Disguised { get; set; } = [];
        public string[] ExeSuffixes { get; set; } = [];
        public string[] Always { get; set; } = [];
        public string[] ReadParams { get; set; } = [];
        public RootList Roots { get; set; } = new();
        public PathRules Paths { get; set; } = new();
        public RemoteRule Remote { get; set; } = new();
        public string[] WriterVerbs { get; set; } = [];
        public string[] AdminText { get; set; } = [];
        public string[] SafeTypes { get; set; } = [];
        public string[] SafeMethods { get; set; } = [];
        public string[] SafeStatics { get; set; } = [];
        public string[] Engine { get; set; } = [];
        public string[] Pinned { get; set; } = [];
        public Dictionary<string, string> Constructs { get; set; } = [];
        public Dictionary<string, int> Verbs { get; set; } = [];
        public string[] VerbSays { get; set; } = [];
        public UnknownRules UnknownCommand { get; set; } = new();
        public Dictionary<string, string> Aliases { get; set; } = [];
        public TextRule[] NeverText { get; set; } = [];
        public PlaceRule[] NeverPlaces { get; set; } = [];
        public TextRule[] ProtectText { get; set; } = [];
        public FileEditRules FileEdit { get; set; } = new();
        public Entry[] Commands { get; set; } = [];
    }

    /// `param`: the parameter's name, folded, when the argument is one (`-Name`, or `-Name:` with its value joined on).
    sealed record Arg(string Kind, string Text, string? Param = null);
    sealed record Call(string Name, List<Arg> Args, bool Piped);
    sealed record Find(string What, string Detail, bool Hidden = false);
    sealed record Target(string Text, string Place, string Kind, bool Hidden, bool Literal);
    /// `Program`: a program Rig has no entry for, run by a plain name.
    /// `Joined`: the places a command's plain names make, held to the text rules like the script itself. `Item`: it acts on a whole
    /// file, folder or key (deletes, moves, renames, empties or makes it), not on a value in it. `Loose`: places a cmdlet Rig doesn't know by name was given.
    /// `Only`: the other commands its script may hold (the rules' `only`).
    sealed record Judged(FoundCommand Found, bool Admin, Write? Write = null, string? Stop = null, string StopWhy = "refused", IReadOnlyList<string>? Joined = null, Undoes? Undoes = null, bool Item = false, IReadOnlyList<string>? Loose = null, bool Program = false, IReadOnlyList<string>? Only = null);
    /// A plain name a command gives what it makes or renames, which Rig joins to the place it is in.
    sealed record Named(string Text, bool Rename);

    static readonly RuleSet R = JsonSerializer.Deserialize<RuleSet>(Resource("Rig.Rules.commands.json"), new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
    public static int RulesVersion => R.Version;
    public static string Words(string construct) => R.Constructs[construct];

    public static string Resource(string name)
    {
        using var s = typeof(CommandCheck).Assembly.GetManifestResourceStream(name) ?? throw new InvalidOperationException($"{name} isn't built into RigHelper.");
        return new StreamReader(s, Encoding.UTF8).ReadToEnd();
    }

    /// Characters from hex ranges as the rules write them.
    static Regex CharsOf(string[] ranges) => new("[" + string.Concat(ranges.Select(r => string.Join("-", r.Split('-').Select(h => $@"\u{h.PadLeft(4, '0')}")))) + "]");
    static readonly Regex Disguised = CharsOf(R.Disguised);
    static readonly Dictionary<string, Regex> FileEditChars = new() { ["at"] = CharsOf(R.FileEdit.At), ["iniValue"] = CharsOf(R.FileEdit.IniValue), ["hidden"] = CharsOf(R.FileEdit.Hidden) };

    /// Whether text holds a character a file edit refuses: fileEditRefuses in check.ts.
    public static bool FileEditRefuses(string text, string where) => FileEditChars[where].IsMatch(text);

    /// The formats a file edit may use on this file by its name's ending, and every ending Rig edits: fileEditFormats in check.ts.
    public static (List<string> Formats, List<string> Ends) FileEditFormats(string path)
    {
        string name = PlaceOf(path).Split('\\')[^1];
        string end = name.Contains('.') ? name[name.LastIndexOf('.')..] : "";
        return (R.FileEdit.Formats.Where(kv => kv.Value.Contains(end)).Select(kv => kv.Key).ToList(), R.FileEdit.Formats.Values.SelectMany(e => e).Distinct().ToList());
    }

    /// The words of the file edit rule this path falls under: fileEditPathRule in check.ts.
    public static string? FileEditPathRule(string path, string list) =>
        (list == "never" ? R.FileEdit.Never : R.FileEdit.Tier3).FirstOrDefault(r => r.Contains.Any(c => PlaceOf(path).Contains(Fold(c), StringComparison.Ordinal)))?.Says;

    // PowerShell's parser loads modules, assemblies and DSC resources for these while it parses, so they never reach it.
    static readonly Regex LoadsWhileParsing = new(@"\busing[\s`]+(module|assembly|namespace)\b|(^|[;{}(|&>])[\s`]*configuration[\s`]|\bImport-DscResource\b", RegexOptions.IgnoreCase | RegexOptions.Multiline | RegexOptions.CultureInvariant);
    static readonly Regex SwitchLike = new(@"^(-[a-z]|--[a-z]|/[a-z?])");
    static readonly HashSet<string> Scopes = ["env", "global", "script", "local", "private", "using"];

    /// ASCII-only lower case, as packages/core/src/powershell.ts folds.
    public static string Fold(string text) => string.Create(text.Length, text, (span, t) => { for (int i = 0; i < t.Length; i++) span[i] = t[i] is >= 'A' and <= 'Z' ? (char)(t[i] + 32) : t[i]; });

    /// The form text rules are matched against; see `about` in the rules.
    static string Squash(string text)
    {
        string low = Fold(text).Replace("hkey_local_machine", "hklm").Replace("hkey_current_user", "hkcu").Replace('/', '\\');
        var sb = new StringBuilder(low.Length);
        foreach (char c in low)
        {
            if (c is '`' or '\'' or '"' or '+' or ':' or '^' or ' ' or '\t' or '\r' or '\n') continue;
            if (c == '\\' && sb.Length > 0 && sb[^1] == '\\') continue;
            sb.Append(c);
        }
        // Windows reads a path without its `x\..` steps back, its `.` parts and the dots at the end of a part, so the text is matched without them.
        string flat = sb.ToString();
        for (string next = StepBack.Replace(flat, "", 1); next != flat; next = StepBack.Replace(flat, "", 1)) flat = next;
        return Regex.Replace(Regex.Replace(flat, @"\.+\\", @"\"), @"\\+", @"\");
    }

    static readonly Regex StepBack = new(@"[^\\]+\\\.\.\\");

    static bool Fits(TextRule rule, string flat) => rule.Contains.Any(c => flat.Contains(Squash(c), StringComparison.Ordinal));

    public static string? OnNeverList(string text, string use)
    {
        string flat = Squash(text);
        return R.NeverText.FirstOrDefault(e => (e.Applies == "any" || use != "read") && Fits(e, flat))?.Says;
    }

    public static string? LowersProtection(string text) { string flat = Squash(text); return R.ProtectText.FirstOrDefault(e => Fits(e, flat))?.Says; }
    /// The watched places the protectText rows these texts fit say a change there is meant to move (the rules' `changes`).
    /// The watched places a command Rig doesn't know may add to.
    public static IReadOnlyList<string> UnknownAdds => R.UnknownCommand.Changes;
    public static bool NeedsAdmin(string text) { string flat = Squash(text); return R.AdminText.Any(a => flat.Contains(Squash(a), StringComparison.Ordinal)); }
    /// A program, script or shortcut by its name's ending, which Rig never writes: programFile in check.ts.
    public static bool ProgramFile(string text) => R.Paths.Programs.Any(p => PlaceOf(text).EndsWith(p, StringComparison.Ordinal));
    /// Whether the text names the current user's part of the registry, however it is written.
    public static bool NamesCurrentUser(string text) => Squash(text).Contains("hkcu", StringComparison.Ordinal);

    /// A path as Rig compares it: placeOf in check.ts.
    public static string PlaceOf(string text)
    {
        string p = Regex.Replace(Fold(text).Replace('/', '\\'), @"\\+", @"\");
        p = Regex.Replace(p, @"^(microsoft\.powershell\.core\\)?(registry|filesystem)::", "");
        p = Regex.Replace(p, @"^hkey_current_user(?=\\|\z)", "hkcu");
        p = Regex.Replace(p, @"^hkey_local_machine(?=\\|\z)", "hklm");
        p = Regex.Replace(p, @"^hkey_classes_root(?=\\|\z)", "hkcr");
        p = Regex.Replace(p, @"^hkey_users(?=\\|\z)", "hku");
        p = Regex.Replace(p, @"^hkey_current_config(?=\\|\z)", "hkcc");
        p = Regex.Replace(p, @"^(hkcu|hklm|hkcr|hku|hkcc):\\?", @"$1\");
        return Regex.Replace(p, @"^(?![a-z]:\\\z)(.+)\\\z", "$1", RegexOptions.Singleline);
    }

    static string KindOf(string place)
    {
        if (Regex.IsMatch(place, @"^(hkcu|hklm|hkcr|hku|hkcc)(\\|\z)")) return "registry";
        if (Regex.IsMatch(place, @"^[a-z]:\\")) return "file";
        if (Regex.IsMatch(place, @"^[a-z][A-Za-z0-9_.-]+:")) return "drive";
        return place.IndexOfAny(['\\', ':']) >= 0 ? "relative" : "name";
    }

    /// The touch covers the place when they are the same or the place is inside it.
    public static bool Covers(string touch, string place) => place == touch || place.StartsWith(touch + @"\", StringComparison.Ordinal);
    /// A place Windows would read as another one: a `..` part, a `.` part after a backslash, or, in a file's full path, a part that ends in a dot or a space.
    static bool Dots(string place) => Regex.IsMatch(place, @"(^|\\)\.\.(\\|\z)") || Regex.IsMatch(place, @"\\\.(\\|\z)") || (Regex.IsMatch(place, @"^[a-z]:\\") && Regex.IsMatch(place, @"[. ](\\|\z)"));

    /// A file named with a colon after its drive letter: a stream, which Windows can read as the file itself (`x.exe::$DATA` is `x.exe`).
    static bool Streamed(string place) => Regex.IsMatch(place, @"^[a-z]:\\") && place.IndexOf(':', 2) > 0;
    /// Whether a place names a program, script or shortcut by its ending, read the way Windows opens it.
    static bool ProgramPlace(string place) => R.Paths.Programs.Any(p => place.EndsWith(p, StringComparison.Ordinal) || Opened(place).EndsWith(p, StringComparison.Ordinal));

    static bool Pinned(string name)
    {
        string low = Fold(name);
        if (low.StartsWith('$')) low = low[1..];
        low = Regex.Replace(low, "^(global|script|local|private):", "");
        low = Regex.Replace(low, @"^variable:\\?", "");
        low = Regex.Replace(low, @"^env:\\?", "env:");
        return R.Pinned.Contains(low);
    }

    static List<Arg> Shown(IEnumerable<Arg> args) => args.Where(a => a.Kind != "block").ToList();
    static bool IsParam(Arg a) => a.Kind == "switch" || a.Param != null;
    static string HeadOf(Arg a) => a.Param ?? Fold(a.Text).Split(':')[0];
    static string? InlineOf(Arg a) { string head = HeadOf(a); return a.Text.Length > head.Length ? a.Text[(head.Length + 1)..] : null; }
    static bool Abbreviates(string head, string listed) => head.Length > 1 && (listed.StartsWith(head, StringComparison.Ordinal) || head.StartsWith(listed, StringComparison.Ordinal));
    static string[]? Folded(string[]? xs) => xs?.Select(Fold).ToArray();

    /// The values a command gives for the listed names: valuesFor in check.ts.
    static List<Arg> ValuesFor(List<Arg> shown, string[] names)
    {
        var o = new List<Arg>();
        for (int k = 0; k < shown.Count; k++)
        {
            var a = shown[k];
            string? joined = a.Kind == "hidden" ? null : names.FirstOrDefault(p => p.EndsWith('=') && Fold(a.Text).StartsWith(p, StringComparison.Ordinal));
            if (joined != null)
            {
                string rest = a.Text[joined.Length..];
                if (rest.Length > 0) o.Add(new Arg("word", rest));
                else if (k + 1 < shown.Count) o.Add(shown[k + 1]);
                continue;
            }
            if (!IsParam(a) || !names.Any(p => !p.EndsWith('=') && Abbreviates(HeadOf(a), p))) continue;
            string? inline = InlineOf(a);
            if (!string.IsNullOrEmpty(inline)) o.Add(new Arg("word", inline));
            else if (k + 1 < shown.Count) o.Add(shown[k + 1]);
        }
        return o;
    }

    /// The program a command line starts: programOf in check.ts.
    static (string Prog, string After) ProgramOf(string text)
    {
        var quoted = Regex.Match(text, "^\"([^\"]+)\"");
        if (quoted.Success) return (quoted.Groups[1].Value, text[quoted.Length..]);
        string first = Regex.Match(text, @"^[^ \t\r\n\f\v]+").Value;
        return (first, text[first.Length..]);
    }

    static readonly UnknownRules U = R.UnknownCommand;
    static bool SwitchLike2(string low) => Regex.IsMatch(low, @"^(-|--|/)[a-z?]");
    /// A name Rig takes for a script host or interpreter: hostName in check.ts.
    public static bool HostName(string b) =>
        U.Hosts.Contains.Any(c => b.Contains(c, StringComparison.Ordinal))
        || U.Hosts.Is.Contains(Regex.Replace(Regex.Replace(Regex.Replace(b, @"[-_.]?(x?64|x?86|32)\z", ""), @"[0-9.]+\z", ""), @"w\z", "")) || U.Hosts.Is.Contains(b);

    static readonly Regex Splits = new(@"[ \t\r\n\f\v""'=,;|<>()]+");
    static readonly Regex Address = new(@"(^|[^0-9.])([0-9]{1,3}\.){3}[0-9]{1,3}(\z|[^0-9.])");

    /// A name Rig has an `exe` entry for, refuses by name, or takes for a script host: namesProgram in check.ts.
    static bool NamesProgram(string b) =>
        b.Length > 0 && (R.Commands.Any(e => e.Exe && Fold(e.Name) == b) || U.Never.Any(n => n.Contains.Any(c => b.Contains(Fold(c), StringComparison.Ordinal))) || HostName(b));

    /// What the arguments of a program Rig doesn't know hide, or null: hides in check.ts.
    static (string Key, string Detail)? Hides(IEnumerable<string> texts)
    {
        foreach (string text in texts)
        {
            string low = Fold(text), head = low.Split(':', '=')[0];
            // A switch that takes code, or one with code joined straight on (-e"print(1)" reaches the program as -eprint(1)).
            if (SwitchLike2(low) && (U.Inline.Contains(head) || low.IndexOfAny(['(', ';', '{']) >= 0)) return ("inline-code", text);
            if (SwitchLike2(low) && U.Launch.Any(w => head.Contains(w, StringComparison.Ordinal))) return ("launcher", text);
            if (SwitchLike2(low) && U.Remote.Any(p => head.StartsWith(p, StringComparison.Ordinal))) return ("other-computer", text);
            if (low.StartsWith('@') && low.Length > 1) return ("runs-code", text);
            foreach (string token in Splits.Split(low))
            {
                // The piece itself, and each part of it that ends before a colon (a stream, as in x.js::$DATA, or a value joined on).
                var ends = Enumerable.Range(0, token.Length).Where(i => token[i] == ':').Select(i => token[..i]).Prepend(token).Select(t => t.TrimEnd('.', ' '));
                if (ends.Any(t => U.Code.Any(x => t.Length > x.Length && t.EndsWith(x, StringComparison.Ordinal)))) return ("runs-code", text);
                if (Address.IsMatch(token)) return ("other-computer", text);
                // Another program named without .exe: by a path, any program Rig has rules for or refuses by name; by a bare word, a shell, script host or launcher.
                bool pathed = token.Contains('\\') || token.IndexOf('/', Math.Min(1, token.Length)) > 0;
                string last = Regex.Replace(token[(Math.Max(token.LastIndexOf('\\'), token.LastIndexOf('/')) + 1)..].Split(':')[0].TrimEnd('.', ' '), @"\.(exe|com)\z", "");
                if (pathed ? NamesProgram(last) : last.Length > 1 && HostName(last)) return ("runs-code", text);
            }
        }
        return null;
    }

    /// A command line's arguments as separate words, quotes dropped: wordsOf in check.ts.
    static List<string> WordsOf(string rest) =>
        Regex.Matches(rest, "\"([^\"]*)\"|([^ \t\r\n\f\v]+)").Select(m => m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value).Where(w => w.Length > 0).ToList();

    /// What is wrong with a program's name and folder for one Windows starts later, or null when it may be: the test of startsLater in check.ts.
    static bool LaterProgram(string prog, string text)
    {
        string place = PlaceOf(prog), b = Regex.Replace(place[(place.LastIndexOf('\\') + 1)..], @"\.exe\z", "");
        return Regex.IsMatch(place, @"^[a-z]:\\") && place.EndsWith(".exe", StringComparison.Ordinal) && text.IndexOfAny(['%', '$', '`', '~', '*', '?']) < 0 && !Dots(place) && !(place + @"\").Contains(@"\windows\", StringComparison.Ordinal)
            && !R.Commands.Any(e => e.Exe && Fold(e.Name) == b) && !U.Never.Any(n => n.Contains.Any(c => b.Contains(Fold(c), StringComparison.Ordinal)))
            && !HostName(b) && !U.Fetched.Any(f => place.Contains(f, StringComparison.Ordinal));
    }

    /// What is wrong with the program a change would have Windows start later, or null: startsLater in check.ts. `programs` gets each program's place.
    static string? StartsLater(List<Arg> values, bool native, List<Arg> given, List<string>? programs = null)
    {
        if (values.Count == 0) return "no program named";
        if (given.Any(v => v.Kind == "hidden")) return "arguments worked out while the script runs";
        foreach (var v in values)
        {
            if (v.Kind == "hidden") return "a program worked out while the script runs";
            string text = v.Text.Trim(' ', '\t', '\r', '\n', '\f', '\v');
            // PowerShell can't be relied on to hand a program double quotes inside an argument, so for sc, schtasks and reg the path has no spaces and no quotes.
            if (native && text.Contains('"')) return text;
            var (prog, rest) = ProgramOf(text);
            if (!LaterProgram(prog, text)) return prog.Length > 0 ? prog : text.Length > 0 ? text : "no program named";
            if (Hides(WordsOf(rest).Concat(given.SelectMany(g => WordsOf(g.Text)))) is var (_, detail)) return $"{prog} {detail}";
            programs?.Add(PlaceOf(prog));
        }
        return null;
    }

    /// Whether a command line found on this PC (a new service's, task's or startup entry's) names a program a card could have
    /// asked Windows to start later: the same test as StartsLater, for what a command Rig doesn't know added.
    public static bool MayStartLater(string commandLine, out string program)
    {
        program = "";
        string text = commandLine.Trim(' ', '\t', '\r', '\n', '\f', '\v');
        if (text.Length == 0) return false;
        var (prog, rest) = ProgramOf(text);
        if (!LaterProgram(prog, text) || Hides(WordsOf(rest)) != null) return false;
        program = PlaceOf(prog);
        return true;
    }

    /// Whether a file's own description names a script host or interpreter: one of the rules' distinctive names, or one of its phrases.
    public static bool HostDescribed(string text)
    {
        string low = Fold(text);
        return U.Hosts.Contains.Concat(U.Hosts.Describes).Any(w => Regex.IsMatch(low, $@"(^|[^a-z]){Regex.Escape(w)}([^a-z]|\z)"));
    }

    /// The rules' name for a program Rig has an entry for, or a word of the rules that refuses a name like this one; null for any other name.
    public static string? KnownProgram(string b)
    {
        b = Fold(b);
        if (R.Commands.FirstOrDefault(e => e.Exe && Fold(e.Name) == b) is Entry e) return e.Name;
        if (U.Never.FirstOrDefault(n => n.Contains.Any(c => b.Contains(Fold(c), StringComparison.Ordinal))) != null) return b;
        return HostName(b) ? b : null;
    }

    static List<Arg> ValuesAfter(List<Arg> shown, string[] names)
    {
        var o = new List<Arg>();
        for (int k = 0; k < shown.Count; k++)
        {
            var a = shown[k];
            if (!IsParam(a) || !names.Any(p => Abbreviates(HeadOf(a), p))) continue;
            string? inline = InlineOf(a);
            if (!string.IsNullOrEmpty(inline)) o.Add(new Arg("word", inline));
            else if (k + 1 < shown.Count) o.Add(shown[k + 1]);
        }
        return o;
    }

    static bool Matches(When m, Call call, string use, bool strict, bool exe)
    {
        if (m.Use != null && !m.Use.Contains(use)) return false;
        var shown = m.After != null ? ValuesAfter(Shown(call.Args), m.After) : Shown(call.Args);
        var t = shown.Select(a => Fold(a.Text)).ToList();
        bool unseen = strict && shown.Any(a => a.Kind == "hidden");
        string[]? starts = Folded(m.Starts), has = Folded(m.Has), prefix = Folded(m.Prefix), contains = Folded(m.Contains);
        if (m.Piped && !call.Piped) return false;
        if (m.After != null && shown.Count == 0) return false;
        // A cmdlet's parameter is only ever a parameter: a quoted '-Program' is a value.
        bool Named(string x, int k) => exe || !x.StartsWith('-') || IsParam(shown[k]);
        if (starts != null)
            for (int k = 0; k < starts.Length; k++)
                if (!((k < t.Count && t[k] == starts[k] && Named(starts[k], k)) || (strict && k < shown.Count && shown[k].Kind == "hidden"))) return false;
        if (has != null && !unseen && !t.Where((x, k) => has.Contains(x) && Named(x, k)).Any()) return false;
        bool prefixUnseen = unseen && (exe || m.After != null);
        bool FitsPrefix(string x, Arg a) => prefix!.Any(p => x.StartsWith(p, StringComparison.Ordinal) || ((x.StartsWith('-') || x.StartsWith('/')) && Abbreviates(HeadOf(a), p)));
        if (prefix != null && !prefixUnseen && !shown.Where((a, k) => FitsPrefix(t[k], a)).Any()) return false;
        if (contains != null && !unseen && !t.Any(x => contains.Any(p => x.Contains(p, StringComparison.Ordinal)))) return false;
        if (m.Params != null && !FitsParams(m.Params, call.Args, starts?.Length ?? 0, m.Built)) return false;
        if (m.Single && !Single(Shown(call.Args), starts?.Length ?? 0)) return false;
        if (m.Positional && Single(Shown(call.Args), starts?.Length ?? 0)) return false;
        if (m.Fit != null && !FitsValues(m.Fit, Shown(call.Args))) return false;
        return true;
    }

    /// No list and nothing positional: every argument after `starts` that isn't a parameter is the one value right after a parameter with no value after its colon.
    static bool Single(List<Arg> shown, int skip) =>
        shown.Select((a, k) => k < skip || IsParam(a) || (k > 0 && IsParam(shown[k - 1]) && string.IsNullOrEmpty(InlineOf(shown[k - 1])))).All(x => x);

    /// What the parameter at `k` is given: the text after its colon, then each argument that isn't a parameter right after it (a list).
    static List<string> GivenTo(List<Arg> shown, int k)
    {
        string? inline = InlineOf(shown[k]);
        var o = string.IsNullOrEmpty(inline) ? new List<string>() : [inline];
        for (int j = k + 1; j < shown.Count && !IsParam(shown[j]); j++) o.Add(shown[j].Text);
        return o;
    }

    /// Every value given to a listed parameter matches its pattern in full.
    static bool FitsValues(Dictionary<string, string> fit, List<Arg> shown) =>
        shown.Select((a, k) => (a, k)).All(x =>
        {
            if (!IsParam(x.a)) return true;
            string? pattern = fit.FirstOrDefault(p => Abbreviates(HeadOf(x.a), Fold(p.Key))).Value;
            return pattern == null || GivenTo(shown, x.k).All(v => Regex.IsMatch(Fold(v), $"^(?:{pattern})\\z", RegexOptions.CultureInvariant));
        });

    /// A positive grammar for a rule that allows: nothing hidden but the one value right after a `built` parameter, and every switch after `starts` is listed, written in full.
    static bool FitsParams(string[] ps, List<Arg> args, int skip, string[]? built = null)
    {
        var shown = Shown(args);
        var listed = Folded(ps)!;
        if (shown.Where((a, k) => a.Kind == "hidden" && !(built != null && k > 0 && IsParam(shown[k - 1]) && built.Contains(Fold(shown[k - 1].Text)))).Any()) return false;
        return shown.Skip(skip).Select(a => Fold(a.Text)).All(x => !((x.StartsWith('-') || x.StartsWith('/')) && x.Length > 1) || listed.Contains(x.Split(':')[0]));
    }

    /// Null when the arguments fit the read form, else the argument that doesn't. A program gets text, so for `exe` a hidden argument could be any switch.
    static string? OffForm(Form f, List<Arg> args, bool exe = false)
    {
        var shown = Shown(args);
        var t = shown.Select(a => Fold(a.Text)).ToList();
        string[] starts = Folded(f.Starts) ?? [];
        for (int k = 0; k < starts.Length; k++)
            if (k >= shown.Count || shown[k].Kind == "hidden" || t[k] != starts[k]) return k < shown.Count && shown[k].Text.Length > 0 ? shown[k].Text : "its arguments";
        if (f.Bare && shown.Count > starts.Length) return shown[starts.Length].Text.Length > 0 ? shown[starts.Length].Text : "an argument it can't see";
        if (f.Has != null && !f.Has.Any(t.Contains)) return $"no {f.Has[0]}";
        if ((f.Free || exe) && shown.Any(a => a.Kind == "hidden")) return "an argument it can't see";
        if (f.Free) return null;
        string[] ps = f.Params ?? [], prefix = f.Prefix ?? [];
        foreach (string x in t.Skip(starts.Length))
        {
            if (!((x.StartsWith('-') || x.StartsWith('/')) && x.Length > 1)) continue;
            string head = x.Split(':')[0];
            if (!ps.Contains(head) && !R.ReadParams.Contains(head) && !prefix.Any(p => x.StartsWith(p, StringComparison.Ordinal))) return x;
        }
        return null;
    }

    static bool LiteralParam(string head) => R.Paths.Literal.Contains(head) || (head.Length > 1 && R.Paths.LiteralPrefix.StartsWith(head, StringComparison.Ordinal));

    static List<Target> TargetsOf(Call call, Targets t, List<Named> named)
    {
        var shown = Shown(call.Args).Where(a => a.Kind == "hidden" || !R.Paths.Constants.Contains(Fold(a.Text))).ToList();
        Target Make(Arg a, bool literal)
        {
            bool hidden = a.Kind == "hidden";
            string place = hidden ? "" : PlaceOf(a.Text);
            return new Target(a.Text, place, hidden ? "name" : KindOf(place), hidden, literal);
        }
        if (t.At != null) return t.At.Where(k => k < shown.Count).Select(k => Make(shown[k], false)).ToList();
        string[] values = t.Values ?? [], names = t.Names ?? [], renames = t.Renames ?? [];
        bool PlainName(Target x) => !x.Hidden && x.Kind == "name" && !R.Paths.Wildcards.Any(w => x.Text.Contains(w, StringComparison.Ordinal))
            && !(t.Places && R.Paths.Programs.Any(p => x.Place.EndsWith(p, StringComparison.Ordinal)));
        var o = new List<Target>();
        for (int k = 0; k < shown.Count; k++)
        {
            var a = shown[k];
            if (!IsParam(a)) { o.Add(Make(a, false)); continue; }
            string head = HeadOf(a);
            string role = LiteralParam(head) ? "literal" : values.Contains(head) || R.Paths.Values.Contains(head) ? "value" : names.Contains(head) || renames.Contains(head) ? "name" : "path";
            void Add(Target x)
            {
                if (role == "literal" || (role == "name" && !PlainName(x))) o.Add(x);
                else if (role == "name") named.Add(new Named(x.Place, renames.Contains(head)));
            }
            string? inline = InlineOf(a);
            if (!string.IsNullOrEmpty(inline))
            {
                if (role == "path") o.Add(Make(new Arg("word", inline), false));
                else Add(Make(new Arg("word", inline), role == "literal"));
                continue;
            }
            if (role == "path" || k + 1 >= shown.Count || IsParam(shown[k + 1])) continue;
            k++;
            Add(Make(shown[k], role == "literal"));
        }
        return o;
    }

    static bool UnderRoot(string place, ReadRoot r)
    {
        var parts = r.Root.Split('\\').Where(p => p.Length > 0).ToArray();
        var have = place.Split('\\');
        if (have.Length <= parts.Length || !parts.Select((p, k) => p == "*" || p == have[k]).All(x => x)) return false;
        return r.Ends == null || r.Ends.Any(e => place.EndsWith(e, StringComparison.Ordinal));
    }

    /// Refuses what the targets of a file, registry or service command can't be, and says what it writes to.
    static (string Key, string Detail, string Why)? CheckTargets(Targets t, Entry entry, Call call, string use, string name, out Write write, out List<string> joined)
    {
        write = Write.None;
        joined = [];
        var named = new List<Named>();
        var targets = TargetsOf(call, t, named);
        var shown = targets.Where(x => !x.Hidden).ToList();
        string At(Target x) => $"{name} {x.Text}";
        if (t.Kind == "service")
        {
            write = targets.Any(x => x.Hidden) ? Write.None : new Write("service", shown.Select(x => x.Place).ToList());
            return null;
        }
        if (shown.FirstOrDefault(x => !x.Literal && R.Paths.Wildcards.Any(w => x.Text.Contains(w, StringComparison.Ordinal))) is Target wild) return ("wildcard", At(wild), "refused");
        if (shown.FirstOrDefault(x => Dots(x.Place)) is Target up) return ("dots", At(up), "refused");
        if (use == "read")
        {
            if (entry.Literal && call.Piped) return ("piped-read", name, "notRead");
            if (shown.FirstOrDefault(x => !R.Paths.ReadKinds.Contains(x.Kind)) is Target odd) return ("read-kind", At(odd), "notRead");
        }
        else if (t.Write)
        {
            if (targets.Any(x => x.Hidden)) return ("not-literal-change", name, "refused");
            if (shown.FirstOrDefault(x => x.Kind is "relative" or "name") is Target loose) return ("relative", At(loose), "refused");
            if (!shown.Any(x => x.Kind is "registry" or "file" or "drive")) return ("full-path", name, "refused");
            if (shown.FirstOrDefault(x => Streamed(x.Place)) is Target stream) return ("stream", At(stream), "refused");
        }
        if (t.Content)
        {
            var outside = shown.FirstOrDefault(x => x.Kind != "file" || !R.Paths.ReadRoots.Any(r => UnderRoot(x.Place, r)));
            if (outside != null || shown.Count == 0) return ("read-place", outside != null ? At(outside) : name, use == "read" ? "notRead" : "refused");
        }
        if (t.Places && use != "read" && shown.FirstOrDefault(x => ProgramPlace(x.Place)) is Target prog) return ("program-file", At(prog), "refused");
        var places = shown.Where(x => x.Kind is "registry" or "file").Select(x => x.Place).ToList();
        // A plain name is made inside each place, or, for a rename, beside it; a copy or move can land inside the other place under its own last name.
        static string Leaf(string p) => p[(p.LastIndexOf('\\') + 1)..];
        joined = named.SelectMany(n => places.Select(p => $@"{(n.Rename && p.Contains('\\') ? p[..p.LastIndexOf('\\')] : p)}\{n.Text}")).ToList();
        if (t.Leaves) joined.AddRange(places.SelectMany(p => places.Where(q => q != p).Select(q => $@"{p}\{Leaf(q)}")));
        if (!shown.Any(x => x.Kind == "drive")) write = new Write("path", places.Concat(joined).ToList());
        return null;
    }

    /// The written-out values of a call whose place is a file or registry key.
    static List<string> FullPlaces(Call call) =>
        Shown(call.Args).SelectMany(a => !IsParam(a) ? [a.Text] : InlineOf(a) is string inline && inline.Length > 0 ? new[] { inline } : []).Select(PlaceOf).Where(p => KindOf(p) is "file" or "registry").ToList();

    /// A file place the way Windows opens it: no `.` parts, no dots or spaces at the end of a part, and no stream after a part's colon.
    static string Opened(string place)
    {
        if (KindOf(place) != "file") return place;
        var parts = place.Split('\\');
        return string.Join('\\', parts.Skip(1).Select(p => p.Split(':')[0].TrimEnd('.', ' ')).Where(p => p is not ("" or ".")).Prepend(parts[0]));
    }

    /// Whether `inner` is `outer` or inside it, where a * part of the rule's place (`own`) stands for one folder name: coversOwn in check.ts.
    static bool CoversOwn(string outer, string inner, string own)
    {
        string[] a = outer.Split('\\'), b = inner.Split('\\'), wild = own.Split('\\');
        if (a.Length > b.Length) return false;
        for (int k = 0; k < a.Length; k++) if (a[k] != b[k] && !(k < wild.Length && wild[k] == "*")) return false;
        return true;
    }

    /// For a self-test: the folders Rig is installed in, in place of the ones found on this PC.
    internal static Func<IReadOnlyList<string>>? TestOnlyOwnFolders { get; set; }

    /// The folders Rig is installed in on this PC, as places, which no rule can know: the helper's own when Rig.exe sits
    /// beside it, and each install on the recorder's list (kept where only administrators write).
    static readonly Lazy<IReadOnlyList<string>> FoundOwnFolders = new(() =>
    {
        var list = new List<string>();
        void Add(string? dir)
        {
            try
            {
                if (string.IsNullOrWhiteSpace(dir)) return;
                string full = Path.GetFullPath(dir).TrimEnd('\\');
                // A drive's root or a folder straight under it is never taken for Rig's own.
                if (full.Count(c => c == '\\') < 2 || !File.Exists(Path.Combine(full, "Rig.exe"))) return;
                string place = PlaceOf(full);
                if (KindOf(place) == "file" && !list.Contains(place)) list.Add(place);
            }
            catch { }
        }
        Add(AppContext.BaseDirectory);
        try { foreach (string d in RecorderSetup.InstallDirs(RecorderPaths.Data)) Add(d); } catch { }
        return list;
    });

    /// The never-list words for a change that acts on one of `neverPlaces` or a place that holds it, or (for one with `Inside` or `Within`) a place inside it.
    /// With `Within`, a place that holds it counts only when a command with targets acts on that whole place itself, not when it makes or puts something in it.
    /// The folders Rig is installed in on this PC are held to the rules' own `within` entry, whatever they are called.
    static string? OnNeverPlace(Judged j)
    {
        var written = (j.Write?.Kind == "path" ? j.Write.Places : []).Select(Opened).ToList();
        var places = written.Concat((j.Loose ?? []).Select(Opened)).ToList();
        var filled = (j.Joined ?? []).Select(Opened).Select(q => q[..Math.Max(0, q.LastIndexOf('\\'))]).ToList();
        var own = TestOnlyOwnFolders?.Invoke() ?? FoundOwnFolders.Value;
        var rules = R.NeverPlaces.AsEnumerable();
        if (own.Count > 0 && R.NeverPlaces.FirstOrDefault(g => g.Within) is PlaceRule mine) rules = rules.Append(new PlaceRule { Says = mine.Says, Places = [.. own], Within = true });
        return rules.FirstOrDefault(g => g.Places.Any(o =>
            (g.Within ? j.Item && written.Any(p => CoversOwn(p, o, o) && !filled.Contains(p)) : places.Any(p => CoversOwn(p, o, o) && (g.Inside || j.Item)))
            || ((g.Inside || g.Within) && places.Any(p => CoversOwn(o, p, o)))))?.Says;
    }

    /// Refuses what a command Rig doesn't know by name can't be given in a change: anything hidden, a place with `..`, a wildcard in a full path, and for a writer a program file.
    static (string Key, string Detail)? CheckUnlisted(Call call, string verb, string name)
    {
        var shown = Shown(call.Args);
        if (shown.Any(a => a.Kind == "hidden")) return ("not-literal-change", name);
        var values = shown.SelectMany(a => !IsParam(a) ? [a.Text] : InlineOf(a) is string inline && inline.Length > 0 ? new[] { inline } : []).ToList();
        string At(string v) => $"{name} {v}";
        if (values.FirstOrDefault(v => Dots(PlaceOf(v))) is string up) return ("dots", At(up));
        bool Full(string v) => KindOf(PlaceOf(v)) is "file" or "registry";
        if (values.FirstOrDefault(v => Full(v) && R.Paths.Wildcards.Any(w => v.Contains(w, StringComparison.Ordinal))) is string wild) return ("wildcard", At(wild));
        if (values.FirstOrDefault(v => Streamed(PlaceOf(v))) is string stream) return ("stream", At(stream));
        if (R.WriterVerbs.Contains(verb) && values.FirstOrDefault(v => Full(v) && ProgramPlace(PlaceOf(v))) is string prog) return ("program-file", At(prog));
        return null;
    }

    /// Whether a program's path is in a folder only administrators write: inKnownRoot in check.ts.
    static bool InKnownRoot(string path)
    {
        if (R.Roots.Known.FirstOrDefault(r => path.StartsWith(r, StringComparison.Ordinal)) is not string root) return false;
        string rest = path[root.Length..];
        return !R.Roots.Flat.Contains(root) || !rest.Contains('\\') || R.Roots.Inside.Any(i => rest.StartsWith(i, StringComparison.Ordinal) && !rest[i.Length..].Contains('\\'));
    }

    static Judged Judge(Call call, string use)
    {
        string raw = Fold(call.Name);
        bool pathed = raw.Contains('\\') || raw.Contains('/');
        string b = raw[(Math.Max(raw.LastIndexOf('\\'), raw.LastIndexOf('/')) + 1)..];
        string typed = call.Name[(call.Name.Length - b.Length)..];
        bool exe = R.ExeSuffixes.Any(x => b.EndsWith(x, StringComparison.Ordinal));
        if (exe) b = b[..^4];
        if (!pathed && !exe && R.Aliases.TryGetValue(b, out string? full)) b = full;
        var entry = R.Commands.FirstOrDefault(e => Fold(e.Name) == b && (e.Exe || !(pathed || exe)));
        string name = entry?.Name ?? (b == Fold(typed) ? typed : b);

        FoundCommand Found(string says, int tier) => new(name, says, tier, use);
        Judged Stop(string words, string why = "refused") => new(Found(words, 3), false, null, words, why);
        Judged Construct(string key, string? detail = null, string why = "refused") => Stop($"{R.Constructs[key]} ({detail ?? call.Name}).", why);
        Judged Pass(Outcome o, int tier, Write? write = null) =>
            new(Found($"{name}: {o.Says ?? entry?.Says ?? ""}", tier), use != "read" && (o.Admin ?? entry?.Admin ?? false), tier > 0 ? write ?? Write.None : null);
        Judged? Block(Outcome o) => o.Never != null ? Stop($"Rig won't run {name}: it {o.Never}.", "never") : o.Refused != null ? Stop($"Rig won't run {name}: it {o.Refused}.") : null;

        Judged? remote = !pathed && !exe && entry?.Exe != true && Shown(call.Args).Any(a => IsParam(a) && entry?.Target?.Contains(HeadOf(a)) != true && R.Remote.Params.Any(p => Abbreviates(HeadOf(a), p)))
            ? Stop($"Rig won't run {name}: it {R.Remote.Refused}.") : null;

        if (b.Contains('.')) return Construct("script-file");
        if (pathed && (raw.Contains("..") || !Regex.IsMatch(raw, @"^[a-z]:[\\/]"))) return Construct("path");
        // A program outside the folders only admins write may not be the one its name says, so it is never more than unknown.
        bool elsewhere = pathed && !InKnownRoot(raw.Replace('/', '\\'));
        // A command Rig doesn't know, in a change: tier 3, as the person, with every argument written out.
        Judged Unknown()
        {
            // A plain name could be a script, a function or a batch file of that name: a program is named with .exe, a cmdlet as Verb-Noun.
            if (!exe && (pathed || !Regex.IsMatch(b, @"^[a-z]+-[a-z][a-z0-9]*\z"))) return Construct("unknown-name", name);
            if (CheckUnlisted(call, "", name) is var (uKey, uDetail)) return Construct(uKey, uDetail);
            string? guard = null;
            if (exe)
            {
                if (HostName(b)) return Stop($"Rig won't run {name}: it {U.Hosts.Says}.");
                // What another command hands it isn't on the card, and a program Rig doesn't know may take that as code.
                if (call.Piped) return Construct("piped-program", name);
                if (pathed && U.Fetched.Any(f => PlaceOf(raw).Contains(f, StringComparison.Ordinal))) return Construct("fetched-program", name);
                var given = Shown(call.Args).Select(a => Fold(a.Text)).ToList();
                if (U.Never.FirstOrDefault(n => n.Args?.Any(w => given.Any(g => g.Contains(w, StringComparison.Ordinal))) == true) is TextRule word) return Stop($"Rig won't run {name}: it {word.Says}.", "never");
                if (Hides(Shown(call.Args).Select(a => a.Text)) is var (hKey, hDetail)) return Construct(hKey, $"{name} {hDetail}");
                // The helper looks at the file itself before the card is shown (Guards.cs).
                guard = $"program:{(pathed ? PlaceOf(raw) : $@"{R.Paths.System}\{raw}")}";
            }
            return new Judged(Found($"{name}: {R.Constructs["unknown-change"]}", 3) with { Unknown = true, Guards = guard == null ? null : [guard] }, false, Write.None, Item: true, Loose: FullPlaces(call), Program: !pathed);
        }
        if (entry == null)
        {
            if (remote != null) return remote;
            if (use == "read") return Construct("unknown-read", name, "notRead");
            if (R.UnknownCommand.Never.FirstOrDefault(n => n.Contains.Any(c => b.Contains(Fold(c), StringComparison.Ordinal))) is TextRule banned) return Stop($"Rig won't run {name}: it {banned.Says}.", "never");
            if (pathed) return Unknown();
            int dash = b.IndexOf('-');
            if (dash <= 0 || exe || !R.Verbs.TryGetValue(b[..dash], out int verbTier)) return Unknown();
            if (CheckUnlisted(call, b[..dash], name) is var (oddKey, oddDetail)) return Construct(oddKey, oddDetail);
            return new Judged(Found($"{name}: {R.VerbSays[verbTier]}", verbTier), verbTier >= 2, verbTier > 0 ? Write.None : null, Item: true, Loose: FullPlaces(call));
        }
        if (entry.Blocks && call.Args.Any(a => a.Kind is "word" or "hidden")) return Construct("member-by-name", name);
        var rule = entry.When?.FirstOrDefault(w => Matches(w, call, use, w.Never != null || w.Refused != null || w.Tier == 3, entry.Exe));
        if (rule != null && (rule.Never != null || rule.Refused != null)) return Block(rule)!;
        if (remote != null) return remote;
        // A program Rig has rules for, run from a folder those rules don't cover: its name says nothing sure about what it is.
        if (elsewhere) return use == "read" ? Construct("unknown-read", name, "notRead") : entry.Never != null ? Block(entry)! : Construct("known-elsewhere");

        var write = Write.None;
        List<string> joined = [];
        if (entry.Targets != null)
        {
            // A place written oddly is still held to the hard blocks on places, so the card says the real reason.
            if (CheckTargets(entry.Targets, entry, call, use, name, out write, out joined) is var (key, detail, why))
                return key == "dots" ? Construct(key, detail, why) with { Loose = FullPlaces(call), Item = (rule?.Item ?? entry.Item) == true } : Construct(key, detail, why);
        }
        bool item = (rule?.Item ?? entry.Item) == true;
        Judged Done(Judged j) => (joined.Count > 0 ? j with { Joined = joined } : j) with { Item = item };

        var off = entry.Read != null ? entry.Read.Select(f => OffForm(f, call.Args, entry.Exe)).ToList() : ["anything"];
        bool reads = off.Contains(null);
        if (use == "read")
        {
            if (!reads) return Block(entry) ?? Construct("not-read", entry.Read != null ? $"{name} with {off[^1]}" : name, "notRead");
            if (entry.Literal && call.Args.Any(a => a.Kind == "hidden")) return Construct("not-literal", name, "notRead");
            return Pass(new Outcome { Says = entry.Says }, 0);
        }
        var programs = new List<string>();
        if (rule?.Runs != null && StartsLater(ValuesFor(Shown(call.Args), Folded(rule.Runs)!), entry.Exe, ValuesFor(Shown(call.Args), Folded(rule.Given) ?? []), programs) is string later) return Construct("starts-later", later);
        if (rule != null)
        {
            var j = Done(Pass(rule, rule.Tier ?? 2, write)) with { Only = Folded(rule.Only) };
            // A program Windows starts later is looked at on this PC too: a service's runs with full rights.
            var guards = (GuardsOf(rule.Guard, call) ?? []).Concat(programs.Select(p => $"{(rule.Changes?.Contains("services") == true ? "service" : "later")}:{p}")).ToList();
            j = j with { Found = j.Found with { Expects = rule.Expects, Changes = rule.Changes, Guards = guards.Count > 0 ? guards : null } };
            var key = Shown(call.Args).Skip(1).Take(rule.Starts?.Length ?? 0).Select(a => Fold(a.Text)).ToList();
            return rule.Undoes != null ? j with { Undoes = new Undoes(name, Folded(rule.Undoes)!, key) } : j;
        }
        if (reads) return Done(Pass(new Outcome { Says = entry.Says }, 0));
        return Block(entry) ?? Done(Pass(entry, entry.Tier ?? 2, write));
    }

    /// What a rule's guard asks the helper to check for this call: each value of the listed parameters, written out.
    static List<string>? GuardsOf(GuardRule? g, Call call)
    {
        if (g == null) return null;
        var shown = Shown(call.Args);
        var list = new List<string>();
        void Add(string[]? names, string kind)
        {
            if (names == null) return;
            foreach (var v in ValuesAfter(shown, names)) list.Add(v.Kind == "hidden" ? "unreadable" : $"{kind}:{Fold(v.Text)}");
        }
        Add(g.Disks, "disk");
        Add(g.Letters, "letter");
        Add(g.Accounts, "account");
        Add(g.Infs, "inf");
        if (g.Bcd) list.Add("bcd");
        // A task given an account or its rights may run with full rights, so its program is held to a service's test.
        if (g.Elevated != null)
        {
            if (shown.Any(a => IsParam(a) && g.Elevated.Any(p => Abbreviates(HeadOf(a), p)))) list.Add("elevated");
            return list.Count > 0 ? list : null;
        }
        // A guard that found nothing to check can't say the change is safe.
        if (list.Count == 0) list.Add("unreadable");
        return list;
    }

    /// Why a script with this find is refused, or null when it may stay. `Reason` is what a change may do but must say.
    static (string? Refuse, string Why, string? Reason)? JudgeFind(Find f, string use)
    {
        string Words(string? key = null, string? detail = null)
        {
            key ??= f.What;
            detail ??= f.Detail;
            return $"{(R.Constructs.TryGetValue(key, out string? w) ? w : R.Constructs["unreadable"])}{(detail.Length > 0 ? $" ({detail})" : "")}.";
        }
        if (f.What == "assigns") return null;
        if (f.What == "variable") return R.Engine.Contains(Regex.Replace(f.Detail, "^(global|script|local|private):", "")) ? (Words("engine", $"${f.Detail}"), "refused", null) : null;
        if (f.What == "static") return R.SafeStatics.Contains(f.Detail) ? null : (Words(), "refused", null);
        if (R.Always.Contains(f.What)) return (Words(), "refused", null);
        if (use != "read")
        {
            if (f.What == "type" && R.SafeTypes.Contains(f.Detail)) return null;
            if (f.What == "method" && R.SafeMethods.Contains(f.Detail)) return null;
            if (f.What == "member-assign") return (null, "", Words());
            if (f.What == "redirect")
            {
                string place = PlaceOf(f.Detail), at = $"> {f.Detail}";
                if (f.Hidden) return (Words("not-literal-change", ">"), "refused", null);
                if (R.Paths.Wildcards.Any(w => f.Detail.Contains(w, StringComparison.Ordinal))) return (Words("wildcard", at), "refused", null);
                if (Dots(place)) return (Words("dots", at), "refused", null);
                if (Streamed(place)) return (Words("stream", at), "refused", null);
                if (ProgramPlace(place)) return (Words("program-file", at), "refused", null);
                if (KindOf(place) != "file") return (Words("relative", at), "refused", null);
                return (null, "", Words());
            }
        }
        return ($"Rig only looks with plain commands. {Words()}", "notRead", null);
    }

    /// The reason a general command gets when nothing about it is riskier than that.
    public const string SecondLook = "A general command, so it needs a second look before it runs.";

    /// A program the script itself may have put in place, so not the program Rig looked up.
    static string? WroteProgram(List<Call> calls, List<Judged> judged, List<Find> finds)
    {
        var redirected = finds.Where(f => f.What == "redirect").Select(f => PlaceOf(f.Hidden ? "" : f.Detail)).ToList();
        var changers = calls.Select((c, k) => (Call: c, J: judged[k])).Where(x => x.J.Found.Tier > 0).ToList();
        for (int k = 0; k < calls.Count; k++)
        {
            var call = calls[k];
            var others = changers.Where(x => !ReferenceEquals(x.Call, call)).ToList();
            var written = redirected.Concat(others.SelectMany(x => Shown(x.Call.Args).Where(a => a.Kind != "hidden" && a.Text.IndexOfAny(['\\', '/']) >= 0).Select(a => PlaceOf(a.Text)))).ToList();
            string raw = Fold(call.Name);
            string b = Regex.Replace(raw[(Math.Max(raw.LastIndexOf('\\'), raw.LastIndexOf('/')) + 1)..], @"\.(exe|com)\z", "");
            if (raw.IndexOfAny(['\\', '/']) >= 0)
            {
                string prog = PlaceOf(raw), folder = prog[..Math.Max(0, prog.LastIndexOf('\\'))];
                bool blind = others.Any(x => x.J.Write?.Kind == "none" && x.Call.Args.Any(a => a.Kind == "hidden"));
                if (blind || written.Any(w => w == prog || Covers(w, folder) || Covers(folder, w))) return call.Name;
            }
            else if (judged[k].Program || R.Commands.Any(e => e.Exe && Fold(e.Name) == b))
            {
                if (written.Contains(R.Paths.System) || R.ExeSuffixes.Any(x => written.Any(w => w.EndsWith($@"\{b}{x}", StringComparison.Ordinal)))) return call.Name;
            }
        }
        return null;
    }

    /// What stops a script before the parser sees it, or null.
    public static string? Precheck(string script)
    {
        if (string.IsNullOrWhiteSpace(script)) return $"{R.Constructs["empty"]}.";
        if (script.Length > R.MaxLength) return $"{R.Constructs["too-long"]}.";
        if (Disguised.IsMatch(script)) return $"{R.Constructs["characters"]}.";
        if (LoadsWhileParsing.IsMatch(script)) return $"{R.Constructs["keyword"]} (using, configuration or Import-DscResource).";
        return null;
    }

    static Arg ArgOf(JsonNode? a)
    {
        string kind = a?["k"]?.ToString() ?? "hidden", text = a?["t"]?.ToString() ?? "";
        string? param = a?["p"]?.ToString() is string p && p.Length > 0 ? Fold(p) : null;
        if (param != null) return new Arg(kind == "switch" ? "switch" : "word", Fold(text[..param.Length]) + text[param.Length..], param);
        return kind switch
        {
            "bare" => SwitchLike.IsMatch(Fold(text)) ? new Arg("switch", Fold(text)) : new Arg("word", text),
            "word" or "block" => new Arg(kind, text),
            _ => new Arg("hidden", ""),
        };
    }

    /// The finds packages/core/src/powershell.ts makes for a piece of text: another computer, a provider drive, a short name.
    static IEnumerable<Find> Seen(string text)
    {
        string low = Fold(text), slashed = low.Replace('/', '\\');
        if (Regex.Replace(slashed, @"[a-z][a-z0-9+.-]+:\\\\", m => m.Value.StartsWith("file:", StringComparison.Ordinal) ? m.Value : "").Contains(@"\\", StringComparison.Ordinal)) yield return new Find("unc", text);
        if (Regex.IsMatch(low, @"(^|\\)(alias|function|variable):")) yield return new Find("provider", text);
        if (Regex.IsMatch(low, "[a-z0-9]~[0-9]")) yield return new Find("short-name", text);
    }

    /// The verdict on one script and what each change in it writes to, given what CommandAst.ps1 printed for it.
    public static (Verdict Verdict, List<Write> Writes, List<Used> Uses, List<Undoes> Undoes) InspectScript(string script, string use, JsonNode? parsed)
    {
        (Verdict, List<Write>, List<Used>, List<Undoes>) Refuse(string words, string why = "refused", IReadOnlyList<FoundCommand>? commands = null) => (Verdict.Refuse(words, why, commands), [], [], []);
        if (Precheck(script) is string early) return Refuse(early);
        if (parsed?["errors"] is not JsonArray errors || parsed["calls"] is not JsonArray callNodes || parsed["finds"] is not JsonArray findNodes)
            return Refuse($"{R.Constructs["unreadable"]}: PowerShell's parser gave no answer.");
        if (errors.Count > 0) return Refuse($"{R.Constructs["unreadable"]}: {errors[0]?.ToString().Trim().TrimEnd('.')}.");

        var calls = callNodes.Select(c => new Call(c?["name"]?.ToString() ?? "", (c?["args"] as JsonArray ?? []).Select(ArgOf).ToList(), c?["piped"]?.GetValueKind() == JsonValueKind.True)).ToList();
        var finds = new List<Find>();
        foreach (var f in findNodes)
        {
            string what = f?["what"]?.ToString() ?? "", detail = f?["detail"]?.ToString() ?? "";
            if (what == "variable")
            {
                detail = Fold(detail);
                int colon = detail.IndexOf(':');
                if (colon > 0 && !Scopes.Contains(detail[..colon])) finds.Add(new Find("provider-variable", detail));
            }
            if (what == "assigns") detail = Fold(detail);
            finds.Add(new Find(what, detail, f?["hidden"]?.GetValueKind() == JsonValueKind.True));
        }
        foreach (var s in parsed["strings"] as JsonArray ?? []) finds.AddRange(Seen(s?.ToString() ?? ""));

        var judged = calls.Select(c => Judge(c, use)).ToList();
        // A value in a place Windows starts programs from by itself, like a Run key, names a program that runs out of sight later.
        string? startsLater = null;
        if (use != "read")
        {
            for (int k = 0; k < calls.Count && startsLater == null; k++)
            {
                var shown = Shown(calls[k].Args);
                var placed = shown.Where(a => a.Kind != "hidden").Select(a => a.Text).Concat(judged[k].Joined ?? []).ToList();
                var row = R.ProtectText.FirstOrDefault(r => r.Runs != null && placed.Any(x => Fits(r, Squash(x))));
                if (row == null || judged[k].Stop != null) continue;
                string first = shown.Count > 0 ? Fold(shown[0].Text) : "", called = Fold(judged[k].Found.Name);
                bool Listed(string[]? list) => list?.Any(w => { var parts = w.Split(' '); return called == parts[0] && (parts.Length < 2 || first == parts[1]); }) == true;
                var values = ValuesFor(shown, row.Runs!);
                bool native = R.Commands.Any(e => e.Exe && Fold(e.Name) == called);
                var programs = new List<string>();
                // A value written out as nothing names no program.
                bool blank = row.Empty && values.Count > 0 && values.All(v => v.Kind != "hidden" && v.Text.Length == 0);
                startsLater = blank && (Listed(row.Writers) || Listed(row.Makers)) ? null : Listed(row.Writers) || (Listed(row.Makers) && values.Count > 0) ? StartsLater(values, native, [], programs) : Listed(row.Makers) || Listed(row.Others) ? null : judged[k].Found.Name;
                // The command is the one the row is about, so what the row says a change there moves is this command's to move.
                var f = judged[k].Found;
                judged[k] = judged[k] with { Found = f with { Changes = [.. f.Changes ?? [], .. row.Changes ?? []], Guards = [.. f.Guards ?? [], .. programs.Select(p => $"later:{p}")] } };
            }
        }
        var commands = judged.Select(j => j.Found).ToList();
        var texts = judged.SelectMany(j => j.Joined ?? []).Prepend(script).ToList();
        // A command's own hard block says why in its own words, so it goes before the text rules.
        string? never = judged.FirstOrDefault(j => j.Stop != null && j.StopWhy == "never")?.Stop ?? texts.Select(x => OnNeverList(x, use)).FirstOrDefault(x => x != null)
            ?? (use == "read" ? null : judged.Concat(finds.Where(f => f.What == "redirect" && !f.Hidden).Select(f => new Judged(new FoundCommand(">", "", 2, use), false, new Write("path", [PlaceOf(f.Detail)]))))
                .Select(OnNeverPlace).FirstOrDefault(x => x != null));
        if (never != null) return Refuse(never.EndsWith('.') ? never : $"{never}.", "never", commands);

        var assigned = finds.Where(f => f.What == "assigns").Select(f => f.Detail);
        var named = calls.SelectMany(c => c.Args.Where(a => a.Kind == "word").Select(a => a.Text));
        if (assigned.Concat(named).FirstOrDefault(Pinned) is string reset) return Refuse($"{R.Constructs["pinned"]} ({reset}).", "refused", commands);

        if (startsLater != null) return Refuse($"{R.Constructs["starts-later"]} ({startsLater}).", "refused", commands);

        // What goes on a card by itself: every other command in its script is one of those that build it, and nothing is set on what they built.
        for (int k = 0; k < judged.Count; k++)
        {
            var j = judged[k];
            if (j.Only == null || j.Stop != null) continue;
            var other = judged.Where((o, n) => n != k && Fold(o.Found.Name) != Fold(j.Found.Name) && !j.Only.Contains(Fold(o.Found.Name))).FirstOrDefault();
            if (other != null || finds.Any(f => f.What == "member-assign")) return Refuse($"{R.Constructs["only"]} ({j.Found.Name}{(other != null ? $", with {other.Found.Name}" : "")}).", "refused", commands);
        }

        // An install and a command Rig doesn't know in one script would be download and run in one go.
        if (commands.Any(c => c.Expects is { Count: > 0 }) && commands.Any(c => c.Unknown)) return Refuse($"{R.Constructs["install-and-run"]}.", "refused", commands);

        var reasons = new List<string>();
        foreach (var f in finds)
        {
            if (JudgeFind(f, use) is not var (refuse, why, reason)) continue;
            if (refuse != null) return Refuse(refuse, why, commands);
            if (reason != null && !reasons.Contains(reason)) reasons.Add(reason);
        }
        if (judged.FirstOrDefault(j => j.Stop != null) is Judged stopped) return Refuse(stopped.Stop!, stopped.StopWhy, commands);
        if (use != "read" && WroteProgram(calls, judged, finds) is string wrote) return Refuse($"{R.Constructs["wrote-program"]} ({wrote}).", "refused", commands);

        int top = commands.Select(c => c.Tier).DefaultIfEmpty(0).Max();
        string? lowers = use == "read" ? null : texts.Select(LowersProtection).FirstOrDefault(x => x != null);
        int tier = use == "read" ? 0 : lowers != null ? 3 : Math.Max(2, top);
        foreach (var c in commands.Where(c => c.Tier == 3)) reasons.Add($"{c.Says}. Rig can't promise to put this back.");
        if (lowers != null) reasons.Add($"{lowers}.");
        if (use != "read" && reasons.Count == 0) reasons.Add(SecondLook);
        var writes = use == "read" ? [] : judged.Where(j => j.Write != null).Select(j => j.Write!)
            .Concat(finds.Where(f => f.What == "redirect").Select(f => new Write("path", [PlaceOf(f.Detail)]))).ToList();
        var uses = calls.Select((c, k) => new Used(judged[k].Found.Name, Shown(c.Args).Select(a => Fold(a.Text)).ToList())).ToList();
        // A command Rig doesn't know runs only as the person, so by itself the places its text names ask for no admin rights.
        bool person = commands.Any(c => c.Unknown), known = commands.Any(c => !c.Unknown && c.Tier > 0);
        bool admin = use != "read" && (judged.Any(j => j.Admin) || ((!person || known) && texts.Any(NeedsAdmin)));
        if (person && admin) return Refuse($"{R.Constructs["as-person"]}.", "refused", commands);
        return (new Verdict(true, tier, admin, "", "", commands, reasons), writes, uses, judged.Select(j => j.Undoes).OfType<Undoes>().ToList());
    }

    /// The undo commands that don't take back a command the run itself has.
    public static List<Undoes> Unpaired(IEnumerable<Undoes> undoes, IReadOnlyList<Used> uses) =>
        undoes.Where(u => !uses.Any(c => c.Name == u.Name && c.Args.Count > 0 && u.Verbs.Contains(c.Args[0]) && u.Key.Select((x, k) => k + 1 < c.Args.Count && c.Args[k + 1] == x).All(x => x))).ToList();

    public static Verdict CheckScript(string script, string use, JsonNode? parsed) => InspectScript(script, use, parsed).Verdict;

    /// The commands of a read that Windows answers fully only with admin rights (their rows say admin), or none when the
    /// script isn't a tier 0 read. readNeedsAdmin in packages/core/src/check.ts gives the same answer.
    public static IReadOnlyList<FoundCommand> ReadNeedsAdmin(Verdict read) =>
        !read.Allowed || read.Tier != 0 ? [] : read.Commands.Where(c => R.Commands.Any(e => e.Name == c.Name && e.Admin == true)).ToList();

    static string TouchPlace(Touch t) => t.Kind is "registry" or "file" or "service" ? PlaceOf(t.Text) : "";
    static string TouchKind(Touch t) => t.Kind == "service" ? "service" : "path";

    /// The verdict on a whole change request (checkStep in change.ts) and what its change script writes to.
    /// `parse` gives the parser's answer for each script handed to it, in order. Taint is the server's and the app's to add
    /// (the reason a red card asks for its typed word), not the helper's.
    public static (Verdict Verdict, List<Write> Writes) CheckStep(Command? cmd, string? problem, Func<IReadOnlyList<string>, IReadOnlyList<JsonNode?>> parse)
    {
        if (cmd == null) return (Verdict.Refuse(problem ?? "This change request is missing a part."), []);
        foreach (var t in cmd.Touches)
            if (OnNeverList(t.RuleText, "run") is string never) return (Verdict.Refuse($"{never}.", "never"), []);

        var scripts = new List<(string Label, string Use, string Text)> { ("The read script", "read", cmd.Read), ("The change script", "run", cmd.Run) };
        if (cmd.Undo != null) scripts.Add(("The undo script", "undo", cmd.Undo));
        var toParse = scripts.Where(s => Precheck(s.Text) == null).Select(s => s.Text).Distinct().ToList();
        var answers = toParse.Count > 0 ? parse(toParse) : [];
        JsonNode? AnswerFor(string text) => toParse.IndexOf(text) is int i and >= 0 && i < answers.Count ? answers[i] : null;
        var parts = scripts.Select(s => (s.Label, s.Use, Got: InspectScript(s.Text, s.Use, AnswerFor(s.Text)))).ToList();
        var run = parts[1].Got;

        var commands = parts.SelectMany(p => p.Got.Verdict.Commands).ToList();
        var refused = parts.Where(p => !p.Got.Verdict.Allowed).ToList();
        if (refused.Count > 0)
        {
            var stopped = refused.FirstOrDefault(p => p.Got.Verdict.Why == "never", refused[0]);
            return (Verdict.Refuse($"{stopped.Label} was refused. {stopped.Got.Verdict.Refused}", stopped.Got.Verdict.Why, commands), []);
        }

        int tier = parts.Max(p => p.Got.Verdict.Tier);
        var reasons = parts.SelectMany(p => p.Got.Verdict.Reasons).ToList();
        if (cmd.Touches.Select(t => LowersProtection(t.RuleText)).FirstOrDefault(x => x != null) is string lowers)
        {
            tier = 3;
            reasons.Add($"{lowers}.");
        }
        if (parts.Count > 2 && Unpaired(parts[2].Got.Undoes, run.Uses).Count > 0)
        {
            tier = 3;
            reasons.Add($"{R.Constructs["unpaired-undo"]}.");
        }
        var held = cmd.Touches.Where(t => t.Snapshotted).ToList();
        bool Covered(Write w) => w.Kind != "none" && w.Places.Count > 0 && w.Places.All(p => held.Any(t => TouchKind(t) == w.Kind && Covers(TouchPlace(t), p)));
        // The touch's own text is Claude's, so the reason counts the unused ones instead of naming them.
        int unused = held.Count(t => !run.Writes.Any(w => w.Kind == TouchKind(t) && w.Places.Any(p => Covers(TouchPlace(t), p) || Covers(p, TouchPlace(t)))));
        if (unused > 0) reasons.Add($"{R.Constructs["unused-touch"]} {(unused == 1 ? "one of them" : $"{unused} of them")}.");
        if (cmd.Undo == null && (cmd.Touches.Count == 0 || held.Count < cmd.Touches.Count || !run.Writes.All(Covered)))
        {
            tier = 3;
            reasons.Add($"{R.Constructs["no-undo"]}.");
        }
        bool admin = parts.Any(p => p.Got.Verdict.Admin) || cmd.Touches.Any(t => t.Kind == "service") || cmd.Touches.Any(t => NeedsAdmin(t.RuleText));
        // A program that runs only as the person (the rules' `person`, or a command Rig doesn't know) never shares a step with one that needs admin rights (checkCommand in change.ts).
        if (admin && (commands.Any(c => c.Unknown && c.Script != "read") || RunRules.AsPerson(commands))) return (Verdict.Refuse($"{R.Constructs["as-person"]}.", "refused", commands), []);
        return (new Verdict(true, tier, admin, "", "", commands, reasons), run.Writes);
    }
}
