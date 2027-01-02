// Steps the helper approves by nonce, and the native ones among them.
//
// A step is a command (PowerShell, CommandCheck.cs) or a native op: a change
// PowerShell can't make, made by the helper's own code. Both go through the
// one approval path in Commands.cs: preview, a nonce, the fingerprint, the
// daily limit, the snapshot, the never-list readings before and after, the
// record and undo.
//
// A native op never runs in the helper itself, which may have admin rights.
// The helper only checks it, stores it, takes the snapshot and guards. The
// work is done by a worker: this same program started with --native-worker
// and the person's own Windows sign-in, on the desktop the Rig app is on, so
// it can do nothing the person couldn't. What the worker answers is read as
// data from outside, like a script's output.
//
// The gpu read is made by the worker the same way, because it loads the
// graphics driver's own code. Ending an app or changing its priority
// (AppProcess.cs) is a worker op like any other, so it reaches only what
// the person's own Task Manager could.
//
// The one exception is an op that Windows allows only with admin rights
// (firmware settings, a restart into firmware setup: Firmware.cs; a protection
// turned off for a while and kept off: Protection.cs; installing, hiding or
// uninstalling a Windows update and pausing updates: WindowsUpdate.cs; a device's driver
// switched, or old driver versions removed: Drivers.cs; a new empty drive set up:
// DiskSetup.cs; Windows' memory test at
// the next restart and the system disk to GPT: BootDisk.cs; making a restore point
// or turning System Protection on: RestorePoint.cs; a drive's error scan or
// optimize: DriveCare.cs; starting an installer Rig downloaded: Installer.cs;
// Safe Mode at the next start: SafeMode.cs; what may wake the PC and the restart into
// recovery options: Power.cs; a network fix under the connection check: NetFix.cs; clearing a printer's stuck jobs or
// removing a printer: Printers.cs; a Defender scan: Checkup.cs). It runs in
// the helper itself, only after Windows' own permission prompt approved it
// like an admin command, and it is Rig's own code calling Windows: it loads no
// driver or program of anyone else's and takes nothing from the op but keys
// into Rig's own table. The installer step alone starts a program of someone
// else's: a maker's installer, as a program of its own, never loaded into the
// helper, and only the copy of a file Rig downloaded that its record vouches for.
//
// A new op is one class that implements INativeStep and one line in
// NativeSteps.All (and one member of NativeOp and one entry of nativeOps in
// packages/core/src/change.ts).

using System.Diagnostics;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

/// A step as the helper keeps it: HelperStep in change.ts.
public abstract record HelperStep
{
    public abstract string Kind { get; }
    public abstract JsonObject ToJson();
    /// What an approval is of. packages/core/src/change.ts stepHash gives the same answer.
    public abstract string Hash();

    protected static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s : null;

    public static HelperStep? From(JsonNode? n, out string? problem)
    {
        problem = "This isn't a kind of change Rig's helper makes.";
        if (n is not JsonObject o) return null;
        switch (Str(o["kind"]))
        {
            case "command":
                return Command.From(o["cmd"], out problem) is Command cmd ? new CommandStep(cmd) : null;
            case "native":
                if (o["op"] is not JsonObject op || Str(op["name"]) is not string name) return null;
                problem = null;
                return new NativeOpStep(name, op.DeepClone().AsObject());
            default:
                return null;
        }
    }

    /// The step of a pipe request: `{ step }`, or `{ cmd }` from a Rig app from before native ops.
    public static HelperStep? Sent(string method, JsonNode? p, out string? problem) =>
        From(method.StartsWith("command.", StringComparison.Ordinal) ? Wrapped(p?["cmd"]) : p?["step"], out problem);

    /// The step in something the store holds, which before native ops held the command alone as `cmd`. A read with admin
    /// rights is stored the same way, and only ever comes back from the store: no request sends one as a step.
    public static HelperStep? Stored(JsonObject o) =>
        o["step"] is JsonObject s && Str(s["kind"]) == ReadStep.KindName ? (Str(s["script"]) is string script ? new ReadStep(script) : null) : From(o["step"] ?? Wrapped(o["cmd"]), out _);

    static JsonNode Wrapped(JsonNode? cmd) => new JsonObject { ["kind"] = "command", ["cmd"] = cmd?.DeepClone() };

    /// A value written so that no two values share a text: `encoded` in change.ts.
    public static string Encoded(JsonNode? n)
    {
        switch (n)
        {
            case null: return "z";
            case JsonObject o:
                return $"o{o.Count}{{{string.Concat(o.OrderBy(kv => kv.Key, StringComparer.Ordinal).Select(kv => $"s{kv.Key.Length}:{kv.Key}{Encoded(kv.Value)}"))}}}";
            case JsonArray a:
                return $"a{a.Count}[{string.Concat(a.Select(Encoded))}]";
        }
        switch (n.GetValueKind())
        {
            case JsonValueKind.String: { string s = n.GetValue<string>(); return $"s{s.Length}:{s}"; }
            case JsonValueKind.True: return "t";
            case JsonValueKind.False: return "f";
            case JsonValueKind.Number:
                string text = n.ToJsonString();
                if (!Regex.IsMatch(text, @"^-?[0-9]{1,16}\z") || !long.TryParse(text, out long whole) || Math.Abs(whole) > 9007199254740991) throw new RigException("A step can only hold whole numbers.");
                return $"n{whole};";
            default: return "z";
        }
    }
}

public sealed record CommandStep(Command Cmd) : HelperStep
{
    public override string Kind => "command";
    public override JsonObject ToJson() => new() { ["kind"] = Kind, ["cmd"] = Cmd.ToJson() };
    /// A command's fingerprint is the one it had before native ops, so a Rig app from before them still approves it.
    public override string Hash() => Cmd.Hash();
}

/// A read that needs admin rights, held for Windows' prompt to approve (Commands.AdminReadPreview). It is never a change:
/// Apply and Undo refuse it, and only read.admin.run takes its nonce. adminReadHash in packages/core/src/adminRead.ts
/// gives the same fingerprint.
public sealed record ReadStep(string Script) : HelperStep
{
    public const string KindName = "read";
    public override string Kind => KindName;
    public override JsonObject ToJson() => new() { ["kind"] = Kind, ["script"] = Script };
    public override string Hash() => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("rig-read-1\n" + Script))).ToLowerInvariant();
}

/// A native op by name with its payload. `Op` is as it was sent until the op's own Check has rewritten it.
public sealed record NativeOpStep(string Name, JsonObject Op) : HelperStep
{
    public override string Kind => "native";
    public override JsonObject ToJson() => new() { ["kind"] = Kind, ["op"] = Op.DeepClone() };
    public override string Hash() =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("rig-step-1\n" + Encoded(ToJson())))).ToLowerInvariant();
}

/// What an op's check found: the op as Rig keeps and fingerprints it, with anything it doesn't know dropped, its tier
/// (1 to 3) and why, the places it changes that Rig can snapshot and put back itself, and the never-list words that fit it
/// beyond those places. `Held` is what the helper itself knows about the op and the app never sent: the worker gets it as
/// the op's `held`, and it is kept with the record of an applied step. `Expect` is the line Preview must give for the change
/// to be the one the person saw; when the state reads otherwise, nothing is approved or run.
/// `MayChange` names the never-list places (Sentinels) the op's own code changes on purpose, as "sentinel" or
/// "sentinel/item", which are then listed on the result and not rolled back: only Rig's own ops that change how Windows
/// starts set it (the memory test's one-time boot, the disk conversion's boot files, BootDisk.cs).
public sealed record NativeCheck(JsonObject Op, int Tier, IReadOnlyList<string> Reasons, IReadOnlyList<Touch> Touches, JsonObject? Held = null, string? Expect = null, string? Never = null, IReadOnlyList<string>? MayChange = null);

/// An op whose change only shows after the next restart: what to check then, kept in the admin store (AfterRestart).
public interface IAfterRestart
{
    /// What AfterRestart keeps for this applied op, from the op and what its Apply returned.
    JsonObject Note(JsonObject op, JsonObject? back);
}

/// An op that may change never-list places as an installer does (an update's install adds services and tasks): those
/// places are listed on the result, not put back, like the `expects` of an app install's command rule.
public interface IExpectsChanges
{
    IReadOnlySet<string> Expects(JsonObject op);
}

public interface INativeStep
{
    /// The op's name: `name` in its payload.
    string Name { get; }

    /// True for the few ops Windows allows only with admin rights: they run in the helper, after Windows' permission prompt.
    bool Admin => false;

    /// How long its worker may take to apply or undo it: the usual two minutes, longer for an op that copies a lot (a folder move).
    int TimeoutMs => NativeWorker.TimeoutMs;

    /// How long its worker may take to preview or verify it: the usual two minutes, longer for an op that reads a slow
    /// network (a download, which asks the maker's site each time).
    int CheckTimeoutMs => NativeWorker.TimeoutMs;

    /// Runs in the helper, before the op is stored, again before it runs and again before it is undone. Changes nothing.
    /// Throws a RigException that says in plain words why the op is refused. The tier is this code's own judgment, never
    /// something the payload says. The touches are held to the never list like a command's. Checking what it returned
    /// must return the same op, or the step is refused as changed.
    NativeCheck Check(JsonObject op);

    /// The check of a step that was applied, before its undo, with what its check held when it ran.
    NativeCheck Recheck(JsonObject op, JsonObject held) => Check(op);

    /// The check before an op is stored and before it runs, with the helper's own store of applied changes, for an op that
    /// rests on an earlier one: the installer step finds its download's record there.
    NativeCheck CheckWith(JsonObject op, CommandStore store) => Check(op);

    /// The same, with the SID of the account the Rig app runs as, for an op that acts for that account alone (folder access).
    NativeCheck CheckFor(JsonObject op, CommandStore store, Func<string> personSid) => CheckWith(op, store);

    /// Never-list places (sentinels) that are this op's own change: its own read back checks them, so a change there is no
    /// hit. Safe Mode's is the boot settings.
    IReadOnlySet<string> Owns => NoSentinels;

    /// Never-list places an installer this op starts may change: listed on the result, not put back (a rule's `expects`).
    IReadOnlySet<string> Expects => NoSentinels;

    /// Make a new restore point for this op, not one from the last day, and run nothing when System Protection is on but
    /// Windows didn't make one.
    bool FreshRestorePoint => false;

    static readonly IReadOnlySet<string> NoSentinels = new HashSet<string>();

    // The four below run only in the worker, as the person, with the op exactly as Check returned it, plus `held`.

    /// The state the op changes, as one line that reads the same whenever the state is the same. It is shown on the card,
    /// and compared before an undo to tell whether something else changed the state since.
    string Preview(JsonObject op);

    /// Makes the change and returns what Undo needs to put it back. Throws before changing anything, or not at all.
    JsonObject Apply(JsonObject op);

    /// Reads the change back: null when it holds, else what is there now, in plain words.
    string? Verify(JsonObject op);

    /// Puts back what Apply changed, from what Apply returned. Approved with the op: it runs only for an applied step.
    void Undo(JsonObject op, JsonObject back);
}

public static class NativeSteps
{
    /// Every native op the helper makes.
    static readonly INativeStep[] All = [new ScreenStep(), new GpuStep(), new FileEditOp(), new FirmwareStep(), new RestartToFirmwareStep(), new ProtectionStep(), new ProtectionKeepStep(), new ClearTempStep(), new MoveFolderStep(), new WindowsUpdateStep(), new DriverVersionStep(), new DriverCleanupStep(), new DiskSetupStep(), new MemoryTestStep(), new RestartStep(), new ConvertToGptStep(), new RestorePointStep(), new OpenSystemRestoreStep(), new DriveCareStep(), new DownloadStep(), new RunInstallerStep(), new SafeModeStep(), new DefenderScanStep(), new DisplayStep(), new InputStep(), new DirectxStep(), new AudioDefaultStep(), new BluetoothForgetStep(), new PrinterStep(), new PrinterAdminStep(), new CleanupStep(), new RecycleStep(), new WakeStep(), new RestartToRecoveryStep(), new FileHistoryStep(), new OpenWindowsBackupStep(), new NetFixStep(), new AppProcessStep(), new AppUpdateStep(), new WslStep(), new WindowsFeatureStep(), new UserPathStep(), new FolderAccessStep()];

    /// Known only inside --selftest. Nothing that comes over the pipe can ask for these. The protection ops' own copies
    /// there know the test rows, and stand in for the real ones.
    static readonly INativeStep[] SelfTestOnly = [new SelftestOp(), new ProtectionStep(selfTest: true), new ProtectionKeepStep(selfTest: true)];

    public static INativeStep? Find(string name, bool selfTest) =>
        (selfTest ? SelfTestOnly : []).Concat(All).FirstOrDefault(s => s.Name == name);
}

/// The worker: how the helper asks it, and what it does when started.
public static class NativeWorker
{
    public const int TimeoutMs = 120_000;
    public const string Flag = "--native-worker", SelfTestFlag = "--selftest-ops";
    public const string NoDesktop = "Rig's helper isn't running on your desktop, so it can't make this kind of change. Open Rig and ask again.";

    /// `Integrity` and `Session` are the worker's own word on how Windows started it. `Stopped` says the person pressed
    /// Stop, after which nothing is to walk or read the app's window again for this step.
    public sealed record Answer(bool Ok, bool TimedOut, JsonObject Result, string Error, int Integrity, int Session, bool Stopped = false);

    static Answer Failed(string error, bool timedOut = false) => new(false, timedOut, [], error, 0, -1);
    static string Short(string text) => text.Length <= 300 ? text : text[..300] + "…";

    /// Has a worker with the person's own sign-in do one part of a native op, and waits for its answer.
    public static Answer Ask(Person person, CommandStore store, string verb, NativeOpStep step, JsonObject? back, bool selfTest, int timeoutMs = TimeoutMs, JsonObject? held = null) =>
        Send(person, store, new JsonObject { ["verb"] = verb, ["name"] = step.Name, ["op"] = step.Op.DeepClone(), ["back"] = back?.DeepClone(), ["held"] = held?.DeepClone() }, selfTest, timeoutMs);

    /// Has a worker with the person's own sign-in make a read that loads a driver's own code, which never loads in the helper.
    public static Answer Read(Person person, CommandStore store, JsonObject read, bool selfTest, int timeoutMs = ReadTimeoutMs) =>
        Send(person, store, new JsonObject { ["verb"] = "read", ["read"] = read.DeepClone() }, selfTest, timeoutMs);

    public const int ReadTimeoutMs = 30_000;

    static Answer Send(Person person, CommandStore store, JsonObject request, bool selfTest, int timeoutMs)
    {
        // Windows' services have no desktop of the person's to work on, and no Rig app to take the person's sign-in from.
        if (!selfTest && Process.GetCurrentProcess().SessionId == 0) return Failed(NoDesktop);
        if (Environment.ProcessPath is not string exe) return Failed("Rig's helper couldn't find its own program to start.");
        string file = Path.Combine(store.PersonScripts(person.Sid), CommandStore.NewId() + ".json");
        try
        {
            File.WriteAllText(file, request.ToJsonString());
            var ran = person.Start(exe, $"{Flag} \"{file}\"" + (selfTest ? $" {SelfTestFlag}" : ""), timeoutMs, store.Empty());
            if (ran.TimedOut) return Failed($"It didn't finish in {timeoutMs / 1000} seconds, so Rig stopped it.", timedOut: true);
            JsonObject? said;
            try { said = JsonNode.Parse(ran.Out.Trim()) as JsonObject; } catch (JsonException) { said = null; }
            if (said == null) return Failed($"Rig's worker stopped without an answer (exit code {ran.Exit}).");
            bool ok = said["ok"]?.GetValueKind() == JsonValueKind.True && said["result"] is JsonObject;
            return new Answer(ok, false, ok ? said["result"]!.DeepClone().AsObject() : [], ok ? "" : Short(said["error"]?.ToString() ?? "Rig's worker stopped without saying why."),
                (int)Json.Num(said["integrity"], 0), (int)Json.Num(said["session"], -1), said["stopped"]?.GetValueKind() == JsonValueKind.True);
        }
        catch (RigException e) { return Failed(e.Message); }
        finally { try { File.Delete(file); } catch { } }
    }

    static int said;

    /// Prints the worker's answer as one line of JSON, once: a walk the person stopped answers from the Stop bar's own thread.
    public static void Say(JsonObject answer)
    {
        if (Interlocked.Exchange(ref said, 1) != 0) return;
        using var me = WindowsIdentity.GetCurrent();
        answer["integrity"] = Native.Integrity(me.Token);
        answer["session"] = Process.GetCurrentProcess().SessionId;
        // A windowed program has no console, so the answer goes straight to the handle the helper gave it.
        using var o = new FileStream(new Microsoft.Win32.SafeHandles.SafeFileHandle(Native.GetStdHandle(Native.STD_OUTPUT_HANDLE), ownsHandle: false), FileAccess.Write);
        o.Write(Encoding.UTF8.GetBytes(answer.ToJsonString()));
    }

    /// RigHelper.exe --native-worker <file>: does the one part the file asks for and prints its answer.
    public static int Run(string file, bool selfTest)
    {
        var answer = new JsonObject();
        using var me = WindowsIdentity.GetCurrent();
        try
        {
            if (!selfTest && Process.GetCurrentProcess().SessionId == 0) throw new RigException(NoDesktop);
            // With admin rights in force this could reach what the person can't, so it does nothing at all.
            if (!selfTest && Person.IsElevated(me.Token)) throw new RigException(Commands.AppElevated);
            if (JsonNode.Parse(File.ReadAllText(file)) is not JsonObject req) throw new RigException("Rig's worker was started without anything to do.");
            answer["result"] = req["verb"]?.ToString() == "read" ? Read(req) : Step(req, selfTest);
            answer["ok"] = true;
        }
        catch (Exception e)
        {
            answer["ok"] = false;
            answer["error"] = e is RigException ? e.Message : $"Rig's worker hit a problem: {e.Message}";
        }
        bool ok = answer["ok"]!.GetValue<bool>();
        if (StopBar.AnyPressed) answer["stopped"] = true;
        Say(answer);
        return ok ? 0 : 1;
    }

    static JsonObject Read(JsonObject req) =>
        req["read"] is JsonObject read && read["kind"]?.ToString() is string kind
            ? kind switch
            {
                "gpu" => new JsonObject { ["text"] = Gpu.Read(read) },
                // Where the person's own folders are and how big: their own account's answer, so it's read as them.
                "folders" => new JsonObject { ["text"] = KnownFolders.Read().ToJsonString() },
                // The apps with updates, WSL and the PATH: the person's own winget, Linux and settings, so they're read as them.
                "appUpdates" => new JsonObject { ["text"] = AppUpdates.Read().ToJsonString() },
                "devSetup" => new JsonObject { ["text"] = DevSetup.WorkerRead().ToJsonString() },
                // The screens and the keyboard and mouse settings belong to the person's session (Screens.cs, InputSettings.cs).
                "displays" => new JsonObject { ["text"] = Screens.Read().ToJsonString() },
                "input" => new JsonObject { ["text"] = InputSettings.Read().ToJsonString() },
                // A folder's biggest children and duplicates: what the person could open themselves, so they're read as them.
                "space" => new JsonObject { ["text"] = Space.Folder(read["path"]?.ToString()).ToJsonString() },
                "dupes" => new JsonObject { ["text"] = Space.Dupes().ToJsonString() },
                // A window in front, a folder, a file's properties or the Run box: opened as the person, by File Explorer (AppShow.cs).
                AppShow.Kind => Shown(read),
                _ => throw new RigException("Rig's worker was asked for something it doesn't do."),
            }
            : throw new RigException("Rig's worker was asked for something it doesn't do.");

    static JsonObject Shown(JsonObject read) { AppShow.Work(read); return new JsonObject { ["text"] = "" }; }

    /// Does one part of an op that needs admin rights here, in the helper: Rig's own code calling Windows, nothing loaded.
    public static Answer Here(INativeStep step, string verb, JsonObject op, JsonObject? held, JsonObject? back)
    {
        var mine = (JsonObject)op.DeepClone();
        if (held != null) mine["held"] = held.DeepClone();
        try { return new Answer(true, false, Verb(step, verb, mine, back, selfTest: false), "", 0, Process.GetCurrentProcess().SessionId); }
        catch (RigException e) { return Failed(e.Message); }
        catch (Exception e) { return Failed($"Rig's helper hit a problem: {e.Message}"); }
    }

    static JsonObject Step(JsonObject req, bool selfTest)
    {
        if (req["op"] is not JsonObject op) throw new RigException("Rig's worker was started without anything to do.");
        if (NativeSteps.Find(req["name"]?.ToString() ?? "", selfTest) is not INativeStep step) throw new RigException(Commands.UnknownOp);
        // An op that needs admin rights never runs in a worker, which has none.
        if (step.Admin) throw new RigException("Rig's worker was asked for something it doesn't do.");
        if (req["held"] is JsonObject held) op["held"] = held.DeepClone();
        return Verb(step, req["verb"]?.ToString(), op, req["back"] as JsonObject, selfTest);
    }

    static JsonObject Verb(INativeStep step, string? verb, JsonObject op, JsonObject? back, bool selfTest) =>
        verb switch
        {
            "look" when step is ScreenStep screen => screen.Look(op, selfTest),
            "classify" when step is ScreenStep => ScreenHand.Classify(op),
            "act" when step is ScreenStep => ScreenHand.Act(op),
            "windows" when step is ScreenStep => ScreenHand.Windows(op),
            "shot" when step is ScreenStep => ScreenHand.Shot(op),
            "tree" when step is ScreenStep => ScreenHand.Tree(op),
            "open" when step is ScreenStep => ScreenHand.Open(op),
            "preview" => new JsonObject { ["now"] = step.Preview(op) },
            "apply" => new JsonObject { ["back"] = step.Apply(op) },
            "verify" => new JsonObject { ["problem"] = step.Verify(op), ["now"] = step.Preview(op) },
            "undo" when back != null => Undone(step, op, back),
            _ => throw new RigException("Rig's worker was asked for something it doesn't do."),
        };

    static JsonObject Undone(INativeStep step, JsonObject op, JsonObject back)
    {
        step.Undo(op, back);
        return new JsonObject { ["now"] = step.Preview(op) };
    }
}

/// The self-test's op: sets one value under HKCU\Software\RigSelftest, which no snapshot covers, so only its own Undo
/// puts it back. With `run` it also writes a Run value, which the helper must catch and put back itself. With `die` the
/// worker stops after the change without answering.
sealed class SelftestOp : INativeStep
{
    public const string Key = @"Software\RigSelftest", Value = "Native", RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run", RunValue = "RigSelftest";

    public string Name => "selftest";

    public NativeCheck Check(JsonObject op)
    {
        if (op["value"] is not JsonValue v || !v.TryGetValue(out string? value) || value.Length is 0 or > 64) throw new RigException("The self-test op needs a short value.");
        var kept = new JsonObject { ["name"] = Name, ["value"] = value };
        if (op["run"]?.GetValueKind() == JsonValueKind.True) kept["run"] = true;
        if (op["die"]?.GetValueKind() == JsonValueKind.True) kept["die"] = true;
        return new NativeCheck(kept, 2, ["Rig's own self-test change."], []);
    }

    static string? Now()
    {
        using var k = Registry.CurrentUser.OpenSubKey(Key);
        return k?.GetValue(Value) as string;
    }

    public string Preview(JsonObject op) => Now() ?? "Not set";

    public JsonObject Apply(JsonObject op)
    {
        string? was = Now();
        using (var k = Registry.CurrentUser.CreateSubKey(Key)) k.SetValue(Value, op["value"]!.GetValue<string>());
        if (op["run"] != null)
        {
            using var run = Registry.CurrentUser.CreateSubKey(RunKey);
            run.SetValue(RunValue, "rig-selftest-native");
        }
        // A worker that dies after its change, before it can say how to put it back.
        if (op["die"] != null) Environment.Exit(3);
        return new JsonObject { ["was"] = was };
    }

    public string? Verify(JsonObject op) => Now() == op["value"]!.GetValue<string>() ? null : $"The test value reads {Now() ?? "nothing"}.";

    public void Undo(JsonObject op, JsonObject back)
    {
        if (back["was"] is JsonValue was)
        {
            using var k = Registry.CurrentUser.CreateSubKey(Key);
            k.SetValue(Value, was.GetValue<string>());
            return;
        }
        using (var k = Registry.CurrentUser.OpenSubKey(Key, writable: true))
        {
            if (k == null) return;
            k.DeleteValue(Value, throwOnMissingValue: false);
            if (k.ValueCount > 0 || k.SubKeyCount > 0) return;
        }
        Registry.CurrentUser.DeleteSubKey(Key, throwOnMissingSubKey: false);
    }
}
