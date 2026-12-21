// The memory test and the disk conversion in --selftest. Nothing here runs the
// real bcdedit, mbr2gpt or shutdown: a stand-in gets each program's file name
// and arguments, and stands in for the BCD store and the system disk. It
// proves the arguments, the order, what is refused and what undo runs, the
// whole approval path in the helper with admin rights, and that a native op's
// MayChange lets only its own never-list item change.

using System.Text.Json.Nodes;

namespace Rig.Helper;

public static class BootDiskSelfTest
{
    const string Skip = "skipped: ";

    public static (JsonObject Summary, List<string> Problems) Run()
    {
        var checks = new JsonArray();
        var problems = new List<string>();
        void Check(string name, Func<IEnumerable<string>> run)
        {
            List<string> found;
            try { found = run().ToList(); } catch (Exception e) { found = [$"stopped: {e.GetType().Name}: {e.Message}"]; }
            finally { Reset(); }
            string? skipped = found.FirstOrDefault(f => f.StartsWith(Skip, StringComparison.Ordinal));
            if (skipped != null) found.Remove(skipped);
            var row = new JsonObject { ["name"] = name, ["ok"] = found.Count == 0 };
            if (skipped != null) row["skipped"] = skipped[Skip.Length..];
            if (found.Count > 0) row["problems"] = new JsonArray(found.Select(f => (JsonNode)f).ToArray());
            checks.Add(row);
            problems.AddRange(found.Select(f => $"boot, {name}: {f}"));
        }
        Check("memory test at the next restart: only bcdedit /bootsequence {memdiag}, and undo removes it", NextRestart);
        Check("memory test now: the restart waits a minute, Cancel stops it and takes the test off", RestartNow);
        Check("memory test through the helper's approval with admin rights, with stand-ins", () => Approved());
        Check("a plan's restart: only shutdown /r /t 60, and Cancel is shutdown /a", PlanRestart);
        Check("disk to GPT: what is refused, the check before, the conversion by number, the read back, no undo", Gpt);
        Check("a native op's MayChange lets only its own never-list item change", MayChange);
        int passed = checks.Count(c => c?["ok"]?.GetValue<bool>() == true);
        return (new JsonObject { ["passed"] = passed, ["failed"] = checks.Count - passed, ["checks"] = checks }, problems);
    }

    static void Reset()
    {
        BootDisk.TestOnlyRun = null;
        BootDisk.TestOnlyMode = null;
        BootDisk.TestOnlyDisk = null;
        BootDisk.TestOnlySequence = null;
        BootDisk.TestOnlyMemDiag = null;
        BootDisk.ForgetCheck();
        Firmware.TestOnlyEncryption = null;
    }

    /// Stands in for the three programs: bcdedit changes the stand-in sequence, the rest answer with the codes given.
    static List<string> StandIn(Dictionary<string, int>? codes = null)
    {
        var ran = new List<string>();
        BootDisk.TestOnlySequence = [];
        BootDisk.TestOnlyMemDiag = true;
        BootDisk.TestOnlyRun = (exe, args) =>
        {
            string line = $"{exe} {string.Join(" ", args)}";
            ran.Add(line);
            foreach (var (start, code) in codes ?? []) if (line.StartsWith(start, StringComparison.Ordinal)) return (code, "");
            if (exe == "bcdedit.exe" && args is ["/bootsequence", "{memdiag}"]) BootDisk.TestOnlySequence = [BootDisk.MemDiag];
            if (exe == "bcdedit.exe" && args is ["/bootsequence", "{memdiag}", "/remove"]) BootDisk.TestOnlySequence!.Remove(BootDisk.MemDiag);
            return (0, "");
        };
        return ran;
    }

    static JsonObject Op(string when) => new() { ["name"] = MemoryTestStep.OpName, ["when"] = when };

    static IEnumerable<string> NextRestart()
    {
        var ran = StandIn();
        var step = new MemoryTestStep();
        var found = step.Check(Op("nextRestart"));
        if (found.Tier != 3 || found.MayChange is not ["bcd/one-time boot"]) yield return $"the check: tier {found.Tier}, may change {string.Join(",", found.MayChange ?? [])}";
        if (step.Preview(found.Op) != "Next restart: Starts Windows") yield return $"the preview reads {step.Preview(found.Op)}";
        var back = step.Apply(found.Op);
        if (string.Join(" | ", ran) != "bcdedit.exe /bootsequence {memdiag}") yield return $"apply ran {string.Join(" | ", ran)}";
        if (step.Verify(found.Op) != null || step.Preview(found.Op) != "Next restart: Tests memory, then starts Windows") yield return $"after apply it reads {step.Preview(found.Op)}";
        ran.Clear();
        step.Undo(found.Op, back);
        if (string.Join(" | ", ran) != "bcdedit.exe /bootsequence {memdiag} /remove") yield return $"undo ran {string.Join(" | ", ran)}";
        if (step.Preview(found.Op) != "Next restart: Starts Windows") yield return $"after undo it reads {step.Preview(found.Op)}";

        // Something else set to start once is left alone.
        BootDisk.TestOnlySequence = ["{11111111-2222-3333-4444-555555555555}"];
        ran.Clear();
        string? threw = null;
        try { step.Apply(found.Op); } catch (RigException e) { threw = e.Message; }
        if (threw?.StartsWith("Windows is already set to start something else once", StringComparison.Ordinal) != true || ran.Count > 0) yield return $"with another one-time start it said {threw} and ran {string.Join(" | ", ran)}";

        // No memory test entry: refused in plain words.
        BootDisk.TestOnlyMemDiag = false;
        threw = null;
        try { step.Check(Op("nextRestart")); } catch (RigException e) { threw = e.Message; }
        if (threw?.Contains("Windows Memory Diagnostic") != true) yield return $"with no memory test entry it said {threw}";
        threw = null;
        try { step.Check(Op("tomorrow")); } catch (RigException e) { threw = e.Message; }
        if (threw != "when must be nextRestart or restartNow.") yield return $"a wrong when said {threw}";
    }

    static IEnumerable<string> RestartNow()
    {
        var ran = StandIn();
        var step = new MemoryTestStep();
        var op = step.Check(Op("restartNow")).Op;
        if (step.Preview(op) != "Next restart: Starts Windows\nRestart: in 1 minute, with Cancel") yield return $"the preview reads {step.Preview(op)}";
        var back = step.Apply(op);
        if (string.Join(" | ", ran) != "bcdedit.exe /bootsequence {memdiag} | shutdown.exe /r /t 60") yield return $"apply ran {string.Join(" | ", ran)}";
        ran.Clear();
        step.Undo(op, back);
        if (string.Join(" | ", ran) != "shutdown.exe /a | bcdedit.exe /bootsequence {memdiag} /remove") yield return $"Cancel ran {string.Join(" | ", ran)}";

        // Nothing waiting any more (it already restarted) is fine for Cancel.
        ran = StandIn(new() { ["shutdown.exe /a"] = 1116 });
        back = step.Apply(op);
        string? threw = null;
        try { step.Undo(op, back); } catch (RigException e) { threw = e.Message; }
        if (threw != null) yield return $"Cancel with nothing waiting said {threw}";

        // A restart already waiting: the test comes off again and nothing is set.
        ran = StandIn(new() { ["shutdown.exe /r"] = 1190 });
        threw = null;
        try { step.Apply(op); } catch (RigException e) { threw = e.Message; }
        if (threw != "A restart or shut down is already waiting on this PC, so Rig set nothing." || BootDisk.Sequence().Count != 0) yield return $"with a restart waiting it said {threw} and left {string.Join(",", BootDisk.Sequence())}";
        if (string.Join(" | ", ran) != "bcdedit.exe /bootsequence {memdiag} | shutdown.exe /r /t 60 | bcdedit.exe /bootsequence {memdiag} /remove") yield return $"with a restart waiting it ran {string.Join(" | ", ran)}";
    }

    static IEnumerable<string> PlanRestart()
    {
        var ran = StandIn();
        var step = new RestartStep();
        var found = step.Check(new JsonObject { ["name"] = RestartStep.OpName, ["extra"] = "dropped" });
        if (found.Tier != 3 || found.Op.ToJsonString() != "{\"name\":\"restart\"}" || found.MayChange is { Count: > 0 }) yield return $"the check: tier {found.Tier}, op {found.Op.ToJsonString()}, may change {string.Join(",", found.MayChange ?? [])}";
        if (step.Preview(found.Op) != "Restart: in 1 minute, with Cancel") yield return $"the preview reads {step.Preview(found.Op)}";
        var back = step.Apply(found.Op);
        if (string.Join(" | ", ran) != "shutdown.exe /r /t 60") yield return $"apply ran {string.Join(" | ", ran)}";
        ran.Clear();
        step.Undo(found.Op, back);
        if (string.Join(" | ", ran) != "shutdown.exe /a") yield return $"Cancel ran {string.Join(" | ", ran)}";

        // Nothing waiting any more (it already restarted) is fine for Cancel.
        ran = StandIn(new() { ["shutdown.exe /a"] = 1116 });
        string? threw = null;
        try { step.Undo(found.Op, back); } catch (RigException e) { threw = e.Message; }
        if (threw != null) yield return $"Cancel with nothing waiting said {threw}";

        // A restart already waiting: nothing is set, in plain words.
        ran = StandIn(new() { ["shutdown.exe /r"] = 1190 });
        threw = null;
        try { step.Apply(found.Op); } catch (RigException e) { threw = e.Message; }
        if (threw != "A restart or shut down is already waiting on this PC, so Rig set nothing.") yield return $"with a restart waiting it said {threw}";
        if (ran.Any(r => r.StartsWith("bcdedit", StringComparison.Ordinal))) yield return $"it touched the boot settings: {string.Join(" | ", ran)}";
    }

    static IEnumerable<string> Approved()
    {
        if (!Native.IsAdmin()) { yield return $"{Skip}the self-test has no admin rights"; yield break; }
        var ran = StandIn();
        string root = CommandStore.AdminRoot + "-selftest-memtest-" + CommandStore.NewId();
        try
        {
            var store = new CommandStore(root, secured: true);
            var rig = new Commands(store, Environment.ProcessId, restorePoints: false) { TestOnlyElevatedApp = false };
            var step = new JsonObject { ["kind"] = "native", ["op"] = Op("nextRestart") };
            var p = rig.Handle("step.preview", new JsonObject { ["step"] = step });
            if (p["outcome"]?.ToString() != "ready") { yield return $"the preview: {p.ToJsonString()}"; yield break; }
            if (p["verdict"]?["admin"]?.GetValue<bool>() != true || Json.Num(p["verdict"]?["tier"], 0) != 3) yield return $"the verdict: {p["verdict"]?.ToJsonString()}";
            if (p["read"]?.ToString() != "Next restart: Starts Windows") yield return $"the preview reads {p["read"]}";
            var early = rig.Handle("step.apply", new JsonObject { ["nonce"] = p["nonce"]?.ToString() });
            if (early["outcome"]?.ToString() != "declined" || ran.Count > 0) yield return $"it ran before Windows' prompt: {early.ToJsonString()}";
            var person = Person.Find(Environment.ProcessId);
            string file = Path.Combine(store.Work, "approve.json");
            File.WriteAllText(file, new JsonObject { ["nonce"] = p["nonce"]?.ToString(), ["owner"] = person.Sid }.ToJsonString());
            if (Commands.ApproveFromFile(file, p["hash"]?.ToString(), store) != RecorderSetup.Ok) { yield return "it couldn't be approved"; yield break; }
            var a = rig.Handle("step.apply", new JsonObject { ["nonce"] = p["nonce"]?.ToString() });
            if (a["outcome"]?.ToString() != "applied") { yield return $"the apply: {a.ToJsonString()}"; yield break; }
            if (a["result"]?["after"]?.ToString() != "Next restart: Tests memory, then starts Windows") yield return $"the result reads {a["result"]?["after"]}";
            if (!ran.SequenceEqual(["bcdedit.exe /bootsequence {memdiag}"])) yield return $"apply ran {string.Join(" | ", ran)}";
            ran.Clear();
            var u = rig.Handle("step.undo", new JsonObject { ["id"] = a["undo"]?["id"]?.ToString() });
            if (u["outcome"]?.ToString() != "undone" || !ran.SequenceEqual(["bcdedit.exe /bootsequence {memdiag} /remove"])) yield return $"the undo: {u.ToJsonString()}, ran {string.Join(" | ", ran)}";
        }
        finally { try { Directory.Delete(root, recursive: true); } catch { } }
    }

    static JsonObject Disk(string style) => new() { ["number"] = 0L, ["style"] = style, ["serial"] = "S3Z9NB0K123456", ["name"] = "Samsung SSD 860 EVO 500GB" };
    static JsonObject GptOp(long disk = 0, string serial = "S3Z9NB0K123456") => new() { ["name"] = ConvertToGptStep.OpName, ["disk"] = disk, ["serial"] = serial };

    static IEnumerable<string> Gpt()
    {
        var ran = StandIn();
        BootDisk.TestOnlyMode = "legacy";
        BootDisk.TestOnlyDisk = Disk("mbr");
        var step = new ConvertToGptStep();
        string? Refused(JsonObject op) { try { step.Check(op); return null; } catch (RigException e) { return e.Message; } }

        Firmware.TestOnlyEncryption = "on";
        if (Refused(GptOp())?.Contains("Drive encryption (BitLocker or device encryption) is on") != true) yield return $"with encryption on it said {Refused(GptOp())}";
        Firmware.TestOnlyEncryption = "not known";
        if (Refused(GptOp()) is not string unsure || !unsure.Contains("Rig couldn't tell whether drive encryption") || !unsure.Contains("make sure your recovery key is saved")) yield return $"with encryption not known it said {Refused(GptOp())}";
        Firmware.TestOnlyEncryption = "off";
        if (Refused(GptOp(serial: "OTHER")) != "The disk Windows starts from isn't the one you looked at, so Rig changed nothing. Look again.") yield return $"another disk: {Refused(GptOp(serial: "OTHER"))}";
        if (Refused(GptOp(disk: 64)) != "disk must be Windows' number for the system disk.") yield return $"disk 64: {Refused(GptOp(disk: 64))}";
        BootDisk.TestOnlyMode = "uefi";
        if (Refused(GptOp())?.StartsWith("Windows already starts the modern way", StringComparison.Ordinal) != true) yield return $"in UEFI mode: {Refused(GptOp())}";
        BootDisk.TestOnlyMode = "legacy";

        var found = step.Check(GptOp());
        if (found.Tier != 3 || found.MayChange is not ["bcd"]) yield return $"the check: tier {found.Tier}, may change {string.Join(",", found.MayChange ?? [])}";
        if (!step.Preview(found.Op).StartsWith("Disk 0 (Samsung SSD 860 EVO 500GB): MBR\nBoot mode: legacy BIOS\nDrive encryption on drive ", StringComparison.Ordinal)) yield return $"the preview reads {step.Preview(found.Op)}";
        if (ran.Count > 0) yield return $"the check ran {string.Join(" | ", ran)}";

        // The check before fails: no conversion runs.
        ran = StandIn(new() { ["mbr2gpt.exe /validate"] = 7 });
        BootDisk.TestOnlyMode = "legacy";
        string? threw = null;
        try { step.Apply(found.Op); } catch (RigException e) { threw = e.Message; }
        if (threw?.StartsWith("The disk's layout doesn't fit", StringComparison.Ordinal) != true || !threw.EndsWith("Nothing changed.", StringComparison.Ordinal) || ran.Count != 1) yield return $"a failed check said {threw} and ran {string.Join(" | ", ran)}";

        // The check passes: it converts the disk the op names, with its logs in a folder of Rig's own.
        ran = StandIn();
        BootDisk.TestOnlyRun = (exe, args) =>
        {
            ran.Add($"{exe} {string.Join(" ", args)}");
            if (args[0] == "/convert") BootDisk.TestOnlyDisk = Disk("gpt");
            return (0, "");
        };
        if (step.Verify(found.Op) == null) yield return "an MBR disk read back as converted";
        step.Apply(found.Op);
        if (ran.Count != 2 || !ran[0].StartsWith("mbr2gpt.exe /validate /disk:0 /logs:", StringComparison.Ordinal) || !ran[1].StartsWith("mbr2gpt.exe /convert /disk:0 /logs:", StringComparison.Ordinal) || !ran.All(r => r.EndsWith(" /allowFullOS", StringComparison.Ordinal)) || !ran[1].Contains("Rig-mbr2gpt-"))
            yield return $"apply ran {string.Join(" | ", ran)}";
        if (step.Verify(found.Op) != null) yield return $"after the conversion it reads {step.Verify(found.Op)}";
        threw = null;
        try { step.Undo(found.Op, []); } catch (RigException e) { threw = e.Message; }
        if (threw?.StartsWith("The disk can't go back to MBR", StringComparison.Ordinal) != true) yield return $"undo said {threw}";
    }

    static IEnumerable<string> MayChange()
    {
        Sentinels.Reading Of(string boot, string? once)
        {
            var r = new Sentinels.Reading();
            var bcd = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase) { ["boot settings"] = boot };
            if (once != null) bcd[Sentinels.OneTimeBoot] = once;
            r["bcd"] = bcd;
            r["run"] = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            return r;
        }
        var before = Of("A", null);
        string Hits(Sentinels.Reading after, IReadOnlyCollection<string>? may) => string.Join(",", Sentinels.Differences(before, after, [], null, may).Select(d => $"{d.Sentinel}/{d.Item}"));
        if (Hits(Of("A", "X"), null) != "bcd/one-time boot") yield return $"a new one-time boot with no leave: {Hits(Of("A", "X"), null)}";
        if (Hits(Of("A", "X"), ["bcd/one-time boot"]) != "") yield return $"the memory test's own item: {Hits(Of("A", "X"), ["bcd/one-time boot"])}";
        if (Hits(Of("B", "X"), ["bcd/one-time boot"]) != "bcd/boot settings") yield return $"anything else in the boot settings: {Hits(Of("B", "X"), ["bcd/one-time boot"])}";
        if (Hits(Of("B", "X"), ["bcd"]) != "") yield return $"the conversion's whole store: {Hits(Of("B", "X"), ["bcd"])}";
    }
}
