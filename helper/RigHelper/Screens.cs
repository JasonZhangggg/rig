// Screens: where each screen sits, its resolution, refresh rate, scale and HDR, read and changed with the calls
// Windows' own Settings uses. packages/core/src/screens.ts is the other half.
//
// The read (`step.displays`) and the native op `display` run in the worker, as the person, on their desktop: a screen
// belongs to the person's session, and none of this needs admin rights. The op carries a screen by the name Rig's
// inventory gives it (Inventory.NamedScreens) and Rig's own fields; Check keeps only those, the tier is this code's.
//
//   mode   a resolution and refresh rate the screen offers (EnumDisplaySettings), set with ChangeDisplaySettingsEx
//   scale  one of the scales Windows offers it, set with DisplayConfigSetDeviceInfo's DPI scale, as Settings does
//   hdr    on or off, with DisplayConfigSetDeviceInfo (Windows 11 24H2's HDR state, or the older advanced colour state)
//   main   the main screen: every screen moves so the main one's top-left is 0,0, as Windows requires
//   place  a screen beside another (left, right, above, below), top or left edges lined up, as Settings snaps it
//
// After a screen change the helper holds a guard (Commands.cs): the app asks the person to Keep within 15 seconds, and
// if nothing answers the helper puts it back itself, so a screen left black fixes itself.

using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

public static class Screens
{
    /// The scales Windows offers, in percent, in its own order: the DPI scale call counts steps along this list from the one it recommends.
    public static readonly int[] Scales = [100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500];

    const uint QDC_ONLY_ACTIVE_PATHS = 2, GET_SOURCE_NAME = 1, GET_ADVANCED_COLOR_INFO = 9, SET_ADVANCED_COLOR_STATE = 10, GET_SDR_WHITE_LEVEL = 11, GET_ADVANCED_COLOR_INFO_2 = 15, SET_HDR_STATE = 16;
    static readonly uint GET_DPI_SCALE = unchecked((uint)-3), SET_DPI_SCALE = unchecked((uint)-4);
    const int DM_POSITION = 0x20, CDS_SET_PRIMARY = 0x10, CDS_NORESET = 0x10000000;

    [StructLayout(LayoutKind.Sequential)]
    struct PATH_INFO
    {
        public Native.LUID srcAdapter; public uint srcId, srcModeIdx, srcStatus;
        public Native.LUID tgtAdapter; public uint tgtId, tgtModeIdx, tech, rotation, scaling, refNum, refDen, scanLine; public int targetAvailable; public uint tgtStatus;
        public uint flags;
    }

    [StructLayout(LayoutKind.Sequential, Size = 64)] struct MODE_INFO { public uint infoType, id; public Native.LUID adapter; }
    [StructLayout(LayoutKind.Sequential)] struct HEADER { public uint type, size; public Native.LUID adapter; public uint id; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct SOURCE_NAME { public HEADER header; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string gdiName; }
    [StructLayout(LayoutKind.Sequential)] struct COLOR_INFO { public HEADER header; public uint value, colorEncoding, bitsPerColorChannel; }
    [StructLayout(LayoutKind.Sequential)] struct COLOR_INFO_2 { public HEADER header; public uint value, colorEncoding, bitsPerColorChannel, activeColorMode; }
    [StructLayout(LayoutKind.Sequential)] struct STATE_SET { public HEADER header; public uint value; }
    [StructLayout(LayoutKind.Sequential)] struct DPI_GET { public HEADER header; public int minScaleRel, curScaleRel, maxScaleRel; }
    [StructLayout(LayoutKind.Sequential)] struct DPI_SET { public HEADER header; public int scaleRel; }

    [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags, out uint paths, out uint modes);
    [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags, ref uint paths, [Out] PATH_INFO[] p, ref uint modes, [Out] MODE_INFO[] m, IntPtr topology);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref SOURCE_NAME info);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref COLOR_INFO info);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref COLOR_INFO_2 info);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref DPI_GET info);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref STATE_SET info);
    [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo(ref STATE_SET info);
    [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo(ref DPI_SET info);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettingsEx(string? deviceName, IntPtr devMode, IntPtr hwnd, int flags, IntPtr param);

    static HEADER Header<T>(uint type, Native.LUID adapter, uint id) where T : struct => new() { type = type, size = (uint)Marshal.SizeOf<T>(), adapter = adapter, id = id };

    /// Where Windows' display calls find each active screen, by its GDI name (\\.\DISPLAY1).
    internal record struct Path(Native.LUID SrcAdapter, uint SrcId, Native.LUID TgtAdapter, uint TgtId, bool Internal);

    internal static Dictionary<string, Path> Paths()
    {
        var map = new Dictionary<string, Path>(StringComparer.OrdinalIgnoreCase);
        if (GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, out uint np, out uint nm) != 0) return map;
        var paths = new PATH_INFO[np];
        var modes = new MODE_INFO[nm];
        if (QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, ref np, paths, ref nm, modes, IntPtr.Zero) != 0) return map;
        for (int i = 0; i < np; i++)
        {
            var src = new SOURCE_NAME { header = Header<SOURCE_NAME>(GET_SOURCE_NAME, paths[i].srcAdapter, paths[i].srcId), gdiName = "" };
            if (DisplayConfigGetDeviceInfo(ref src) != 0) continue;
            // DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL, and the embedded DisplayPort and LVDS of a laptop's own screen.
            bool internalScreen = paths[i].tech == 0x80000000 || paths[i].tech == 11 || paths[i].tech == 6;
            map.TryAdd(src.gdiName, new Path(paths[i].srcAdapter, paths[i].srcId, paths[i].tgtAdapter, paths[i].tgtId, internalScreen));
        }
        return map;
    }

    /// One screen now: its name, GDI name, where it sits and its mode.
    public sealed record Now(string Name, string Gdi, int X, int Y, int Width, int Height, int Hz, bool Primary);

    public static List<Now> All()
    {
        var list = new List<Now>();
        foreach (var (name, gdi) in Inventory.NamedScreens())
        {
            var dm = Native.NewDevMode();
            if (!Native.EnumDisplaySettings(gdi, Native.ENUM_CURRENT_SETTINGS, ref dm)) continue;
            list.Add(new Now(name, gdi, dm.dmPositionX, dm.dmPositionY, dm.dmPelsWidth, dm.dmPelsHeight, dm.dmDisplayFrequency, dm.dmPositionX == 0 && dm.dmPositionY == 0));
        }
        return list;
    }

    public static Now Find(string name) => All().FirstOrDefault(s => s.Name == name) ?? throw new RigException($"There's no screen called {name} now. Read the screens again.");

    /// The resolutions a screen offers, biggest first, each with its refresh rates, fastest first.
    internal static List<(int W, int H, List<int> Rates)> Modes(string gdi)
    {
        var all = new Dictionary<(int, int), SortedSet<int>>();
        var dm = Native.NewDevMode();
        for (int i = 0; Native.EnumDisplaySettings(gdi, i, ref dm) && i < 2000; i++)
        {
            if (dm.dmBitsPerPel != 0 && dm.dmBitsPerPel < 24) continue;
            if (!all.TryGetValue((dm.dmPelsWidth, dm.dmPelsHeight), out var rates)) all[(dm.dmPelsWidth, dm.dmPelsHeight)] = rates = [];
            if (dm.dmDisplayFrequency > 1) rates.Add(dm.dmDisplayFrequency);
        }
        return all.Where(kv => kv.Value.Count > 0).Select(kv => (kv.Key.Item1, kv.Key.Item2, kv.Value.Reverse().ToList()))
            .OrderByDescending(m => m.Item1 * m.Item2).ThenByDescending(m => m.Item1).Take(40).ToList();
    }

    /// The scale now, the ones Windows offers and the one it recommends, or nulls when Windows doesn't say.
    internal static (int? Now, List<int> Offered, int? Recommended) Scale(Path p)
    {
        var get = new DPI_GET { header = Header<DPI_GET>(GET_DPI_SCALE, p.SrcAdapter, p.SrcId) };
        if (DisplayConfigGetDeviceInfo(ref get) != 0) return (null, [], null);
        int rec = Math.Abs(get.minScaleRel);
        if (rec >= Scales.Length) return (null, [], null);
        int cur = rec + get.curScaleRel, max = Math.Min(Scales.Length - 1, rec + get.maxScaleRel);
        var offered = Scales.Take(max + 1).ToList();
        return (cur >= 0 && cur < Scales.Length ? Scales[cur] : null, offered, Scales[rec]);
    }

    /// What goes down the cable now: the color format (DISPLAYCONFIG_COLOR_ENCODING), bits for each color, and on Windows 11
    /// 24H2 whether it matches apps' colors to the panel by itself. Nulls where Windows doesn't say.
    internal static (uint? Encoding, uint? Bits, bool? AutoColor) Color(Path p)
    {
        var two = new COLOR_INFO_2 { header = Header<COLOR_INFO_2>(GET_ADVANCED_COLOR_INFO_2, p.TgtAdapter, p.TgtId) };
        if (DisplayConfigGetDeviceInfo(ref two) == 0) return (two.colorEncoding, two.bitsPerColorChannel, (two.value & 0x40) != 0 ? (two.value & 0x80) != 0 : null);
        var one = new COLOR_INFO { header = Header<COLOR_INFO>(GET_ADVANCED_COLOR_INFO, p.TgtAdapter, p.TgtId) };
        return DisplayConfigGetDeviceInfo(ref one) == 0 ? (one.colorEncoding, one.bitsPerColorChannel, null) : (null, null, null);
    }

    /// How bright plain white is while HDR is on, in nits: Windows' SDR brightness slider, where 1000 is 80 nits.
    internal static double? White(Path p)
    {
        var level = new STATE_SET { header = Header<STATE_SET>(GET_SDR_WHITE_LEVEL, p.TgtAdapter, p.TgtId) };
        return DisplayConfigGetDeviceInfo(ref level) == 0 && level.value is >= 1000 and < 20_000 ? Math.Round(level.value * 80 / 1000.0) : null;
    }

    /// "on" or "off" for a screen that can show HDR, else null; `newer` says Windows 11 24H2's own HDR answer was given.
    internal static (string? Hdr, bool Newer) Hdr(Path p)
    {
        var two = new COLOR_INFO_2 { header = Header<COLOR_INFO_2>(GET_ADVANCED_COLOR_INFO_2, p.TgtAdapter, p.TgtId) };
        if (DisplayConfigGetDeviceInfo(ref two) == 0) return ((two.value & 0x10) != 0 ? ((two.value & 0x20) != 0 ? "on" : "off") : null, true);
        var one = new COLOR_INFO { header = Header<COLOR_INFO>(GET_ADVANCED_COLOR_INFO, p.TgtAdapter, p.TgtId) };
        return (DisplayConfigGetDeviceInfo(ref one) == 0 && (one.value & 1) != 0 ? ((one.value & 2) != 0 ? "on" : "off") : null, false);
    }

    /// The worker's read: every active screen. It changes nothing.
    public static JsonObject Read()
    {
        var paths = Paths();
        var list = new JsonArray();
        foreach (var s in All())
        {
            var o = new JsonObject { ["name"] = s.Name, ["x"] = s.X, ["y"] = s.Y, ["width"] = s.Width, ["height"] = s.Height, ["hz"] = s.Hz, ["primary"] = s.Primary };
            if (paths.TryGetValue(s.Gdi, out var p))
            {
                if (p.Internal) o["internal"] = true;
                var (now, offered, rec) = Scale(p);
                if (now is int n) o["scale"] = n;
                if (rec is int r) o["recommended"] = r;
                o["scales"] = new JsonArray(offered.Select(x => (JsonNode)x).ToArray());
                if (Hdr(p).Hdr is string h) o["hdr"] = h;
            }
            o["modes"] = new JsonArray(Modes(s.Gdi).Select(m => (JsonNode)new JsonObject { ["width"] = m.W, ["height"] = m.H, ["rates"] = new JsonArray(m.Rates.Select(x => (JsonNode)x).ToArray()) }).ToArray());
            list.Add(o);
        }
        return new JsonObject { ["screens"] = list };
    }

    // ----- Changes -----

    static Path PathOf(Now s) => Paths().TryGetValue(s.Gdi, out var p) ? p : throw new RigException($"Windows didn't say how to reach {s.Name}'s settings.");

    public static int ScaleNow(Now s) => Scale(PathOf(s)).Now ?? throw new RigException($"Windows doesn't say what scale {s.Name} uses.");

    public static void SetScale(Now s, int percent)
    {
        var p = PathOf(s);
        var (_, offered, rec) = Scale(p);
        if (rec is not int r || !offered.Contains(percent)) throw new RigException($"{s.Name} doesn't offer {percent}%. Nothing changed.");
        var set = new DPI_SET { header = Header<DPI_SET>(SET_DPI_SCALE, p.SrcAdapter, p.SrcId), scaleRel = Array.IndexOf(Scales, percent) - Array.IndexOf(Scales, r) };
        if (DisplayConfigSetDeviceInfo(ref set) != 0) throw new RigException($"Windows didn't set {s.Name} to {percent}%.");
    }

    public static string? HdrNow(Now s) => Hdr(PathOf(s)).Hdr;

    public static void SetHdr(Now s, bool on)
    {
        var p = PathOf(s);
        var (hdr, newer) = Hdr(p);
        if (hdr == null) throw new RigException($"{s.Name} can't show HDR. Nothing changed.");
        var set = new STATE_SET { header = Header<STATE_SET>(newer ? SET_HDR_STATE : SET_ADVANCED_COLOR_STATE, p.TgtAdapter, p.TgtId), value = on ? 1u : 0u };
        int got = DisplayConfigSetDeviceInfo(ref set);
        // Windows 11 24H2 still takes the older call where its own isn't there yet.
        if (got != 0 && newer)
        {
            set.header = Header<STATE_SET>(SET_ADVANCED_COLOR_STATE, p.TgtAdapter, p.TgtId);
            got = DisplayConfigSetDeviceInfo(ref set);
        }
        if (got != 0) throw new RigException($"Windows didn't turn HDR {(on ? "on" : "off")} on {s.Name}.");
    }

    public static void SetMode(Now s, int width, int height, int hz)
    {
        if (!Modes(s.Gdi).Any(m => m.W == width && m.H == height && m.Rates.Contains(hz))) throw new RigException($"{s.Name} doesn't offer {width} × {height} at {hz} Hz. Nothing changed.");
        var dm = Native.NewDevMode();
        if (!Native.EnumDisplaySettings(s.Gdi, Native.ENUM_CURRENT_SETTINGS, ref dm)) throw new RigException($"Couldn't read {s.Name}'s settings.");
        dm.dmPelsWidth = width; dm.dmPelsHeight = height; dm.dmDisplayFrequency = hz;
        dm.dmFields = Native.DM_PELSWIDTH | Native.DM_PELSHEIGHT | Native.DM_DISPLAYFREQUENCY;
        if (Native.ChangeDisplaySettingsEx(s.Gdi, ref dm, IntPtr.Zero, Native.CDS_TEST, IntPtr.Zero) != Native.DISP_CHANGE_SUCCESSFUL) throw new RigException($"{s.Name} said no to {width} × {height} at {hz} Hz. Nothing changed.");
        if (Native.ChangeDisplaySettingsEx(s.Gdi, ref dm, IntPtr.Zero, Native.CDS_UPDATEREGISTRY, IntPtr.Zero) != Native.DISP_CHANGE_SUCCESSFUL) throw new RigException($"Windows didn't switch {s.Name} to {width} × {height} at {hz} Hz.");
    }

    /// Moves every screen at once: each to its new top-left, the main one to 0,0, then Windows applies them together.
    public static void SetPlaces(IReadOnlyDictionary<string, (int X, int Y)> at, string main)
    {
        var all = All();
        if (!at.TryGetValue(main, out var m) || m.X != 0 || m.Y != 0) throw new RigException("The main screen has to sit at the top-left of the desktop. Nothing changed.");
        foreach (var s in all)
        {
            if (!at.TryGetValue(s.Name, out var to)) continue;
            var dm = Native.NewDevMode();
            if (!Native.EnumDisplaySettings(s.Gdi, Native.ENUM_CURRENT_SETTINGS, ref dm)) throw new RigException($"Couldn't read {s.Name}'s settings.");
            dm.dmPositionX = to.X; dm.dmPositionY = to.Y;
            dm.dmFields = DM_POSITION;
            int flags = Native.CDS_UPDATEREGISTRY | CDS_NORESET | (s.Name == main ? CDS_SET_PRIMARY : 0);
            if (Native.ChangeDisplaySettingsEx(s.Gdi, ref dm, IntPtr.Zero, flags, IntPtr.Zero) != Native.DISP_CHANGE_SUCCESSFUL) throw new RigException($"Windows didn't take {s.Name}'s new place.");
        }
        if (ChangeDisplaySettingsEx(null, IntPtr.Zero, IntPtr.Zero, 0, IntPtr.Zero) != Native.DISP_CHANGE_SUCCESSFUL) throw new RigException("Windows didn't apply the screens' new places.");
    }

    public static readonly string[] Sides = ["left", "right", "above", "below"];

    /// Where screen a sits against b: "left", "right", "above", "below", or "apart" when they don't meet on a side. screens.ts sideOf gives the same.
    public static string SideOf(Now a, Now b)
    {
        bool overlapY = a.Y < b.Y + b.Height && b.Y < a.Y + a.Height, overlapX = a.X < b.X + b.Width && b.X < a.X + a.Width;
        if (overlapY && a.X + a.Width == b.X) return "left";
        if (overlapY && a.X == b.X + b.Width) return "right";
        if (overlapX && a.Y + a.Height == b.Y) return "above";
        if (overlapX && a.Y == b.Y + b.Height) return "below";
        return "apart";
    }

    public static string SideWords(string side) => side switch { "left" => "left of", "right" => "right of", "above" => "above", "below" => "below", _ => "apart from" };

    /// Every screen's top-left once `name` sits on `side` of `beside`, shifted so the main screen stays at 0,0. screens.ts withDisplayChange gives the same.
    public static Dictionary<string, (int X, int Y)> Placed(List<Now> all, string name, string beside, string side)
    {
        var s = all.First(x => x.Name == name);
        var b = all.FirstOrDefault(x => x.Name == beside) ?? throw new RigException($"There's no screen called {beside} now.");
        (int x, int y) = side switch { "left" => (b.X - s.Width, b.Y), "right" => (b.X + b.Width, b.Y), "above" => (b.X, b.Y - s.Height), _ => (b.X, b.Y + b.Height) };
        var at = all.ToDictionary(d => d.Name, d => d.Name == name ? (X: x, Y: y) : (X: d.X, Y: d.Y));
        foreach (var d in all.Where(d => d.Name != name && d.Name != beside))
            if (x < d.X + d.Width && d.X < x + s.Width && y < d.Y + d.Height && d.Y < y + s.Height) throw new RigException($"It would lie over {d.Name}. Move {d.Name} first. Nothing changed.");
        var main = all.FirstOrDefault(d => d.Primary) ?? all[0];
        var (mx, my) = at[main.Name];
        return at.ToDictionary(kv => kv.Key, kv => (X: kv.Value.X - mx, Y: kv.Value.Y - my));
    }
}

/// The native op `display`: one screen's resolution, scale, HDR, whether it's the main one, or where it sits.
sealed class DisplayStep : INativeStep
{
    public const string OpName = "display";
    public string Name => OpName;

    static readonly Regex ScreenName = new(@"^[^\x00-\x1f]{1,80}\z");
    const string Why = "A screen setting Windows' own Settings changes. Rig notes how it was and puts it back exactly, and goes back by itself after 15 seconds unless you choose Keep.";

    static int Whole(JsonNode? n, int min, int max, string what)
    {
        if (n is JsonValue v && v.TryGetValue(out int i) && i >= min && i <= max) return i;
        throw new RigException($"{what} must be a whole number from {min} to {max}.");
    }

    static string Text(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s.Trim() : "";

    public NativeCheck Check(JsonObject op)
    {
        string screen = Text(op["screen"]);
        if (!ScreenName.IsMatch(screen)) throw new RigException("screen must be a screen's name as Rig lists it.");
        var kept = new JsonObject { ["name"] = OpName, ["screen"] = screen };
        switch (Text(op["set"]))
        {
            case "mode":
                kept["set"] = "mode";
                kept["width"] = Whole(op["width"], 640, 16384, "width");
                kept["height"] = Whole(op["height"], 480, 16384, "height");
                kept["hz"] = Whole(op["hz"], 24, 1000, "hz");
                break;
            case "scale":
                int scale = op["scale"] is JsonValue sv && sv.TryGetValue(out int si) ? si : 0;
                if (!Screens.Scales.Contains(scale)) throw new RigException($"scale must be one of {string.Join(", ", Screens.Scales)}.");
                kept["set"] = "scale";
                kept["scale"] = scale;
                break;
            case "hdr":
                string hdr = Text(op["hdr"]);
                if (hdr is not ("on" or "off")) throw new RigException("hdr must be on or off.");
                kept["set"] = "hdr";
                kept["hdr"] = hdr;
                break;
            case "main":
                kept["set"] = "main";
                break;
            case "place":
                string beside = Text(op["beside"]), side = Text(op["side"]);
                if (!ScreenName.IsMatch(beside) || beside == screen) throw new RigException("beside must be another screen's name as Rig lists it.");
                if (!Screens.Sides.Contains(side)) throw new RigException("side must be left, right, above or below.");
                kept["set"] = "place";
                kept["beside"] = beside;
                kept["side"] = side;
                break;
            default:
                throw new RigException("set must be mode, scale, hdr, main or place.");
        }
        return new NativeCheck(kept, 1, [Why], []);
    }

    static string S(JsonObject op, string key) => op[key]!.GetValue<string>();
    static int I(JsonObject op, string key) => op[key]!.GetValue<int>();

    public string Preview(JsonObject op)
    {
        var s = Screens.Find(S(op, "screen"));
        return S(op, "set") switch
        {
            "mode" => $"{s.Width}x{s.Height}@{s.Hz}",
            "scale" => $"{Screens.ScaleNow(s)}%",
            "hdr" => Screens.HdrNow(s) is string h ? $"HDR {h}" : throw new RigException($"{s.Name} can't show HDR."),
            "main" => $"Main: {(Screens.All().FirstOrDefault(d => d.Primary) ?? s).Name}",
            _ => $"{Screens.SideWords(Screens.SideOf(s, Screens.Find(S(op, "beside"))))} {S(op, "beside")}",
        };
    }

    static JsonObject Places(List<Screens.Now> all) =>
        new() { ["main"] = (all.FirstOrDefault(d => d.Primary) ?? all[0]).Name, ["at"] = new JsonArray(all.Select(d => (JsonNode)new JsonObject { ["name"] = d.Name, ["x"] = d.X, ["y"] = d.Y }).ToArray()) };

    public JsonObject Apply(JsonObject op)
    {
        var s = Screens.Find(S(op, "screen"));
        switch (S(op, "set"))
        {
            case "mode":
                Screens.SetMode(s, I(op, "width"), I(op, "height"), I(op, "hz"));
                return new JsonObject { ["width"] = s.Width, ["height"] = s.Height, ["hz"] = s.Hz };
            case "scale":
                int was = Screens.ScaleNow(s);
                Screens.SetScale(s, I(op, "scale"));
                return new JsonObject { ["scale"] = was };
            case "hdr":
                string hdr = Screens.HdrNow(s) ?? throw new RigException($"{s.Name} can't show HDR. Nothing changed.");
                Screens.SetHdr(s, S(op, "hdr") == "on");
                return new JsonObject { ["hdr"] = hdr };
            case "main":
            {
                var all = Screens.All();
                if (s.Primary) throw new RigException($"{s.Name} is already the main screen. Nothing changed.");
                var back = Places(all);
                Screens.SetPlaces(all.ToDictionary(d => d.Name, d => (d.X - s.X, d.Y - s.Y)), s.Name);
                return back;
            }
            default:
            {
                var all = Screens.All();
                var back = Places(all);
                Screens.SetPlaces(Screens.Placed(all, s.Name, S(op, "beside"), S(op, "side")), back["main"]!.GetValue<string>());
                return back;
            }
        }
    }

    public string? Verify(JsonObject op)
    {
        string now = Preview(op);
        string want = S(op, "set") switch
        {
            "mode" => $"{I(op, "width")}x{I(op, "height")}@{I(op, "hz")}",
            "scale" => $"{I(op, "scale")}%",
            "hdr" => $"HDR {S(op, "hdr")}",
            "main" => $"Main: {S(op, "screen")}",
            _ => $"{Screens.SideWords(S(op, "side"))} {S(op, "beside")}",
        };
        return now == want ? null : $"Windows reads it as {now}.";
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        var s = Screens.Find(S(op, "screen"));
        switch (S(op, "set"))
        {
            case "mode": Screens.SetMode(s, I(back, "width"), I(back, "height"), I(back, "hz")); break;
            case "scale": Screens.SetScale(s, I(back, "scale")); break;
            case "hdr": Screens.SetHdr(s, S(back, "hdr") == "on"); break;
            default:
                var at = (back["at"] as JsonArray ?? []).OfType<JsonObject>().ToDictionary(o => S(o, "name"), o => (I(o, "x"), I(o, "y")));
                Screens.SetPlaces(at, S(back, "main"));
                break;
        }
    }

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new DisplayStep();
        try
        {
            var kept = step.Check(new JsonObject { ["name"] = OpName, ["screen"] = "LG 27GP850", ["set"] = "mode", ["width"] = 2560, ["height"] = 1440, ["hz"] = 165, ["script"] = "x" });
            if (kept.Op.Count != 6 || kept.Op["script"] != null || kept.Tier != 1 || kept.Touches.Count != 0) problems.Add("display's check kept more than the screen and mode, or isn't tier 1");
            if (step.Check(new JsonObject { ["name"] = OpName, ["screen"] = "A", ["set"] = "place", ["beside"] = "B", ["side"] = "left" }).Op.Count != 5) problems.Add("display's place check dropped a field");
            foreach (var bad in new JsonObject[]
            {
                new() { ["name"] = OpName, ["screen"] = "A", ["set"] = "scale", ["scale"] = 130 },
                new() { ["name"] = OpName, ["screen"] = "A", ["set"] = "hdr", ["hdr"] = "auto" },
                new() { ["name"] = OpName, ["screen"] = "A", ["set"] = "place", ["beside"] = "A", ["side"] = "left" },
                new() { ["name"] = OpName, ["screen"] = "A", ["set"] = "mode", ["width"] = 2560, ["height"] = 1440, ["hz"] = 5000 },
                new() { ["name"] = OpName, ["screen"] = "", ["set"] = "main" },
                new() { ["name"] = OpName, ["screen"] = "A", ["set"] = "rotate" },
            })
            {
                try { step.Check(bad); problems.Add($"display took {bad.ToJsonString()}"); } catch (RigException) { }
            }
            // The runner may have no screen at all; with one, the read and a preview answer without changing anything.
            var read = Screens.Read();
            var screens = read["screens"] as JsonArray ?? [];
            foreach (var s in screens.OfType<JsonObject>())
            {
                if (s["width"]?.GetValue<int>() is not > 0) problems.Add("the screens read gave a screen with no width");
                string name = s["name"]!.GetValue<string>();
                string mode = step.Preview(new JsonObject { ["name"] = OpName, ["screen"] = name, ["set"] = "mode", ["width"] = 1, ["height"] = 1, ["hz"] = 1 });
                if (!Regex.IsMatch(mode, @"^\d+x\d+@\d+\z")) problems.Add($"display read {name}'s mode as \"{mode}\"");
                string main = step.Preview(new JsonObject { ["name"] = OpName, ["screen"] = name, ["set"] = "main" });
                if (!main.StartsWith("Main: ", StringComparison.Ordinal)) problems.Add($"display read the main screen as \"{main}\"");
            }
            var a = new Screens.Now("A", "", 0, 0, 2560, 1440, 60, true);
            var b = new Screens.Now("B", "", 2560, 0, 1920, 1080, 60, false);
            if (Screens.SideOf(b, a) != "right" || Screens.SideOf(a, b) != "left") problems.Add("display's sides are wrong");
            var placed = Screens.Placed([a, b], "B", "A", "left");
            if (placed["B"] != (-1920, 0) || placed["A"] != (0, 0)) problems.Add("display placed a screen in the wrong spot");
        }
        catch (Exception e) { problems.Add($"display self-test hit a problem: {e.Message}"); }
        return problems;
    }
}
