// The one approval path for every step the helper runs by nonce: "step.check",
// "step.preview", "step.apply", "step.undo" and "command.read", and "step.drift",
// which only reads whether kept changes are still as Rig left them
// (packages/core/src/change.ts has the shapes). A step is a command
// (PowerShell) or a native op (NativeSteps.cs). The same four calls under
// "command." with `{ cmd }` still answer a Rig app from before native ops.
// The app, its web view and the server are all on the far side of the pipe,
// so nothing they send is trusted:
//
//   preview  checks the step (a command with PowerShell's own parser, a
//            native op with its own code), reads the current state as the
//            person, and stores the step and its verdict under a nonce that
//            works once and runs out after a few minutes.
//   apply    takes only the nonce. It works out the stored step's
//            fingerprint again and holds it to the one preview gave, checks
//            again, takes a snapshot, makes the change (a command's `run`
//            from a file only admins can change, a native op in a worker
//            with the person's own sign-in), compares the never-list places
//            before and after, and puts everything back on a hit or a failure.
//   undo     takes only the id of an applied change, and runs only what that
//            change's approval covered, with no more rights than it ran with,
//            between readings of the never-list places too. It leaves alone
//            what changed since unless told to put it back anyway, and checks
//            afterwards that each place really is as it was.
//
// A step that needs admin rights runs only after RigHelper.exe
// --approve-step marked its nonce, and that mode only works behind
// Windows' own permission prompt. Everything else runs with the person's own
// rights, so the pipe can't be used to get more than the person already has.
//
// What is stored lives in %ProgramData%\Rig\Commands, which only admins and
// the system can read or change. A helper without admin rights keeps its own
// store under the person's profile and can't run admin commands at all; a
// helper with admin rights never reads that one.

using System.Collections.Concurrent;
using System.Management;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

/// `Read` is a native op's state as preview read it, which apply holds the state to before it runs.
/// `Seen`: each touch's state as the card showed it, for a file the person could read; null where Rig didn't hold it to that.
public sealed record Pending(string Nonce, string Hash, HelperStep Step, Verdict Verdict, string Person, long ExpiresAt, long ApprovedAt, string? Read = null, JsonArray? Seen = null)
{
    public JsonObject ToJson() => new()
    {
        ["nonce"] = Nonce, ["hash"] = Hash, ["step"] = Step.ToJson(), ["verdict"] = Verdict.ToJson(),
        ["person"] = Person, ["expiresAt"] = ExpiresAt, ["approvedAt"] = ApprovedAt, ["read"] = Read, ["seen"] = Seen?.DeepClone(),
    };

    public static Pending? From(JsonNode? n)
    {
        if (n is not JsonObject o || HelperStep.Stored(o) is not HelperStep step || Verdict.From(o["verdict"]) is not Verdict verdict) return null;
        return new Pending(o["nonce"]?.ToString() ?? "", o["hash"]?.ToString() ?? "", step, verdict,
            o["person"]?.ToString() ?? "", (long)Json.Num(o["expiresAt"], 0), (long)Json.Num(o["approvedAt"], 0), o["read"]?.ToString(), o["seen"]?.DeepClone() as JsonArray);
    }
}

public sealed class CommandStore
{
    public const int MaxPending = 32, KeepRecordDays = 90;
    public static readonly Regex Id = new("^[0-9a-f]{32}$");
    static readonly SecurityIdentifier Admins = new(WellKnownSidType.BuiltinAdministratorsSid, null), LocalSystem = new(WellKnownSidType.LocalSystemSid, null);

    public string Root { get; }
    readonly bool secured;
    static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    public static string NewId() => Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();

    public static string AdminRoot => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Rig", "Commands");

    /// The store for this process: the admin-only one when it has admin rights, the person's own otherwise.
    public static CommandStore Open() => Native.IsAdmin()
        ? new CommandStore(AdminRoot, secured: true)
        : new CommandStore(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Rig", "Commands"), secured: false);

    public CommandStore(string root, bool secured)
    {
        Root = root;
        this.secured = secured;
        Setup();
    }

    void Setup()
    {
        if (secured) Secure(Root);
        foreach (string sub in new[] { "pending", "records", "work", "scripts" }) Directory.CreateDirectory(Path.Combine(Root, sub));
    }

    /// Makes `dir` a folder only admins and the system can read or change, under a parent no one else can add to.
    internal static void Secure(string dir)
    {
        // Under the "object creator" owner policy, what an admin makes is owned by the admin's own account, which the
        // store's owner check refuses. From here on this process and the programs it starts make everything owned by
        // Administrators, so the store is admins' own whatever the policy.
        Native.SetDefaultOwner(Admins);
        // ProgramData lets anyone make folders. The parent is always taken over and locked, so no one else can add or
        // swap anything beside the store; a store someone else made, or a link in its place, is replaced, so nothing
        // planted there is ever read.
        string parent = Path.GetDirectoryName(dir)!;
        if (Directory.Exists(parent) && File.GetAttributes(parent).HasFlag(FileAttributes.ReparsePoint)) Directory.Delete(parent);
        Directory.CreateDirectory(parent);
        Lock(parent, new SecurityIdentifier(WellKnownSidType.BuiltinUsersSid, null));
        if (Directory.Exists(dir) && File.GetAttributes(dir).HasFlag(FileAttributes.ReparsePoint)) Directory.Delete(dir);
        if (Directory.Exists(dir) && !OwnedByAdmins(dir)) Directory.Delete(dir, recursive: true);
        Directory.CreateDirectory(dir);
        Lock(dir, reader: null);
    }

    /// Whether only admins could have put anything in the store: it, the folders above it and every folder and file in it
    /// are owned by admins, the system or Windows' installer, and none is a link. Always true for the person's own store.
    public bool Sound() => !secured || AdminFile.TrustedTree(Root);

    /// Whether only admins could have put what is at this path in the store.
    public bool Trusted(string path) => !secured || AdminFile.Trusted(path);

    /// Empties the store and sets it up again. What it held, the records of past changes among them, is gone.
    public void Rebuild()
    {
        if (Directory.Exists(Root)) Directory.Delete(Root, recursive: true);
        Setup();
    }

    static bool OwnedByAdmins(string dir)
    {
        var owner = new DirectoryInfo(dir).GetAccessControl().GetOwner(typeof(SecurityIdentifier)) as SecurityIdentifier;
        return owner != null && (owner.Equals(Admins) || owner.Equals(LocalSystem));
    }

    /// Admins and the system own and control the folder and all in it; `reader` may read.
    static void Lock(string dir, SecurityIdentifier? reader)
    {
        var sec = new DirectorySecurity();
        sec.SetOwner(Admins);
        sec.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
        const InheritanceFlags all = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;
        sec.AddAccessRule(new FileSystemAccessRule(LocalSystem, FileSystemRights.FullControl, all, PropagationFlags.None, AccessControlType.Allow));
        sec.AddAccessRule(new FileSystemAccessRule(Admins, FileSystemRights.FullControl, all, PropagationFlags.None, AccessControlType.Allow));
        if (reader != null) sec.AddAccessRule(new FileSystemAccessRule(reader, FileSystemRights.ReadAndExecute, all, PropagationFlags.None, AccessControlType.Allow));
        new DirectoryInfo(dir).SetAccessControl(sec);
    }

    public string Work => Path.Combine(Root, "work");

    /// The folder every script starts in, emptied first. Only admins can put anything in it and anyone can open it, so a
    /// place named without its full path lands nowhere that matters, whoever the script runs as.
    public string Empty()
    {
        string dir = Path.Combine(Root, "empty");
        if (Directory.Exists(dir) && File.GetAttributes(dir).HasFlag(FileAttributes.ReparsePoint)) Directory.Delete(dir);
        if (Directory.Exists(dir) && Directory.EnumerateFileSystemEntries(dir).Any()) Directory.Delete(dir, recursive: true);
        Directory.CreateDirectory(dir);
        if (secured) Lock(dir, new SecurityIdentifier(WellKnownSidType.BuiltinUsersSid, null));
        return dir;
    }
    public string RecordDir(string id) => Path.Combine(Root, "records", id);

    /// Where scripts that run as the person are written: the person can read them and only admins can change them.
    public string PersonScripts(string sid)
    {
        string dir = Path.Combine(Root, "scripts", sid);
        Directory.CreateDirectory(dir);
        if (secured) Lock(dir, new SecurityIdentifier(sid));
        return dir;
    }

    static JsonNode? ReadJson(string file)
    {
        try { return JsonNode.Parse(File.ReadAllText(file)); } catch { return null; }
    }

    static void WriteJson(string file, JsonNode node)
    {
        File.WriteAllText(file + ".tmp", node.ToJsonString());
        File.Move(file + ".tmp", file, overwrite: true);
    }

    string PendingFile(string nonce) => Path.Combine(Root, "pending", nonce + ".json");

    public void Save(Pending p)
    {
        var old = new DirectoryInfo(Path.Combine(Root, "pending")).GetFiles().OrderByDescending(f => f.LastWriteTimeUtc).ToList();
        foreach (var f in old.Where((f, i) => i >= MaxPending - 1 || f.LastWriteTimeUtc < DateTime.UtcNow.AddMinutes(-2 * Commands.NonceMinutes)))
            try { f.Delete(); } catch { }
        WriteJson(PendingFile(p.Nonce), p.ToJson());
    }

    /// A stored step that hasn't run out, left in place.
    public Pending? Peek(string nonce) =>
        Id.IsMatch(nonce) && Pending.From(ReadJson(PendingFile(nonce))) is Pending p && p.Nonce == nonce && p.ExpiresAt > Now ? p : null;

    public void Approve(Pending p) => WriteJson(PendingFile(p.Nonce), (p with { ApprovedAt = Now }).ToJson());

    /// Takes a stored step out of the store, so its nonce works once. Null when it is unknown, used or too old.
    public Pending? Take(string nonce)
    {
        if (!Id.IsMatch(nonce)) return null;
        string file = PendingFile(nonce), mine = file + "." + NewId();
        try { File.Move(file, mine); } catch (IOException) { return null; }
        try { return Pending.From(ReadJson(mine)) is Pending p && p.Nonce == nonce && p.ExpiresAt > Now ? p : null; }
        finally { try { File.Delete(mine); } catch { } }
    }

    /// Counts one more tier 2 or 3 change today. False when today's limit is already reached.
    public bool CountToday(int cap)
    {
        string file = Path.Combine(Root, "cap.json"), today = DateTime.Now.ToString("yyyy-MM-dd");
        var o = ReadJson(file);
        int count = o?["day"]?.ToString() == today ? (int)Json.Num(o["count"], cap) : 0;
        if (count >= cap) return false;
        WriteJson(file, new JsonObject { ["day"] = today, ["count"] = count + 1 });
        return true;
    }

    public JsonObject? LastRestorePoint
    {
        get => ReadJson(Path.Combine(Root, "restore.json")) as JsonObject;
        set => WriteJson(Path.Combine(Root, "restore.json"), value!);
    }

    public string NewRecord(string id)
    {
        foreach (var d in new DirectoryInfo(Path.Combine(Root, "records")).GetDirectories().Where(d => d.CreationTimeUtc < DateTime.UtcNow.AddDays(-KeepRecordDays)))
            try { d.Delete(recursive: true); } catch { }
        return Directory.CreateDirectory(RecordDir(id)).FullName;
    }

    public void SaveRecord(string id, JsonObject record) => WriteJson(Path.Combine(RecordDir(id), "record.json"), record);

    /// Every record of an applied change that only admins could have written (Trusted), newest first.
    public IEnumerable<JsonObject> Records() =>
        new DirectoryInfo(Path.Combine(Root, "records")).EnumerateDirectories().Where(d => Id.IsMatch(d.Name))
            .Select(d => Path.Combine(d.FullName, "record.json")).Where(f => File.Exists(f) && Trusted(f))
            .Select(f => ReadJson(f) as JsonObject).OfType<JsonObject>()
            .OrderByDescending(r => Json.Num(r["at"], 0));
    public JsonObject? Record(string id) => Id.IsMatch(id) ? ReadJson(Path.Combine(RecordDir(id), "record.json")) as JsonObject : null;
    public void DropRecord(string id) { try { Directory.Delete(RecordDir(id), recursive: true); } catch { } }
}

/// Windows restore points, as a last resort the undo can name. Best effort: at most one a day, and never in the way.
static class RestorePoints
{
    const int WaitMs = 15_000;

    public static bool ProtectionOff()
    {
        using var k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore");
        return k?.GetValue("RPSessionInterval") is not int on || on == 0;
    }

    /// The restore point to name for a change made now: one from the last day, or a new one if Windows makes it in time.
    /// `fresh` asks Windows for a new one whatever the last day holds.
    public static JsonObject? Ensure(CommandStore store, bool fresh = false)
    {
        if (!Native.IsAdmin() || ProtectionOff()) return null;
        if (!fresh && store.LastRestorePoint is JsonObject last && DateTimeOffset.TryParse(last["at"]?.ToString(), out var at) && at > DateTimeOffset.UtcNow.AddDays(-1)) return last;
        var making = Task.Run(Create);
        if (!making.Wait(WaitMs) || making.Result is not JsonObject made) return null;
        store.LastRestorePoint = made;
        return made.DeepClone().AsObject();
    }

    static JsonObject? Create()
    {
        try
        {
            using var sr = new ManagementClass(@"\\.\root\default:SystemRestore");
            using var args = sr.GetMethodParameters("CreateRestorePoint");
            args["Description"] = "Rig: before a change";
            args["RestorePointType"] = 12;
            args["EventType"] = 100;
            using var done = sr.InvokeMethod("CreateRestorePoint", args, null);
            if (Convert.ToInt64(done["ReturnValue"]) != 0) return null;
            // Windows makes at most one a day by itself; whichever is newest is the one to go back to.
            using var all = new ManagementObjectSearcher(@"root\default", "SELECT SequenceNumber, Description, CreationTime FROM SystemRestore");
            var newest = all.Get().Cast<ManagementBaseObject>().OrderByDescending(p => Convert.ToInt64(p["SequenceNumber"])).FirstOrDefault();
            if (newest == null) return null;
            var made = ManagementDateTimeConverter.ToDateTime(newest["CreationTime"].ToString()).ToUniversalTime();
            return new JsonObject { ["seq"] = Convert.ToInt64(newest["SequenceNumber"]), ["name"] = newest["Description"]?.ToString() ?? "", ["at"] = made.ToString("yyyy-MM-ddTHH:mm:ssZ") };
        }
        catch { return null; }
    }
}

public sealed class Commands(CommandStore store, int? appPid, bool restorePoints = true)
{
    public const int NonceMinutes = 10, DailyCap = 12;
    public const int Expired = 10, Changed = 11, PromptLowered = 12;
    public const int ParseTimeoutMs = 30_000, ReadTimeoutMs = 20_000, RunTimeoutMs = 120_000;

    /// What preview gave out in this run of the helper: each nonce and the fingerprint of the step it stands for. A nonce
    /// apply hasn't seen given out here is unknown, whatever the store holds.
    static readonly ConcurrentDictionary<string, string> Issued = new();

    /// The self-test's way to run more than the checked script, to show that what the check can't see is still caught.
    /// Only code in this process can set it; nothing that comes over the pipe reaches it.
    internal string? TestOnlyExtra { get; set; }

    /// The self-test's way to treat a step as an install whose installer may change these never-list places, since it
    /// installs nothing itself. Only code in this process can set it.
    internal IReadOnlySet<string>? TestOnlyExpects { get; set; }

    /// The self-test's way to stand in for a Rig app started with "Run as administrator", or, set false, for one started
    /// normally: with admin rights the self-test is itself the app, and so is elevated.
    internal bool? TestOnlyElevatedApp { get; set; }

    /// The self-test's way to reach the native op only it uses. Only code in this process can set it.
    internal bool TestOnlyNativeOps { get; set; }

    /// The self-test's stand-in for User Account Control's values, by name (null: not set, -1: not a number). Only code in
    /// this process can set it.
    internal static Func<string, int?>? TestOnlyUac { get; set; }

    /// Whether User Account Control is turned down so far that Windows' prompt no longer shows the person said yes: off
    /// (EnableLUA 0), admin rights without asking (ConsentPromptBehaviorAdmin 0), the prompt on the ordinary desktop, where
    /// other programs can answer it (PromptOnSecureDesktop 0), or UIAccess apps allowed to move it there (EnableUIADesktopToggle 1).
    /// A value that isn't set counts as Windows' documented default (ConsentPromptBehaviorAdmin 5, PromptOnSecureDesktop 1,
    /// EnableUIADesktopToggle 0), except EnableLUA: Windows writes it on every install, so a missing one means it was removed,
    /// and counts as turned down. A value Rig can't read counts as turned down too.
    public static bool UacLowered()
    {
        int? Read(string name)
        {
            if (TestOnlyUac != null) return TestOnlyUac(name);
            using var k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System");
            object? v = k?.GetValue(name);
            return v == null ? null : v is int i ? i : -1;
        }
        try
        {
            int? lua = Read("EnableLUA"), consent = Read("ConsentPromptBehaviorAdmin"), secure = Read("PromptOnSecureDesktop"), toggle = Read("EnableUIADesktopToggle");
            return lua is null or 0 or -1 || consent is 0 or -1 || secure is 0 or -1 || toggle is not (null or 0);
        }
        catch { return true; }
    }

    public const string AppElevated = "Rig is running as administrator, so it can't keep changes to what you approved. Open Rig normally and ask again.";
    public const string StoreRebuilt = "Rig found something in its own store of changes that it didn't put there, so it cleared the store and nothing ran. Ask again.";
    public const string UnknownOp = "Rig's helper doesn't make this kind of change. Update Rig, then ask again.";
    /// What a native op that stopped without its way back is reported as: it may have changed what it changes.
    public static string MayHaveChanged(string now)
    {
        string n = now.Trim(), reads = n.Length == 0 ? "nothing Rig could read" : $"\"{(n.Length <= 200 ? n : n[..200] + "…")}\"";
        return $"This may still be changed: Rig's worker stopped before it said how to put it back. It reads {reads} now";
    }
    public const string AppElevatedUndo = "Rig is running as administrator, so it can't keep the undo to what you approved. Open Rig normally and undo again.";

    static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s : null;
    static JsonObject Refused(Verdict v) => new() { ["outcome"] = "refused", ["verdict"] = v.ToJson() };
    static JsonObject Refused(string words) => Refused(Verdict.Refuse(words));

    public JsonNode Handle(string method, JsonNode? p)
    {
        switch (method)
        {
            case "step.check" or "command.check": { var step = HelperStep.Sent(method, p, out string? problem); return new JsonObject { ["verdict"] = Check(step, problem).Verdict.ToJson() }; }
            case "step.preview" or "command.preview": { var step = HelperStep.Sent(method, p, out string? problem); return Preview(step, problem); }
            case "step.apply" or "command.apply": lock (Gate) return Apply(Str(p?["nonce"]) ?? "");
            case "step.undo" or "command.undo": lock (Gate) return Undo(Str(p?["id"]) ?? "", p?["force"]?.GetValueKind() == System.Text.Json.JsonValueKind.True);
            case "step.keep": lock (Gate) return Keep(Str(p?["id"]) ?? "");
            case "step.displays": return WorkerJson("displays");
            case "step.input": return WorkerJson("input");
            case "command.read": return ReadOnly(Str(p?["script"]) ?? "");
            case "read.admin.preview": return AdminReadPreview(Str(p?["script"]) ?? "");
            case "read.admin.run": return AdminReadRun(Str(p?["nonce"]) ?? "");
            case "firmware.after": return AfterRestart.Report(store);
            case "safeMode.state": return SafeModeStep.State();
            case "step.drift": return Drift(p?["ids"]);
            case "step.folders": return Folders();
            case "step.appUpdates": return WorkerText("appUpdates", 150_000);
            case "step.devSetup":
            {
                var o = WorkerText("devSetup", 120_000);
                DevSetup.HelperRead(o);
                return o;
            }
            case "step.checkup": { using var person = Person.Find(appPid); return Checkup.Read(person.Sid); }
            case "step.crashes": return Minidump.ReadAll();
            case "step.space": return WorkerJson(new JsonObject { ["kind"] = "space", ["path"] = Str(p?["path"]) });
            case "step.dupes": return WorkerJson(new JsonObject { ["kind"] = "dupes" });
            case "step.power": return Power.Read();
            case "screen.look":
                return ScreenStep.LookFor(p, TestOnlyNativeOps, op =>
                {
                    using var person = Person.Find(appPid);
                    return NativeWorker.Ask(person, store, "look", new NativeOpStep(ScreenStep.OpName, op), null, TestOnlyNativeOps);
                });
            case "screen.classify": return ScreenAct.Classify(p, TestOnlyNativeOps, appPid, Worker);
            case "screen.act": return ScreenAct.Act(p, TestOnlyNativeOps, appPid, Worker);
            case "screen.windows": return ScreenSee.Windows(p, TestOnlyNativeOps, appPid, Looker);
            case "screen.shot": return ScreenSee.Shot(p, TestOnlyNativeOps, appPid, Looker);
            case "screen.tree": return ScreenSee.Tree(p, TestOnlyNativeOps, appPid, Looker);
            case "screen.open": return ScreenSee.Open(p, TestOnlyNativeOps, appPid, Looker);
            default: throw new RigException($"Rig's helper doesn't know \"{method}\".");
        }
    }

    // ----- Check -----

    /// Has a worker with the person's own sign-in do one part of a checked screen action (ScreenAct.cs).
    NativeWorker.Answer Worker(string verb, JsonObject op)
    {
        using var person = Person.Find(appPid);
        return NativeWorker.Ask(person, store, verb, new NativeOpStep(ScreenStep.OpName, op), null, TestOnlyNativeOps, ScreenActTimeoutMs);
    }
    const int ScreenActTimeoutMs = 30_000;

    /// Like Worker, for a look whose answer is too big for the worker's printed answer (a picture, a tree): the worker
    /// writes it to a file in the person's own folder of Rig's, which the helper reads and deletes.
    (NativeWorker.Answer Said, byte[]? File) Looker(string verb, JsonObject op)
    {
        using var person = Person.Find(appPid);
        string file = Path.Combine(store.PersonScripts(person.Sid), CommandStore.NewId() + ".out");
        op["out"] = file;
        try
        {
            var said = NativeWorker.Ask(person, store, verb, new NativeOpStep(ScreenStep.OpName, op), null, TestOnlyNativeOps, ScreenActTimeoutMs);
            byte[]? got = null;
            try { if (new FileInfo(file) is { Exists: true, Length: <= ScreenSee.MaxFile }) got = File.ReadAllBytes(file); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            return (said, got);
        }
        finally { try { File.Delete(file); } catch { } }
    }

    /// Runs the fixed parse script over these scripts, with this process's rights and nothing of the person's on its path.
    public IReadOnlyList<JsonNode?> Parse(IReadOnlyList<string> scripts)
    {
        string name = CommandStore.NewId();
        string script = Path.Combine(store.Work, "parse.ps1"), input = Path.Combine(store.Work, name + ".in"), output = Path.Combine(store.Work, name + ".out");
        try
        {
            PowerShellHost.Write(script, CommandCheck.Resource("Rig.Commands.CommandAst.ps1"), stopOnError: false);
            File.WriteAllLines(input, scripts.Select(s => Convert.ToBase64String(Encoding.UTF8.GetBytes(s))));
            if (!store.Trusted(script) || !store.Trusted(input)) throw new RigException("Rig's own folder has something in it that Rig didn't put there");
            var ran = PowerShellHost.RunHere(PowerShellHost.Args(script, input, output), ParseTimeoutMs, store.Empty(), store.Work);
            if (!File.Exists(output)) throw new RigException($"PowerShell's parser didn't answer ({(ran.TimedOut ? "it took too long" : ran.Printed.Split('\n')[0].Trim())})");
            return (JsonNode.Parse(File.ReadAllText(output))?["scripts"] as JsonArray ?? []).ToList();
        }
        finally
        {
            try { File.Delete(input); File.Delete(output); } catch { }
        }
    }

    public (Verdict Verdict, List<Write> Writes) Check(Command? cmd, string? problem = null)
    {
        try { return CommandCheck.CheckStep(cmd, problem, Parse); }
        catch (Exception e) { return (Verdict.Refuse($"{CommandCheck.Words("unreadable")}: {e.Message.TrimEnd('.')}."), []); }
    }

    /// A step's verdict, the step as Rig keeps it (null when refused), what its change writes to and the places it says it
    /// changes. A native op's check may rewrite the op, so what is stored, fingerprinted and run is `Step`, not what was sent.
    /// `Held` and `Expect` are a native op's own (NativeCheck).
    public sealed record Checked(Verdict Verdict, HelperStep? Step, List<Write> Writes, IReadOnlyList<Touch> Touches, JsonObject? Held = null, string? Expect = null, IReadOnlyList<string>? MayChange = null);

    /// `held`: what an applied native op's check held when it ran, for the check before its undo.
    public Checked Check(HelperStep? step, string? problem = null, JsonObject? held = null)
    {
        static Checked No(Verdict v) => new(v, null, [], []);
        switch (step)
        {
            case CommandStep c:
                var (verdict, writes) = Check(c.Cmd);
                // A program that runs only as the person never shares a step with one that needs admin rights (checkCommand in change.ts).
                if (verdict.Allowed && verdict.Admin && RunRules.AsPerson(verdict.Commands)) return No(Verdict.Refuse($"{CommandCheck.Words("as-person")}.", "refused", verdict.Commands));
                return verdict.Allowed ? new Checked(verdict, c, writes, c.Cmd.Touches) : No(verdict);
            case NativeOpStep n:
                if (NativeSteps.Find(n.Name, TestOnlyNativeOps) is not INativeStep op) return No(Verdict.Refuse(UnknownOp));
                NativeCheck found;
                try { found = held == null ? op.CheckFor(n.Op, store, PersonSid) : op.Recheck(n.Op, held); }
                catch (RigException e) { return No(Verdict.Refuse(e.Message)); }
                // The op's own never list goes first, so the card says why in that kind's own words (checkStep in change.ts).
                if (found.Never != null) return No(Verdict.Refuse($"{found.Never}.", "never"));
                foreach (var t in found.Touches)
                    if (CommandCheck.OnNeverList(t.RuleText, "run") is string never) return No(Verdict.Refuse($"{never}.", "never"));
                int tier = Math.Clamp(found.Tier, 1, 3);
                var reasons = found.Reasons.ToList();
                if (found.Touches.Select(t => CommandCheck.LowersProtection(t.RuleText)).FirstOrDefault(x => x != null) is string lowers)
                {
                    tier = 3;
                    reasons.Add($"{lowers}.");
                }
                // A native op is made by the worker with the person's own rights, unless Windows allows it only with admin rights.
                return new Checked(new Verdict(true, tier, op.Admin, "", "", [], reasons), new NativeOpStep(n.Name, found.Op), [], found.Touches, found.Held, found.Expect, found.MayChange);
            default:
                return No(Verdict.Refuse(problem ?? "This change request is missing a part."));
        }
    }

    /// Why an admin command can't run for this person, or null. With admin rights it runs as the account that answered
    /// Windows' prompt, and that account's own settings aren't the person's when someone else typed an admin's password.
    public static string? OtherAccount(bool admin, string helperSid, string personSid, Command cmd, IEnumerable<Write> writes)
    {
        if (!admin || string.Equals(helperSid, personSid, StringComparison.OrdinalIgnoreCase)) return null;
        bool mine = cmd.Touches.Any(t => t.Kind == "registry" && t.Text.StartsWith(@"HKCU\", StringComparison.OrdinalIgnoreCase))
            || writes.Any(w => w.Places.Any(p => p.StartsWith("hkcu", StringComparison.Ordinal)))
            || CommandCheck.NamesCurrentUser($"{cmd.Read}\n{cmd.Run}\n{cmd.Undo}");
        return mine ? "This needs admin rights, and the account that answered Windows' prompt isn't yours, so it would change that account's own settings instead of yours. Nothing ran. Split it: the part under HKCU doesn't need admin rights." : null;
    }

    // ----- Reads -----

    /// `winget`: the path the helper found for it, when the script uses it. winget may fetch its catalog first, so it gets longer.
    string Read(Person person, string script, string? winget = null) => Read(person, script, winget, out _);

    string Read(Person person, string script, string? winget, out bool timedOut)
    {
        string file = Path.Combine(store.PersonScripts(person.Sid), CommandStore.NewId() + ".ps1");
        int limit = winget == null ? ReadTimeoutMs : RunTimeoutMs;
        try
        {
            PowerShellHost.Write(file, script, stopOnError: false, winget);
            var ran = person.Run(file, limit, store.Empty());
            timedOut = ran.TimedOut;
            return ran.TimedOut ? $"The read didn't finish in {limit / 1000} seconds, so Rig stopped it." : ran.Printed;
        }
        finally { try { File.Delete(file); } catch { } }
    }

    /// What a read printed without the spinners and progress bars winget draws, so two reads of the same state are the same.
    internal static string Settled(string printed) => string.Join("\n", printed.Replace("\r\n", "\n").Split('\n')
        .Select(line => line.Split('\r', '\b').Select(x => x.Trim()).LastOrDefault(x => x.Length > 0) ?? "")
        .Where(line => line.Trim('-', '\\', '|', '/', ' ').Length > 0 && line.IndexOfAny(['\u2588', '\u2592']) < 0));

    /// winget's real path for a step whose scripts use it, found by the helper itself and never taken from the step; null when
    /// they don't use it. `problem` says why it can't run: winget isn't there, or the app runs as administrator.
    string? WingetFor(Person person, IEnumerable<FoundCommand> found, out string? problem)
    {
        problem = null;
        if (!Winget.Uses(found)) return null;
        if (TestOnlyElevatedApp ?? person.Elevated) { problem = Winget.Elevated; return null; }
        string? path = Winget.Find(person);
        if (path == null) problem = Winget.Missing;
        return path;
    }

    static string Took(int ms) => ms > RunTimeoutMs && ms % 60_000 == 0 ? $"{ms / 60_000} minutes" : $"{ms / 1000} seconds";

    /// A read's verdict: it must check as a read with PowerShell's own parser.
    Verdict ReadVerdict(string script)
    {
        try
        {
            var parsed = CommandCheck.Precheck(script) == null ? Parse([script]) : [];
            return CommandCheck.CheckScript(script, "read", parsed.Count > 0 ? parsed[0] : null);
        }
        catch (Exception e) { return Verdict.Refuse($"{CommandCheck.Words("unreadable")}: {e.Message.TrimEnd('.')}."); }
    }

    public const string AdminReadNotNeeded = "This read doesn't need admin rights, so Rig reads it as you.";
    public const string AdminReadWinget = "winget runs only as you, so Rig won't read it with admin rights. Read winget on its own.";
    public const string AdminReadNoRights = "Rig's helper is running without admin rights, so it can't look with them. Restart Rig and choose Yes when Windows asks, then try again.";

    /// read.admin.preview: a read Windows answers fully only with admin rights (adminRead.ts). It must check as a tier 0
    /// read that uses a command whose row says admin. It is held under a nonce, like a change, for Windows' prompt to
    /// approve by its fingerprint (--approve-step); nothing runs here.
    JsonObject AdminReadPreview(string script)
    {
        var verdict = ReadVerdict(script);
        if (!verdict.Allowed || verdict.Tier != 0) return new JsonObject { ["verdict"] = (verdict.Allowed ? Verdict.Refuse($"{CommandCheck.Words("not-read")}.", "notRead", verdict.Commands) : verdict).ToJson() };
        if (CommandCheck.ReadNeedsAdmin(verdict).Count == 0) return new JsonObject { ["verdict"] = Verdict.Refuse(AdminReadNotNeeded, "refused", verdict.Commands).ToJson() };
        // winget is never run with the helper's rights.
        if (Winget.Uses(verdict.Commands)) return new JsonObject { ["verdict"] = Verdict.Refuse(AdminReadWinget, "refused", verdict.Commands).ToJson() };
        if (!Native.IsAdmin()) return new JsonObject { ["verdict"] = Verdict.Refuse(AdminReadNoRights, "refused", verdict.Commands).ToJson() };
        using var person = Person.Find(appPid);
        var step = new ReadStep(script);
        var pending = new Pending(CommandStore.NewId(), step.Hash(), step, verdict, person.Sid, DateTimeOffset.UtcNow.AddMinutes(NonceMinutes).ToUnixTimeMilliseconds(), 0);
        store.Save(pending);
        Issued[pending.Nonce] = pending.Hash;
        return new JsonObject { ["nonce"] = pending.Nonce, ["hash"] = pending.Hash, ["expiresAt"] = DateTimeOffset.FromUnixTimeMilliseconds(pending.ExpiresAt).ToString("yyyy-MM-ddTHH:mm:ss.fffZ") };
    }

    /// read.admin.run: the read a nonce holds, once Windows' prompt approved it, checked again and run once with the
    /// helper's rights. It changes nothing, so it keeps no record and no undo.
    JsonObject AdminReadRun(string nonce)
    {
        var expired = new JsonObject { ["outcome"] = "expired" };
        if (!Issued.TryGetValue(nonce, out string? issued) || store.Peek(nonce) is not Pending { Step: ReadStep } waiting) return expired;
        using var person = Person.Find(appPid);
        if (person.Sid != waiting.Person) return expired;
        if (!Native.IsAdmin()) return Refused(AdminReadNoRights);
        // Windows' prompt wasn't answered with Yes: nothing ran, and the card can ask again until the nonce runs out.
        if (waiting.ApprovedAt == 0) return new JsonObject { ["outcome"] = "declined" };
        if (store.Take(nonce) is not Pending { Step: ReadStep read } pending) return expired;
        Issued.TryRemove(nonce, out _);
        if (read.Hash() != pending.Hash || pending.Hash != issued) return Refused("The read Rig stored isn't the one you approved, so it didn't run. Ask again.");
        var verdict = ReadVerdict(read.Script);
        if (!verdict.Allowed || verdict.Tier != 0 || CommandCheck.ReadNeedsAdmin(verdict).Count == 0 || Winget.Uses(verdict.Commands))
            return Refused("Rig's check of this read came out differently than when you approved it, so it didn't run. Ask again.");
        string dir = Path.Combine(store.Root, "reads");
        Directory.CreateDirectory(dir);
        string file = Path.Combine(dir, CommandStore.NewId() + ".ps1");
        try
        {
            PowerShellHost.Write(file, read.Script, stopOnError: false);
            var ran = PowerShellHost.RunHere(PowerShellHost.Args(file), ReadTimeoutMs, store.Empty(), store.Work);
            return new JsonObject { ["printed"] = ran.TimedOut ? $"The read didn't finish in {ReadTimeoutMs / 1000} seconds, so Rig stopped it." : ran.Printed };
        }
        finally { try { File.Delete(file); } catch { } }
    }

    /// command.read: a read on its own, which must check as a read, run as the person.
    JsonObject ReadOnly(string script)
    {
        var verdict = ReadVerdict(script);
        if (!verdict.Allowed || verdict.Tier != 0 || verdict.Admin) return new JsonObject { ["verdict"] = (verdict.Allowed ? Verdict.Refuse($"{CommandCheck.Words("not-read")}.", "notRead", verdict.Commands) : verdict).ToJson() };
        using var person = Person.Find(appPid);
        string? winget = WingetFor(person, verdict.Commands, out string? noWinget);
        if (noWinget != null) return new JsonObject { ["verdict"] = Verdict.Refuse(noWinget, "refused", verdict.Commands).ToJson() };
        return new JsonObject { ["printed"] = Read(person, script, winget) };
    }

    /// A read the worker makes as the person, such as the gpu read: the JSON text it answers, read as outside data.
    public string WorkerRead(JsonObject read)
    {
        using var person = Person.Find(appPid);
        var said = NativeWorker.Read(person, store, read, TestOnlyNativeOps);
        return said.Ok ? said.Result["text"]?.ToString() ?? "" : throw new RigException(said.Error);
    }

    NativeWorker.Answer Ask(Person person, string verb, NativeOpStep step, JsonObject? held, JsonObject? back = null)
    {
        var op = NativeSteps.Find(step.Name, TestOnlyNativeOps);
        if (op is { Admin: true }) return NativeWorker.Here(op, verb, step.Op, held, back);
        // An op that copies a lot (a folder move) gets its own time to apply or undo, and one that reads a slow network
        // (a download) its own time to preview or verify; every other part gets the usual.
        int timeout = op == null ? NativeWorker.TimeoutMs
            : Math.Max(NativeWorker.TimeoutMs, verb is "apply" or "undo" ? op.TimeoutMs : op.CheckTimeoutMs);
        return NativeWorker.Ask(person, store, verb, step, back, TestOnlyNativeOps, timeout, held);
    }

    /// Where the person's known folders are and how big, read by a worker as the person (KnownFolders.Read).
    JsonNode Folders()
    {
        using var person = Person.Find(appPid);
        var said = NativeWorker.Read(person, store, new JsonObject { ["kind"] = "folders" }, TestOnlyNativeOps);
        if (!said.Ok) throw new RigException(said.Error);
        return JsonNode.Parse(said.Result["text"]?.ToString() ?? "{}") ?? new JsonObject();
    }

    /// A read the worker makes as the person and answers as JSON text: the apps with updates, or WSL and the PATH.
    JsonObject WorkerText(string kind, int timeoutMs)
    {
        using var person = Person.Find(appPid);
        var said = NativeWorker.Read(person, store, new JsonObject { ["kind"] = kind }, TestOnlyNativeOps, timeoutMs);
        if (!said.Ok) throw new RigException(said.Error);
        return JsonNode.Parse(said.Result["text"]?.ToString() ?? "{}") as JsonObject ?? [];
    }

    /// The account the Rig app runs as, for an op that acts for that account alone. In the self-test, with no app, this one's.
    string PersonSid()
    {
        try { using var person = Person.Find(appPid); return person.Sid; }
        catch (RigException) when (TestOnlyNativeOps) { return Person.Mine(); }
    }

    /// A read the worker makes as the person and answers as JSON: the screens (Screens.Read) or the keyboard and mouse settings (InputSettings.Read).
    JsonNode WorkerJson(string kind)
    {
        using var person = Person.Find(appPid);
        var said = NativeWorker.Read(person, store, new JsonObject { ["kind"] = kind }, TestOnlyNativeOps);
        if (!said.Ok) throw new RigException(said.Error);
        return JsonNode.Parse(said.Result["text"]?.ToString() ?? "{}") ?? new JsonObject();
    }

    // ----- Keep or go back, after a screen change -----

    /// How long the app's card waits for Keep (screens.ts KEEP_SECONDS), and how much longer the helper waits before it puts
    /// the change back itself, for when the app doesn't answer: hung, closed, or on a screen nobody can see.
    public const int KeepSeconds = 15, KeepGraceSeconds = 10;

    /// Apply, Undo and Keep run one at a time, also when a guard runs out on its own timer.
    static readonly object Gate = new();
    /// Each screen change waiting for Keep, by its record id.
    static readonly ConcurrentDictionary<string, Timer> Waiting = new();
    /// What each screen change the helper put back by itself came to, by its record id, for the app's next undo or keep.
    static readonly ConcurrentDictionary<string, JsonObject> Reverted = new();

    void Guard(string id)
    {
        var timer = new Timer(_ =>
        {
            lock (Gate)
            {
                if (!Waiting.TryRemove(id, out var t)) return;
                t.Dispose();
                var back = Undo(id, force: false);
                Reverted[id] = back;
            }
        }, null, (KeepSeconds + KeepGraceSeconds) * 1000, Timeout.Infinite);
        Waiting[id] = timer;
    }

    JsonObject Keep(string id)
    {
        if (Waiting.TryRemove(id, out var t)) { t.Dispose(); return new JsonObject { ["outcome"] = "kept" }; }
        return new JsonObject { ["outcome"] = Reverted.ContainsKey(id) ? "reverted" : "unknown" };
    }

    /// A read the worker makes as the person and answers as JSON: a folder's biggest children, duplicates (Space.cs).
    JsonNode WorkerJson(JsonObject read)
    {
        using var person = Person.Find(appPid);
        var said = NativeWorker.Read(person, store, read, TestOnlyNativeOps);
        if (!said.Ok) throw new RigException(said.Error);
        return JsonNode.Parse(said.Result["text"]?.ToString() ?? "{}") ?? new JsonObject();
    }

    static string Moved(string now, string expect) =>
        $"What this changes has moved since Rig looked: it reads \"{now}\" now, not \"{expect}\". Nothing ran. Look again.";

    /// The state a step changes, read as the person: what a command's read script prints, or a native op's own line.
    /// `Problem` says why a native op's state couldn't be read; a read script's trouble is in what it printed.
    (string Text, string? Problem) Look(Person person, HelperStep step, JsonObject? held, string? winget = null)
    {
        if (step is CommandStep c) return (Read(person, c.Cmd.Read, winget), null);
        var said = Ask(person, "preview", (NativeOpStep)step, held);
        return said.Ok ? (said.Result["now"]?.ToString() ?? "", null) : ("", said.Error);
    }

    // ----- Preview -----

    JsonObject Preview(HelperStep? sent, string? problem)
    {
        var check = Check(sent, problem);
        var verdict = check.Verdict;
        if (check.Step is not HelperStep step) return Refused(verdict);
        using var person = Person.Find(appPid);
        string? winget = WingetFor(person, verdict.Commands, out string? noWinget);
        if (noWinget != null) return Refused(noWinget);
        // What no rule can know: the disk Windows runs from, and which accounts are administrators.
        if (Guards.Check(verdict.Commands, person.Sid) is string unsafeHere) return Refused(unsafeHere);
        // A PC a work or school manages gets its policies from them: said here, before anything is approved.
        if (Managed.Check(check.Writes) is string managed) return Refused(managed);
        // Nothing is approved yet, so everything here is read with the person's rights.
        var states = new TouchStates(person, admin: false);
        var touches = new JsonArray();
        var seen = new JsonArray();
        foreach (var t in check.Touches)
        {
            string? value;
            JsonNode? state = null;
            try { state = states.Read(t); value = TouchStates.Show(t, state); } catch (RigException e) { value = $"Rig couldn't read this as you: {e.Message}."; }
            touches.Add(new JsonObject { ["touch"] = t.ToJson(), ["value"] = value });
            seen.Add(t.Kind == "file" ? state?.DeepClone() : null);
        }
        // Turning System Protection on is the one change whose card needn't say there's no restore point yet.
        if (verdict.Tier >= 2 && RestorePoints.ProtectionOff() && step is not NativeOpStep { Name: RestorePointStep.OpName })
            verdict = verdict with { Reasons = [.. verdict.Reasons, "Windows' System Protection is off on this PC, so there will be no restore point to fall back on."] };
        var (read, unread) = Look(person, step, check.Held, winget);
        var pending = new Pending(CommandStore.NewId(), step.Hash(), step, verdict, person.Sid, DateTimeOffset.UtcNow.AddMinutes(NonceMinutes).ToUnixTimeMilliseconds(), 0, step is NativeOpStep ? read : null, seen);
        if (unread != null) return Refused($"Rig couldn't read what this would change, so there is nothing to approve. {unread}");
        if (check.Expect != null && read != check.Expect) return Refused(Moved(read, check.Expect));
        store.Save(pending);
        Issued[pending.Nonce] = pending.Hash;
        return new JsonObject
        {
            ["outcome"] = "ready", ["nonce"] = pending.Nonce, ["expiresAt"] = DateTimeOffset.FromUnixTimeMilliseconds(pending.ExpiresAt).ToString("yyyy-MM-ddTHH:mm:ss.fffZ"),
            ["verdict"] = verdict.ToJson(), ["read"] = read, ["touches"] = touches, ["hash"] = pending.Hash,
        };
    }

    /// RigHelper.exe --approve-step <file> --hash <h>: started behind Windows' permission prompt when the person approves
    /// a step that needs admin rights. The file holds {nonce, owner}; the step itself is the one preview stored, and
    /// --hash is its fingerprint as the app showed it. Answers with its exit code only, so it writes nothing where the caller says.
    /// Refuses while User Account Control is turned down (UacLowered).
    public static int ApproveFromFile(string file, string? hash, CommandStore? store = null)
    {
        try
        {
            if (!Native.IsAdmin()) return RecorderSetup.NotAdmin;
            // Rig's approval of an admin change is Windows' own prompt; with it turned down, a Yes there proves nothing.
            if (UacLowered()) return PromptLowered;
            var req = JsonNode.Parse(File.ReadAllText(file)) as JsonObject;
            if ((store ?? CommandStore.Open()) is not CommandStore s || s.Peek(Str(req?["nonce"]) ?? "") is not Pending pending) return Expired;
            if (pending.Person != Str(req?["owner"]) || string.IsNullOrEmpty(hash) || !string.Equals(pending.Hash, hash, StringComparison.OrdinalIgnoreCase)
                || !string.Equals(pending.Step.Hash(), hash, StringComparison.OrdinalIgnoreCase)) return Changed;
            s.Approve(pending);
            return RecorderSetup.Ok;
        }
        catch { return RecorderSetup.Failed; }
    }

    // ----- Apply -----

    static string NextMidnight() => new DateTimeOffset(DateTime.Today.AddDays(1)).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ");

    /// What making or unmaking a step came to. `Back` is what a native op's Undo needs. `Stopped`: the person pressed Stop.
    sealed record Made(bool Ok, bool TimedOut, string Printed, string? Error, JsonObject? Back = null, bool Stopped = false);

    Made Make(Person person, bool admin, string dir, string id, HelperStep step, JsonObject? held, int timeoutMs = RunTimeoutMs, string? winget = null)
    {
        if (step is CommandStep c)
        {
            var ran = RunScript(person, admin, dir, id + "-run.ps1", TestOnlyExtra == null ? c.Cmd.Run : $"{c.Cmd.Run}\r\n{TestOnlyExtra}", stopOnError: true, timeoutMs, winget);
            string? error = ran.TimedOut ? $"The change didn't finish in {Took(timeoutMs)}, so Rig stopped it." : !ran.Ok ? $"The change stopped with an error (exit code {ran.Exit})." : null;
            return new Made(ran.Ok, ran.TimedOut, ran.Printed, error);
        }
        var said = Ask(person, "apply", (NativeOpStep)step, held);
        // A native op's own words on how it went, like an installer's exit code, go out as what it printed.
        string says = said.Result["back"]?["says"] is JsonValue v && v.TryGetValue(out string? text) ? text : "";
        return new Made(said.Ok, said.TimedOut, says, said.Ok ? null : $"The change didn't go through. {said.Error}", said.Result["back"] as JsonObject, said.Stopped);
    }

    JsonObject Apply(string nonce)
    {
        var expired = new JsonObject { ["outcome"] = "expired" };
        // A read held for admin rights is never a change: only read.admin.run takes its nonce.
        if (!Issued.TryGetValue(nonce, out string? issued) || store.Peek(nonce) is not Pending waiting || waiting.Step is ReadStep) return expired;
        using var person = Person.Find(appPid);
        if (person.Sid != waiting.Person) return expired;
        if (TestOnlyElevatedApp ?? person.Elevated) return Refused(AppElevated);
        if (!store.Sound())
        {
            store.Rebuild();
            Issued.TryRemove(nonce, out _);
            return Refused(StoreRebuilt);
        }
        // Windows' prompt wasn't answered with Yes: nothing ran, and the same card can ask again until it runs out.
        if (waiting.Verdict.Admin && Native.IsAdmin() && waiting.ApprovedAt == 0) return new JsonObject { ["outcome"] = "declined" };
        if (store.Take(nonce) is not Pending pending) return expired;
        Issued.TryRemove(nonce, out _);
        if (pending.Step.Hash() != pending.Hash || pending.Hash != issued)
            return Refused("The change Rig stored isn't the one you looked at, so nothing ran. Look at it again.");
        var check = Check(pending.Step);
        var verdict = check.Verdict;
        if (check.Step is not HelperStep step) return Refused(verdict);
        if (step.Hash() != pending.Hash || verdict.Tier != pending.Verdict.Tier || verdict.Admin != pending.Verdict.Admin)
            return Refused("Rig's check of this change came out differently than when you looked at it, so nothing ran. Look at it again.");
        string? winget = WingetFor(person, verdict.Commands, out string? noWinget);
        if (noWinget != null) return Refused(noWinget);
        // Checked again now: a disk, an account or a program's file may have changed since the card was shown.
        if (Guards.Check(verdict.Commands, person.Sid, running: true) is string unsafeHere) return Refused(unsafeHere);
        if (Managed.Check(check.Writes) is string managed) return Refused(managed);
        if (verdict.Admin)
        {
            if (!Native.IsAdmin()) return Refused("This needs admin rights, and Rig's helper is running without them. Restart Rig and choose Yes when Windows asks, then try again. Nothing ran.");
            if (pending.ApprovedAt == 0) return new JsonObject { ["outcome"] = "declined" };
            if (step is CommandStep c && OtherAccount(true, Person.Mine(), person.Sid, c.Cmd, check.Writes) is string other) return Refused(other);
        }

        // The card showed a native op's state as preview read it: what was approved is that change to that state.
        if (step is NativeOpStep && pending.Read != null && check.Expect == null)
        {
            var (seen, notSeen) = Look(person, step, check.Held);
            if (notSeen != null) return Refused($"Rig couldn't read what this would change, so it didn't run it. {notSeen}");
            if (seen != pending.Read) return Refused("What this would change is different now from when you looked, so nothing ran. Look at it again.");
        }

        string id = CommandStore.NewId(), dir = store.NewRecord(id);
        var states = new TouchStates(person, verdict.Admin);
        var touches = check.Touches.ToList();
        var before = new List<JsonNode?>();
        for (int i = 0; i < touches.Count; i++)
        {
            try { before.Add(states.Read(touches[i], touches[i].Kind == "file" ? Path.Combine(dir, $"{i}.bin") : null)); }
            catch (RigException e)
            {
                store.DropRecord(id);
                return Refused($"Rig couldn't take a snapshot of {TouchStates.Name(touches[i])} ({e.Message}), so it didn't run this.");
            }
            // A file the card showed is the file that runs: a driver's .inf or catalog swapped after the person looked is refused.
            if (pending.Seen?.ElementAtOrDefault(i) is JsonNode shown && !Same(shown, before[i]))
            {
                store.DropRecord(id);
                return Refused($"{TouchStates.Name(touches[i])} changed since you looked at it, so nothing ran. Look at it again.");
            }
        }
        if (verdict.Tier >= 2 && !store.CountToday(DailyCap))
        {
            store.DropRecord(id);
            return new JsonObject { ["outcome"] = "limit", ["until"] = NextMidnight() };
        }
        var own = step is NativeOpStep ownStep ? NativeSteps.Find(ownStep.Name, TestOnlyNativeOps) : null;
        bool fresh = own?.FreshRestorePoint == true;
        var point = verdict.Tier >= 2 && restorePoints ? RestorePoints.Ensure(store, fresh) : null;
        // The card said there would be a restore point first; with System Protection on and none made, nothing runs.
        if (fresh && restorePoints && point == null && Native.IsAdmin() && !RestorePoints.ProtectionOff())
        {
            store.DropRecord(id);
            return Refused("Windows didn't make a restore point in time, so Rig didn't start this. Nothing ran. Try again in a few minutes.");
        }
        // A boot settings change is undone from a copy Windows itself saves; without one it doesn't run.
        bool bcd = Guards.Bcd(verdict.Commands, "run");
        if (bcd && !Guards.ExportBcd(dir))
        {
            store.DropRecord(id);
            return Refused("Rig couldn't save a copy of the boot settings first, so it didn't run this. Nothing changed.");
        }
        var watch = new Sentinels(person, store.Work);
        var (guarded, moving) = watch.Baseline();
        bool beforeTimedOut = false;
        var (readBefore, unread) = step is CommandStep looking ? (Read(person, looking.Cmd.Read, winget, out beforeTimedOut), null) : Look(person, step, check.Held, winget);
        if (unread != null || (check.Expect != null && readBefore != check.Expect))
        {
            store.DropRecord(id);
            return Refused(unread != null ? $"Rig couldn't read what this would change, so it didn't run it. {unread}" : Moved(readBefore, check.Expect!));
        }

        var made = Make(person, verdict.Admin, dir, id, step, check.Held, RunRules.TimeoutMs(verdict.Commands, "run", RunTimeoutMs), winget);

        var guardedAfter = watch.Read();
        var watched = Sentinels.Allowed(touches, step is CommandStep { Cmd: var stepCmd } ? $"{stepCmd.Run}\n{stepCmd.Undo}" : null);
        var hits = Sentinels.Differences(guarded, guardedAfter, watched, moving, check.MayChange);
        // What the card's own change is meant to move (the rules' `changes`, or a native op's own place, which its own read
        // back checks) stays. A command Rig doesn't know may add a service, a task or a startup entry, which is listed on
        // the result; what was already there it may not change.
        var (meantTo, mayAdd) = Moves(verdict.Commands, "run", step);
        if (own != null) meantTo.UnionWith(own.Owns);
        var added = hits.Where(h => !meantTo.Contains(h.Sentinel) && mayAdd.Contains(h.Sentinel) && !guarded[h.Sentinel].ContainsKey(h.Item) && MayStay(watch, guardedAfter, h)).ToList();
        hits = hits.Where(h => !meantTo.Contains(h.Sentinel)).Except(added).ToList();
        // What an installer is expected to add (the rules' `expects`, or a native op's own) is listed on the result, not put back; any other hit rolls it back.
        var expects = TestOnlyExpects ?? (own?.Expects is { Count: > 0 } nativeExpects ? nativeExpects
            : own is IExpectsChanges changing && step is NativeOpStep expecting ? changing.Expects(expecting.Op)
            : RunRules.Expects(verdict.Commands, "run"));
        bool installs = TestOnlyExpects != null || RunRules.Installs(verdict.Commands);
        var expected = hits.Where(h => expects.Contains(h.Sentinel)).ToList();
        hits = hits.Except(expected).ToList();
        var after = touches.Select(t => { try { return states.Read(t); } catch (RigException) { return null; } }).ToList();
        string readAfter;
        bool afterTimedOut = false;
        string? error = made.Error, meant = null;
        bool stopped = made.Stopped;
        // A change the person stopped once it had begun, or the app left half done, stands as it is, unread, with its undo
        // offered; `meant` is what it should read. After Stop nothing walks or reads the app's window again.
        if (step is NativeOpStep && made.Ok && made.Back?["unfinished"] is JsonNode unfinished) (readAfter, meant) = (unfinished.ToString(), made.Back["after"]?.ToString());
        else if (stopped) readAfter = "";
        else if (step is NativeOpStep native && made.Ok)
        {
            // A native op reads its own change back; one that didn't hold is put back like one that failed.
            var said = Ask(person, "verify", native, check.Held);
            readAfter = said.Result["now"]?.ToString() ?? "";
            if (said.Stopped)
            {
                stopped = true;
                (readAfter, meant) = ($"{StopBar.Stopped} Rig didn't finish reading the change back, so check it in the app, or undo it.", made.Back?["after"]?.ToString());
            }
            else if (!said.Ok) error = $"Rig couldn't read the change back, so it put it back. {said.Error}";
            else if (said.Result["problem"] is JsonNode problem) error = $"The change didn't hold when Rig read it back. {problem}";
        }
        else if (step is CommandStep looked) readAfter = Read(person, looked.Cmd.Read, winget, out afterTimedOut);
        else readAfter = Look(person, step, check.Held, winget).Text;
        var result = new JsonObject
        {
            ["before"] = readBefore, ["after"] = readAfter,
            ["touches"] = new JsonArray(touches.Select((t, i) => (JsonNode)new JsonObject { ["touch"] = t.ToJson(), ["before"] = TouchStates.Show(t, before[i]), ["after"] = TouchStates.Show(t, after[i]) }).ToArray()),
            ["output"] = made.Printed, ["alsoChanged"] = new JsonArray(),
        };
        if (step is NativeOpStep && meant != null) result["stopped"] = true;
        // A protection turned off for a while: when Rig's service turns it back on.
        if (step is NativeOpStep && made.Back?["revert"] is JsonObject revert) result["revert"] = revert.DeepClone();

        if (hits.Count > 0 || error != null)
        {
            var left = new List<string>();
            var hit = Sentinels.Hits(guarded, guardedAfter, hits);
            if (step is NativeOpStep undoing)
            {
                // What a native op changed outside its touches only its own Undo knows, so that runs first, and the
                // never-list places are read again after it.
                // With no way back, what the state reads now is all Rig has to tell whether the worker changed it before it stopped,
                // unless the person pressed Stop: a worker stopped before it began says so, and after Stop nothing is read again.
                if (made.Back == null) { if (!stopped && (made.TimedOut || readAfter != readBefore)) left.Add(MayHaveChanged(readAfter)); }
                else if (stopped) left.Add("what Rig set in the app: you pressed Stop, so Rig left its window alone. Check it there");
                else if (Ask(person, "undo", undoing, check.Held, made.Back) is { Ok: false } stuck) left.Add($"Rig's own way back didn't finish ({stuck.Error.TrimEnd('.')})");
                guardedAfter = watch.Read();
                var after2 = Sentinels.Differences(guarded, guardedAfter, watched, moving, check.MayChange).Where(h => !meantTo.Contains(h.Sentinel)).ToList();
                // An installer can't be taken back: what it was expected to change stays, and is listed.
                var waived = after2.Where(h => expects.Contains(h.Sentinel)).ToList();
                left.AddRange(Sentinels.Hits(guarded, guardedAfter, waived).Select(h => $"{Sentinels.Words(h.Sentinel)}: {h.After}"));
                hits = after2.Except(waived).ToList();
            }
            else
            {
                // An install, update or uninstall that changed the app (its read prints something else) is taken back by the step's
                // own undo first. When the read is the same, as when it stopped because the app was already there, the undo never runs.
                bool unsure = beforeTimedOut || afterTimedOut, changed = !unsure && Settled(readAfter) != Settled(readBefore), undone = false;
                if (installs && changed && step is CommandStep { Cmd.Undo: string back })
                {
                    var ran = RunScript(person, verdict.Admin, dir, id + "-undo.ps1", back, stopOnError: false, RunRules.TimeoutMs(verdict.Commands, "undo", RunTimeoutMs), winget);
                    undone = ran.Ok;
                    if (!ran.Ok) left.Add($"the app may still be installed: its undo {(ran.TimedOut ? "didn't finish" : $"stopped with an error: {ran.Printed.Split('\n')[0].Trim()}")}");
                    guardedAfter = watch.Read();
                }
                hits = Sentinels.Differences(guarded, guardedAfter, watched, moving, check.MayChange);
                // With the app still changed, or with no way to tell (a read or the installer that didn't finish), what its installer
                // was expected to change stays and is listed.
                if (installs && (changed || unsure || made.TimedOut) && !undone)
                {
                    var waived = hits.Where(h => expects.Contains(h.Sentinel)).ToList();
                    hits = hits.Except(waived).ToList();
                    left.AddRange(Sentinels.Hits(guarded, guardedAfter, waived).Select(h => $"{Sentinels.Words(h.Sentinel)}: {h.After}"));
                    left.Add("the app may be only partly installed or removed; check it in Settings, Apps");
                }
            }
            for (int i = 0; i < touches.Count; i++) PutBack(states, touches[i], before[i], Path.Combine(dir, $"{i}.bin"), left);
            // A boot settings change that failed part way goes back to the copy saved before it.
            if (bcd)
            {
                if (!Guards.ImportBcd(dir)) left.Add("the boot settings: Windows didn't take Rig's saved copy back");
                guardedAfter = watch.Read();
                hits = Sentinels.Differences(guarded, guardedAfter, watched, moving, check.MayChange);
            }
            if (hits.Count > 0) left.AddRange(GuardBack(watch, guarded, guardedAfter, hits, watched, moving, verdict.Admin, check.MayChange));
            left.AddRange(NotBack(states, touches, before));
            store.DropRecord(id);
            var rolled = new JsonObject
            {
                ["outcome"] = "rolledBack", ["result"] = result, ["sentinels"] = new JsonArray(hit.Select(h => (JsonNode)h.ToJson()).ToArray()),
                ["left"] = new JsonArray(left.Distinct().Select(l => (JsonNode)l).ToArray()),
            };
            if (error != null) rolled["error"] = error;
            return rolled;
        }
        result["alsoChanged"] = new JsonArray(Sentinels.Hits(guarded, guardedAfter, expected).Select(h => (JsonNode)$"The installer also changed {Sentinels.Words(h.Sentinel)}: {h.After}")
            .Concat(Sentinels.Hits(guarded, guardedAfter, added).Select(h => (JsonNode)$"This also added to {Sentinels.Words(h.Sentinel)}: {h.After}")).ToArray());

        var record = new JsonObject
        {
            ["id"] = id, ["person"] = person.Sid, ["admin"] = verdict.Admin, ["at"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), ["step"] = step.ToJson(),
            ["touches"] = new JsonArray(touches.Select(t => (JsonNode)t.ToJson()).ToArray()),
            ["before"] = new JsonArray(before.Select(s => s?.DeepClone()).ToArray()), ["after"] = new JsonArray(after.Select(s => s?.DeepClone()).ToArray()),
            ["restorePoint"] = point?.DeepClone(),
        };
        if (bcd)
        {
            record["bcd"] = Guards.BcdCopy;
            record["bcdAfter"] = Guards.BootFingerprint();
        }
        if (step is NativeOpStep)
        {
            record["back"] = made.Back?.DeepClone();
            record["held"] = check.Held?.DeepClone();
            record["look"] = new JsonObject { ["before"] = readBefore, ["after"] = meant ?? readAfter };
        }
        store.SaveRecord(id, record);
        if (step is NativeOpStep later && NativeSteps.Find(later.Name, TestOnlyNativeOps) is IAfterRestart noted) AfterRestart.Note(store, id, noted.Note(later.Op, made.Back));
        // A screen change stays only once the person chooses Keep; the helper puts it back itself if nothing answers.
        if (step is NativeOpStep { Name: DisplayStep.OpName })
        {
            Guard(id);
            result["keep"] = new JsonObject { ["id"] = id, ["seconds"] = KeepSeconds, ["at"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() };
        }
        var undo = new JsonObject { ["kind"] = step.Kind, ["id"] = id };
        if (step is CommandStep { Cmd.Undo: string script }) undo["script"] = script;
        if (point != null) undo["restorePoint"] = point;
        undo["outside"] = new JsonArray();
        undo["fingerprint"] = Fingerprint(after, step is NativeOpStep ? meant ?? readAfter : null);
        return new JsonObject { ["outcome"] = "applied", ["result"] = result, ["undo"] = undo };
    }

    /// The watched places a script's own change is meant to move (the rules' `changes`, on the rules its commands matched:
    /// never on what the step only says it touches, or on words in its text), and those a command Rig doesn't know in it may add to.
    static (HashSet<string> Meant, HashSet<string> MayAdd) Moves(IReadOnlyList<FoundCommand> found, string script, HelperStep step)
    {
        // With a command Rig doesn't know in the same script, nothing says which of them moved a place, so only what is new may stay.
        if (found.Any(c => c.Script == script && c.Unknown)) return ([], [.. CommandCheck.UnknownAdds]);
        return (found.Where(c => c.Script == script).SelectMany(c => c.Changes ?? []).ToHashSet(), []);
    }

    /// Whether something new that a command Rig doesn't know added (a service, a task, a startup entry) may stay: the program
    /// it has Windows start must be one a card could have named, and the file itself must pass the same look. Anything Rig
    /// can't read that from is put back like any other change to a watched place.
    static bool MayStay(Sentinels watch, Sentinels.Reading after, (string Sentinel, string Item) hit)
    {
        try
        {
            if (watch.StartsOf(after, hit.Sentinel, hit.Item) is not List<string> lines || lines.Count == 0) return false;
            return lines.All(l => CommandCheck.MayStartLater(l, out string program) && Guards.Program(program, hit.Sentinel == "services" ? "service" : "later", running: true) == null);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException or System.Xml.XmlException or ArgumentException) { return false; }
    }

    /// Runs a script stored for the change: with the helper's rights only for a change approved as admin, otherwise as the person.
    /// winget is never run with the helper's rights: its check refuses a step that needs them.
    PowerShellHost.Ran RunScript(Person person, bool admin, string dir, string name, string script, bool stopOnError, int timeoutMs = RunTimeoutMs, string? winget = null)
    {
        string file = Path.Combine(admin ? dir : store.PersonScripts(person.Sid), name);
        try
        {
            PowerShellHost.Write(file, script, stopOnError, admin ? null : winget);
            return admin ? PowerShellHost.RunHere(PowerShellHost.Args(file), timeoutMs, store.Empty(), store.Work) : person.Run(file, timeoutMs, store.Empty());
        }
        finally { try { File.Delete(file); } catch { } }
    }

    /// Puts back the never-list places a script changed, and says which it couldn't.
    static IEnumerable<string> GuardBack(Sentinels watch, Sentinels.Reading guarded, Sentinels.Reading after, List<(string, string)> hits, List<Touch> touches, IReadOnlySet<(string, string)> moving, bool admin, IReadOnlyCollection<string>? may = null)
    {
        watch.PutBack(guarded, after, hits, admin);
        var now = watch.Read();
        return Sentinels.Hits(guarded, now, Sentinels.Differences(guarded, now, touches, moving, may)).Select(h => $"{Sentinels.Words(h.Sentinel)}: {h.After}");
    }

    /// The touches that aren't back to their snapshot, read again after a restore.
    static List<string> NotBack(TouchStates states, List<Touch> touches, IReadOnlyList<JsonNode?> before)
    {
        var off = new List<string>();
        for (int i = 0; i < touches.Count; i++)
        {
            if (before[i] == null) continue;
            try
            {
                if (!TouchStates.SameCore(states.Read(touches[i]), before[i])) off.Add($"{TouchStates.Name(touches[i])} isn't back to how it was");
            }
            catch (RigException e) { off.Add($"{TouchStates.Name(touches[i])} ({e.Message})"); }
        }
        return off;
    }

    /// The state right after a change: each touch as snapshotted and, for a native op, its own line.
    static string Fingerprint(IEnumerable<JsonNode?> states, string? look) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join("\n", states.Select(s => TouchStates.Core(s)?.ToJsonString() ?? "null").Concat(look == null ? [] : [look]))))).ToLowerInvariant();

    static bool Same(JsonNode? a, JsonNode? b) => (a?.ToJsonString() ?? "null") == (b?.ToJsonString() ?? "null");

    /// Puts one touch back as it was, unless it already is. What it couldn't do goes on `left`.
    static void PutBack(TouchStates states, Touch t, JsonNode? was, string copy, List<string> left)
    {
        // A device is read, never written: its undo script turns it back, and NotBack checks it is.
        if (was == null || !t.Snapshotted) return;
        try
        {
            if (!Same(states.Read(t), was)) states.Write(t, was, copy);
        }
        catch (RigException e) { left.Add($"{TouchStates.Name(t)} ({e.Message})"); }
    }

    // ----- Undo -----

    JsonObject Undo(string id, bool force)
    {
        // Go back on a screen change: its guard stops; one the helper already put back answers what that came to.
        if (Waiting.TryRemove(id, out var waiting)) waiting.Dispose();
        if (Reverted.TryRemove(id, out var reverted)) return reverted;
        var unknown = new JsonObject { ["outcome"] = "unknown" };
        if (store.Record(id) is not JsonObject rec || HelperStep.Stored(rec) is not HelperStep step || rec["undone"] != null) return unknown;
        using var person = Person.Find(appPid);
        if (person.Sid != rec["person"]?.ToString()) return unknown;
        bool admin = rec["admin"]?.GetValue<bool>() == true;
        var point = rec["restorePoint"]?.DeepClone();
        JsonObject Failed(string error)
        {
            var o = new JsonObject { ["outcome"] = "failed", ["error"] = error };
            if (point != null) o["restorePoint"] = point;
            return o;
        }
        if (admin && !Native.IsAdmin()) return Failed("This change was made with admin rights, and Rig's helper is running without them. Restart Rig and choose Yes when Windows asks, then undo again.");
        if (TestOnlyElevatedApp ?? person.Elevated) return Failed(AppElevatedUndo);
        if (!store.Sound())
        {
            store.Rebuild();
            return Failed("Rig found something in its own store of changes that it didn't put there, so it cleared the store, and this change's snapshot with it. Nothing ran.");
        }
        // The restart waits only a minute, so Cancel stops it before anything is read; the undo below checks that it stopped.
        if (step is NativeOpStep { Name: RestartToFirmwareStep.OpName })
        {
            try { Firmware.Shutdown("/a"); } catch (RigException) { }
        }
        // Likewise the restart into recovery options.
        if (step is NativeOpStep { Name: RestartToRecoveryStep.OpName })
        {
            try { Firmware.Shutdown("/a"); } catch (RigException) { }
        }
        // Likewise the restart into Windows' memory test: Cancel stops it first, and the op's own undo takes the test off.
        if (step is NativeOpStep { Name: MemoryTestStep.OpName } test && test.Op["when"]?.ToString() == "restartNow")
        {
            try { BootDisk.Run("shutdown.exe", BootDisk.CancelArgs); } catch (RigException) { }
        }

        var states = new TouchStates(person, admin);
        // A command's touches are part of it. A native op's came from its check when it ran, and are kept with the record.
        var touches = step is CommandStep { Cmd: var cmd } ? cmd.Touches.ToList() : (rec["touches"] as JsonArray ?? []).Select(Command.TouchOf).OfType<Touch>().ToList();
        var before = rec["before"]!.AsArray().ToList();
        var after = rec["after"]!.AsArray().ToList();
        if (before.Count != touches.Count || after.Count != touches.Count) return unknown;
        var failed = new List<string>();
        var changed = new List<string>();
        for (int i = 0; i < touches.Count; i++)
        {
            if (before[i] == null) continue;
            JsonNode? now;
            try { now = states.Read(touches[i]); } catch (RigException e) { failed.Add($"{TouchStates.Name(touches[i])} ({e.Message})"); continue; }
            // Still as Rig left it, or already back, is Rig's to put back. Anything else was changed since.
            if (!TouchStates.SameCore(now, after[i]) && !TouchStates.SameCore(now, before[i])) changed.Add(TouchStates.Name(touches[i]));
        }
        string? lookBefore = rec["look"]?["before"]?.ToString();
        var held = rec["held"] as JsonObject;
        if (step is NativeOpStep)
        {
            var (now, unread) = Look(person, step, held);
            if (unread != null) failed.Add($"what this changed ({unread.TrimEnd('.')})");
            else if (now != rec["look"]?["after"]?.ToString() && now != lookBefore) changed.Add("what this changed");
        }
        // The saved copy of the boot settings goes back whole, so anything that changed them since would be lost with it.
        if (rec["bcd"] != null && rec["bcdAfter"]?.ToString() is string bootWas && Guards.BootFingerprint() is string bootNow && bootNow != bootWas) changed.Add("the boot settings");
        if (changed.Count > 0 && !force) return new JsonObject { ["outcome"] = "drifted", ["changed"] = new JsonArray(changed.Select(c => (JsonNode)c).ToArray()) };
        if (failed.Count > 0) return Failed($"Rig couldn't read everything this changed, so it put nothing back: {string.Join("; ", failed)}.");

        var recheck = Check(step, held: held);
        string? winget = WingetFor(person, recheck.Verdict.Commands, out string? noWinget);
        if (noWinget != null) return Failed($"{noWinget} Nothing was put back.");

        string dir = store.RecordDir(id);
        var stuck = new List<string>();
        void Restore()
        {
            stuck.Clear();
            for (int i = 0; i < touches.Count; i++) PutBack(states, touches[i], before[i], Path.Combine(dir, $"{i}.bin"), stuck);
        }
        Restore();

        // The way back was approved with the step: a command's undo script, a native op's own Undo. It runs with the
        // rights the change ran with, never more, and between readings of the never-list places like the change itself.
        var left = new List<string>();
        string? backProblem = null;
        Func<Made>? back = null;
        bool stopped = false;
        var check = step is CommandStep { Cmd.Undo: null } ? null : recheck;
        switch (check?.Step)
        {
            case null:
                if (check != null) backProblem = "Rig's rules no longer allow this change's own way back, so it wasn't run";
                break;
            case CommandStep { Cmd.Undo: string script } c:
                if (check.Verdict.Admin && !admin) backProblem = "Rig's rules no longer allow the undo script, so it wasn't run";
                else if (OtherAccount(admin, Person.Mine(), person.Sid, c.Cmd, check.Writes) != null) backProblem = "the undo script would run as another account, so it wasn't run";
                // A disk or an account the undo script names is checked on the PC again, as it was before the change ran.
                else if (Guards.Check(check.Verdict.Commands.Where(f => f.Script == "undo"), person.Sid, running: true) != null) backProblem = "the undo script would change a disk or an account Rig protects on this PC, or run a program Rig won't, so it wasn't run";
                else back = () =>
                {
                    var ran = RunScript(person, admin, dir, id + "-undo.ps1", script, stopOnError: false, RunRules.TimeoutMs(check.Verdict.Commands, "undo", RunTimeoutMs), winget);
                    return new Made(ran.Ok, ran.TimedOut, ran.Printed, ran.Ok ? null : ran.TimedOut ? "the undo script didn't finish" : $"the undo script stopped with an error: {ran.Printed.Split('\n')[0].Trim()}");
                };
                break;
            case NativeOpStep native:
                if (native.Hash() != step.Hash()) backProblem = "Rig's rules no longer allow this change's own way back, so it wasn't run";
                else if (rec["back"] is not JsonObject kept) backProblem = "Rig has no note of how to put this back";
                else back = () =>
                {
                    var said = Ask(person, "undo", native, held, kept);
                    return new Made(said.Ok, said.TimedOut, "", said.Ok ? null : $"Rig's own way back didn't finish ({said.Error.TrimEnd('.')})", Stopped: said.Stopped);
                };
                break;
        }
        if (back != null)
        {
            var watch = new Sentinels(person, store.Work);
            var (guarded, moving) = watch.Baseline();
            var ran = back();
            stopped = ran.Stopped;
            var guardedAfter = watch.Read();
            // What an uninstall is expected to take away with the app (the rules' `expects`) stays as it left it, and is listed.
            var expects = RunRules.Expects(check?.Verdict.Commands ?? [], "undo");
            var watched = Sentinels.Allowed(touches, step is CommandStep { Cmd: var stepCmd } ? $"{stepCmd.Run}\n{stepCmd.Undo}" : null);
            var (meantTo, mayAdd) = Moves(check?.Verdict.Commands ?? [], "undo", step);
            if (step is NativeOpStep ownStep && NativeSteps.Find(ownStep.Name, TestOnlyNativeOps) is INativeStep own) meantTo.UnionWith(own.Owns);
            var all = Sentinels.Differences(guarded, guardedAfter, watched, moving, check?.MayChange)
                .Where(h => !meantTo.Contains(h.Sentinel) && !(mayAdd.Contains(h.Sentinel) && !guarded[h.Sentinel].ContainsKey(h.Item) && MayStay(watch, guardedAfter, h))).ToList();
            var hits = all.Where(h => !expects.Contains(h.Sentinel)).ToList();
            left.AddRange(Sentinels.Hits(guarded, guardedAfter, all.Except(hits).ToList()).Select(h => $"the uninstall also changed {Sentinels.Words(h.Sentinel)}: {h.After}"));
            if (hits.Count > 0)
            {
                var notBack = GuardBack(watch, guarded, guardedAfter, hits, watched, moving, admin, check?.MayChange).ToList();
                foreach (var h in Sentinels.Hits(guarded, guardedAfter, hits)) left.Add($"the undo changed a protected place ({Sentinels.Words(h.Sentinel)}), so Rig put it back");
                failed.AddRange(notBack);
            }
            backProblem = ran.Error;
            // The snapshot has the last word on what it covers.
            Restore();
        }
        // The boot settings go back to the copy Windows saved before the change, whatever the undo script did.
        if (rec["bcd"] != null && !Guards.ImportBcd(dir)) failed.Add("the boot settings (Windows didn't take Rig's saved copy back)");

        failed.AddRange(stuck);
        failed.AddRange(NotBack(states, touches, before));
        // Without a snapshot of everything, the step's own way back was the only one for the rest.
        if (backProblem != null && (step is NativeOpStep || touches.Any(t => !t.Snapshotted))) failed.Add(backProblem);
        // After Stop nothing reads the app's window again.
        var (printed, unreadNow) = stopped ? ("", null) : Look(person, step, held, winget);
        if (step is NativeOpStep && failed.Count == 0 && (unreadNow != null || printed != lookBefore)) failed.Add("what this changed isn't back to how it was");
        if (failed.Count > 0) return Failed($"Rig couldn't put everything back: {string.Join("; ", failed.Distinct())}.");
        rec["undone"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        store.SaveRecord(id, rec);
        AfterRestart.Drop(store, id);
        return new JsonObject { ["outcome"] = "undone", ["printed"] = printed, ["left"] = new JsonArray(left.Select(d => (JsonNode)d).ToArray()) };
    }

    // ----- Recheck -----

    public const int MaxDriftIds = 200;

    /// After a Windows update: which of these kept command changes have moved since Rig made them. It only reads: nothing
    /// runs and nothing changes. `back` names each place that is as it was before the change, which is what an update
    /// putting a setting back looks like; `changed` names each place that is neither as Rig left it nor as it was.
    JsonObject Drift(JsonNode? ids)
    {
        using var person = Person.Find(appPid);
        var found = new JsonArray();
        foreach (var id in (ids as JsonArray ?? []).Select(n => n?.ToString() ?? "").Distinct().Take(MaxDriftIds))
        {
            if (store.Record(id) is not JsonObject rec || rec["undone"] != null || HelperStep.Stored(rec) is not CommandStep step) continue;
            if (person.Sid != rec["person"]?.ToString()) continue;
            var touches = step.Cmd.Touches.ToList();
            if (rec["before"] is not JsonArray before || rec["after"] is not JsonArray after || before.Count != touches.Count || after.Count != touches.Count) continue;
            var states = new TouchStates(person, rec["admin"]?.GetValue<bool>() == true);
            var (back, changed) = (new List<string>(), new List<string>());
            for (int i = 0; i < touches.Count; i++)
            {
                // A place the change didn't move, or one Rig didn't read, says nothing about it now.
                if (before[i] == null || after[i] == null || TouchStates.SameCore(before[i], after[i])) continue;
                JsonNode? now;
                try { now = states.Read(touches[i]); } catch (RigException) { continue; }
                if (TouchStates.SameCore(now, after[i])) continue;
                (TouchStates.SameCore(now, before[i]) ? back : changed).Add(TouchStates.Name(touches[i]));
            }
            if (back.Count + changed.Count > 0)
                found.Add(new JsonObject { ["id"] = id, ["back"] = new JsonArray(back.Select(b => (JsonNode)b).ToArray()), ["changed"] = new JsonArray(changed.Select(c => (JsonNode)c).ToArray()) });
        }
        return new JsonObject { ["found"] = found };
    }
}
