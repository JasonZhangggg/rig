// One checked action in an app's window: screen.classify and screen.act.
//
// Everything a window shows is text from outside. This file is written so
// that such text can't make Rig click, type or press anything the person
// wasn't asked about, or do it somewhere else than they were asked about:
//
//   classify   names a window and one action: a control (by the id UI
//              Automation gives it) with a verb, or one mouse or keyboard
//              action in the window's own picture. The helper reads the
//              window's program itself and holds it to the rules; a worker,
//              as the person, finds what the action would land on (the
//              control, the control under the spot, or the control the
//              keyboard is in). The helper then says what kind of action it
//              is, whether Rig refuses it, and every reason to ask first. It
//              keeps what was found in memory under a nonce and answers.
//   act        takes the nonce and nothing else. There is no way to hand it
//              a window, a spot or a text: those are the ones kept. A nonce
//              works once, for a minute. The helper reads the program again;
//              the worker, in one go, finds the window and the target again,
//              compares both with what was kept, checks the window is in
//              front and that a click would land in it, acts, and looks at
//              what is in front afterwards. Any difference stops it. When
//              Rig's own window is in front, as it is right after the person
//              pressed Allow there, the helper brings the window forward first;
//              any other window in front stops it.
//
// What a window's text can and can't do here:
//   - A control's name is read into one place, `target.name`. A name can add
//     a refusal (rules `neverNames`) and nothing else: what kind of action it
//     is, and whether it needs asking, come from the action and the control's
//     kind. Reasons to ask are codes of Rig's permission rules (unnamed,
//     offList, password, fileDialog), whose words live in packages/core, so
//     no sentence Rig answers holds an app's text.
//   - `clean` is about the window: a trusted program's own text (ScreenRules.
//     Trusted), the target not in a document or web content. Only an action
//     on the short list below goes without a reason to ask: choosing a tab or
//     a tree row, folding and unfolding, scrolling a list or a page, moving
//     the mouse, and setting a named checkbox, radio button, list row or
//     slider in a clean window. Everything else asks, whatever it is called.
//   - A menu, drop-down list or context menu is a top-level window of its
//     own. One the window's own process has open above it counts as part of
//     the window; any other window over a spot is in the way.
//   - A password box takes no typing, keys, value or press. A plain click or
//     the focus verb only puts the keyboard there, and asks as a password box.
//   - Typed text is the text that was checked, and holds no key presses: no
//     control or invisible characters. Key presses are one key from a fixed
//     table with Ctrl, Alt and Shift. The Windows key and keys that switch to
//     another window are refused.
//
// The calls that move the mouse or press keys are private to ScreenHand, and
// each takes a Proof, which only ScreenHand.Recheck makes. ScreenWalk.cs
// still types nothing and moves nothing.

using System.Collections.Concurrent;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

/// One action, as Rig keeps it. `Kind` is "control" (a UI Automation verb on `Element`) or "input" (a mouse or keyboard
/// action). `Does` is the verb or the action's name. `Text` is the value to set, the text to type, or the key press in
/// Rig's own spelling. `X`, `Y` are a spot in the window's picture and `Scale` how many picture pixels one real pixel is.
public sealed record ScreenAction(string Kind, string Does, string Element = "", int X = 0, int Y = 0, string Scale = "1", string Text = "", string Direction = "", int Amount = 0)
{
    public static readonly string[] Verbs = ["invoke", "toggle", "select", "expand", "collapse", "setValue", "focus"];
    public static readonly string[] Clicks = ["left_click", "double_click", "right_click"];
    public static readonly string[] Members = [.. Clicks, "scroll", "mouse_move", "type", "key"];
    public const int MaxText = 2000, MaxValue = 200, MaxScroll = 10;

    static readonly Regex Runtime = new(@"^-?\d{1,10}(\.-?\d{1,10}){0,31}\z");

    public bool Pointed => Kind == "input" && Does is not ("type" or "key");
    public bool Keyboard => Kind == "input" && Does is "type" or "key";
    /// How it reaches the app, in the words of Rig's permission rules: a control's own pattern, a spot, or the keyboard.
    public string Via => Kind == "control" ? "element" : Keyboard ? "keys" : "coordinate";
    public double ScaleBy => double.Parse(Scale, CultureInfo.InvariantCulture);

    static RigException Shape => new(ScreenRules.Words("act-shape"));
    static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s : null;
    /// A number however it was written, or null when it isn't one.
    public static double? Number(JsonNode? n) => n is JsonValue && n.GetValueKind() == JsonValueKind.Number && Json.Num(n, double.NaN) is var d && double.IsFinite(d) ? d : null;
    static int? Whole(JsonNode? n) => Number(n) is double d && d == Math.Floor(d) && Math.Abs(d) <= 100_000 ? (int)d : null;
    static void Only(JsonObject o, params string[] keys) { if (o.Any(kv => !keys.Contains(kv.Key))) throw Shape; }

    /// Text Rig will type or set: what the person reads on the card is what goes in. No control characters (Enter and Tab
    /// are key presses, asked about as such), nothing invisible, nothing that reorders how the line shows.
    public static bool Typable(string text, int most) =>
        text.Length >= 1 && text.Length <= most && !text.Any(c => char.GetUnicodeCategory(c) is UnicodeCategory.Control or UnicodeCategory.Format or UnicodeCategory.LineSeparator
            or UnicodeCategory.ParagraphSeparator or UnicodeCategory.PrivateUse or UnicodeCategory.OtherNotAssigned)
        && !Enumerable.Range(0, text.Length).Any(i => char.IsSurrogate(text[i]) && !(char.IsHighSurrogate(text[i]) && i + 1 < text.Length && char.IsLowSurrogate(text[i + 1])) && !(char.IsLowSurrogate(text[i]) && i > 0 && char.IsHighSurrogate(text[i - 1])));

    /// Reads an action as it was sent. Anything it doesn't know, in any part, is refused.
    public static ScreenAction Parse(JsonObject a)
    {
        if (a.ContainsKey("verb") == a.ContainsKey("member")) throw Shape;
        if (a.ContainsKey("verb"))
        {
            Only(a, "element", "verb", "value");
            if (Str(a["verb"]) is not string verb || !Verbs.Contains(verb) || Str(a["element"]) is not string element || !Runtime.IsMatch(element)) throw Shape;
            if (verb != "setValue") return a.ContainsKey("value") ? throw Shape : new ScreenAction("control", verb, element);
            return Str(a["value"]) is string value && Typable(value, MaxValue) ? new ScreenAction("control", verb, element, Text: value) : throw Shape;
        }
        if (Str(a["member"]) is not string member || !Members.Contains(member)) throw Shape;
        if (member is "type" or "key")
        {
            Only(a, "member", "text");
            if (Str(a["text"]) is not string text) throw Shape;
            if (member == "type") return Typable(text, MaxText) ? new ScreenAction("input", member, Text: text) : throw Shape;
            return new ScreenAction("input", member, Text: Keys.Spell(text));
        }
        Only(a, member == "scroll" ? ["member", "coordinate", "scale", "scroll_direction", "scroll_amount"] : ["member", "coordinate", "scale"]);
        if (a["coordinate"] is not JsonArray { Count: 2 } at || Whole(at[0]) is not int x || Whole(at[1]) is not int y || x < 0 || y < 0) throw Shape;
        double scale = a.ContainsKey("scale") ? Number(a["scale"]) ?? 0 : 1;
        if (scale < 0.1 || scale > 8) throw Shape;
        string direction = "";
        int amount = 0;
        if (member == "scroll")
        {
            direction = Str(a["scroll_direction"]) ?? "";
            amount = a.ContainsKey("scroll_amount") ? Whole(a["scroll_amount"]) ?? 0 : 3;
            if (direction is not ("up" or "down" or "left" or "right") || amount < 1 || amount > MaxScroll) throw Shape;
        }
        return new ScreenAction("input", member, X: x, Y: y, Scale: scale.ToString("R", CultureInfo.InvariantCulture), Direction: direction, Amount: amount);
    }

    public JsonObject ToJson() => new()
    {
        ["kind"] = Kind, ["does"] = Does, ["element"] = Element, ["x"] = X, ["y"] = Y, ["scale"] = Scale, ["text"] = Text, ["direction"] = Direction, ["amount"] = Amount,
    };

    /// Reads an action the helper wrote for its worker.
    public static ScreenAction From(JsonNode? n) => new(
        n?["kind"]?.ToString() ?? "", n?["does"]?.ToString() ?? "", n?["element"]?.ToString() ?? "", (int)Json.Num(n?["x"], 0), (int)Json.Num(n?["y"], 0),
        n?["scale"]?.ToString() ?? "1", n?["text"]?.ToString() ?? "", n?["direction"]?.ToString() ?? "", (int)Json.Num(n?["amount"], 0));

    /// What an approval is of: every part of the action, so no two actions share one.
    public string Hash() => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("rig-act-1\n" + HelperStep.Encoded(ToJson())))).ToLowerInvariant();
    public string TextHash() => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Text))).ToLowerInvariant();

    /// The spot on the screen, in real pixels, that a spot in the window's picture stands for: the real pixel under the
    /// middle of that picture pixel. The picture starts at the top left corner of the window's visible frame and shows
    /// `scale` picture pixels for each real one. Null when the spot is outside the window.
    internal static POINT? ToScreen(int[] frame, int x, int y, double scale)
    {
        int dx = (int)Math.Floor((x + 0.5) / scale), dy = (int)Math.Floor((y + 0.5) / scale);
        return dx < 0 || dy < 0 || dx >= frame[2] - frame[0] || dy >= frame[3] - frame[1] ? null : new POINT { X = frame[0] + dx, Y = frame[1] + dy };
    }
}

/// The keys Rig presses: one key from this table, with Ctrl, Alt and Shift. Nothing else has a number here, so nothing
/// else can be pressed: not the Windows key, not Print Screen, not a media or power key.
public static class Keys
{
    public const ushort Ctrl = 0x11, Alt = 0x12, Shift = 0x10, LWin = 0x5B, RWin = 0x5C;
    static readonly string[] WinNames = ["win", "windows", "super", "meta", "cmd", "command", "lwin", "rwin", "super_l", "super_r", "meta_l", "meta_r"];
    static readonly Dictionary<string, string> Mods = new() { ["ctrl"] = "ctrl", ["control"] = "ctrl", ["control_l"] = "ctrl", ["control_r"] = "ctrl", ["alt"] = "alt", ["alt_l"] = "alt", ["alt_r"] = "alt", ["shift"] = "shift", ["shift_l"] = "shift", ["shift_r"] = "shift" };
    static readonly Dictionary<string, string> Names = new()
    {
        ["return"] = "enter", ["kp_enter"] = "enter", ["esc"] = "escape", ["del"] = "delete", ["ins"] = "insert", ["page_up"] = "pageup", ["prior"] = "pageup", ["pgup"] = "pageup",
        ["page_down"] = "pagedown", ["next"] = "pagedown", ["pgdn"] = "pagedown", ["arrowleft"] = "left", ["arrowright"] = "right", ["arrowup"] = "up", ["arrowdown"] = "down", [" "] = "space",
    };
    /// A key's Windows number, and whether it is one of the keys Windows wants marked as extended.
    static readonly Dictionary<string, (ushort Vk, bool Extended)> Table = Build();

    static Dictionary<string, (ushort, bool)> Build()
    {
        var t = new Dictionary<string, (ushort, bool)>
        {
            ["enter"] = (0x0D, false), ["tab"] = (0x09, false), ["escape"] = (0x1B, false), ["backspace"] = (0x08, false), ["space"] = (0x20, false),
            ["delete"] = (0x2E, true), ["insert"] = (0x2D, true), ["home"] = (0x24, true), ["end"] = (0x23, true), ["pageup"] = (0x21, true), ["pagedown"] = (0x22, true),
            ["left"] = (0x25, true), ["up"] = (0x26, true), ["right"] = (0x27, true), ["down"] = (0x28, true),
        };
        for (char c = 'a'; c <= 'z'; c++) t[c.ToString()] = ((ushort)(0x41 + c - 'a'), false);
        for (char c = '0'; c <= '9'; c++) t[c.ToString()] = ((ushort)(0x30 + c - '0'), false);
        for (int f = 1; f <= 12; f++) t[$"f{f}"] = ((ushort)(0x70 + f - 1), false);
        return t;
    }

    /// A key press as it was asked for ("ctrl+s", "Return", "alt+F4") in Rig's own spelling: ctrl, alt, shift in that
    /// order, then the key. Throws what Rig says of one it doesn't press.
    public static string Spell(string asked)
    {
        var parts = asked == "+" ? ["+"] : asked.Split('+').Select(p => p == " " ? p : p.Trim().ToLowerInvariant()).ToArray();
        if (parts.Length is 0 or > 4 || asked.Length > 40) throw new RigException(ScreenRules.Words("act-shape"));
        if (parts.Any(WinNames.Contains)) throw new RigException(ScreenRules.Words("act-leave-keys"));
        var mods = new HashSet<string>();
        string? key = null;
        foreach (string part in parts)
        {
            if (Mods.TryGetValue(part, out string? mod)) { if (!mods.Add(mod)) throw new RigException(ScreenRules.Words("act-shape")); continue; }
            string name = Names.GetValueOrDefault(part, part);
            if (key != null || !Table.ContainsKey(name)) throw new RigException(ScreenRules.Words("act-shape"));
            key = name;
        }
        if (key == null) throw new RigException(ScreenRules.Words("act-shape"));
        string spelled = string.Join("+", new[] { "ctrl", "alt", "shift" }.Where(mods.Contains).Append(key));
        if (ScreenRules.Act.LeaveKeys.Contains(spelled)) throw new RigException(ScreenRules.Words("act-leave-keys"));
        return spelled;
    }

    /// The Windows key numbers of a key press in Rig's spelling: the keys to hold, then the key, and whether it is extended.
    public static (ushort[] Held, ushort Key, bool Extended) Numbers(string spelled)
    {
        var parts = spelled.Split('+');
        var (vk, extended) = Table[parts[^1]];
        return (parts[..^1].Select(m => m switch { "ctrl" => Ctrl, "alt" => Alt, _ => Shift }).ToArray(), vk, extended);
    }
}

/// screen.classify and screen.act in the helper: the rules, the judgement, and the nonces.
public static class ScreenAct
{
    public const int MaxKept = 64;
    /// The kinds of control whose name and state count as plain, as in a look (rules `screen.about`).
    static readonly int[] CleanTypes = [Uia.Button, Uia.CheckBox, Uia.ComboBox, Uia.ListItem, Uia.RadioButton, Uia.Slider, Uia.TabItem, Uia.TreeItem];
    static readonly int[] Folds = [Uia.TreeItem, Uia.Group, Uia.ComboBox, Uia.ListItem, Uia.DataItem];
    static readonly Dictionary<int, string> TypeNames = new()
    {
        [50000] = "Button", [50001] = "Calendar", [50002] = "CheckBox", [50003] = "ComboBox", [50004] = "Edit", [50005] = "Hyperlink", [50006] = "Image", [50007] = "ListItem", [50008] = "List", [50009] = "Menu",
        [50010] = "MenuBar", [50011] = "MenuItem", [50012] = "ProgressBar", [50013] = "RadioButton", [50014] = "ScrollBar", [50015] = "Slider", [50016] = "Spinner", [50017] = "StatusBar", [50018] = "Tab",
        [50019] = "TabItem", [50020] = "Text", [50021] = "ToolBar", [50022] = "ToolTip", [50023] = "Tree", [50024] = "TreeItem", [50025] = "Custom", [50026] = "Group", [50027] = "Thumb", [50028] = "DataGrid",
        [50029] = "DataItem", [50030] = "Document", [50031] = "SplitButton", [50032] = "Window", [50033] = "Pane", [50034] = "Header", [50035] = "HeaderItem", [50036] = "Table", [50037] = "TitleBar",
        [50038] = "Separator", [50039] = "SemanticZoom", [50040] = "AppBar",
    };
    /// A control type in words a card can show, for a control with no name. Rig's words, never the app's.
    static readonly Dictionary<int, string> Kinds = new()
    {
        [50000] = "button", [50001] = "calendar", [50002] = "check box", [50003] = "drop-down", [50004] = "text box", [50005] = "link", [50006] = "picture", [50007] = "list row",
        [50008] = "list", [50009] = "menu", [50010] = "menu bar", [50011] = "menu item", [50012] = "progress bar", [50013] = "radio button", [50014] = "scroll bar", [50015] = "slider",
        [50016] = "number box", [50017] = "status bar", [50018] = "row of tabs", [50019] = "tab", [50020] = "text", [50021] = "toolbar", [50022] = "tooltip", [50023] = "tree",
        [50024] = "tree row", [50025] = "control", [50026] = "group", [50027] = "handle", [50028] = "table", [50029] = "table row", [50030] = "document", [50031] = "split button",
        [50032] = "window", [50033] = "pane", [50034] = "header", [50035] = "column header", [50036] = "table", [50037] = "title bar", [50038] = "separator", [50039] = "zoom view",
        [50040] = "app bar",
    };
    /// A control type's number from UI Automation's name for it, or 0. For the shared vectors (rules/act-vectors.json).
    internal static int TypeOf(string name) => TypeNames.FirstOrDefault(t => t.Value == name).Key;
    /// A control type in Rig's own words, for screen.tree.
    internal static string KindOf(int type) => Kinds.GetValueOrDefault(type, "control");

    static string W(string which) => ScreenRules.Words(which);
    static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s : null;
    static bool Flag(JsonNode? n) => n?.GetValueKind() == JsonValueKind.True;

    /// What the helper itself read of a window's program, and what the rules say of it.
    public sealed record AppFacts(int Pid, long Started, string Image, string? Family, string? Signer, bool Listed, bool Trusted)
    {
        public JsonObject ToJson() => new() { ["image"] = Image, ["signer"] = Signer, ["family"] = Family ?? "", ["listed"] = Listed, ["trusted"] = Trusted };
    }

    /// What kind of action it is, how it reaches the app, whether the window's text counts as Rig's own, why Rig refuses
    /// it (or null), and every reason to ask first, as codes of Rig's permission rules (packages/core/src/permissions.ts,
    /// which holds their words). None of them holds a word from the app.
    public sealed record Judged(string Class, string Via, bool Clean, string? Refused, List<string> Asks);

    /// A checked action Rig is holding: the window, the action and its fingerprints, what the worker saw, and until when.
    /// `Hint` is where a control named from a tree sits (ScreenSee.cs), so the worker finds it without walking the window.
    sealed record Held(long Hwnd, ScreenAction Action, string ActionHash, string TextHash, JsonObject Seen, AppFacts App, string Class, long Until, JsonObject? Hint = null);

    static readonly ConcurrentDictionary<string, Held> Kept = new();
    /// Nonces dropped because the person pressed Stop, so asking for one says so. Each until it would have run out.
    static readonly ConcurrentDictionary<string, long> Dropped = new();
    static readonly object Acting = new();

    /// The self-test's clock, and its way to stand in for a window whose process ended and whose id Windows gave to
    /// another. Only code in this process can set either; nothing that comes over the pipe reaches them.
    internal static Func<long> Clock { get; set; } = () => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    internal static bool TestOnlyEdit(string nonce, Func<JsonObject, AppFacts, (JsonObject, AppFacts)> edit)
    {
        if (!Kept.TryGetValue(nonce, out var held)) return false;
        var (seen, app) = edit((JsonObject)held.Seen.DeepClone(), held.App);
        Kept[nonce] = held with { Seen = seen, App = app };
        return true;
    }
    internal static int Holding => Kept.Count;
    /// The self-test's stand-in for Rig's own window, whose test windows all belong to the helper's own process.
    internal static IntPtr TestOnlyRig { get; set; }

    /// Which windows are Rig's own, for the worker: the Rig app's and the helper's processes, or the self-test's stand-in.
    static JsonObject RigOf(bool selfTest, int? appPid) => selfTest
        ? new JsonObject { ["window"] = (long)TestOnlyRig }
        : new JsonObject { ["pids"] = new JsonArray(new[] { appPid ?? 0, Environment.ProcessId }.Where(p => p > 0).Select(p => (JsonNode)p).ToArray()) };

    /// Whether a top-level window is one of Rig's own, as `RigOf` names them.
    internal static bool IsRig(IntPtr root, JsonObject? rig)
    {
        if (root == IntPtr.Zero || rig == null) return false;
        if (rig["window"] is JsonNode w && (long)Json.Num(w, 0) == (long)root) return true;
        var pids = (rig["pids"] as JsonArray ?? []).Select(p => (int)Json.Num(p, 0)).Where(p => p > 0).ToHashSet();
        return pids.Contains(Win.Pid(root)) || pids.Contains(Win.Content(root).Pid);
    }

    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);

    /// Brings the window forward when Rig's own window is in front. Windows lets the helper do that only because the Rig
    /// app, in front while the person pressed Allow, named it (apps/desktop/src-tauri/src/helper.rs). Behind any other
    /// window it stays where it is, and the worker refuses.
    static void Forward(long hwnd, JsonObject rig)
    {
        IntPtr top = (IntPtr)hwnd;
        if (Win.Root(Native.GetForegroundWindow()) is var front && (front == top || !IsRig(front, rig))) return;
        SetForegroundWindow(top);
        for (int i = 0; i < 40 && Win.Root(Native.GetForegroundWindow()) != top; i++) Thread.Sleep(25);
    }

    // ----- The window's program, as the helper reads it -----

    /// Reads a window's program from its process and holds it to the rules. Throws what Rig says when it won't drive it.
    static AppFacts Window(long hwnd, bool selfTest, int? appPid)
    {
        IntPtr top = (IntPtr)hwnd;
        if (hwnd <= 0 || !Win.IsWindow(top) || Win.Root(top) != top) throw new RigException(W("act-gone"));
        int frame = Win.Pid(top), pid = Win.Content(top).Pid;
        // Rig's own windows hold its questions to the person. Nothing here may answer one.
        if (!selfTest && new[] { pid, frame }.Any(p => p == Environment.ProcessId || p == appPid)) throw new RigException(W("act-self"));
        long started = Native.ProcessStarted(pid);
        if (Native.ProcessImage(pid) is not string image || started == 0) throw new RigException(W("act-gone"));
        string? family = Native.PackageFamily(pid);
        var app = ScreenRules.ForWindow(image, family, selfTest);
        string? signer = Signature.Signer(image);
        bool trusted = ScreenRules.Trusted(app, image, signer, family);
        if (app.Listed && !trusted) throw new RigException(W("not-maker"));
        return new AppFacts(pid, started, image, family, signer, app.Listed, trusted);
    }

    // ----- The judgement -----

    static int Type(JsonObject? t) => (int)Json.Num(t?["type"], 0);
    static bool Can(JsonObject? t, string what) => (t?["can"]?.ToString() ?? "").Split(',').Contains(what);
    /// Whether the worker found one control of the window's own program, with an id to find it by again.
    static bool Resolved(JsonObject? t) => t != null && (t["element"]?.ToString() ?? "").Length > 0 && Flag(t["inWindow"]);

    public static string ClassOf(ScreenAction a, JsonObject? target) => a.Kind == "control"
        ? a.Does switch
        {
            "invoke" => "press",
            "toggle" => "set",
            "select" => Type(target) is Uia.TabItem or Uia.TreeItem ? "navigate" : "set",
            "setValue" => Can(target, "range") ? "set" : "type",
            _ => "navigate",
        }
        : a.Does switch { "type" => "type", "key" => "key", "scroll" or "mouse_move" => "navigate", _ => "pointer" };

    /// The whole judgement of one action on what the worker saw. `windowClass` is the window's own class name, and
    /// `fileDialog` whether the window is Windows' dialog for opening or saving a file.
    public static Judged Judge(ScreenAction a, bool trusted, string image, string windowClass, bool fileDialog, JsonObject? target)
    {
        string cls = ClassOf(a, target), name = ScreenRules.Plain(target?["name"]?.ToString());
        int type = Type(target);
        bool known = Resolved(target), inDocument = Flag(target?["inDocument"]), password = Flag(target?["password"]), moves = a.Kind == "input" && a.Does is "scroll" or "mouse_move";
        // Clean is about the window: a trusted program's own text, and the target not in a document or web content.
        bool clean = trusted && !inDocument;
        bool plainTarget = known && name.Length > 0 && !inDocument && CleanTypes.Contains(type);
        // A plain click or the focus verb only puts the keyboard in a password box; Rig still asks first.
        bool onlyFocuses = a.Does is "left_click" or "focus";

        string? refused =
            cls is "type" or "key" && ScreenRules.NoTypingIn(image, windowClass, target?["cls"]?.ToString() ?? "") ? ScreenRules.Act.NoTyping.Says + "."
            : !moves && password && !onlyFocuses ? W("act-password")
            : !moves && (ScreenRules.NeverName(name) || (a.Does == "setValue" && ScreenRules.NeverName(a.Text))) ? W("never-name")
            : a.Keyboard && target == null ? W("act-focus-out")
            : a.Kind != "control" ? null
            : !known ? W("act-not-there")
            : !Flag(target!["enabled"]) ? W("act-greyed")
            : !Can(target, a.Does switch { "invoke" => "invoke", "toggle" => "toggle", "select" => "select", "expand" or "collapse" => "expand", "setValue" => Can(target, "range") ? "range" : "value", _ => "focus" }) ? W("act-cant")
            : a.Does == "setValue" && Can(target, "range") && !double.TryParse(a.Text, NumberStyles.Float, CultureInfo.InvariantCulture, out _) ? W("act-cant")
            : null;

        var asks = new List<string>();
        // Moving the mouse presses nothing, and scrolling is judged by the kind of control alone, since most panes have no name.
        if (!moves && (!known || name.Length == 0)) asks.Add("unnamed");
        if (!moves && password) asks.Add("password");
        if (fileDialog) asks.Add("fileDialog");
        // The short list: only these go without a reason to ask.
        bool listed = cls switch
        {
            "set" => clean && plainTarget && a.Does switch { "toggle" => type is Uia.CheckBox or Uia.Button, "select" => type is Uia.RadioButton or Uia.ListItem, _ => type == Uia.Slider },
            "navigate" => a.Does switch
            {
                "focus" => false,
                "scroll" => known && ScreenRules.Act.Scrolls.Contains(type),
                "mouse_move" => true,
                "expand" or "collapse" => !inDocument && Folds.Contains(type),
                _ => !inDocument,
            },
            _ => false,
        };
        if (!listed) asks.Add("offList");
        return new Judged(cls, a.Via, clean, refused, asks);
    }

    static JsonObject? TargetJson(JsonObject? t)
    {
        if (t == null) return null;
        var o = TargetFacts(t);
        // Which way a switch is now, for the card. It's part of what the nonce is of (Describe's `state`), so a switch that
        // moves before the person answers is checked again like anything else that changed.
        if (Can(t, "toggle") && t["state"]?.ToString() is string s && s.StartsWith('t')) o["state"] = s.StartsWith("t1", StringComparison.Ordinal) ? "on" : s.StartsWith("t0", StringComparison.Ordinal) ? "off" : "mixed";
        return o;
    }

    static JsonObject TargetFacts(JsonObject t) => new()
    {
        ["type"] = TypeNames.GetValueOrDefault(Type(t), "Unknown"), ["kind"] = Kinds.GetValueOrDefault(Type(t), "control"), ["name"] = ScreenRules.Plain(t["name"]?.ToString()),
        ["automationId"] = ScreenRules.Plain(t["id"]?.ToString()),
        ["password"] = Flag(t["password"]), ["inDocument"] = Flag(t["inDocument"]), ["resolved"] = Resolved(t), ["element"] = Runtime(t["element"]?.ToString()),
    };
    static string Runtime(string? id) => id != null && Regex.IsMatch(id, @"^-?\d{1,10}(\.-?\d{1,10}){0,31}\z") ? id : "";

    static JsonObject No(string words, AppFacts? app = null, JsonObject? target = null, Judged? judged = null)
    {
        var o = new JsonObject { ["refused"] = words, ["clean"] = false, ["asks"] = new JsonArray() };
        if (app != null) o["app"] = app.ToJson();
        if (judged != null) (o["target"], o["class"], o["via"]) = (TargetJson(target), judged.Class, judged.Via);
        return o;
    }

    /// Whether the worker's word on the window agrees with what the helper read from the process itself.
    static bool Agrees(JsonObject? window, long hwnd, AppFacts app) =>
        window != null && window["hwnd"]?.ToString() == hwnd.ToString(CultureInfo.InvariantCulture) && window["pid"]?.ToString() == app.Pid.ToString(CultureInfo.InvariantCulture)
        && window["started"]?.ToString() == app.Started.ToString(CultureInfo.InvariantCulture) && string.Equals(window["image"]?.ToString(), app.Image, StringComparison.OrdinalIgnoreCase);

    // ----- screen.classify -----

    /// `ask` has a worker with the person's own sign-in do one part ("classify" or "act") and answers what it said.
    public static JsonObject Classify(JsonNode? p, bool selfTest, int? appPid, Func<string, JsonObject, NativeWorker.Answer> ask)
    {
        if (p is not JsonObject o || o.Any(kv => kv.Key is not ("window" or "action")) || o["action"] is not JsonObject sent
            || ScreenAction.Number(o["window"]) is not double asked || asked != Math.Floor(asked) || asked <= 0 || asked >= 1e15)
            return No(W("act-shape"));
        long hwnd = (long)asked;
        ScreenAction action;
        AppFacts app;
        JsonObject? hint = null;
        (int Type, string Name)? shown = null;
        // A control named by a tree's id and node: the tree says which control it is, in the action's own shape.
        if (sent.ContainsKey("via"))
        {
            try { (sent, hint, var node) = ScreenSee.FromNode(sent, hwnd); shown = node; }
            catch (RigException e) { return No(e.Message); }
        }
        try { action = ScreenAction.Parse(sent); }
        catch (RigException e) { return No(e.Message); }
        try { app = Window(hwnd, selfTest, appPid); }
        catch (RigException e) { return No(e.Message); }

        NativeWorker.Answer said;
        try { said = ask("classify", new JsonObject { ["name"] = ScreenStep.OpName, ["window"] = hwnd, ["action"] = action.ToJson(), ["hint"] = hint?.DeepClone(), ["rig"] = RigOf(selfTest, appPid) }); }
        catch (RigException e) { return No(e.Message, app); }
        if (!said.Ok) return No(ScreenRules.Plain(said.Error, 300), app);
        if (said.Result["seen"] is not JsonObject seen || seen["window"] is not JsonObject window) return No("Rig's worker answered with something that isn't a checked action.", app);
        // The worker's word on the program is data from outside, like the rest of its answer.
        if (!Agrees(window, hwnd, app)) return No(W("act-other-app"), app);
        if (ScreenWalk.TooHigh(Native.ProcessIntegrity(app.Pid), said.Integrity)) return No(W("act-high"), app);
        var target = seen["target"] as JsonObject;
        if (shown is { } was && !ScreenSee.Shows(was, target)) return No(W("tree-changed"), app);
        var judged = Judge(action, app.Trusted, app.Image, window["cls"]?.ToString() ?? "", Flag(window["fileDialog"]), target);
        if (judged.Refused != null) return No(judged.Refused, app, target, judged);

        long now = Clock(), until = now + ScreenRules.Act.Seconds * 1000L;
        foreach (var old in Kept.Where(k => k.Value.Until <= now).ToList()) Kept.TryRemove(old.Key, out _);
        foreach (var old in Dropped.Where(k => k.Value <= now).ToList()) Dropped.TryRemove(old.Key, out _);
        foreach (var extra in Kept.OrderByDescending(k => k.Value.Until).Skip(MaxKept - 1).ToList()) Kept.TryRemove(extra.Key, out _);
        string nonce = CommandStore.NewId();
        Kept[nonce] = new Held(hwnd, action, action.Hash(), action.TextHash(), (JsonObject)seen.DeepClone(), app, judged.Class, until, hint);
        return new JsonObject
        {
            ["nonce"] = nonce, ["expiresAt"] = DateTimeOffset.FromUnixTimeMilliseconds(until).ToString("yyyy-MM-ddTHH:mm:ss.fffZ"), ["app"] = app.ToJson(), ["target"] = TargetJson(target),
            ["via"] = judged.Via, ["class"] = judged.Class, ["clean"] = judged.Clean, ["asks"] = new JsonArray(judged.Asks.Select(a => (JsonNode)a).ToArray()),
        };
    }

    // ----- screen.act -----

    static JsonObject Out(string outcome, string? words = null)
    {
        var o = new JsonObject { ["outcome"] = outcome };
        if (words != null) o["says"] = words;
        return o;
    }

    /// Does the one action a nonce was issued for. The request holds the nonce and nothing else.
    public static JsonObject Act(JsonNode? p, bool selfTest, int? appPid, Func<string, JsonObject, NativeWorker.Answer> ask)
    {
        if (p is not JsonObject o || o.Count != 1 || Str(o["nonce"]) is not string nonce || !CommandStore.Id.IsMatch(nonce)) return Out("refused", W("act-shape"));
        // One at a time: an action is checked against the screen as it is, and another one would change it underneath.
        lock (Acting)
        {
            // Taken before anything is checked, so a nonce is tried once whatever comes of it.
            if (!Kept.TryRemove(nonce, out var held)) return Dropped.TryRemove(nonce, out _) ? Out("stopped", W("act-stopped")) : Out("expired", W("act-nonce"));
            if (held.Until <= Clock()) return Out("expired", W("act-expired"));
            if (held.Action.Hash() != held.ActionHash || held.Action.TextHash() != held.TextHash) return Out("refused", W("act-nonce"));
            AppFacts app;
            try { app = Window(held.Hwnd, selfTest, appPid); }
            catch (RigException e) { return Out("refused", e.Message); }
            if (app != held.App) return Out("refused", W("act-other-app"));
            // The rules may have changed since the action was checked, and they have the last word.
            var target = held.Seen["target"] as JsonObject;
            var judged = Judge(held.Action, app.Trusted, app.Image, held.Seen["window"]?["cls"]?.ToString() ?? "", Flag(held.Seen["window"]?["fileDialog"]), target);
            if (judged.Refused != null || judged.Class != held.Class) return Out("refused", judged.Refused ?? W("act-changed"));

            var rig = RigOf(selfTest, appPid);
            Forward(held.Hwnd, rig);
            NativeWorker.Answer said;
            try { said = ask("act", new JsonObject { ["name"] = ScreenStep.OpName, ["window"] = held.Hwnd, ["action"] = held.Action.ToJson(), ["seen"] = held.Seen.DeepClone(), ["hint"] = held.Hint?.DeepClone(), ["rig"] = rig }); }
            catch (RigException e) { return Out("refused", e.Message); }
            if (said.Stopped)
            {
                // Stop is for everything the person was asked about, not this one action.
                foreach (var k in Kept.ToList()) if (Kept.TryRemove(k.Key, out var gone)) Dropped[k.Key] = gone.Until;
            }
            if (!said.Ok)
            {
                if (said.Stopped) return Out("stopped", StopBar.Stopped);
                // A worker that ended without an answer may have acted before it did.
                return said.TimedOut || said.Session < 0 ? Out("unsure", "Rig's worker stopped before it said what it did, so check the app. " + ScreenRules.Plain(said.Error, 200)) : Out("refused", ScreenRules.Plain(said.Error, 300));
            }
            int typed = (int)Json.Num(said.Result["typed"], -1), of = held.Action.Text.Length;
            bool part = held.Action.Does == "type" && typed < of;
            var done = Out(said.Stopped ? "stopped" : part ? "partly" : "acted", said.Stopped ? StopBar.Stopped : null);
            done["front"] = said.Result["front"]?.ToString() is "same" or "app" ? said.Result["front"]!.ToString() : "other";
            if (held.Action.Does == "type") (done["typed"], done["of"]) = (Math.Clamp(typed, 0, of), of);
            if (Str(said.Result["note"]) is string note) done["note"] = ScreenRules.Plain(note, 200);
            return done;
        }
    }
}

/// The worker's part: finds the window and what an action would land on, and, for a nonce the helper took, acts.
sealed partial class ScreenHand : IDisposable
{
    const int MaxNodes = 5000, MaxDepth = 48, MaxUp = 64, ChunkChars = 16, CallMs = 5000;

    static string W(string which) => ScreenRules.Words(which);

    readonly IUIAutomation uia;
    readonly IntPtr controls;
    readonly IUIAutomationTreeWalker walker;
    readonly StopBar? bar;
    IntPtr top;
    int pid, framePid;
    long started;
    IUIAutomationElement? found;
    POINT? spot;
    /// Which windows are Rig's own (ScreenAct.RigOf).
    JsonObject? rig;

    ScreenHand(bool acting)
    {
        if (StopBar.AnyPressed) throw new RigException(StopBar.Stopped);
        // Every place on the screen in this file is in real pixels, whatever size Windows draws the app at.
        try { SetThreadDpiAwarenessContext(-4); } catch (EntryPointNotFoundException) { }
        try
        {
            uia = (IUIAutomation)new CUIAutomation();
            if (uia.get_ControlViewCondition(out controls) < 0 || uia.get_ControlViewWalker(out var w) < 0 || w == null) throw new COMException();
            walker = w;
        }
        catch (Exception e) when (e is COMException or InvalidCastException) { throw new RigException("Windows' UI Automation didn't start, so Rig can't read app windows on this PC."); }
        if (acting) bar = new StopBar("Rig is using an app for you.");
    }

    public void Dispose() => bar?.Dispose();

    /// The worker's answer to "classify": what the action would land on. It touches nothing.
    public static JsonObject Classify(JsonObject op)
    {
        using var hand = new ScreenHand(acting: false) { hint = op["hint"] as JsonObject, rig = op["rig"] as JsonObject };
        return new JsonObject { ["seen"] = hand.See((long)Json.Num(op["window"], 0), ScreenAction.From(op["action"])) };
    }

    /// The worker's answer to "act": the action, done, or a RigException that says why it wasn't.
    public static JsonObject Act(JsonObject op)
    {
        var action = ScreenAction.From(op["action"]);
        if (op["seen"] is not JsonObject kept) throw new RigException(W("act-nonce"));
        using var hand = new ScreenHand(acting: true) { hint = op["hint"] as JsonObject, rig = op["rig"] as JsonObject };
        return hand.Do(hand.Recheck((long)Json.Num(op["window"], 0), action, kept), action);
    }

    // ----- Seeing -----

    /// Whether the screen the person's mouse and keyboard reach is the one this worker is on. It isn't while Windows shows
    /// its permission prompt, the lock screen or the sign-in screen.
    internal static bool OwnDesktop(string? input, string? mine) => !string.IsNullOrEmpty(input) && string.Equals(input, mine, StringComparison.OrdinalIgnoreCase);

    internal static (string? Input, string? Mine) Desktops()
    {
        static string? Name(IntPtr desktop)
        {
            var name = new StringBuilder(256);
            return desktop != IntPtr.Zero && GetUserObjectInformationW(desktop, 2, name, name.Capacity * 2, out _) ? name.ToString() : null;
        }
        IntPtr input = OpenInputDesktop(0, false, 0x0001);
        try { return (Name(input), Name(GetThreadDesktop(GetCurrentThreadId()))); }
        finally { if (input != IntPtr.Zero) CloseDesktop(input); }
    }

    /// The window, or a menu or list it has open, is in front.
    bool Front => Ours(Win.Root(Native.GetForegroundWindow()));
    bool RigInFront => ScreenAct.IsRig(Win.Root(Native.GetForegroundWindow()), rig);

    /// Whether a top-level window is the one named, or a menu, drop-down list or context menu it has open.
    bool Ours(IntPtr root) => root == top || Popup(root);

    /// A menu, drop-down list or context menu the window has open: a separate top-level window of the window's own
    /// process (the same id and start), shown, owned by the window as a bare popup or of a class Windows uses for such
    /// lists (rules `screen.act.popupClasses`), and drawn above the window. A dialog the window opened is none: it has a
    /// title bar, and is a window to name in its own right.
    bool Popup(IntPtr w)
    {
        if (w == IntPtr.Zero || w == top || !Win.IsWindow(w) || Win.Root(w) != w || !Win.Showing(w) || Win.IsIconic(w)) return false;
        if (Win.Pid(w) != pid || Native.ProcessStarted(pid) != started) return false;
        bool kind = ScreenRules.Act.PopupClasses.Contains(Win.ClassOf(w)) || (Win.OwnedBy(w, top) && Win.BarePopup(w));
        return kind && Win.Above(w, top);
    }

    /// Finds the window and the action's target as they are now. Throws when Rig won't act there at all.
    JsonObject See(long hwnd, ScreenAction action)
    {
        top = (IntPtr)hwnd;
        if (!Win.IsWindow(top) || Win.Root(top) != top) throw new RigException(W("act-gone"));
        if (!Win.Showing(top) || Win.IsIconic(top) || Win.VisibleFrame(top) is not int[] frame) throw new RigException(W("act-hidden"));
        framePid = Win.Pid(top);
        pid = Win.Content(top).Pid;
        started = Native.ProcessStarted(pid);
        if (pid == Environment.ProcessId || framePid == Environment.ProcessId) throw new RigException(W("act-self"));
        if (Native.ProcessImage(pid) is not string image) throw new RigException(W("act-gone"));
        using (var me = WindowsIdentity.GetCurrent())
            if (ScreenWalk.TooHigh(Native.ProcessIntegrity(pid), Native.Integrity(me.Token)) || ScreenWalk.TooHigh(Native.ProcessIntegrity(framePid), Native.Integrity(me.Token)))
                throw new RigException(W("act-high"));
        var (input, mine) = Desktops();
        if (!OwnDesktop(input, mine)) throw new RigException(W("act-secure"));

        var window = new JsonObject
        {
            ["hwnd"] = hwnd, ["pid"] = pid, ["framePid"] = framePid, ["started"] = started.ToString(CultureInfo.InvariantCulture), ["image"] = image,
            ["cls"] = Win.ClassOf(top), ["fileDialog"] = Win.FileDialog(top), ["frame"] = string.Join(",", frame), ["dpi"] = Win.Dpi(top),
        };
        JsonObject? target;
        found = null;
        spot = null;
        if (action.Kind == "control")
        {
            if (Find(action.Element) is not var (el, inDocument)) throw new RigException(W("act-not-there"));
            target = Describe(found = el, inDocument);
        }
        else if (action.Pointed)
        {
            if (ScreenAction.ToScreen(frame, action.X, action.Y, action.ScaleBy) is not POINT at) throw new RigException(W("act-outside"));
            spot = at;
            if (!Ours(Win.RootAt(at))) throw new RigException(W(Front ? "act-covered" : "act-front"));
            target = uia.ElementFromPoint(at, out var under) >= 0 && under != null ? Describe(found = under, null) : null;
        }
        else if (!Front && RigInFront)
        {
            // The person is in Rig, answering or reading. Windows keeps no keyboard focus for a window behind, so this is
            // where its own thread last had it, or the window itself; at act time, once the window is in front, the
            // control the keyboard is really in must sit inside it and pass the same checks (Recheck).
            target = Describe(found = Behind(), null);
            if (target["inWindow"]?.GetValue<bool>() != true) throw new RigException(W("act-focus-out"));
            behind = true;
        }
        else
        {
            if (!Front) throw new RigException(W("act-front"));
            target = uia.GetFocusedElement(out var focused) >= 0 && focused != null ? Describe(found = focused, null) : null;
            if (target == null || target["inWindow"]?.GetValue<bool>() != true) throw new RigException(W("act-focus-out"));
        }
        if (target != null && (int)Json.Num(target["pid"], 0) is var owner && owner != pid && owner != framePid) throw new RigException(W("act-other-program"));
        var seen = new JsonObject { ["window"] = window, ["target"] = target };
        if (spot is POINT s) seen["spot"] = $"{s.X},{s.Y}";
        if (behind) seen["behind"] = true;
        return seen;
    }

    bool behind;

    [StructLayout(LayoutKind.Sequential)]
    struct GUITHREADINFO { public int cbSize, flags; public IntPtr hwndActive, hwndFocus, hwndCapture, hwndMenuOwner, hwndMoveSize, hwndCaret; public int left, top, right, bottom; }
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref GUITHREADINFO info);

    /// The control a window behind others will type into once it is in front: the one its thread holds the keyboard in,
    /// when that is in the window, or else the window.
    IUIAutomationElement Behind()
    {
        var info = new GUITHREADINFO { cbSize = Marshal.SizeOf<GUITHREADINFO>() };
        IntPtr at = GetGUIThreadInfo(Native.GetWindowThreadProcessId(top, out _), ref info) && info.hwndFocus != IntPtr.Zero && Ours(Win.Root(info.hwndFocus)) ? info.hwndFocus : top;
        if (uia.ElementFromHandle(at, out var el) >= 0 && el != null) return el;
        if (uia.ElementFromHandle(top, out var root) >= 0 && root != null) return root;
        throw new RigException(W("act-gone"));
    }

    /// Whether `el` is the control with runtime id `id`, or sits inside it.
    bool Within(IUIAutomationElement? el, string id)
    {
        for (int i = 0; i < MaxUp && el != null && id.Length > 0; i++)
        {
            if (Uia.RuntimeId(el) == id) return true;
            try { if (walker.GetParentElement(el, out var up) < 0) break; el = up; }
            catch (Exception e) when (e is COMException or InvalidCastException) { break; }
        }
        return false;
    }

    /// The control with this id in the window or a menu or drop-down list it has open, and whether it sits in a
    /// document, or null. Only the window's own program's controls are walked.
    (IUIAutomationElement El, bool InDocument)? Find(string id)
    {
        if (Along(id) is var (along, inDoc)) return (along, inDoc);
        if (uia.ElementFromHandle(top, out var root) < 0 || root == null) throw new RigException(W("act-gone"));
        var all = new List<(IUIAutomationElement El, bool InDocument, int Depth)> { (root, false, 0) };
        foreach (IntPtr popup in Win.Tops().Where(Popup))
            if (uia.ElementFromHandle(popup, out var open) >= 0 && open != null) all.Add((open, false, 0));
        var ids = new HashSet<string>();
        for (int i = 0; i < all.Count && all.Count <= MaxNodes; i++)
        {
            var (el, inDocument, depth) = all[i];
            string mine = Uia.RuntimeId(el);
            inDocument |= Uia.Int(el, Uia.ControlType) == Uia.Document;
            if (mine == id) return (el, inDocument);
            if (depth >= MaxDepth) continue;
            foreach (var child in Uia.ChildrenOf(el, controls))
            {
                if (Uia.Int(child, Uia.ProcessId) is var owner && owner != pid && owner != framePid) continue;
                if (Uia.RuntimeId(child) is { Length: > 0 } rid && !ids.Add(rid)) continue;
                all.Add((child, inDocument, depth + 1));
            }
        }
        return null;
    }

    /// Everything about a control that an approval is of. `inDocument` is known when the control was found by walking down
    /// from the window; otherwise the controls it sits in are read upwards, which also says whether it is in the window.
    JsonObject Describe(IUIAutomationElement el, bool? inDocument)
    {
        bool inDoc = inDocument ?? Uia.Int(el, Uia.ControlType) == Uia.Document, inWindow = inDocument != null;
        if (inDocument == null)
        {
            var at = el;
            for (int i = 0; i < MaxUp && at != null; i++)
            {
                if (Uia.Int(at, Uia.ControlType) == Uia.Document) inDoc = true;
                if (Uia.Int(at, Uia.NativeWindowHandle) is var h && h != 0 && Ours(Win.Root((IntPtr)h))) inWindow = true;
                try { if (walker.GetParentElement(at, out var up) < 0) break; at = up; }
                catch (Exception e) when (e is COMException or InvalidCastException) { break; }
            }
        }
        var can = new List<string>();
        if (Uia.Pattern<IUIAutomationInvokePattern>(el, Uia.Invoke) != null) can.Add("invoke");
        if (Uia.Pattern<IUIAutomationTogglePattern>(el, Uia.Toggle) != null) can.Add("toggle");
        if (Uia.Pattern<IUIAutomationSelectionItemPattern>(el, Uia.SelectionItem) != null) can.Add("select");
        if (Uia.Pattern<IUIAutomationExpandCollapsePattern>(el, Uia.ExpandCollapse) != null) can.Add("expand");
        if (Uia.Pattern<IUIAutomationRangeValuePattern>(el, Uia.Range) != null && !Uia.Bool(el, Uia.RangeReadOnly)) can.Add("range");
        if (Uia.Pattern<IUIAutomationValuePattern>(el, Uia.ValuePattern) != null && !Uia.Bool(el, Uia.ValueReadOnly)) can.Add("value");
        if (Uia.Bool(el, 30009)) can.Add("focus");
        string name = Uia.Text(el, Uia.Name);
        return new JsonObject
        {
            ["element"] = Uia.RuntimeId(el), ["type"] = Uia.Int(el, Uia.ControlType), ["name"] = name.Length <= 300 ? name : name[..300], ["id"] = Uia.Text(el, Uia.AutomationId),
            ["cls"] = Uia.Text(el, Uia.ClassName), ["pid"] = Uia.Int(el, Uia.ProcessId), ["password"] = Uia.Bool(el, Uia.IsPassword), ["enabled"] = Uia.Bool(el, Uia.IsEnabled),
            ["inDocument"] = inDoc, ["inWindow"] = inWindow, ["bounds"] = Uia.Bounds(el) is int[] b ? string.Join(",", b) : "",
            ["state"] = $"t{Uia.Int(el, Uia.ToggleState)}e{Uia.Int(el, Uia.ExpandState)}s{(Uia.Bool(el, Uia.IsSelected) ? 1 : 0)}", ["can"] = string.Join(",", can),
        };
    }

    // ----- Checking again, and acting -----

    /// That the window and the target are, right now, the ones the person was asked about. Only Recheck makes one, and
    /// nothing below moves the mouse, presses a key or calls a control without one.
    sealed class Proof
    {
        public IUIAutomationElement? Element { get; }
        public POINT? Spot { get; }
        public string ElementId { get; }
        Proof(IUIAutomationElement? element, POINT? spot, string id) => (Element, Spot, ElementId) = (element, spot, id);
        public static Proof Of(ScreenHand hand, string id) => new(hand.found, hand.spot, id);
    }

    /// Which words say how what is there now differs from what was kept, or null when nothing does. Every part is compared.
    static string? Differs(JsonObject kept, JsonObject now)
    {
        static string S(JsonNode? n, string key) => n?[key]?.ToString() ?? "";
        static bool Same(JsonNode? a, JsonNode? b, IEnumerable<string> keys) => keys.All(k => S(a, k) == S(b, k));
        static IEnumerable<string> Keys(JsonNode? a, JsonNode? b) => (a as JsonObject ?? []).Select(kv => kv.Key).Union((b as JsonObject ?? []).Select(kv => kv.Key));
        JsonNode? a = kept["window"], b = now["window"];
        if (!Same(a, b, Keys(a, b).Where(k => k is not ("frame" or "dpi")))) return "act-other-app";
        if (!Same(a, b, ["frame", "dpi"]) || !Same(kept, now, ["spot"])) return "act-window-moved";
        a = kept["target"];
        b = now["target"];
        if (a == null && b == null) return null;
        if (a == null || b == null || !Same(a, b, ["element", "type", "id", "cls", "pid", "inDocument", "inWindow", "password"])) return "act-changed";
        if (!Same(a, b, ["name"])) return "act-renamed";
        if (!Same(a, b, ["bounds"])) return "act-moved";
        return Same(a, b, Keys(a, b)) ? null : "act-changed";
    }

    Proof Recheck(long hwnd, ScreenAction action, JsonObject kept)
    {
        var now = See(hwnd, action);
        if (kept["behind"]?.GetValueKind() == JsonValueKind.True && action.Keyboard && !behind)
        {
            // Checked while Rig was in front: the window must be the same, and the control the keyboard is in now must sit
            // in the one kept and pass the helper's own checks for typing there.
            if (Differs(new JsonObject { ["window"] = kept["window"]?.DeepClone() }, new JsonObject { ["window"] = now["window"]?.DeepClone() }) is string other) throw new RigException(W(other));
            if (!Within(found, kept["target"]?["element"]?.ToString() ?? "")) throw new RigException(W("act-changed"));
            var w = now["window"]!;
            if (ScreenAct.Judge(action, false, w["image"]?.ToString() ?? "", w["cls"]?.ToString() ?? "", w["fileDialog"]?.GetValueKind() == JsonValueKind.True, now["target"] as JsonObject).Refused is string no)
                throw new RigException(no);
        }
        else if (Differs(kept, now) is string why) throw new RigException(W(why));
        // Giving a control the keyboard is how its window is brought forward, so that one verb doesn't need it there yet.
        if (!(action.Kind == "control" && action.Does == "focus") && !Front) throw new RigException(W("act-front"));
        if (spot is POINT at && !Ours(Win.RootAt(at))) throw new RigException(W("act-covered"));
        bar!.Check();
        return Proof.Of(this, now["target"]?["element"]?.ToString() ?? "");
    }

    JsonObject Do(Proof proof, ScreenAction action)
    {
        var done = new JsonObject();
        if (action.Kind == "control") Call(proof, action);
        else
        {
            if (HeldDown()) throw new RigException(W("act-key-held"));
            if (action.Does == "type") done["typed"] = Type(proof, action.Text);
            else if (action.Does == "key") Press(proof, action.Text);
            else if (Point(proof, action) is string note) done["note"] = note;
        }
        // An app takes a moment to show what a press did. What is in front then is the helper's to pass on.
        Thread.Sleep(150);
        IntPtr front = Win.Root(Native.GetForegroundWindow());
        done["front"] = front == top ? "same" : front != IntPtr.Zero && Win.Content(front).Pid == pid ? "app" : "other";
        return done;
    }

    /// One call to the control through UI Automation. A button that opens a window that waits for an answer doesn't come
    /// back until it closes, so the call is given a few seconds and then left to the app.
    static void Call(Proof proof, ScreenAction action)
    {
        var el = proof.Element ?? throw new RigException(W("act-not-there"));
        Func<int>? call = action.Does switch
        {
            "invoke" => Uia.Pattern<IUIAutomationInvokePattern>(el, Uia.Invoke) is { } p ? p.Invoke : null,
            "toggle" => Uia.Pattern<IUIAutomationTogglePattern>(el, Uia.Toggle) is { } p ? p.Toggle : null,
            "select" => Uia.Pattern<IUIAutomationSelectionItemPattern>(el, Uia.SelectionItem) is { } p ? p.Select : null,
            "expand" => Uia.Pattern<IUIAutomationExpandCollapsePattern>(el, Uia.ExpandCollapse) is { } p ? p.Expand : null,
            "collapse" => Uia.Pattern<IUIAutomationExpandCollapsePattern>(el, Uia.ExpandCollapse) is { } p ? p.Collapse : null,
            "focus" => el.SetFocus,
            "setValue" when Uia.Pattern<IUIAutomationRangeValuePattern>(el, Uia.Range) is { } p && !Uia.Bool(el, Uia.RangeReadOnly) => () => p.SetValue(double.Parse(action.Text, CultureInfo.InvariantCulture)),
            "setValue" => Uia.Pattern<IUIAutomationValuePattern>(el, Uia.ValuePattern) is { } p ? () => p.SetValue(action.Text) : null,
            _ => null,
        };
        if (call == null) throw new RigException(W("act-cant"));
        var ran = Task.Run(call);
        try
        {
            if (ran.Wait(CallMs) && ran.Result < 0) throw new RigException($"The app didn't take that (Windows error 0x{ran.Result:x8}).");
        }
        catch (AggregateException) { throw new RigException("The app didn't take that."); }
    }

    // ----- The only calls that move the mouse or press keys -----

    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public InputUnion u; }

    const uint LeftDown = 0x2, LeftUp = 0x4, RightDown = 0x8, RightUp = 0x10, Wheel = 0x800, HWheel = 0x1000, KeyUp = 0x2, Unicode = 0x4, Extended = 0x1;

    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, INPUT[] inputs, int size);
    [DllImport("user32.dll", SetLastError = true)] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT at);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(uint thread);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformationW(IntPtr handle, int index, StringBuilder info, int size, out int needed);

    static INPUT Mouse(uint flags, int data = 0) => new() { type = 0, u = new InputUnion { mi = new MOUSEINPUT { dwFlags = flags, mouseData = unchecked((uint)data) } } };
    static INPUT Key(ushort vk, ushort scan, uint flags) => new() { type = 1, u = new InputUnion { ki = new KEYBDINPUT { wVk = vk, wScan = scan, dwFlags = flags } } };

    /// A key or mouse button the person is holding would join what Rig sends: Ctrl with a typed letter is a command.
    static bool HeldDown() => new[] { 0x01, 0x02, 0x04, Keys.Shift, Keys.Ctrl, Keys.Alt, Keys.LWin, Keys.RWin }.Any(k => GetAsyncKeyState(k) < 0);

    void Send(Proof proof, params INPUT[] inputs)
    {
        ArgumentNullException.ThrowIfNull(proof);
        bar!.Check();
        if (SendInput((uint)inputs.Length, inputs, Marshal.SizeOf<INPUT>()) != inputs.Length) throw new RigException("Windows didn't take what Rig sent, so nothing more was sent.");
    }

    /// Whether the keyboard is still where the person was asked about: the window in front and the same control in it.
    bool StillThere(Proof proof) =>
        Front && (proof.ElementId.Length == 0 || (uia.GetFocusedElement(out var focused) >= 0 && focused != null && Uia.RuntimeId(focused) == proof.ElementId));

    /// Moves the mouse to the checked spot and does the mouse action there. Answers a note when the mouse wasn't left
    /// where Rig put it, since then the click may have landed elsewhere.
    string? Point(Proof proof, ScreenAction action)
    {
        POINT at = proof.Spot ?? throw new RigException(W("act-outside"));
        bar!.Check();
        if (!SetCursorPos(at.X, at.Y) || !GetCursorPos(out POINT now) || now.X != at.X || now.Y != at.Y) throw new RigException("Rig couldn't move the mouse to that spot, so it didn't click.");
        if (action.Does == "mouse_move") return null;
        // With the mouse there, the spot is checked once more: the window under it, and the control.
        if (!Ours(Win.RootAt(at)) || !Front) throw new RigException(W("act-covered"));
        if (proof.ElementId.Length > 0 && !(uia.ElementFromPoint(at, out var under) >= 0 && under != null && Uia.RuntimeId(under) == proof.ElementId)) throw new RigException(W("act-changed"));
        switch (action.Does)
        {
            case "left_click": Send(proof, Mouse(LeftDown), Mouse(LeftUp)); break;
            case "double_click": Send(proof, Mouse(LeftDown), Mouse(LeftUp), Mouse(LeftDown), Mouse(LeftUp)); break;
            case "right_click": Send(proof, Mouse(RightDown), Mouse(RightUp)); break;
            case "scroll":
                int turn = 120 * action.Amount * (action.Direction is "up" or "right" ? 1 : -1);
                Send(proof, Mouse(action.Direction is "up" or "down" ? Wheel : HWheel, turn));
                break;
            default: throw new RigException(W("act-shape"));
        }
        return GetCursorPos(out POINT after) && after.X == at.X && after.Y == at.Y ? null : W("act-mouse-moved");
    }

    /// Types the text a few characters at a time, and stops as soon as the keyboard is somewhere else or the person
    /// presses Stop. Answers how many characters went in.
    int Type(Proof proof, string text)
    {
        int typed = 0;
        while (typed < text.Length)
        {
            if (bar!.Pressed || HeldDown() || !StillThere(proof)) break;
            int n = Math.Min(ChunkChars, text.Length - typed);
            if (char.IsHighSurrogate(text[typed + n - 1]) && typed + n < text.Length) n++;
            // Stopped or not taken part way, what went in so far is still what the answer must say.
            try { Send(proof, text.Substring(typed, n).SelectMany(c => new[] { Key(0, c, Unicode), Key(0, c, Unicode | KeyUp) }).ToArray()); }
            catch (RigException) when (typed > 0) { break; }
            typed += n;
            Thread.Sleep(20);
        }
        return typed;
    }

    /// One key press in Rig's spelling: the held keys go down, the key down and up, the held keys up, as one piece.
    void Press(Proof proof, string spelled)
    {
        if (!StillThere(proof)) throw new RigException(W("act-focus-out"));
        var (held, key, extended) = Keys.Numbers(spelled);
        uint flags = extended ? Extended : 0;
        Send(proof, [.. held.Select(h => Key(h, 0, 0)), Key(key, 0, flags), Key(key, 0, flags | KeyUp), .. held.Reverse().Select(h => Key(h, 0, KeyUp))]);
    }
}
