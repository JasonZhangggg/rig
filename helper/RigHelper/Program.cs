// RigHelper: started by the Rig app (with admin rights when the person says
// Yes), it connects back to the app's private pipe and answers one JSON
// request per line. It reads sensors, the PC's parts, a few settings, the
// Windows event log and the busiest apps, and makes only the changes in Rig's
// fix catalog and the steps the person approved (Commands.cs). It quits when
// the app does. Run with --service it is Rig's background service instead:
// the recorder (RecorderService.cs), which also turns back on the protections
// Rig turned off for a while (Reverts.cs).

using System.Diagnostics;
using System.IO.Pipes;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Rig.Helper;

public static class Program
{
    public static async Task<int> Main(string[] args)
    {
        // Started by Rig's helper task (HelperTask.cs) with admin rights and no prompt. Anyone signed in as the person can
        // run that task, so this comes first and takes exactly the task's own command line, and no other mode.
        if (args.Length > 0 && args[0] == HelperTask.Flag)
            return HelperTask.ParseTaskArgs(args) is { } task ? await Serve(task.Pipe, task.Parent, task.AppExe) : 2;
        // RigHelper.exe --start-task --pipe <pipe> --parent <id>: the app, with no admin rights, asks for the task above.
        if (args.Length > 0 && args[0] == HelperTask.StartFlag) return HelperTask.Start(args);

        // RigHelper.exe --hello out.json: the helper's version and whether it sees PawnIO, with no sensors read.
        // CI checks an installed copy with it, where a full self-test would take minutes to answer one question.
        if (Arg(args, "--hello") is string helloFile)
        {
            await File.WriteAllTextAsync(helloFile, Handler.Hello()!.ToJsonString(Json.Options));
            return 0;
        }

        // RigHelper.exe --selftest out.json: reads everything once and writes it to a file.
        // Used by CI on a Windows runner, and handy for checking a PC by hand.
        // --only makes one part of it (CI runs the parts side by side): "reads", or "commands", "screen" or "act" of the
        // command runner's checks, or the checks with those words in their name.
        if (Arg(args, "--selftest") is string outFile)
        {
            // The self-test never runs the real bcdedit, mbr2gpt or shutdown for the boot ops: only their stand-ins.
            BootDisk.SelfTesting = true;
            // CI's runner may have User Account Control off. The self-test stands in Windows' usual values, and checks that
            // approval refuses the turned-down ones (CommandSelfTest).
            Commands.TestOnlyUac = n => n switch { "EnableLUA" => 1, "ConsentPromptBehaviorAdmin" => 5, "PromptOnSecureDesktop" => 1, _ => null };
            string? only = Arg(args, "--only");
            if (only is not (null or "reads"))
            {
                var (made, wrong) = CommandSelfTest.Run(only);
                var part = new JsonObject { ["commands"] = made, ["screen"] = new JsonObject { ["bench"] = ScreenSelfTest.Bench.DeepClone() } };
                if (wrong.Count > 0) part["checks"] = new JsonObject { ["error"] = string.Join("; ", wrong) };
                await File.WriteAllTextAsync(outFile, part.ToJsonString(new JsonSerializerOptions(Json.Options) { WriteIndented = true }));
                return wrong.Count > 0 ? 1 : 0;
            }
            using var hw0 = new Sensors(extra: true);
            var h = new Handler(hw0);
            var all = new JsonObject();
            long weekAgo = DateTimeOffset.UtcNow.AddDays(-7).ToUnixTimeMilliseconds();
            var calls = new (string method, JsonNode? p)[]
            {
                ("hello", null), ("inventory", null), ("facts", null), ("snapshot", null),
                ("events", new JsonObject { ["sinceMs"] = weekAgo }), ("processes", new JsonObject { ["top"] = 8 }),
                // Answers at once with the last scan (none yet on a fresh runner) and starts one in the background.
                ("storage", null),
                // The Devices tab's read, with the speakers and microphones and the printers, for the record.
                ("devices", null),
            };
            var sw0 = Stopwatch.StartNew(); var cms = new JsonObject();
            foreach (var (m, p) in calls)
            {
                sw0.Restart();
                try { all[m] = h.Handle(m, p); } catch (Exception e) { all[m] = new JsonObject { ["error"] = e.ToString() }; }
                cms[m] = sw0.ElapsedMilliseconds;
            }
            all["callMs"] = cms;
            var problems = SelfChecks(all, weekAgo).ToList();
            var sw = Stopwatch.StartNew(); var marks = new JsonObject(); void Mark(string n) { if (sw.ElapsedMilliseconds > 1500) marks[n] = sw.ElapsedMilliseconds; sw.Restart(); }
            problems.AddRange(StorageScan.SelfChecks());
            Mark("75 "+"problems.AddRangeStorageScan.SelfChecks");
            problems.AddRange(Cleanup.SelfChecks());
            Mark("76 "+"problems.AddRangeCleanup.SelfChecks");
            problems.AddRange(Reads.SelfChecks());
            Mark("77 "+"problems.AddRangeReads.SelfChecks");
            problems.AddRange(PcKind.SelfChecks());
            Mark("78 "+"problems.AddRangePcKind.SelfChecks");
            problems.AddRange(DiskList.SelfChecks());
            Mark("79 "+"problems.AddRangeDiskList.SelfChecks");
            problems.AddRange(StorageMode.SelfChecks());
            Mark("80 "+"problems.AddRangeStorageMode.SelfChecks");
            problems.AddRange(PciLink.SelfChecks());
            Mark("81 "+"problems.AddRangePciLink.SelfChecks");
            problems.AddRange(SmBios.SelfChecks());
            Mark("82 "+"problems.AddRangeSmBios.SelfChecks");
            foreach (var check in new[] { CpuId.SelfChecks(), CpuTopology.SelfChecks(), CpuMitigations.SelfChecks(), CpuPower.SelfChecks(), CpuFacts.SelfChecks(), PciTree.SelfChecks(), UsbTree.SelfChecks(), BoardFacts.SelfChecks(), WindowsFacts.SelfChecks(), ScreenFacts.SelfChecks(), BatteryFacts.SelfChecks(), NetFacts.SelfChecks(), SoundFacts.SelfChecks(), PsuFacts.SelfChecks(), FanFacts.SelfChecks() }) problems.AddRange(check);
            Mark("83 "+"foreach var check in new  CpuId.SelfChecks CpuTopo");
            problems.AddRange(Spd.SelfChecks());
            Mark("84 "+"problems.AddRangeSpd.SelfChecks");
            problems.AddRange(SpdRead.SelfChecks());
            Mark("85 "+"problems.AddRangeSpdRead.SelfChecks");
            problems.AddRange(RamFacts.SelfChecks());
            Mark("86 "+"problems.AddRangeRamFacts.SelfChecks");
            problems.AddRange(AmdMemory.SelfChecks());
            Mark("87 "+"problems.AddRangeAmdMemory.SelfChecks");
            problems.AddRange(DriveData.SelfChecks());
            Mark("88 "+"problems.AddRangeDriveData.SelfChecks");
            problems.AddRange(DriveFacts.SelfChecks());
            Mark("89 "+"problems.AddRangeDriveFacts.SelfChecks");
            // Every fact the parts' sheets list, read on this PC: each one has a value or says why not.
            try { all["partFacts"] = PartFacts.Now(hw0, null, problems); } catch (Exception e) { all["partFacts"] = new JsonObject { ["error"] = e.ToString() }; }
            Mark("91 "+"try  allpartFacts  PartFacts.Nowhw0 null problems ");
            var (apiChecks, apiProblems) = GpuApis.SelfTest();
            Mark("92 "+"var apiChecks apiProblems  GpuApis.SelfTest");
            all["gpuApis"] = apiChecks;
            Mark("93 "+"allgpuApis  apiChecks");
            problems.AddRange(apiProblems);
            Mark("94 "+"problems.AddRangeapiProblems");
            problems.AddRange(GpuScheduling.SelfChecks());
            Mark("95 "+"problems.AddRangeGpuScheduling.SelfChecks");
            problems.AddRange(GpuFacts.SelfChecks());
            Mark("96 "+"problems.AddRangeGpuFacts.SelfChecks");
            problems.AddRange(Nvml.SelfChecks());
            Mark("97 "+"problems.AddRangeNvml.SelfChecks");
            problems.AddRange(Smart.SelfChecks());
            Mark("98 "+"problems.AddRangeSmart.SelfChecks");
            problems.AddRange(Boots.SelfChecks());
            Mark("99 "+"problems.AddRangeBoots.SelfChecks");
            try { all["boots"] = Json.From(Boots.ReadNow()); } catch (Exception e) { all["boots"] = new JsonObject { ["error"] = e.ToString() }; }
            Mark("100 "+"try  allboots  Json.FromBoots.ReadNow  catch Excep");
            // Updates, virus protection, the firewall and backup, read in full (a facts request may answer before the first read is done).
            try
            {
                var started = Stopwatch.StartNew();
                all["security"] = Json.From(Security.ReadNow(null));
                if (all["security"]?["readAt"] is null) problems.Add("the safety read has no time");
                if (started.ElapsedMilliseconds > 20_000) problems.Add($"the safety read took {started.ElapsedMilliseconds / 1000} seconds");
            }
            catch (Exception e) { all["security"] = new JsonObject { ["error"] = e.ToString() }; }
            Mark("109 "+"catch Exception e  allsecurity  new JsonObject  er");
            problems.AddRange(Security.SelfChecks());
            Mark("110 "+"problems.AddRangeSecurity.SelfChecks");
            problems.AddRange(LogReads.SelfChecks(null));
            Mark("111 "+"problems.AddRangeLogReads.SelfChecksnull");
            problems.AddRange(ClearTempStep.SelfChecks());
            Mark("112 "+"problems.AddRangeClearTempStep.SelfChecks");
            problems.AddRange(AppUpdateStep.SelfChecks());
            Mark("113 "+"problems.AddRangeAppUpdateStep.SelfChecks");
            problems.AddRange(DevSetup.SelfChecks());
            Mark("114 "+"problems.AddRangeDevSetup.SelfChecks");
            problems.AddRange(FolderAccessStep.SelfChecks());
            Mark("115 "+"problems.AddRangeFolderAccessStep.SelfChecks");
            problems.AddRange(Space.SelfChecks());
            Mark("116 "+"problems.AddRangeSpace.SelfChecks");
            problems.AddRange(MoveFolderStep.SelfChecks());
            Mark("117 "+"problems.AddRangeMoveFolderStep.SelfChecks");
            all["moveFolder"] = MoveFolderStep.WholeNote;
            Mark("118 "+"allmoveFolder  MoveFolderStep.WholeNote");
            problems.AddRange(WindowsUpdateStep.SelfChecks());
            Mark("119 "+"problems.AddRangeWindowsUpdateStep.SelfChecks");
            problems.AddRange(Drivers.SelfChecks());
            Mark("120 "+"problems.AddRangeDrivers.SelfChecks");
            problems.AddRange(DiskSetupStep.SelfChecks());
            Mark("121 "+"problems.AddRangeDiskSetupStep.SelfChecks");
            problems.AddRange(BootDisk.SelfChecks());
            Mark("122 "+"problems.AddRangeBootDisk.SelfChecks");
            var (bootChecks, bootProblems) = BootDiskSelfTest.Run();
            Mark("123 "+"var bootChecks bootProblems  BootDiskSelfTest.Run");
            all["boot"] = bootChecks;
            Mark("124 "+"allboot  bootChecks");
            problems.AddRange(bootProblems);
            Mark("125 "+"problems.AddRangebootProblems");
            problems.AddRange(RestorePointStep.SelfChecks());
            Mark("126 "+"problems.AddRangeRestorePointStep.SelfChecks");
            problems.AddRange(DriveCareStep.SelfChecks());
            Mark("127 "+"problems.AddRangeDriveCareStep.SelfChecks");
            problems.AddRange(Checkup.SelfChecks());
            Mark("128 "+"problems.AddRangeCheckup.SelfChecks");
            problems.AddRange(Minidump.SelfChecks());
            Mark("129 "+"problems.AddRangeMinidump.SelfChecks");
            try { var c = Checkup.Read(null); all["checkup"] = new JsonObject { ["parts"] = new JsonArray(c.Select(kv => (JsonNode)$"{kv.Key}: {(kv.Value is JsonArray a ? a.Count.ToString() : kv.Value is JsonValue ? "read" : "object")}").ToArray()), ["defender"] = c["defender"]?.DeepClone() }; }
            catch (Exception e) { all["checkup"] = new JsonObject { ["error"] = e.ToString() }; }
            Mark("131 "+"catch Exception e  allcheckup  new JsonObject  err");
            try { all["minidumps"] = Minidump.OnThisPc(problems); } catch (Exception e) { all["minidumps"] = new JsonObject { ["error"] = e.ToString() }; }
            Mark("132 "+"try  allminidumps  Minidump.OnThisPcproblems  catc");
            problems.AddRange(DisplayStep.SelfChecks());
            Mark("133 "+"problems.AddRangeDisplayStep.SelfChecks");
            problems.AddRange(ExtraSensors.SelfChecks());
            Mark("134 "+"problems.AddRangeExtraSensors.SelfChecks");
            problems.AddRange(InputStep.SelfChecks());
            Mark("135 "+"problems.AddRangeInputStep.SelfChecks");
            problems.AddRange(DirectxStep.SelfChecks());
            Mark("136 "+"problems.AddRangeDirectxStep.SelfChecks");
            problems.AddRange(Audio.SelfChecks());
            Mark("137 "+"problems.AddRangeAudio.SelfChecks");
            problems.AddRange(BluetoothForgetStep.SelfChecks());
            Mark("138 "+"problems.AddRangeBluetoothForgetStep.SelfChecks");
            problems.AddRange(Printers.SelfChecks());
            Mark("139 "+"problems.AddRangePrinters.SelfChecks");
            problems.AddRange(Power.SelfChecks());
            Mark("140 "+"problems.AddRangePower.SelfChecks");
            problems.AddRange(Backup.SelfChecks());
            Mark("141 "+"problems.AddRangeBackup.SelfChecks");
            try { all["power"] = Power.Read(); } catch (Exception e) { all["power"] = new JsonObject { ["error"] = e.ToString() }; }
            Mark("142 "+"try  allpower  Power.Read  catch Exception e  allp");
            problems.AddRange(NetFixStep.SelfChecks());
            Mark("143 "+"problems.AddRangeNetFixStep.SelfChecks");
            problems.AddRange(Running.SelfChecks());
            Mark("144 "+"problems.AddRangeRunning.SelfChecks");
            problems.AddRange(AppProcessStep.SelfChecks());
            Mark("145 "+"problems.AddRangeAppProcessStep.SelfChecks");
            problems.AddRange(DownloadStep.SelfChecks());
            Mark("146 "+"problems.AddRangeDownloadStep.SelfChecks");
            var (installerChecks, installerProblems) = InstallerSelfTest.Run();
            Mark("147 "+"var installerChecks installerProblems  InstallerSe");
            all["installers"] = installerChecks;
            Mark("148 "+"allinstallers  installerChecks");
            problems.AddRange(installerProblems);
            Mark("149 "+"problems.AddRangeinstallerProblems");
            // The app asks this over the pipe as it starts, for its notice when Windows is still set to start in Safe Mode.
            try { if (h.Handle("safeMode.state", null) is not JsonObject { } safe || safe["now"] == null) problems.Add("safeMode.state didn't answer over the pipe"); }
            catch (Exception e) { problems.Add($"safeMode.state over the pipe: {e.Message}"); }
            Mark("152 "+"catch Exception e  problems.AddsafeMode.state over");
            problems.AddRange(NetworkCheck.SelfChecks(all));
            Mark("153 "+"problems.AddRangeNetworkCheck.SelfChecksall");
            // Test my PC: a small drive test and a few seconds of load, before the checks that count on timing.
            var (testChecks, testProblems) = PcTest.SelfTest();
            Mark("155 "+"var testChecks testProblems  PcTest.SelfTest");
            all["pcTest"] = testChecks;
            Mark("156 "+"allpcTest  testChecks");
            problems.AddRange(testProblems);
            Mark("157 "+"problems.AddRangetestProblems");
            var (gpuChecks, gpuProblems) = Gpu.SelfTest();
            Mark("158 "+"var gpuChecks gpuProblems  Gpu.SelfTest");
            all["gpu"] = gpuChecks;
            Mark("159 "+"allgpu  gpuChecks");
            problems.AddRange(gpuProblems);
            Mark("160 "+"problems.AddRangegpuProblems");
            var (firmwareChecks, firmwareProblems) = FirmwareSelfTest.Run();
            Mark("161 "+"var firmwareChecks firmwareProblems  FirmwareSelfT");
            all["firmware"] = firmwareChecks;
            Mark("162 "+"allfirmware  firmwareChecks");
            problems.AddRange(firmwareProblems);
            Mark("163 "+"problems.AddRangefirmwareProblems");
            // Starting the helper with admin rights and no prompt, through a test task of its own.
            var (taskChecks, taskProblems) = HelperTaskSelfTest.Run();
            Mark("165 "+"var taskChecks taskProblems  HelperTaskSelfTest.Ru");
            all["helperTask"] = taskChecks;
            Mark("166 "+"allhelperTask  taskChecks");
            problems.AddRange(taskProblems);
            Mark("167 "+"problems.AddRangetaskProblems");
            problems.AddRange(hw0.RestChecks());
            Mark("168 "+"problems.AddRangehw0.RestChecks");
            if (hw0.KeepingHistory() is int keeping and > 0) problems.Add($"{keeping} sensors would keep a day of readings in memory");
            // The background recorder's regular list reuses the graphics share it just read rather than reading Windows' counters again.
            if (all["processes"] is JsonArray)
            {
                int reads = Processes.GpuReads;
                Processes.Top(5, fresh: false);
                Processes.Top(5, fresh: false);
                if (Processes.GpuReads != reads) problems.Add($"the recorder's app list read the graphics counters {Processes.GpuReads - reads} more times within five minutes");
            }
            Mark("177 "+"");
            // The general command runner last: it runs PowerShell many times, and the checks above count on timing.
            if (only == null)
            {
                var (commandChecks, commandProblems) = CommandSelfTest.Run();
                all["commands"] = commandChecks;
                // How long looking at a window takes (ScreenSelfTest.SeeBench), for the record; it fails nothing.
                all["screen"] = new JsonObject { ["bench"] = ScreenSelfTest.Bench.DeepClone() };
                problems.AddRange(commandProblems);
            }
            Mark("186 "+"");
            // Protections that come back on by themselves, through a service installed for the test.
            var (revertChecks, revertProblems) = RevertSelfTest.Run();
            Mark("188 "+"var revertChecks revertProblems  RevertSelfTest.Ru");
            all["reverts"] = revertChecks;
            Mark("189 "+"allreverts  revertChecks");
            problems.AddRange(revertProblems);
            Mark("190 "+"problems.AddRangerevertProblems");
            // How long the readings LibreHardwareMonitor doesn't have take, for the record: they come with every reading, two seconds apart.
            all["extraSensors"] = new JsonObject { ["ms"] = Math.Round(hw0.ExtraMs, 2) };
            Mark("192 "+"allextraSensors  new JsonObject  ms  Math.Roundhw0");
            all["marks"] = marks;
            // Each sensor's id is worked out once, not with every reading.
            var (r1, r2) = (hw0.Readings(), hw0.Readings());
            if (r1.Count == r2.Count && r1.Zip(r2).Any(x => !ReferenceEquals(x.First.Id, x.Second.Id))) problems.Add("sensor ids are built again with every reading");
            if (problems.Count > 0) all["checks"] = new JsonObject { ["error"] = string.Join("; ", problems) };
            await File.WriteAllTextAsync(outFile, all.ToJsonString(new JsonSerializerOptions(Json.Options) { WriteIndented = true }));
            return all.Any(kv => kv.Value is JsonObject o && o["error"] != null) ? 1 : 0;
        }

        // The background recorder: run by Windows as a service, installed and removed by Rig's installer and Settings.
        if (args.Contains("--service"))
        {
            // The self-test installs the service under its own name, with its own folders and test rows.
            RecorderPaths.SelfTest = args.Contains(RecorderPaths.SelfTestFlag);
            System.ServiceProcess.ServiceBase.Run(new RecorderService());
            return 0;
        }
        // The installer also passes --pawnio <PawnIO's setup>, so the same prompt adds or removes PawnIO.
        // And --helper-task, so the same prompt sets up the task that starts the helper with no prompt when Rig opens.
        if (args.Contains("--install-recorder"))
        {
            if (Native.IsAdmin() && Arg(args, "--pawnio") is string pawnSetup) PawnIOSetup.Install(pawnSetup, RecorderSetup.SetupLog);
            if (args.Contains("--helper-task")) HelperTask.Install(Arg(args, "--app-dir"), RecorderSetup.SetupLog);
            return RecorderSetup.Install(Arg(args, "--app-dir"));
        }
        if (args.Contains("--uninstall-recorder"))
        {
            bool last = !RecorderSetup.OtherInstalls(Arg(args, "--app-dir")).Any();
            if (Native.IsAdmin() && Arg(args, "--pawnio") is string pawnSetup && last)
                PawnIOSetup.Uninstall(pawnSetup, RecorderSetup.SetupLog);
            if (args.Contains("--helper-task")) HelperTask.Uninstall(last, RecorderSetup.SetupLog);
            return RecorderSetup.Uninstall(Arg(args, "--app-dir"));
        }
        // RigHelper.exe --approve-script <file>: started behind Windows' permission prompt when the person approves a script in Rig.
        if (Arg(args, "--approve-script") is string approveFile) return ProbeStore.ApproveFromFile(approveFile, Arg(args, "--hash"));
        // RigHelper.exe --approve-step <file>: started the same way when the person approves a step that needs admin rights.
        // A Rig app from before native ops calls it --approve-command.
        if ((Arg(args, "--approve-step") ?? Arg(args, "--approve-command")) is string stepFile) return Commands.ApproveFromFile(stepFile, Arg(args, "--hash"));
        // RigHelper.exe --native-worker <file>: started by the helper with the person's own sign-in to make a native op (NativeSteps.cs).
        if (Arg(args, NativeWorker.Flag) is string workFile) return NativeWorker.Run(workFile, args.Contains(NativeWorker.SelfTestFlag));
        // RigHelper.exe --gpu-api <name>: started by the helper with the person's own sign-in to ask one graphics API (GpuApis.cs).
        if (Arg(args, GpuApis.Flag) is string gpuApi) return GpuApis.Work(gpuApi, args.Contains(GpuApis.WarpFlag));
        // RigHelper.exe --record-for 60 --data-dir <folder>: records in this process for a while, for the CI smoke test.
        if (Arg(args, "--record-for") is string secs && int.TryParse(secs, out int recordSecs) && Arg(args, "--data-dir") is string recordDir)
            return RecorderCore.RunFor(recordDir, Math.Clamp(recordSecs, 1, 3600));

        string? pipe = Arg(args, "--pipe");
        if (pipe == null || !int.TryParse(Arg(args, "--parent"), out int parent)) return 2;
        return await Serve(pipe, parent, null);
    }

    /// What the app asks for by itself while nobody does anything.
    static readonly HashSet<string> Regular = new(StringComparer.Ordinal) { "hello", "snapshot", "facts", "fix.read", "inventory", "events", "processes", "storage" };

    /// Connects to the Rig app's pipe and answers its calls until the app closes. Started by the app (through Windows'
    /// prompt, or limited) the app's process id is enough; started by the task, `appExe` is the Rig.exe the installer
    /// named, and the app must be that program, running as this account.
    static async Task<int> Serve(string pipe, int parent, string? appExe)
    {
        const string prefix = @"\\.\pipe\";
        if (!pipe.StartsWith(prefix, StringComparison.Ordinal)) return 2;

        Process app;
        try { app = Process.GetProcessById(parent); } catch { return 3; }

        using var client = new NamedPipeClientStream(".", pipe[prefix.Length..], PipeDirection.InOut, PipeOptions.Asynchronous);
        try { await client.ConnectAsync(15000); } catch { return 4; }

        // Only talk to the Rig app that started us.
        if (!Native.GetNamedPipeServerProcessId(client.SafePipeHandle.DangerousGetHandle(), out uint server) || server != parent) return 5;
        if (appExe != null && !HelperTask.Serves(appExe, Native.ProcessImage(parent), Native.ProcessUserSid(parent), Person.Mine())) return 5;

        using var cts = new CancellationTokenSource();
        app.EnableRaisingEvents = true;
        app.Exited += (_, _) => cts.Cancel();

        using var hw = new Sensors(extra: true);
        var rig = new Handler(hw, parent);
        GpuApis.AppPid = parent;
        long worked = Environment.TickCount64;
        var reader = new StreamReader(client, new UTF8Encoding(false));
        var writer = new StreamWriter(client, new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" };

        try
        {
            while (!cts.IsCancellationRequested)
            {
                string? line = await reader.ReadLineAsync(cts.Token);
                if (line == null) break;
                JsonNode? id = null;
                JsonObject reply;
                string called = "";
                try
                {
                    var req = JsonNode.Parse(line)!.AsObject();
                    id = req["id"]?.DeepClone();
                    called = req["method"]?.GetValue<string>() ?? "";
                    JsonNode? result = rig.Handle(called, req["params"]);
                    reply = new JsonObject { ["id"] = id, ["result"] = result };
                }
                catch (Exception e)
                {
                    reply = new JsonObject { ["id"] = id, ["error"] = new JsonObject { ["message"] = e is RigException ? e.Message : $"Rig's helper hit a problem: {e.Message}" } };
                }
                // Only a fresh helper can read a card whose driver was updated while this one ran (Sensors.cs). The app starts it
                // again on its next call. Never when that would bring up Windows' prompt (only the task starts one without it),
                // nor within five minutes of anything but the regular readings (a card may be open), nor while a test or a
                // Windows Update install runs. Its last answer says it's leaving, so the app starts the next one and no call fails.
                bool regular = Regular.Contains(called);
                if (!regular) worked = Environment.TickCount64;
                bool leaving = regular && hw.NeedsFreshStart && appExe != null && Environment.TickCount64 - worked > 300_000 && !PcTest.Busy && !WindowsUpdateStep.Working;
                if (leaving) reply["leaving"] = true;
                await writer.WriteLineAsync(reply.ToJsonString(Json.Options));
                if (leaving) break;
            }
        }
        catch (OperationCanceledException) { }
        catch (IOException) { }
        return 0;
    }

    /// Waiting for a card to read again after its driver changed: on a PC with one chip, and beside a chip built into the processor.
    static IEnumerable<string> CardChecks()
    {
        static SensorDto T(string chip, double? v) => new($"/{chip}/temperature/0", "gpu", "A chip", "temperature", "GPU Core", v, null, null);
        var one = new CardTemps();
        one.Saw([T("gpu-nvidia/0", null)]);
        one.DriverChanged();
        if (one.Any || one.Missing) yield return "a card with no reading before its first driver was waited for";
        one.Saw([T("gpu-nvidia/0", 40)]);
        one.DriverChanged();
        if (!one.Missing) yield return "a card that stopped reading after its driver changed wasn't missed";
        // The old driver out, then the new one in.
        one.DriverChanged();
        if (!one.Missing) yield return "a card was forgotten when its driver changed twice";
        one.Saw([T("gpu-nvidia/0", 41)]);
        if (one.Missing) yield return "a card that reads again was still missed";
        var two = new CardTemps();
        two.Saw([T("gpu-amd/0", 45), T("gpu-nvidia/0", 50)]);
        two.DriverChanged();
        two.Saw([T("gpu-amd/0", 45), T("gpu-nvidia/0", null)]);
        if (!two.Missing) yield return "a processor's own graphics stood in for the card that stopped reading";
        two.Saw([T("gpu-nvidia/0", 50)]);
        two.Saw([T("gpu-amd/0", 45), T("gpu-nvidia/0", 0)]);
        if (two.Missing) yield return "a laptop's card that went back to sleep was missed";
        var pair = new CardTemps();
        pair.Saw([T("gpu-amd/0", 45), T("gpu-amd/1", 60)]);
        pair.DriverChanged();
        pair.Saw([T("gpu-amd/0", 45)]);
        if (!pair.Missing) yield return "one of two chips by the same maker stood in for the other";
    }

    /// What the self-test holds the read-only log calls to: bounded lists, sane values, nothing older than asked for.
    static IEnumerable<string> SelfChecks(JsonObject all, long sinceMs)
    {
        if (all["events"] is JsonArray events)
        {
            if (events.Count > EventLogs.MaxEvents) yield return $"events returned {events.Count} entries";
            foreach (var e in events)
            {
                if (Json.Num(e?["t"], 0) < sinceMs) { yield return "events returned an entry older than asked for"; break; }
                if ((e?["message"]?.GetValue<string>() ?? "").Length > 300) { yield return "an event message is longer than 300 characters"; break; }
                if (e?["level"]?.GetValue<string>() is not ("critical" or "error" or "warning" or "info")) { yield return "an event has an unknown level"; break; }
            }
        }
        if (all["processes"] is JsonArray procs)
        {
            if (procs.Count == 0 || procs.Count > Processes.MaxTop) yield return $"processes returned {procs.Count} entries";
            if (procs.Any(p => Json.Num(p?["cpu"], -1) is not (>= 0 and <= 100))) yield return "a process has a processor share outside 0 to 100";
        }
        const string igpu = "luid_0x00000000_0x0000D1B2", card = "luid_0x00000000_0x0000E3C4";
        var on = (string chip, double v) => (IReadOnlyDictionary<string, double>)new Dictionary<string, double> { [chip] = v };
        var ranked = Processes.Rank([("game", 6L << 30, 3200, on(card, 90)), ("game", 1L << 30, 800, null), ("idle", 1L << 20, 0, null), ("System", 1L << 22, 400, null)], 1000, 8, 2);
        if (ranked.Count != 3 || ranked[0] is not { Name: "game.exe", Cpu: 50, MemMb: 7168, Gpu: 90, Gpus: null } || ranked[1].Name != "System") yield return "process ranking is off";
        // A laptop with built-in and dedicated graphics: an app's use stays with each chip, never added across them.
        var chips = new Dictionary<string, string> { [igpu] = "AMD Radeon(TM) 780M Graphics", [card] = "NVIDIA GeForce RTX 4060 Laptop GPU" };
        var split = Processes.Rank([("game", 1L << 30, 0, new Dictionary<string, double> { [card] = 60, [igpu] = 30 }), ("game", 1L << 30, 0, on(card, 20)), ("chrome", 1L << 30, 0, on(igpu, 40))], 1000, 8, 2, chips);
        var game = split.FirstOrDefault(r => r.Name == "game.exe");
        if (game is not { Gpu: 80 } || game.Gpus?.GetValueOrDefault("NVIDIA GeForce RTX 4060 Laptop GPU") != 80 || game.Gpus?.GetValueOrDefault("AMD Radeon(TM) 780M Graphics") != 30)
            yield return "graphics use isn't kept chip by chip";
        if (Processes.Rank([("game", 1L << 30, 0, on(card, 60))], 1000, 8, 1, new Dictionary<string, string>())[0] is not { Gpu: 60, Gpus: null })
            yield return "graphics use names a chip it couldn't name";
        if (Processes.GpuLuid("pid_1234_luid_0x00000000_0x0000d1b2_phys_0_eng_0_engtype_3D") != igpu || Processes.GpuLuid("pid_1234_phys_0_engtype_3D") != null || Adapters.Id(0xD1B2, 0) != igpu)
            yield return "reading the graphics chip from a counter is off";
        if (Processes.GpuPid("pid_1234_luid_0x00000000_0x0000D1B5_phys_0_eng_0_engtype_3D") != 1234 || Processes.GpuPid("pid__x") != -1 || Processes.GpuPid("luid_1_engtype_3D") != -1 || Processes.GpuPid("pid_99999999999_x") != -1)
            yield return "reading the process id from a graphics counter is off";
        // A graphics driver put in while Rig is open counts once, and only once Windows has finished writing it.
        var looks = new Queue<string?>(["a", "a", "b", null, "c", "c", "c", "a", "a"]);
        foreach (string problem in CardChecks()) yield return problem;
        var driverWatch = new GraphicsWatch(looks.Dequeue);
        string changes = string.Concat(Enumerable.Range(0, 9).Select(_ => driverWatch.Changed() ? "1" : "0"));
        if (changes != "000001001" || driverWatch.Known != "a") yield return $"a graphics driver change was noticed as {changes}";
        if (GraphicsWatch.Drivers() is string drivers && drivers != GraphicsWatch.Drivers()) yield return "the graphics drivers read differently twice in a row";
        if (EventLogs.Clean("a\r\n  b\tc", 4) != "a b ") yield return "event message clean-up is off";
        if (EventLogs.Queries(DateTime.UnixEpoch).Count() != 10) yield return "event queries are off";
        if (EventLogs.Queries(DateTime.UnixEpoch).Sum(q => q.cap) > EventLogs.MaxEvents) yield return "an event a query read can be left out after it";
        foreach (var p in RecorderChecks()) yield return p;
        foreach (var p in ProbeChecks()) yield return p;
        foreach (var p in Steps.SelfChecks()) yield return p;
        if (all["storage"] is JsonObject scan && (scan["running"] is not JsonValue || scan["volumes"] is not JsonArray)) yield return "storage answered without running and volumes";
        // Each volume names the drive it's on, so the storage map can draw it there.
        if (all["inventory"]?["volumes"] is JsonArray vols && all["inventory"]?["disks"] is JsonArray disks)
        {
            var numbers = disks.Select(d => d?["number"]?.ToString()).ToHashSet();
            if (vols.Any(v => v?["disk"] is null || !numbers.Contains(v["disk"]!.ToString()))) yield return "a volume isn't matched to a drive";
        }
    }

    /// The background recorder's pure rules: file names, pruning, the line format and when it takes a closer look.
    static IEnumerable<string> RecorderChecks()
    {
        const long day = 86_400_000;
        long now = DateTimeOffset.Parse("2026-11-18T12:00:00Z").ToUnixTimeMilliseconds();
        if (LogFiles.NameFor(now) != "2026-11-18.jsonl") yield return "recorder file names are off";
        var files = new[] { ("2026-10-01.jsonl", 10L), ("2026-11-17.jsonl", 150L << 20), ("2026-11-18.jsonl", 100L << 20), ("status.json", 1L) };
        var drop = LogFiles.Prune(files, now);
        if (!drop.SequenceEqual(new[] { "2026-10-01.jsonl", "2026-11-17.jsonl" })) yield return $"recorder pruning is off: {string.Join(",", drop)}";
        if (LogFiles.Prune([("2026-01-01.jsonl", 999L << 20)], now).Count != 0) yield return "recorder pruning dropped the only file";

        var line = LogLine.Sample(now, [41.5, null], [new ProcessDto("game.exe", 50, 2048, 90)], detail: true).ToJsonString();
        if (line != """{"k":"s","t":1795003200000,"v":[41.5,null],"top":[{"name":"game.exe","cpu":50,"memMb":2048,"gpu":90}],"d":1}""") yield return $"recorder sample line is off: {line}";

        // The recorder keeps each history query from the log rules beside its own five, live and read back since a time.
        var history = LogReads.Rules.History;
        var live = RecorderCore.Queries(null).ToList();
        if (live.Count != 5 + history.Length) yield return $"the recorder watches {live.Count} event queries, not {5 + history.Length}";
        foreach (var h in history)
        {
            bool Kept((string Log, string Xpath) q) => q.Log == h.Channel && h.Providers.All(p => q.Xpath.Contains($"@Name='{p}'", StringComparison.Ordinal))
                && h.Ids.All(id => q.Xpath.Contains($"EventID={id}", StringComparison.Ordinal));
            if (!live.Any(Kept)) yield return $"the recorder doesn't keep the {string.Join(", ", h.Providers)} history";
            if (!RecorderCore.Queries("2026-11-18T00:00:00.000Z").Any(q => Kept(q) && q.Xpath.EndsWith(" and TimeCreated[@SystemTime>'2026-11-18T00:00:00.000Z']]]", StringComparison.Ordinal)))
                yield return $"the recorder reads back the {string.Join(", ", h.Providers)} history without a start time";
        }

        // An event line carries what it means and its facts only when the facts table gave them.
        var installed = new EventDto(now, "Application", "MsiInstaller", 1033, "info", "Installed");
        string plain = LogLine.Event(installed).ToJsonString();
        if (plain != """{"k":"e","t":1795003200000,"log":"Application","source":"MsiInstaller","id":1033,"level":"info","message":"Installed"}""") yield return $"recorder event line is off: {plain}";
        string typed = LogLine.Event(installed, "installed an app", new JsonObject { ["product"] = "Rig" }).ToJsonString();
        if (typed != """{"k":"e","t":1795003200000,"log":"Application","source":"MsiInstaller","id":1033,"level":"info","message":"Installed","what":"installed an app","facts":{"product":"Rig"}}""")
            yield return $"recorder event line with facts is off: {typed}";

        // Windows' sleep events become power lines: what woke it by name, a timer without its task's path, Modern Standby as sleep and wake.
        const string wakeXml = "<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System/><EventData><Data Name='SleepTime'>2026-11-18T01:00:00Z</Data><Data Name='WakeSourceType'>5</Data><Data Name='WakeSourceText'>Device -Intel(R) Wi-Fi 6E AX211 160MHz</Data></EventData></Event>";
        var woke = RecorderCore.SleepLine(new EventDto(now, "System", "Microsoft-Windows-Power-Troubleshooter", 1, "info", ""), () => wakeXml, live: false);
        if (!woke.Handled || woke.Line?["what"]?.GetValue<string>() != "wokeBy" || woke.Line["by"]?.GetValue<string>() != "Device -Intel(R) Wi-Fi 6E AX211 160MHz") yield return "what woke it wasn't read";
        if (RecorderCore.WakeSource(@"Timer - Windows will execute 'NT TASK\Microsoft\Windows\UpdateOrchestrator\Reboot' scheduled task") != "Timer" || RecorderCore.WakeSource("<b>") != null) yield return "a wake source that isn't a plain name was kept";
        var standby = RecorderCore.SleepLine(new EventDto(now, "System", "Microsoft-Windows-Kernel-Power", 507, "info", ""), () => null, live: false);
        if (standby.Line?["what"]?.GetValue<string>() != "wake" || standby.Line["pct"] != null) yield return "Modern Standby ending wasn't a wake";
        if (RecorderCore.SleepLine(new EventDto(now, "System", "Microsoft-Windows-Kernel-Power", 41, "critical", ""), () => null, live: false).Handled) yield return "a power loss was taken for a sleep";

        var w = new Watch();
        SensorDto S(string hw, string type, string name, double? v) => new($"/{hw}/{name}", hw, hw, type, name, v, null, null);

        // The sensor list's key is built once, and again only when a sensor comes or goes.
        var keys = new SensorKey();
        var two = new List<SensorDto> { S("cpu", "load", "CPU Total", 5), S("gpu", "temperature", "GPU Core", 50) };
        string k1 = keys.Of(two), k2 = keys.Of(two.Select(x => x with { Value = 9 }).ToList());
        if (k1 != "/cpu/CPU Total|/gpu/GPU Core" || !ReferenceEquals(k1, k2)) yield return "the recorder builds its sensor list key again on every reading";
        if (keys.Of([.. two, S("gpu", "load", "GPU Load", 1)]) != "/cpu/CPU Total|/gpu/GPU Core|/gpu/GPU Load" || keys.Of([two[1], two[0]]) != "/gpu/GPU Core|/cpu/CPU Total" || keys.Of([]) != "")
            yield return "the recorder missed a change in its sensor list";

        // A heat peak between two written samples still reaches the log; loads are written as they read.
        var held = new PeakHold();
        var pair = new List<SensorDto> { S("cpu", "temperature", "Core Max", 0), S("cpu", "load", "CPU Total", 0) };
        held.Add(1, pair, [50, 10]);
        held.Add(1, pair, [53, 90]);
        held.Add(1, pair, [51, 20]);
        var wrote = held.Take([51, 20]);
        if (wrote[0] != 53 || wrote[1] != 20) yield return $"the log missed a heat peak between samples: {wrote[0]} {wrote[1]}";
        held.Add(1, pair, [48, 5]);
        if (held.Take([48, 5])[0] != 48) yield return "the log kept an old heat peak past its sample";
        held.Add(1, pair, [60, 5]);
        held.Add(2, [pair[1], pair[0]], [5, 49]);
        if (held.Take([5, 49]) is var moved && (moved[0] != 5 || moved[1] != 49)) yield return "the log carried a heat peak to another sensor after the list changed";

        var r = Reading.From(now, [S("cpu", "temperature", "Core Max", 70), S("cpu", "temperature", "CPU Core #1 Distance to TjMax", 30), S("gpu", "temperature", "GPU Hot Spot", 99), S("gpu", "temperature", "GPU Core", 60)]);
        if (r.Cpu != 70 || r.Gpu != 60) yield return $"recorder picks the wrong temperatures: {r.Cpu} {r.Gpu}";
        var mem = Reading.From(now, [new SensorDto("/vram/load/0", "memory", "Virtual Memory", "load", "Memory", 91, null, null), new SensorDto("/ram/load/0", "memory", "Total Memory", "load", "Memory", 40, null, null)]);
        if (mem.Mem != 40) yield return $"recorder reads virtual memory as the PC's memory: {mem.Mem}";
        r = r with { Gpu = 70 };
        if (w.Check(r with { T = now }) != null) yield return "recorder fired on a calm reading";
        if (w.Check(r with { T = now + 5000, Gpu = 90 }) != null) yield return "recorder fired on one hot reading";
        if (w.Check(r with { T = now + 10_000, Gpu = 90 })?.Why != "gpu-hot") yield return "recorder missed a hot graphics card";
        if (w.Check(r with { T = now + 15_000, Gpu = 91 }) != null) yield return "recorder fired twice for the same heat";
        if (w.Check(r with { T = now + 20_000, Cpu = 97 })?.Why != "cpu-jump") yield return "recorder missed a sudden jump";
        var crash = new EventDto(now, "Application", "Application Error", 1000, "error", "x");
        if (w.Check(crash)?.Why != "event") yield return "recorder missed a crash event";
        if (w.Check(crash with { T = now + day, Source = "DistributedCOM", Id = 10016 }) != null) yield return "recorder fired on a harmless error";
    }

    /// Custom logs: what's accepted, what's refused, and that a script runs only as approved.
    static IEnumerable<string> ProbeChecks()
    {
        long now = DateTimeOffset.Parse("2026-11-18T12:00:00Z").ToUnixTimeMilliseconds();
        const string me = "S-1-5-21-1000-2000-3000-1001";
        string Hash(string text, bool admin = false) => ProbeRules.ScriptHash("powershell", admin, text);
        JsonObject Spec(JsonObject source, double hours = 1, Action<JsonObject>? more = null)
        {
            var o = new JsonObject { ["id"] = "t-1", ["label"] = "Test", ["createdAt"] = now, ["expiresAt"] = now + (long)(hours * 3_600_000), ["source"] = source };
            more?.Invoke(o);
            return o;
        }
        JsonObject Src(string kind, params (string K, JsonNode? V)[] fields)
        {
            var o = new JsonObject { ["kind"] = kind };
            foreach (var (k, v) in fields) o[k] = v;
            return o;
        }
        (ProbeSpec? P, string? E) Try(JsonObject spec) => ProbeRules.Parse(spec, now, me);

        var good = new[]
        {
            Spec(Src("sensor", ("match", "GPU Hot Spot"))),
            Spec(Src("counter", ("path", @"\Processor(_Total)\% Processor Time"))),
            Spec(Src("events", ("channel", "Microsoft-Windows-Kernel-Power/Thermal-Operational"), ("query", "*[System[EventID=1]]"))),
            Spec(Src("wmi", ("namespace", @"root\wmi"), ("query", "SELECT * FROM MSAcpi_ThermalZoneTemperature"))),
            Spec(Src("process", ("name", "game.exe"))),
            Spec(Src("file", ("path", @"C:\Games\log.txt"), ("read", "tail"))),
            Spec(Src("folder", ("path", @"C:\Users\Public"))),
            Spec(Src("registry", ("key", @"HKCU\Software\Rig"), ("value", "x"))),
            Spec(Src("sensor", ("match", "CPU Package")), more: o =>
            {
                o["every"] = 0; o["fast"] = 1;
                o["when"] = new JsonObject { ["metric"] = "gpuTemp", ["op"] = ">", ["value"] = 85 };
            }),
            Spec(Src("script", ("text", "Get-Date")), more: o => { o["every"] = 60; o["hash"] = Hash("Get-Date"); }),
        };
        foreach (var j in good) if (Try(j).E is string e) yield return $"probe refused: {e} in {j.ToJsonString()}";

        var bad = new (string Why, JsonObject Spec)[]
        {
            ("a command line", Spec(Src("process", ("name", "cmd.exe /c del x")))),
            ("a WMI method call", Spec(Src("wmi", ("query", "EXEC Win32_Process.Create")))),
            ("a network path", Spec(Src("file", ("path", @"\\server\share\x")))),
            ("a relative path", Spec(Src("folder", ("path", @"..\x")))),
            ("a 1 second log for a week", Spec(Src("sensor", ("match", "x")), hours: 7 * 24, more: o => o["every"] = 1)),
            ("an unknown kind", Spec(Src("shell", ("text", "x")))),
            ("a script with no approval", Spec(Src("script", ("text", "Get-Date")))),
            ("a script approved as something else", Spec(Src("script", ("text", @"Remove-Item C:\x")), more: o => o["hash"] = Hash("Get-Date"))),
            ("a user script asking for admin", Spec(Src("script", ("text", "Get-Date"), ("admin", true)), more: o => o["hash"] = Hash("Get-Date"))),
            ("a script run every second", Spec(Src("script", ("text", "Get-Date")), more: o => { o["every"] = 1; o["hash"] = Hash("Get-Date"); })),
            ("a log that already ended", Spec(Src("process", ("name", "game.exe")), hours: -1)),
        };
        foreach (var (why, j) in bad) if (Try(j).P != null) yield return $"probe accepted {why}";

        var admin = Try(Spec(Src("script", ("text", "Get-Date"), ("admin", true)), more: o => o["hash"] = Hash("Get-Date", admin: true)));
        if (admin.P is not { IsScript: true, Admin: true }) yield return $"approved admin script refused: {admin.E}";
        var cond = new ProbeCondition("gpuTemp", null, ">=", 85, 0);
        if (!cond.Holds(85) || cond.Holds(84.9)) yield return "probe conditions compare wrongly";
        if (ProbeReader.Scalar(new byte[] { 1, 255 })?.ToJsonString() != "\"01FF\"" || ProbeReader.Scalar(42u)?.ToJsonString() != "42") yield return "probe values convert wrongly";
        foreach (var p in IdleProbeChecks(me)) yield return p;
        foreach (var p in RecordChecks()) yield return p;
    }

    /// A recording asked for in record.json: one at a time, stopped early by moving its end, never longer than two hours.
    static IEnumerable<string> RecordChecks()
    {
        string dir = Path.Combine(Path.GetTempPath(), $"rig-selftest-{Guid.NewGuid():N}");
        var problems = new List<string>();
        try
        {
            long now = 1_700_000_000_000;
            JsonNode Ask(string op, string id, double minutes = 0) => RecordAsk.Change(dir, new JsonObject { ["op"] = op, ["id"] = id, ["minutes"] = minutes }, now);
            Ask("start", "rec-a", 15);
            if (RecordAsk.Load(dir) is not { Id: "rec-a" } a || a.Until != now + 15 * 60_000) problems.Add("a recording asked for wasn't written to record.json");
            try { Ask("start", "rec-b", 15); problems.Add("a second recording started while one ran"); } catch (RigException) { }
            try { Ask("start", "../x", 15); problems.Add("a recording with an id Rig doesn't make was taken"); } catch (RigException) { }
            try { Ask("stop", "rec-a"); } catch (Exception e) { problems.Add($"stopping a recording failed: {e.Message}"); }
            if (RecordAsk.Load(dir) is not { Until: var until } || until != now) problems.Add("stopping a recording didn't move its end to now");
            try { Ask("start", "rec-c", 600); problems.Add("a ten-hour recording was taken"); } catch (RigException) { }
            var watch = new RecordWatch(dir);
            if (watch.Current() is not { Id: "rec-a" } seen || !watch.NeedsMark(seen) || watch.NeedsMark(seen)) problems.Add("the recorder would mark a recording in its log more or less than once");
        }
        catch (Exception e) { problems.Add($"recording checks stopped: {e.Message}"); }
        finally { try { Directory.Delete(dir, recursive: true); } catch { } }
        return problems;
    }

    /// With no custom logs the recorder's custom-log thread rests instead of checking every second, and a new one still starts within a moment.
    static IEnumerable<string> IdleProbeChecks(string me)
    {
        string dir = Path.Combine(Path.GetTempPath(), $"rig-selftest-{Guid.NewGuid():N}");
        Directory.CreateDirectory(dir);
        int changes = 0;
        var problems = new List<string>();
        try
        {
            using var engine = new ProbeEngine(dir, _ => { }, () => Interlocked.Increment(ref changes));
            engine.Start();
            Thread.Sleep(3500);
            if (engine.Rounds > 2) problems.Add($"with no custom logs, the custom-log thread checked {engine.Rounds} times in 3.5 seconds");
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var spec = new JsonObject
            {
                ["id"] = "t-idle", ["label"] = "Test", ["createdAt"] = now, ["expiresAt"] = now + 3_600_000,
                ["source"] = new JsonObject { ["kind"] = "process", ["name"] = "game.exe" },
            };
            if (ProbeRules.Parse(spec, now, me).Probe is not ProbeSpec p) problems.Add("the idle custom-log test's probe was refused");
            else
            {
                ProbeStore.Save(dir, [p]);
                var waited = Stopwatch.StartNew();
                while (Volatile.Read(ref changes) == 0 && waited.ElapsedMilliseconds < 4000) Thread.Sleep(50);
                if (Volatile.Read(ref changes) == 0) problems.Add("a custom log added while none were running didn't start within 4 seconds");
            }
        }
        finally { try { Directory.Delete(dir, recursive: true); } catch { } }
        return problems;
    }

    static string? Arg(string[] args, string name)
    {
        int i = Array.IndexOf(args, name);
        return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
    }
}

/// An error whose message is meant for the person, shown as is.
public class RigException(string message) : Exception(message);

public static class Json
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull,
    };
    public static JsonNode? From<T>(T value) => JsonSerializer.SerializeToNode(value, Options);

    /// A number from a request or a reply, whichever number type it was written as.
    public static double Num(JsonNode? n, double fallback) =>
        n is not JsonValue v ? fallback : v.TryGetValue(out double d) ? d : v.TryGetValue(out long l) ? l : v.TryGetValue(out int i) ? i : v.TryGetValue(out uint u) ? u : v.TryGetValue(out ulong ul) ? ul : fallback;
}

public class Handler(Sensors hw, int? appPid = null)
{
    /// The general command runner, set up on first use, for the person behind the Rig app that started this helper.
    readonly Lazy<Commands> commands = new(() => new Commands(CommandStore.Open(), appPid));
    /// Reads of HKCU go to the hive of the account the Rig app runs as, which isn't this process's own when someone else typed the admin password.
    readonly string? owner = appPid is int pid ? Native.ProcessUserSid(pid) : null;

    /// The endpoint a sound test names: a speaker's or microphone's id, checked again where it's used.
    static string Endpoint(JsonNode? p) => p?["endpoint"] is JsonValue v && v.TryGetValue(out string? id) && Audio.FlowOf(id) != null ? id : throw new RigException("That isn't a speaker's or microphone's id.");

    public static JsonNode? Hello() => Json.From(new { version = typeof(Handler).Assembly.GetName().Version?.ToString() ?? "0", elevated = Native.IsAdmin(), driver = Sensors.Driver() });

    public JsonNode? Handle(string method, JsonNode? p) => method switch
    {
        "hello" => Hello(),
        "inventory" => Json.From(Inventory.Read(hw)),
        "facts" => Json.From(Facts.Read(owner)),
        "snapshot" => Json.From(hw.Snapshot()),
        "events" => Json.From(EventLogs.Read((long)Json.Num(p?["sinceMs"], 0), (int)Json.Num(p?["max"], EventLogs.MaxEvents))),
        "processes" => Json.From(Processes.Top((int)Json.Num(p?["top"], 8))),
        "running" => Json.From(Running.Read()),
        "storage" => StorageScan.Read(p?["fresh"] is JsonValue fresh && fresh.TryGetValue(out bool f) && f),
        "cleanup.sizes" => Cleanup.Sizes(owner),
        "network" => NetworkCheck.Read(p?["start"] is JsonValue start && start.TryGetValue(out bool s) && s),
        "updates" => WindowsUpdates.Read(p?["start"] is JsonValue go && go.TryGetValue(out bool g) && g, p?["online"] is JsonValue on && on.TryGetValue(out bool o) && o),
        "devices" => Json.From(Devices.Read(owner)),
        "audio.play" => Audio.Play(Endpoint(p)),
        "audio.listen" => Audio.Listen(Endpoint(p)),
        "test.start" => PcTest.Start(p),
        "test.state" => PcTest.State(),
        "test.stop" => PcTest.Stop(),
        "drivers" => Json.From(Drivers.Read()),
        "partFacts" => PartFacts.Read(hw, owner, p?["again"] is JsonValue again && again.TryGetValue(out bool a) && a),
        "fix.read" => Steps.Read(p?["call"] as JsonObject ?? throw new RigException("No change was given.")),
        "apply" => Steps.Apply(p?["call"] as JsonObject ?? throw new RigException("No change was given.")),
        "recorder.probes" => ProbeStore.Edit(p, hw),
        "recorder.record" => RecordAsk.Edit(p),
        "read" => Reads.Read(p?["read"] as JsonObject, owner, commands.Value.WorkerRead),
        "protection.reverts" => Protections.Reverts(),
        "step.check" or "step.preview" or "step.apply" or "step.undo" or "command.check" or "command.preview" or "command.apply" or "command.undo" or "command.read" or "read.admin.preview" or "read.admin.run" or "screen.look" or "screen.classify" or "screen.act" or "screen.windows" or "screen.shot" or "screen.tree" or "screen.open" or "firmware.after" or "step.drift" or "step.folders" or "step.checkup" or "step.crashes" or "step.displays" or "step.input" or "step.keep" or "step.space" or "step.dupes" or "step.power" or "safeMode.state" or "step.appUpdates" or "step.devSetup" => commands.Value.Handle(method, p),
        _ => throw new RigException($"Rig's helper doesn't know \"{method}\"."),
    };
}
