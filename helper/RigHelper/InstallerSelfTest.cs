// --selftest checks for the installer step and Safe Mode at the next start, through the same preview, Windows'
// approval, apply and undo as any admin step. The installer runs against a stand-in downloads folder, a stand-in signer
// and a stand-in start, then once for real with a program Microsoft signed, where the runner has one. Safe Mode runs
// against a stand-in boot setting, then for real on the runner, which it always puts back as it found it.

using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace Rig.Helper;

static class InstallerSelfTest
{
    static string Root(string what) => CommandStore.AdminRoot + $"-selftest-{what}-" + CommandStore.NewId();
    static string Sha(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
    static byte[] Exe(string? signedBy) => Encoding.Latin1.GetBytes("MZ test installer " + (signedBy == null ? "" : "signed:" + signedBy));

    /// A test file "is signed" in itself by whoever its text names after `signed:`.
    static string? FakeSigner(string file)
    {
        string text = Encoding.Latin1.GetString(File.ReadAllBytes(file));
        int at = text.IndexOf("signed:", StringComparison.Ordinal);
        return at < 0 ? null : text[(at + 7)..].TrimEnd();
    }

    static void Write(string path, byte[] bytes)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path, bytes);
    }

    /// A download's record as Commands keeps it for an applied download step.
    static string Record(CommandStore store, string url, JsonObject back, bool undone = false)
    {
        string id = CommandStore.NewId();
        store.NewRecord(id);
        var rec = new JsonObject
        {
            ["id"] = id, ["at"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), ["admin"] = false,
            ["step"] = new JsonObject { ["kind"] = "native", ["op"] = new JsonObject { ["name"] = DownloadStep.OpName, ["url"] = url, ["what"] = "A test download" } },
            ["back"] = back,
        };
        if (undone) rec["undone"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        store.SaveRecord(id, rec);
        return id;
    }

    static bool Approve(CommandStore store, JsonNode preview)
    {
        string file = Path.Combine(store.Work, "approve.json");
        File.WriteAllText(file, new JsonObject { ["nonce"] = preview["nonce"]?.ToString(), ["owner"] = Person.Find(Environment.ProcessId).Sid }.ToJsonString());
        return Commands.ApproveFromFile(file, preview["hash"]?.ToString(), store) == RecorderSetup.Ok;
    }

    static JsonObject Step(JsonObject op) => new() { ["kind"] = "native", ["op"] = op };
    static JsonObject Install(string place) => Step(new JsonObject { ["name"] = RunInstallerStep.OpName, ["place"] = place, ["what"] = "Intel RST 17.11 for the Z370-A PRO" });

    /// What ran for real on this runner, for the self-test's output, and the problems found.
    public static (JsonObject Summary, List<string> Problems) Run()
    {
        var summary = new JsonObject();
        if (!OperatingSystem.IsWindows() || !Native.IsAdmin()) return (new JsonObject { ["skipped"] = "the self-test has no admin rights" }, []);
        List<string> problems = [.. Installers(summary).Select(p => $"installer: {p}"), .. SafeMode(summary).Select(p => $"safe mode: {p}")];
        return (summary, problems);
    }

    // ----- runInstaller -----

    static IEnumerable<string> Installers(JsonObject summary)
    {
        var problems = new List<string>();
        string storeRoot = Root("installer"), downloads = Root("installer-downloads"), copies = Root("installer-copies");
        var started = new List<(string Exe, IReadOnlyList<string> Args, string Dir)>();
        var installer = new Installer(downloads, copies, FakeSigner, (exe, args, dir, _) => { started.Add((exe, args, dir)); return new Started(true, 0); }, 1);
        Installer.TestOnly = installer;
        string folder = DownloadRules.Folder;
        try
        {
            var store = new CommandStore(storeRoot, secured: true);
            var rig = new Commands(store, Environment.ProcessId, restorePoints: false) { TestOnlyElevatedApp = false };
            string Refused(JsonObject step) => rig.Handle("step.preview", new JsonObject { ["step"] = step })["verdict"]?["refused"]?.ToString() ?? "(not refused)";
            void Refuses(string what, JsonObject step, string says)
            {
                string got = Refused(step);
                if (!got.Contains(says, StringComparison.Ordinal)) problems.Add($"{what}: {got}");
            }

            // A zip Rig downloaded and unpacked, with a DLL someone put beside its installer since.
            byte[] setup = Exe("Intel Corporation"), data = Encoding.ASCII.GetBytes("installer data");
            string pack = Path.Combine(downloads, "download.msi.com", "intel_rst");
            Write(Path.Combine(pack, "x64", "SetupRST.exe"), setup);
            Write(Path.Combine(pack, "data.bin"), data);
            Write(Path.Combine(pack, "x64", "version.dll"), Exe(null));
            Record(store, "https://download.msi.com/dvr_exe/mb/intel_rst.zip", new JsonObject
            {
                ["sha256"] = new string('a', 64), ["bytes"] = 1,
                ["unpacked"] = new JsonArray(new JsonObject { ["path"] = @"x64\SetupRST.exe", ["sha256"] = Sha(setup), ["signer"] = "Intel Corporation" }, new JsonObject { ["path"] = "data.bin", ["sha256"] = Sha(data) }),
            });
            string place = $@"{folder}\download.msi.com\intel_rst\x64\SetupRST.exe";

            var p = rig.Handle("step.preview", new JsonObject { ["step"] = Install(place) });
            if (p["outcome"]?.ToString() != "ready" || Json.Num(p["verdict"]?["tier"], 0) != 3 || p["verdict"]?["admin"]?.GetValue<bool>() != true) { problems.Add($"the preview: {p.ToJsonString()}"); return problems; }
            if (p["read"]?.ToString() is not string read || !read.StartsWith($@"SetupRST.exe in {folder}\download.msi.com\intel_rst\x64" + "\n", StringComparison.Ordinal) || !read.Contains("Signed by Intel Corporation, as when Rig downloaded it.") || !read.EndsWith($"SHA-256 {Sha(setup)[..12]}.", StringComparison.Ordinal))
                problems.Add($"the preview reads {p["read"]}");
            var early = rig.Handle("step.apply", new JsonObject { ["nonce"] = p["nonce"]?.ToString() });
            if (early["outcome"]?.ToString() != "declined" || started.Count != 0) problems.Add($"it started before Windows' prompt approved it: {early.ToJsonString()}");
            if (!Approve(store, p)) { problems.Add("it couldn't be approved"); return problems; }
            var a = rig.Handle("step.apply", new JsonObject { ["nonce"] = p["nonce"]?.ToString() });
            if (a["outcome"]?.ToString() != "applied") { problems.Add($"the apply: {a.ToJsonString()}"); return problems; }
            if (a["result"]?["output"]?.ToString() != "The installer finished without an error (exit code 0).") problems.Add($"the result says {a["result"]?["output"]}");
            // What ran is a copy in a folder only admins can change, with no arguments, and nothing else from beside it.
            if (started.Count != 1 || started[0].Args.Count != 0 || !started[0].Exe.StartsWith(Path.GetFullPath(copies) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !started[0].Exe.EndsWith(@"\x64\SetupRST.exe", StringComparison.OrdinalIgnoreCase))
                problems.Add($"it started {string.Join("; ", started.Select(s => $"{s.Exe} {string.Join(' ', s.Args)}"))}");
            else
            {
                string copied = Path.GetDirectoryName(Path.GetDirectoryName(started[0].Exe)!)!;
                if (!File.ReadAllBytes(started[0].Exe).SequenceEqual(setup) || !File.Exists(Path.Combine(copied, "data.bin"))) problems.Add("the copy it started isn't the download's files");
                if (File.Exists(Path.Combine(copied, "x64", "version.dll"))) problems.Add("a DLL put beside the installer since was copied with it");
                if (!AdminFile.Trusted(started[0].Exe)) problems.Add("the copy it started is in a folder someone other than an admin could change");
            }
            var u = rig.Handle("step.undo", new JsonObject { ["id"] = a["undo"]?["id"]?.ToString() });
            if (u["outcome"]?.ToString() == "undone" || u["error"]?.ToString()?.Contains("Rig can't undo what an installer does") != true) problems.Add($"undoing an installer: {u.ToJsonString()}");

            // A single .msi download starts with Windows' own msiexec /i and nothing more.
            byte[] msi = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, .. Encoding.ASCII.GetBytes(" signed:Intel Corporation")];
            Write(Path.Combine(downloads, "downloadmirror.intel.com", "Optane.msi"), msi);
            Record(store, "https://downloadmirror.intel.com/1/Optane.msi", new JsonObject { ["sha256"] = Sha(msi), ["bytes"] = msi.Length, ["signer"] = "Intel Corporation", ["unpacked"] = new JsonArray() });
            started.Clear();
            installer.Run(installer.Find(store.Records(), $@"{folder}\downloadmirror.intel.com\Optane.msi"));
            if (started.Count != 1 || !string.Equals(started[0].Exe, Path.Combine(Environment.SystemDirectory, "msiexec.exe"), StringComparison.OrdinalIgnoreCase) || started[0].Args.Count != 2 || started[0].Args[0] != "/i" || !started[0].Args[1].EndsWith(@"\Optane.msi", StringComparison.OrdinalIgnoreCase))
                problems.Add($"an .msi started as {string.Join("; ", started.Select(s => $"{s.Exe} {string.Join(' ', s.Args)}"))}");

            // Refused: no record, not an installer, a file changed since, another signer, no signature, a link.
            Refuses("a file no download kept", Install($@"{folder}\download.msi.com\intel_rst\x64\Other.exe"), Installer.NoRecord);
            Refuses("a script", Install($@"{folder}\download.msi.com\intel_rst\install.bat"), Installer.KindWords);
            Refuses("a place outside the downloads folder", Install(@"C:\Windows\System32\cmd.exe"), Installer.PlaceWords);
            File.AppendAllText(Path.Combine(pack, "x64", "SetupRST.exe"), "x");
            Refuses("a changed file", Install(place), "SetupRST.exe has changed since Rig downloaded it");
            File.WriteAllBytes(Path.Combine(pack, "x64", "SetupRST.exe"), setup);
            void Signed(string name, byte[] bytes, string says)
            {
                Write(Path.Combine(downloads, "downloadmirror.intel.com", name), bytes);
                Record(store, $"https://downloadmirror.intel.com/1/{name}", new JsonObject { ["sha256"] = Sha(bytes), ["bytes"] = bytes.Length, ["signer"] = "Intel Corporation", ["unpacked"] = new JsonArray() });
                Refuses($"{name}", Install($@"{folder}\downloadmirror.intel.com\{name}"), says);
            }
            Signed("Unlisted.exe", Exe("Evil Corp"), "Unlisted.exe is signed by Evil Corp, who isn't one of the makers Rig knows");
            Signed("Other.exe", Exe("NVIDIA Corporation"), "Other.exe is signed by NVIDIA Corporation now, not by Intel Corporation as when Rig downloaded it");
            Signed("Unsigned.exe", Exe(null), "Unsigned.exe has no valid signature of its own");
            byte[] old = Exe("Intel Corporation");
            Write(Path.Combine(downloads, "downloadmirror.intel.com", "Old.exe"), old);
            Record(store, "https://downloadmirror.intel.com/1/Old.exe", new JsonObject { ["sha256"] = Sha(old), ["bytes"] = old.Length, ["unpacked"] = new JsonArray() });
            Refuses("a download from before Rig noted its signer", Install($@"{folder}\downloadmirror.intel.com\Old.exe"), "doesn't say who signed Old.exe");
            Write(Path.Combine(downloads, "downloadmirror.intel.com", "Undone.exe"), old);
            Record(store, "https://downloadmirror.intel.com/1/Undone.exe", new JsonObject { ["sha256"] = Sha(old), ["signer"] = "Intel Corporation", ["unpacked"] = new JsonArray() }, undone: true);
            Refuses("a download that was undone", Install($@"{folder}\downloadmirror.intel.com\Undone.exe"), Installer.NoRecord);
            string elsewhere = Path.Combine(copies + "-target", "SetupRST.exe");
            Write(elsewhere, setup);
            string link = Path.Combine(pack, "x64", "SetupRST.exe");
            File.Delete(link);
            bool linked = false;
            try { File.CreateSymbolicLink(link, elsewhere); linked = true; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            if (linked) Refuses("a link in place of the file", Install(place), "points somewhere else now");
            File.Delete(link);
            File.WriteAllBytes(link, setup);

            // Checked again as it copies and right before it starts: a file swapped after the card, or a file beside it changed.
            var kept = installer.Find(store.Records(), place);
            File.AppendAllText(Path.Combine(pack, "data.bin"), "changed");
            started.Clear();
            try { installer.Run(kept); problems.Add("it started with a file beside the installer changed since the download"); }
            catch (RigException e) { if (!e.Message.Contains("data.bin has changed since Rig downloaded it")) problems.Add($"a changed file beside the installer: {e.Message}"); }
            File.WriteAllBytes(Path.Combine(pack, "data.bin"), data);
            File.WriteAllBytes(link, Exe("Intel Corporation, swapped"));
            try { installer.Run(kept); problems.Add("it started a file swapped after the card"); }
            catch (RigException e) { if (!e.Message.Contains("has changed since Rig downloaded it")) problems.Add($"a swapped installer: {e.Message}"); }
            if (started.Count != 0) problems.Add("something started after a refusal");

            // The same op as packages/core/test/installer.test.ts, pinned to the same fingerprint.
            var pinned = new RunInstallerStep().Check(new JsonObject { ["name"] = RunInstallerStep.OpName, ["place"] = @"c:\rig\downloads\Download.MSI.com\intel_rst_w10\SetupRST.exe", ["what"] = "Intel RST 17.11 for the Z370-A PRO", ["args"] = "/quiet" });
            if (new NativeOpStep(RunInstallerStep.OpName, pinned.Op).Hash() is var print && print != "1f4264ad7e1bb5e38cd94d217a828fb7f865b58f118edd781550351c329f936b") problems.Add($"the fingerprint is {print}, not the app's: {pinned.Op.ToJsonString()}");

            problems.AddRange(RealStart(summary));
        }
        catch (Exception e) { problems.Add($"it stopped: {e.Message}"); }
        finally
        {
            Installer.TestOnly = null;
            foreach (string dir in new[] { storeRoot, downloads, copies, copies + "-target" }) try { Directory.Delete(dir, recursive: true); } catch { }
        }
        return problems;
    }

    /// Starts a program a listed maker signed in itself, as a download Rig kept, through the real copy, signature check and
    /// start. vswhere (Visual Studio's own finder, on CI's runners) only prints and exits.
    static IEnumerable<string> RealStart(JsonObject summary)
    {
        string[] candidates =
        [
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft Visual Studio", "Installer", "vswhere.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "dotnet", "dotnet.exe"),
        ];
        var seen = candidates.Where(File.Exists).Select(c => (Path: c, Who: Signature.Embedded(c))).ToList();
        summary["realStart"] = $"skipped: no program here is signed in itself by a maker on Rig's list ({(seen.Count == 0 ? "none of " + string.Join(", ", candidates.Select(Path.GetFileName)) + " is here" : string.Join("; ", seen.Select(c => $"{Path.GetFileName(c.Path)} by {c.Who ?? "no one"}")))}); the start was checked through the stand-in";
        var (program, signer) = seen.FirstOrDefault(c => c.Who != null && DownloadRules.Signers.Contains(c.Who));
        if (program == null) return [];
        string name = Path.GetFileName(program);
        string downloads = Root("installer-real"), copies = Root("installer-real-copies");
        try
        {
            byte[] bytes = File.ReadAllBytes(program);
            Write(Path.Combine(downloads, "download.microsoft.com", name), bytes);
            var real = new Installer(downloads, copies, Signature.Embedded, Installer.Start, 1);
            var kept = new KeptInstaller("selftest", Path.Combine(downloads, "download.microsoft.com"), name, Sha(bytes), signer!, [(name, Sha(bytes))]);
            if (real.Look(kept).Problem is string problem) return [$"{name}, signed by {signer}, reads as: {problem}"];
            var s = real.Run(kept);
            summary["realStart"] = $"started a copy of {program}, signed by {signer}: {Installer.Says(s, 1)}";
            return s.Ended && Installer.Says(s, 1).Contains($"exit code {s.Exit}") ? [] : [$"{name} {(s.Ended ? $"ended as: {Installer.Says(s, 1)}" : "was still running after a minute")}"];
        }
        catch (RigException e) { return [$"{name} didn't start: {e.Message}"]; }
        finally
        {
            foreach (string dir in new[] { downloads, copies }) try { Directory.Delete(dir, recursive: true); } catch { }
        }
    }

    // ----- safeMode -----

    sealed class MemoryBcd(string? value) : IBcd
    {
        public string? Value = value;
        public string? SafeBoot() => Value;
        public void SetMinimal() => Value = "minimal";
        public void Delete() => Value = null;
    }

    static IEnumerable<string> SafeMode(JsonObject summary)
    {
        var problems = new List<string>();
        var bcd = new MemoryBcd(null);
        SafeModeStep.TestOnlyBcd = bcd;
        Firmware.TestOnlyEncryption = "on";
        string root = Root("safemode");
        try
        {
            var store = new CommandStore(root, secured: true);
            var rig = new Commands(store, Environment.ProcessId, restorePoints: false) { TestOnlyElevatedApp = false };
            JsonNode Preview(bool on) => rig.Handle("step.preview", new JsonObject { ["step"] = Step(new JsonObject { ["name"] = SafeModeStep.OpName, ["on"] = on }) });
            JsonNode Applied(bool on)
            {
                var p = Preview(on);
                if (p["outcome"]?.ToString() != "ready" || !Approve(store, p)) return p;
                return rig.Handle("step.apply", new JsonObject { ["nonce"] = p["nonce"]?.ToString() });
            }

            var p = Preview(true);
            if (p["outcome"]?.ToString() != "ready" || Json.Num(p["verdict"]?["tier"], 0) != 3 || p["verdict"]?["admin"]?.GetValue<bool>() != true) { problems.Add($"the preview: {p.ToJsonString()}"); return problems; }
            if (p["read"]?.ToString() != $"Next restart: Windows as usual\nDrive encryption on drive {Firmware.SystemDrive()} on") problems.Add($"the preview reads {p["read"]}");
            var early = rig.Handle("step.apply", new JsonObject { ["nonce"] = p["nonce"]?.ToString() });
            if (early["outcome"]?.ToString() != "declined" || bcd.Value != null) problems.Add($"it changed before Windows' prompt approved it: {early.ToJsonString()}");
            var a = Applied(true);
            if (a["outcome"]?.ToString() != "applied" || bcd.Value != "minimal" || a["result"]?["after"]?.ToString()?.StartsWith("Next restart: Safe Mode (minimal)\n", StringComparison.Ordinal) != true) problems.Add($"turning it on: {a.ToJsonString()}, reads {bcd.Value}");
            if (SafeModeStep.State()["next"]?.GetValue<bool>() != true) problems.Add($"the state reads {SafeModeStep.State().ToJsonString()} with it on");
            var again = Applied(true);
            if (again["outcome"]?.ToString() == "applied" || again["error"]?.ToString()?.Contains("already starts in Safe Mode") != true || bcd.Value != "minimal") problems.Add($"turning it on twice: {again.ToJsonString()}");
            var u = rig.Handle("step.undo", new JsonObject { ["id"] = a["undo"]?["id"]?.ToString() });
            if (u["outcome"]?.ToString() != "undone" || bcd.Value != null) problems.Add($"the undo: {u.ToJsonString()}, reads {bcd.Value}");
            bcd.Value = "network";
            var other = Applied(false);
            if (other["outcome"]?.ToString() == "applied" || other["error"]?.ToString()?.Contains("another kind of Safe Mode") != true || bcd.Value != "network") problems.Add($"another kind of Safe Mode: {other.ToJsonString()}, reads {bcd.Value}");
            bcd.Value = null;
            foreach (var bad in new JsonNode?[] { "true", 1, null })
                if (rig.Handle("step.check", new JsonObject { ["step"] = Step(new JsonObject { ["name"] = SafeModeStep.OpName, ["on"] = bad?.DeepClone() }) })["verdict"]?["status"]?.ToString() != "refused") problems.Add($"on: {bad?.ToJsonString() ?? "null"} was allowed");

            // The same ops as packages/core/test/installer.test.ts, pinned to the same fingerprints.
            foreach (var (on, want) in new[] { (true, "1ecdbf41cdbe843cfad5fc3f87be507abb60635fb59fc1a5d46b694fbf71ce1b"), (false, "5569304bd433d5034c322152fb3be594e905360453b0b6930f5279f99203b802") })
            {
                var c = new SafeModeStep().Check(new JsonObject { ["name"] = SafeModeStep.OpName, ["on"] = on, ["element"] = "testsigning" });
                if (new NativeOpStep(SafeModeStep.OpName, c.Op).Hash() is var print && print != want) problems.Add($"the fingerprint for on {on} is {print}, not the app's");
            }
        }
        catch (Exception e) { problems.Add($"the stand-in stopped: {e.Message}"); }
        finally
        {
            SafeModeStep.TestOnlyBcd = null;
            Firmware.TestOnlyEncryption = null;
            try { Directory.Delete(root, recursive: true); } catch { }
        }
        problems.AddRange(RealBoot(summary));
        return problems;
    }

    /// The runner's own boot setting, set and cleared through Rig's whole path, then left exactly as it was found.
    static IEnumerable<string> RealBoot(JsonObject summary)
    {
        var problems = new List<string>();
        var real = new Bcdedit();
        string? found;
        try { found = real.SafeBoot(); }
        catch (RigException e) { return [$"the runner's boot setting couldn't be read: {e.Message}"]; }
        // A runner already set to start in Safe Mode isn't one to change.
        summary["realBoot"] = found == null ? "set and cleared safeboot on the runner through the whole approval path" : $"skipped: the runner already has safeboot {found}";
        if (found != null) return [];
        string root = Root("safemode-real");
        try
        {
            var store = new CommandStore(root, secured: true);
            var rig = new Commands(store, Environment.ProcessId, restorePoints: false) { TestOnlyElevatedApp = false };
            var p = rig.Handle("step.preview", new JsonObject { ["step"] = Step(new JsonObject { ["name"] = SafeModeStep.OpName, ["on"] = true }) });
            if (p["outcome"]?.ToString() != "ready" || p["read"]?.ToString()?.StartsWith("Next restart: Windows as usual\n", StringComparison.Ordinal) != true || !Approve(store, p)) { problems.Add($"the runner's preview: {p.ToJsonString()}"); return problems; }
            // Changing the boot settings is the op's own change, so the watch on boot settings doesn't roll it back.
            var a = rig.Handle("step.apply", new JsonObject { ["nonce"] = p["nonce"]?.ToString() });
            if (a["outcome"]?.ToString() != "applied" || real.SafeBoot() != "minimal") problems.Add($"on the runner, turning it on: {a.ToJsonString()}, bcdedit reads {real.SafeBoot() ?? "nothing"}");
            if (SafeModeStep.State() is var state && (state["next"]?.GetValue<bool>() != true || state["now"]?.GetValue<bool>() != false)) problems.Add($"on the runner, the state reads {state.ToJsonString()}");
            var u = rig.Handle("step.undo", new JsonObject { ["id"] = a["undo"]?["id"]?.ToString() });
            if (u["outcome"]?.ToString() != "undone" || real.SafeBoot() != null) problems.Add($"on the runner, the undo: {u.ToJsonString()}, bcdedit reads {real.SafeBoot() ?? "nothing"}");
        }
        catch (Exception e) { problems.Add($"on the runner it stopped: {e.Message}"); }
        finally
        {
            try { if (real.SafeBoot() != null) real.Delete(); } catch (RigException e) { problems.Add($"the runner's boot setting couldn't be put back: {e.Message}"); }
            try { Directory.Delete(root, recursive: true); } catch { }
        }
        return problems;
    }
}
