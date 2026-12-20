// Acting in an app's window, one action at a time: screen.classify and screen.act.
//
// This generalises a look and its step (Screen.cs) to any action in any window,
// for Rig's computer use. A look walks to a control and keeps what it found
// under an id; a step names that id and is approved before it runs. Here:
//
//   classify  { window, action } names a top-level window by its handle and one
//             action: a UI Automation verb on an element, by the runtime id a
//             tree or look gave, or a computer-toolset member (a click, scroll
//             or move at a point in the window's screenshot, typing, or a key).
//             The worker, as the person, reads the window and the control the
//             action would touch (the one at the point, or the one with the
//             keyboard focus). The helper reads the window's program, package and
//             signer itself, holds them to the rules (ScreenRules.Window), rates
//             the action (Rate), and keeps what it rated under a nonce that runs
//             out in a minute. It decides nothing about asking: `asks` lists every
//             reason the app must ask the person, and the app's gate decides from
//             that, the mode and the person's grants.
//   act       { nonce } takes only that nonce, once. The worker reads the window
//             and the control again and acts only when they are the ones the
//             nonce was given for, the window is in front, and, at a point, the
//             window there is that window. Then it checks what is in front again.
//
// This is the one file where Rig moves the pointer or presses keys (SendInput,
// SetCursorPos), only in the worker and only from Act. The UI Automation calls
// that act are ScreenWalk's, plus SetFocus and Value's SetValue. The Stop bar
// shows while an act runs, and Stop drops every nonce not yet used.

using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Rig.Helper;

static class ScreenAct
{
    public const int NonceSeconds = 60, MaxHeld = 32, MaxText = 2000, MaxScroll = 20, MaxNodes = 5000, MaxDepth = 64;

    // ----- What the app sends, and what the helper keeps -----

    /// One action, as the app sends it, held to its shape. A UI Automation action has `Element` and `Verb` (and `Value`
    /// for setValue); a computer-toolset one has `Member`, with `Coordinate` in the window's screenshot pixels and the
    /// screenshot's `Scale` (its pixels per screen pixel), `Text` for type and key, and `Direction` and `Amount` for scroll.
    public sealed record Action(string? Element, string? Verb, string? Value, string? Member, double[]? Coordinate, double Scale, string? Text, string? Direction, int Amount)
    {
        [JsonIgnore] public bool Keys => Member is "type" or "key";
        [JsonIgnore] public bool AtPoint => Coordinate != null;

        static readonly string[] Verbs = ["invoke", "toggle", "select", "expand", "collapse", "setValue", "focus"];
        static readonly string[] Members = ["left_click", "double_click", "right_click", "scroll", "mouse_move", "type", "key"];
        static readonly string[] Directions = ["up", "down", "left", "right"];
        static readonly Regex Rid = new(@"^-?\d{1,10}(\.-?\d{1,10}){0,15}\z");

        public static Action From(JsonNode? n)
        {
            static RigException Bad(string words) => new(words);
            if (n is not JsonObject o) throw Bad("Rig needs one action: a control's id and what to do with it, or a click, scroll, move, typing or key.");
            static string? Str(JsonNode? v) => v is JsonValue j && j.TryGetValue(out string? s) ? s : null;
            string? element = Str(o["element"]), verb = Str(o["verb"]), member = Str(o["member"]);
            if ((verb != null) == (member != null)) throw Bad("An action is either a verb on a control or a computer member, not both or neither.");
            if (verb != null)
            {
                if (!Verbs.Contains(verb)) throw Bad($"Rig doesn't know the verb {ScreenRules.Plain(verb, 20)}. It knows {string.Join(", ", Verbs)}.");
                if (element == null || !Rid.IsMatch(element)) throw Bad("A verb needs the control's id, as Rig's tree of the window gave it.");
                string? value = Str(o["value"]);
                if ((verb == "setValue") != (value != null) || value?.Length > MaxText) throw Bad($"setValue, and only setValue, takes a value of at most {MaxText} characters.");
                return new Action(element, verb, value, null, null, 1, null, null, 0);
            }
            if (!Members.Contains(member)) throw Bad($"Rig doesn't know the member {ScreenRules.Plain(member, 20)}. It knows {string.Join(", ", Members)}.");
            double[]? at = o["coordinate"] is JsonArray xy && xy.Count == 2 && xy.All(c => c is JsonValue) ? xy.Select(c => Json.Num(c, double.NaN)).ToArray() : null;
            if (o["coordinate"] != null && (at == null || at.Any(c => !double.IsFinite(c)))) throw Bad("A coordinate is two numbers, x and y, in the window's screenshot.");
            bool keys = member is "type" or "key";
            if (keys == (at != null)) throw Bad(keys ? $"{member} goes to the control with the keyboard focus, so it takes no coordinate." : $"{member} needs a coordinate in the window's screenshot.");
            double scale = Json.Num(o["scale"], 1);
            if (!(scale > 0 && scale <= 4)) throw Bad("A screenshot's scale is its pixels per screen pixel, more than 0 and at most 4.");
            string? text = Str(o["text"]);
            if (keys != (text != null)) throw Bad(keys ? $"{member} needs its text." : $"Rig doesn't hold keys while it clicks, scrolls or moves, so {member} takes no text.");
            if (member == "type" && (text!.Length is 0 or > MaxText || text.Any(c => c < ' ' && c is not ('\n' or '\t')))) throw Bad($"Rig types 1 to {MaxText} characters of text, with no control characters but new lines and tabs.");
            if (member == "key") Chord(text!);
            string? direction = Str(o["scroll_direction"]);
            int amount = (int)Json.Num(o["scroll_amount"], 0);
            if ((member == "scroll") != (direction != null) || (direction != null && (!Directions.Contains(direction) || amount is < 1 or > MaxScroll)))
                throw Bad($"scroll, and only scroll, takes scroll_direction (up, down, left or right) and scroll_amount (1 to {MaxScroll}).");
            return new Action(null, null, null, member, at, scale, text, direction, amount);
        }
    }

    /// A top-level window as the worker reads it: its handle, the process that owns its controls (and that process's start
    /// time, so a new process with the same id isn't taken for it), the program, package and signer, where it sits on the
    /// screen in physical pixels (its visible frame, which screen.shot captures), and the screen's dots per inch there.
    public sealed record Window(long Hwnd, int Pid, long Started, string Image, string Family, string Signer, int[] Bounds, int Dpi);

    /// The control an action would touch: its runtime id (empty when Windows gives none, so it can't be found again by
    /// it), UI Automation control type, name and automation id in plain words, bounds on the screen, and what Rig must know
    /// of it: whether it is a password box, inside web content or a document, switched on, and has the pattern the verb needs.
    public sealed record Element(string Rid, int Type, string Name, string Id, int[] Bounds, bool Password, bool InDocument, bool Enabled, bool Takes);

    /// What a nonce was given for. `Point` is the physical screen point of an action at a coordinate. The text to type is
    /// the action's own, so act types only what was rated; `TextHash` lets the app tie its card to that text.
    public sealed record Held(Window Window, Element? Element, Action Action, int[]? Point, string? TextHash, string App, bool Clean);

    static readonly ConcurrentDictionary<string, (Held Held, long Until)> Nonces = new();
    static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    /// Keeps what was rated and answers its nonce. Internal so the self-test can keep one the worker never read.
    internal static (string Nonce, long Until) Keep(Held held, long? until = null)
    {
        foreach (var old in Nonces.Where(n => n.Value.Until <= Now).ToList()) Nonces.TryRemove(old.Key, out _);
        foreach (var extra in Nonces.OrderByDescending(n => n.Value.Until).Skip(MaxHeld - 1).ToList()) Nonces.TryRemove(extra.Key, out _);
        string nonce = CommandStore.NewId();
        long end = until ?? Now + NonceSeconds * 1000L;
        Nonces[nonce] = (held, end);
        return (nonce, end);
    }

    /// What a nonce holds, for the self-test to change one field of. Null when it is unknown.
    internal static Held? TestOnlyHeld(string nonce) => Nonces.TryGetValue(nonce, out var n) ? n.Held : null;

    /// How long the worker waits, Stop bar up, before it acts: the self-test's time to press Stop. Only code in this
    /// process can set it, and the worker honours it only inside the self-test.
    internal static int TestOnlyWaitMs { get; set; }

    public const string Unknown = "Rig hasn't checked this action, it has already run, or you pressed Stop since. Ask again.";
    public const string RanOut = "Rig checked this action over a minute ago, so it did nothing. Ask again.";

    // ----- Rating -----

    /// Plain control types Rig sets without a reason to ask, as a look reads them.
    static readonly int[] PlainTypes = [Uia.CheckBox, Uia.RadioButton, Uia.ComboBox, Uia.Slider, Uia.ListItem];

    /// The action's class, why Rig won't do it at all (or null), and every reason the app must ask the person first. Only
    /// what is provably a move around the window (selecting a tab or tree row, folding, focus, scrolling, moving the
    /// pointer) or a set of a plain control (PlainTypes) comes back with no reasons, and then only on a named control
    /// Rig can find again, in a clean window: the allowlist. Everything else carries at least one reason.
    public static (string Class, string? Refused, List<string> Asks) Rate(Action a, Element? t, string app, bool trusted)
    {
        string called = t == null || t.Name.Length == 0 ? "that control" : t.Name;
        string cls = a.Verb switch
        {
            "expand" or "collapse" or "focus" => "navigate",
            "select" => t?.Type is Uia.TabItem or Uia.TreeItem ? "navigate" : "set",
            "toggle" => "set",
            "setValue" => t?.Type is Uia.Slider or Uia.Spinner ? "set" : "type",
            "invoke" => "press",
            _ => a.Member switch { "scroll" or "mouse_move" => "navigate", "type" => "type", "key" => "key", _ => "pointer" },
        };
        var asks = new List<string>();
        if (t?.Password == true) return (cls, "Rig never touches a password box.", asks);
        if ((t != null && ScreenRules.NeverName(t.Name)) || (a.Value != null && ScreenRules.NeverName(a.Value))) return (cls, ScreenRules.Words("never-name"), asks);
        if (a.Verb != null && t != null && !t.Enabled) return (cls, $"{called} is greyed out in {app}.", asks);
        if (a.Verb != null && t != null && !t.Takes) return (cls, $"{called} in {app} can't take {a.Verb}, so Rig didn't try.", asks);
        if (a.Keys && t == null) return (cls, $"Rig can't tell which control in {app} has the keyboard focus, so it won't type there.", asks);

        if (t == null) asks.Add($"Rig can't tell what is at that spot in {app}.");
        else if (t.Rid.Length == 0) asks.Add($"Rig can't pin down {called} in {app}, so it can't check it again just before acting.");
        if (t != null && t.Name.Length == 0) asks.Add($"The control this touches in {app} has no name, so Rig can't say what it is.");
        if (t?.InDocument == true) asks.Add($"That part of {app} is web content or a document, so what it says comes from outside.");
        if (!trusted) asks.Add($"Rig can't vouch for what {app} shows: it isn't an app Rig knows, or a program signed by its maker in Program Files or Windows.");
        switch (cls)
        {
            case "press": asks.Add($"Pressing {called} does whatever {app} does with it, and Rig can't tell what that is first."); break;
            case "pointer": asks.Add($"A click lands on whatever is at that spot in {app}, and Rig can't tell what it does first."); break;
            case "type": asks.Add($"Rig would type into {called} in {app}."); break;
            case "key": asks.Add($"Keys do whatever {app} does with them, and Rig can't tell what that is first."); break;
            case "set" when t == null || !PlainTypes.Contains(t.Type):
                asks.Add($"{called} is a {Uia.TypeName(t?.Type ?? 0)}, and Rig changes only check boxes, radio buttons, drop-downs, sliders and list rows without asking."); break;
        }
        return (cls, null, asks);
    }

    // ----- In the helper -----

    static JsonObject No(string words, JsonObject? said = null)
    {
        var o = said ?? new JsonObject { ["clean"] = false, ["asks"] = new JsonArray() };
        o["refused"] = words;
        return o;
    }

    static IntPtr Handle(JsonNode? n) =>
        Json.Num(n, 0) is double h && h >= 1 && h < (1L << 48) && h == Math.Floor(h) ? (IntPtr)(long)h : throw new RigException("Rig needs the window's handle, as Rig's list of windows gave it.");

    /// screen.classify, in the helper: holds the window's program to the rules, has the worker read the window and what
    /// the action would touch, rates the action, and keeps what it rated under a nonce. A refusal has no nonce.
    public static JsonObject Classify(JsonNode? p, bool selfTest, Func<JsonObject, NativeWorker.Answer> ask)
    {
        IntPtr top;
        Action action;
        try
        {
            top = Handle(p?["window"]);
            action = Action.From(p?["action"]);
        }
        catch (RigException e) { return No(e.Message); }
        // The rules see the window's program before the worker reads anything in it.
        if (!Win.IsWindow(top) || Root(top) != top) return No(Closed);
        int pid = Win.Content(top).Pid;
        if (Native.ProcessImage(pid) is not string image) return No("Windows won't say which program that window belongs to, so Rig won't touch it.");
        string? family = Native.PackageFamily(pid), signer = Signature.Signer(image);
        var (app, trusted, refused) = ScreenRules.Window(image, family, signer, selfTest);
        if (refused != null) return No(refused);

        NativeWorker.Answer said;
        try { said = ask(new JsonObject { ["window"] = (long)top, ["action"] = p!["action"]!.DeepClone(), ["app"] = app.Name }); }
        catch (RigException e) { return No(e.Message); }
        if (!said.Ok) return No(ScreenRules.Plain(said.Error, 300));
        Window? window;
        Element? element;
        int[]? point;
        try
        {
            window = said.Result["window"].Deserialize<Window>(Json.Options);
            element = said.Result["element"].Deserialize<Element>(Json.Options);
            point = said.Result["point"].Deserialize<int[]>(Json.Options);
        }
        catch (JsonException) { window = null; element = null; point = null; }
        // The worker's word on the window is data from outside: its program, package and signer are the helper's own reads.
        if (window == null || window.Hwnd != (long)top || window.Pid != pid || !string.Equals(window.Image, image, StringComparison.OrdinalIgnoreCase) || window.Bounds is not { Length: 4 })
            return No("That window changed while Rig read it. Look again.");
        window = window with { Image = image, Family = family ?? "", Signer = signer ?? "" };
        element = element is null ? null : element with { Name = ScreenRules.Plain(element.Name, 200), Id = ScreenRules.Plain(element.Id) };

        bool clean = trusted && element?.InDocument != true;
        var (cls, why, asks) = Rate(action, element, app.Name, trusted);
        var reply = new JsonObject
        {
            ["app"] = new JsonObject { ["name"] = app.Name, ["image"] = image, ["signer"] = signer, ["family"] = family ?? "", ["listed"] = app.Listed || app.Settings, ["trusted"] = trusted },
            ["target"] = element == null ? null : new JsonObject
            {
                ["type"] = Uia.TypeName(element.Type), ["name"] = element.Name, ["automationId"] = element.Id, ["password"] = element.Password,
                ["inDocument"] = element.InDocument, ["resolved"] = element.Rid.Length > 0,
            },
            ["class"] = cls, ["clean"] = clean, ["asks"] = new JsonArray(asks.Select(s => (JsonNode)s).ToArray()),
        };
        if (why != null) return No(why, reply);
        string? hash = action.Text == null ? null : Hash(action.Text);
        if (hash != null) reply["textHash"] = hash;
        var (nonce, until) = Keep(new Held(window, element, action, point, hash, app.Name, clean));
        reply["nonce"] = nonce;
        reply["expiresAt"] = DateTimeOffset.FromUnixTimeMilliseconds(until).ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
        return reply;
    }

    /// screen.act, in the helper: spends the nonce and has the worker act. `{ done }`, with `unsure` when something else
    /// came to the front while it acted, or `{ refused }`. After Stop no nonce given out before it works.
    public static JsonObject Act(JsonNode? p, bool selfTest, Func<JsonObject, NativeWorker.Answer> ask)
    {
        string nonce = p?["nonce"] is JsonValue v && v.TryGetValue(out string? s) ? s : "";
        if (!CommandStore.Id.IsMatch(nonce) || !Nonces.TryRemove(nonce, out var found)) return new JsonObject { ["refused"] = Unknown };
        if (found.Until <= Now) return new JsonObject { ["refused"] = RanOut };
        var op = new JsonObject { ["held"] = Json.From(found.Held) };
        if (selfTest && TestOnlyWaitMs > 0) op["wait"] = TestOnlyWaitMs;
        NativeWorker.Answer said;
        try { said = ask(op); }
        catch (RigException e) { return new JsonObject { ["refused"] = e.Message }; }
        if (said.Stopped) Nonces.Clear();
        if (!said.Ok) return new JsonObject { ["refused"] = ScreenRules.Plain(said.Error, 300), ["stopped"] = said.Stopped };
        var done = new JsonObject { ["done"] = true };
        if (said.Result["unsure"]?.ToString() is string unsure) done["unsure"] = ScreenRules.Plain(unsure, 300);
        return done;
    }

    static string Hash(string text) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text))).ToLowerInvariant();

    // ----- In the worker: reading -----

    const string Closed = "That window has closed, so Rig did nothing. Look again.";
    const string Secure = "Windows is showing its secure screen (a permission prompt or the lock screen), and Rig never acts there.";

    /// The worker's part of screen.classify: `{ window, element, point }`, read as the person.
    public static JsonObject Read(JsonObject op)
    {
        IntPtr top = Handle(op["window"]);
        var action = Action.From(op["action"]);
        string app = ScreenRules.Plain(op["app"]?.ToString());
        Gate();
        var window = See(top, app);
        var uia = Automation();
        var (_, element, point) = Aim(uia, window, action, app);
        return new JsonObject { ["window"] = Json.From(window), ["element"] = Json.From(element), ["point"] = Json.From(point) };
    }

    static IUIAutomation Automation()
    {
        try { return (IUIAutomation)new CUIAutomation(); }
        catch (Exception e) when (e is COMException or InvalidCastException) { throw new RigException("Windows' UI Automation didn't start, so Rig can't read app windows on this PC."); }
    }

    /// Nothing acts while Windows shows its secure screen or asks for permission.
    static void Gate()
    {
        IntPtr desk = OpenInputDesktop(0, false, DESKTOP_READOBJECTS);
        if (desk == IntPtr.Zero) throw new RigException(Secure);
        try
        {
            var name = new StringBuilder(64);
            if (!GetUserObjectInformationW(desk, UOI_NAME, name, name.Capacity * 2, out _) || !name.ToString().Equals("Default", StringComparison.OrdinalIgnoreCase)) throw new RigException(Secure);
        }
        finally { CloseDesktop(desk); }
        var consent = Process.GetProcessesByName("consent");
        foreach (var c in consent) c.Dispose();
        if (consent.Length > 0) throw new RigException("Windows is asking for permission, and Rig doesn't answer that for you, so it stopped.");
    }

    /// The window as it is now, or a RigException when it has gone, is minimised or has more rights than the worker.
    static Window See(IntPtr top, string app)
    {
        if (!Win.IsWindow(top) || Root(top) != top) throw new RigException(Closed);
        if (Win.IsIconic(top)) throw new RigException($"{app} {ScreenRules.Words("minimised")}");
        int pid = Win.Content(top).Pid;
        using var me = WindowsIdentity.GetCurrent();
        if (ScreenWalk.TooHigh(Native.ProcessIntegrity(pid), Native.Integrity(me.Token))) throw new RigException(ScreenWalk.Higher(app));
        string image = Native.ProcessImage(pid) ?? throw new RigException(Closed);
        // When it started tells this program from a later one that got the same process id.
        long started = Started(pid) is long t && t != 0 ? t : throw new RigException($"Windows won't say when {app} started, so Rig can't be sure it is the program it looked at.");
        return new Window((long)top, pid, started, image, Native.PackageFamily(pid) ?? "", Signature.Signer(image) ?? "", Bounds(top), (int)GetDpiForWindow(top));
    }

    /// The element the action touches, its facts, and for an action at a coordinate the physical point on the screen.
    /// A RigException when it can't be read: the control has gone, the spot is outside the window, or the control
    /// belongs to another program. A spot or focus with no control there answers null.
    static (IUIAutomationElement? El, Element? Facts, int[]? Point) Aim(IUIAutomation uia, Window w, Action a, string app)
    {
        IntPtr top = (IntPtr)w.Hwnd;
        if (uia.ElementFromHandle(top, out var root) < 0 || root == null || uia.get_ControlViewCondition(out IntPtr controls) < 0 || uia.get_ControlViewWalker(out var walker) < 0 || walker == null)
            throw new RigException(Closed);
        IUIAutomationElement? el;
        int[]? point = null;
        if (a.Verb != null)
            el = ByRid(root, controls, a.Element!) ?? throw new RigException($"Rig can't find that control in {app} any more. Look again.");
        else if (a.Coordinate != null)
        {
            point = ToScreen(w.Bounds, a.Coordinate, a.Scale) ?? throw new RigException($"That spot is outside {app}'s window, so Rig won't touch it.");
            Over(top, point, app);
            if (uia.ElementFromPoint(new UiaPoint { X = point[0], Y = point[1] }, out el) < 0) el = null;
        }
        else if (uia.GetFocusedElement(out el) < 0) el = null;
        if (el == null) return (null, null, point);

        int owner = Uia.Int(el, Uia.ProcessId);
        if (owner != w.Pid && owner != Win.Pid(top))
            throw new RigException(a.Keys ? $"The keyboard focus isn't in {app}, so Rig won't type." : $"That part of {app}'s window belongs to another program, so Rig won't touch it.");
        var (inside, document) = Ancestry(walker, el, Uia.RuntimeId(root));
        if (!inside) throw new RigException($"That control isn't part of {app}'s window, so Rig won't touch it.");
        var facts = new Element(Uia.RuntimeId(el), Uia.Int(el, Uia.ControlType), ScreenRules.Plain(Uia.Text(el, Uia.Name), 200), ScreenRules.Plain(Uia.Text(el, Uia.AutomationId)),
            Uia.Bounds(el), Uia.Bool(el, Uia.IsPassword), document, Uia.Bool(el, Uia.IsEnabled), Takes(el, a.Verb));
        return (el, facts, point);
    }

    /// The control with this runtime id in the window, by the control view a tree shows.
    static IUIAutomationElement? ByRid(IUIAutomationElement root, IntPtr controls, string rid)
    {
        var queue = new Queue<(IUIAutomationElement El, int Depth)>([(root, 0)]);
        for (int seen = 0; queue.Count > 0 && seen < MaxNodes; seen++)
        {
            var (el, depth) = queue.Dequeue();
            if (Uia.RuntimeId(el) == rid) return el;
            if (depth < MaxDepth) foreach (var child in Uia.ChildrenOf(el, controls)) queue.Enqueue((child, depth + 1));
        }
        return null;
    }

    /// Whether the window's own element is among a control's ancestors, and whether one of them (or the control) is a
    /// Document: web content, or a document the app shows.
    static (bool Inside, bool Document) Ancestry(IUIAutomationTreeWalker walker, IUIAutomationElement el, string rootRid)
    {
        bool document = Uia.Int(el, Uia.ControlType) == Uia.Document;
        if (Uia.RuntimeId(el) == rootRid) return (true, document);
        var at = el;
        for (int i = 0; i < MaxDepth; i++)
        {
            try { if (walker.GetParentElement(at, out var up) < 0 || up == null) return (false, document); at = up; }
            catch (COMException) { return (false, document); }
            if (Uia.RuntimeId(at) == rootRid) return (true, document);
            document |= Uia.Int(at, Uia.ControlType) == Uia.Document;
        }
        return (false, document);
    }

    static bool Takes(IUIAutomationElement el, string? verb) => verb switch
    {
        null or "focus" => true,
        "invoke" => Uia.Pattern<IUIAutomationInvokePattern>(el, Uia.Invoke) != null,
        "toggle" => Uia.Pattern<IUIAutomationTogglePattern>(el, Uia.Toggle) != null,
        "select" => Uia.Pattern<IUIAutomationSelectionItemPattern>(el, Uia.SelectionItem) != null,
        "expand" or "collapse" => Uia.Pattern<IUIAutomationExpandCollapsePattern>(el, Uia.ExpandCollapse) != null,
        _ => (Uia.Pattern<IUIAutomationRangeValuePattern>(el, Uia.Range) != null && !Uia.Bool(el, Uia.RangeReadOnly)) || Uia.Pattern<IUIAutomationValuePattern>(el, Uia.ValuePattern) != null,
    };

    /// A point in the window's screenshot as a physical point on the screen: the screenshot pixel's middle, from the
    /// window's visible frame, scaled by the screenshot's pixels per screen pixel. Null when it falls outside the frame.
    public static int[]? ToScreen(int[] bounds, double[] at, double scale)
    {
        int x = bounds[0] + (int)Math.Floor((at[0] + 0.5) / scale), y = bounds[1] + (int)Math.Floor((at[1] + 0.5) / scale);
        return at[0] >= 0 && at[1] >= 0 && x < bounds[2] && y < bounds[3] ? [x, y] : null;
    }

    /// The window's visible frame on the screen, in physical pixels (the worker is aware of each screen's scale). A
    /// screenshot's coordinates count from its top left corner.
    internal static int[] Bounds(IntPtr top)
    {
        if (DwmGetWindowAttribute(top, DWMWA_EXTENDED_FRAME_BOUNDS, out RECT r, Marshal.SizeOf<RECT>()) != 0 && !GetWindowRect(top, out r)) return [0, 0, 0, 0];
        return [r.Left, r.Top, r.Right, r.Bottom];
    }

    static IntPtr Root(IntPtr hwnd) => GetAncestor(hwnd, GA_ROOT);

    static long Started(int pid)
    {
        IntPtr p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (p == IntPtr.Zero) return 0;
        try { return GetProcessTimes(p, out long created, out _, out _, out _) ? created : 0; }
        finally { CloseHandle(p); }
    }

    // ----- In the worker: acting -----

    /// What the Stop bar says Rig is doing.
    static string Doing(Action a) => a.Verb switch
    {
        "invoke" => "pressing a button", "toggle" => "switching a control", "select" => "choosing an item", "expand" => "opening an item", "collapse" => "closing an item",
        "setValue" => "setting a value", "focus" => "moving the focus",
        _ => a.Member switch { "left_click" => "clicking", "double_click" => "double-clicking", "right_click" => "right-clicking", "scroll" => "scrolling", "mouse_move" => "moving the pointer", "type" => "typing", _ => "pressing keys" },
    };

    /// The worker's part of screen.act: reads the window and the control again, acts only when they are what the nonce
    /// was given for and the window is in front, and says whether the window was still in front after.
    public static JsonObject Do(JsonObject op, bool selfTest)
    {
        var held = op["held"].Deserialize<Held>(Json.Options) ?? throw new RigException(Unknown);
        var a = held.Action;
        string app = held.App;
        using var bar = new StopBar($"Rig is {Doing(a)} in {app}.");
        for (var clock = Stopwatch.StartNew(); selfTest && clock.ElapsedMilliseconds < Json.Num(op["wait"], 0);) { bar.Check(); Thread.Sleep(50); }
        bar.Check();
        Gate();
        IntPtr top = (IntPtr)held.Window.Hwnd;
        var now = See(top, app);
        if (Changed(held.Window, now, app) is string window) throw new RigException(window);
        if (!InFront(top)) throw new RigException($"{app} isn't in front any more, so Rig did nothing. Bring it to the front and ask again.");
        var uia = Automation();
        var (el, facts, point) = Aim(uia, now, a, app);
        // The window's frame is where it was, so the point is too.
        if (Changed(held.Element, facts, a, app) is string control) throw new RigException(control);
        bar.Check();

        if (a.Verb != null) Pattern(el!, a, facts!.Name, app);
        else if (point != null) Pointer(top, point, a, app);
        else Keys(a);

        if (Front(top, now.Pid)) return [];
        return new JsonObject
        {
            ["unsure"] = a.Keys
                ? $"Another window came to the front while Rig was typing in {app}, so some of it may have gone there. Check both."
                : $"Rig did it, but another window came to the front of {app} at the same time. Check {app}.",
        };
    }

    /// Why the window isn't the one the nonce was given for, in plain words, or null.
    static string? Changed(Window was, Window now, string app)
    {
        if (now.Pid != was.Pid || now.Started != was.Started || !string.Equals(now.Image, was.Image, StringComparison.OrdinalIgnoreCase) || now.Family != was.Family)
            return $"That window belongs to another program now than the {app} Rig looked at, so Rig did nothing. Look again.";
        if (now.Signer != was.Signer) return $"{app}'s program isn't signed as it was when Rig looked, so Rig did nothing. Look again.";
        if (!now.Bounds.SequenceEqual(was.Bounds) || now.Dpi != was.Dpi) return $"{app}'s window has moved or changed size since Rig looked, so Rig did nothing. Look again.";
        return null;
    }

    /// Why the control isn't the one the nonce was given for, in plain words, or null.
    static string? Changed(Element? was, Element? now, Action a, string app)
    {
        if (was == null && now == null) return null;
        string Called(Element? e) => e == null ? "nothing Rig can name" : e.Name.Length > 0 ? e.Name : $"a {Uia.TypeName(e.Type)} with no name";
        if (was == null || now == null || was.Rid != now.Rid || was.Type != now.Type)
            return a.AtPoint ? $"Something else is at that spot in {app} now ({Called(now)}, not {Called(was)}), so Rig did nothing. Look again."
                : a.Keys ? $"The keyboard focus in {app} is on {Called(now)} now, not {Called(was)}, so Rig did nothing. Look again."
                : $"{Called(was)} in {app} isn't the control Rig looked at any more, so Rig did nothing. Look again.";
        if (was.Name != now.Name) return $"{Called(was)} is called {Called(now)} in {app} now, so Rig did nothing. Look again.";
        if (!was.Bounds.SequenceEqual(now.Bounds)) return $"{Called(was)} has moved in {app} since Rig looked, so Rig did nothing. Look again.";
        if (now.Password) return "Rig never touches a password box.";
        if (now.InDocument != was.InDocument || now.Enabled != was.Enabled || now.Takes != was.Takes) return $"{Called(was)} in {app} isn't as it was when Rig looked, so Rig did nothing. Look again.";
        return null;
    }

    /// Before acting the window itself must be the one in front, not even a window it opened.
    static bool InFront(IntPtr top) => Root(Native.GetForegroundWindow()) == top;

    /// After acting: the window in front is the app's own, or one it owns.
    static bool Front(IntPtr top, int pid)
    {
        IntPtr fg = Native.GetForegroundWindow();
        return fg == IntPtr.Zero || Root(fg) == top || GetAncestor(fg, GA_ROOTOWNER) == top || Win.Content(Root(fg)).Pid == pid;
    }

    /// At a point, the window Windows would hand the input to must be this one.
    static void Over(IntPtr top, int[] point, string app)
    {
        if (Root(WindowFromPoint(new UiaPoint { X = point[0], Y = point[1] })) != top) throw new RigException($"Another window is over that spot in {app}, so Rig did nothing.");
    }

    static void Pattern(IUIAutomationElement el, Action a, string name, string app)
    {
        RigException Gone() => new($"{name} in {app} can't take {a.Verb} any more, so Rig did nothing.");
        int hr = a.Verb switch
        {
            "invoke" => (Uia.Pattern<IUIAutomationInvokePattern>(el, Uia.Invoke) ?? throw Gone()).Invoke(),
            "toggle" => (Uia.Pattern<IUIAutomationTogglePattern>(el, Uia.Toggle) ?? throw Gone()).Toggle(),
            "select" => (Uia.Pattern<IUIAutomationSelectionItemPattern>(el, Uia.SelectionItem) ?? throw Gone()).Select(),
            "expand" => (Uia.Pattern<IUIAutomationExpandCollapsePattern>(el, Uia.ExpandCollapse) ?? throw Gone()).Expand(),
            "collapse" => (Uia.Pattern<IUIAutomationExpandCollapsePattern>(el, Uia.ExpandCollapse) ?? throw Gone()).Collapse(),
            "focus" => el.SetFocus(),
            _ => Uia.Pattern<IUIAutomationRangeValuePattern>(el, Uia.Range) is { } range && double.TryParse(a.Value, NumberStyles.Float, CultureInfo.InvariantCulture, out double number)
                ? range.SetValue(number)
                : (Uia.Pattern<IUIAutomationValuePattern>(el, Uia.ValuePattern) ?? throw Gone()).SetValue(a.Value!),
        };
        if (hr < 0) throw new RigException($"{app} didn't take that ({name}, Windows error 0x{hr:x8}).");
    }

    /// Moves the pointer to the point and checks it landed there, so a screen's scale can't put it elsewhere; then clicks
    /// or scrolls there, after checking again that the window there is still this one.
    static void Pointer(IntPtr top, int[] point, Action a, string app)
    {
        if (!SetCursorPos(point[0], point[1]) || !GetCursorPos(out UiaPoint at) || at.X != point[0] || at.Y != point[1])
            throw new RigException($"The pointer didn't land where Rig aimed in {app}, so it didn't click.");
        if (a.Member == "mouse_move") return;
        Over(top, point, app);
        uint down = a.Member == "right_click" ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_LEFTDOWN, up = down << 1;
        var events = a.Member switch
        {
            "scroll" => [Mouse(a.Direction is "left" or "right" ? MOUSEEVENTF_HWHEEL : MOUSEEVENTF_WHEEL, (a.Direction is "up" or "right" ? 1 : -1) * a.Amount * 120)],
            "double_click" => new[] { Mouse(down), Mouse(up), Mouse(down), Mouse(up) },
            _ => [Mouse(down), Mouse(up)],
        };
        Send(events);
    }

    static void Keys(Action a)
    {
        var events = new List<INPUT>();
        if (a.Member == "key")
        {
            var chord = Chord(a.Text!);
            events.AddRange(chord.Select(k => Key(k, up: false)));
            events.AddRange(chord.AsEnumerable().Reverse().Select(k => Key(k, up: true)));
        }
        else foreach (char c in a.Text!)
            {
                if (c is '\n' or '\t') events.AddRange([Key(c == '\n' ? (ushort)0x0D : (ushort)0x09, up: false), Key(c == '\n' ? (ushort)0x0D : (ushort)0x09, up: true)]);
                else events.AddRange([Unicode(c, up: false), Unicode(c, up: true)]);
            }
        Send(events.ToArray());
    }

    static void Send(INPUT[] events)
    {
        if (SendInput((uint)events.Length, events, Marshal.SizeOf<INPUT>()) != events.Length)
            throw new RigException("Windows stopped Rig's input part way (it may be showing a secure screen), so check the app.");
    }

    // ----- Keys -----

    /// Key names as the computer toolset writes them, folded. Arrow and editing keys are extended keys.
    static readonly Dictionary<string, ushort> Named = new()
    {
        ["ctrl"] = 0x11, ["control"] = 0x11, ["shift"] = 0x10, ["alt"] = 0x12,
        ["return"] = 0x0D, ["enter"] = 0x0D, ["escape"] = 0x1B, ["esc"] = 0x1B, ["tab"] = 0x09, ["backspace"] = 0x08, ["space"] = 0x20,
        ["delete"] = 0x2E, ["del"] = 0x2E, ["insert"] = 0x2D, ["home"] = 0x24, ["end"] = 0x23, ["page_up"] = 0x21, ["pageup"] = 0x21, ["prior"] = 0x21,
        ["page_down"] = 0x22, ["pagedown"] = 0x22, ["next"] = 0x22, ["up"] = 0x26, ["down"] = 0x28, ["left"] = 0x25, ["right"] = 0x27,
        ["minus"] = 0xBD, ["equal"] = 0xBB, ["plus"] = 0xBB, ["comma"] = 0xBC, ["period"] = 0xBE, ["slash"] = 0xBF, ["semicolon"] = 0xBA, ["apostrophe"] = 0xDE,
        ["bracketleft"] = 0xDB, ["bracketright"] = 0xDD, ["backslash"] = 0xDC, ["grave"] = 0xC0, ["menu"] = 0x5D,
    };
    static readonly ushort[] Modifiers = [0x11, 0x10, 0x12], Extended = [0x2E, 0x2D, 0x24, 0x23, 0x21, 0x22, 0x26, 0x28, 0x25, 0x27, 0x5D];
    static readonly string[] WindowsKey = ["super", "super_l", "super_r", "win", "windows", "lwin", "rwin", "cmd", "meta"];

    /// A key or chord ("ctrl+s", "Return", "alt+F4") as virtual keys, modifiers first. A RigException for a key Rig
    /// doesn't know and for a chord that reaches past the app to Windows itself: the Windows key, and the keys that
    /// switch apps or open the Start menu or Task Manager.
    public static ushort[] Chord(string text)
    {
        var names = text.Split('+').Select(k => k.Trim().ToLowerInvariant()).ToArray();
        if (names.Length is 0 or > 4 || names.Any(n => n.Length == 0)) throw new RigException("A key is one key, or modifiers and a key joined by +, like ctrl+s.");
        if (names.Any(WindowsKey.Contains)) throw new RigException("Rig doesn't press the Windows key, since it reaches past the app to Windows itself.");
        var keys = names.Select(n =>
            Named.TryGetValue(n, out ushort vk) ? vk
            : n.Length == 1 && char.IsAsciiLetterOrDigit(n[0]) ? char.ToUpperInvariant(n[0])
            : n.Length is 2 or 3 && n[0] == 'f' && int.TryParse(n[1..], out int f) && f is >= 1 and <= 24 ? (ushort)(0x6F + f)
            : throw new RigException($"Rig doesn't know the key {ScreenRules.Plain(n, 20)}.")).ToArray();
        if (keys.SkipLast(1).Any(k => !Modifiers.Contains(k))) throw new RigException("In a chord every key but the last is ctrl, shift or alt.");
        bool ctrl = keys.Contains((ushort)0x11), alt = keys.Contains((ushort)0x12);
        ushort last = keys[^1];
        if ((alt && last is 0x09 or 0x1B) || (ctrl && last == 0x1B) || (ctrl && alt && last == 0x2E))
            throw new RigException("That chord switches apps or opens Windows' own screens, which reaches past the app, so Rig doesn't press it.");
        return keys;
    }

    // ----- Windows -----

    const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1, KEYEVENTF_EXTENDEDKEY = 0x1, KEYEVENTF_KEYUP = 0x2, KEYEVENTF_UNICODE = 0x4;
    const uint MOUSEEVENTF_LEFTDOWN = 0x2, MOUSEEVENTF_RIGHTDOWN = 0x8, MOUSEEVENTF_WHEEL = 0x800, MOUSEEVENTF_HWHEEL = 0x1000;
    const uint GA_ROOT = 2, GA_ROOTOWNER = 3, DESKTOP_READOBJECTS = 0x1, PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    const int UOI_NAME = 2, DWMWA_EXTENDED_FRAME_BOUNDS = 9;

    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public InputUnion u; }

    static INPUT Mouse(uint flags, int data = 0) => new() { type = INPUT_MOUSE, u = new InputUnion { mi = new MOUSEINPUT { dwFlags = flags, mouseData = unchecked((uint)data) } } };
    static INPUT Key(ushort vk, bool up) => new()
    {
        type = INPUT_KEYBOARD,
        u = new InputUnion { ki = new KEYBDINPUT { wVk = vk, dwFlags = (Extended.Contains(vk) ? KEYEVENTF_EXTENDEDKEY : 0) | (up ? KEYEVENTF_KEYUP : 0) } },
    };
    static INPUT Unicode(char c, bool up) => new() { type = INPUT_KEYBOARD, u = new InputUnion { ki = new KEYBDINPUT { wScan = c, dwFlags = KEYEVENTF_UNICODE | (up ? KEYEVENTF_KEYUP : 0) } } };

    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, INPUT[] inputs, int size);
    [DllImport("user32.dll", SetLastError = true)] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out UiaPoint point);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(UiaPoint point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out RECT value, int size);
    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformationW(IntPtr handle, int index, StringBuilder info, int size, out int needed);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr process, out long created, out long exited, out long kernel, out long user);
}
