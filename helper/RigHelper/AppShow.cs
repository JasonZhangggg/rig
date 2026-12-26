// Shows something of an app without changing anything (AppShow in packages/core/src/appMore.ts): its window in front, its
// file in its folder, its file's properties, or Windows' own Run box. The app asks with a process id and one of those four
// words and nothing else. The helper looks up which file the process runs, and a worker with the person's own sign-in does
// the showing, never with admin rights. Nothing here takes a path from anyone, and nothing starts a program: the folder,
// the properties and the Run box are all opened by File Explorer itself, which is asked through its own door.

using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;

namespace Rig.Helper;

static class AppShow
{
    public const string Kind = "show";
    const string NoShell = "Windows' desktop isn't running, so there's nothing to open it with.";

    /// In the helper: checks the ask, finds the file, and has a worker show it. Answers `{ shown: true }`, or says why not.
    public static JsonObject Ask(JsonNode? p, Func<JsonObject, string> worker)
    {
        var read = Order(p?["show"] is JsonValue v && v.TryGetValue(out string? s) ? s : "", (int)Json.Num(p?["pid"], -1));
        // The Rig app was in front when the person pressed, and lent the helper the right to bring one window forward
        // (apps/desktop/src-tauri/src/helper.rs). It's the worker, or File Explorer, that has the window to bring.
        AllowSetForegroundWindow(-1);
        worker(read);
        return new JsonObject { ["shown"] = true };
    }

    /// What the worker is asked for: the process for its window, the file of the process for the rest.
    static JsonObject Order(string show, int pid)
    {
        var read = new JsonObject { ["kind"] = Kind, ["show"] = show };
        if (show == "run") return read;
        if (show is not ("front" or "folder" or "properties")) throw new RigException("show must be front, folder, properties or run.");
        if (pid <= 0 || ProcTable.Read().FirstOrDefault(x => x.Pid == pid) is not { } proc) throw new RigException("It isn't running anymore.");
        if (show == "front") { read["pid"] = pid; return read; }
        string? path = ProcTable.About([proc])[pid].Is.Path;
        if (path == null || !Path.IsPathFullyQualified(path) || !File.Exists(path)) throw new RigException($"Windows doesn't say which file {proc.Exe} runs from.");
        read["path"] = path;
        return read;
    }

    /// In the worker, as the person.
    public static void Work(JsonObject read)
    {
        string show = read["show"]?.ToString() ?? "", path = read["path"]?.ToString() ?? "";
        int pid = (int)Json.Num(read["pid"], -1);
        Exception? failed = null;
        // File Explorer's own objects want a thread of the kind windows run on.
        var t = new Thread(() =>
        {
            try
            {
                switch (show)
                {
                    case "front": Front(pid); break;
                    case "folder": Folder(path); break;
                    case "properties": Call(Item(path), "InvokeVerb", BindingFlags.InvokeMethod, "properties"); break;
                    case "run": Call(Shell(), "FileRun", BindingFlags.InvokeMethod); break;
                    default: throw new RigException("Rig's worker was asked for something it doesn't do.");
                }
            }
            catch (Exception e) { failed = e is TargetInvocationException { InnerException: { } inner } ? inner : e; }
        }) { IsBackground = true };
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        t.Join();
        if (failed is RigException) throw failed;
        if (failed != null) throw new RigException(failed is COMException or InvalidCastException or MissingMethodException ? $"Windows didn't open it (error {failed.HResult:X8})." : $"Windows didn't open it: {failed.Message}");
    }

    /// The process's window in front, unrolled from the taskbar first.
    static void Front(int pid)
    {
        IntPtr at = IntPtr.Zero;
        Running.EachWindow((h, owner, _) => { if (at == IntPtr.Zero && owner == pid) at = h; });
        if (at == IntPtr.Zero) throw new RigException("It has no window open.");
        if (IsIconic(at)) ShowWindowAsync(at, 9); // SW_RESTORE
        SetForegroundWindow(at);
        for (int i = 0; i < 40 && Native.GetForegroundWindow() != at; i++) Thread.Sleep(25);
        if (Native.GetForegroundWindow() is var now && now != at && GetLastActivePopup(at) != now) throw new RigException("Windows kept its window where it was. Press it on the taskbar.");
    }

    static void Folder(string path)
    {
        if (SHParseDisplayName(path, IntPtr.Zero, out IntPtr item, 0, out _) is not 0 and var said) throw new RigException($"Windows doesn't let you open that folder (error {said:X8}).");
        // With the item alone, Windows opens the folder it's in and selects it.
        try { if (SHOpenFolderAndSelectItems(item, 0, IntPtr.Zero, 0) is not 0 and var no) throw new RigException($"Windows didn't open the folder (error {no:X8})."); }
        finally { Marshal.FreeCoTaskMem(item); }
    }

    // ----- File Explorer's own door -----
    //
    // A window opened by the worker would close with it a moment later. File Explorer, which runs the desktop as the person,
    // gives other programs an object of its own (Shell.Application, reached through the desktop's window), and what that
    // opens is File Explorer's.

    static object Shell()
    {
        object windows;
        try { windows = Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("9BA05972-F6A8-11CF-A442-00A0C90A8F39"))!)!; }
        catch (COMException) { throw new RigException(NoShell); }
        object desktop = 0, none = null!;
        // SWC_DESKTOP, SWFO_NEEDDISPATCH.
        if (((IShellWindows)windows).FindWindowSW(ref desktop, ref none, 8, out _, 1) is not IServiceProvider provider) throw new RigException(NoShell);
        Guid top = new("4C96BE40-915C-11CF-99D3-00AA004AE837"), browser = typeof(IShellBrowser).GUID, dispatch = new("00020400-0000-0000-C000-000000000046");
        ((IShellBrowser)provider.QueryService(ref top, ref browser)).QueryActiveShellView(out var view);
        return Call(view.GetItemObject(0, ref dispatch), "Application", BindingFlags.GetProperty) ?? throw new RigException(NoShell);
    }

    static object Item(string path) =>
        Call(Shell(), "NameSpace", BindingFlags.InvokeMethod, Path.GetDirectoryName(path)!) is { } folder && Call(folder, "ParseName", BindingFlags.InvokeMethod, Path.GetFileName(path)) is { } item
            ? item : throw new RigException("Windows doesn't let you open that folder.");

    static object? Call(object on, string name, BindingFlags how, params object[] args) => on.GetType().InvokeMember(name, how, null, on, args);

    [ComImport, Guid("85CB6900-4D95-11CF-960C-0080C7F4EE85"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    interface IShellWindows
    {
        int Count { get; }
        [return: MarshalAs(UnmanagedType.IDispatch)] object? Item([MarshalAs(UnmanagedType.Struct)] object index);
        [return: MarshalAs(UnmanagedType.IUnknown)] object NewEnum();
        int Register([MarshalAs(UnmanagedType.IDispatch)] object window, int hwnd, int kind);
        int RegisterPending(int thread, [In, MarshalAs(UnmanagedType.Struct)] ref object at, [In, MarshalAs(UnmanagedType.Struct)] ref object root, int kind);
        void Revoke(int cookie);
        void OnNavigate(int cookie, [In, MarshalAs(UnmanagedType.Struct)] ref object at);
        void OnActivated(int cookie, [MarshalAs(UnmanagedType.VariantBool)] bool active);
        [return: MarshalAs(UnmanagedType.IDispatch)] object? FindWindowSW([In, MarshalAs(UnmanagedType.Struct)] ref object at, [In, MarshalAs(UnmanagedType.Struct)] ref object root, int kind, out int hwnd, int options);
    }
    [ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IServiceProvider { [return: MarshalAs(UnmanagedType.IUnknown)] object QueryService(ref Guid service, ref Guid iid); }
    /// Only what's used has its real shape. The rest hold the places before it.
    [ComImport, Guid("000214E2-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellBrowser
    {
        void GetWindow(); void ContextSensitiveHelp(); void InsertMenusSB(); void SetMenuSB(); void RemoveMenusSB(); void SetStatusTextSB(); void EnableModelessSB(); void TranslateAcceleratorSB();
        void BrowseObject(); void GetViewStateStream(); void GetControlWindow(); void SendControlMsg();
        void QueryActiveShellView(out IShellView view);
    }
    [ComImport, Guid("000214E3-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellView
    {
        void GetWindow(); void ContextSensitiveHelp(); void TranslateAccelerator(); void EnableModeless(); void UIActivate(); void Refresh(); void CreateViewWindow(); void DestroyViewWindow();
        void GetCurrentInfo(); void AddPropertySheetPages(); void SaveViewState(); void SelectItem();
        [return: MarshalAs(UnmanagedType.IDispatch)] object GetItemObject(uint which, ref Guid iid);
    }

    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int how);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr h);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHParseDisplayName(string name, IntPtr bind, out IntPtr item, uint ask, out uint said);
    [DllImport("shell32.dll")] static extern int SHOpenFolderAndSelectItems(IntPtr folder, uint count, IntPtr items, uint flags);
    delegate bool EachWindow(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EachWindow each, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, System.Text.StringBuilder text, int size);
    [DllImport("user32.dll")] static extern bool PostMessageW(IntPtr h, uint message, IntPtr w, IntPtr l);

    /// For --selftest: the four words and nothing else, never a path from outside, and then each one for real: a window of
    /// Character Map brought back from the taskbar, its folder, its properties and the Run box, each closed again.
    public static IEnumerable<string> SelfChecks()
    {
        foreach (var bad in new JsonObject[] { new() { ["show"] = "open", ["pid"] = Environment.ProcessId }, new() { ["show"] = "folder", ["pid"] = 4242424 }, new() { ["show"] = "folder", ["path"] = @"C:\Windows\notepad.exe" }, [] })
        {
            bool asked = false, refused = false;
            try { Ask(bad, _ => { asked = true; return ""; }); } catch (RigException) { refused = true; }
            if (asked || !refused) yield return $"apps.show took {bad.ToJsonString()}";
        }
        JsonObject? got = null;
        Ask(new JsonObject { ["show"] = "folder", ["pid"] = Environment.ProcessId, ["path"] = @"C:\Windows\notepad.exe" }, r => { got = r; return ""; });
        if (!string.Equals(got?["path"]?.ToString(), Environment.ProcessPath, StringComparison.OrdinalIgnoreCase)) yield return $"apps.show asked for {got?["path"]} for this helper";

        string exe = Path.Combine(Environment.SystemDirectory, "charmap.exe");
        if (!File.Exists(exe)) { Running.Note["show"] = "this PC has no Character Map to show"; yield break; }
        var said = new List<string>();
        using var app = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(exe) { UseShellExecute = false })!;
        try
        {
            IntPtr mine = IntPtr.Zero;
            for (int i = 0; i < 50 && mine == IntPtr.Zero; i++) { Thread.Sleep(200); Running.EachWindow((h, pid, _) => { if (pid == app.Id) mine = h; }); }
            if (mine == IntPtr.Zero) { Running.Note["show"] = "Character Map opened no window here"; yield break; }
            ShowWindowAsync(mine, 6);
            Thread.Sleep(300);
            string front = Tried("front", new() { ["kind"] = Kind, ["show"] = "front", ["pid"] = app.Id });
            Thread.Sleep(300);
            if (IsIconic(mine)) yield return "apps.show left a window on the taskbar";
            said.Add($"front: {front}");
            // Only a PC with a desktop has File Explorer to ask.
            foreach (var (show, title) in new[] { ("folder", "System32"), ("properties", "Properties"), ("run", "Run") })
            {
                var before = Titles();
                string how = Tried(show, new() { ["kind"] = Kind, ["show"] = show, ["path"] = exe });
                IntPtr opened = IntPtr.Zero;
                for (int i = 0; i < 40 && opened == IntPtr.Zero && how == "done"; i++) { Thread.Sleep(200); opened = Titles().FirstOrDefault(w => !before.ContainsKey(w.Key) && w.Value.Contains(title, StringComparison.OrdinalIgnoreCase)).Key; }
                said.Add($"{show}: {how}{(how == "done" && opened == IntPtr.Zero ? ", but no window came" : "")}");
                Thread.Sleep(200);
                if (how == "done" && opened == IntPtr.Zero) yield return $"apps.show said it opened {show}, and no window came";
                if (how != "done" && how != NoShell) yield return $"apps.show didn't open {show}: {how}";
                if (opened != IntPtr.Zero) PostMessageW(opened, 0x10, 0, 0);
            }
        }
        finally { try { if (!app.HasExited) app.Kill(); } catch (InvalidOperationException) { } }
        Running.Note["show"] = string.Join("; ", said);
    }

    static string Tried(string show, JsonObject read) { try { Work(read); return "done"; } catch (RigException e) { return e.Message; } }

    static Dictionary<IntPtr, string> Titles()
    {
        var all = new Dictionary<IntPtr, string>();
        // The properties and the Run box belong to a hidden window, so they aren't among an app's own.
        EnumWindows((h, _) =>
        {
            var title = new System.Text.StringBuilder(256);
            if (IsWindowVisible(h) && GetWindowTextW(h, title, title.Capacity) > 0) all[h] = title.ToString();
            return true;
        }, IntPtr.Zero);
        return all;
    }
}
