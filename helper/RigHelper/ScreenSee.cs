// Looking at windows for computer use: screen.windows, screen.shot, screen.tree
// and screen.open. Acting is ScreenAct.cs.
//
//   windows  the visible top-level windows: each one's program, signer and
//            Rig's name for it (rules/apps.json), and in Rig's words why Rig
//            won't look at it (`refused`) or won't act in it (`actRefused`).
//   shot     a picture of one window only, taken by its handle (PrintWindow),
//            never of the screen, so what another window shows never leaves
//            the PC. It starts at the window's visible frame, as the spots
//            screen.classify takes do, and is scaled down to fit 1280x800.
//   tree     the window's controls in UI Automation's control view, each with
//            an id under a tree id that runs out. The helper keeps where each
//            control sits (its runtime id and the ids of the controls above
//            it), so screen.classify can name a control by tree id and node,
//            and the worker finds it along that path instead of walking the
//            whole window again.
//   open     opens an app from rules/apps.json the way Rig knows how and
//            answers its window. Never a path from the model.
//
// The worker, as the person, reads the window. The helper reads the window's
// program itself and holds it to the rules. A picture's pixels and a tree's
// words are data from outside: the worker hands the helper raw pixels, which
// the helper encodes, and every word is held to Rig's plain line again here.

using System.Collections.Concurrent;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

/// rules/apps.json: the common apps Rig knows, how to open each, and how to recognise its window.
public static class KnownApps
{
    public sealed class Page
    {
        public string Id { get; set; } = ""; public string Name { get; set; } = "";
        public JsonNode? Open { get; set; }
        public string[] Titles { get; set; } = [];
    }
    public sealed class App
    {
        public string Id { get; set; } = ""; public string Name { get; set; } = "";
        public JsonNode? Open { get; set; }
        public string Image { get; set; } = "";
        public string[] Families { get; set; } = []; public string[] Signers { get; set; } = []; public string[] Titles { get; set; } = [];
        public string Use { get; set; } = "";
        public Page[] Pages { get; set; } = [];
    }
    sealed class Set { public App[] Apps { get; set; } = []; }

    public static readonly IReadOnlyList<App> Apps = JsonNode.Parse(CommandCheck.Resource("Rig.Rules.apps.json")).Deserialize<Set>(new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!.Apps;

    static string Fold(string s) => s.Trim().ToLowerInvariant();

    /// The entry and page a name means: an entry's id or name, or a page as `<id>/<page id>` or `<name> > <page name>`.
    public static (App App, Page? Page)? Find(string? asked)
    {
        if (asked == null || asked.Length > 120) return null;
        string a = Fold(asked);
        foreach (var app in Apps)
        {
            if (Fold(app.Id) == a || Fold(app.Name) == a) return (app, null);
            foreach (var page in app.Pages)
                if ($"{Fold(app.Id)}/{Fold(page.Id)}" == a || $"{Fold(app.Name)} > {Fold(page.Name)}" == a) return (app, page);
        }
        return null;
    }

    /// Whether a window's program is this entry's: its file name, and its package or its signer.
    public static bool Fits(App app, string image, string? signer, string? family)
    {
        string file = Path.GetFileName(image).ToLowerInvariant();
        if (app.Image.Length > 0 && app.Image != file) return false;
        if (!string.IsNullOrEmpty(family) && app.Families.Contains(family.ToLowerInvariant())) return true;
        return app.Image.Length > 0 && signer != null && app.Signers.Contains(signer);
    }

    /// Rig's name for a window, from the first entry it fits: the tools that share one program by their window's title.
    public static string? Name(string image, string? signer, string? family, string title)
    {
        string t = Fold(title);
        foreach (var app in Apps.OrderByDescending(a => a.Titles.Length > 0 || a.Pages.Any(p => p.Titles.Length > 0)))
        {
            if (!Fits(app, image, signer, family)) continue;
            if (app.Pages.FirstOrDefault(p => p.Titles.Any(x => Fold(x) == t)) is Page page) return $"{app.Name} > {page.Name}";
            if (app.Titles.Length == 0 || app.Titles.Any(x => Fold(x) == t)) return app.Name;
        }
        return null;
    }

    /// One way to open an app, as the worker is handed it: a program or a shell name, its arguments, and for a Store app
    /// its package, which must be installed.
    public sealed record Launch(string File, string Args, string Package);

    static readonly Regex Uri = new(@"^ms-settings:[a-z0-9-]{0,60}\z"), Msc = new(@"^[a-z0-9]{1,40}\.msc\z"), ControlName = new(@"^Microsoft\.[A-Za-z]{1,60}\z"),
        Exe = new(@"^%(windir|system|programfiles)%((\\[^\\%*?""<>|/:]{1,100}){1,8})\z"), Aumid = new(@"^([A-Za-z0-9.-]{1,80})_([a-z0-9]{13})![A-Za-z0-9.]{1,60}\z");

    /// Whether one way to open an app is written as Rig takes it, whether or not this PC has it.
    internal static bool Shaped(JsonNode? way, App app)
    {
        if (way is not JsonObject o || o.Count != 1 || o.First().Value is not JsonValue v || !v.TryGetValue(out string? value)) return false;
        return o.First().Key switch
        {
            "uri" => Uri.IsMatch(value),
            "msc" => Msc.IsMatch(value),
            "control" => ControlName.IsMatch(value),
            "exe" => Exe.IsMatch(value) && !value.Contains(@"\..") && value.EndsWith(".exe", StringComparison.OrdinalIgnoreCase),
            "aumid" => Aumid.Match(value) is { Success: true } id && app.Families.Contains($"{id.Groups[1].Value}_{id.Groups[2].Value}".ToLowerInvariant()),
            _ => false,
        };
    }

    /// Every way to open an entry or page, as written.
    internal static List<JsonNode?> Ways(App app, Page? page) => (page?.Open ?? app.Open) is JsonArray list ? list.ToList() : [page?.Open ?? app.Open];

    /// The ways to open an entry or page that this PC has, in order, or why there is none.
    public static List<Launch> Launches(App app, Page? page, out string? why)
    {
        why = null;
        var found = new List<Launch>();
        string sys = Environment.SystemDirectory, win = Environment.GetFolderPath(Environment.SpecialFolder.Windows), pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        foreach (var way in Ways(app, page))
        {
            if (!Shaped(way, app) || way is not JsonObject o) continue;
            string key = o.First().Key, value = o.First().Value is JsonValue v && v.TryGetValue(out string? s) ? s : "";
            switch (key)
            {
                case "uri" when Uri.IsMatch(value):
                    found.Add(new Launch(value, "", ""));
                    break;
                case "msc" when Msc.IsMatch(value) && File.Exists(Path.Combine(sys, value)):
                    found.Add(new Launch(Path.Combine(sys, "mmc.exe"), $"\"{Path.Combine(sys, value)}\"", ""));
                    break;
                case "control" when ControlName.IsMatch(value):
                    found.Add(new Launch(Path.Combine(sys, "control.exe"), $"/name {value}", ""));
                    break;
                case "exe" when Exe.Match(value) is { Success: true } exe && !value.Contains(@"\..") && value.EndsWith(".exe", StringComparison.OrdinalIgnoreCase):
                {
                    string where = exe.Groups[1].Value, path = (where switch { "windir" => win, "system" => sys, _ => pf }) + exe.Groups[2].Value;
                    if (!File.Exists(path)) { why ??= "missing"; break; }
                    // A program in Program Files is opened only when its maker signed it; Windows' own folder takes only admins' writes.
                    if (where == "programfiles" && !(Signature.Signer(path) is string signer && app.Signers.Contains(signer))) { why = "not-maker"; break; }
                    found.Add(new Launch(path, "", ""));
                    break;
                }
                case "aumid" when Aumid.Match(value) is { Success: true } id && app.Families.Contains($"{id.Groups[1].Value}_{id.Groups[2].Value}".ToLowerInvariant()):
                    found.Add(new Launch(@"shell:AppsFolder\" + value, "", $"{id.Groups[1].Value}_{id.Groups[2].Value}"));
                    break;
            }
        }
        if (found.Count == 0) why ??= "missing";
        return found;
    }
}

/// screen.windows, screen.shot, screen.tree and screen.open in the helper, and the trees it keeps.
public static class ScreenSee
{
    public const int MaxFile = 16 << 20, MaxWindows = 80, BoxWidth = 1280, BoxHeight = 800, MaxEdge = 2576, MaxTokens = 4784;
    public const int MaxTreeNodes = 400, DefaultDepth = 12, FindDepth = 3, MaxDepthAsked = 24, TreeSeconds = 300, MaxTrees = 16;

    /// Has a worker with the person's sign-in do one part, and answers what it said and the file it wrote, if any.
    public delegate (NativeWorker.Answer Said, byte[]? File) Ask(string verb, JsonObject op);

    static string W(string which) => ScreenRules.Words(which);
    static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s : null;
    static JsonObject No(string words) => new() { ["refused"] = words };
    static string Stamp(long ms) => DateTimeOffset.FromUnixTimeMilliseconds(ms).ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
    static readonly Regex Runtime = new(@"^-?\d{1,10}(\.-?\d{1,10}){0,31}\z"), NodeId = new(@"^n\d{1,5}\z");

    /// The window a request names, as the helper's own number for it.
    static long? Hwnd(JsonNode? n) => ScreenAction.Number(n) is double d && d == Math.Floor(d) && d > 0 && d < 1e15 ? (long)d : null;

    // ----- Who signed a program, read once per file version -----

    static readonly ConcurrentDictionary<string, (long Length, long Written, string? Signer)> Signers = new();

    static string? SignerOf(string image)
    {
        try
        {
            var info = new FileInfo(image);
            long length = info.Length, written = info.LastWriteTimeUtc.Ticks;
            if (Signers.TryGetValue(image, out var kept) && kept.Length == length && kept.Written == written) return kept.Signer;
            string? signer = Signature.Signer(image);
            if (Signers.Count > 256) Signers.Clear();
            Signers[image] = (length, written, signer);
            return signer;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }

    // ----- What the helper reads of a window -----

    /// A window as the AI is told of it. `integrity` is the worker's own, for windows that have more rights than the person.
    public sealed record Facts(JsonObject Reply, int Pid, long Started, string? Image, string? LookRefused, string? ActRefused);

    internal static Facts Read(long hwnd, string title, bool selfTest, int? appPid, int integrity)
    {
        IntPtr top = (IntPtr)hwnd;
        var reply = new JsonObject { ["window"] = hwnd.ToString(CultureInfo.InvariantCulture), ["title"] = ScreenRules.Plain(title, 120), ["image"] = "", ["signer"] = null };
        if (!Win.IsWindow(top) || Win.Root(top) != top) return Done(reply, 0, 0, null, W("act-gone"), null);
        int frame = Win.Pid(top), pid = Win.Content(top).Pid;
        long started = Native.ProcessStarted(pid);
        if (Native.ProcessImage(pid) is not string image || started == 0) return Done(reply, pid, 0, null, W("act-gone"), null);
        string? family = Native.PackageFamily(pid), signer = SignerOf(image);
        reply["image"] = image;
        reply["signer"] = signer;
        if (KnownApps.Name(image, signer, family, title) is string known) reply["known"] = known;
        bool own = new[] { pid, frame }.Any(p => p == Environment.ProcessId || p == appPid);
        string? look = own && !selfTest ? W("act-self")
            : ScreenRules.LookRefused(image) is string no && !(selfTest && own) ? no
            : ScreenWalk.TooHigh(Native.ProcessIntegrity(pid), integrity) || ScreenWalk.TooHigh(Native.ProcessIntegrity(frame), integrity) ? W("look-high")
            : null;
        string? act = look;
        if (act == null)
        {
            try
            {
                var app = ScreenRules.ForWindow(image, family, selfTest && own);
                if (app.Listed && !ScreenRules.Trusted(app, image, signer, family)) act = W("not-maker");
            }
            catch (RigException e) { act = e.Message; }
        }
        return Done(reply, pid, started, image, look, act);
    }

    static Facts Done(JsonObject reply, int pid, long started, string? image, string? look, string? act)
    {
        // A window Rig won't look at keeps its title to itself too: the title is the app's own words.
        if (look != null) (reply["refused"], reply["title"]) = (look, "");
        else if (act != null) reply["actRefused"] = act;
        return new Facts(reply, pid, started, image, look, act);
    }

    /// Whether the worker's word on the window it looked at agrees with what the helper read of it.
    static bool Agrees(JsonObject? seen, long hwnd, Facts f) =>
        seen != null && seen["hwnd"]?.ToString() == hwnd.ToString(CultureInfo.InvariantCulture) && seen["pid"]?.ToString() == f.Pid.ToString(CultureInfo.InvariantCulture)
        && seen["started"]?.ToString() == f.Started.ToString(CultureInfo.InvariantCulture) && string.Equals(seen["image"]?.ToString(), f.Image, StringComparison.OrdinalIgnoreCase);

    // ----- screen.windows -----

    public static JsonObject Windows(JsonNode? p, bool selfTest, int? appPid, Ask ask)
    {
        if (p is JsonObject o && o.Count > 0) return No(W("act-shape"));
        var (said, _) = ask("windows", new JsonObject { ["name"] = ScreenStep.OpName });
        if (!said.Ok) return No(ScreenRules.Plain(said.Error, 300));
        var list = new JsonArray();
        var seen = new HashSet<long>();
        foreach (var w in (said.Result["windows"] as JsonArray ?? []).Take(MaxWindows))
        {
            if (Hwnd(w?["hwnd"]) is not long hwnd || !seen.Add(hwnd)) continue;
            var f = Read(hwnd, Str(w!["title"]) ?? "", selfTest, appPid, said.Integrity);
            if (f.Image != null) list.Add(f.Reply);
        }
        return new JsonObject { ["windows"] = list };
    }

    // ----- screen.shot -----

    /// The scale that fits a window's visible frame in the box, and the picture's size at it: never larger than the
    /// window, at most MaxEdge on its long edge and at most MaxTokens as Anthropic counts a picture. The size is
    /// rounded down, so the middle of the last picture pixel still stands for a pixel inside the window.
    public static (double Scale, int Width, int Height) Fit(int w, int h, int boxW = BoxWidth, int boxH = BoxHeight)
    {
        double scale = Math.Min(1, Math.Min((double)boxW / w, (double)boxH / h));
        while (true)
        {
            int pw = Math.Max(1, (int)Math.Floor(w * scale + 1e-9)), ph = Math.Max(1, (int)Math.Floor(h * scale + 1e-9));
            if (Math.Max(pw, ph) <= MaxEdge && Tokens(pw, ph) <= MaxTokens) return (scale, pw, ph);
            scale *= 0.98;
        }
    }

    public static int Tokens(int w, int h) => (int)(Math.Ceiling(w / 28.0) * Math.Ceiling(h / 28.0));

    public static JsonObject Shot(JsonNode? p, bool selfTest, int? appPid, Ask ask)
    {
        // `fit` is the self-test's way to ask for a smaller box, and nothing else's.
        if (p is not JsonObject o || o.Any(kv => kv.Key is not ("window" or "fit")) || Hwnd(o["window"]) is not long hwnd || (o.ContainsKey("fit") && !selfTest)) return No(W("act-shape"));
        var fit = o["fit"] as JsonArray;
        if (fit != null && (fit.Count != 2 || fit.Any(x => ScreenAction.Number(x) is not (>= 16 and <= BoxWidth)))) return No(W("act-shape"));
        var before = Read(hwnd, "", selfTest, appPid, int.MaxValue);
        if (before.LookRefused != null) return No(before.LookRefused);
        var (said, file) = ask("shot", new JsonObject { ["name"] = ScreenStep.OpName, ["window"] = hwnd, ["fit"] = fit?.DeepClone() });
        if (!said.Ok) return No(ScreenRules.Plain(said.Error, 300));
        var f = Read(hwnd, "", selfTest, appPid, said.Integrity);
        if (f.LookRefused != null) return No(f.LookRefused);
        if (said.Result["seen"] is not JsonObject seen || !Agrees(seen, hwnd, f)) return No(W("act-other-app"));
        int width = (int)Json.Num(seen["width"], 0), height = (int)Json.Num(seen["height"], 0);
        if (!double.TryParse(seen["scale"]?.ToString(), NumberStyles.Float, CultureInfo.InvariantCulture, out double scale) || seen["frame"]?.ToString()?.Split(',') is not { Length: 4 } frame
            || !frame.All(x => int.TryParse(x, out _)))
            return No(W("shot-failed"));
        int fw = int.Parse(frame[2]) - int.Parse(frame[0]), fh = int.Parse(frame[3]) - int.Parse(frame[1]);
        var want = fit == null ? Fit(fw, fh) : Fit(fw, fh, (int)Json.Num(fit[0], 0), (int)Json.Num(fit[1], 0));
        // The picture must be exactly what the frame and the box give, or its pixels wouldn't map to the window.
        if (fw <= 0 || fh <= 0 || want.Width != width || want.Height != height || Math.Abs(want.Scale - scale) > 1e-12 || file == null || file.Length != width * height * 3) return No(W("shot-failed"));
        if (said.Result["blank"]?.GetValueKind() == JsonValueKind.True) return No(W("shot-failed"));
        return new JsonObject
        {
            ["window"] = hwnd.ToString(CultureInfo.InvariantCulture), ["png"] = Convert.ToBase64String(Png(file, width, height)), ["width"] = width, ["height"] = height,
            ["scale"] = scale, ["clean"] = false,
        };
    }

    /// Shrinks the part of a 32-bit picture at (ox, oy), cw by ch, to pw by ph, each picture pixel the average of the
    /// window's pixels it covers. Answers red, green and blue bytes, row by row.
    public static byte[] Shrink(byte[] bgra, int stride, int ox, int oy, int cw, int ch, int pw, int ph)
    {
        var rgb = new byte[pw * ph * 3];
        if (pw == cw && ph == ch)
        {
            for (int y = 0; y < ph; y++)
                for (int x = 0; x < pw; x++)
                {
                    int s = (oy + y) * stride + (ox + x) * 4, d = (y * pw + x) * 3;
                    (rgb[d], rgb[d + 1], rgb[d + 2]) = (bgra[s + 2], bgra[s + 1], bgra[s]);
                }
            return rgb;
        }
        var (xs, xw) = Spans(cw, pw);
        var (ys, yw) = Spans(ch, ph);
        var across = new float[ch * pw * 3];
        for (int y = 0; y < ch; y++)
            for (int x = 0; x < pw; x++)
            {
                float r = 0, g = 0, b = 0;
                for (int k = 0; k < xw[x].Length; k++)
                {
                    int s = (oy + y) * stride + (ox + xs[x] + k) * 4;
                    float wgt = xw[x][k];
                    (r, g, b) = (r + bgra[s + 2] * wgt, g + bgra[s + 1] * wgt, b + bgra[s] * wgt);
                }
                int d = (y * pw + x) * 3;
                (across[d], across[d + 1], across[d + 2]) = (r, g, b);
            }
        for (int y = 0; y < ph; y++)
            for (int x = 0; x < pw; x++)
            {
                float r = 0, g = 0, b = 0;
                for (int k = 0; k < yw[y].Length; k++)
                {
                    int s = ((ys[y] + k) * pw + x) * 3;
                    float wgt = yw[y][k];
                    (r, g, b) = (r + across[s] * wgt, g + across[s + 1] * wgt, b + across[s + 2] * wgt);
                }
                int d = (y * pw + x) * 3;
                (rgb[d], rgb[d + 1], rgb[d + 2]) = ((byte)Math.Clamp(Math.Round(r), 0, 255), (byte)Math.Clamp(Math.Round(g), 0, 255), (byte)Math.Clamp(Math.Round(b), 0, 255));
            }
        return rgb;
    }

    /// For each of m picture pixels over n window pixels: the first window pixel it covers and how much of each it takes.
    static (int[] Start, float[][] Weights) Spans(int n, int m)
    {
        var start = new int[m];
        var weights = new float[m][];
        double step = (double)n / m;
        for (int i = 0; i < m; i++)
        {
            double a = i * step, b = Math.Min(n, (i + 1) * step);
            int j0 = (int)Math.Floor(a), j1 = Math.Min(n, (int)Math.Ceiling(b - 1e-9));
            if (j1 <= j0) j1 = Math.Min(n, j0 + 1);
            start[i] = j0;
            weights[i] = new float[j1 - j0];
            for (int j = j0; j < j1; j++) weights[i][j - j0] = (float)((Math.Min(b, j + 1) - Math.Max(a, j)) / (b - a));
        }
        return (start, weights);
    }

    static readonly uint[] Crcs = Enumerable.Range(0, 256).Select(n =>
    {
        uint c = (uint)n;
        for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xEDB88320u ^ (c >> 1) : c >> 1;
        return c;
    }).ToArray();

    static uint Crc(ReadOnlySpan<byte> data, uint crc = 0xFFFFFFFFu)
    {
        foreach (byte b in data) crc = Crcs[(crc ^ b) & 0xFF] ^ (crc >> 8);
        return crc;
    }

    /// A PNG of red, green and blue bytes: each row filtered by the pixel to its left, compressed with zlib.
    public static byte[] Png(byte[] rgb, int w, int h)
    {
        using var png = new MemoryStream();
        png.Write([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
        var head = new byte[13];
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(head, w);
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(head.AsSpan(4), h);
        (head[8], head[9]) = (8, 2);
        Chunk(png, "IHDR", head);
        using var packed = new MemoryStream();
        using (var z = new ZLibStream(packed, CompressionLevel.Fastest, leaveOpen: true))
        {
            var row = new byte[1 + w * 3];
            row[0] = 1;
            for (int y = 0; y < h; y++)
            {
                int at = y * w * 3;
                for (int i = 0; i < w * 3; i++) row[1 + i] = (byte)(rgb[at + i] - (i >= 3 ? rgb[at + i - 3] : 0));
                z.Write(row);
            }
        }
        Chunk(png, "IDAT", packed.ToArray());
        Chunk(png, "IEND", []);
        return png.ToArray();
    }

    static void Chunk(Stream s, string type, byte[] data)
    {
        var len = new byte[4];
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(len, data.Length);
        s.Write(len);
        byte[] name = Encoding.ASCII.GetBytes(type);
        s.Write(name);
        s.Write(data);
        var crc = new byte[4];
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(crc, Crc(data, Crc(name)) ^ 0xFFFFFFFFu);
        s.Write(crc);
    }

    // ----- screen.tree, and the trees the helper keeps -----

    /// Where one control of a tree sits: its runtime id, the top-level window its walk started at, and the runtime ids of
    /// the controls from there down to it, not counting it. Its type and name are kept too, since Windows can give a
    /// runtime id to another control once the first one goes.
    sealed record Place(string Rid, long Root, string[] Path, int Type, string Name);
    sealed record Kept(long Hwnd, int Pid, long Started, long Until, Dictionary<string, Place> Nodes);
    static readonly ConcurrentDictionary<string, Kept> Trees = new();
    internal static int TreesKept => Trees.Count;

    static readonly string[] Verbs = ScreenAction.Verbs;

    public static JsonObject Tree(JsonNode? p, bool selfTest, int? appPid, Ask ask)
    {
        if (p is not JsonObject o || o.Any(kv => kv.Key is not ("window" or "depth" or "find")) || Hwnd(o["window"]) is not long hwnd) return No(W("act-shape"));
        int depth = DefaultDepth;
        string? find = null;
        if (o.ContainsKey("find"))
        {
            find = Str(o["find"])?.Trim();
            if (find == null || !ScreenAction.Typable(find, 80)) return No(W("act-shape"));
            depth = FindDepth;
        }
        if (o.ContainsKey("depth"))
        {
            if (ScreenAction.Number(o["depth"]) is not double d || d != Math.Floor(d) || d < 1 || d > MaxDepthAsked) return No(W("act-shape"));
            depth = (int)d;
        }
        var before = Read(hwnd, "", selfTest, appPid, int.MaxValue);
        if (before.LookRefused != null) return No(before.LookRefused);
        var (said, file) = ask("tree", new JsonObject { ["name"] = ScreenStep.OpName, ["window"] = hwnd, ["depth"] = depth, ["find"] = find, ["most"] = MaxTreeNodes });
        if (!said.Ok) return No(ScreenRules.Plain(said.Error, 300));
        var f = Read(hwnd, "", selfTest, appPid, said.Integrity);
        if (f.LookRefused != null) return No(f.LookRefused);
        if (said.Result["seen"] is not JsonObject seen || !Agrees(seen, hwnd, f)) return No(W("act-other-app"));
        JsonObject? walked;
        try { walked = file == null ? null : JsonNode.Parse(file, documentOptions: new JsonDocumentOptions { MaxDepth = 200 }) as JsonObject; }
        catch (JsonException) { walked = null; }
        if (walked?["root"] is not JsonObject root || walked["table"] is not JsonArray table) return No("Rig's worker answered with something that isn't a tree.");

        var nodes = new Dictionary<string, Place>();
        foreach (var row in table.Take(MaxTreeNodes + 8))
        {
            if (Str(row?["id"]) is not string id || !NodeId.IsMatch(id) || Str(row!["rid"]) is not string rid || !Runtime.IsMatch(rid) || Hwnd(row["root"]) is not long at
                || row["path"] is not JsonArray path || path.Count > 64 || path.Any(x => Str(x) is not string r || !Runtime.IsMatch(r)))
                continue;
            nodes[id] = new Place(rid, at, path.Select(x => Str(x)!).ToArray(), (int)Json.Num(row["type"], 0), ScreenRules.Plain(Str(row["name"]), 300));
        }
        int count = 0;
        var clean = Node(root, nodes, 0, ref count);
        if (clean == null) return No("Rig's worker answered with something that isn't a tree.");

        long now = ScreenAct.Clock(), until = now + TreeSeconds * 1000L;
        foreach (var old in Trees.Where(t => t.Value.Until <= now).ToList()) Trees.TryRemove(old.Key, out _);
        foreach (var extra in Trees.OrderByDescending(t => t.Value.Until).Skip(MaxTrees - 1).ToList()) Trees.TryRemove(extra.Key, out _);
        string treeId = CommandStore.NewId();
        Trees[treeId] = new Kept(hwnd, f.Pid, f.Started, until, nodes);
        return new JsonObject
        {
            ["window"] = hwnd.ToString(CultureInfo.InvariantCulture), ["treeId"] = treeId, ["expiresAt"] = Stamp(until), ["root"] = clean,
            ["more"] = Math.Max(0, (int)Json.Num(walked["more"], 0)),
        };
    }

    /// One control as the AI is told of it, every word held to Rig's plain line. Null when it isn't a control from the
    /// worker's own table.
    static JsonObject? Node(JsonObject n, Dictionary<string, Place> nodes, int depth, ref int count)
    {
        if (depth > 64 || ++count > MaxTreeNodes + 8 || Str(n["id"]) is not string id || !nodes.ContainsKey(id)) return null;
        var o = new JsonObject { ["id"] = id, ["kind"] = ScreenAct.KindOf((int)Json.Num(n["type"], 0)), ["name"] = ScreenRules.Plain(Str(n["name"])) };
        if (ScreenRules.Plain(Str(n["aid"])) is { Length: > 0 } aid) o["automationId"] = aid;
        if (Str(n["value"]) is string value) o["value"] = ScreenRules.Plain(value);
        if (Str(n["state"]) is "on" or "off" or "mixed") o["state"] = Str(n["state"]);
        if (n["selected"]?.GetValueKind() is JsonValueKind.True or JsonValueKind.False) o["selected"] = n["selected"]!.GetValueKind() == JsonValueKind.True;
        if (n["expanded"]?.GetValueKind() is JsonValueKind.True or JsonValueKind.False) o["expanded"] = n["expanded"]!.GetValueKind() == JsonValueKind.True;
        o["enabled"] = n["enabled"]?.GetValueKind() == JsonValueKind.True;
        var can = (Str(n["verbs"]) ?? "").Split(',');
        o["verbs"] = new JsonArray(Verbs.Where(can.Contains).Select(v => (JsonNode)v).ToArray());
        if (n["children"] is JsonArray kids && kids.Count > 0)
        {
            var list = new JsonArray();
            foreach (var kid in kids)
                if (kid is JsonObject k && Node(k, nodes, depth + 1, ref count) is JsonObject made) list.Add(made);
            if (list.Count > 0) o["children"] = list;
        }
        return o;
    }

    /// What screen.classify acts on when it names a control by tree id and node: the control's runtime id in Rig's own
    /// action shape, where the worker finds it, and the type and name the tree showed. Throws what Rig says when the tree
    /// ran out, is of another window, or hasn't that node.
    internal static (JsonObject Action, JsonObject Hint, (int Type, string Name) Shown) FromNode(JsonObject sent, long hwnd)
    {
        if (sent.Any(kv => kv.Key is not ("via" or "treeId" or "node" or "verb" or "value")) || Str(sent["via"]) != "element" || Str(sent["treeId"]) is not string treeId
            || !CommandStore.Id.IsMatch(treeId) || Str(sent["node"]) is not string node || !NodeId.IsMatch(node))
            throw new RigException(W("act-shape"));
        IntPtr top = (IntPtr)hwnd;
        if (!Trees.TryGetValue(treeId, out var kept) || kept.Until <= ScreenAct.Clock() || kept.Hwnd != hwnd || !Win.IsWindow(top)
            || Win.Content(top).Pid is var pid && (pid != kept.Pid || Native.ProcessStarted(pid) != kept.Started))
            throw new RigException(W("tree-gone"));
        if (!kept.Nodes.TryGetValue(node, out var place)) throw new RigException(W("tree-node"));
        var action = new JsonObject { ["element"] = place.Rid, ["verb"] = sent["verb"]?.DeepClone() };
        if (sent.ContainsKey("value")) action["value"] = sent["value"]?.DeepClone();
        return (action, new JsonObject { ["root"] = place.Root, ["path"] = new JsonArray(place.Path.Select(x => (JsonNode)x).ToArray()) }, (place.Type, place.Name));
    }

    /// Whether the control the worker found is the one the tree showed under that node: the same type and name.
    internal static bool Shows((int Type, string Name) shown, JsonObject? target) =>
        target != null && (int)Json.Num(target["type"], 0) == shown.Type && ScreenRules.Plain(Str(target["name"]), 300) == shown.Name;

    // ----- screen.open -----

    public static JsonObject Open(JsonNode? p, bool selfTest, int? appPid, Ask ask)
    {
        if (p is not JsonObject o || o.Count != 1 || Str(o["app"]) is not string asked) return No(W("act-shape"));
        if (KnownApps.Find(asked) is not { } known) return No(W("open-unknown"));
        var (app, page) = known;
        string name = page == null ? app.Name : $"{app.Name} > {page.Name}";
        var launches = KnownApps.Launches(app, page, out string? why);
        if (launches.Count == 0) return No(why == "not-maker" ? W("not-maker") : $"{name} {W("open-missing")}");
        var (said, _) = ask("open", new JsonObject
        {
            ["name"] = ScreenStep.OpName, ["image"] = app.Image, ["families"] = new JsonArray(app.Families.Select(x => (JsonNode)x).ToArray()),
            ["launches"] = new JsonArray(launches.Select(l => (JsonNode)new JsonObject { ["file"] = l.File, ["args"] = l.Args, ["package"] = l.Package }).ToArray()),
        });
        if (!said.Ok) return No(ScreenRules.Plain(said.Error, 300));
        if (said.Result["missing"]?.GetValueKind() == JsonValueKind.True) return No($"{name} {W("open-missing")}");
        if (Hwnd(said.Result["hwnd"]) is not long hwnd) return No($"{name} {W("open-slow")}");
        var f = Read(hwnd, Str(said.Result["title"]) ?? "", selfTest, appPid, said.Integrity);
        // The worker's word on which window opened is data from outside: the program must be the entry's, read here.
        string file = Path.GetFileName(f.Image ?? "").ToLowerInvariant(), family = Native.PackageFamily(f.Pid)?.ToLowerInvariant() ?? "";
        if (f.Image == null || (app.Image.Length > 0 ? app.Image != file : !app.Families.Contains(family))) return No($"{name} {W("open-slow")}");
        f.Reply["opened"] = name;
        return f.Reply;
    }
}

/// The worker's part of looking: the windows on the screen, a picture of one, its controls, and opening a known app.
sealed partial class ScreenHand
{
    [StructLayout(LayoutKind.Sequential)]
    struct BITMAPINFOHEADER { public int biSize, biWidth, biHeight; public short biPlanes, biBitCount; public int biCompression, biSizeImage, biXPelsPerMeter, biYPelsPerMeter, biClrUsed, biClrImportant; }
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr hwnd, IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr dc, ref BITMAPINFOHEADER info, uint usage, out IntPtr bits, IntPtr section, uint offset);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool GdiFlush();
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr hwnd, StringBuilder text, int size);

    const uint PW_RENDERFULLCONTENT = 2;
    const int IsKeyboardFocusable = 30009, IsExpandAvailable = 30028, IsInvokeAvailable = 30031, IsRangeAvailable = 30033, IsSelectionItemAvailable = 30036,
        IsToggleAvailable = 30041, IsValueAvailable = 30043, Pane = 50033, Custom = 50025;
    /// The desktop's own windows and the taskbar, which aren't apps to pick.
    static readonly string[] Shell = ["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"];

    static string Title(IntPtr hwnd)
    {
        var text = new StringBuilder(512);
        return GetWindowTextW(hwnd, text, text.Capacity) > 0 ? text.ToString() : "";
    }

    static void OnOwnDesktop()
    {
        var (input, mine) = Desktops();
        if (!OwnDesktop(input, mine)) throw new RigException(W("act-secure"));
    }

    /// The worker's answer to "windows": each top-level window a person could pick, by handle and title.
    public static JsonObject Windows(JsonObject op)
    {
        try { SetThreadDpiAwarenessContext(-4); } catch (EntryPointNotFoundException) { }
        OnOwnDesktop();
        var list = new JsonArray();
        foreach (IntPtr w in Win.Tops())
        {
            if (Win.Root(w) != w || Win.Passing(w) || Shell.Contains(Win.ClassOf(w))) continue;
            string title = Title(w);
            if (title.Trim().Length == 0) continue;
            list.Add(new JsonObject { ["hwnd"] = (long)w, ["title"] = title.Length <= 300 ? title : title[..300] });
            if (list.Count >= ScreenSee.MaxWindows) break;
        }
        return new JsonObject { ["windows"] = list };
    }

    /// Takes the window for looking: there, shown, not Rig's own, not with more rights than the person, on the screen
    /// in use. Answers what the helper compares with its own read.
    JsonObject Watch(long hwnd)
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
                throw new RigException(W("look-high"));
        OnOwnDesktop();
        return new JsonObject
        {
            ["hwnd"] = hwnd, ["pid"] = pid, ["started"] = started.ToString(CultureInfo.InvariantCulture), ["image"] = image, ["frame"] = string.Join(",", frame),
        };
    }

    /// The worker's answer to "shot": the window's picture, as raw pixels in the file the helper named.
    public static JsonObject Shot(JsonObject op)
    {
        using var hand = new ScreenHand(acting: false);
        return hand.Picture((long)Json.Num(op["window"], 0), op["fit"] as JsonArray, op["out"]?.ToString() ?? "");
    }

    JsonObject Picture(long hwnd, JsonArray? fit, string file)
    {
        var seen = Watch(hwnd);
        int[] frame = Win.VisibleFrame(top)!, rect = Win.Frame(top) ?? throw new RigException(W("act-hidden"));
        int w = rect[2] - rect[0], h = rect[3] - rect[1];
        if (w <= 0 || h <= 0 || w > 16384 || h > 16384) throw new RigException(W("shot-failed"));
        byte[] bgra = Capture(w, h);
        // The picture starts at the visible frame, as a spot screen.classify takes does.
        int ox = Math.Clamp(frame[0] - rect[0], 0, w - 1), oy = Math.Clamp(frame[1] - rect[1], 0, h - 1);
        int cw = Math.Min(frame[2] - frame[0], w - ox), ch = Math.Min(frame[3] - frame[1], h - oy);
        seen["frame"] = string.Join(",", rect[0] + ox, rect[1] + oy, rect[0] + ox + cw, rect[1] + oy + ch);
        var (scale, pw, ph) = fit == null ? ScreenSee.Fit(cw, ch) : ScreenSee.Fit(cw, ch, (int)Json.Num(fit[0], 0), (int)Json.Num(fit[1], 0));
        byte[] rgb = ScreenSee.Shrink(bgra, w * 4, ox, oy, cw, ch, pw, ph);
        File.WriteAllBytes(file, rgb);
        (seen["width"], seen["height"], seen["scale"]) = (pw, ph, scale.ToString("R", CultureInfo.InvariantCulture));
        // A window that drew nothing comes back one flat colour; that isn't a picture of it.
        bool blank = true;
        for (int i = 4; i < bgra.Length && blank; i += 4) blank = bgra[i] == bgra[0] && bgra[i + 1] == bgra[1] && bgra[i + 2] == bgra[2];
        return new JsonObject { ["seen"] = seen, ["blank"] = blank };
    }

    /// The whole window, drawn by Windows into memory of Rig's own: 32 bits a pixel, top row first.
    byte[] Capture(int w, int h)
    {
        IntPtr screen = GetDC(IntPtr.Zero), dc = CreateCompatibleDC(screen), bitmap = IntPtr.Zero, old = IntPtr.Zero;
        try
        {
            var info = new BITMAPINFOHEADER { biSize = Marshal.SizeOf<BITMAPINFOHEADER>(), biWidth = w, biHeight = -h, biPlanes = 1, biBitCount = 32 };
            bitmap = CreateDIBSection(screen, ref info, 0, out IntPtr bits, IntPtr.Zero, 0);
            if (dc == IntPtr.Zero || bitmap == IntPtr.Zero || bits == IntPtr.Zero) throw new RigException(W("shot-failed"));
            old = SelectObject(dc, bitmap);
            if (!PrintWindow(top, dc, PW_RENDERFULLCONTENT)) throw new RigException(W("shot-failed"));
            GdiFlush();
            var pixels = new byte[w * h * 4];
            Marshal.Copy(bits, pixels, 0, pixels.Length);
            return pixels;
        }
        finally
        {
            if (old != IntPtr.Zero) SelectObject(dc, old);
            if (bitmap != IntPtr.Zero) DeleteObject(bitmap);
            if (dc != IntPtr.Zero) DeleteDC(dc);
            if (screen != IntPtr.Zero) ReleaseDC(IntPtr.Zero, screen);
        }
    }

    // ----- The tree -----

    /// The worker's answer to "tree": the window's controls, written as JSON to the file the helper named, with where
    /// each sits.
    public static JsonObject Tree(JsonObject op)
    {
        using var hand = new ScreenHand(acting: false);
        var seen = hand.Watch((long)Json.Num(op["window"], 0));
        var (tree, more) = hand.Controls((int)Json.Num(op["depth"], ScreenSee.DefaultDepth), op["find"]?.ToString(), (int)Json.Num(op["most"], ScreenSee.MaxTreeNodes));
        tree["more"] = more;
        File.WriteAllText(op["out"]?.ToString() ?? "", tree.ToJsonString());
        return new JsonObject { ["seen"] = seen };
    }

    sealed class Walk
    {
        public required IUIAutomationElement El;
        public required JsonObject Parent;
        public required int Depth, Raw;
        public required string[] Path;
        public required long Root;
        public bool Top;
    }

    int emitted, most;
    JsonArray table = [];

    bool Mine(IUIAutomationElement el) => Uia.Int(el, Uia.ProcessId) is var owner && (owner == pid || owner == framePid);

    (JsonObject Tree, int More) Controls(int depth, string? find, int cap)
    {
        if (uia.ElementFromHandle(top, out var window) < 0 || window == null) throw new RigException(W("act-gone"));
        (emitted, most, table) = (0, Math.Clamp(cap, 1, ScreenSee.MaxTreeNodes), []);
        var holder = new JsonObject();
        var starts = new List<Walk> { new() { El = window, Parent = holder, Depth = 0, Raw = 0, Path = [], Root = (long)top, Top = true } };
        int more = 0;
        if (string.IsNullOrEmpty(find))
        {
            foreach (IntPtr popup in Win.Tops().Where(Popup))
                if (uia.ElementFromHandle(popup, out var open) >= 0 && open != null) starts.Add(new() { El = open, Parent = holder, Depth = 1, Raw = 0, Path = [], Root = (long)popup });
            // The popups hang under the window's own node once it is made.
            more += Emit([starts[0]], depth);
            var rootNode = (holder["children"] as JsonArray)?.FirstOrDefault() as JsonObject;
            foreach (var s in starts.Skip(1)) s.Parent = rootNode ?? holder;
            more += Emit(starts.Skip(1).ToList(), depth);
        }
        else
        {
            // Finding: walk everything once, reading only names, then show each match with what is under it.
            var matches = new List<Walk>();
            var queue = new Queue<Walk>(starts);
            foreach (IntPtr popup in Win.Tops().Where(Popup))
                if (uia.ElementFromHandle(popup, out var open) >= 0 && open != null) queue.Enqueue(new() { El = open, Parent = holder, Depth = 0, Raw = 0, Path = [], Root = (long)popup });
            var ids = new HashSet<string>();
            int walked = 0;
            while (queue.Count > 0 && walked++ < MaxNodes)
            {
                var at = queue.Dequeue();
                string rid = Uia.RuntimeId(at.El);
                if (rid.Length > 0 && !ids.Add(rid)) continue;
                if (!at.Top && (Uia.Text(at.El, Uia.Name).Contains(find, StringComparison.OrdinalIgnoreCase) || Uia.Text(at.El, Uia.AutomationId).Contains(find, StringComparison.OrdinalIgnoreCase)))
                {
                    matches.Add(at);
                    continue;
                }
                if (at.Raw >= MaxDepth) continue;
                foreach (var child in Uia.ChildrenOf(at.El, controls))
                    if (Mine(child)) queue.Enqueue(new() { El = child, Parent = holder, Depth = 0, Raw = at.Raw + 1, Path = [.. at.Path, rid], Root = at.Root });
            }
            more += queue.Count;
            // The window's own node, alone, then the matches under it.
            Emit([starts[0]], 0, children: false);
            var rootNode = (holder["children"] as JsonArray)?.FirstOrDefault() as JsonObject ?? holder;
            foreach (var m in matches) { m.Parent = rootNode; m.Depth = 1; m.Raw = Math.Max(m.Raw, 1); }
            more += Emit(matches, depth + 1);
        }
        var root = (holder["children"] as JsonArray)?.FirstOrDefault()?.DeepClone() as JsonObject ?? throw new RigException(W("act-gone"));
        return (new JsonObject { ["root"] = root, ["table"] = table.DeepClone() }, more);
    }

    /// Walks breadth first from these controls, adding a node for each to its parent's children, down to `depth` levels of
    /// nodes. A pane, group or custom control with no name and nothing to do to it isn't a node: what is in it hangs under
    /// its parent. Answers how many controls were left out.
    int Emit(List<Walk> from, int depth, bool children = true)
    {
        var queue = new Queue<Walk>(from);
        var ids = new HashSet<string>();
        int more = 0, walked = 0;
        while (queue.Count > 0)
        {
            if (walked++ >= MaxNodes) { more += queue.Count; break; }
            var at = queue.Dequeue();
            string rid = Uia.RuntimeId(at.El);
            if (rid.Length > 0 && !ids.Add(rid)) continue;
            var (node, plain) = NodeOf(at.El);
            JsonObject parent;
            int level;
            if (plain && at.Raw > 0)
            {
                (parent, level) = (at.Parent, at.Depth - 1);
            }
            else
            {
                if (emitted >= most || rid.Length == 0) { more++; continue; }
                string id = "n" + emitted++;
                node["id"] = id;
                (at.Parent["children"] ??= new JsonArray()).AsArray().Add(node);
                table.Add(new JsonObject { ["id"] = id, ["rid"] = rid, ["root"] = at.Root, ["path"] = new JsonArray(at.Path.Select(x => (JsonNode)x).ToArray()), ["type"] = node["type"]?.DeepClone(), ["name"] = node["name"]?.DeepClone() });
                (parent, level) = (node, at.Depth);
            }
            if (!children) continue;
            var kids = at.Raw >= MaxDepth ? [] : Uia.ChildrenOf(at.El, controls).Where(Mine).ToList();
            if (level >= depth) { more += kids.Count; continue; }
            foreach (var kid in kids) queue.Enqueue(new() { El = kid, Parent = parent, Depth = level + 1, Raw = at.Raw + 1, Path = [.. at.Path, rid], Root = at.Root });
        }
        return more;
    }

    /// One control's node, and whether it is only a container to look through.
    static (JsonObject Node, bool Plain) NodeOf(IUIAutomationElement el)
    {
        int type = Uia.Int(el, Uia.ControlType);
        string name = Uia.Text(el, Uia.Name), aid = Uia.Text(el, Uia.AutomationId);
        bool password = Uia.Bool(el, Uia.IsPassword);
        var verbs = new List<string>();
        if (Uia.Bool(el, IsInvokeAvailable)) verbs.Add("invoke");
        bool toggles = Uia.Bool(el, IsToggleAvailable), selects = Uia.Bool(el, IsSelectionItemAvailable), folds = Uia.Bool(el, IsExpandAvailable);
        bool values = Uia.Bool(el, IsValueAvailable), ranges = Uia.Bool(el, IsRangeAvailable);
        if (toggles) verbs.Add("toggle");
        if (selects) verbs.Add("select");
        if (folds) verbs.AddRange(["expand", "collapse"]);
        if ((values && !Uia.Bool(el, Uia.ValueReadOnly)) || (ranges && !Uia.Bool(el, Uia.RangeReadOnly))) verbs.Add("setValue");
        if (Uia.Bool(el, IsKeyboardFocusable)) verbs.Add("focus");
        var node = new JsonObject { ["type"] = type, ["name"] = name.Length <= 300 ? name : name[..300], ["enabled"] = Uia.Bool(el, Uia.IsEnabled) };
        if (aid.Length > 0) node["aid"] = aid.Length <= 200 ? aid : aid[..200];
        string? value = null;
        // A password box's text is never read.
        if (values && !password) value = Uia.Text(el, Uia.ValueValue);
        else if (ranges && double.IsFinite(Uia.Number(el, Uia.RangeValue))) value = Uia.Number(el, Uia.RangeValue).ToString("0.######", CultureInfo.InvariantCulture);
        if (value is { Length: > 0 }) node["value"] = value.Length <= 300 ? value : value[..300];
        if (toggles) node["state"] = Uia.Int(el, Uia.ToggleState) switch { 1 => "on", 2 => "mixed", _ => "off" };
        if (selects) node["selected"] = Uia.Bool(el, Uia.IsSelected);
        if (folds && Uia.Int(el, Uia.ExpandState) is var e && e != 3) node["expanded"] = e is 1 or 2;
        node["verbs"] = string.Join(",", verbs);
        bool plain = type is Pane or Uia.Group or Custom && name.Trim().Length == 0 && verbs.All(v => v == "focus") && value is not { Length: > 0 };
        return (node, plain);
    }

    // ----- Finding a control along the path a tree kept -----

    JsonObject? hint;

    /// The control with this id, found along the path the tree kept, and whether it sits in a document; null when the
    /// path no longer leads to it, and the whole window is walked instead.
    (IUIAutomationElement El, bool InDocument)? Along(string id)
    {
        if (hint?["path"] is not JsonArray path || ScreenAction.Number(hint["root"]) is not double r || path.Count > MaxDepth) return null;
        IntPtr root = (IntPtr)(long)r;
        if (root != top && !Popup(root)) return null;
        if (uia.ElementFromHandle(root, out var at) < 0 || at == null) return null;
        var want = path.Select(x => x?.ToString() ?? "").Append(id).ToList();
        if (Uia.RuntimeId(at) != want[0]) return null;
        bool inDocument = Uia.Int(at, Uia.ControlType) == Uia.Document;
        for (int k = 1; k < want.Count; k++)
        {
            IUIAutomationElement? next = null;
            foreach (var child in Uia.ChildrenOf(at, controls))
                if (Mine(child) && Uia.RuntimeId(child) == want[k]) { next = child; break; }
            if (next == null) return null;
            at = next;
            inDocument |= Uia.Int(at, Uia.ControlType) == Uia.Document;
        }
        return (at, inDocument);
    }

    // ----- Opening a known app -----

    /// The worker's answer to "open": opens the first of the ways the helper named that this PC has, as the person, and
    /// waits a few seconds for the app's window: a new one, or one of its own that comes to the front.
    public static JsonObject Open(JsonObject op)
    {
        try { SetThreadDpiAwarenessContext(-4); } catch (EntryPointNotFoundException) { }
        OnOwnDesktop();
        string image = (op["image"]?.ToString() ?? "").ToLowerInvariant();
        var families = (op["families"] as JsonArray ?? []).Select(f => f?.ToString().ToLowerInvariant() ?? "").ToList();
        var launch = (op["launches"] as JsonArray ?? []).OfType<JsonObject>().FirstOrDefault(l => l["package"]?.ToString() is not { Length: > 0 } package || Installed(package));
        if (launch == null) return new JsonObject { ["missing"] = true };
        bool packaged = launch["package"]?.ToString() is { Length: > 0 };

        bool Ours(IntPtr w)
        {
            if (Win.Root(w) != w || Win.Passing(w) || !Win.Showing(w)) return false;
            int owner = Win.Content(w).Pid;
            if (Native.ProcessImage(owner) is not string path) return false;
            if (image.Length > 0 && Path.GetFileName(path).ToLowerInvariant() != image) return false;
            return !packaged || families.Contains(Native.PackageFamily(owner)?.ToLowerInvariant() ?? "");
        }
        var before = Win.Tops().ToHashSet();
        IntPtr front = Win.Root(Native.GetForegroundWindow());
        Exception? failed = null;
        var start = new Thread(() =>
        {
            try { Process.Start(new ProcessStartInfo(launch["file"]!.ToString(), launch["args"]?.ToString() ?? "") { UseShellExecute = true })?.Dispose(); }
            catch (Exception e) when (e is Win32Exception or InvalidOperationException) { failed = e; }
        });
        start.SetApartmentState(ApartmentState.STA);
        start.Start();
        start.Join(10_000);
        if (failed != null) throw new RigException($"Windows didn't open it: {failed.Message}");
        var clock = Stopwatch.StartNew();
        while (clock.ElapsedMilliseconds < 15_000)
        {
            Thread.Sleep(150);
            IntPtr found = Win.Tops().FirstOrDefault(w => !before.Contains(w) && Ours(w));
            IntPtr now = Win.Root(Native.GetForegroundWindow());
            // An app that keeps one window (Settings) brings it forward instead of opening another.
            if (found == IntPtr.Zero && now != IntPtr.Zero && Ours(now) && (now != front || clock.ElapsedMilliseconds > 1500)) found = now;
            if (found != IntPtr.Zero) return new JsonObject { ["hwnd"] = (long)found, ["title"] = Title(found) };
        }
        return new JsonObject { ["hwnd"] = 0 };
    }

    /// Whether a Store app's package (name_publisher) is installed for the person, by the packages Windows lists for them.
    static bool Installed(string family)
    {
        int cut = family.LastIndexOf('_');
        if (cut <= 0) return false;
        string name = family[..cut], publisher = family[(cut + 1)..];
        using var packages = Registry.CurrentUser.OpenSubKey(@"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages");
        return packages?.GetSubKeyNames().Any(k => k.StartsWith(name + "_", StringComparison.OrdinalIgnoreCase) && k.EndsWith("_" + publisher, StringComparison.OrdinalIgnoreCase)) == true;
    }
}
