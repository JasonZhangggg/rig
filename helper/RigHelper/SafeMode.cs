// Safe Mode at the next start: the native op `safeMode` (SafeModeOp in packages/core/src/safeMode.ts).
//
// The op is only on or off. The helper runs Windows' own bcdedit from System32 in exactly two forms,
// `/set {current} safeboot minimal` and `/deletevalue {current} safeboot`, after Windows' permission prompt, and reads the
// setting with `/enum {current}` before and after. It never restarts the PC. bcdedit stays on the commands never list,
// so this op is the only way Rig changes how Windows starts. It refuses to touch another kind of Safe Mode someone set
// (network, directory repair), since its undo could then put back only the minimal kind.

using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

/// The one boot setting Rig reads and sets: `safeboot` on the entry Windows started from.
public interface IBcd
{
    /// The value in lower case ("minimal", "network"), or null when it isn't set. Throws when Windows won't say.
    string? SafeBoot();
    void SetMinimal();
    void Delete();
}

sealed class Bcdedit : IBcd
{
    static (int Exit, string Out) Run(params string[] args)
    {
        var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "bcdedit.exe")) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = Environment.SystemDirectory };
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi) ?? throw new RigException("Windows didn't start its boot settings program.");
        var output = p.StandardOutput.ReadToEndAsync();
        _ = p.StandardError.ReadToEndAsync();
        if (!p.WaitForExit(30_000)) { try { p.Kill(); } catch { } throw new RigException("Windows' boot settings program didn't answer."); }
        return (p.ExitCode, output.GetAwaiter().GetResult());
    }

    static readonly Regex Line = new(@"^safeboot\s+(\S+)\s*$", RegexOptions.CultureInvariant | RegexOptions.Multiline | RegexOptions.IgnoreCase);

    public string? SafeBoot()
    {
        var (code, text) = Run("/enum", "{current}");
        if (code != 0) throw new RigException($"Windows didn't say how it starts (bcdedit answered {code}).");
        var m = Line.Match(text);
        return m.Success ? m.Groups[1].Value.ToLowerInvariant() : null;
    }

    public void SetMinimal()
    {
        var (code, _) = Run("/set", "{current}", "safeboot", "minimal");
        if (code != 0) throw new RigException($"Windows didn't set Safe Mode for the next start (bcdedit answered {code}). Nothing changed.");
    }

    public void Delete()
    {
        var (code, _) = Run("/deletevalue", "{current}", "safeboot");
        if (code != 0) throw new RigException($"Windows didn't turn off Safe Mode for the next start (bcdedit answered {code}).");
    }
}

public sealed class SafeModeStep : INativeStep
{
    public const string OpName = "safeMode";
    public string Name => OpName;
    public bool Admin => true;
    public IReadOnlySet<string> Owns { get; } = new HashSet<string> { "bcd" };

    /// The self-test's stand-in. Only code in this process can set it.
    internal static IBcd? TestOnlyBcd { get; set; }
    static IBcd Bcd => TestOnlyBcd ?? new Bcdedit();

    public const string On = "Windows starts in Safe Mode at every restart until this is turned off again. Rig never restarts the PC itself.";
    public const string Off = "Windows starts as usual at the next restart.";
    const string Other = "Windows is set to start in another kind of Safe Mode, which Rig doesn't change. Turn it off in System Configuration (msconfig), under Boot.";

    static bool? OnOf(JsonObject op) => op["on"] is JsonValue v && v.TryGetValue(out bool on) ? on : null;

    public NativeCheck Check(JsonObject op)
    {
        if (!Native.IsAdmin()) throw new RigException(ProtectionStep.NeedsAdmin);
        bool on = OnOf(op) ?? throw new RigException("A Safe Mode step needs on: true to make Windows start in Safe Mode, or on: false to make it start as usual again.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["on"] = on }, 3, [on ? On : Off], []);
    }

    /// The next start as the card shows it: safeModeNext in safeMode.ts reads the first line.
    public static string Next(string? value) => value == null ? "Next restart: Windows as usual" : $"Next restart: Safe Mode ({value})";

    public string Preview(JsonObject op) => $"{Next(Bcd.SafeBoot())}\n{Firmware.EncryptionLine(Firmware.Encryption())}";

    public JsonObject Apply(JsonObject op)
    {
        bool on = OnOf(op)!.Value;
        string? was = Bcd.SafeBoot();
        if (on && was == "minimal") throw new RigException("Windows already starts in Safe Mode at the next restart. Nothing changed.");
        if (!on && was == null) throw new RigException("Windows already starts as usual at the next restart. Nothing changed.");
        if (was is not (null or "minimal")) throw new RigException($"{Other} Nothing changed.");
        if (on) Bcd.SetMinimal(); else Bcd.Delete();
        return new JsonObject { ["was"] = was };
    }

    public string? Verify(JsonObject op)
    {
        string? now = Bcd.SafeBoot();
        return (OnOf(op) == true ? now == "minimal" : now == null) ? null : $"It reads {Next(now)}.";
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        string? was = back["was"] is JsonValue v && v.TryGetValue(out string? s) ? s : null;
        string? now = Bcd.SafeBoot();
        if (now == was) return;
        if (now is not (null or "minimal")) throw new RigException(Other);
        if (was == "minimal") Bcd.SetMinimal(); else Bcd.Delete();
    }

    [DllImport("user32.dll")] static extern int GetSystemMetrics(int which);
    const int SM_CLEANBOOT = 67;

    /// safeMode.state: whether the next start is Safe Mode (null when Windows won't say) and whether this one was.
    public static JsonObject State()
    {
        bool? next;
        try { next = Bcd.SafeBoot() != null; } catch (Exception e) when (e is RigException or System.ComponentModel.Win32Exception or IOException) { next = null; }
        bool now = OperatingSystem.IsWindows() && GetSystemMetrics(SM_CLEANBOOT) != 0;
        return new JsonObject { ["next"] = next, ["now"] = now };
    }
}
