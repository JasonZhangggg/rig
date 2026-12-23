// Apps: the list of updates winget offers, and the native op `appUpdate` that updates the ticked ones on one card
// (packages/core/src/appUpdates.ts).
//
// Both run in the worker, as the person and never with admin rights, like the `app` shorthand's winget. The list is
// `winget upgrade`'s own table. The op runs, for each app in turn, exactly
//   winget upgrade --exact --id <id> --source <winget|msstore> [--version <to>] --silent --accept-source-agreements --accept-package-agreements --disable-interactivity
// with the id and versions Check let through, never anything else the step sent. It writes how many apps it has done to
// the step's progress file, so the card can say which one it's on. An app that fails stays as it was and is reported in
// the op's own words; the others keep their update, so Verify never asks for the whole list to be put back. Undo tries
// each app that updated: it uninstalls it and installs the version it had, where winget has that version (the `app`
// shorthand's undo, for each).

using System.Diagnostics;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

/// A program the helper's own code starts with fixed arguments and reads back: winget, wsl, dism.
public static class Tool
{
    public sealed record Ran(int Exit, string Out, bool TimedOut);

    public static Ran Run(string exe, IEnumerable<string> args, int timeoutMs, Encoding? encoding = null, IDictionary<string, string>? env = null)
    {
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true, StandardOutputEncoding = encoding ?? Encoding.UTF8, WorkingDirectory = Environment.SystemDirectory };
        foreach (var a in args) psi.ArgumentList.Add(a);
        if (env != null) foreach (var (k, v) in env) psi.Environment[k] = v;
        using var p = Process.Start(psi) ?? throw new RigException($"Windows didn't start {Path.GetFileName(exe)}.");
        p.StandardInput.Close();
        var output = p.StandardOutput.ReadToEndAsync();
        var error = p.StandardError.ReadToEndAsync();
        if (!p.WaitForExit(timeoutMs))
        {
            try { p.Kill(entireProcessTree: true); } catch { }
            return new Ran(-1, "", true);
        }
        p.WaitForExit();
        string text = output.GetAwaiter().GetResult();
        string err = error.GetAwaiter().GetResult();
        return new Ran(p.ExitCode, err.Length > 0 ? $"{text}\n{err}" : text, false);
    }

    /// An exit code as winget and Windows write it: 0x8A150101.
    public static string Hex(int code) => $"0x{(uint)code:X8}";
}

public static class AppUpdates
{
    public const string Missing = "winget (Windows' App Installer) isn't set up for your account, so Rig can't list or update apps with it.";
    static readonly Regex WingetId = new(@"^[A-Za-z0-9][A-Za-z0-9+_-]*(\.[A-Za-z0-9+_-]+)+\z", RegexOptions.CultureInvariant);
    static readonly Regex StoreId = new(@"^[A-Za-z0-9]{12,14}\z", RegexOptions.CultureInvariant);
    static readonly Regex Version = new(@"^[0-9A-Za-z]+([.+_-][0-9A-Za-z]+){0,15}\z", RegexOptions.CultureInvariant);

    public static bool IdOk(string id, string source) => id.Length <= 128 && (source == "winget" ? WingetId : StoreId).IsMatch(id);
    public static bool VersionOk(string v) => v.Length <= 64 && Version.IsMatch(v);

    /// winget for the account this worker runs as, or null.
    public static string? Find() => Winget.FindHere();

    const int ListMs = 120_000;

    /// step.appUpdates, in the worker: `{ apps: [{ id, name, version, available, source }], skipped: [names] }`, or `{ error, missing }`.
    public static JsonObject Read()
    {
        if (Find() is not string winget) return new JsonObject { ["error"] = Missing, ["missing"] = true };
        var ran = Tool.Run(winget, ["upgrade", "--accept-source-agreements", "--disable-interactivity"], ListMs);
        if (ran.TimedOut) return new JsonObject { ["error"] = "winget didn't answer in two minutes." };
        var (apps, skipped) = Parse(Commands.Settled(ran.Out));
        if (apps.Count == 0 && skipped.Count == 0 && ran.Exit != 0 && ran.Exit != unchecked((int)0x8A150014)) return new JsonObject { ["error"] = $"winget stopped with code {Tool.Hex(ran.Exit)}." };
        return new JsonObject
        {
            ["apps"] = new JsonArray(apps.Select(a => (JsonNode)new JsonObject { ["id"] = a.Id, ["name"] = a.Name, ["version"] = a.Version, ["available"] = a.Available, ["source"] = a.Source }).ToArray()),
            ["skipped"] = new JsonArray(skipped.Select(s => (JsonNode)s).ToArray()),
        };
    }

    public sealed record Row(string Name, string Id, string Version, string Available, string Source);

    /// winget's table, read from the right: source, newest version, version now, id, and the rest is the name. Only the first
    /// table counts (winget lists apps it won't upgrade by itself under a second one). Any row Rig can't read for sure is
    /// skipped by its name.
    public static (List<Row> Apps, List<string> Skipped) Parse(string text)
    {
        var lines = text.Replace("\r", "").Split('\n');
        var apps = new List<Row>();
        var skipped = new List<string>();
        int dash = Array.FindIndex(lines, l => l.Trim().Length >= 10 && l.Trim().All(c => c == '-'));
        if (dash < 1) return (apps, skipped);
        for (int i = dash + 1; i < lines.Length; i++)
        {
            string line = lines[i].Trim();
            if (line.Length == 0) break;
            var t = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            // "12 upgrades available." ends the table.
            if (t.Length < 5) break;
            if (t[^1] != "winget" && t[^1] != "msstore") { skipped.Add(Clip(string.Join(' ', t.Take(t.Length - 4)))); continue; }
            string source = t[^1], available = t[^2], version = t[^3];
            int idAt = t.Length - 4;
            bool unsure = t[idAt] is "<" or ">";
            if (unsure) idAt--;
            if (idAt < 1) { skipped.Add(Clip(line)); continue; }
            string id = t[idAt], name = string.Join(' ', t.Take(idAt));
            if (unsure || !char.IsAsciiDigit(version[0]) || !char.IsAsciiDigit(available[0]) || !VersionOk(version) || !VersionOk(available) || !IdOk(source == "msstore" ? id.ToUpperInvariant() : id, source) || id.Contains('…')) { skipped.Add(Clip(name)); continue; }
            apps.Add(new Row(Clip(name), id, version, available, source));
        }
        return (apps, skipped);
    }

    static string Clip(string s) => s.Length <= 80 ? s : s[..80];

    /// The version installed of each id, from `winget list`'s table, with a look of its own for any it didn't find there.
    public static Dictionary<string, string?> Installed(string winget, IReadOnlyList<(string Id, string Source)> apps)
    {
        var found = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
        var all = Tool.Run(winget, ["list", "--accept-source-agreements", "--disable-interactivity"], ListMs);
        if (!all.TimedOut) Find(Commands.Settled(all.Out), apps.Select(a => a.Id), found);
        foreach (var (id, source) in apps.Where(a => !found.ContainsKey(a.Id)))
        {
            var one = Tool.Run(winget, ["list", "--id", id, "--exact", "--source", source, "--accept-source-agreements", "--disable-interactivity"], ListMs);
            if (one.TimedOut) throw new RigException($"winget didn't say which version of {id} is installed.");
            Find(Commands.Settled(one.Out), [id], found);
            if (!found.ContainsKey(id)) found[id] = null;
        }
        return found;
    }

    /// For each id, the version after it on a row that names it as a word: "Discord Discord.Discord 1.0.9170 1.0.9175 winget".
    internal static void Find(string table, IEnumerable<string> ids, Dictionary<string, string?> into)
    {
        var want = new HashSet<string>(ids, StringComparer.OrdinalIgnoreCase);
        foreach (var raw in table.Replace("\r", "").Split('\n'))
        {
            var t = raw.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i + 1 < t.Length; i++)
            {
                if (!want.Contains(t[i]) || into.ContainsKey(t[i])) continue;
                string v = t[i + 1] is "<" or ">" && i + 2 < t.Length ? $"{t[i + 1]} {t[i + 2]}" : t[i + 1];
                into[t[i]] = v;
            }
        }
    }

    /// What winget's exit code means, in a few plain words.
    public static string Why(int code) => (uint)code switch
    {
        0x8A150101 => "it's open, so its installer couldn't replace it (0x8A150101). Close it and update it again",
        0x8A15002B => "winget found no update for it that fits this PC (0x8A15002B)",
        0x8A150056 => "its installer needs admin rights and Windows' prompt was declined (0x8A150056)",
        _ => $"winget stopped with code {Tool.Hex(code)}",
    };
}

/// The native op `appUpdate` (AppUpdateOp in packages/core/src/appUpdates.ts).
public sealed class AppUpdateStep : INativeStep
{
    public const string OpName = "appUpdate";
    public const int MaxApps = 20;
    public string Name => OpName;
    /// Each app gets up to 15 minutes, and the whole list stops starting new ones near the hour the Rig app waits.
    public int TimeoutMs => 58 * 60_000;
    public int CheckTimeoutMs => 6 * 60_000;
    const int PerAppMs = 15 * 60_000, BudgetMs = 52 * 60_000;

    /// An installer may add a service, a startup entry or a task, as with the `app` shorthand's rule (`expects` in rules/commands.json).
    public IReadOnlySet<string> Expects { get; } = new HashSet<string> { "services", "run", "scheduledTasks" };

    public const string Tier = "Each app's own installer runs and accepts its licence for you, and Rig can't promise to put an old version back exactly, so it asks once for the whole list.";
    public const string Person = "winget runs as you, never with admin rights. An app whose installer needs them asks with Windows' own prompt.";

    static string? S(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s : null;

    public NativeCheck Check(JsonObject op)
    {
        const string bad = "An appUpdate step needs apps: 1 to 20 of the apps winget lists with an update, each with its id, source (winget or msstore), from (the version installed now) and to (the newer version), as read_pc showed them.";
        if (op["apps"] is not JsonArray list || list.Count is 0 or > MaxApps) throw new RigException(bad);
        var kept = new JsonArray();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        string? never = null;
        foreach (var n in list)
        {
            if (n is not JsonObject a) throw new RigException(bad);
            string source = S(a["source"]) ?? "";
            if (source is not ("winget" or "msstore")) throw new RigException("Each app's source must be winget (winget's community catalog) or msstore (the Microsoft Store).");
            string id = S(a["id"]) ?? "";
            if (source == "msstore") id = id.ToUpperInvariant();
            if (!AppUpdates.IdOk(id, source)) throw new RigException(source == "winget" ? "Each app's id must be its winget id from read_pc, like Discord.Discord." : "Each Store app's id must be its Microsoft Store id from read_pc, like 9NBLGGH4NNS1.");
            string from = S(a["from"]) ?? "", to = S(a["to"]) ?? "";
            if (!AppUpdates.VersionOk(from) || !AppUpdates.VersionOk(to)) throw new RigException("Each app needs from and to: version numbers as winget shows them, like 1.0.9170.");
            if (from == to) throw new RigException($"{id} is already at {to}, so there is nothing to update.");
            if (!seen.Add(id)) throw new RigException($"{id} is on the list twice.");
            never ??= Never(id);
            kept.Add(new JsonObject { ["id"] = id, ["source"] = source, ["from"] = from, ["to"] = to });
        }
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["apps"] = kept }, 3, [Tier, Person], [], Never: never);
    }

    /// The winget row's never words for an install or update (remote-control and password-reading tools), from the shared rules.
    static readonly (string Says, string[] Contains)[] NeverRows = LoadNever();

    static (string, string[])[] LoadNever()
    {
        var row = JsonNode.Parse(CommandCheck.Resource("Rig.Rules.commands.json"))!["commands"]!.AsArray().OfType<JsonObject>().First(o => o["name"]?.ToString() == "winget");
        return (row["when"] as JsonArray ?? []).OfType<JsonObject>()
            .Where(w => w["never"] != null && w["contains"] is JsonArray && (w["has"] as JsonArray)?.Any(h => h?.ToString() == "upgrade") == true)
            .Select(w => (w["never"]!.ToString(), ((JsonArray)w["contains"]!).Select(c => c!.ToString().ToLowerInvariant()).ToArray())).ToArray();
    }

    public static string? Never(string id) => NeverRows.FirstOrDefault(r => r.Contains.Any(c => id.Contains(c, StringComparison.OrdinalIgnoreCase))).Says;

    static List<(string Id, string Source, string From, string To)> Apps(JsonObject op) =>
        op["apps"]!.AsArray().OfType<JsonObject>().Select(a => (S(a["id"])!, S(a["source"])!, S(a["from"])!, S(a["to"])!)).ToList();

    static string Winget() => AppUpdates.Find() ?? throw new RigException(AppUpdates.Missing + " Get App Installer from the Microsoft Store, then try again. Nothing changed.");

    public string Preview(JsonObject op)
    {
        var apps = Apps(op);
        var now = AppUpdates.Installed(Winget(), apps.Select(a => (a.Id, a.Source)).ToList());
        return string.Join("\n", apps.Select(a => $"{a.Id}: {now.GetValueOrDefault(a.Id) ?? "not installed"}"));
    }

    public JsonObject Apply(JsonObject op)
    {
        string winget = Winget();
        var apps = Apps(op);
        var now = AppUpdates.Installed(winget, apps.Select(a => (a.Id, a.Source)).ToList());
        var clock = Stopwatch.StartNew();
        var said = new List<string>();
        var back = new JsonArray();
        using var progress = new FolderMover.Progress(apps.Count);
        progress.Tick(0);
        for (int i = 0; i < apps.Count; i++)
        {
            var (id, source, from, to) = apps[i];
            string? has = now.GetValueOrDefault(id);
            if (has != from) { said.Add($"{id}: not started: it's at {has ?? "no version (not installed)"} now, not {from}"); progress.Tick(i + 1); continue; }
            if (BudgetMs - clock.ElapsedMilliseconds < PerAppMs) { said.Add($"{id}: not started: the list ran out of time. Update it on its own"); progress.Tick(i + 1); continue; }
            var args = new List<string> { "upgrade", "--exact", "--id", id, "--source", source };
            if (source == "winget") args.AddRange(["--version", to]);
            args.AddRange(["--silent", "--accept-source-agreements", "--accept-package-agreements", "--disable-interactivity"]);
            var ran = Tool.Run(winget, args, PerAppMs);
            if (ran.TimedOut) said.Add($"{id}: failed: it didn't finish in 15 minutes, so Rig stopped it. Check it in Settings, Apps");
            else if (ran.Exit != 0) said.Add($"{id}: failed: {AppUpdates.Why(ran.Exit)}");
            else
            {
                // Whether winget still has the old version, so Undo can install it again. The Store keeps only its newest.
                bool again = source == "winget" && Tool.Run(winget, ["show", "--id", id, "--exact", "--source", source, "--version", from, "--accept-source-agreements", "--disable-interactivity"], ShowMs) is { TimedOut: false, Exit: 0 };
                said.Add($"{id}: updated");
                back.Add(new JsonObject { ["id"] = id, ["source"] = source, ["from"] = from, ["again"] = again });
            }
            progress.Tick(i + 1);
        }
        return new JsonObject { ["updated"] = back, ["says"] = string.Join("\n", said) };
    }

    const int ShowMs = 60_000;

    /// Every outcome stands: an app that failed is as it was, and one that updated keeps it. The card lists which.
    public string? Verify(JsonObject op) => null;

    public void Undo(JsonObject op, JsonObject back)
    {
        string winget = Winget();
        var left = new List<string>();
        foreach (var a in (back["updated"] as JsonArray ?? []).OfType<JsonObject>().Reverse())
        {
            string id = S(a["id"]) ?? "", source = S(a["source"]) ?? "", from = S(a["from"]) ?? "";
            // Only ids and versions the op itself held, checked again.
            if (!Apps(op).Any(x => x.Id == id && x.Source == source && x.From == from)) continue;
            if (a["again"]?.GetValue<bool>() != true) { left.Add($"{id} (winget doesn't offer {from} any more{(source == "msstore" ? "; the Store keeps only its newest" : "")})"); continue; }
            var off = Tool.Run(winget, ["uninstall", "--exact", "--id", id, "--source", source, "--silent", "--accept-source-agreements", "--disable-interactivity"], PerAppMs);
            if (off.TimedOut || off.Exit != 0) { left.Add($"{id} (its uninstall {(off.TimedOut ? "didn't finish" : AppUpdates.Why(off.Exit))})"); continue; }
            var on = Tool.Run(winget, ["install", "--exact", "--id", id, "--source", source, "--version", from, "--silent", "--accept-source-agreements", "--accept-package-agreements", "--disable-interactivity"], PerAppMs);
            if (on.TimedOut || on.Exit != 0) left.Add($"{id} (it's uninstalled, and installing {from} again {(on.TimedOut ? "didn't finish" : $"failed: {AppUpdates.Why(on.Exit)}")}. Install it again from Ask or the maker's site)");
        }
        if (left.Count > 0) throw new RigException($"Rig couldn't put back every app: {string.Join("; ", left)}.");
    }

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        const string table = "Name                     Id                        Version        Available      Source\n" +
            "-------------------------------------------------------------------------------------------\n" +
            "Discord                  Discord.Discord           1.0.9170       1.0.9175       winget\n" +
            "Microsoft Visual Studio  Microsoft.VisualStudioCode 1.95.3        1.96.2         winget\n" +
            "Windows Terminal         9N0DX20HK701              1.21.2911.0    1.21.3231.0    msstore\n" +
            "Battle.net               Blizzard.BattleNet        < 2.0          2.39.0         winget\n" +
            "Some App                 Some.App                  Unknown        3.0            winget\n" +
            "Long Na…                 Very.Long.Identifier.Th…  1.0            2.0            winget\n" +
            "8 upgrades available.\n\n" +
            "The following packages have an upgrade available, but require explicit targeting for upgrade:\n" +
            "Name   Id          Version  Available  Source\n----------------------------------------------\nPinned Pin.Ned 1.0 2.0 winget\n";
        var (apps, skipped) = AppUpdates.Parse(table);
        if (string.Join(",", apps.Select(a => $"{a.Id}={a.Version}>{a.Available}@{a.Source}")) != "Discord.Discord=1.0.9170>1.0.9175@winget,Microsoft.VisualStudioCode=1.95.3>1.96.2@winget,9N0DX20HK701=1.21.2911.0>1.21.3231.0@msstore")
            problems.Add($"appUpdate read the table as {string.Join(",", apps.Select(a => $"{a.Id}={a.Version}>{a.Available}"))}");
        if (string.Join("|", skipped) != "Battle.net|Some App|Long Na…") problems.Add($"appUpdate skipped {string.Join("|", skipped)}");
        if (apps.FirstOrDefault()?.Name != "Discord") problems.Add("appUpdate lost the app's name");
        var step = new AppUpdateStep();
        JsonObject Op(params (string Id, string Source, string From, string To)[] a) => new() { ["name"] = OpName, ["apps"] = new JsonArray(a.Select(x => (JsonNode)new JsonObject { ["id"] = x.Id, ["source"] = x.Source, ["from"] = x.From, ["to"] = x.To, ["args"] = "--override /S" }).ToArray()) };
        var c = step.Check(Op(("Git.Git", "winget", "2.47.0", "2.47.1"), ("9n0dx20hk701", "msstore", "1", "2")));
        if (c.Tier != 3 || c.Never != null || c.Op.ToJsonString() != """{"name":"appUpdate","apps":[{"id":"Git.Git","source":"winget","from":"2.47.0","to":"2.47.1"},{"id":"9N0DX20HK701","source":"msstore","from":"1","to":"2"}]}""")
            problems.Add($"appUpdate's check kept {c.Op.ToJsonString()} at tier {c.Tier}");
        if (step.Check(Op(("AnyDesk.AnyDesk", "winget", "8.1.0", "9.0.1"))).Never == null) problems.Add("appUpdate would update a remote-control tool");
        foreach (var bad in new[] { Op(), Op(("Git.Git", "choco", "1", "2")), Op(("Git.Git", "winget", "2", "2")), Op(("C:\\x.exe", "winget", "1", "2")), Op(("Git.Git", "winget", "1 --override", "2")), Op(("Git.Git", "winget", "1", "2"), ("git.git", "winget", "1", "2")) })
        {
            try { step.Check(bad); problems.Add($"appUpdate allowed {bad.ToJsonString()}"); } catch (RigException) { }
        }
        var found = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
        AppUpdates.Find(table, ["discord.discord", "Blizzard.BattleNet", "Not.There"], found);
        if (found.GetValueOrDefault("Discord.Discord") != "1.0.9170" || found.GetValueOrDefault("Blizzard.BattleNet") != "< 2.0" || found.ContainsKey("Not.There")) problems.Add("appUpdate read the installed versions wrong");
        if (AppUpdates.Why(unchecked((int)0x8A150101)).Contains("open") != true) problems.Add("appUpdate's words for an open app are wrong");
        return problems.Select(p => $"apps: {p}");
    }
}
