// Developer setup: the read of WSL, five Windows features and both PATHs, and the native ops `wsl`, `windowsFeature` and
// `userPath` (packages/core/src/devSetup.ts). Folder access is FolderAccess.cs.
//
// wsl.exe is refused as a command, because a command can run anything inside Linux. Here the helper's own code starts
// Windows' own wsl.exe from System32 with one of a few fixed argument lists, built from the op's action and a distribution
// name Check let through, never anything else: --version, --list --verbose/--quiet/--running/--online, --install
// --distribution <name> --no-launch, --update, --shutdown, --set-default <name>, --unregister <name>. All run in the
// worker, as the person, since WSL keeps its distributions per account.
//
// The features are read and changed with Windows' own dism.exe from System32, in the helper after Windows' permission
// prompt, for five feature names from Rig's own table: /get-featureinfo, /enable-feature /all /norestart and
// /disable-feature /norestart. Rig never restarts the PC; a change that needs a restart reads "on after a restart".
//
// The PATH op appends one folder to HKCU\Environment\Path, keeping the value's kind (an expandable string stays one), and
// tells running programs the environment changed (WM_SETTINGCHANGE "Environment"), as Windows' own Environment Variables
// window does. It never writes the PC's PATH and never puts a folder ahead of another. Undo removes exactly the entry it
// added, wherever it is by then.

using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static class DevSetup
{
    static readonly Regex Distro = new(@"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\z", RegexOptions.CultureInvariant);
    public static bool DistroOk(string? d) => d != null && Distro.IsMatch(d);

    /// Rig's five features: its own id, DISM's name and the name on the card.
    public static readonly (string Id, string Dism, string Name)[] Features =
    [
        ("wsl", "Microsoft-Windows-Subsystem-Linux", "Windows Subsystem for Linux"),
        ("vmp", "VirtualMachinePlatform", "Virtual Machine Platform"),
        ("hyperv", "Microsoft-Hyper-V-All", "Hyper-V"),
        ("sandbox", "Containers-DisposableClientVM", "Windows Sandbox"),
        ("netfx3", "NetFx3", ".NET Framework 3.5"),
    ];

    // ----- WSL, in the worker -----

    static string Wsl => Path.Combine(Environment.SystemDirectory, "wsl.exe");

    /// wsl.exe with UTF-8 output; an older wsl writes UTF-16 whatever it's told, whose zeros are dropped.
    public static Tool.Ran RunWsl(int timeoutMs, params string[] args)
    {
        if (!File.Exists(Wsl)) return new Tool.Ran(-1, "", false);
        var ran = Tool.Run(Wsl, args, timeoutMs, Encoding.UTF8, new Dictionary<string, string> { ["WSL_UTF8"] = "1" });
        return ran with { Out = ran.Out.Replace("\0", "").Replace("\uFEFF", "") };
    }

    const int QuickMs = 30_000;

    /// WSL's own version, or null when it isn't the Store's WSL or isn't there.
    public static string? Version()
    {
        var r = RunWsl(QuickMs, "--version");
        if (r.TimedOut || r.Exit != 0) return null;
        var m = Regex.Match(r.Out.Split('\n')[0], @":\s*([0-9][0-9.]{2,30})");
        return m.Success ? m.Groups[1].Value.Trim() : null;
    }

    public sealed record Installed(string Name, string State, int Version, bool Default);

    /// `wsl --list --verbose`: each row is "[*] name state version". Null when WSL couldn't list (not installed).
    public static List<Installed>? List()
    {
        var r = RunWsl(QuickMs, "--list", "--verbose");
        if (r.TimedOut) return null;
        if (r.Exit != 0) return Version() != null ? [] : null;
        return ParseList(r.Out);
    }

    public static List<Installed> ParseList(string text)
    {
        var list = new List<Installed>();
        foreach (var raw in text.Replace("\r", "").Split('\n').Skip(1))
        {
            var t = raw.Split(' ', StringSplitOptions.RemoveEmptyEntries).ToList();
            if (t.Count == 0) continue;
            bool def = t[0] == "*";
            if (def) t.RemoveAt(0);
            if (t.Count < 3 || !int.TryParse(t[^1], out int v) || v is not (1 or 2) || !DistroOk(t[0])) continue;
            list.Add(new Installed(t[0], string.Join(' ', t.Skip(1).Take(t.Count - 2)), v, def));
        }
        return list;
    }

    /// The distributions registered for this account, by `wsl --list --quiet` (names only, the same in every language).
    public static HashSet<string> Registered()
    {
        var r = RunWsl(QuickMs, "--list", "--quiet");
        return r.Exit != 0 || r.TimedOut ? new(StringComparer.OrdinalIgnoreCase) : r.Out.Replace("\r", "").Split('\n').Select(l => l.Trim()).Where(DistroOk).ToHashSet(StringComparer.OrdinalIgnoreCase);
    }

    public static List<string> Running()
    {
        var r = RunWsl(QuickMs, "--list", "--running", "--quiet");
        return r.Exit != 0 || r.TimedOut ? [] : r.Out.Replace("\r", "").Split('\n').Select(l => l.Trim()).Where(DistroOk).ToList();
    }

    /// Microsoft's list of distributions to install: rows of a name and a friendly name, two or more spaces apart. The
    /// header (both columns in capitals) and the lines of text above it don't fit that shape.
    public static List<(string Name, string Friendly)> Online(int timeoutMs = 45_000)
    {
        var r = RunWsl(timeoutMs, "--list", "--online");
        return r.TimedOut || r.Exit != 0 ? [] : ParseOnline(r.Out);
    }

    public static List<(string Name, string Friendly)> ParseOnline(string text)
    {
        var list = new List<(string, string)>();
        foreach (var raw in text.Replace("\r", "").Split('\n'))
        {
            var m = Regex.Match(raw, @"^\s*\*?\s*(\S+)\s{2,}(\S.*?)\s*$");
            if (!m.Success || !DistroOk(m.Groups[1].Value)) continue;
            string name = m.Groups[1].Value, friendly = m.Groups[2].Value;
            if (name == name.ToUpperInvariant() && friendly == friendly.ToUpperInvariant() && name.Any(char.IsLetter)) continue;
            list.Add((name, friendly.Length <= 80 ? friendly : friendly[..80]));
        }
        return list;
    }

    // ----- PATH -----

    public const string UserKey = "Environment", MachineKey = @"SYSTEM\CurrentControlSet\Control\Session Manager\Environment";

    public static string? RawPath(RegistryKey root, string key)
    {
        using var k = root.OpenSubKey(key);
        return k?.GetValue("Path", null, RegistryValueOptions.DoNotExpandEnvironmentNames) as string;
    }

    public static List<string> Split(string? value) => (value ?? "").Split(';').Select(s => s.Trim()).Where(s => s.Length > 0).ToList();

    static JsonArray Entries(string? value) => new(Split(value).Select(f =>
    {
        bool there;
        try { there = Directory.Exists(Environment.ExpandEnvironmentVariables(f)); } catch { there = false; }
        return (JsonNode)new JsonObject { ["folder"] = f, ["exists"] = there };
    }).ToArray());

    /// The worker's part of the read: WSL and both PATHs, as the person.
    public static JsonObject WorkerRead()
    {
        var o = new JsonObject();
        try
        {
            var list = List();
            o["wsl"] = new JsonObject
            {
                ["installed"] = list != null,
                ["version"] = Version(),
                ["distros"] = new JsonArray((list ?? []).Select(d => (JsonNode)new JsonObject { ["name"] = d.Name, ["state"] = d.State, ["version"] = d.Version, ["default"] = d.Default }).ToArray()),
                ["online"] = new JsonArray((list != null ? Online() : []).Select(d => (JsonNode)new JsonObject { ["name"] = d.Name, ["friendly"] = d.Friendly }).ToArray()),
            };
        }
        catch (Exception e) when (e is RigException or IOException or System.ComponentModel.Win32Exception) { }
        o["path"] = new JsonObject { ["user"] = Entries(RawPath(Registry.CurrentUser, UserKey)), ["machine"] = Entries(RawPath(Registry.LocalMachine, MachineKey)) };
        return o;
    }

    // ----- Features, in the helper with admin rights -----

    static string Dism => Path.Combine(Environment.SystemDirectory, "dism.exe");

    /// A feature's state: on, off, onAfterRestart, offAfterRestart or absent. Throws when DISM won't say.
    public static string FeatureState(string dism)
    {
        var r = Tool.Run(Dism, ["/online", "/english", "/get-featureinfo", $"/featurename:{dism}"], 120_000);
        if (r.TimedOut) throw new RigException("Windows didn't say which features are on in time.");
        // 0x800F080C: Windows doesn't know the feature, as on Windows Home for Hyper-V and Sandbox.
        if ((uint)r.Exit == 0x800F080C) return "absent";
        if (r.Exit != 0) throw new RigException($"Windows didn't say whether the feature is on (DISM answered {Tool.Hex(r.Exit)}).");
        return StateOf(Regex.Match(r.Out, @"^State\s*:\s*(.+?)\s*$", RegexOptions.Multiline | RegexOptions.IgnoreCase).Groups[1].Value);
    }

    public static string StateOf(string dismState) => dismState.Trim().ToLowerInvariant() switch
    {
        "enabled" => "on",
        "enable pending" => "onAfterRestart",
        "disable pending" => "offAfterRestart",
        "disabled" or "disabled with payload removed" => "off",
        _ => "absent",
    };

    /// The helper's part of the read: each feature's state, when the helper has admin rights to ask, and virtualization.
    public static void HelperRead(JsonObject o)
    {
        if (Native.IsAdmin())
        {
            var r = Tool.Run(Dism, ["/online", "/english", "/get-features", "/format:table"], 120_000);
            if (!r.TimedOut && r.Exit == 0)
            {
                var states = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                foreach (var line in r.Out.Replace("\r", "").Split('\n'))
                {
                    var parts = line.Split('|');
                    if (parts.Length == 2) states[parts[0].Trim()] = parts[1].Trim();
                }
                o["features"] = new JsonArray(Features.Select(f => (JsonNode)new JsonObject { ["id"] = f.Id, ["state"] = states.TryGetValue(f.Dism, out var s) ? StateOf(s) : "absent" }).ToArray());
            }
        }
        o["virtualization"] = Virtualization();
    }

    /// Whether virtualization is on in firmware: Windows' hypervisor is running, or the processor says it's turned on.
    static bool? Virtualization()
    {
        try
        {
            using (var cs = new ManagementObjectSearcher("SELECT HypervisorPresent FROM Win32_ComputerSystem"))
                foreach (ManagementObject m in cs.Get()) if (m["HypervisorPresent"] is true) return true;
            using var cpu = new ManagementObjectSearcher("SELECT VirtualizationFirmwareEnabled FROM Win32_Processor");
            foreach (ManagementObject m in cpu.Get()) if (m["VirtualizationFirmwareEnabled"] is bool b) return b;
        }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException) { }
        return null;
    }

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var list = ParseList("  NAME              STATE           VERSION\n* Ubuntu-24.04      Stopped         2\n  docker-desktop    Running         2\n  bad name          Stopped         2\n  Legacy            Arrêté          1\n");
        if (string.Join(",", list.Select(d => $"{d.Name}:{d.State}:{d.Version}:{d.Default}")) != "Ubuntu-24.04:Stopped:2:True,docker-desktop:Running:2:False,Legacy:Arrêté:1:False")
            problems.Add($"wsl read the list as {string.Join(",", list.Select(d => $"{d.Name}:{d.State}:{d.Version}:{d.Default}"))}");
        var online = ParseOnline("The following is a list of valid distributions that can be installed.\nInstall using 'wsl.exe --install <Distro>'.\n\nNAME                            FRIENDLY NAME\nUbuntu                          Ubuntu\nUbuntu-24.04                    Ubuntu 24.04 LTS\nkali-linux                      Kali Linux Rolling\n");
        if (string.Join(",", online.Select(d => d.Name)) != "Ubuntu,Ubuntu-24.04,kali-linux") problems.Add($"wsl read Microsoft's list as {string.Join(",", online.Select(d => d.Name))}");
        foreach (var (dism, want) in new[] { ("Enabled", "on"), ("Disable Pending", "offAfterRestart"), ("Disabled with Payload Removed", "off"), ("Enable Pending", "onAfterRestart") })
            if (StateOf(dism) != want) problems.Add($"windowsFeature read {dism} as {StateOf(dism)}");
        // The read runs on the runner: it must answer, whatever WSL and the features are there.
        try { var o = WorkerRead(); HelperRead(o); if (o["path"]?["machine"] is not JsonArray { Count: > 0 }) problems.Add("devSetup read no PC PATH"); }
        catch (Exception e) { problems.Add($"devSetup's read failed: {e.Message}"); }
        var wsl = new WslStep();
        foreach (var (op, tier) in new (JsonObject, int)[] { (new() { ["name"] = "wsl", ["action"] = "install", ["distro"] = "Ubuntu-24.04", ["command"] = "id" }, 2), (new() { ["name"] = "wsl", ["action"] = "setDefault", ["distro"] = "Debian" }, 1), (new() { ["name"] = "wsl", ["action"] = "unregister", ["distro"] = "Debian" }, 3), (new() { ["name"] = "wsl", ["action"] = "shutdown", ["distro"] = "x" }, 2) })
        {
            var c = wsl.Check(op);
            if (c.Tier != tier || c.Op.ContainsKey("command") || (op["action"]!.ToString() == "shutdown" && c.Op.ContainsKey("distro"))) problems.Add($"wsl's check kept {c.Op.ToJsonString()} at tier {c.Tier}");
        }
        foreach (var bad in new JsonObject[] { new() { ["name"] = "wsl", ["action"] = "exec", ["distro"] = "Ubuntu" }, new() { ["name"] = "wsl", ["action"] = "install", ["distro"] = "Ubuntu --exec bash" }, new() { ["name"] = "wsl", ["action"] = "install" } })
        {
            try { wsl.Check(bad); problems.Add($"wsl allowed {bad.ToJsonString()}"); } catch (RigException) { }
        }
        var feature = new WindowsFeatureStep();
        if (feature.Check(new JsonObject { ["name"] = "windowsFeature", ["feature"] = "hyperv", ["on"] = true, ["dism"] = "TelnetClient" }).Op.ToJsonString() != """{"name":"windowsFeature","feature":"hyperv","on":true}""") problems.Add("windowsFeature kept more than Rig's own id");
        try { feature.Check(new JsonObject { ["name"] = "windowsFeature", ["feature"] = "TelnetClient", ["on"] = true }); problems.Add("windowsFeature allowed a feature off its list"); } catch (RigException) { }
        problems.AddRange(UserPathStep.SelfChecks());
        return problems.Select(p => $"dev setup: {p}");
    }
}

/// The native op `wsl` (WslOp in packages/core/src/devSetup.ts): five fixed actions, never a command inside Linux.
public sealed class WslStep : INativeStep
{
    public const string OpName = "wsl";
    public string Name => OpName;
    public int TimeoutMs => 25 * 60_000;
    public int CheckTimeoutMs => 3 * 60_000;

    static readonly Dictionary<string, (int Tier, string Why)> Actions = new()
    {
        ["install"] = (2, "Windows downloads it from Microsoft's own list. Undo removes it again, with every file in it."),
        ["update"] = (2, "WSL updates itself from Microsoft. Rig can't take it back to the version before."),
        ["shutdown"] = (2, "Every Linux running now stops, and anything unsaved in it is lost. It starts again the next time you open it."),
        ["setDefault"] = (1, "Which Linux opens when you type wsl. Undo sets the one before."),
        ["unregister"] = (3, "This deletes the Linux and every file in it, for good."),
    };

    static string? S(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s : null;

    public NativeCheck Check(JsonObject op)
    {
        string action = S(op["action"]) ?? "";
        if (!Actions.TryGetValue(action, out var a)) throw new RigException("A wsl step needs action: install (with a distro from Microsoft's list), update, shutdown, setDefault (with a distro) or unregister (with a distro). It never runs a command inside Linux.");
        var kept = new JsonObject { ["name"] = OpName, ["action"] = action };
        if (action is not ("update" or "shutdown"))
        {
            string d = S(op["distro"])?.Trim() ?? "";
            if (!DevSetup.DistroOk(d)) throw new RigException("distro must be a Linux distribution's name as WSL writes it, like Ubuntu-24.04.");
            kept["distro"] = d;
        }
        return new NativeCheck(kept, a.Tier, [a.Why], []);
    }

    static string Distro(JsonObject op) => op["distro"]!.GetValue<string>();
    const string NotInstalled = "WSL isn't installed yet. Turn on Windows Subsystem for Linux and Virtual Machine Platform, restart, then try again. Nothing changed.";

    public string Preview(JsonObject op)
    {
        switch (S(op["action"]))
        {
            case "install": case "unregister":
                return $"{Distro(op)}: {(DevSetup.Registered().Contains(Distro(op)) ? "installed" : "not installed")}";
            case "update":
                return $"WSL {DevSetup.Version() ?? "version not known"}";
            case "shutdown":
                var running = DevSetup.Running();
                return $"Running: {(running.Count == 0 ? "nothing" : string.Join(", ", running))}";
            case "setDefault":
                return $"Default: {DevSetup.List()?.FirstOrDefault(d => d.Default)?.Name ?? "none"}";
            default: throw new RigException("This isn't a wsl action Rig makes.");
        }
    }

    static void Ok(Tool.Ran r, string what)
    {
        if (r.TimedOut) throw new RigException($"WSL didn't finish {what} in time, so Rig stopped it.");
        if (r.Exit != 0)
        {
            string said = r.Out.Replace("\r", "").Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.Length > 0) ?? "";
            throw new RigException($"WSL didn't finish {what} (code {Tool.Hex(r.Exit)}){(said.Length > 0 ? $": {(said.Length <= 200 ? said : said[..200])}" : "")}.");
        }
    }

    public JsonObject Apply(JsonObject op)
    {
        switch (S(op["action"]))
        {
            case "install":
            {
                string d = Distro(op);
                if (DevSetup.List() == null) throw new RigException(NotInstalled);
                if (DevSetup.Registered().Contains(d)) throw new RigException($"{d} is already installed. Nothing changed.");
                if (!DevSetup.Online().Any(x => x.Name.Equals(d, StringComparison.OrdinalIgnoreCase))) throw new RigException($"{d} isn't on Microsoft's list of Linux distributions for WSL, so Rig didn't install it. Nothing changed.");
                Ok(DevSetup.RunWsl(TimeoutMs - 60_000, "--install", "--distribution", d, "--no-launch"), $"installing {d}");
                return new JsonObject { ["says"] = $"{d}: installed. Open it from Start once to pick your Linux user name." };
            }
            case "update":
            {
                if (DevSetup.List() == null) throw new RigException(NotInstalled);
                var r = DevSetup.RunWsl(15 * 60_000, "--update");
                Ok(r, "its update");
                return new JsonObject { ["says"] = r.Out.Replace("\r", "").Split('\n').Select(l => l.Trim()).LastOrDefault(l => l.Length > 0) ?? "" };
            }
            case "shutdown":
                Ok(DevSetup.RunWsl(120_000, "--shutdown"), "shutting down");
                return [];
            case "setDefault":
            {
                string d = Distro(op);
                var list = DevSetup.List() ?? throw new RigException(NotInstalled);
                if (!list.Any(x => x.Name.Equals(d, StringComparison.OrdinalIgnoreCase))) throw new RigException($"{d} isn't installed, so it can't be the default. Nothing changed.");
                string? was = list.FirstOrDefault(x => x.Default)?.Name;
                if (was != null && was.Equals(d, StringComparison.OrdinalIgnoreCase)) throw new RigException($"{d} is already the default. Nothing changed.");
                Ok(DevSetup.RunWsl(60_000, "--set-default", d), "setting the default");
                return new JsonObject { ["was"] = was };
            }
            case "unregister":
            {
                string d = Distro(op);
                if (!DevSetup.Registered().Contains(d)) throw new RigException($"{d} isn't installed. Nothing changed.");
                Ok(DevSetup.RunWsl(5 * 60_000, "--unregister", d), $"removing {d}");
                return [];
            }
            default: throw new RigException("This isn't a wsl action Rig makes.");
        }
    }

    public string? Verify(JsonObject op) => S(op["action"]) switch
    {
        // A distribution that isn't the newer kind is set up when it's first opened, so either reading stands.
        "install" or "update" => null,
        "shutdown" => DevSetup.Running() is { Count: > 0 } still ? $"Still running: {string.Join(", ", still)}." : null,
        "setDefault" => DevSetup.List()?.FirstOrDefault(d => d.Default)?.Name?.Equals(Distro(op), StringComparison.OrdinalIgnoreCase) == true ? null : "WSL's default didn't change.",
        "unregister" => DevSetup.Registered().Contains(Distro(op)) ? $"{Distro(op)} is still there." : null,
        _ => null,
    };

    public void Undo(JsonObject op, JsonObject back)
    {
        switch (S(op["action"]))
        {
            case "install":
                string d = Distro(op);
                if (!DevSetup.Registered().Contains(d)) throw new RigException($"{d} was never set up, so there's nothing for Rig to remove. Uninstall it from Settings, Apps if you don't want it.");
                Ok(DevSetup.RunWsl(5 * 60_000, "--unregister", d), $"removing {d}");
                return;
            case "setDefault":
                if (back["was"] is JsonValue was && was.TryGetValue(out string? w) && DevSetup.DistroOk(w)) Ok(DevSetup.RunWsl(60_000, "--set-default", w), "setting the default back");
                return;
            case "shutdown":
                // Nothing to put back: each Linux starts again when it's opened.
                return;
            default:
                throw new RigException("Rig can't take this back.");
        }
    }
}

/// The native op `windowsFeature` (WindowsFeatureOp in packages/core/src/devSetup.ts), in the helper after Windows' prompt.
public sealed class WindowsFeatureStep : INativeStep
{
    public const string OpName = "windowsFeature";
    public string Name => OpName;
    public bool Admin => true;
    public int TimeoutMs => 30 * 60_000;
    public int CheckTimeoutMs => 4 * 60_000;
    /// Turning a feature on or off adds or removes its services and tasks, and the hypervisor's boot setting, as Windows' own
    /// Turn Windows features on or off does: listed on the result, not put back.
    public IReadOnlySet<string> Expects { get; } = new HashSet<string> { "services", "scheduledTasks", "bcd" };

    static (string Id, string Dism, string Name) Feature(JsonObject op) => DevSetup.Features.First(f => f.Id == op["feature"]!.GetValue<string>());

    public NativeCheck Check(JsonObject op)
    {
        string id = op["feature"] is JsonValue v && v.TryGetValue(out string? s) ? s : "";
        if (!DevSetup.Features.Any(f => f.Id == id) || op["on"] is not JsonValue o || !o.TryGetValue(out bool on))
            throw new RigException($"A windowsFeature step needs feature: one of {string.Join(", ", DevSetup.Features.Select(f => f.Id))}, and on: true or false.");
        var why = new List<string> { on ? "Windows turns it on the way Turn Windows features on or off does. Undo turns it off again." : "Windows turns it off the way Turn Windows features on or off does. Undo turns it on again.", "Windows finishes this at the next restart. Rig never restarts the PC by itself." };
        if (on && id == "hyperv") why.Add("Some emulators and anti-cheat games don't run while it's on.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["feature"] = id, ["on"] = on }, 2, why, []);
    }

    static readonly Dictionary<string, string> Words = new() { ["on"] = "on", ["off"] = "off", ["onAfterRestart"] = "on after a restart", ["offAfterRestart"] = "off after a restart", ["absent"] = "not in this Windows" };

    static string Now(JsonObject op)
    {
        if (!Native.IsAdmin()) throw new RigException(ProtectionStep.NeedsAdmin);
        return DevSetup.FeatureState(Feature(op).Dism);
    }

    public string Preview(JsonObject op) => $"{Feature(op).Name}: {Words[Now(op)]}";

    static bool Reached(string state, bool on) => on ? state is "on" or "onAfterRestart" : state is "off" or "offAfterRestart";

    static void Set(string dism, bool on)
    {
        string[] args = on ? ["/online", "/english", "/enable-feature", $"/featurename:{dism}", "/all", "/norestart", "/quiet"] : ["/online", "/english", "/disable-feature", $"/featurename:{dism}", "/norestart", "/quiet"];
        var r = Tool.Run(Path.Combine(Environment.SystemDirectory, "dism.exe"), args, 28 * 60_000);
        if (r.TimedOut) throw new RigException("Windows didn't finish in 28 minutes, so Rig stopped waiting. Check Turn Windows features on or off.");
        // 3010: done, and a restart finishes it.
        if (r.Exit != 0 && r.Exit != 3010) throw new RigException($"Windows didn't {(on ? "turn it on" : "turn it off")} (DISM answered {Tool.Hex(r.Exit)}).");
    }

    public JsonObject Apply(JsonObject op)
    {
        bool on = op["on"]!.GetValue<bool>();
        var f = Feature(op);
        string was = Now(op);
        if (was == "absent") throw new RigException($"{f.Name} isn't part of this edition of Windows. Nothing changed.");
        if (Reached(was, on)) throw new RigException($"{f.Name} is already {(on ? "on" : "off")}{(was.EndsWith("Restart") ? " once the PC restarts" : "")}. Nothing changed.");
        Set(f.Dism, on);
        return new JsonObject { ["was"] = was };
    }

    public string? Verify(JsonObject op)
    {
        string now = Now(op);
        return Reached(now, op["on"]!.GetValue<bool>()) ? null : $"It reads {Words[now]}.";
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        bool on = op["on"]!.GetValue<bool>();
        var f = Feature(op);
        if (Reached(Now(op), !on)) return;
        Set(f.Dism, !on);
    }
}

/// The native op `userPath` (UserPathOp in packages/core/src/devSetup.ts), in the worker as the person.
public sealed class UserPathStep : INativeStep
{
    public const string OpName = "userPath";
    public string Name => OpName;
    const int MaxLength = 4095;

    public const string Why = "It goes at the end of your own PATH, after Windows' folders and every folder there now, so no program you have now changes. Undo removes exactly this entry.";

    /// A folder's full path, written out plainly, as plainFolder in devSetup.ts: a drive letter and at least one folder.
    public static string? Plain(string? raw)
    {
        if (raw == null) return null;
        string p = raw.Trim().TrimEnd('\\');
        if (p.Length < 4 || p.Length > 240 || p.Any(c => c < 0x20 || c > 0x7e) || !Regex.IsMatch(p, @"^[A-Za-z]:\\[^\\]")) return null;
        if (Regex.IsMatch(p[2..], @"[*?""<>|;%`$/]") || p.Contains(@"\\") || p[2..].Contains(':')) return null;
        foreach (var s in p[3..].Split('\\'))
            if (s.Length == 0 || s is "." or ".." || s.EndsWith('.') || s.EndsWith(' ') || s.StartsWith(' ') || Regex.IsMatch(s, @"[A-Za-z0-9]~\d")) return null;
        return char.ToUpperInvariant(p[0]) + p[1..];
    }

    static string? Refusal(string folder)
    {
        string low = folder.ToLowerInvariant();
        if (Regex.IsMatch(low, @"\\(temp|tmp)(\\|$)") || Regex.IsMatch(low, @"\\downloads(\\|$)")) return "Rig won't add a temp or Downloads folder to your PATH: anything downloaded lands there, and could then run by name.";
        string top = low[3..].Split('\\')[0];
        if (top is "windows" or "$recycle.bin" or "system volume information") return "Rig doesn't add Windows' own folders to your PATH: the PC's PATH already has the ones Windows needs.";
        return null;
    }

    public NativeCheck Check(JsonObject op)
    {
        string? f = Plain(op["folder"] is JsonValue v && v.TryGetValue(out string? s) ? s : null) ?? throw new RigException("A userPath step needs folder: the full path of a folder that's there, like C:\\Tools\\bin.");
        if (Refusal(f) is string no) throw new RigException(no);
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["folder"] = f }, 1, [Why], [], Never: CommandCheck.OnNeverList(f, "run"));
    }

    static string Folder(JsonObject op) => op["folder"]!.GetValue<string>();
    static string Norm(string s) => s.Trim().TrimEnd('\\').ToLowerInvariant();

    /// Your PATH's folders, one per line, as written.
    public string Preview(JsonObject op) => DevSetup.Split(DevSetup.RawPath(Registry.CurrentUser, DevSetup.UserKey)) is { Count: > 0 } list ? string.Join("\n", list) : "(empty)";

    public JsonObject Apply(JsonObject op)
    {
        string folder = Folder(op);
        if (!Directory.Exists(folder)) throw new RigException($"{folder} isn't there, so Rig didn't add it. Nothing changed.");
        if ((File.GetAttributes(folder) & FileAttributes.ReparsePoint) != 0) throw new RigException($"{folder} is a link to another folder, so Rig didn't add it. Add the folder it points to. Nothing changed.");
        using var k = Registry.CurrentUser.CreateSubKey(DevSetup.UserKey, writable: true);
        string? was = k.GetValue("Path", null, RegistryValueOptions.DoNotExpandEnvironmentNames) as string;
        var kind = was == null ? RegistryValueKind.ExpandString : k.GetValueKind("Path");
        if (kind is not (RegistryValueKind.String or RegistryValueKind.ExpandString)) throw new RigException("Your PATH is stored in a way Rig doesn't change. Nothing changed.");
        var all = DevSetup.Split(was).Concat(DevSetup.Split(DevSetup.RawPath(Registry.LocalMachine, DevSetup.MachineKey))).Select(e => Norm(Environment.ExpandEnvironmentVariables(e)));
        if (all.Contains(Norm(folder))) throw new RigException($"{folder} is already in your PATH. Nothing changed.");
        string next = string.IsNullOrWhiteSpace(was) ? folder : $"{was.TrimEnd(';', ' ')};{folder}";
        if (next.Length > MaxLength) throw new RigException("Your PATH is already very long, so Rig didn't add to it. Remove folders you don't use first. Nothing changed.");
        k.SetValue("Path", next, kind);
        Announce();
        return new JsonObject { ["existed"] = was != null, ["was"] = was, ["made"] = next };
    }

    public string? Verify(JsonObject op) => DevSetup.Split(DevSetup.RawPath(Registry.CurrentUser, DevSetup.UserKey)).LastOrDefault() == Folder(op) ? null : "The folder isn't at the end of your PATH.";

    public void Undo(JsonObject op, JsonObject back)
    {
        string folder = Folder(op);
        using var k = Registry.CurrentUser.OpenSubKey(DevSetup.UserKey, writable: true);
        string? now = k?.GetValue("Path", null, RegistryValueOptions.DoNotExpandEnvironmentNames) as string;
        if (k == null || now == null) return;
        // Nothing else changed it since: it goes back exactly as it was, spaces and all.
        if (back["made"] is JsonValue made && made.TryGetValue(out string? m) && m == now)
        {
            if (back["was"] is JsonValue w && w.TryGetValue(out string? was)) k.SetValue("Path", was, k.GetValueKind("Path"));
            else k.DeleteValue("Path", throwOnMissingValue: false);
            Announce();
            return;
        }
        var list = DevSetup.Split(now);
        int at = list.FindLastIndex(e => e == folder);
        if (at < 0) return;
        list.RemoveAt(at);
        if (list.Count == 0 && back["existed"]?.GetValue<bool>() == false) k.DeleteValue("Path", throwOnMissingValue: false);
        else k.SetValue("Path", string.Join(";", list), k.GetValueKind("Path"));
        Announce();
    }

    /// Tells running programs the environment changed, as Windows' Environment Variables window does.
    static void Announce() => SendMessageTimeoutW(new IntPtr(0xffff), 0x001A, IntPtr.Zero, "Environment", 0x0002, 5000, out _);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr SendMessageTimeoutW(IntPtr hWnd, uint msg, IntPtr wParam, string lParam, uint flags, uint timeout, out IntPtr result);

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new UserPathStep();
        var c = step.Check(new JsonObject { ["name"] = OpName, ["folder"] = @"c:\Tools\bin\", ["where"] = "machine" });
        if (c.Tier != 1 || c.Op.ToJsonString() != """{"name":"userPath","folder":"C:\\Tools\\bin"}""") problems.Add($"userPath's check kept {c.Op.ToJsonString()} at tier {c.Tier}");
        foreach (var bad in new[] { @"C:\Tools;C:\Evil", @"%TEMP%\x", @"C:\Users\x\Downloads\y", @"C:\Users\x\AppData\Local\Temp\y", @"\\server\share", @"C:\Windows\System32", @"C:\a\..\b", "relative\\bin" })
        {
            try { step.Check(new JsonObject { ["name"] = OpName, ["folder"] = bad }); problems.Add($"userPath allowed {bad}"); } catch (RigException) { }
        }
        if (step.Check(new JsonObject { ["name"] = OpName, ["folder"] = @"C:\Users\x\AppData\Local\app.rig.desktop\bin" }).Never == null) problems.Add("userPath would add Rig's own folder");
        // The op on this account's own PATH, through its own Apply, Verify and Undo, with a folder made for it.
        string dir = Path.GetFullPath(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "RigPathSelftest" + Guid.NewGuid().ToString("N")[..6]));
        string? before = DevSetup.RawPath(Registry.CurrentUser, DevSetup.UserKey);
        try
        {
            Directory.CreateDirectory(dir);
            var op = new JsonObject { ["name"] = OpName, ["folder"] = dir };
            var back = step.Apply(op);
            if (step.Verify(op) != null) problems.Add("userPath's change didn't read back");
            if (!step.Preview(op).EndsWith(dir, StringComparison.Ordinal)) problems.Add("userPath's read doesn't end with the new folder");
            try { step.Apply(op); problems.Add("userPath added the same folder twice"); } catch (RigException) { }
            step.Undo(op, back);
            if (DevSetup.RawPath(Registry.CurrentUser, DevSetup.UserKey) != before) problems.Add("userPath's undo didn't leave your PATH as it was");
        }
        catch (Exception e) { problems.Add($"userPath's round trip failed: {e.Message}"); }
        finally
        {
            try { Directory.Delete(dir); } catch { }
            using var k = Registry.CurrentUser.CreateSubKey(DevSetup.UserKey, writable: true);
            if (DevSetup.RawPath(Registry.CurrentUser, DevSetup.UserKey) != before)
            {
                if (before == null) k.DeleteValue("Path", false); else k.SetValue("Path", before, RegistryValueKind.ExpandString);
            }
        }
        return problems;
    }
}
