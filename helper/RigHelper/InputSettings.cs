// Keyboard, mouse and ease of use: the keyboards Windows switches between and the keys that switch them, pointer speed
// and Enhance pointer precision, key repeat, and the size of the pointer and of text. packages/core/src/inputSettings.ts
// is the other half.
//
// The read (`step.input`) and the native op `input` run in the worker, as the person: these are the person's own
// settings. Each change is made with SystemParametersInfo and its "save it and tell every window" flags, the way
// Settings and Control Panel make them, so it applies at once instead of after signing out. A keyboard is taken out of
// the switcher and added back with InstallLayoutOrTip (input.dll), Windows' own call for exactly that. Apply notes how
// each was, and Undo puts that back.

using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static class InputSettings
{
    const uint SPI_GETMOUSE = 0x0003, SPI_SETMOUSE = 0x0004, SPI_GETKEYBOARDSPEED = 0x000A, SPI_SETKEYBOARDSPEED = 0x000B, SPI_GETKEYBOARDDELAY = 0x0016, SPI_SETKEYBOARDDELAY = 0x0017;
    const uint SPI_SETCURSORS = 0x0057, SPI_SETLANGTOGGLE = 0x005B, SPI_GETMOUSESPEED = 0x0070, SPI_SETMOUSESPEED = 0x0071;
    const uint SAVE = Native.SPIF_UPDATEINIFILE | Native.SPIF_SENDCHANGE;
    const uint ILOT_UNINSTALL = 0x1;

    [DllImport("user32.dll", SetLastError = true)] static extern bool SystemParametersInfo(uint action, uint param, out int value, uint winIni);
    [DllImport("user32.dll", SetLastError = true)] static extern bool SystemParametersInfo(uint action, uint param, int[] value, uint winIni);
    [DllImport("user32.dll", SetLastError = true)] static extern bool SystemParametersInfo(uint action, uint param, IntPtr value, uint winIni);
    [DllImport("input.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool InstallLayoutOrTip(string profile, uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int LCIDToLocaleName(uint lcid, StringBuilder name, int size, uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetLocaleInfoEx(string locale, uint type, StringBuilder data, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr wParam, string lParam, uint flags, uint timeout, out IntPtr result);

    const string ProfileKey = @"Control Panel\International\User Profile", ToggleKey = @"Keyboard Layout\Toggle", AccessKey = @"Software\Microsoft\Accessibility", CursorsKey = @"Control Panel\Cursors";
    public static readonly Regex KeyboardId = new(@"^[0-9A-F]{4}:(?:[0-9A-F]{8}|\{[0-9A-F-]{36}\}\{[0-9A-F-]{36}\})\z", RegexOptions.IgnoreCase);

    // ----- Keyboards -----

    public sealed record Keyboard(string Id, string Language, string Layout);

    static string Clean(string s) => Regex.Replace(s, @"[;|\x00-\x1f]", " ").Trim();

    static string LanguageName(string id)
    {
        if (!uint.TryParse(id[..4], System.Globalization.NumberStyles.HexNumber, null, out uint lcid)) return id[..4];
        var tag = new StringBuilder(85);
        if (LCIDToLocaleName(lcid, tag, tag.Capacity, 0) == 0) return id[..4];
        var name = new StringBuilder(256);
        // LOCALE_SLOCALIZEDDISPLAYNAME: "English (United States)", in Windows' own language.
        return GetLocaleInfoEx(tag.ToString(), 0x2, name, name.Capacity) > 0 ? Clean(name.ToString()) : tag.ToString();
    }

    static string LayoutName(string id)
    {
        string after = id[5..];
        if (after.StartsWith('{')) return "Input method";
        using var k = Registry.LocalMachine.OpenSubKey($@"SYSTEM\CurrentControlSet\Control\Keyboard Layouts\{after}");
        return k?.GetValue("Layout Text") is string t ? Clean(t) : after;
    }

    /// The keyboards the person switches between, in Windows' order: each language of the user profile, then its keyboards by their order number.
    public static List<Keyboard> Keyboards()
    {
        var list = new List<Keyboard>();
        using var profile = Registry.CurrentUser.OpenSubKey(ProfileKey);
        if (profile?.GetValue("Languages") is not string[] languages) return list;
        foreach (string lang in languages)
        {
            using var k = profile.OpenSubKey(lang);
            if (k == null) continue;
            foreach (var (id, _) in k.GetValueNames().Where(n => KeyboardId.IsMatch(n)).Select(n => (n, k.GetValue(n) is int order ? order : 0)).OrderBy(x => x.Item2))
            {
                string up = id.ToUpperInvariant();
                if (!list.Any(x => x.Id == up)) list.Add(new Keyboard(up, LanguageName(up), LayoutName(up)));
            }
        }
        return list;
    }

    public static string KeyboardsLine(List<Keyboard> list) => string.Join("; ", list.Select(k => $"{k.Id}={k.Language}|{k.Layout}"));

    public static void RemoveKeyboard(string id)
    {
        var list = Keyboards();
        if (!list.Any(k => k.Id == id)) throw new RigException("That keyboard isn't one Windows switches between now. Nothing changed.");
        if (list.Count <= 1) throw new RigException("It's the only keyboard, and Windows needs one to type with. Nothing changed.");
        if (!InstallLayoutOrTip(id, ILOT_UNINSTALL)) throw new RigException("Windows didn't take the keyboard out. Nothing changed.");
    }

    public static void AddKeyboard(string id)
    {
        if (!InstallLayoutOrTip(id, 0)) throw new RigException("Windows didn't add the keyboard back.");
    }

    // ----- The keys that switch keyboards (HKCU\Keyboard Layout\Toggle) -----

    static readonly string[] ToggleNames = ["Language Hotkey", "Layout Hotkey", "Hotkey"];
    static readonly Dictionary<string, string> Codes = new() { ["1"] = "altShift", ["2"] = "ctrlShift", ["3"] = "none", ["4"] = "grave" };

    /// The keys that switch: the language keys, or the layout keys when only those are on. Windows' own are Left Alt + Shift and Ctrl + Shift.
    public static string Hotkey()
    {
        using var k = Registry.CurrentUser.OpenSubKey(ToggleKey);
        string language = k?.GetValue("Language Hotkey") as string ?? k?.GetValue("Hotkey") as string ?? "1";
        string layout = k?.GetValue("Layout Hotkey") as string ?? "2";
        string pick = language != "3" ? language : layout;
        return Codes.GetValueOrDefault(pick.Trim(), "altShift");
    }

    public static JsonObject ToggleValues()
    {
        using var k = Registry.CurrentUser.OpenSubKey(ToggleKey);
        var o = new JsonObject();
        foreach (string n in ToggleNames) o[n] = k?.GetValue(n) is string s ? s : null;
        return o;
    }

    public static void SetToggle(IReadOnlyDictionary<string, string?> values)
    {
        using (var k = Registry.CurrentUser.CreateSubKey(ToggleKey))
            foreach (var (n, v) in values)
            {
                if (v == null) k.DeleteValue(n, throwOnMissingValue: false);
                else k.SetValue(n, v, RegistryValueKind.String);
            }
        // Windows reads the keys again from where it keeps them.
        if (!SystemParametersInfo(SPI_SETLANGTOGGLE, 0, IntPtr.Zero, Native.SPIF_SENDCHANGE)) throw new RigException("Windows didn't take the new keys.");
    }

    public static Dictionary<string, string?> ToggleFor(string key)
    {
        string code = key switch { "altShift" => "1", "ctrlShift" => "2", _ => "3" };
        // One combination switches; the other is off, so a slip of Ctrl + Shift doesn't switch the layout behind it.
        return new() { ["Language Hotkey"] = code, ["Hotkey"] = code, ["Layout Hotkey"] = "3" };
    }

    // ----- Pointer, key repeat, sizes -----

    public static int PointerSpeed() => SystemParametersInfo(SPI_GETMOUSESPEED, 0, out int v, 0) ? v : throw new RigException("Windows didn't say the pointer speed.");
    public static void SetPointerSpeed(int v) { if (!SystemParametersInfo(SPI_SETMOUSESPEED, 0, (IntPtr)v, SAVE)) throw new RigException("Windows didn't take the pointer speed."); }

    public static int[] Mouse()
    {
        var v = new int[3];
        return SystemParametersInfo(SPI_GETMOUSE, 0, v, 0) ? v : throw new RigException("Windows didn't say how the pointer speeds up.");
    }
    public static bool Precision() => Mouse()[2] != 0;
    public static void SetMouse(int[] v) { if (!SystemParametersInfo(SPI_SETMOUSE, 0, v, SAVE)) throw new RigException("Windows didn't take Enhance pointer precision."); }

    public static (int Delay, int Rate) Repeat() =>
        SystemParametersInfo(SPI_GETKEYBOARDDELAY, 0, out int d, 0) && SystemParametersInfo(SPI_GETKEYBOARDSPEED, 0, out int r, 0) ? (d, r) : throw new RigException("Windows didn't say how keys repeat.");
    public static void SetRepeat(int delay, int rate)
    {
        if (!SystemParametersInfo(SPI_SETKEYBOARDDELAY, (uint)delay, IntPtr.Zero, SAVE) || !SystemParametersInfo(SPI_SETKEYBOARDSPEED, (uint)rate, IntPtr.Zero, SAVE)) throw new RigException("Windows didn't take the key repeat.");
    }

    static int? Dword(string key, string name)
    {
        using var k = Registry.CurrentUser.OpenSubKey(key);
        return k?.GetValue(name) is int v ? v : null;
    }

    static void SetDword(string key, string name, int? value)
    {
        using var k = Registry.CurrentUser.CreateSubKey(key);
        if (value is int v) k.SetValue(name, v, RegistryValueKind.DWord);
        else k.DeleteValue(name, throwOnMissingValue: false);
    }

    /// Windows' pointer size, 1 (its own) to 15, as Settings, Accessibility, Mouse pointer keeps it.
    public static int CursorSize() => Math.Clamp(Dword(AccessKey, "CursorSize") ?? 1, 1, 15);
    public static JsonObject CursorValues() => new() { ["size"] = Dword(AccessKey, "CursorSize"), ["base"] = Dword(CursorsKey, "CursorBaseSize") };
    public static void SetCursor(int? size, int? baseSize)
    {
        SetDword(AccessKey, "CursorSize", size);
        SetDword(CursorsKey, "CursorBaseSize", baseSize);
        if (!SystemParametersInfo(SPI_SETCURSORS, 0, IntPtr.Zero, SAVE)) throw new RigException("Windows didn't load the pointer again.");
    }
    public static int BaseFor(int size) => 32 + (size - 1) * 16;

    /// Text size, 100 to 225 percent, as Settings, Accessibility, Text size keeps it.
    public static int TextSize() => Math.Clamp(Dword(AccessKey, "TextScaleFactor") ?? 100, 100, 225);
    public static int? TextValue() => Dword(AccessKey, "TextScaleFactor");
    public static void SetText(int? value)
    {
        SetDword(AccessKey, "TextScaleFactor", value);
        const uint WM_SETTINGCHANGE = 0x001A, SMTO_ABORTIFHUNG = 0x2;
        SendMessageTimeout((IntPtr)0xffff, WM_SETTINGCHANGE, IntPtr.Zero, "WindowMetrics", SMTO_ABORTIFHUNG, 2000, out _);
    }

    /// The worker's read. It changes nothing.
    public static JsonObject Read()
    {
        var o = new JsonObject { ["keyboards"] = new JsonArray(Keyboards().Select(k => (JsonNode)new JsonObject { ["id"] = k.Id, ["language"] = k.Language, ["layout"] = k.Layout }).ToArray()), ["hotkey"] = Hotkey() };
        try { o["pointerSpeed"] = PointerSpeed(); } catch (RigException) { }
        try { o["precision"] = Precision(); } catch (RigException) { }
        try { var (d, r) = Repeat(); o["repeatDelay"] = d; o["repeatRate"] = r; } catch (RigException) { }
        o["cursorSize"] = CursorSize();
        o["textSize"] = TextSize();
        return o;
    }
}

/// The native op `input`: one keyboard, mouse or size setting, applied now.
sealed class InputStep : INativeStep
{
    public const string OpName = "input";
    public string Name => OpName;

    const string Why = "A setting Windows' own Settings changes, applied now. Rig notes how it was and puts it back exactly.";
    const string RemoveWhy = "Takes a keyboard out of the ones Windows switches between, as Settings, Language does. Undo adds the same keyboard back.";

    static int Whole(JsonNode? n, int min, int max, string what)
    {
        if (n is JsonValue v && v.TryGetValue(out int i) && i >= min && i <= max) return i;
        throw new RigException($"{what} must be a whole number from {min} to {max}.");
    }

    static string Text(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s.Trim() : "";

    public NativeCheck Check(JsonObject op)
    {
        var kept = new JsonObject { ["name"] = OpName };
        string set = Text(op["set"]);
        switch (set)
        {
            case "pointerSpeed": kept["set"] = set; kept["value"] = Whole(op["value"], 1, 20, "value"); break;
            case "precision":
                if (op["on"] is not JsonValue pv || !pv.TryGetValue(out bool on)) throw new RigException("on must be true or false.");
                kept["set"] = set; kept["on"] = on; break;
            case "repeat": kept["set"] = set; kept["delay"] = Whole(op["delay"], 0, 3, "delay"); kept["rate"] = Whole(op["rate"], 0, 31, "rate"); break;
            case "cursorSize": kept["set"] = set; kept["value"] = Whole(op["value"], 1, 15, "value"); break;
            case "textSize": kept["set"] = set; kept["value"] = Whole(op["value"], 100, 225, "value"); break;
            case "hotkey":
                string key = Text(op["key"]);
                if (key is not ("altShift" or "ctrlShift" or "none")) throw new RigException("key must be altShift, ctrlShift or none.");
                kept["set"] = set; kept["key"] = key; break;
            case "removeKeyboard":
                string id = Text(op["keyboard"]).ToUpperInvariant();
                if (!InputSettings.KeyboardId.IsMatch(id)) throw new RigException("keyboard must be its id, like 0809:00000809.");
                kept["set"] = set; kept["keyboard"] = id; break;
            default: throw new RigException("set must be pointerSpeed, precision, repeat, cursorSize, textSize, hotkey or removeKeyboard.");
        }
        return new NativeCheck(kept, 1, [set == "removeKeyboard" ? RemoveWhy : Why], []);
    }

    static string S(JsonObject o, string key) => o[key]!.GetValue<string>();
    static int I(JsonObject o, string key) => o[key]!.GetValue<int>();
    static int? N(JsonNode? n) => n is JsonValue v && v.TryGetValue(out int i) ? i : null;

    public string Preview(JsonObject op) => S(op, "set") switch
    {
        "pointerSpeed" => InputSettings.PointerSpeed().ToString(),
        "precision" => InputSettings.Precision() ? "on" : "off",
        "repeat" => $"{InputSettings.Repeat().Delay}/{InputSettings.Repeat().Rate}",
        "cursorSize" => InputSettings.CursorSize().ToString(),
        "textSize" => InputSettings.TextSize().ToString(),
        "hotkey" => InputSettings.Hotkey(),
        _ => InputSettings.KeyboardsLine(InputSettings.Keyboards()),
    };

    public JsonObject Apply(JsonObject op)
    {
        switch (S(op, "set"))
        {
            case "pointerSpeed": { int was = InputSettings.PointerSpeed(); InputSettings.SetPointerSpeed(I(op, "value")); return new JsonObject { ["value"] = was }; }
            case "precision":
            {
                var was = InputSettings.Mouse();
                InputSettings.SetMouse(op["on"]!.GetValue<bool>() ? [6, 10, 1] : [0, 0, 0]);
                return new JsonObject { ["mouse"] = new JsonArray(was.Select(x => (JsonNode)x).ToArray()) };
            }
            case "repeat": { var (d, r) = InputSettings.Repeat(); InputSettings.SetRepeat(I(op, "delay"), I(op, "rate")); return new JsonObject { ["delay"] = d, ["rate"] = r }; }
            case "cursorSize":
            {
                var was = InputSettings.CursorValues();
                int size = I(op, "value");
                InputSettings.SetCursor(size, InputSettings.BaseFor(size));
                return was;
            }
            case "textSize": { int? was = InputSettings.TextValue(); InputSettings.SetText(I(op, "value")); return new JsonObject { ["value"] = was }; }
            case "hotkey": { var was = InputSettings.ToggleValues(); InputSettings.SetToggle(InputSettings.ToggleFor(S(op, "key"))); return new JsonObject { ["toggle"] = was }; }
            default: InputSettings.RemoveKeyboard(S(op, "keyboard")); return new JsonObject { ["keyboard"] = S(op, "keyboard") };
        }
    }

    public string? Verify(JsonObject op)
    {
        string now = Preview(op);
        string? want = S(op, "set") switch
        {
            "pointerSpeed" or "cursorSize" or "textSize" => I(op, "value").ToString(),
            "precision" => op["on"]!.GetValue<bool>() ? "on" : "off",
            "repeat" => $"{I(op, "delay")}/{I(op, "rate")}",
            "hotkey" => S(op, "key"),
            _ => null,
        };
        if (want != null) return now == want ? null : $"Windows reads it as {now}.";
        return InputSettings.Keyboards().Any(k => k.Id == S(op, "keyboard")) ? "The keyboard is still in Windows' list." : null;
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        switch (S(op, "set"))
        {
            case "pointerSpeed": InputSettings.SetPointerSpeed(I(back, "value")); break;
            case "precision": InputSettings.SetMouse((back["mouse"] as JsonArray ?? []).Select(x => x!.GetValue<int>()).ToArray() is { Length: 3 } m ? m : throw new RigException("Rig has no note of how the pointer sped up.")); break;
            case "repeat": InputSettings.SetRepeat(I(back, "delay"), I(back, "rate")); break;
            case "cursorSize": InputSettings.SetCursor(N(back["size"]), N(back["base"])); break;
            case "textSize": InputSettings.SetText(N(back["value"])); break;
            case "hotkey":
                var toggle = back["toggle"] as JsonObject ?? throw new RigException("Rig has no note of the keys.");
                InputSettings.SetToggle(toggle.ToDictionary(kv => kv.Key, kv => kv.Value is JsonValue v && v.TryGetValue(out string? s) ? s : null));
                break;
            default: InputSettings.AddKeyboard(S(back, "keyboard")); break;
        }
    }

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new InputStep();
        try
        {
            var kept = step.Check(new JsonObject { ["name"] = OpName, ["set"] = "pointerSpeed", ["value"] = 12, ["script"] = "x" });
            if (kept.Op.Count != 3 || kept.Op["script"] != null || kept.Tier != 1 || kept.Touches.Count != 0) problems.Add("input's check kept more than the setting, or isn't tier 1");
            if (step.Check(new JsonObject { ["name"] = OpName, ["set"] = "removeKeyboard", ["keyboard"] = "0809:00000809" }).Op["keyboard"]?.ToString() != "0809:00000809") problems.Add("input's check lost the keyboard");
            foreach (var bad in new JsonObject[]
            {
                new() { ["name"] = OpName, ["set"] = "pointerSpeed", ["value"] = 21 },
                new() { ["name"] = OpName, ["set"] = "textSize", ["value"] = 300 },
                new() { ["name"] = OpName, ["set"] = "hotkey", ["key"] = "grave" },
                new() { ["name"] = OpName, ["set"] = "removeKeyboard", ["keyboard"] = @"..\Run" },
                new() { ["name"] = OpName, ["set"] = "precision", ["on"] = "yes" },
                new() { ["name"] = OpName, ["set"] = "volume" },
            })
            {
                try { step.Check(bad); problems.Add($"input took {bad.ToJsonString()}"); } catch (RigException) { }
            }
            // The read answers without changing anything; a runner's service account may have no keyboards listed.
            var read = InputSettings.Read();
            if (read["pointerSpeed"] is JsonNode speed && speed.GetValue<int>() is < 1 or > 20) problems.Add($"input read the pointer speed as {speed}");
            if (read["textSize"]?.GetValue<int>() is not (>= 100 and <= 225)) problems.Add("input read the text size out of Windows' range");
            if (read["hotkey"]?.ToString() is not ("altShift" or "ctrlShift" or "none" or "grave")) problems.Add("input read the switch keys as something else");
            foreach (var k in read["keyboards"] as JsonArray ?? [])
                if (!InputSettings.KeyboardId.IsMatch(k!["id"]!.ToString())) problems.Add($"input read a keyboard id \"{k["id"]}\"");
            if (InputSettings.ToggleFor("none").Values.Any(v => v != "3")) problems.Add("input's no-keys setting leaves a key on");
            if (InputSettings.BaseFor(1) != 32 || InputSettings.BaseFor(15) != 256) problems.Add("input's pointer sizes are off");
        }
        catch (Exception e) { problems.Add($"input self-test hit a problem: {e.Message}"); }
        return problems;
    }
}
