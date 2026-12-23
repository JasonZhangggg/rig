// Windows Update: the list of waiting, hidden and recent updates, and the native op `windowsUpdate`
// (WindowsUpdateOp in packages/core/src/windowsUpdate.ts).
//
// Everything goes through Windows Update's own interface, the Microsoft.Update.Session COM objects Settings itself uses,
// by late binding like the firewall and Task Scheduler reads (Protection.cs, HelperTask.cs). Nothing loads anyone
// else's code.
//
// The list (WindowsUpdates.Read, the "updates" pipe method, and the safety facts) only reads: a search of what Windows
// already found at its own last check (Online off), or, for Check now, a search that asks Microsoft. It runs on its own
// thread, since a search can take minutes, and the app asks again until it's done.
//
// The op names an action and only what it needs: Windows Update's ids for the updates, a KB number or a number of weeks.
//   install    downloads and installs those updates, quietly. Never restarts the PC. No undo in one step.
//   hide       sets the update's IsHidden, so Windows stops offering it. Undo clears it again.
//   unhide     clears IsHidden. Undo sets it again.
//   pause      writes the pause values Settings, Windows Update, Pause updates writes (HKLM\SOFTWARE\Microsoft\
//              WindowsUpdate\UX\Settings), for 1 to 5 weeks. Undo puts back each value as it was.
//   resume     deletes those values, as Settings' Resume updates does. Undo puts them back.
//   uninstall  removes one installed update the documented way: wusa.exe /uninstall /kb:N /quiet /norestart, and where
//              wusa can't, DISM's /Remove-Package for the update's own servicing package. No undo.
// Installing, hiding and pausing need admin rights, so the op runs in the helper after Windows' permission prompt.

using System.Diagnostics;
using System.Globalization;
using System.Management;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

/// The driver a device uses now, as Windows says it.
public record DriverNow(string Provider, string Version, string Date);
/// What an offered driver is for, its maker and date, and the driver its device uses now: DriverOffer in windowsUpdate.ts.
/// Windows Update offers one that isn't installed even when the device already has a newer one from its maker.
public record DriverOffer(string Class, string Provider, string Date, DriverNow? Now);
/// One update Windows Update offers: WaitingUpdate in windowsUpdate.ts.
public record WaitingUpdate(string Id, string? Kb, string Title, string Kind, long? Bytes, bool Restart, bool? Downloaded, bool? SettingsOnly, DriverOffer? Driver = null);
/// One install from Windows Update's history: PastUpdate in windowsUpdate.ts.
public record PastUpdate(string? Kb, string Title, string Kind, long At, bool Ok, string? Removed = null);
public record ActiveHours(int Start, int End);
/// What Windows Update offers, has hidden and installed lately: UpdateList in windowsUpdate.ts.
public record UpdateList(long CheckedAt, bool Online, List<WaitingUpdate> Waiting, List<WaitingUpdate> Hidden, List<PastUpdate> Recent, long? PausedUntil, ActiveHours? ActiveHours, bool? Managed);

/// Late-bound calls into Windows Update's own COM objects.
static class Wua
{
    public static object New(string progId)
    {
        var type = Type.GetTypeFromProgID(progId) ?? throw new RigException("Windows Update's own interface isn't on this PC.");
        return Activator.CreateInstance(type) ?? throw new RigException("Windows Update's own interface didn't start.");
    }
    public static object? Get(object o, string member, params object?[] args) => o.GetType().InvokeMember(member, BindingFlags.GetProperty, null, o, args);
    public static void Set(object o, string member, object? value) => o.GetType().InvokeMember(member, BindingFlags.SetProperty, null, o, [value]);
    public static object? Call(object o, string member, params object?[] args) => o.GetType().InvokeMember(member, BindingFlags.InvokeMethod, null, o, args);
    public static IEnumerable<object> Items(object? coll)
    {
        if (coll == null) yield break;
        int n = Convert.ToInt32(Get(coll, "Count"), CultureInfo.InvariantCulture);
        for (int i = 0; i < n; i++) if (Get(coll, "Item", i) is object item) yield return item;
    }
    public static bool Bool(object o, string member) { try { return Get(o, member) is bool b && b; } catch (Exception e) when (e is TargetInvocationException or COMException or MissingMethodException) { return false; } }
    public static string Text(object o, string member) { try { return Get(o, member)?.ToString() ?? ""; } catch (Exception e) when (e is TargetInvocationException or COMException or MissingMethodException) { return ""; } }

    /// A session that says it's Rig, so Windows' own log names who asked.
    public static object Session()
    {
        var s = New("Microsoft.Update.Session");
        try { Set(s, "ClientApplicationID", "Rig"); } catch (Exception e) when (e is TargetInvocationException or COMException) { }
        return s;
    }

    /// The plain reason a call into Windows Update failed: its HRESULT in words where Rig knows it.
    public static string Why(Exception e)
    {
        var inner = e is TargetInvocationException { InnerException: Exception i } ? i : e;
        int hr = inner is COMException c ? c.HResult : inner.HResult;
        return hr switch
        {
            unchecked((int)0x8024402C) or unchecked((int)0x80072EE2) or unchecked((int)0x80072EFD) or unchecked((int)0x8024401C) => "Windows Update couldn't reach Microsoft. Check the internet connection, then try again",
            unchecked((int)0x80070422) => "the Windows Update service is turned off",
            unchecked((int)0x8024001E) => "Windows Update was stopped while it worked, as when the PC goes to sleep",
            unchecked((int)0x80240016) => "Windows is installing updates already. Wait for it to finish",
            unchecked((int)0x80070005) => "Windows said Rig isn't allowed to",
            _ => $"Windows Update stopped with code 0x{hr:x8}",
        };
    }

    public static string KindOf(object update, int type, bool browseOnly)
    {
        string cls = "";
        try
        {
            foreach (var c in Items(Get(update, "Categories")))
                if (Text(c, "Type") == "UpdateClassification") { cls = Text(c, "Name"); break; }
        }
        catch (Exception e) when (e is TargetInvocationException or COMException or MissingMethodException) { }
        return Kind(cls, type, browseOnly, Text(update, "Title"));
    }

    /// Rig's tag from Windows Update's classification, its type (2 is a driver) and whether it's optional (BrowseOnly).
    public static string Kind(string classification, int type, bool browseOnly, string title)
    {
        if (type == 2 || classification == "Drivers") return "driver";
        if (classification == "Upgrades") return "feature";
        if (classification == "Definition Updates" || title.StartsWith("Security Intelligence Update", StringComparison.OrdinalIgnoreCase)) return "definition";
        if (classification == "Security Updates") return "security";
        if (browseOnly) return "optional";
        if (classification.Length == 0 && title.Contains("Cumulative Update for Windows", StringComparison.OrdinalIgnoreCase)) return "security";
        return "quality";
    }

    public static string? Kb(object update)
    {
        foreach (var k in Items(Get(update, "KBArticleIDs")))
            if (Regex.IsMatch(k.ToString() ?? "", @"^\d{6,8}\z")) return k.ToString();
        return null;
    }

    public static string? KbIn(string title) => Regex.Match(title, @"\bKB(\d{6,8})\b") is { Success: true } m ? m.Groups[1].Value : null;

    /// A title kept to one plain line.
    public static string Clip(string s, int max = 160)
    {
        s = Regex.Replace(s, @"[\x00-\x1f;]+", " ").Trim();
        return s.Length <= max ? s : s[..(max - 1)].TrimEnd() + "…";
    }

    /// `devices`: every device with its driver now, read once for a whole list; without it an offered driver isn't compared.
    public static WaitingUpdate Waiting(object u, Lazy<List<Drivers.InUseNow>>? devices = null)
    {
        string id = Text(Get(u, "Identity")!, "UpdateID").ToLowerInvariant();
        int type = Get(u, "Type") is object t ? Convert.ToInt32(t, CultureInfo.InvariantCulture) : 1;
        bool browse = Bool(u, "BrowseOnly");
        string kind = KindOf(u, type, browse);
        long? bytes = null;
        try { if (Get(u, "MaxDownloadSize") is object s) bytes = Convert.ToInt64(s, CultureInfo.InvariantCulture); } catch (Exception e) when (e is TargetInvocationException or COMException or OverflowException) { }
        bool restart = false, input = false;
        try
        {
            var behavior = Get(u, "InstallationBehavior");
            if (behavior != null)
            {
                restart = Get(behavior, "RebootBehavior") is object r && Convert.ToInt32(r, CultureInfo.InvariantCulture) != 0;
                input = Bool(behavior, "CanRequestUserInput");
            }
        }
        catch (Exception e) when (e is TargetInvocationException or COMException) { }
        bool settingsOnly = kind == "feature" || input || !Bool(u, "EulaAccepted");
        return new WaitingUpdate(id, Kb(u), Clip(Text(u, "Title")), kind, bytes is > 0 ? bytes : null, restart, Bool(u, "IsDownloaded") ? true : null, settingsOnly ? true : null,
            kind == "driver" && devices != null ? Offer(u, devices) : null);
    }

    static DriverOffer? Offer(object u, Lazy<List<Drivers.InUseNow>> devices)
    {
        string date = "";
        try { if (Get(u, "DriverVerDate") is DateTime d) date = d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture); }
        catch (Exception e) when (e is TargetInvocationException or COMException or MissingMethodException) { }
        var now = Oldest(devices.Value, Text(u, "DriverHardwareID"));
        return new DriverOffer(Drivers.Clean(Text(u, "DriverClass"), 40), Drivers.Clean(Text(u, "DriverProvider"), 60), date, now == null ? null : new DriverNow(now.Provider, now.Version, now.Date));
    }

    /// The device this hardware id is for. With several, the one with the oldest driver, so one that still needs the offer counts.
    public static Drivers.Device? Oldest(IEnumerable<Drivers.InUseNow> devices, string hardwareId) =>
        hardwareId.Length == 0 ? null : devices.Where(x => x.Ids.Contains(hardwareId, StringComparer.OrdinalIgnoreCase)).Select(x => x.Device)
            .OrderBy(d => d.Version, Comparer<string>.Create(Drivers.Compare)).FirstOrDefault();

    /// The updates with these ids, hidden or not, from what Windows already knows (no trip to Microsoft).
    public static Dictionary<string, object> Find(object session, IEnumerable<string> ids)
    {
        var list = ids.ToList();
        var searcher = Call(session, "CreateUpdateSearcher")!;
        Set(searcher, "Online", false);
        string criteria = string.Join(" or ", list.SelectMany(id => new[] { $"UpdateID='{id}' and IsHidden=0", $"UpdateID='{id}' and IsHidden=1" }));
        var result = Call(searcher, "Search", criteria)!;
        var found = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
        foreach (var u in Items(Get(result, "Updates")))
        {
            string id = Text(Get(u, "Identity")!, "UpdateID").ToLowerInvariant();
            if (list.Contains(id)) found.TryAdd(id, u);
        }
        return found;
    }
}

/// The list, read on its own thread, kept for the safety facts.
public static class WindowsUpdates
{
    public const string UxSettings = @"SOFTWARE\Microsoft\WindowsUpdate\UX\Settings";
    public const string Policies = @"SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate";
    const int MaxWaiting = 30, MaxHidden = 15, MaxRecent = 25, RecentDays = 60;
    static readonly TimeSpan OfflineBudget = TimeSpan.FromMinutes(3), OnlineBudget = TimeSpan.FromMinutes(10);

    static readonly object gate = new();
    static bool running;
    static UpdateList? last;
    static string? error;
    static long triedAt;
    /// A quiet read that failed is tried again after this long.
    const long RetryMs = 60 * 60_000;

    /// Starts a read when asked and none is running, then says whether one is running and gives the last one finished.
    public static JsonObject Read(bool start, bool online)
    {
        lock (gate)
        {
            if (start && !running) Begin(online);
            var o = new JsonObject { ["running"] = running };
            if (last != null) o["list"] = Json.From(last);
            if (error != null) o["error"] = error;
            return o;
        }
    }

    /// For the safety facts: the last list, after starting a quiet read when there's none or it's older than `age`.
    public static UpdateList? Last(TimeSpan age)
    {
        lock (gate)
        {
            if (!running && (last == null || DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - last.CheckedAt > age.TotalMilliseconds) && (error == null || DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - triedAt > RetryMs)) Begin(false);
            return last;
        }
    }

    /// After a change: read again now, so the tab shows it.
    public static void Again() { lock (gate) if (!running) Begin(false); }

    static void Begin(bool online)
    {
        running = true;
        triedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        new Thread(() => Run(online)) { IsBackground = true, Name = "Rig Windows Update read" }.Start();
    }

    static void Run(bool online)
    {
        UpdateList? list = null;
        string? why = null;
        var read = Task.Run(() => ReadNow(online));
        try
        {
            if (Task.WaitAny([read], online ? OnlineBudget : OfflineBudget) < 0) why = $"Windows Update didn't answer within {(online ? 10 : 3)} minutes. Try again later.";
            else list = read.GetAwaiter().GetResult();
        }
        catch (RigException e) { why = e.Message; }
        catch (Exception e) { why = $"Rig couldn't read Windows Update: {Wua.Why(e)}."; }
        lock (gate)
        {
            if (list != null) { last = list; error = null; }
            else error = why;
            running = false;
        }
    }

    /// The list, read now: waiting and hidden updates, recent installs, the pause and active hours.
    public static UpdateList ReadNow(bool online)
    {
        var session = Wua.Session();
        var searcher = Wua.Call(session, "CreateUpdateSearcher")!;
        Wua.Set(searcher, "Online", online);
        var result = Wua.Call(searcher, "Search", "IsInstalled=0 and IsHidden=0 or IsInstalled=0 and IsHidden=1")!;
        var waiting = new List<WaitingUpdate>();
        var devices = new Lazy<List<Drivers.InUseNow>>(Drivers.Using);
        var hidden = new List<WaitingUpdate>();
        foreach (var u in Wua.Items(Wua.Get(result, "Updates")))
        {
            var w = Wua.Waiting(u, devices);
            if (Wua.Bool(u, "IsHidden")) { if (hidden.Count < MaxHidden) hidden.Add(w); }
            else if (waiting.Count < MaxWaiting) waiting.Add(w);
        }
        return new UpdateList(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), online, waiting, hidden, History(searcher), PausedUntil(), ActiveHoursNow(), Managed() ? true : null);
    }

    /// Installs from Windows Update's own history in the last 60 days, newest first.
    static List<PastUpdate> History(object searcher)
    {
        var recent = new List<PastUpdate>();
        try
        {
            int total = Convert.ToInt32(Wua.Call(searcher, "GetTotalHistoryCount"), CultureInfo.InvariantCulture);
            if (total <= 0) return recent;
            var since = DateTime.UtcNow.AddDays(-RecentDays);
            foreach (var e in Wua.Items(Wua.Call(searcher, "QueryHistory", 0, Math.Min(total, 200))))
            {
                // 1 is an install; 2 succeeded, 3 succeeded with errors, 4 failed, 5 cancelled.
                if (Wua.Get(e, "Operation") is not object op || Convert.ToInt32(op, CultureInfo.InvariantCulture) != 1) continue;
                if (Wua.Get(e, "Date") is not DateTime at || DateTime.SpecifyKind(at, DateTimeKind.Utc) < since) continue;
                int code = Wua.Get(e, "ResultCode") is object c ? Convert.ToInt32(c, CultureInfo.InvariantCulture) : 0;
                if (code == 5 || code == 0 || code == 1) continue;
                string title = Wua.Clip(Wua.Text(e, "Title"));
                if (title.Length == 0) continue;
                string? kb = Wua.KbIn(title);
                recent.Add(new PastUpdate(kb, title, Wua.KindOf(e, title.Contains(" - ", StringComparison.Ordinal) && kb == null ? 2 : 1, false), new DateTimeOffset(DateTime.SpecifyKind(at, DateTimeKind.Utc)).ToUnixTimeMilliseconds(), code is 2 or 3, kb == null ? null : WindowsUpdateStep.RemovedState(kb)));
                if (recent.Count >= MaxRecent) break;
            }
        }
        catch (Exception e) when (e is TargetInvocationException or COMException or InvalidCastException) { }
        return recent.OrderByDescending(r => r.At).ToList();
    }

    public static readonly string[] PauseNames = ["PauseFeatureUpdatesStartTime", "PauseFeatureUpdatesEndTime", "PauseQualityUpdatesStartTime", "PauseQualityUpdatesEndTime", "PauseUpdatesStartTime", "PauseUpdatesExpiryTime"];

    /// When the pause ends, in milliseconds, or null when updates aren't paused.
    public static long? PausedUntil()
    {
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey(UxSettings);
            if (k?.GetValue("PauseUpdatesExpiryTime") is string s && DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var end) && end > DateTimeOffset.UtcNow)
                return end.ToUnixTimeMilliseconds();
        }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { }
        return null;
    }

    static ActiveHours? ActiveHoursNow()
    {
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey(UxSettings);
            if (k?.GetValue("ActiveHoursStart") is int s && k.GetValue("ActiveHoursEnd") is int e && s is >= 0 and < 24 && e is >= 0 and < 24) return new ActiveHours(s, e);
        }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { }
        return null;
    }

    /// A work or school turned pausing off by policy.
    public static bool Managed()
    {
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey(Policies);
            return k?.GetValue("SetDisablePauseUXAccess") is int v && v == 1;
        }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { return false; }
    }
}

sealed class WindowsUpdateStep : INativeStep, IExpectsChanges
{
    public const string OpName = "windowsUpdate";
    public string Name => OpName;
    public bool Admin => true;

    /// Each action's tier and why: WINDOWS_UPDATE_TIERS and WINDOWS_UPDATE_WHY in windowsUpdate.ts.
    static readonly Dictionary<string, (int Tier, string Why)> Actions = new()
    {
        ["install"] = (2, "Windows installs them the way Settings does, after Rig makes a restore point. Rig never restarts your PC."),
        ["hide"] = (2, "Windows stops offering this update until you show it again. Undo shows it again."),
        ["unhide"] = (1, "Windows offers this update again."),
        ["pause"] = (2, "Windows won't install any update, security fixes too, until the pause ends. Undo puts it back as it was."),
        ["resume"] = (1, "Windows goes back to installing updates by itself."),
        ["uninstall"] = (3, "Meant for an update that came right before trouble. Windows Update offers it again later, unless you hide it."),
    };

    public const int MaxInstall = 10;
    static readonly TimeSpan InstallLimit = TimeSpan.FromMinutes(55), UninstallLimit = TimeSpan.FromMinutes(40), ChangeLimit = TimeSpan.FromMinutes(3);
    public const string NoUndoInstall = "Rig can't take back an install in one step. An update with a KB number can be uninstalled from Recent updates on the Safety tab.";
    public const string NoUndoUninstall = "Rig can't put an uninstalled update back. Windows Update offers it again: install it from the Safety tab.";

    /// What the last install said of each update, for a few minutes, so the read after it can say why one is still waiting.
    static readonly Dictionary<string, (DateTime At, string Said)> Tried = new(StringComparer.OrdinalIgnoreCase);
    /// KB numbers removed since this helper started: waiting for a restart to finish, or done. Windows Update's history
    /// still lists their install, so the list marks them.
    static readonly HashSet<string> Removed = [], Gone = [];

    /// "restart" while a removal waits for a restart, "done" once it's done, or null.
    public static string? RemovedState(string kb) { lock (gate) return Removed.Contains(kb) ? "restart" : Gone.Contains(kb) ? "done" : null; }
    static readonly object gate = new();

    static string Text(JsonObject op, string key) => op[key] is JsonValue v && v.TryGetValue(out string? s) ? s : "";
    static List<string> Ids(JsonObject op) => op["ids"] is JsonArray a ? a.Select(x => x is JsonValue v && v.TryGetValue(out string? s) ? s : "").ToList() : [];

    public NativeCheck Check(JsonObject op)
    {
        string action = Text(op, "action");
        if (!Actions.TryGetValue(action, out var a)) throw new RigException("action must be install, hide, unhide, pause, resume or uninstall.");
        var kept = new JsonObject { ["name"] = OpName, ["action"] = action };
        switch (action)
        {
            case "install": case "hide": case "unhide":
            {
                var ids = Ids(op);
                int most = action == "install" ? MaxInstall : 1;
                if (ids.Count == 0 || ids.Count > most || ids.Any(i => !Regex.IsMatch(i, @"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z")) || ids.Distinct().Count() != ids.Count)
                    throw new RigException(action == "install" ? $"ids must be 1 to {MaxInstall} of Windows Update's ids for the updates, from the list." : "ids must be one of Windows Update's ids for an update, from the list.");
                kept["ids"] = new JsonArray(ids.Select(i => (JsonNode)i).ToArray());
                break;
            }
            case "pause":
            {
                if (op["weeks"] is not JsonValue w || !w.TryGetValue(out int weeks) || weeks < 1 || weeks > 5) throw new RigException("weeks must be a whole number from 1 to 5.");
                kept["weeks"] = weeks;
                if (WindowsUpdates.Managed()) throw new RigException(ManagedWords);
                break;
            }
            case "resume":
                if (WindowsUpdates.Managed()) throw new RigException(ManagedWords);
                break;
            case "uninstall":
            {
                string kb = Text(op, "kb");
                if (!Regex.IsMatch(kb, @"^\d{6,8}\z")) throw new RigException("kb must be the update's KB number, like 5046617.");
                kept["kb"] = kb;
                break;
            }
        }
        return new NativeCheck(kept, a.Tier, [a.Why], []);
    }

    const string ManagedWords = "A work or school turned off pausing updates on this PC, so Rig won't change it. Ask whoever manages it.";

    /// An update's install or uninstall may add or change services, scheduled tasks and start-up entries, as an app's installer does.
    public IReadOnlySet<string> Expects(JsonObject op) => Text(op, "action") is "install" or "uninstall" ? new HashSet<string> { "services", "run", "scheduledTasks" } : new HashSet<string>();

    static int unfinished;
    /// Windows Update work is still going, also after Rig stopped waiting for it: it lives in this process, so the helper stays for it.
    public static bool Working => Volatile.Read(ref unfinished) > 0;

    /// Runs Windows Update work on its own thread, so a call that never answers can't hold the helper forever.
    static T Timed<T>(Func<T> work, TimeSpan limit, string what)
    {
        Interlocked.Increment(ref unfinished);
        var call = Task.Run(() => { try { return work(); } finally { Interlocked.Decrement(ref unfinished); } });
        if (Task.WaitAny([call], limit) < 0) throw new RigException($"Windows didn't finish {what} in {(int)limit.TotalMinutes} minutes, so Rig stopped waiting. It may still be working in the background.");
        try { return call.GetAwaiter().GetResult(); }
        catch (RigException) { throw; }
        catch (AggregateException e) when (e.InnerException is RigException r) { throw r; }
        catch (Exception e) { throw new RigException($"{char.ToUpperInvariant(Wua.Why(e)[0])}{Wua.Why(e)[1..]}."); }
    }

    // ----- Preview: the state the op changes, one line per update -----

    public string Preview(JsonObject op)
    {
        switch (Text(op, "action"))
        {
            case "install": case "hide": case "unhide":
                return Timed(() => States(Ids(op)), ChangeLimit, "reading the updates");
            case "pause": case "resume":
                return PauseLine();
            case "uninstall":
            {
                string kb = Text(op, "kb");
                bool listed = Installed(kb);
                bool removed; lock (gate) removed = Removed.Contains(kb);
                return $"KB{kb}: {(listed ? removed ? "removed, restart needed" : "installed" : removed ? "removed, restart needed" : "not installed")}";
            }
            default:
                throw new RigException("action must be install, hide, unhide, pause, resume or uninstall.");
        }
    }

    static string States(List<string> ids)
    {
        var found = Wua.Find(Wua.Session(), ids);
        return string.Join("\n", ids.Select(id => found.TryGetValue(id, out var u) ? $"{NameOf(u)}: {State(id, u)}" : $"Update {id[..8]}: not offered"));
    }

    static string NameOf(object u) => Wua.Kb(u) is string kb ? $"KB{kb}" : Wua.Clip(Wua.Text(u, "Title"), 60);

    static string State(string id, object u)
    {
        if (Wua.Bool(u, "IsInstalled")) return Wua.Bool(u, "RebootRequired") ? "installed, restart needed" : "installed";
        if (Wua.Bool(u, "RebootRequired")) return "installed, restart needed";
        if (Wua.Bool(u, "IsHidden")) return "hidden";
        string now = Wua.Bool(u, "IsDownloaded") ? "downloaded" : "waiting";
        lock (gate)
            if (Tried.TryGetValue(id, out var t) && DateTime.UtcNow - t.At < TimeSpan.FromMinutes(15) && t.Said.Length > 0) return $"{now}, {t.Said}";
        return now;
    }

    static string PauseLine() => WindowsUpdates.PausedUntil() is long end
        ? $"Paused until {DateTimeOffset.FromUnixTimeMilliseconds(end).ToLocalTime().ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)}"
        : "Not paused";

    /// Whether Windows lists the update as installed (Win32_QuickFixEngineering, the list Settings' Uninstall updates shows).
    internal static bool Installed(string kb)
    {
        try { return Wmi.Query(@"root\cimv2", $"SELECT HotFixID FROM Win32_QuickFixEngineering WHERE HotFixID = 'KB{kb}'").Count > 0; }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException) { throw new RigException($"Windows didn't say whether KB{kb} is installed. ({e.Message.TrimEnd('.')})"); }
    }

    // ----- Apply, Verify, Undo -----

    public JsonObject Apply(JsonObject op)
    {
        try
        {
            return Text(op, "action") switch
            {
                "install" => Timed(() => Install(Ids(op)), InstallLimit, "installing the updates"),
                "hide" => Timed(() => SetHidden(Ids(op), true), ChangeLimit, "hiding the update"),
                "unhide" => Timed(() => SetHidden(Ids(op), false), ChangeLimit, "showing the update"),
                "pause" => Pause(op["weeks"] is JsonValue w && w.TryGetValue(out int weeks) ? weeks : throw new RigException("weeks must be a whole number from 1 to 5.")),
                "resume" => Resume(),
                "uninstall" => Uninstall(Text(op, "kb")),
                _ => throw new RigException("action must be install, hide, unhide, pause, resume or uninstall."),
            };
        }
        finally { WindowsUpdates.Again(); }
    }

    static JsonObject Install(List<string> ids)
    {
        var session = Wua.Session();
        var found = Wua.Find(session, ids);
        int missing = ids.Count(i => !found.ContainsKey(i));
        if (missing > 0) throw new RigException($"Windows Update doesn't offer {(missing == ids.Count ? "these updates" : $"{missing} of these updates")} now. Check again, then choose again. Nothing was installed.");
        var todo = new List<(string Id, object U)>();
        foreach (var id in ids)
        {
            var u = found[id];
            if (Wua.Bool(u, "IsInstalled")) continue;
            if (Wua.Bool(u, "IsHidden")) throw new RigException($"{NameOf(u)} is hidden. Show it again first. Nothing was installed.");
            var w = Wua.Waiting(u);
            if (w.SettingsOnly == true) throw new RigException($"{NameOf(u)} asks for licence terms or answers while it installs, so install it from Settings, Windows Update. Nothing was installed.");
            todo.Add((id, u));
        }
        var results = new JsonArray();
        if (todo.Count == 0) return new JsonObject { ["results"] = results };

        var download = Wua.New("Microsoft.Update.UpdateColl");
        foreach (var (_, u) in todo) if (!Wua.Bool(u, "IsDownloaded")) Wua.Call(download, "Add", u);
        if (Convert.ToInt32(Wua.Get(download, "Count"), CultureInfo.InvariantCulture) > 0)
        {
            var downloader = Wua.Call(session, "CreateUpdateDownloader")!;
            Wua.Set(downloader, "Updates", download);
            Wua.Call(downloader, "Download");
        }

        var install = Wua.New("Microsoft.Update.UpdateColl");
        var going = new List<(string Id, object U)>();
        foreach (var (id, u) in todo)
        {
            if (Wua.Bool(u, "IsDownloaded")) { Wua.Call(install, "Add", u); going.Add((id, u)); }
            else Note(id, "the download failed");
        }
        if (going.Count == 0) throw new RigException("Windows couldn't download them. Check the internet connection and the free space on C:, then try again. Nothing was installed.");
        var installer = Wua.Call(session, "CreateUpdateInstaller")!;
        if (Wua.Bool(installer, "IsBusy")) throw new RigException("Windows is installing updates already. Wait for it to finish, then try again. Nothing was installed.");
        Wua.Set(installer, "Updates", install);
        try { Wua.Set(installer, "ForceQuiet", true); } catch (Exception e) when (e is TargetInvocationException or COMException or MissingMethodException) { }
        try { Wua.Set(installer, "AllowSourcePrompts", false); } catch (Exception e) when (e is TargetInvocationException or COMException or MissingMethodException) { }
        var done = Wua.Call(installer, "Install")!;
        int ok = 0;
        for (int i = 0; i < going.Count; i++)
        {
            var r = Wua.Call(done, "GetUpdateResult", i)!;
            int code = Wua.Get(r, "ResultCode") is object c ? Convert.ToInt32(c, CultureInfo.InvariantCulture) : 0;
            int hr = Wua.Get(r, "HResult") is object h ? Convert.ToInt32(h, CultureInfo.InvariantCulture) : 0;
            bool fine = code is 2 or 3;
            if (fine) ok++;
            Note(going[i].Id, fine ? "" : $"the install failed (0x{hr:x8})");
            results.Add(new JsonObject { ["id"] = going[i].Id, ["ok"] = fine, ["restart"] = Wua.Bool(r, "RebootRequired"), ["code"] = $"0x{hr:x8}" });
        }
        if (ok == 0) throw new RigException($"Windows couldn't install them ({results[0]?["code"]}). Nothing was installed. Try again later, or use Settings, Windows Update.");
        return new JsonObject { ["results"] = results, ["restart"] = Wua.Bool(done, "RebootRequired") };
    }

    static void Note(string id, string said) { lock (gate) Tried[id] = (DateTime.UtcNow, said); }

    static JsonObject SetHidden(List<string> ids, bool hide)
    {
        var found = Wua.Find(Wua.Session(), ids);
        foreach (var id in ids)
        {
            if (!found.TryGetValue(id, out var u)) throw new RigException("Windows Update doesn't offer this update now. Check again. Nothing changed.");
            if (Wua.Bool(u, "IsInstalled")) throw new RigException($"{NameOf(u)} is already installed. Nothing changed.");
            if (hide && Wua.Bool(u, "IsMandatory")) throw new RigException($"Windows won't let {NameOf(u)} be hidden. Nothing changed.");
            Wua.Set(u, "IsHidden", hide);
        }
        return new JsonObject { ["ids"] = new JsonArray(ids.Select(i => (JsonNode)i).ToArray()), ["hidden"] = hide };
    }

    static string Stamp(DateTime utc) => utc.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);

    /// Each pause value as it is now: its text, or null when it isn't there.
    static JsonObject PauseValues()
    {
        var o = new JsonObject();
        using var k = Registry.LocalMachine.OpenSubKey(WindowsUpdates.UxSettings);
        foreach (var n in WindowsUpdates.PauseNames) o[n] = k?.GetValue(n) is string s ? s : null;
        return o;
    }

    static void WritePause(JsonObject values)
    {
        using var k = Registry.LocalMachine.CreateSubKey(WindowsUpdates.UxSettings, writable: true) ?? throw new RigException("Windows didn't let Rig change the pause.");
        foreach (var n in WindowsUpdates.PauseNames)
        {
            if (values[n] is JsonValue v && v.TryGetValue(out string? s) && s != null) k.SetValue(n, s, RegistryValueKind.String);
            else k.DeleteValue(n, throwOnMissingValue: false);
        }
    }

    static JsonObject Pause(int weeks)
    {
        var was = PauseValues();
        var start = DateTime.UtcNow;
        string from = Stamp(start), to = Stamp(start.AddDays(7 * weeks));
        var now = new JsonObject
        {
            ["PauseFeatureUpdatesStartTime"] = from, ["PauseFeatureUpdatesEndTime"] = to,
            ["PauseQualityUpdatesStartTime"] = from, ["PauseQualityUpdatesEndTime"] = to,
            ["PauseUpdatesStartTime"] = from, ["PauseUpdatesExpiryTime"] = to,
        };
        WritePause(now);
        return new JsonObject { ["was"] = was, ["until"] = to };
    }

    static JsonObject Resume()
    {
        var was = PauseValues();
        WritePause(new JsonObject());
        return new JsonObject { ["was"] = was };
    }

    static JsonObject Uninstall(string kb)
    {
        if (!Installed(kb)) throw new RigException($"KB{kb} isn't installed now. Nothing changed.");
        string wusa = Path.Combine(Environment.SystemDirectory, "wusa.exe");
        int code = Run(wusa, ["/uninstall", $"/kb:{kb}", "/quiet", "/norestart"], UninstallLimit, $"removing KB{kb}");
        bool restart;
        if (code is 0 or 3010) restart = code == 3010 || Installed(kb);
        else if (code == 0x240007 || code == unchecked((int)0x80240017)) throw new RigException($"Windows says KB{kb} isn't installed or can't be removed. Nothing changed.");
        else if (code == 1618 || code == unchecked((int)0x80240016)) throw new RigException("Windows is installing or removing updates already. Wait for it to finish, then try again. Nothing changed.");
        else
        {
            // wusa can't remove some updates, such as a cumulative update bundled with its servicing stack. DISM removes the
            // update's own servicing package, where Windows keeps one named for the KB.
            string pkg = Package(kb) ?? throw new RigException($"Windows can't remove KB{kb} this way (wusa answered {code}). In Settings, Windows Update, Update history, choose Uninstall updates. Nothing changed.");
            string dism = Path.Combine(Environment.SystemDirectory, "dism.exe");
            int d = Run(dism, ["/Online", "/Remove-Package", $"/PackageName:{pkg}", "/Quiet", "/NoRestart"], UninstallLimit, $"removing KB{kb}");
            if (d is not (0 or 3010)) throw new RigException($"Windows couldn't remove KB{kb} (DISM answered {d}). In Settings, Windows Update, Update history, choose Uninstall updates.");
            restart = d == 3010 || Installed(kb);
        }
        lock (gate) (restart ? Removed : Gone).Add(kb);
        return new JsonObject { ["kb"] = kb, ["restart"] = restart };
    }

    /// The servicing package Windows keeps for the KB, installed now, by its registry name; null when there's none.
    internal static string? Package(string kb)
    {
        try
        {
            using var packages = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\Packages");
            if (packages == null) return null;
            foreach (var name in packages.GetSubKeyNames())
            {
                if (!IsPackageName(name, kb)) continue;
                using var p = packages.OpenSubKey(name);
                // 112 (0x70) is installed.
                if (p?.GetValue("CurrentState") is int state && state == 0x70) return name;
            }
        }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { }
        return null;
    }

    internal static bool IsPackageName(string name, string kb) =>
        Regex.IsMatch(name, $@"^Package_(\d+_)?for_KB{kb}~[0-9a-f]{{16}}~[a-z0-9]+~[A-Za-z-]*~[0-9.]+\z");

    /// Windows' own program by its full path, with fixed arguments, no window, waited for.
    static int Run(string exe, string[] args, TimeSpan limit, string what)
    {
        if (!File.Exists(exe)) throw new RigException($"Windows' own {Path.GetFileName(exe)} isn't on this PC.");
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = true };
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi) ?? throw new RigException($"Windows didn't start {Path.GetFileName(exe)}.");
        if (!p.WaitForExit(limit)) throw new RigException($"Windows didn't finish {what} in {(int)limit.TotalMinutes} minutes, so Rig stopped waiting. It may still be working in the background.");
        return p.ExitCode;
    }

    public string? Verify(JsonObject op)
    {
        switch (Text(op, "action"))
        {
            case "hide": case "unhide":
            {
                bool hide = Text(op, "action") == "hide";
                var found = Timed(() => Wua.Find(Wua.Session(), Ids(op)), ChangeLimit, "reading the update");
                foreach (var u in found.Values) if (Wua.Bool(u, "IsHidden") != hide) return hide ? "Windows still offers it." : "Windows still has it hidden.";
                return null;
            }
            case "pause":
                return WindowsUpdates.PausedUntil() == null ? "Windows Update isn't paused." : null;
            case "resume":
                return WindowsUpdates.PausedUntil() != null ? "Windows Update is still paused." : null;
            default:
                // An install and an uninstall say what came of each in their own result; a part that failed isn't put back.
                return null;
        }
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        switch (Text(op, "action"))
        {
            case "hide": case "unhide":
                Timed(() => SetHidden(Ids(op), Text(op, "action") == "unhide"), ChangeLimit, "putting the update back");
                break;
            case "pause": case "resume":
                if (back["was"] is not JsonObject was) throw new RigException("Rig didn't keep the pause as it was, so it can't put it back.");
                WritePause(was);
                WindowsUpdates.Again();
                break;
            case "install":
                throw new RigException(NoUndoInstall);
            default:
                throw new RigException(NoUndoUninstall);
        }
    }

    /// For --selftest: the check keeps only what each action needs and refuses the rest, the tiers match windowsUpdate.ts,
    /// install and uninstall can't be undone, a package name has to be the KB's own, and on this PC Windows Update's list
    /// and the pause read without error. It installs, hides, pauses and removes nothing.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new WindowsUpdateStep();
        const string id = "0b5e3a1c-1d2e-4f50-9a6b-7c8d9e0f1a2b";
        try
        {
            var kept = step.Check(new JsonObject { ["name"] = OpName, ["action"] = "install", ["ids"] = new JsonArray(id), ["script"] = "wusa /uninstall" });
            if (kept.Op.Count != 3 || kept.Op["script"] != null || kept.Tier != 2) problems.Add("windowsUpdate's check kept more than the action and ids, or install isn't tier 2");
            foreach (var (action, tier, extra) in new (string, int, JsonObject)[] {
                ("hide", 2, new JsonObject { ["ids"] = new JsonArray(id) }), ("unhide", 1, new JsonObject { ["ids"] = new JsonArray(id) }),
                ("uninstall", 3, new JsonObject { ["kb"] = "5046617" }),
            })
            {
                extra["name"] = OpName; extra["action"] = action;
                if (step.Check(extra).Tier != tier) problems.Add($"windowsUpdate's {action} isn't tier {tier}");
            }
            foreach (var bad in new JsonObject[] {
                new() { ["action"] = "install", ["ids"] = new JsonArray("not-a-guid") },
                new() { ["action"] = "install", ["ids"] = new JsonArray() },
                new() { ["action"] = "install", ["ids"] = new JsonArray(id, id) },
                new() { ["action"] = "hide", ["ids"] = new JsonArray(id, "1b5e3a1c-1d2e-4f50-9a6b-7c8d9e0f1a2b") },
                new() { ["action"] = "pause", ["weeks"] = 6 },
                new() { ["action"] = "pause", ["weeks"] = 0 },
                new() { ["action"] = "uninstall", ["kb"] = "5046617 /quiet" },
                new() { ["action"] = "uninstall", ["kb"] = "12" },
                new() { ["action"] = "reboot" },
            })
            {
                bad["name"] = OpName;
                try { step.Check(bad); problems.Add($"windowsUpdate took {bad.ToJsonString()}"); } catch (RigException) { }
            }
            try { step.Undo(kept.Op, []); problems.Add("windowsUpdate's install undo didn't refuse"); } catch (RigException) { }
            try { step.Undo(new JsonObject { ["name"] = OpName, ["action"] = "uninstall", ["kb"] = "5046617" }, []); problems.Add("windowsUpdate's uninstall undo didn't refuse"); } catch (RigException) { }
            var expects = step.Expects(kept.Op);
            if (!expects.SetEquals(["services", "run", "scheduledTasks"]) || step.Expects(new JsonObject { ["action"] = "pause" }).Count != 0) problems.Add("windowsUpdate expects the wrong never-list places");
            if (!IsPackageName("Package_for_KB5046617~31bf3856ad364e35~amd64~~26100.2454.1.2", "5046617") || !IsPackageName("Package_1_for_KB5046617~31bf3856ad364e35~amd64~~10.0.1.2", "5046617")
                || IsPackageName("Package_for_KB50466170~31bf3856ad364e35~amd64~~1.0", "5046617") || IsPackageName("Package_for_RollupFix~31bf3856ad364e35~amd64~~26100.2454.1.2", "5046617")
                || IsPackageName("Package_for_KB5046617~31bf3856ad364e35~amd64~~1.0 /Quiet", "5046617")) problems.Add("windowsUpdate's package names match the wrong packages");
            if (Wua.Kind("Security Updates", 1, false, "") != "security" || Wua.Kind("Drivers", 2, true, "") != "driver" || Wua.Kind("Upgrades", 1, false, "") != "feature"
                || Wua.Kind("Updates", 1, true, "") != "optional" || Wua.Kind("Definition Updates", 1, false, "") != "definition" || Wua.Kind("Update Rollups", 1, false, "") != "quality") problems.Add("windowsUpdate's kinds are wrong");
            if (Wua.KbIn("2026-11 Cumulative Update for Windows 11 (KB5046617)") != "5046617" || Wua.KbIn("Realtek - MEDIA - 6.0.9739.1") != null) problems.Add("windowsUpdate reads KB numbers from titles wrong");
            Drivers.InUseNow Card(string id, string version) => new(new Drivers.Device(id, "A card", "Display", "oem1.inf", version, "2026-10-22", "NVIDIA"), [@"PCI\VEN_10DE&DEV_2783&SUBSYS_51741462", @"PCI\VEN_10DE&DEV_2783"]);
            var cards = new[] { Card("one", "32.0.15.6590"), Card("two", "32.0.15.6094") };
            if (Wua.Oldest(cards, @"pci\ven_10de&dev_2783")?.Id != "two" || Wua.Oldest(cards, @"PCI\VEN_10DE&DEV_9999") != null || Wua.Oldest(cards, "") != null) problems.Add("windowsUpdate finds the wrong device for an offered driver");
            if (Wua.Clip("a;b\nc") != "a b c") problems.Add("windowsUpdate's titles keep line breaks or semicolons");

            string pause = PauseLine();
            if (!Regex.IsMatch(pause, @"^(Not paused|Paused until \d{4}-\d{2}-\d{2} \d{2}:\d{2})\z")) problems.Add($"windowsUpdate read the pause as \"{pause}\"");
            // Windows Update's list, from what Windows already knows. A PC with the service turned off counts as a pass.
            try
            {
                var list = Task.Run(() => WindowsUpdates.ReadNow(false));
                if (Task.WaitAny([list], TimeSpan.FromMinutes(3)) >= 0)
                {
                    var l = list.GetAwaiter().GetResult();
                    if (l.Waiting.Any(u => !Regex.IsMatch(u.Id, @"^[0-9a-f-]{36}\z") || u.Title.Contains('\n'))) problems.Add("windowsUpdate's list has an update without an id or with a broken title");
                    if (l.Recent.Any(u => u.At <= 0)) problems.Add("windowsUpdate's history has an update without a date");
                }
            }
            catch (Exception e) when (e is RigException or TargetInvocationException or COMException or AggregateException) { }
        }
        catch (Exception e) { problems.Add($"windowsUpdate self-test hit a problem: {e.Message}"); }
        return problems;
    }
}
