// The self-test's checks of screen steps (Screen.cs, ScreenWalk.cs).
//
// The self-test opens a small window of its own with plain Windows controls:
// three tabs, on the second a checkbox and a drop-down, on the third a list
// and a rich text box holding tabs of its own (UI Automation calls such
// a box a Document, as it does a web page); below them two checkboxes with the
// same name, an Advanced... button that opens a small window of its own with
// a checkbox, OK and Cancel, and an Apply button, with a Cancel beside it that
// only one check shows. The controls only take effect when Apply (or the small
// window's OK) is
// pressed, and Apply is on only while a control differs from what it last
// took, as in a Windows settings dialog, so a check can tell a walk that set a
// control from one that also pressed Apply. Under them sit a password box and a
// plain text box, for the checks of screen.classify and screen.act (ScreenAct.cs),
// which also open a second window of their own. The worker drives that window from
// its own process through UI Automation, exactly as it drives an app's. On a
// runner without a desktop the checks that need the window say so and are
// skipped.

using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;

namespace Rig.Helper;

static class ScreenSelfTest
{
    const string WindowClass = "RigSelftestWindow", DialogClass = "RigSelftestDialog", App = ScreenRules.SelfTestApp, Skip = CommandSelfTest.Skip;
    const int ApplyId = 1, SharpenId = 10, QualityId = 11, AdvancedId = 40, SmoothId = 41, OkId = 42, CancelId = 43;
    const uint BM_GETCHECK = 0xf0, BM_SETCHECK = 0xf1, CB_ADDSTRING = 0x143, CB_GETCURSEL = 0x147, CB_SETCURSEL = 0x14e, CB_SHOWDROPDOWN = 0x14f, TCM_GETCURSEL = 0x130b, TCM_SETCURSEL = 0x130c, TCM_INSERTITEMW = 0x133e;
    const uint LB_ADDSTRING = 0x180, LB_SETCURSEL = 0x186, LB_GETCURSEL = 0x188;

    static IntPtr window, tab, nothing, sharpen, label, quality, modes, page, pageTabs, twin, twin2, advanced, pin, note, apply, cancel, smooth, other;
    static int shown = -1;
    static bool hidden;
    /// What the window's Apply last took from its controls, and how often it was pressed; what the small window's OK took.
    static volatile int applied, appliedSharpen, appliedQuality, appliedSmooth;
    /// `hide` takes the second tab's controls away, as a page an app is still loading; `linked` makes the first Twin
    /// follow the checkbox, as a setting that changes another; `alwaysOn` keeps Apply on; `swap` names Apply "Use these"
    /// while a control differs from what it last took.
    static volatile bool hide, linked, linkedSeen, alwaysOn, swap;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct TCITEM { public uint mask, dwState, dwStateMask; public string pszText; public int cchTextMax, iImage; public IntPtr lParam; }
    [StructLayout(LayoutKind.Sequential)] struct INITCOMMONCONTROLSEX { public int dwSize, dwICC; }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageW(IntPtr hwnd, uint msg, IntPtr w, ref TCITEM item);
    [DllImport("comctl32.dll")] static extern bool InitCommonControlsEx(ref INITCOMMONCONTROLSEX which);
    [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformationW(IntPtr handle, int index, StringBuilder info, int size, out int needed);
    [DllImport("user32.dll")] static extern bool EnableWindow(IntPtr hwnd, bool enable);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadLibraryW(string name);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool SetWindowTextW(IntPtr hwnd, string text);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr hwnd, StringBuilder text, int size);
    [DllImport("user32.dll")] static extern IntPtr SetFocus(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint attach, uint to, bool on);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out UiaPoint point);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktopW(string name, string? device, IntPtr mode, uint flags, uint access, IntPtr security);
    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll", SetLastError = true)] static extern bool SwitchDesktop(IntPtr desktop);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);

    static int Tab => (int)Win.SendMessageW(tab, TCM_GETCURSEL, 0, 0);
    static bool Sharpen => Win.SendMessageW(sharpen, BM_GETCHECK, 0, 0) == 1;
    static int Quality => (int)Win.SendMessageW(quality, CB_GETCURSEL, 0, 0);
    static int Mode => (int)Win.SendMessageW(modes, LB_GETCURSEL, 0, 0);
    static int Page => (int)Win.SendMessageW(pageTabs, TCM_GETCURSEL, 0, 0);
    static bool Dirty => Sharpen != (appliedSharpen == 1) || Quality != appliedQuality;

    static IntPtr Proc(IntPtr hwnd, uint msg, IntPtr w, IntPtr l)
    {
        switch (msg)
        {
            case Win.WM_COMMAND when ((long)w & 0xffff) == ApplyId && (((long)w >> 16) & 0xffff) == 0:
                appliedSharpen = Sharpen ? 1 : 0;
                appliedQuality = Quality;
                applied++;
                return 0;
            case Win.WM_COMMAND when ((long)w & 0xffff) == AdvancedId && (((long)w >> 16) & 0xffff) == 0:
                if (Win.FindWindowW(DialogClass, null) == IntPtr.Zero) Advanced(hwnd);
                return 0;
            case Win.WM_TIMER:
                if (Tab != shown || hide != hidden)
                {
                    // A tab's controls exist for UI Automation only while that tab is open, like a page an app loads late.
                    (shown, hidden) = (Tab, hide);
                    Win.ShowWindow(nothing, shown == 0 ? 8 : 0);
                    foreach (IntPtr control in new[] { sharpen, label, quality }) Win.ShowWindow(control, shown == 1 && !hidden ? 8 : 0);
                    foreach (IntPtr control in new[] { modes, page }) Win.ShowWindow(control, shown == 2 ? 8 : 0);
                }
                if (linked && Sharpen != linkedSeen)
                {
                    linkedSeen = Sharpen;
                    Win.SendMessageW(twin, BM_SETCHECK, Sharpen ? 1 : 0, 0);
                }
                if (IsWindowEnabled(apply) != (alwaysOn || Dirty)) EnableWindow(apply, alwaysOn || Dirty);
                if (swap && Title(apply) != (Dirty ? "Use these" : "Apply")) SetWindowTextW(apply, Dirty ? "Use these" : "Apply");
                return 0;
            case FocusOn:
                SetFocus(l);
                return 0;
            case Win.WM_DESTROY:
                Win.PostQuitMessage(0);
                break;
        }
        return Win.DefWindowProcW(hwnd, msg, w, l);
    }

    /// Asks the window's own thread to put the keyboard focus on one of its controls.
    const uint FocusOn = 0x8001;

    /// The small window Advanced... opens: its checkbox shows what its OK last took, and OK takes it.
    static void Advanced(IntPtr owner)
    {
        const uint popup = Win.WS_POPUP | 0x00C00000 | 0x00080000 | Win.WS_VISIBLE, seen = Win.WS_CHILD | Win.WS_VISIBLE;
        IntPtr made = Win.Make(0, DialogClass, "Advanced", popup, 200, 200, 260, 140, owner);
        smooth = Win.Make(0, "BUTTON", "Smooth edges", seen | 0x3, 20, 15, 200, 24, made, SmoothId);
        Win.SendMessageW(smooth, BM_SETCHECK, appliedSmooth, 0);
        Win.Make(0, "BUTTON", "OK", seen, 40, 60, 80, 28, made, OkId);
        Win.Make(0, "BUTTON", "Cancel", seen, 130, 60, 80, 28, made, CancelId);
    }

    static IntPtr DialogProc(IntPtr hwnd, uint msg, IntPtr w, IntPtr l)
    {
        if (msg == Win.WM_COMMAND && (((long)w >> 16) & 0xffff) == 0 && ((long)w & 0xffff) is OkId or CancelId)
        {
            if (((long)w & 0xffff) == OkId) appliedSmooth = Win.SendMessageW(smooth, BM_GETCHECK, 0, 0) == 1 ? 1 : 0;
            Win.DestroyWindow(hwnd);
            return 0;
        }
        return Win.DefWindowProcW(hwnd, msg, w, l);
    }

    static void Open()
    {
        var ready = new ManualResetEventSlim();
        new Thread(() =>
        {
            var which = new INITCOMMONCONTROLSEX { dwSize = 8, dwICC = 0x8 };
            InitCommonControlsEx(ref which);
            Win.Class(WindowClass, Proc);
            Win.Class(DialogClass, DialogProc);
            const uint child = Win.WS_CHILD, seen = Win.WS_CHILD | Win.WS_VISIBLE, checkbox = 0x3, dropList = 0x3;
            IntPtr made = Win.Make(0, WindowClass, "Rig self-test", Win.WS_OVERLAPPEDWINDOW | Win.WS_VISIBLE, 120, 120, 470, 340);
            if (made != IntPtr.Zero)
            {
                tab = Win.Make(0, "SysTabControl32", "", seen, 10, 10, 430, 180, made, 2);
                Tabs(tab, "General", "Display", "More");
                nothing = Win.Make(0, "STATIC", "Nothing to set here.", seen, 30, 50, 300, 20, made);
                sharpen = Win.Make(0, "BUTTON", "Sharpen images", child | checkbox, 30, 50, 300, 24, made, SharpenId);
                label = Win.Make(0, "STATIC", "Quality", child, 30, 92, 80, 20, made);
                quality = Win.Make(0, "COMBOBOX", "", child | Win.WS_VSCROLL | dropList, 120, 88, 160, 200, made, QualityId);
                foreach (string choice in new[] { "Low", "Medium", "High" }) Win.SendMessageW(quality, CB_ADDSTRING, 0, choice);
                Win.SendMessageW(quality, CB_SETCURSEL, 0, 0);
                modes = Win.Make(0, "LISTBOX", "", child | Win.WS_BORDER, 30, 50, 120, 60, made, 30);
                foreach (string mode in new[] { "Fast", "Quiet" }) Win.SendMessageW(modes, LB_ADDSTRING, 0, mode);
                Win.SendMessageW(modes, LB_SETCURSEL, 0, 0);
                LoadLibraryW("msftedit.dll");
                page = Win.Make(0, "RICHEDIT50W", "", child | Win.WS_BORDER | 0x4, 170, 50, 250, 120, made, 31);
                pageTabs = Win.Make(0, "SysTabControl32", "", seen, 10, 10, 220, 60, page, 32);
                Tabs(pageTabs, "Page one", "Page two");
                twin = Win.Make(0, "BUTTON", "Twin", seen | checkbox, 30, 205, 90, 24, made, 20);
                twin2 = Win.Make(0, "BUTTON", "Twin", seen | checkbox, 130, 205, 90, 24, made, 21);
                advanced = Win.Make(0, "BUTTON", "Advanced...", seen, 230, 203, 100, 28, made, AdvancedId);
                pin = Win.Make(0, "EDIT", "", seen | Win.WS_BORDER | 0x20 | 0x80, 30, 242, 110, 24, made, 50);
                note = Win.Make(0, "EDIT", "", seen | Win.WS_BORDER | 0x80, 150, 242, 150, 24, made, 51);
                apply = Win.Make(0, "BUTTON", "Apply", seen | 0x08000000, 340, 203, 96, 28, made, ApplyId);
                cancel = Win.Make(0, "BUTTON", "Cancel", child, 340, 240, 96, 28, made, CancelId);
                Win.SetTimer(made, 1, 50, IntPtr.Zero);
                Win.SetWindowPos(made, 0, 0, 0, 0, 0, 0x1 | 0x2 | 0x4 | 0x40);
            }
            window = made;
            ready.Set();
            if (made != IntPtr.Zero) Win.Loop();
        }) { IsBackground = true }.Start();
        ready.Wait(10_000);
    }

    static void Tabs(IntPtr control, params string[] names)
    {
        for (int at = 0; at < names.Length; at++)
        {
            var item = new TCITEM { mask = 1, pszText = names[at] };
            SendMessageW(control, TCM_INSERTITEMW, at, ref item);
        }
    }

    /// Why this runner can't show a window to drive, or null when it can.
    static string? NoDesktop()
    {
        if (Process.GetCurrentProcess().SessionId == 0) return "this runner is in Windows' services session, which has no desktop";
        var station = new StringBuilder(256);
        if (!GetUserObjectInformationW(GetProcessWindowStation(), 2, station, station.Capacity * 2, out _) || !station.ToString().Equals("WinSta0", StringComparison.OrdinalIgnoreCase))
            return $"this runner isn't on an interactive desktop (window station {station})";
        if (window == IntPtr.Zero) Open();
        return window == IntPtr.Zero ? "this runner wouldn't open a window" : null;
    }

    static void Reset()
    {
        hide = linked = linkedSeen = alwaysOn = swap = false;
        ScreenAct.TestOnlyWaitMs = 0;
        CloseOther();
        if (Win.FindWindowW(DialogClass, null) is var open && open != IntPtr.Zero) Win.SendMessageW(open, Win.WM_CLOSE, 0, 0);
        SetWindowTextW(apply, "Apply");
        SetWindowTextW(twin, "Twin");
        SetWindowTextW(note, "");
        Win.SendMessageW(twin2, BM_SETCHECK, 0, 0);
        Win.ShowWindow(cancel, 0);
        Win.SendMessageW(tab, TCM_SETCURSEL, 0, 0);
        Win.SendMessageW(pageTabs, TCM_SETCURSEL, 0, 0);
        Win.SendMessageW(modes, LB_SETCURSEL, 0, 0);
        Win.SendMessageW(sharpen, BM_SETCHECK, 0, 0);
        Win.SendMessageW(twin, BM_SETCHECK, 0, 0);
        Win.SendMessageW(quality, CB_SETCURSEL, 0, 0);
        appliedSharpen = appliedQuality = appliedSmooth = 0;
        Thread.Sleep(200);
        applied = 0;
    }

    static bool Is(JsonNode? n, string outcome) => n?["outcome"]?.ToString() == outcome;
    static JsonNode LookAt(Commands rig, string app, params string[] goal) =>
        rig.Handle("screen.look", new JsonObject { ["app"] = app, ["goal"] = new JsonArray(goal.Select(g => (JsonNode)g).ToArray()) });
    static JsonObject Step(string? lookId, string to, string does = "Rig's self-test change.") =>
        new() { ["kind"] = "native", ["op"] = new JsonObject { ["name"] = ScreenStep.OpName, ["lookId"] = lookId, ["to"] = to, ["does"] = does } };
    static JsonObject Step(JsonNode look, string to) => Step(look["lookId"]?.ToString(), to);
    static JsonNode Preview(Commands rig, JsonObject step) => rig.Handle("step.preview", new JsonObject { ["step"] = step.DeepClone() });
    static JsonNode Apply(Commands rig, JsonNode preview) => rig.Handle("step.apply", new JsonObject { ["nonce"] = preview["nonce"]?.ToString() });
    static JsonNode Undo(Commands rig, JsonNode applied, bool force = false) => rig.Handle("step.undo", new JsonObject { ["id"] = applied["undo"]?["id"]?.ToString(), ["force"] = force });
    static string Refusal(JsonNode? reply) => reply?["verdict"]?["refused"]?.ToString() ?? "";
    static string Options(JsonNode? look) => string.Join(",", (look?["options"] as JsonArray ?? []).Select(o => o?.ToString()));

    public static IEnumerable<(string Name, Func<IEnumerable<string>> Run)> Checks(Commands rig, CommandStore store) =>
    [
        ("screen: the apps a look may open, a step's fingerprint, and who signed a program", Rules),
        ("screen: a look at a refused program or page is refused", () => RefusedLooks(rig)),
        ("screen: a look reads a checkbox behind a tab and changes nothing", () => OnDesktop(rig, store, Looks)),
        ("screen: a value the control didn't offer, an unknown look and an unclean look are refused", () => OnDesktop(rig, store, NotOffered)),
        ("screen: apply sets it, presses Apply and reads it back, and undo puts it back", () => OnDesktop(rig, store, AppliedAndUndone)),
        ("screen: a value that moved since the look is refused at apply", () => OnDesktop(rig, store, Moved)),
        ("screen: Stop ends a walk", () => OnDesktop(rig, store, Stopped)),
        ("screen: after Stop during an apply nothing walks the window again", () => OnDesktop(rig, store, StoppedApply)),
        ("screen: after Stop during the read-back the change stands and nothing walks the window again", () => OnDesktop(rig, store, StoppedVerify)),
        ("screen: an app that wants a button Rig doesn't know pressed isn't reported as changed", () => OnDesktop(rig, store, UnknownCommit)),
        ("screen: Apply isn't pressed over changes the card didn't show", () => OnDesktop(rig, store, NotShown)),
        ("screen: OK isn't pressed in a window Rig didn't open, and a look presses no button", () => OnDesktop(rig, store, OkWindow)),
        ("screen: a look picks no list row and presses nothing in web content", () => OnDesktop(rig, store, LookActs)),
        ("screen act: actions are held to their shape and rated by an allowlist", ActRates),
        ("screen act: a real invoke, click, move, typing and key that the window sees, at any screenshot scale", () => OnDesktop(rig, store, ActDone)),
        ("screen act: a password box, a spot outside the window and a refused program are refused", () => OnDesktop(rig, store, ActRefused)),
        ("screen act: a closed, changed or covered window, focus taken, or a renamed control stops an act", () => OnDesktop(rig, store, ActChanged)),
        ("screen act: a nonce works once and runs out, and Stop drops every nonce", () => OnDesktop(rig, store, ActNonces)),
        ("screen act: a window with more rights than the worker is refused", () => OnDesktop(rig, store, _ => ActHigher(store))),
        ("screen act: nothing is classified or done while another desktop is in front, as the secure screen is", () => OnDesktop(rig, store, ActSecure)),
        ("screen: a look at a program that ships with Windows and saves nothing with a button", () => OnDesktop(rig, store, RealProgram, last: true)),
    ];

    /// Runs a check that drives the self-test's window, with the worker's self-test switch on. What the check adds to
    /// the day's count of changes is taken off again, so the checks after it count as they did.
    static IEnumerable<string> OnDesktop(Commands rig, CommandStore store, Func<Commands, IEnumerable<string>> check, bool last = false)
    {
        if (NoDesktop() is string why) return [Skip + why];
        string cap = Path.Combine(store.Root, "cap.json");
        byte[]? counted = File.Exists(cap) ? File.ReadAllBytes(cap) : null;
        rig.TestOnlyNativeOps = true;
        try
        {
            Reset();
            return check(rig).ToList();
        }
        finally
        {
            rig.TestOnlyNativeOps = false;
            if (counted != null) File.WriteAllBytes(cap, counted); else File.Delete(cap);
            if (last) Win.PostMessageW(window, Win.WM_CLOSE, 0, 0);
        }
    }

    static IEnumerable<string> Rules()
    {
        foreach (var e in ScreenRules.Examples)
        {
            bool refused;
            try { ScreenRules.Resolve(e.App, selfTest: false); refused = false; } catch (RigException) { refused = true; }
            if (refused != e.Refused) yield return $"{e.App} was {(refused ? "refused" : "taken")}";
        }
        // packages/core/test/screen.test.ts holds the same value.
        string? hash = HelperStep.From(Step("0123456789abcdef0123456789abcdef", "Ultra", "Turns on the lowest-latency mode."), out _)?.Hash();
        if (hash != "11c8f16a31f39d8059a97c5e1fb5422f5f24bc917f7f4a05bf969ef4e0e04e3d") yield return $"a screen step's fingerprint is {hash}, not the app's";
        string plain = ScreenRules.Plain(" A\tB\r\n\u2019c\u2019 \u4e2d\u00ae ");
        if (plain != "A B 'c' ?" || ScreenRules.Plain(new string('x', 200)).Length != 80) yield return $"an app's text came out as \"{plain}\"";
        foreach (var e in ScreenRules.ImageExamples)
        {
            var app = ScreenRules.Resolve(e.App, selfTest: false);
            bool isIt = ScreenRules.Is(app, e.Image, e.Family), trusted = ScreenRules.Trusted(app, e.Image, e.Signer, e.Family);
            if (isIt != e.Is || trusted != e.Trusted) yield return $"{e.Image} (package \"{e.Family}\", signer \"{e.Signer}\") read as {(isIt ? "" : "not ")}{e.App}, {(trusted ? "" : "not ")}trusted";
        }
        foreach (var (name, never) in new[] { ("Reset", true), ("Restore defaults", true), ("Your account", true), ("Preset", false), ("Swipe", false), ("Low latency", false) })
            if (ScreenRules.NeverName(name) != never) yield return $"\"{name}\" {(never ? "wasn't" : "was")} taken for a name Rig never presses";
        if (!ScreenWalk.TooHigh(Native.HighIntegrity, Native.MediumIntegrity) || !ScreenWalk.TooHigh(0, Native.HighIntegrity) || ScreenWalk.TooHigh(Native.MediumIntegrity, Native.MediumIntegrity))
            yield return "a window with more rights than the worker wasn't told apart from one without";

        string cmd = Path.Combine(Environment.SystemDirectory, "cmd.exe"), unsigned = Path.Combine(Path.GetTempPath(), $"rig-selftest-{CommandStore.NewId()}.exe");
        if (Signature.Signer(cmd) is not string signer) yield return "Windows' own cmd.exe didn't read as signed";
        else if (!signer.Contains("Microsoft", StringComparison.Ordinal)) yield return $"Windows' own cmd.exe read as signed by \"{signer}\"";
        File.WriteAllBytes(unsigned, File.ReadAllBytes(cmd).Concat(new byte[] { 1 }).ToArray());
        try { if (Signature.Signer(unsigned) != null) yield return "a changed copy of cmd.exe read as signed"; }
        finally { File.Delete(unsigned); }
    }

    static IEnumerable<string> RefusedLooks(Commands rig)
    {
        foreach (string app in new[] { @"C:\Windows\regedit.exe", @"C:\Windows\System32\mmc.exe", "ms-settings:signinoptions", @"C:\Program Files\Rig\RigHelper.exe", App })
        {
            var r = LookAt(rig, app, "Anything");
            if (r["refused"] == null || r["lookId"] != null) yield return $"a look at {app} wasn't refused: {r.ToJsonString()}";
        }
        var regedit = LookAt(rig, @"C:\Windows\regedit.exe", "Anything");
        if (regedit["refused"]?.ToString() != "Rig doesn't drive Windows' own admin tools.") yield return $"regedit was refused as: {regedit.ToJsonString()}";
        if (Process.GetProcessesByName("regedit").Length > 0) yield return "regedit is running";
        string charmap = Path.Combine(Environment.SystemDirectory, "charmap.exe");
        if (LookAt(rig, charmap)["refused"] == null || LookAt(rig, charmap, "two\nlines")["refused"] == null) yield return "a look with no control named, or one named over two lines, wasn't refused";
        var reset = LookAt(rig, charmap, "Options", "Restore defaults");
        if (reset["refused"]?.ToString() != ScreenRules.Words("never-name")) yield return $"a look through a control named like one Rig never presses answered {reset.ToJsonString()}";
    }

    static IEnumerable<string> Looks(Commands rig)
    {
        var look = LookAt(rig, App, "Display", "Sharpen images");
        if (look["lookId"]?.ToString() is not string id || !CommandStore.Id.IsMatch(id) || look["value"]?.ToString() != "Off" || Options(look) != "On,Off" || look["clean"]?.GetValue<bool>() != true
            || string.Join(" > ", (look["path"] as JsonArray ?? []).Select(w => w?.ToString())) != "Rig's self-test window > Display > Sharpen images")
        {
            yield return $"the look at the checkbox answered {look.ToJsonString()}";
            yield break;
        }
        if (Tab != 1) yield return "the look didn't open the second tab";
        if (Sharpen || applied != 0) yield return "a look ticked the checkbox or pressed Apply";

        var combo = LookAt(rig, App, "display", "quality");
        if (combo["value"]?.ToString() != "Low" || Options(combo) != "Low,Medium,High") yield return $"the look at the drop-down answered {combo.ToJsonString()}";
        if (Quality != 0 || applied != 0) yield return "a look changed the drop-down or pressed Apply";
        // A closed classic drop-down shows UI Automation no rows, so the list is opened first, as a person might leave it.
        Win.SendMessageW(tab, TCM_SETCURSEL, 1, 0);
        Thread.Sleep(300);
        Win.SendMessageW(quality, CB_SHOWDROPDOWN, 1, 0);
        JsonNode entry;
        try { entry = LookAt(rig, App, "Display", "High"); }
        finally { Win.SendMessageW(quality, CB_SHOWDROPDOWN, 0, 0); }
        if (entry["refused"]?.ToString() != ScreenRules.Words("combo-row")) yield return $"a look that named one of the drop-down's entries answered {entry.ToJsonString()}";
        if (Quality != 0 || applied != 0) yield return $"a look that named one of the drop-down's entries left it at {Quality}, and Apply was pressed {applied} times";

        var twin = LookAt(rig, App, "Twin");
        if (twin["refused"]?.ToString().Contains("2 controls named Twin") != true) yield return $"a name two controls share wasn't refused: {twin.ToJsonString()}";
        var none = LookAt(rig, App, "Display", "Not a control");
        var shows = (none["shows"] as JsonArray ?? []).Select(s => s?.ToString()).ToList();
        if (none["refused"] == null || !shows.Contains("Sharpen images") || !shows.Contains("Apply")) yield return $"a name that isn't there wasn't answered with what is: {none.ToJsonString()}";
    }

    static IEnumerable<string> NotOffered(Commands rig)
    {
        var look = LookAt(rig, App, "Display", "Sharpen images");
        if (look["lookId"] == null) { yield return $"the look answered {look.ToJsonString()}"; yield break; }
        var check = rig.Handle("step.check", new JsonObject { ["step"] = Step(look, "On") })["verdict"];
        if (check?["status"]?.ToString() != "allowed" || Json.Num(check["tier"], 0) != 3 || check["admin"]?.GetValue<bool>() != false) yield return $"a screen step checked as {check?.ToJsonString()}";
        var other = Preview(rig, Step(look, "Maybe"));
        if (!Is(other, "refused") || Refusal(other) != ScreenRules.Words("not-offered")) yield return $"a value the checkbox doesn't offer got {other.ToJsonString()}";
        var unknown = Preview(rig, Step(new string('f', 32), "On"));
        if (!Is(unknown, "refused") || Refusal(unknown) != ScreenRules.Words("unknown-look")) yield return $"a look Rig never made got {unknown.ToJsonString()}";
        var sent = Step(look, "On");
        sent["op"]!["hops"] = new JsonArray("Apply");
        if (rig.Check(HelperStep.From(sent, out _)).Step?.ToJson().ToJsonString().Contains("hops") != false) yield return "a step kept hops the app sent, or was refused for them";

        var unclean = new ScreenLook(App, "Rig's self-test window", "", "", [], new Hop("Sharpen images", "Sharpen images", Uia.CheckBox, "", ""), "toggle", "Off", [("On", "On"), ("Off", "Off")], 0, 0, Clean: false);
        var tainted = Preview(rig, Step(ScreenStep.Keep(unclean).Id, "On"));
        if (!Is(tainted, "refused") || Refusal(tainted) != ScreenRules.Words("unclean")) yield return $"a step on a look that wasn't clean got {tainted.ToJsonString()}";
        var resets = unclean with { Kind = "choice", Value = "Low", Options = [("Low", "Low"), ("Reset everything", "Reset everything")], Clean = true };
        var never = Preview(rig, Step(ScreenStep.Keep(resets).Id, "Reset everything"));
        if (!Is(never, "refused") || Refusal(never) != ScreenRules.Words("never-name")) yield return $"a step to a value named like one Rig never sets got {never.ToJsonString()}";
        if (Sharpen || applied != 0) yield return "a refused step changed something";
    }

    static IEnumerable<string> AppliedAndUndone(Commands rig)
    {
        var look = LookAt(rig, App, "Display", "Sharpen images");
        var p = Preview(rig, Step(look, "On"));
        if (!Is(p, "ready") || Json.Num(p["verdict"]?["tier"], 0) != 3 || p["read"]?.ToString() != "Sharpen images: Off") { yield return $"the preview answered {p.ToJsonString()} after the look {look.ToJsonString()}"; yield break; }
        if (Sharpen || applied != 0) yield return "a preview ticked the checkbox or pressed Apply";
        var a = Apply(rig, p);
        if (!Is(a, "applied")) { yield return $"it wasn't applied: {a.ToJsonString()}"; yield break; }
        if (!Sharpen) yield return "the checkbox isn't ticked";
        if (applied != 1 || appliedSharpen != 1) yield return $"the window's Apply was pressed {applied} times and took {appliedSharpen}";
        if (a["result"]?["before"]?.ToString() != "Sharpen images: Off" || a["result"]?["after"]?.ToString() != "Sharpen images: On") yield return $"apply read back {a["result"]?.ToJsonString()}";
        if (!Is(Apply(rig, p), "expired")) yield return "a nonce worked twice";
        var u = Undo(rig, a);
        if (!Is(u, "undone") || u["printed"]?.ToString() != "Sharpen images: Off") yield return $"undo answered {u.ToJsonString()}";
        if (Sharpen || appliedSharpen != 0 || applied != 2) yield return $"after undo the checkbox is {(Sharpen ? "ticked" : "clear")}, and Apply was pressed {applied} times and took {appliedSharpen}";
        if (!Is(Undo(rig, a), "unknown")) yield return "a change could be undone twice";

        var q = LookAt(rig, App, "Display", "Quality");
        var b = Apply(rig, Preview(rig, Step(q, "High")));
        if (!Is(b, "applied") || Quality != 2 || appliedQuality != 2) { yield return $"the drop-down wasn't set to High (it shows {Quality}, Apply took {appliedQuality}): {b.ToJsonString()} after the look {q.ToJsonString()}"; yield break; }
        // Someone else picks Medium in the app and applies it.
        Win.SendMessageW(quality, CB_SETCURSEL, 1, 0);
        Win.SendMessageW(window, Win.WM_COMMAND, ApplyId, 0);
        var drifted = Undo(rig, b);
        if (!Is(drifted, "drifted") || Quality != 1) yield return $"undo didn't stop at a value someone else set: {drifted.ToJsonString()}";
        var forced = Undo(rig, b, force: true);
        if (!Is(forced, "undone") || Quality != 0 || appliedQuality != 0) yield return $"undo with force left the drop-down at {Quality} (Apply took {appliedQuality}): {forced.ToJsonString()}";
    }

    static IEnumerable<string> Moved(Commands rig)
    {
        var look = LookAt(rig, App, "Display", "Sharpen images");
        var p = Preview(rig, Step(look, "On"));
        if (!Is(p, "ready")) { yield return $"the preview answered {p.ToJsonString()}"; yield break; }
        Win.SendMessageW(sharpen, BM_SETCHECK, 1, 0);
        var a = Apply(rig, p);
        if (!Is(a, "refused") || !Refusal(a).Contains("has moved since Rig looked")) yield return $"apply after the value moved answered {a.ToJsonString()}";
        if (!Sharpen || applied != 0) yield return "a refused apply changed the checkbox or pressed Apply";
        var again = Preview(rig, Step(look, "On"));
        if (!Is(again, "refused") || !Refusal(again).Contains("has moved since Rig looked")) yield return $"a preview after the value moved answered {again.ToJsonString()}";
    }

    static IEnumerable<string> Stopped(Commands rig)
    {
        var pressed = Task.Run(() =>
        {
            for (int i = 0; i < 100; i++)
            {
                if (Win.FindWindowW(StopBar.Class, null) is var bar && bar != IntPtr.Zero) return Win.PostMessageW(bar, Win.WM_COMMAND, StopBar.StopId, 0);
                Thread.Sleep(100);
            }
            return false;
        });
        var clock = Stopwatch.StartNew();
        var r = LookAt(rig, App, "Not there yet", "Sharpen images");
        if (!pressed.Result) yield return "the worker showed no Stop bar";
        if (r["refused"]?.ToString() != StopBar.Stopped) yield return $"the stopped look answered {r.ToJsonString()}";
        if (clock.Elapsed.TotalSeconds > 9) yield return $"Stop took {clock.Elapsed.TotalSeconds:0.0} seconds";
        if (Sharpen || applied != 0) yield return "a stopped look changed something";
    }

    static string Title(IntPtr hwnd)
    {
        var text = new StringBuilder(256);
        return GetWindowTextW(hwnd, text, text.Capacity) > 0 ? text.ToString() : "";
    }

    static string Error(JsonNode? reply) => reply?["error"]?.ToString() ?? "";
    static string Left(JsonNode? reply) => string.Join("; ", (reply?["left"] as JsonArray ?? []).Select(l => l?.ToString()));

    /// Stop is pressed on the apply's own bar before the checkbox is set (its tab is emptied so the walk waits there).
    /// Every Stop bar that shows is noted: one after Stop is a walk that shouldn't have started.
    static IEnumerable<string> StoppedApply(Commands rig)
    {
        var look = LookAt(rig, App, "Display", "Sharpen images");
        var p = Preview(rig, Step(look, "On"));
        if (!Is(p, "ready")) { yield return $"the preview answered {p.ToJsonString()}"; yield break; }
        var bars = new List<string>();
        using var over = new ManualResetEventSlim();
        var watch = Task.Run(() =>
        {
            IntPtr last = IntPtr.Zero;
            bool pressed = false;
            while (!over.IsSet)
            {
                IntPtr bar = Win.FindWindowW(StopBar.Class, null);
                if (bar != IntPtr.Zero && bar != last)
                {
                    last = bar;
                    string text = Title(bar);
                    lock (bars) bars.Add((pressed ? "after Stop: " : "") + text);
                    if (!pressed && text.StartsWith("Rig is changing", StringComparison.Ordinal))
                    {
                        hide = true;
                        pressed = Win.PostMessageW(bar, Win.WM_COMMAND, StopBar.StopId, 0);
                    }
                }
                Thread.Sleep(10);
            }
            return pressed;
        });
        JsonNode a;
        try { a = Apply(rig, p); }
        finally
        {
            over.Set();
            hide = false;
        }
        if (!watch.Result) yield return $"the apply showed no Stop bar to press (bars: {string.Join(" | ", bars)})";
        if (bars.Any(b => b.StartsWith("after Stop", StringComparison.Ordinal))) yield return $"after Stop Rig walked the window again: {string.Join(" | ", bars)}";
        if (!Is(a, "rolledBack") || !Error(a).Contains(StopBar.Stopped) || !Error(a).Contains("hadn't changed")) yield return $"the stopped apply answered {a.ToJsonString()}";
        if (Left(a).Length > 0) yield return $"a change stopped before it began was reported as maybe made: {Left(a)}";
        if (Sharpen || applied != 0) yield return "a stopped apply changed the checkbox or pressed Apply";
    }

    /// A commit button named "Use these", not on Rig's list: always on, the look is refused; put in Apply's place by the
    /// change, the change is put back.
    static IEnumerable<string> UnknownCommit(Commands rig)
    {
        SetWindowTextW(apply, "Use these");
        alwaysOn = true;
        Thread.Sleep(200);
        var on = LookAt(rig, App, "Display", "Sharpen images");
        if (on["refused"]?.ToString() != "Rig can't tell how Rig's self-test window saves this, so it won't change it." || on["lookId"] != null)
            yield return $"a look in a window whose only commit button Rig doesn't know answered {on.ToJsonString()}";
        if (Sharpen || applied != 0) yield return $"that look left the checkbox {(Sharpen ? "ticked" : "clear")} and pressed the unknown button {applied} times";

        Reset();
        swap = true;
        var look = LookAt(rig, App, "Display", "Sharpen images");
        var a = Apply(rig, Preview(rig, Step(look, "On")));
        if (!Is(a, "rolledBack") || !Error(a).Contains("Use these") || !Error(a).Contains("put Sharpen images back to Off")) yield return $"apply with a commit button Rig doesn't know answered {a.ToJsonString()}";
        if (Sharpen || applied != 0) yield return $"the checkbox is {(Sharpen ? "ticked" : "clear")} and the unknown button was pressed {applied} times";
    }

    /// The window's Apply reads OK beside a Cancel: OK there keeps whatever else is changed in it, so a look is refused and
    /// a change looked at before is refused before it sets anything. A look presses no button, so it doesn't open the window
    /// Advanced... would.
    static IEnumerable<string> OkWindow(Commands rig)
    {
        const string onlyMine = "Rig presses OK only in a window it opened itself";
        var look = LookAt(rig, App, "Display", "Sharpen images");
        var p = Preview(rig, Step(look, "On"));
        if (!Is(p, "ready")) { yield return $"the preview answered {p.ToJsonString()}"; yield break; }
        SetWindowTextW(apply, "OK");
        Win.ShowWindow(cancel, 8);
        Thread.Sleep(200);
        var refused = LookAt(rig, App, "Display", "Sharpen images");
        if (refused["refused"]?.ToString().Contains(onlyMine) != true || refused["lookId"] != null) yield return $"a look in a window with OK and Cancel that Rig didn't open answered {refused.ToJsonString()}";
        var a = Apply(rig, p);
        if (!Is(a, "rolledBack") || !Error(a).Contains(onlyMine) || Left(a).Length > 0) yield return $"apply in a window with OK and Cancel that Rig didn't open answered {a.ToJsonString()}";
        if (Sharpen || applied != 0) yield return $"apply in a window Rig didn't open left the checkbox {(Sharpen ? "ticked" : "clear")} and pressed OK {applied} times";

        Reset();
        var opened = LookAt(rig, App, "Advanced...", "Smooth edges");
        if (opened["refused"]?.ToString().Contains("presses no button while it only looks") != true || opened["lookId"] != null)
            yield return $"a look through Advanced... answered {opened.ToJsonString()}";
        if (Win.FindWindowW(DialogClass, null) != IntPtr.Zero || appliedSmooth != 0) yield return "a look pressed Advanced... or its window's OK";
    }

    /// Stop is pressed on the bar of the read-back, after the checkbox was set and Apply pressed (its tab is emptied so the
    /// read waits there). The change stands, nothing puts it back or reads the window again, and the answer says it stopped.
    static IEnumerable<string> StoppedVerify(Commands rig)
    {
        var look = LookAt(rig, App, "Display", "Sharpen images");
        var p = Preview(rig, Step(look, "On"));
        if (!Is(p, "ready")) { yield return $"the preview answered {p.ToJsonString()}"; yield break; }
        var bars = new List<string>();
        using var over = new ManualResetEventSlim();
        var watch = Task.Run(() =>
        {
            IntPtr last = IntPtr.Zero;
            bool changing = false, pressed = false;
            while (!over.IsSet)
            {
                IntPtr bar = Win.FindWindowW(StopBar.Class, null);
                if (bar == IntPtr.Zero) last = IntPtr.Zero;
                else if (bar != last)
                {
                    last = bar;
                    string text = Title(bar);
                    lock (bars) bars.Add((pressed ? "after Stop: " : "") + text);
                    if (text.StartsWith("Rig is changing", StringComparison.Ordinal)) changing = true;
                    else if (changing && !pressed && text.StartsWith("Rig is reading", StringComparison.Ordinal))
                    {
                        hide = true;
                        pressed = Win.PostMessageW(bar, Win.WM_COMMAND, StopBar.StopId, 0);
                    }
                }
                Thread.Sleep(10);
            }
            return pressed;
        });
        JsonNode a;
        try { a = Apply(rig, p); }
        finally
        {
            over.Set();
            hide = false;
        }
        if (!watch.Result) yield return $"the read-back showed no Stop bar to press (bars: {string.Join(" | ", bars)})";
        if (bars.Any(b => b.StartsWith("after Stop", StringComparison.Ordinal))) yield return $"after Stop Rig walked the window again: {string.Join(" | ", bars)}";
        if (!Is(a, "applied") || a["result"]?["stopped"]?.GetValue<bool>() != true || a["result"]?["after"]?.ToString().Contains("didn't finish reading") != true)
            yield return $"the apply stopped during its read-back answered {a.ToJsonString()}";
        if (!Sharpen || applied != 1 || appliedSharpen != 1) yield return $"after Stop during the read-back the checkbox is {(Sharpen ? "ticked" : "clear")}, and Apply was pressed {applied} times and took {appliedSharpen}";
    }

    /// Apply is pressed neither over the person's own unapplied edit nor over a control the change moved by itself.
    static IEnumerable<string> NotShown(Commands rig)
    {
        Win.SendMessageW(quality, CB_SETCURSEL, 1, 0);
        Thread.Sleep(200);
        var look = LookAt(rig, App, "Display", "Sharpen images");
        var a = Apply(rig, Preview(rig, Step(look, "On")));
        if (!Is(a, "rolledBack") || !Error(a).Contains(ScreenRules.Words("waiting").TrimEnd('.'))) yield return $"apply over an edit waiting in the app answered {a.ToJsonString()}";
        if (Sharpen || applied != 0 || Quality != 1) yield return $"apply over a waiting edit left the checkbox {(Sharpen ? "ticked" : "clear")}, the drop-down at {Quality}, and pressed Apply {applied} times";

        Reset();
        linkedSeen = Sharpen;
        linked = true;
        look = LookAt(rig, App, "Display", "Sharpen images");
        var b = Apply(rig, Preview(rig, Step(look, "On")));
        if (!Is(b, "rolledBack") || !Error(b).Contains("also changed Twin") || !Error(b).Contains("put Sharpen images back to Off")) yield return $"apply that also moved another control answered {b.ToJsonString()}";
        if (Sharpen || applied != 0) yield return $"apply that also moved another control left the checkbox {(Sharpen ? "ticked" : "clear")} and pressed Apply {applied} times";
    }

    /// A list row can be the setting, so a look doesn't pick one; tabs inside a Document stand in for a web page's.
    static IEnumerable<string> LookActs(Commands rig)
    {
        var row = LookAt(rig, App, "More", "Quiet");
        if (row["refused"]?.ToString() != ScreenRules.Words("list-row")) yield return $"a look that named a list's row answered {row.ToJsonString()}";
        if (Mode != 0) yield return "a look picked a row in a list";

        var web = LookAt(rig, App, "More", "Page two", "Anything");
        if (web["refused"]?.ToString() == ScreenRules.Words("web-content") && Page == 0) yield break;
        if (StandIn() is string why) { yield return Skip + why; yield break; }
        yield return $"a look through tabs inside a Document answered {web.ToJsonString()}, and the tabs show page {Page + 1}";
    }

    /// Why the rich text box with tabs in it doesn't stand in for web content on this Windows, or null when it does.
    static string? StandIn()
    {
        var uia = (IUIAutomation)new CUIAutomation();
        if (uia.get_ControlViewCondition(out IntPtr controls) < 0 || uia.ElementFromHandle(page, out var box) < 0 || box == null) return "UI Automation wouldn't describe the text box";
        if (Uia.Int(box, Uia.ControlType) != Uia.Document) return "this Windows doesn't call a rich text box a Document";
        return Uia.ChildrenOf(box, controls).Any(c => Uia.Int(c, Uia.ControlType) == 50018) ? null : "this Windows doesn't show the tabs inside the text box as part of it";
    }

    /// A program named by its .exe is never started by a look, only used once it is open: here the self-test opens it.
    /// Character Map keeps its checkbox without a button, so Rig won't change it and says so at the look.
    static IEnumerable<string> RealProgram(Commands rig)
    {
        string exe = Path.Combine(Environment.SystemDirectory, "charmap.exe");
        if (!File.Exists(exe)) { yield return Skip + "this Windows has no Character Map"; yield break; }
        var before = Process.GetProcessesByName("charmap").Select(p => p.Id).ToHashSet();
        JsonNode look;
        try
        {
            if (before.Count == 0)
            {
                var closed = LookAt(rig, exe, "Advanced view");
                if (closed["refused"]?.ToString().Contains(ScreenRules.Words("not-open")) != true) yield return $"a look at a program that isn't open answered {closed.ToJsonString()}";
                if (Process.GetProcessesByName("charmap").Length > 0) yield return "a look started Character Map";
            }
            using (var started = Process.Start(new ProcessStartInfo(exe) { UseShellExecute = false })!)
            {
                for (int i = 0; i < 100 && started.MainWindowHandle == IntPtr.Zero; i++)
                {
                    Thread.Sleep(100);
                    started.Refresh();
                }
            }
            Thread.Sleep(500);
            look = LookAt(rig, exe, "Advanced view");
        }
        finally
        {
            foreach (var p in Process.GetProcessesByName("charmap").Where(p => !before.Contains(p.Id)))
                try { p.Kill(); } catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception) { }
        }
        if (look["refused"]?.ToString() != "Rig can't tell how charmap saves this, so it won't change it." || look["lookId"] != null)
            yield return $"the look at Character Map's Advanced view checkbox answered {look.ToJsonString()}";
        else if (look["clean"]?.GetValue<bool>() != true) yield return $"a signed program in Windows' own folder didn't count as clean: {look.ToJsonString()}";
    }


    // ----- screen.classify and screen.act -----

    const string OtherClass = "RigSelftestOther", Me = "Rig's self-test window";
    static bool otherClass;

    static IntPtr OtherProc(IntPtr hwnd, uint msg, IntPtr w, IntPtr l)
    {
        if (msg == Win.WM_DESTROY) Win.PostQuitMessage(0);
        return Win.DefWindowProcW(hwnd, msg, w, l);
    }

    /// A second window of the self-test's own at (x, y): a normal one that can take the front, or, `over`, one that
    /// stays on top of everything without taking the front, as a notification does.
    static IntPtr Other(int x, int y, bool over = false)
    {
        CloseOther();
        var ready = new ManualResetEventSlim();
        new Thread(() =>
        {
            if (!otherClass) { Win.Class(OtherClass, OtherProc); otherClass = true; }
            other = over
                ? Win.Make(Win.WS_EX_TOPMOST | Win.WS_EX_NOACTIVATE, OtherClass, "Rig self-test, on top", Win.WS_POPUP | Win.WS_BORDER, x, y, 140, 70)
                : Win.Make(0, OtherClass, "Rig self-test, second window", Win.WS_OVERLAPPEDWINDOW | Win.WS_VISIBLE, x, y, 300, 200);
            if (over) Win.ShowWindow(other, 4);
            ready.Set();
            if (other != IntPtr.Zero) Win.Loop();
        }) { IsBackground = true }.Start();
        ready.Wait(5000);
        Thread.Sleep(300);
        return other;
    }

    static void CloseOther()
    {
        if (other != IntPtr.Zero && Win.IsWindow(other))
        {
            Win.PostMessageW(other, Win.WM_CLOSE, 0, 0);
            for (int i = 0; i < 40 && Win.IsWindow(other); i++) Thread.Sleep(50);
        }
        other = IntPtr.Zero;
    }

    /// Brings one of the self-test's windows to the front, as a click on it would. Null when it is, else why not.
    static string? Front(IntPtr hwnd)
    {
        for (int i = 0; i < 5 && GetAncestor(Native.GetForegroundWindow(), 2) != hwnd; i++)
        {
            uint fg = Native.GetWindowThreadProcessId(Native.GetForegroundWindow(), out _), me = GetCurrentThreadId();
            bool joined = fg != 0 && fg != me && AttachThreadInput(me, fg, true);
            // A key press and release gives this process the right to change what is in front; it goes to the old window.
            keybd_event(0x12, 0, 0, 0);
            keybd_event(0x12, 0, 2, 0);
            SetForegroundWindow(hwnd);
            if (joined) AttachThreadInput(me, fg, false);
            Thread.Sleep(200);
        }
        return GetAncestor(Native.GetForegroundWindow(), 2) == hwnd ? null : "this runner wouldn't bring the self-test's window to the front";
    }

    static JsonNode Classify(Commands rig, IntPtr hwnd, JsonObject action) => rig.Handle("screen.classify", new JsonObject { ["window"] = (long)hwnd, ["action"] = action });
    static JsonNode Act(Commands rig, JsonNode classified) => rig.Handle("screen.act", new JsonObject { ["nonce"] = classified["nonce"]?.ToString() });
    static JsonNode Act(Commands rig, string nonce) => rig.Handle("screen.act", new JsonObject { ["nonce"] = nonce });
    static string Refused(JsonNode? reply) => reply?["refused"]?.ToString() ?? "";
    static bool Done(JsonNode? reply) => reply?["done"]?.GetValue<bool>() == true && reply["unsure"] == null;
    static bool Checked(IntPtr box) => Win.SendMessageW(box, BM_GETCHECK, 0, 0) == 1;
    static string Asks(JsonNode? reply) => string.Join(" | ", (reply?["asks"] as JsonArray ?? []).Select(a => a?.ToString()));

    /// A control's runtime id, as Rig's tree of the window will give it.
    static string Rid(IntPtr control)
    {
        var uia = (IUIAutomation)new CUIAutomation();
        return uia.ElementFromHandle(control, out var el) >= 0 && el != null ? Uia.RuntimeId(el) : "";
    }

    static JsonObject Verb(IntPtr control, string verb, string? value = null)
    {
        var a = new JsonObject { ["element"] = Rid(control), ["verb"] = verb };
        if (value != null) a["value"] = value;
        return a;
    }

    /// A computer-toolset action at the middle of a control, in the pixels of a screenshot of the window at `scale`.
    static JsonObject At(string member, IntPtr control, double scale = 1)
    {
        GetWindowRect(control, out RECT r);
        int[] frame = ScreenAct.Bounds(GetAncestor(control, 2));
        double x = Math.Floor(((r.Left + r.Right) / 2 - frame[0]) * scale), y = Math.Floor(((r.Top + r.Bottom) / 2 - frame[1]) * scale);
        return new JsonObject { ["member"] = member, ["coordinate"] = new JsonArray(x, y), ["scale"] = scale };
    }

    static JsonObject Keys(string member, string text) => new() { ["member"] = member, ["text"] = text };

    static bool Inside(IntPtr control, UiaPoint p)
    {
        GetWindowRect(control, out RECT r);
        return p.X >= r.Left && p.X < r.Right && p.Y >= r.Top && p.Y < r.Bottom;
    }

    /// Rating and shape, with no window: the allowlist, its refusals and the screenshot's arithmetic.
    static IEnumerable<string> ActRates()
    {
        static ScreenAct.Element El(int type, string name = "Thing", string rid = "42.1", bool password = false, bool document = false, bool enabled = true, bool takes = true) =>
            new(rid, type, name, "", [0, 0, 10, 10], password, document, enabled, takes);
        static ScreenAct.Action A(string json) => ScreenAct.Action.From(JsonNode.Parse(json));
        var rows = new (string Action, ScreenAct.Element? Target, bool Trusted, string Class, bool Asks, string? Refused)[]
        {
            ("""{"element":"42.1","verb":"select"}""", El(Uia.TabItem, "Display"), true, "navigate", false, null),
            ("""{"element":"42.1","verb":"expand"}""", El(Uia.TreeItem, "Audio"), true, "navigate", false, null),
            ("""{"element":"42.1","verb":"toggle"}""", El(Uia.CheckBox, "Sharpen"), true, "set", false, null),
            ("""{"element":"42.1","verb":"select"}""", El(Uia.ListItem, "High"), true, "set", false, null),
            ("""{"element":"42.1","verb":"setValue","value":"40"}""", El(Uia.Slider, "Volume"), true, "set", false, null),
            ("""{"member":"scroll","coordinate":[5,5],"scroll_direction":"down","scroll_amount":3}""", El(50033, "Page"), true, "navigate", false, null),
            ("""{"member":"mouse_move","coordinate":[5,5]}""", El(Uia.Button, "Apply"), true, "navigate", false, null),
            ("""{"element":"42.1","verb":"toggle"}""", El(Uia.Button, "Bold"), true, "set", true, null),
            ("""{"element":"42.1","verb":"setValue","value":"hi"}""", El(Uia.Edit, "Name"), true, "type", true, null),
            ("""{"element":"42.1","verb":"invoke"}""", El(Uia.Button, "Apply"), true, "press", true, null),
            ("""{"element":"42.1","verb":"toggle"}""", El(Uia.CheckBox, ""), true, "set", true, null),
            ("""{"element":"42.1","verb":"toggle"}""", El(Uia.CheckBox, "Sharpen", rid: ""), true, "set", true, null),
            ("""{"element":"42.1","verb":"toggle"}""", El(Uia.CheckBox, "Sharpen", document: true), true, "set", true, null),
            ("""{"element":"42.1","verb":"toggle"}""", El(Uia.CheckBox, "Sharpen"), false, "set", true, null),
            ("""{"member":"left_click","coordinate":[5,5]}""", El(Uia.TabItem, "Display"), true, "pointer", true, null),
            ("""{"member":"mouse_move","coordinate":[5,5]}""", null, true, "navigate", true, null),
            ("""{"member":"type","text":"hello"}""", El(Uia.Edit, "Name"), true, "type", true, null),
            ("""{"member":"key","text":"ctrl+s"}""", El(Uia.Edit, "Name"), true, "key", true, null),
            ("""{"member":"type","text":"hunter2"}""", El(Uia.Edit, "PIN", password: true), true, "type", false, "Rig never touches a password box."),
            ("""{"member":"left_click","coordinate":[5,5]}""", El(Uia.Edit, "PIN", password: true), true, "pointer", false, "Rig never touches a password box."),
            ("""{"element":"42.1","verb":"invoke"}""", El(Uia.Button, "Delete account"), true, "press", false, ScreenRules.Words("never-name")),
            ("""{"element":"42.1","verb":"toggle"}""", El(Uia.CheckBox, "Sharpen", enabled: false), true, "set", false, "Sharpen is greyed out in App."),
            ("""{"element":"42.1","verb":"toggle"}""", El(Uia.Button, "Go", takes: false), true, "set", false, "Go in App can't take toggle, so Rig didn't try."),
            ("""{"member":"key","text":"Return"}""", null, true, "key", false, "Rig can't tell which control in App has the keyboard focus, so it won't type there."),
        };
        foreach (var (json, target, trusted, cls, asks, refused) in rows)
        {
            var (c, r, a) = ScreenAct.Rate(A(json), target, "App", trusted);
            if (c != cls || r != refused || (r == null && a.Count > 0 != asks)) yield return $"{json} on {target?.Name ?? "nothing"} rated {c}, refused \"{r}\", asks [{string.Join(" | ", a)}]";
        }
        foreach (string bad in new[]
        {
            "{}", """{"element":"42.1"}""", """{"element":"x","verb":"toggle"}""", """{"element":"42.1","verb":"press"}""", """{"element":"42.1","verb":"toggle","member":"key"}""",
            """{"element":"42.1","verb":"toggle","value":"On"}""", """{"element":"42.1","verb":"setValue"}""", """{"member":"left_click"}""", """{"member":"type","text":"a","coordinate":[1,1]}""",
            """{"member":"left_click","coordinate":[1]}""", """{"member":"left_click","coordinate":[1,1],"scale":0}""", """{"member":"left_click","coordinate":[1,1],"text":"shift"}""",
            """{"member":"type"}""", """{"member":"type","text":""}""", """{"member":"type","text":"a\u0007b"}""", """{"member":"key","text":"win+r"}""", """{"member":"key","text":"super"}""",
            """{"member":"key","text":"alt+tab"}""", """{"member":"key","text":"ctrl+esc"}""", """{"member":"key","text":"ctrl+alt+delete"}""", """{"member":"key","text":"s+ctrl"}""",
            """{"member":"key","text":"hyper"}""", """{"member":"scroll","coordinate":[1,1]}""", """{"member":"scroll","coordinate":[1,1],"scroll_direction":"down","scroll_amount":99}""",
            """{"member":"drag","coordinate":[1,1]}""",
        })
        {
            string? why = null;
            try { ScreenAct.Action.From(JsonNode.Parse(bad)); } catch (RigException e) { why = e.Message; }
            if (why == null) yield return $"the action {bad} was taken";
        }
        bool tooLong = true;
        try { ScreenAct.Action.From(new JsonObject { ["member"] = "type", ["text"] = new string('a', ScreenAct.MaxText + 1) }); tooLong = false; }
        catch (RigException) { }
        if (!tooLong) yield return "text longer than Rig types was taken";
        if (string.Join(",", ScreenAct.Chord("ctrl+shift+S")) != "17,16,83" || string.Join(",", ScreenAct.Chord("F5")) != "116" || string.Join(",", ScreenAct.Chord("alt+F4")) != "18,115")
            yield return "a chord didn't read as its virtual keys";
        int[] frame = [100, 200, 500, 600];
        if (ScreenAct.ToScreen(frame, [10, 20], 0.5) is not [121, 241] || ScreenAct.ToScreen(frame, [10, 20], 1) is not [110, 220] || ScreenAct.ToScreen(frame, [799, 0], 2) is not [499, 200]
            || ScreenAct.ToScreen(frame, [800, 0], 2) != null || ScreenAct.ToScreen(frame, [-1, 0], 1) != null || ScreenAct.ToScreen(frame, [0, 400], 1) != null)
            yield return "a screenshot's point didn't land on the screen point it stands for";
    }

    /// One real UI Automation invoke and one real click the window sees; the pointer lands where it was aimed at
    /// several screenshot scales; typing and a key reach the focused text box.
    static IEnumerable<string> ActDone(Commands rig)
    {
        if (Front(window) is string why) { yield return Skip + why; yield break; }
        var press = Classify(rig, window, Verb(advanced, "invoke"));
        if (press["nonce"] == null || press["class"]?.ToString() != "press" || Asks(press).Length == 0 || press["target"]?["name"]?.ToString() != "Advanced..." || press["target"]?["type"]?.ToString() != "Button"
            || press["app"]?["name"]?.ToString() != Me || press["clean"]?.GetValue<bool>() != true)
        { yield return $"classifying a press of Advanced... answered {press.ToJsonString()}"; yield break; }
        if (Win.FindWindowW(DialogClass, null) != IntPtr.Zero) yield return "classifying a press pressed it";
        var pressed = Act(rig, press);
        for (int i = 0; i < 20 && Win.FindWindowW(DialogClass, null) == IntPtr.Zero; i++) Thread.Sleep(100);
        if (!Done(pressed) || Win.FindWindowW(DialogClass, null) == IntPtr.Zero) yield return $"acting on the press answered {pressed.ToJsonString()}, and the window it opens is {(Win.FindWindowW(DialogClass, null) == IntPtr.Zero ? "not" : "")} open";
        Reset();

        Front(window);
        var click = Classify(rig, window, At("left_click", twin2, 0.8));
        if (click["nonce"] == null || click["class"]?.ToString() != "pointer" || click["target"]?["name"]?.ToString() != "Twin" || click["target"]?["resolved"]?.GetValue<bool>() != true)
        { yield return $"classifying a click on the second Twin answered {click.ToJsonString()}"; yield break; }
        if (Checked(twin2)) yield return "classifying a click clicked";
        var clicked = Act(rig, click);
        for (int i = 0; i < 20 && !Checked(twin2); i++) Thread.Sleep(100);
        if (!Done(clicked) || !Checked(twin2) || Checked(twin)) yield return $"the click answered {clicked.ToJsonString()}, and left the second Twin {(Checked(twin2) ? "ticked" : "clear")} and the first {(Checked(twin) ? "ticked" : "clear")}";

        foreach (double scale in new[] { 1, 0.5, 1.5 })
        {
            Front(window);
            var move = Classify(rig, window, At("mouse_move", twin2, scale));
            var moved = Act(rig, move);
            GetCursorPos(out UiaPoint p);
            if (move["class"]?.ToString() != "navigate" || Asks(move).Length > 0 || !Done(moved) || !Inside(twin2, p))
                yield return $"at a screenshot scale of {scale} the pointer moved to {p.X},{p.Y}, outside the second Twin ({move.ToJsonString()}, then {moved.ToJsonString()})";
        }

        Front(window);
        Win.SendMessageW(window, FocusOn, 0, note);
        Thread.Sleep(200);
        var type = Classify(rig, window, Keys("type", "Rig 1"));
        if (type["class"]?.ToString() != "type" || type["textHash"] == null || type["target"]?["type"]?.ToString() != "Edit") { yield return $"classifying typing answered {type.ToJsonString()}"; yield break; }
        var typed = Act(rig, type);
        Thread.Sleep(200);
        var key = Act(rig, Classify(rig, window, Keys("key", "BackSpace")));
        Thread.Sleep(200);
        if (!Done(typed) || !Done(key) || Title(note) != "Rig ") yield return $"typing answered {typed.ToJsonString()} and the key {key.ToJsonString()}, and the text box reads \"{Title(note)}\"";

        uint dpi = GetDpiForWindow(window);
        if (dpi == 96) yield return $"{Skip}this runner's screen is at 100% scale, so the screenshot's scale was checked but a screen's own scale wasn't";
    }

    static IEnumerable<string> ActRefused(Commands rig)
    {
        Front(window);
        var value = Classify(rig, window, Verb(pin, "setValue", "1234"));
        if (Refused(value) != "Rig never touches a password box." || value["nonce"] != null) yield return $"setting the password box answered {value.ToJsonString()}";
        var click = Classify(rig, window, At("left_click", pin));
        if (Refused(click) != "Rig never touches a password box.") yield return $"clicking the password box answered {click.ToJsonString()}";
        if (Front(window) == null)
        {
            Win.SendMessageW(window, FocusOn, 0, pin);
            Thread.Sleep(200);
            var type = Classify(rig, window, Keys("type", "1234"));
            if (Refused(type) != "Rig never touches a password box.") yield return $"typing into the password box answered {type.ToJsonString()}";
        }
        if (Title(pin).Length > 0) yield return "something was typed into the password box";

        int[] frame = ScreenAct.Bounds(window);
        foreach (var at in new[] { new JsonArray(-3, 5), new JsonArray(frame[2] - frame[0] + 5, 5), new JsonArray(5, frame[3] - frame[1]) })
        {
            var outside = Classify(rig, window, new JsonObject { ["member"] = "left_click", ["coordinate"] = at });
            if (Refused(outside) != $"That spot is outside {Me}'s window, so Rig won't touch it.") yield return $"a click at {at.ToJsonString()} answered {outside.ToJsonString()}";
        }

        IntPtr taskbar = Win.FindWindowW("Shell_TrayWnd", null);
        if (taskbar == IntPtr.Zero) yield return Skip + "this runner has no taskbar to stand in for a program Rig refuses";
        else
        {
            var refused = Classify(rig, taskbar, new JsonObject { ["member"] = "mouse_move", ["coordinate"] = new JsonArray(5, 5) });
            if (Refused(refused) != "Rig doesn't drive Windows' own admin tools.") yield return $"acting on the taskbar (Explorer) answered {refused.ToJsonString()}";
        }
        var bad = Classify(rig, window, new JsonObject { ["member"] = "key", ["text"] = "win+r" });
        if (!Refused(bad).Contains("Windows key")) yield return $"the Windows key answered {bad.ToJsonString()}";
        var gone = Classify(rig, (IntPtr)0x7ffffff0, new JsonObject { ["member"] = "mouse_move", ["coordinate"] = new JsonArray(5, 5) });
        if (Refused(gone).Length == 0) yield return $"a window that doesn't exist answered {gone.ToJsonString()}";
    }

    static IEnumerable<string> ActChanged(Commands rig)
    {
        // The window closes, and another opens, between classify and act.
        IntPtr second = Other(600, 160);
        if (Front(second) is string why) { yield return Skip + why; yield break; }
        var closing = Classify(rig, second, new JsonObject { ["member"] = "mouse_move", ["coordinate"] = new JsonArray(40, 40) });
        if (closing["nonce"] == null) { yield return $"classifying a move in the second window answered {closing.ToJsonString()}"; yield break; }
        Other(600, 160);
        Front(other);
        var closed = Act(rig, closing);
        if (Refused(closed) != "That window has closed, so Rig did nothing. Look again.") yield return $"acting in a window that closed answered {closed.ToJsonString()}";
        CloseOther();

        // The same window, but the nonce names another program's start, or another signer.
        Front(window);
        var toggle = Classify(rig, window, Verb(twin, "toggle"));
        if (ScreenAct.TestOnlyHeld(toggle["nonce"]?.ToString() ?? "") is not ScreenAct.Held held) { yield return $"classifying a toggle answered {toggle.ToJsonString()}"; yield break; }
        var swapped = Act(rig, ScreenAct.Keep(held with { Window = held.Window with { Started = held.Window.Started + 1 } }).Nonce);
        if (!Refused(swapped).StartsWith("That window belongs to another program now", StringComparison.Ordinal)) yield return $"acting after the window's program changed answered {swapped.ToJsonString()}";
        var resigned = Act(rig, ScreenAct.Keep(held with { Window = held.Window with { Signer = "Someone Else" } }).Nonce);
        if (!Refused(resigned).Contains("isn't signed as it was")) yield return $"acting after the program's signer changed answered {resigned.ToJsonString()}";

        // Another window takes the front.
        Other(600, 160);
        Front(other);
        var stolen = Act(rig, toggle);
        if (Refused(stolen) != $"{Me} isn't in front any more, so Rig did nothing. Bring it to the front and ask again.") yield return $"acting after another window took the front answered {stolen.ToJsonString()}";
        CloseOther();
        if (Checked(twin)) yield return "an act refused for the front still toggled the first Twin";

        // A window that stays on top covers the spot without taking the front.
        Front(window);
        var click = Classify(rig, window, At("left_click", twin2));
        GetWindowRect(twin2, out RECT r);
        Other(r.Left - 20, r.Top - 20, over: true);
        Front(window);
        var covered = Act(rig, click);
        if (Refused(covered) != $"Another window is over that spot in {Me}, so Rig did nothing.") yield return $"a click on a covered spot answered {covered.ToJsonString()}";
        var coveredClassify = Classify(rig, window, At("left_click", twin2));
        if (Refused(coveredClassify) != $"Another window is over that spot in {Me}, so Rig did nothing.") yield return $"classifying a click on a covered spot answered {coveredClassify.ToJsonString()}";
        CloseOther();
        if (Checked(twin2)) yield return "a click refused for a covered spot still landed";

        // The control is renamed.
        Front(window);
        var rename = Classify(rig, window, Verb(twin, "toggle"));
        SetWindowTextW(twin, "Twin renamed");
        Thread.Sleep(200);
        var renamed = Act(rig, rename);
        if (Refused(renamed) != $"Twin is called Twin renamed in {Me} now, so Rig did nothing. Look again.") yield return $"acting on a renamed control answered {renamed.ToJsonString()}";
        if (Checked(twin)) yield return "an act on a renamed control still toggled it";
    }

    static IEnumerable<string> ActNonces(Commands rig)
    {
        if (Front(window) is string why) { yield return Skip + why; yield break; }
        var move = Classify(rig, window, At("mouse_move", twin2));
        var first = Act(rig, move);
        var again = Act(rig, move);
        if (!Done(first) || Refused(again) != ScreenAct.Unknown) yield return $"a nonce acted {first.ToJsonString()}, then {again.ToJsonString()}";
        if (Refused(Act(rig, new string('f', 32))) != ScreenAct.Unknown) yield return "a nonce Rig never gave out wasn't refused";
        var late = Classify(rig, window, At("mouse_move", twin2));
        if (ScreenAct.TestOnlyHeld(late["nonce"]?.ToString() ?? "") is not ScreenAct.Held held) { yield return $"classifying a move answered {late.ToJsonString()}"; yield break; }
        if (Refused(Act(rig, ScreenAct.Keep(held, until: DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 1).Nonce)) != ScreenAct.RanOut) yield return "a nonce that ran out wasn't refused as such";

        // Stop is pressed on the act's bar before it acts: nothing happens, and the nonce given out before it is dropped too.
        var toggle = Classify(rig, window, Verb(twin, "toggle"));
        var waiting = Classify(rig, window, At("mouse_move", twin2));
        ScreenAct.TestOnlyWaitMs = 8000;
        var pressed = Task.Run(() =>
        {
            for (int i = 0; i < 100; i++)
            {
                if (Win.FindWindowW(StopBar.Class, null) is var bar && bar != IntPtr.Zero) return Win.PostMessageW(bar, Win.WM_COMMAND, StopBar.StopId, 0);
                Thread.Sleep(100);
            }
            return false;
        });
        JsonNode stopped;
        try { stopped = Act(rig, toggle); }
        finally { ScreenAct.TestOnlyWaitMs = 0; }
        if (!pressed.Result) yield return "the act showed no Stop bar";
        if (Refused(stopped) != StopBar.Stopped || stopped["stopped"]?.GetValue<bool>() != true) yield return $"the stopped act answered {stopped.ToJsonString()}";
        if (Checked(twin)) yield return "a stopped act toggled the first Twin";
        if (Refused(Act(rig, waiting)) != ScreenAct.Unknown) yield return "a nonce given out before Stop still worked after it";
    }

    /// With admin rights the self-test's window has more rights than a worker for an app started normally.
    static IEnumerable<string> ActHigher(CommandStore store)
    {
        if (!Native.IsAdmin()) return [Skip + "the self-test isn't running with admin rights, so no window here has more than the worker"];
        var found = new List<string>();
        IntPtr app = IntPtr.Zero, token = IntPtr.Zero;
        int pid;
        try
        {
            try { app = CommandSelfTest.Limited.Start(Path.Combine(Environment.SystemDirectory, "PING.EXE") + " -n 600 127.0.0.1", out pid, out token); }
            catch (InvalidOperationException e) { return [Skip + $"this runner starts nothing with a limited token ({e.Message})"]; }
            var limited = new Commands(store, pid, restorePoints: false) { TestOnlyElevatedApp = false, TestOnlyNativeOps = true };
            var r = Classify(limited, window, new JsonObject { ["member"] = "mouse_move", ["coordinate"] = new JsonArray(5, 5) });
            if (Refused(r) != ScreenWalk.Higher(Me) || r["nonce"] != null) found.Add($"a worker for an app started normally answered {r.ToJsonString()} for a window with admin rights");
        }
        finally { CommandSelfTest.Limited.Stop(app, token); }
        return found;
    }

    /// Windows shows its permission prompts and lock screen on a desktop of their own. The self-test switches to a new
    /// desktop of its own for a moment, which Rig must take the same way, and always switches back.
    static IEnumerable<string> ActSecure(Commands rig)
    {
        if (Front(window) is string why) return [Skip + why];
        var click = Classify(rig, window, At("left_click", twin2));
        if (click["nonce"] == null) return [$"classifying a click answered {click.ToJsonString()}"];
        const uint DESKTOP_SWITCHDESKTOP = 0x100, GENERIC_ALL = 0x10000000;
        IntPtr home = OpenInputDesktop(0, false, DESKTOP_SWITCHDESKTOP), other = CreateDesktopW("RigSelftestSecure", null, IntPtr.Zero, 0, GENERIC_ALL, IntPtr.Zero);
        JsonNode? during = null, acted = null;
        try
        {
            if (home == IntPtr.Zero || other == IntPtr.Zero || !SwitchDesktop(other)) return [Skip + $"this runner wouldn't switch to another desktop (Windows error {Marshal.GetLastWin32Error()})"];
            during = Classify(rig, window, At("mouse_move", twin2));
            acted = Act(rig, click);
        }
        finally
        {
            if (home != IntPtr.Zero) { SwitchDesktop(home); CloseDesktop(home); }
            if (other != IntPtr.Zero) CloseDesktop(other);
        }
        const string secure = "Windows is showing its secure screen (a permission prompt or the lock screen), and Rig never acts there.";
        var found = new List<string>();
        if (Refused(during) != secure || during?["nonce"] != null) found.Add($"classifying on another desktop answered {during?.ToJsonString()}");
        if (Refused(acted) != secure) found.Add($"acting on another desktop answered {acted?.ToJsonString()}");
        if (Checked(twin2)) found.Add("a click on another desktop still landed");
        return found;
    }
}
