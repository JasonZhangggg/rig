// What each graphics chip can do, as GPU-Z's "Computing" and "Technologies" ticks and its Advanced pages show it:
// DirectX, video, Vulkan, OpenCL, CUDA and OpenGL. The answers go into the graphics card's sheet (PartFacts.cs).
//
// All of it loads the graphics makers' own code, which never loads in the helper. Each API is asked in a short-lived
// process of its own: this same program started with --gpu-api <name>, as the person and with no admin rights. It
// prints a line of JSON for each thing as it learns it, so a driver that crashes or hangs loses only what it hadn't
// said yet, and it's stopped after 25 seconds. What it prints is read as data from outside.
//
// Starting Direct3D wakes a laptop's resting graphics chip, so the answers are kept on disk, and asked again only when
// the driver, the card, its memory window (Resizable BAR), Windows or the list of facts changes.

using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

namespace Rig.Helper;

/// Where a card sits on the PCI bus, which tells two alike apart.
public readonly record struct PciSpot(uint Bus, uint Device, uint Function);

/// A card as an API names it. OpenGL and some OpenCL drivers give only a name and a maker.
public sealed record ApiCard(string Name, uint Vendor, uint Device = 0, PciSpot? At = null);

/// A graphics chip as Windows lists it.
public sealed record DisplayCard(string Pnp, string Name, uint Vendor, uint Device, PciSpot? At, string Driver, string Window, bool Basic, int? Problem)
{
    public const uint Nvidia = 0x10DE;
    /// Runs with its maker's driver, so there's something to ask.
    public bool Asks => !Basic && Problem == null;
}

/// How a worker process says what it learned: a line of JSON at a time.
sealed class ApiOut
{
    readonly FileStream to = new(new SafeFileHandle(Native.GetStdHandle(Native.STD_OUTPUT_HANDLE), ownsHandle: false), FileAccess.Write, bufferSize: 0);

    void Line(JsonObject o) => to.Write(Encoding.UTF8.GetBytes(o.ToJsonString() + "\n"));

    public void Card(ApiCard card, FactSheet facts)
    {
        var c = new JsonObject { ["name"] = card.Name, ["vendor"] = card.Vendor, ["device"] = card.Device };
        if (card.At is PciSpot at) c["at"] = new JsonArray(at.Bus, at.Device, at.Function);
        Line(new JsonObject { ["card"] = c, ["facts"] = facts.ToJson()["facts"]!.DeepClone() });
    }

    /// Why this API has nothing to say about any card.
    public void None(string why, string say) => Line(new JsonObject { ["why"] = why, ["say"] = say });
    public void Done() => Line(new JsonObject { ["done"] = true });
}

public static class GpuApis
{
    public const string Flag = "--gpu-api", WarpFlag = "--warp";
    const int TimeoutMs = 25_000;

    /// One API: what its worker reads, the facts it answers (by the start of their ids), and what a card it doesn't list means.
    sealed record Api(string Name, string Title, Action<ApiOut, bool> Read, string[] Owns, string NotListed);

    static readonly Api[] All =
    [
        new("d3d12", "DirectX 12", GpuDirectX.Twelve, ["gpu.dx.", "gpu.api.directx", "gpu.api.raytracing"], "This card has no DirectX 12"),
        new("d3d11", "DirectX 11", GpuDirectX.Eleven, ["gpu.dx.11.", "gpu.dx.10.", "gpu.api.directcompute"], "This card has no DirectX 11"),
        new("d3d9", "DirectX 9", GpuDirectX.Nine, ["gpu.dx.9."], "DirectX 9 only sees a card with a screen on it, and this one has none"),
        new("directml", "DirectML", GpuDirectX.Ml, ["gpu.api.directml"], "Not supported"),
        new("video", "Windows' video interface", GpuVideo.Read, ["gpu.video."], "This card's driver offers Windows no video engine"),
        new("vulkan", "Vulkan", GpuVulkan.Read, ["gpu.vk.", "gpu.api.vulkan"], "This card's driver has no Vulkan"),
        new("opencl", "OpenCL", GpuCompute.OpenCl, ["gpu.cl.", "gpu.api.opencl"], "This card's driver has no OpenCL"),
        new("cuda", "CUDA", GpuCompute.Cuda, ["gpu.cuda.", "gpu.api.cuda"], "NVIDIA's CUDA doesn't list this card"),
        new("opengl", "OpenGL", GpuCompute.OpenGl, ["gpu.gl.", "gpu.api.opengl"], "Windows runs OpenGL on one chip at a time, and picked the other one"),
    ];

    const string PhysX = "gpu.api.physx";
    static readonly string[] Mine = ["gpu.api.", "gpu.dx.", "gpu.video.", "gpu.vk.", "gpu.cl.", "gpu.cuda.", "gpu.gl."];

    /// The facts of the graphics table answered here.
    static string[] Fields => PartFacts.Fields("gpu").Where(f => Mine.Any(m => f.StartsWith(m, StringComparison.Ordinal))).ToArray();

    /// The API that answers a fact: the one with the longest matching start.
    static Api? OwnerOf(string field) =>
        All.SelectMany(a => a.Owns.Where(o => field.StartsWith(o, StringComparison.Ordinal)).Select(o => (a, o.Length))).OrderByDescending(x => x.Length).Select(x => x.a).FirstOrDefault();

    /// Every fact one API answers, for a worker that has one reason for all of them.
    internal static string[] FieldsOf(string api) => Fields.Where(f => OwnerOf(f)?.Name == api).ToArray();

    // ----- In the helper -----

    /// The Rig app this helper works for, whose sign-in the workers get. Null in the self-test.
    public static int? AppPid;

    /// Answers every one of these facts for the chip with this PNPDeviceID.
    public static void Fill(FactSheet sheet, string pnpId, ulong? luid)
    {
        var all = Displays();
        var me = all.FirstOrDefault(d => d.Pnp.Equals(pnpId, StringComparison.OrdinalIgnoreCase)) ?? Unlisted(pnpId);
        Dictionary<string, Result> got;
        try { got = Results(all); }
        catch (Exception e) { got = All.ToDictionary(a => a.Name, a => new Result(false, 0, No.Failed, e is RigException ? e.Message : $"Rig couldn't ask ({e.Message})", [])); }
        FillFrom(sheet, me, all, got);
        AskPhysX(sheet, me);
    }

    sealed record Result(bool Ok, long At, string? Why, string? Say, List<(ApiCard Card, JsonObject Facts)> Cards);

    static void FillFrom(FactSheet sheet, DisplayCard me, IReadOnlyList<DisplayCard> all, IReadOnlyDictionary<string, Result> got)
    {
        foreach (var api in All)
        {
            if (!got.TryGetValue(api.Name, out var r)) continue;
            foreach (var (_, facts) in r.Cards.Where(c => Fits(c.Card, me, all)))
                foreach (var (field, v) in facts) Give(sheet, field, v);
        }
        foreach (string field in Fields.Where(f => f != PhysX && !sheet.Facts.ContainsKey(f)))
        {
            var api = OwnerOf(field)!;
            var (why, say) = Reason(api, got.GetValueOrDefault(api.Name), me, all);
            sheet.Why(field, why, say);
        }
    }

    static (string Why, string Say) Reason(Api api, Result? r, DisplayCard me, IReadOnlyList<DisplayCard> all)
    {
        if (api.Name == "cuda" && me.Vendor != DisplayCard.Nvidia) return (No.Unsupported, "NVIDIA cards only");
        if (me.Basic) return (No.Driver, "Windows runs this card with its own basic driver. The card maker's driver brings it");
        if (me.Problem is int code) return (No.Driver, code == 22 ? "The card is turned off in Device Manager" : $"Windows reports a problem with the card (code {code} in Device Manager)");
        if (r == null) return (No.Failed, $"{api.Title} wasn't asked");
        if (r.Why != null) return (r.Why, r.Say ?? $"{api.Title} didn't answer");
        // The card is there but the worker stopped before it came to this fact.
        if (!r.Ok || r.Cards.Any(c => Fits(c.Card, me, all))) return (No.Failed, $"{api.Title} stopped before it answered");
        return (No.Unsupported, api.NotListed);
    }

    /// Whether what an API calls a card is this chip: by its place on the PCI bus where the API says it, else by its ids,
    /// else by its maker's only chip here or its name.
    static bool Fits(ApiCard card, DisplayCard me, IReadOnlyList<DisplayCard> all)
    {
        if (card.At is PciSpot at && me.At is PciSpot mine) return at == mine && (card.Vendor == 0 || card.Vendor == me.Vendor);
        if (card.Vendor != 0 && card.Vendor != me.Vendor) return false;
        if (card.Device != 0) return card.Device == me.Device;
        if (card.Vendor != 0 && all.Count(d => d.Vendor == card.Vendor) == 1) return true;
        return Plain(card.Name).Contains(Plain(me.Name), StringComparison.OrdinalIgnoreCase) && me.Name.Length > 0;
    }
    static string Plain(string name) => Regex.Replace(name, @"\((R|TM|C)\)|[®™]|\s+", " ", RegexOptions.IgnoreCase).Replace("  ", " ").Trim();

    /// Puts an answer that came from outside in the sheet, in the shapes a sheet holds and no longer than it draws.
    static void Give(FactSheet sheet, string field, JsonNode? v)
    {
        // The first real answer stays: a card can be listed twice, by its maker's driver and by Microsoft's go-between.
        if (sheet.Has(field)) return;
        switch (v)
        {
            case JsonValue x when x.TryGetValue(out bool b): sheet.Put(field, b); break;
            case JsonValue x when x.TryGetValue(out string? s): sheet.Put(field, Text(s)); break;
            case JsonValue x when x.TryGetValue(out double d): sheet.Put(field, d); break;
            case JsonArray a: sheet.Put(field, a.OfType<JsonValue>().Select(x => x.TryGetValue(out string? s) ? Text(s) : "").Where(s => s.Length > 0).Take(600).ToList()); break;
            case JsonObject o when o["why"] is JsonValue w && w.TryGetValue(out string? why): sheet.Why(field, Reasons.Contains(why) ? why : No.Failed, o["say"] is JsonValue y && y.TryGetValue(out string? say) ? Text(say) : null); break;
            case JsonObject o when o["cols"] is JsonArray cols && o["rows"] is JsonArray rows:
                sheet.Table(field, cols.Take(8).Select(c => Text(c?.ToString() ?? "")).ToArray(),
                    rows.OfType<JsonArray>().Take(400).Select(r => r.Take(8).Select(c => c is JsonValue n && n.TryGetValue(out double d) ? double.IsFinite(d) ? d : null : c is JsonValue t && t.TryGetValue(out string? s) ? (object?)Text(s) : null).ToArray()));
                break;
        }
    }
    static readonly HashSet<string> Reasons = [No.Unsupported, No.Driver, No.Failed];
    static string Text(string? s) => new string((s ?? "").Where(c => !char.IsControl(c)).Take(400).ToArray()).Trim();

    // ----- Asking, and keeping the answers -----

    static readonly object gate = new();
    static string? heldFor;
    static Dictionary<string, Result> held = [];

    /// Every API's answers for the cards in now: from memory, from disk, or asked.
    static Dictionary<string, Result> Results(IReadOnlyList<DisplayCard> all)
    {
        if (!all.Any(d => d.Asks)) return [];
        lock (gate)
        {
            string key = Key(all);
            if (heldFor == key) return held;
            var store = CommandStore.Open();
            string file = Path.Combine(store.Root, "gpu-apis.json");
            var known = Load(file, key);
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            foreach (var api in All)
            {
                if (api.Name == "cuda" && all.All(d => d.Vendor != DisplayCard.Nvidia)) continue;
                // What failed is asked again, but not more than once a day: each try wakes a laptop's graphics chip.
                if (known.TryGetValue(api.Name, out var old) && (old.Ok || now - old.At is >= 0 and < 86_400_000)) continue;
                known[api.Name] = Ask(api, warp: false, store, now);
                Save(file, key, known);
            }
            (heldFor, held) = (key, known);
            return known;
        }
    }

    /// Changes whenever the answers may: another driver, card, Windows or memory window, or a changed list of facts.
    static string Key(IReadOnlyList<DisplayCard> all) =>
        string.Join("|", all.Select(d => $"{d.Pnp};{d.Driver};{d.Window};{d.Basic};{d.Problem}").Order(StringComparer.Ordinal).Append(Environment.OSVersion.Version.ToString()).Append($"1:{Sum(string.Join(",", Fields))}"));
    static string Sum(string text) => Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(text)))[..16];

    static Dictionary<string, Result> Load(string file, string key)
    {
        try { return JsonNode.Parse(File.ReadAllText(file)) is JsonObject o && o["key"]?.ToString() == key && o["apis"] is JsonObject apis ? Kept(apis) : []; }
        catch { return []; }
    }

    static Dictionary<string, Result> Kept(JsonObject apis)
    {
        var all = new Dictionary<string, Result>(StringComparer.Ordinal);
        foreach (var (name, n) in apis)
            if (n is JsonObject o && All.Any(a => a.Name == name) && o["lines"] is JsonArray lines)
                all[name] = Heard(lines.OfType<JsonObject>(), (long)Json.Num(o["at"], 0), o["why"]?.ToString(), o["say"]?.ToString());
        return all;
    }

    static JsonObject Keep(IReadOnlyDictionary<string, Result> known) => new(known.Select(kv =>
    {
        var lines = kv.Value.Cards.Select(c => (JsonNode)new JsonObject { ["card"] = Named(c.Card), ["facts"] = c.Facts.DeepClone() }).ToList();
        if (kv.Value.Ok) lines.Add(new JsonObject { ["done"] = true });
        return KeyValuePair.Create(kv.Key, (JsonNode?)new JsonObject { ["at"] = kv.Value.At, ["why"] = kv.Value.Why, ["say"] = kv.Value.Say, ["lines"] = new JsonArray(lines.ToArray()) });
    }));
    static JsonObject Named(ApiCard c)
    {
        var o = new JsonObject { ["name"] = c.Name, ["vendor"] = c.Vendor, ["device"] = c.Device };
        if (c.At is PciSpot at) o["at"] = new JsonArray(at.Bus, at.Device, at.Function);
        return o;
    }

    static void Save(string file, string key, IReadOnlyDictionary<string, Result> known)
    {
        try
        {
            File.WriteAllText(file + ".tmp", new JsonObject { ["key"] = key, ["apis"] = Keep(known) }.ToJsonString());
            File.Move(file + ".tmp", file, overwrite: true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    static Result Ask(Api api, bool warp, CommandStore store, long now)
    {
        PowerShellHost.Ran ran;
        try { ran = Start($"{Flag} {api.Name}" + (warp ? $" {WarpFlag}" : ""), store, warp); }
        catch (RigException e) { return new Result(false, now, No.Failed, e.Message, []); }
        var heard = Heard(Lines(ran.Out), now, null, null);
        // What it said before it stopped is kept; the rest says what happened.
        return heard.Ok || heard.Cards.Count > 0 ? heard
            : heard with { Why = No.Failed, Say = ran.TimedOut ? $"The graphics driver didn't answer {api.Title} in {TimeoutMs / 1000} seconds, so Rig stopped asking" : $"The graphics driver stopped while Rig asked it about {api.Title}" };
    }

    static IEnumerable<JsonObject> Lines(string said)
    {
        foreach (string line in said.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            JsonObject? o = null;
            try { o = JsonNode.Parse(line) as JsonObject; } catch (System.Text.Json.JsonException) { }
            if (o != null) yield return o;
        }
    }

    /// What a worker's lines come to. Only facts this table has are kept.
    static Result Heard(IEnumerable<JsonObject> lines, long at, string? why, string? say)
    {
        var mine = Fields.ToHashSet(StringComparer.Ordinal);
        var cards = new List<(ApiCard, JsonObject)>();
        bool done = false;
        foreach (var o in lines)
        {
            if (o["done"] is JsonValue) done = true;
            else if (o["why"] is JsonValue w) (why, say) = (Reasons.Contains(w.ToString()) ? w.ToString() : No.Failed, Text(o["say"]?.ToString()));
            else if (o["card"] is JsonObject c && o["facts"] is JsonObject f)
                cards.Add((new ApiCard(Text(c["name"]?.ToString()), Whole(c["vendor"]), Whole(c["device"]), c["at"] is JsonArray { Count: 3 } p ? new PciSpot(Whole(p[0]), Whole(p[1]), Whole(p[2])) : null),
                    new JsonObject(f.Where(kv => mine.Contains(kv.Key)).Select(kv => KeyValuePair.Create(kv.Key, kv.Value?.DeepClone())))));
        }
        return new Result(done, at, why, say, cards);
    }
    static uint Whole(JsonNode? n) => Json.Num(n, 0) is double d and >= 0 and <= uint.MaxValue ? (uint)d : 0;

    /// For the self-test's record: why a worker with the admin rights taken out didn't run on this PC, when it didn't.
    static string? notLimited;

    /// Starts a worker with the person's own sign-in. When the Rig app itself has admin rights, and in the self-test, it
    /// gets a copy of that sign-in with the admin rights taken out, so a driver's code never has them.
    static PowerShellHost.Ran Start(string args, CommandStore store, bool warp)
    {
        if (Environment.ProcessPath is not string exe) throw new RigException("Rig's helper couldn't find its own program to start.");
        string folder = store.Empty();
        if (!Native.IsAdmin()) return PowerShellHost.Start(exe, args, TimeoutMs, folder, Path.GetTempPath());
        if (AppPid is int pid)
        {
            using var person = Person.Find(pid);
            if (!person.Elevated) return person.Start(exe, args, TimeoutMs, folder);
        }
        // Once it's known not to work, the self-test's own check doesn't wait for it again.
        if (!warp || notLimited == null)
            try
            {
                using var token = EverydayToken.Of(AppPid);
                // Started directly, which Windows allows for a cut-down copy of a program's own sign-in; for another's, RunAs asks Windows' logon service.
                var (exit, o, e, timedOut) = UserProcess.RunAs(token.DangerousGetHandle(), exe, args, TimeoutMs, desktop: null, PowerShellHost.Clean(folder), folder, keep: PowerShellHost.Theirs);
                if (o.Length > 0 || !warp) return new PowerShellHost.Ran(exit, o, e, timedOut);
                notLimited = timedOut ? "it said nothing in time" : $"it said nothing and stopped with {exit}";
            }
            catch (RigException e) when (warp) { notLimited = e.Message; }
        // The self-test's own check asks only Microsoft's software renderer, which may run with any rights.
        return PowerShellHost.Start(exe, args, TimeoutMs, folder, store.Work);
    }

    // ----- The chips Windows lists -----

    static readonly Regex Ids = new(@"^PCI\\VEN_([0-9A-F]{4})&DEV_([0-9A-F]{4})", RegexOptions.IgnoreCase);

    public static List<DisplayCard> Displays() =>
        Drivers.Using().Select(u => u.Device).Where(d => d.Class.Equals("Display", StringComparison.OrdinalIgnoreCase) && Ids.IsMatch(d.Id))
            .Select(d => Of(d.Id, d.Name, d.Version, Drivers.Basic(d.Inf, d.Name), d.Problem)).ToList();

    static DisplayCard Of(string pnp, string name, string driver, bool basic, int? problem)
    {
        var m = Ids.Match(pnp);
        uint Hex(int g) => m.Success ? uint.Parse(m.Groups[g].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture) : 0;
        return new DisplayCard(pnp, name, Hex(1), Hex(2), PciPlace.Of(pnp), driver, PciPlace.Window(pnp), basic, problem);
    }

    /// A chip Windows has no driver for, so nothing here can be asked.
    static DisplayCard Unlisted(string pnp) => Of(pnp, "", "", basic: true, null);

    // ----- PhysX -----

    /// PhysX runs on CUDA, through NVIDIA's own PhysX software, which its driver's setup puts in. Asking wakes nothing.
    static void AskPhysX(FactSheet sheet, DisplayCard me)
    {
        if (!Fields.Contains(PhysX)) return;
        if (me.Vendor != DisplayCard.Nvidia) { sheet.Why(PhysX, No.Unsupported, "NVIDIA cards only"); return; }
        if (PhysXVersion() is string v) sheet.Put(PhysX, v);
        else sheet.Why(PhysX, No.Driver, "NVIDIA's PhysX software isn't installed");
    }

    static string? PhysXVersion()
    {
        try
        {
            foreach (string root in new[] { @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall" })
            {
                using var k = Registry.LocalMachine.OpenSubKey(root);
                foreach (string name in k?.GetSubKeyNames() ?? [])
                {
                    using var app = k!.OpenSubKey(name);
                    if ((app?.GetValue("DisplayName") as string)?.StartsWith("NVIDIA PhysX", StringComparison.OrdinalIgnoreCase) == true && app!.GetValue("DisplayVersion") is string v && v.Length is > 0 and < 40) return Text(v);
                }
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException) { }
        return null;
    }

    // ----- In the worker -----

    /// RigHelper.exe --gpu-api <name>: asks one API about every card and prints what it learns, a line at a time.
    public static int Work(string name, bool warp)
    {
        SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
        var say = new ApiOut();
        using (var me = WindowsIdentity.GetCurrent())
            if (!warp && Person.IsElevated(me.Token)) { say.None(No.Failed, "Rig doesn't start the graphics makers' software with admin rights"); return 1; }
        var api = All.FirstOrDefault(a => a.Name == name);
        if (api == null) return 2;
        try { api.Read(say, warp); say.Done(); }
        catch (Exception e) { say.None(No.Failed, $"{api.Title} couldn't be asked: {e.Message}"); }
        // Some drivers hang as they unload. Everything is said, so this ends without them.
        TerminateProcess(GetCurrentProcess(), 0);
        return 0;
    }

    /// Loads one of Windows' or a driver's own libraries from System32 and nowhere else. Zero when it isn't there.
    internal static IntPtr Library(string file) => LoadLibraryExW(file, IntPtr.Zero, LOAD_LIBRARY_SEARCH_SYSTEM32);
    internal static IntPtr Export(IntPtr library, string name) => NativeLibrary.TryGetExport(library, name, out var f) ? f : IntPtr.Zero;

    const uint SEM_FAILCRITICALERRORS = 1, SEM_NOGPFAULTERRORBOX = 2, SEM_NOOPENFILEERRORBOX = 0x8000, LOAD_LIBRARY_SEARCH_SYSTEM32 = 0x800;
    [DllImport("kernel32.dll")] static extern uint SetErrorMode(uint mode);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process, uint code);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryExW(string file, IntPtr zero, uint flags);

    // ----- Self-test -----

    /// The rules with made-up answers, then every API really asked of Microsoft's software renderer, which a PC with no
    /// graphics card has too. Its answers never go in a sheet.
    public static (JsonObject Read, List<string> Problems) SelfTest()
    {
        var problems = Checks().ToList();
        problems.AddRange(GpuDirectX.SelfChecks());
        problems.AddRange(GpuVideo.SelfChecks());
        problems.AddRange(GpuVulkan.SelfChecks());
        problems.AddRange(GpuCompute.SelfChecks());
        var read = new JsonObject();
        var store = CommandStore.Open();
        var got = new Dictionary<string, Result>();
        foreach (var api in All)
        {
            var t = Stopwatch.StartNew();
            got[api.Name] = Ask(api, warp: true, store, 0);
            read[api.Name] = new JsonObject { ["ms"] = t.ElapsedMilliseconds, ["ok"] = got[api.Name].Ok, ["cards"] = got[api.Name].Cards.Count };
        }
        read["limitedWorker"] = notLimited ?? "ran";
        // A pretend chip that the software renderer answers for: every fact must come out with a value or a reason.
        const uint microsoft = 0x1414;
        var me = new DisplayCard(@"PCI\VEN_1414&DEV_008C", "Microsoft Basic Render Driver", microsoft, 0x8C, null, "1", "", false, null);
        var sheet = new FactSheet("gpu", me.Pnp, me.Name);
        FillFrom(sheet, me, [me], got);
        var facts = sheet.Facts;
        read["facts"] = new JsonObject(facts.Select(kv => KeyValuePair.Create(kv.Key, (JsonNode?)kv.Value.DeepClone())));
        foreach (string f in Fields.Where(f => f != PhysX && !facts.ContainsKey(f))) problems.Add($"{f} had neither a value nor a reason");
        foreach (var (name, r) in got.Where(x => !x.Value.Ok)) problems.Add($"asking {name} didn't finish: {r.Why} {r.Say}");
        // WARP has had feature level 11_0 and shader model 5.1 or better since Windows 10 began.
        string Got(string f) => facts.TryGetValue(f, out var v) ? v.ToJsonString() : "nothing";
        if (!Regex.IsMatch(Got("gpu.dx.level"), @"^""1[12]_[0-2]""$")) problems.Add($"the software renderer's DirectX 12 level read as {Got("gpu.dx.level")}");
        if (!Regex.IsMatch(Got("gpu.dx.model"), @"^""(5\.1|6\.\d{1,2})""$")) problems.Add($"the software renderer's shader model read as {Got("gpu.dx.model")}");
        if (!Regex.IsMatch(Got("gpu.dx.binding"), @"^""Tier [123]""$")) problems.Add($"the software renderer's binding tier read as {Got("gpu.dx.binding")}");
        if (!Regex.IsMatch(Got("gpu.api.directx"), @"^""12 \(1[12]_[0-2]\)""$")) problems.Add($"the software renderer's DirectX read as {Got("gpu.api.directx")}");
        if (!Regex.IsMatch(Got("gpu.dx.11.level"), @"^""1[12]_[01]""$")) problems.Add($"the software renderer's DirectX 11 level read as {Got("gpu.dx.11.level")}");
        // Any Windows answers OpenGL, at least with its own 1.1.
        if (got["opengl"] is { Why: No.Failed, Cards.Count: 0 }) problems.Add($"OpenGL: {got["opengl"].Say}");
        if (Got("gpu.api.directcompute") != "\"5.0\"") problems.Add($"the software renderer's DirectCompute read as {Got("gpu.api.directcompute")}");
        return (read, problems);
    }

    static IEnumerable<string> Checks()
    {
        // Two NVIDIA cards of one model, each with its own answers, and a built-in chip.
        DisplayCard Nv(uint bus) => new($@"PCI\VEN_10DE&DEV_2484&{bus}", "NVIDIA GeForce RTX 3070", 0x10DE, 0x2484, new PciSpot(bus, 0, 0), "1", "", false, null);
        var igpu = new DisplayCard(@"PCI\VEN_8086&DEV_3E98", "Intel(R) UHD Graphics 630", 0x8086, 0x3E98, new PciSpot(0, 2, 0), "1", "", false, null);
        DisplayCard[] all = [Nv(1), Nv(2), igpu];
        if (!Fits(new("x", 0x10DE, 0x2484, new PciSpot(2, 0, 0)), all[1], all) || Fits(new("x", 0x10DE, 0x2484, new PciSpot(2, 0, 0)), all[0], all)) yield return "two alike cards weren't told apart by their PCI place";
        if (!Fits(new("Intel UHD Graphics 630", 0x8086), igpu, all) || Fits(new("Intel UHD Graphics 630", 0x8086), all[0], all)) yield return "an OpenGL name went to the wrong maker's chip";
        if (!Fits(new("NVIDIA GeForce RTX 3070/PCIe/SSE2", 0x10DE), all[0], all)) yield return "OpenGL's name for an RTX 3070 wasn't matched";
        DisplayCard Amd(string name, uint dev) => new($@"PCI\VEN_1002&DEV_{dev:X4}", name, 0x1002, dev, null, "1", "", false, null);
        DisplayCard[] amd = [Amd("AMD Radeon(TM) Graphics", 0x164E), Amd("AMD Radeon RX 7900 XTX", 0x744C)];
        if (Fits(new("AMD Radeon RX 7900 XTX", 0x1002), amd[0], amd) || !Fits(new("AMD Radeon RX 7900 XTX", 0x1002), amd[1], amd)) yield return "an AMD card's OpenGL went to the chip built into the processor";

        // A worker that crashed part way: what it said stays, the rest says why, and facts it made up are dropped.
        string said = """{"card":{"name":"NVIDIA GeForce RTX 3070","vendor":4318,"device":9348,"at":[1,0,0]},"facts":{"gpu.api.vulkan":"1.4","gpu.serial":"x","gpu.vk.version":7}}""" + "\n{\"card\":";
        var cut = Heard(Lines(said), 0, null, null);
        if (cut.Ok || cut.Cards.Count != 1 || cut.Cards[0].Facts.ContainsKey("gpu.serial")) yield return "a worker's half-written answer was read wrong";
        var sheet = new FactSheet("gpu", "x", "x");
        FillFrom(sheet, all[0], all, new Dictionary<string, Result> { ["vulkan"] = cut });
        if (Fields.Contains("gpu.api.vulkan") && (sheet.Facts["gpu.api.vulkan"].ToString() != "1.4" || sheet.Has("gpu.vk.limits") || sheet.Has("gpu.cl.version"))) yield return "a crashed worker's answers weren't kept beside the reasons";
        if (Fields.Any(f => f != PhysX && !sheet.Facts.ContainsKey(f))) yield return "a graphics fact was left without a reason";
        var again = Kept(JsonNode.Parse(Keep(new Dictionary<string, Result> { ["vulkan"] = cut with { Ok = true } }).ToJsonString())!.AsObject());
        if (!again["vulkan"].Ok || again["vulkan"].Cards[0].Card != cut.Cards[0].Card || again["vulkan"].Cards[0].Facts["gpu.api.vulkan"]?.ToString() != "1.4") yield return "kept answers read back differently";
        if (Kept(new JsonObject { ["other"] = new JsonObject(), ["vulkan"] = "x" }).Count != 0) yield return "a spoiled file of kept answers was believed";
        // A PC with four cards, each with some 20 KB to say about Vulkan: all of it must come through.
        string Long(uint bus) => $$$"""{"card":{"name":"x","vendor":4318,"device":9348,"at":[{{{bus}}},0,0]},"facts":{"gpu.vk.extensions":["{{{new string('x', 20_000)}}}"]}}""" + "\n";
        var whole = Heard(Lines(UserProcess.Got(UserProcess.Drain(new MemoryStream(Encoding.UTF8.GetBytes(Long(1) + Long(2) + Long(3) + Long(4) + "{\"done\":true}\n"))))), 0, null, null);
        if (!whole.Ok || whole.Cards.Count != 4) yield return $"four cards' answers came through as {whole.Cards.Count}{(whole.Ok ? "" : ", cut off")}";
        // A number no computer holds, which would stop every part's facts from being sent.
        var endless = new FactSheet("gpu", "x", "x");
        Give(endless, "gpu.vk.queues", JsonNode.Parse("""{"cols":["a"],"rows":[[1e999]]}"""));
        string? stops = null;
        try { endless.ToJson().ToJsonString(); } catch (ArgumentException e) { stops = e.Message; }
        if (stops != null) yield return $"a worker's endless number can't be sent on: {stops}";
        // Another maker's card, and one with only Windows' basic driver.
        if (Reason(All.First(a => a.Name == "cuda"), null, igpu, all) != (No.Unsupported, "NVIDIA cards only")) yield return "CUDA on an Intel chip has the wrong reason";
        if (Reason(All[0], null, all[0] with { Basic = true }, all).Why != No.Driver) yield return "a card on the basic driver has the wrong reason";
        foreach (string f in Fields.Where(f => f != PhysX && OwnerOf(f) == null)) yield return $"nothing answers {f}";
        if (FieldsOf("d3d11").Any(f => !f.StartsWith("gpu.dx.1", StringComparison.Ordinal) && f != "gpu.api.directcompute")) yield return "a DirectX 12 fact is asked of DirectX 11";
        if (Displays().Any(d => d.Vendor == 0x1414)) yield return "Windows' software renderer is listed as a graphics card";
    }
}

/// Where a PCI device sits and how big its memory windows are, from Windows' own device list. Wakes nothing.
static class PciPlace
{
    [StructLayout(LayoutKind.Sequential)] struct Key { public Guid Fmtid; public uint Pid; }
    // devpkey.h: DEVPKEY_Device_BusNumber is 23 and DEVPKEY_Device_Address is 30 (device in the high word, function in the low).
    static readonly Guid Device = new("a45c254e-df1c-4efd-8020-67d146a850e0");

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Locate_DevNodeW(out uint node, string id, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_DevNode_PropertyW(uint node, ref Key key, out uint type, byte[] buffer, ref uint size, uint flags);
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_First_Log_Conf(out IntPtr conf, uint node, uint flags);
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_Next_Res_Des(out IntPtr next, IntPtr from, uint resource, out uint got, uint flags);
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_Res_Des_Data_Size(out uint size, IntPtr res, uint flags);
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_Res_Des_Data(IntPtr res, byte[] buffer, uint length, uint flags);
    [DllImport("cfgmgr32.dll")] static extern int CM_Free_Res_Des_Handle(IntPtr res);
    [DllImport("cfgmgr32.dll")] static extern int CM_Free_Log_Conf_Handle(IntPtr conf);

    static uint? Read(uint node, uint pid)
    {
        var key = new Key { Fmtid = Device, Pid = pid };
        var buf = new byte[4];
        uint size = 4;
        return CM_Get_DevNode_PropertyW(node, ref key, out _, buf, ref size, 0) == 0 && size == 4 ? BitConverter.ToUInt32(buf, 0) : null;
    }

    public static PciSpot? Of(string pnp)
    {
        if (CM_Locate_DevNodeW(out uint node, pnp, 0) != 0) return null;
        return Read(node, 23) is uint bus && Read(node, 30) is uint at && bus != uint.MaxValue ? new PciSpot(bus, at >> 16, at & 0xFFFF) : null;
    }

    /// The sizes of the card's memory windows, as text to compare: Resizable BAR turned on in the BIOS changes what some APIs answer.
    public static string Window(string pnp)
    {
        const uint ALLOC_LOG_CONF = 2, ResType_Mem = 1, ResType_MemLarge = 7;
        if (CM_Locate_DevNodeW(out uint node, pnp, 0) != 0 || CM_Get_First_Log_Conf(out IntPtr conf, node, ALLOC_LOG_CONF) != 0) return "";
        var sizes = new List<ulong>();
        try
        {
            foreach (uint kind in new[] { ResType_Mem, ResType_MemLarge })
            {
                IntPtr from = conf;
                for (int i = 0; i < 16 && CM_Get_Next_Res_Des(out IntPtr next, from, kind, out _, 0) == 0; i++)
                {
                    if (from != conf) CM_Free_Res_Des_Handle(from);
                    from = next;
                    // cfgmgr32.h MEM_DES and MEM_LARGE_DES: two DWORDs, then where the window starts and ends.
                    if (CM_Get_Res_Des_Data_Size(out uint size, next, 0) != 0 || size is < 24 or > 4096) continue;
                    var b = new byte[size];
                    if (CM_Get_Res_Des_Data(next, b, size, 0) == 0) sizes.Add(BitConverter.ToUInt64(b, 16) - BitConverter.ToUInt64(b, 8));
                }
                if (from != conf) CM_Free_Res_Des_Handle(from);
            }
        }
        finally { CM_Free_Log_Conf_Handle(conf); }
        return string.Join(",", sizes.Order());
    }
}

/// A copy of a sign-in as Windows gives it for everyday programs: the administrators group switched off, no special
/// rights, medium integrity.
static class EverydayToken
{
    /// Of the app's sign-in, or this program's own without one.
    public static SafeAccessTokenHandle Of(int? pid)
    {
        IntPtr process = IntPtr.Zero, own = IntPtr.Zero, medium = IntPtr.Zero;
        SafeAccessTokenHandle? token = null;
        try
        {
            if (pid is int p && (process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, p)) == IntPtr.Zero) throw Win("find the Rig app");
            if (!OpenProcessToken(pid == null ? GetCurrentProcess() : process, TOKEN_ASSIGN_PRIMARY | TOKEN_DUPLICATE | TOKEN_QUERY | TOKEN_ADJUST_DEFAULT, out own)) throw Win("read your Windows sign-in");
            if (!CreateRestrictedToken(own, DISABLE_MAX_PRIVILEGE | LUA_TOKEN, 0, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, out token)) throw Win("take the admin rights out of a sign-in");
            if (!ConvertStringSidToSidW("S-1-16-8192", out medium)) throw Win("take the admin rights out of a sign-in");
            var label = new SidAndAttributes { Sid = medium, Attributes = SE_GROUP_INTEGRITY };
            if (!SetTokenInformation(token, TokenIntegrityLevel, ref label, Marshal.SizeOf<SidAndAttributes>() + GetLengthSid(medium))) throw Win("take the admin rights out of a sign-in");
            // What the program makes must belong to the person: the administrators group, switched off, can't open it.
            using (var id = new WindowsIdentity(token.DangerousGetHandle()))
            {
                var acl = new RawAcl(GenericAcl.AclRevision, 2);
                foreach (var (sid, i) in new[] { id.User!, new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null) }.Select((s, i) => (s, i)))
                    acl.InsertAce(i, new CommonAce(AceFlags.None, AceQualifier.AccessAllowed, GENERIC_ALL, sid, false, null));
                Set(token, TokenDefaultDacl, acl.BinaryLength, b => acl.GetBinaryForm(b, 0));
                Set(token, TokenOwner, id.User!.BinaryLength, b => id.User!.GetBinaryForm(b, 0));
            }
            var made = token;
            token = null;
            return made;
        }
        finally
        {
            token?.Dispose();
            if (medium != IntPtr.Zero) LocalFree(medium);
            if (own != IntPtr.Zero) CloseHandle(own);
            if (process != IntPtr.Zero) CloseHandle(process);
        }
    }

    /// TOKEN_OWNER and TOKEN_DEFAULT_DACL are both one pointer to the thing itself.
    static unsafe void Set(SafeAccessTokenHandle token, int what, int length, Action<byte[]> write)
    {
        var bytes = new byte[length];
        write(bytes);
        fixed (byte* at = bytes)
        {
            IntPtr pointer = (IntPtr)at;
            if (!SetTokenInformation(token, what, ref pointer, IntPtr.Size)) throw Win("take the admin rights out of a sign-in");
        }
    }

    static RigException Win(string what) => new($"Rig couldn't {what} (Windows error {Marshal.GetLastWin32Error()}), so it didn't start the graphics makers' software.");

    [StructLayout(LayoutKind.Sequential)] struct SidAndAttributes { public IntPtr Sid; public uint Attributes; }
    const int PROCESS_QUERY_LIMITED_INFORMATION = 0x1000, TokenOwner = 4, TokenDefaultDacl = 6, TokenIntegrityLevel = 25, GENERIC_ALL = 0x10000000;
    const uint TOKEN_ASSIGN_PRIMARY = 1, TOKEN_DUPLICATE = 2, TOKEN_QUERY = 8, TOKEN_ADJUST_DEFAULT = 0x80, DISABLE_MAX_PRIVILEGE = 1, LUA_TOKEN = 4, SE_GROUP_INTEGRITY = 0x20;
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr memory);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool CreateRestrictedToken(IntPtr token, uint flags, int disableCount, IntPtr disable, int deleteCount, IntPtr delete, int restrictCount, IntPtr restrict, out SafeAccessTokenHandle made);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool ConvertStringSidToSidW(string text, out IntPtr sid);
    [DllImport("advapi32.dll")] static extern int GetLengthSid(IntPtr sid);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool SetTokenInformation(SafeAccessTokenHandle token, int what, ref SidAndAttributes label, int length);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool SetTokenInformation(SafeAccessTokenHandle token, int what, ref IntPtr pointer, int length);
}

/// A raw COM object: calls go through its table of functions by number, as the makers' headers order them.
static unsafe class Com
{
    public static void* Fn(IntPtr o, int slot) => (void*)(*(IntPtr**)o)[slot];
    public static void Free(IntPtr o) { if (o != IntPtr.Zero) ((delegate* unmanaged[Stdcall]<IntPtr, uint>)Fn(o, 2))(o); }
    /// The object as another of its interfaces, or zero.
    public static IntPtr As(IntPtr o, Guid iid)
    {
        IntPtr got = IntPtr.Zero;
        return ((delegate* unmanaged[Stdcall]<IntPtr, Guid*, IntPtr*, int>)Fn(o, 0))(o, &iid, &got) >= 0 ? got : IntPtr.Zero;
    }
}
