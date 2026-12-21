// The native op `directx`: one key of DirectX's own settings for every game, "Optimizations for windowed games"
// (SwapEffectUpgradeEnable) or "Variable refresh rate" (VRROptimizeEnable), as Settings, Display, Graphics sets them.
// packages/core/src/gameReady.ts is the other half.
//
// Windows keeps both, with Auto HDR and others, in one text value, HKCU\Software\Microsoft\DirectX\UserGpuPreferences
// \DirectXUserGlobalSettings, like "SwapEffectUpgradeEnable=1;VRROptimizeEnable=0;". A registry recipe would write the
// whole text and wipe the keys it doesn't name, so this op is the helper's own code: it changes the one key and keeps
// the rest as they were, in the worker, as the person. Undo writes back the exact text, or takes the value away when
// there was none. Games read it when they start.

using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace Rig.Helper;

sealed class DirectxStep : INativeStep
{
    public const string OpName = "directx";
    public string Name => OpName;

    const string Key = @"Software\Microsoft\DirectX\UserGpuPreferences", Value = "DirectXUserGlobalSettings";
    static readonly Dictionary<string, string> Keys = new() { ["windowedGames"] = "SwapEffectUpgradeEnable", ["vrr"] = "VRROptimizeEnable" };

    public NativeCheck Check(JsonObject op)
    {
        string setting = op["setting"] is JsonValue sv && sv.TryGetValue(out string? s) ? s : "";
        if (!Keys.ContainsKey(setting)) throw new RigException("setting must be windowedGames or vrr.");
        if (op["on"] is not JsonValue ov || !ov.TryGetValue(out bool on)) throw new RigException("on must be true or false.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["setting"] = setting, ["on"] = on }, 1,
            ["A graphics setting from Settings, Display, Graphics. Rig changes only this one key and puts back the exact value on undo. Games pick it up the next time they start."], []);
    }

    static string? Text()
    {
        using var k = Registry.CurrentUser.OpenSubKey(Key);
        return k?.GetValue(Value) as string;
    }

    static void Write(string? text)
    {
        using var k = Registry.CurrentUser.CreateSubKey(Key);
        if (text == null) k.DeleteValue(Value, throwOnMissingValue: false);
        else k.SetValue(Value, text, RegistryValueKind.String);
    }

    /// One key's value in the text: true, false, or null when it isn't there. gameReady.ts directxValue gives the same.
    public static bool? ValueOf(string? text, string key)
    {
        foreach (var part in (text ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            if (part.StartsWith(key + "=", StringComparison.Ordinal)) return part[(key.Length + 1)..] != "0";
        return null;
    }

    /// The text with one key set and the others kept, in their order. gameReady.ts withDirectx gives the same.
    public static string With(string? text, string key, bool on) =>
        string.Concat((text ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(p => !p.StartsWith(key + "=", StringComparison.Ordinal)).Append($"{key}={(on ? 1 : 0)}").Select(p => p + ";"));

    static string KeyOf(JsonObject op) => Keys[op["setting"]!.GetValue<string>()];

    public string Preview(JsonObject op) => ValueOf(Text(), KeyOf(op)) switch { true => "on", false => "off", null => "not set" };

    public JsonObject Apply(JsonObject op)
    {
        string? was = Text();
        Write(With(was, KeyOf(op), op["on"]!.GetValue<bool>()));
        return new JsonObject { ["text"] = was };
    }

    public string? Verify(JsonObject op) => ValueOf(Text(), KeyOf(op)) == op["on"]!.GetValue<bool>() ? null : $"It reads {Preview(op)}.";

    public void Undo(JsonObject op, JsonObject back) => Write(back["text"] is JsonValue v && v.TryGetValue(out string? t) ? t : null);

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new DirectxStep();
        try
        {
            var kept = step.Check(new JsonObject { ["name"] = OpName, ["setting"] = "vrr", ["on"] = true, ["text"] = "AutoHDREnable=1;" });
            if (kept.Op.Count != 3 || kept.Op["text"] != null || kept.Tier != 1 || kept.Touches.Count != 0) problems.Add("directx's check kept more than the setting, or isn't tier 1");
            foreach (var bad in new JsonObject[] { new() { ["name"] = OpName, ["setting"] = "AutoHDREnable", ["on"] = true }, new() { ["name"] = OpName, ["setting"] = "vrr", ["on"] = 1 } })
            {
                try { step.Check(bad); problems.Add($"directx took {bad.ToJsonString()}"); } catch (RigException) { }
            }
            if (With("AutoHDREnable=2097;VRROptimizeEnable=0;", "VRROptimizeEnable", true) != "AutoHDREnable=2097;VRROptimizeEnable=1;") problems.Add("directx didn't keep the other keys");
            if (With(null, "SwapEffectUpgradeEnable", true) != "SwapEffectUpgradeEnable=1;") problems.Add("directx wrote a new text wrong");
            if (ValueOf("SwapEffectUpgradeEnable=0;", "SwapEffectUpgradeEnable") != false || ValueOf("", "VRROptimizeEnable") != null) problems.Add("directx read a key wrong");
            if (step.Preview(kept.Op) is not ("on" or "off" or "not set")) problems.Add("directx's preview read something else");
        }
        catch (Exception e) { problems.Add($"directx self-test hit a problem: {e.Message}"); }
        return problems;
    }
}
