// The Safety tab's security check-up (`step.checkup`, packages/core/src/checkup.ts) and Scan now, the native op
// `defenderScan`.
//
// The read runs here, in the helper, with admin rights, because Defender's threat history and the hosts file need them.
// Only reads, and each part is read on its own: one Windows doesn't answer for is left out (the app says "not read"):
//   defender    MSFT_MpComputerStatus: real-time protection, running mode, last quick and full scan, definitions
//   threats     MSFT_MpThreatDetection joined to MSFT_MpThreat: name, severity, what Defender did, when, where
//   autoruns    services that start automatically, enabled scheduled tasks, the Run keys (the PC's and the person's,
//               less what Startup apps turned off) and both Startup folders, each with its program and who validly
//               signed that program (Signature.Signer: its own signature or Windows' catalog)
//   hosts       the hosts file's text, at most 64 KB. Rig never writes it (it's on the never list)
//   extensions  each Chrome, Edge, Brave and Firefox extension's own manifest in the person's profile folders: name,
//               version, permissions and whether it updates from the store. Never the browser's settings files
//   privacy     the apps Windows recorded using the camera and the microphone (CapabilityAccessManager), and when
//
// `defenderScan` runs Defender's own MpCmdRun.exe from Defender's folder with -Scan only: a quick scan, waited for, or a
// full scan, started in the background. Nothing else MpCmdRun does is reachable from the op, and there's nothing to undo.

using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using System.IO.Compression;
using System.Management;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static class Checkup
{
    const string DefenderNs = @"root\Microsoft\Windows\Defender";
    const int HostsMax = 64 << 10;

    /// Everything, read now. `owner` is the SID of the account the Rig app runs as, whose Run key, Startup folder,
    /// browser profiles and camera use are read; without it, this process's own.
    public static JsonObject Read(string? owner)
    {
        string? sid = Sid(owner);
        string? profile = Profile(sid);
        var o = new JsonObject();
        void Part(string key, Func<JsonNode?> read) { try { if (read() is JsonNode n) o[key] = n; } catch (Exception) { } }
        Part("defender", Defender);
        Part("threats", Threats);
        Part("autoruns", () => Autoruns(sid, profile));
        Part("hosts", () => Hosts() is string h ? JsonValue.Create(h) : null);
        Part("extensions", () => profile == null ? null : Extensions(profile));
        Part("privacy", () => Privacy(sid));
        return o;
    }

    static string? Sid(string? owner)
    {
        if (owner != null && Regex.IsMatch(owner, @"^S-1-5-21(-\d+){4}\z")) return owner;
        try { return System.Security.Principal.WindowsIdentity.GetCurrent().User?.Value; } catch { return null; }
    }

    static string? Profile(string? sid)
    {
        if (sid == null) return null;
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey($@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\{sid}", writable: false);
            if (k?.GetValue("ProfileImagePath") is not string p || p.Length == 0) return null;
            string full = Environment.ExpandEnvironmentVariables(p);
            return Path.IsPathFullyQualified(full) && Directory.Exists(full) ? full : null;
        }
        catch { return null; }
    }

    static List<ManagementBaseObject>? Query(string ns, string wql)
    {
        try
        {
            var options = new System.Management.EnumerationOptions { Timeout = TimeSpan.FromSeconds(15), ReturnImmediately = true, Rewindable = false };
            using var s = new ManagementObjectSearcher(new ManagementScope(ns), new ObjectQuery(wql), options);
            using var found = s.Get();
            return found.Cast<ManagementBaseObject>().ToList();
        }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException) { return null; }
    }

    static object? Prop(ManagementBaseObject o, string name) { try { return o[name]; } catch { return null; } }
    static string Text(object? v) => Clip(v?.ToString() ?? "", 260);
    static string Clip(string s, int max) { var t = new string(s.Where(c => !char.IsControl(c)).ToArray()).Trim(); return t.Length > max ? t[..max] : t; }
    static long? When(object? v) => v is string s ? Security.CimTime(s) : v is DateTime d ? new DateTimeOffset(d).ToUnixTimeMilliseconds() : null;

    // ----- Defender -----

    static JsonObject? Defender()
    {
        var s = Query(DefenderNs, "SELECT * FROM MSFT_MpComputerStatus")?.FirstOrDefault();
        if (s == null) return null;
        var o = new JsonObject();
        if (Prop(s, "RealTimeProtectionEnabled") is bool rt) o["realTime"] = rt;
        if (Text(Prop(s, "AMRunningMode")) is { Length: > 0 } mode) o["mode"] = mode;
        if (When(Prop(s, "QuickScanEndTime")) is long q) o["quickScanAt"] = q;
        if (When(Prop(s, "FullScanEndTime")) is long f) o["fullScanAt"] = f;
        if (When(Prop(s, "AntivirusSignatureLastUpdated")) is long u) o["signatureUpdatedAt"] = u;
        return o;
    }

    static JsonArray? Threats()
    {
        var detections = Query(DefenderNs, "SELECT * FROM MSFT_MpThreatDetection");
        if (detections == null) return null;
        var names = new Dictionary<long, (string Name, int Severity, bool Active)>();
        foreach (var t in Query(DefenderNs, "SELECT ThreatID, ThreatName, SeverityID, IsActive FROM MSFT_MpThreat") ?? [])
        {
            try { names[Convert.ToInt64(Prop(t, "ThreatID"), CultureInfo.InvariantCulture)] = (Text(Prop(t, "ThreatName")), Convert.ToInt32(Prop(t, "SeverityID") ?? 0, CultureInfo.InvariantCulture), Prop(t, "IsActive") is true); }
            catch (Exception e) when (e is FormatException or InvalidCastException or OverflowException) { }
        }
        // The newest detection of each threat says what Defender did last.
        var newest = new Dictionary<long, JsonObject>();
        foreach (var d in detections)
        {
            long id;
            try { id = Convert.ToInt64(Prop(d, "ThreatID"), CultureInfo.InvariantCulture); } catch { continue; }
            long at = When(Prop(d, "InitialDetectionTime")) ?? 0, changed = When(Prop(d, "LastThreatStatusChangeTime")) ?? at;
            if (newest.TryGetValue(id, out var was) && (was["changedAt"]?.GetValue<long>() ?? 0) >= changed) continue;
            names.TryGetValue(id, out var n);
            var o = new JsonObject { ["name"] = n.Name is { Length: > 0 } ? n.Name : $"Threat {id}", ["severity"] = n.Severity, ["active"] = n.Active, ["at"] = at, ["changedAt"] = changed };
            try { o["status"] = Convert.ToInt32(Prop(d, "ThreatStatusID") ?? 0, CultureInfo.InvariantCulture); } catch { }
            if (Prop(d, "Resources") is string[] res && res.FirstOrDefault() is string first)
                o["where"] = Clip(Regex.Replace(first, @"^[a-z]+:_", "", RegexOptions.IgnoreCase), 200);
            newest[id] = o;
        }
        return new JsonArray(newest.Values.OrderByDescending(o => o["changedAt"]?.GetValue<long>() ?? 0).Take(50).Select(o => (JsonNode)o).ToArray());
    }

    // ----- Starts by itself -----

    /// The program a command line starts: its quoted path, or the text up to ".exe"; environment names filled in, the
    /// person's own from their profile rather than the helper's.
    public static string? ProgramOf(string command, string? profile)
    {
        string c = command.Trim();
        if (c.Length == 0) return null;
        if (profile != null)
            c = Regex.Replace(c, "%(LOCALAPPDATA|APPDATA|USERPROFILE)%", m => m.Groups[1].Value.ToUpperInvariant() switch
            {
                "LOCALAPPDATA" => Path.Combine(profile, "AppData", "Local"),
                "APPDATA" => Path.Combine(profile, "AppData", "Roaming"),
                _ => profile,
            }, RegexOptions.IgnoreCase);
        c = Environment.ExpandEnvironmentVariables(c);
        string path;
        if (c.StartsWith('"')) { int end = c.IndexOf('"', 1); path = end > 1 ? c[1..end] : c.Trim('"'); }
        else
        {
            var m = Regex.Match(c, @"^.*?\.(exe|com|bat|cmd|dll|scr)\b", RegexOptions.IgnoreCase);
            path = m.Success ? m.Value : c.Split(' ')[0];
        }
        if (path.StartsWith(@"\??\", StringComparison.Ordinal)) path = path[4..];
        if (!Path.IsPathFullyQualified(path))
        {
            string sys = Path.Combine(Environment.SystemDirectory, path);
            path = File.Exists(sys) ? sys : File.Exists(sys + ".exe") ? sys + ".exe" : path;
        }
        return path.Length is > 0 and <= 260 ? path : null;
    }

    static readonly ConcurrentDictionary<string, string?> Signers = new(StringComparer.OrdinalIgnoreCase);

    static JsonArray Autoruns(string? sid, string? profile)
    {
        var found = new List<(string Kind, string Name, string Command, string Scope)>();
        // Services that start with Windows, less drivers and disabled ones. A shared svchost service's own DLL is what runs.
        try
        {
            using var all = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services", writable: false);
            foreach (string name in all?.GetSubKeyNames() ?? [])
            {
                try
                {
                    using var k = all!.OpenSubKey(name, writable: false);
                    if (k?.GetValue("Type") is not int type || (type & 0x30) == 0 || k.GetValue("Start") is not int start || start != 2) continue;
                    if (k.GetValue("ImagePath", null, RegistryValueOptions.DoNotExpandEnvironmentNames) is not string image) continue;
                    string command = image;
                    if (image.Contains("svchost.exe", StringComparison.OrdinalIgnoreCase))
                    {
                        using var p = k.OpenSubKey("Parameters", writable: false);
                        if (p?.GetValue("ServiceDll", null, RegistryValueOptions.DoNotExpandEnvironmentNames) is string dll) command = $"\"{Environment.ExpandEnvironmentVariables(dll)}\"";
                    }
                    string shown = k.GetValue("DisplayName") is string dn && !dn.StartsWith('@') ? dn : name;
                    found.Add(("service", shown, command, "pc"));
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException) { }
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException) { }
        // Run keys: the PC's, its 32-bit view, and the person's own; less what Startup apps in Settings turned off.
        void Run(RegistryKey? root, string path, string approved, string scope)
        {
            if (root == null) return;
            try
            {
                using var k = root.OpenSubKey(path, writable: false);
                using var off = root.OpenSubKey(approved, writable: false);
                foreach (string v in k?.GetValueNames() ?? [])
                {
                    if (k!.GetValue(v, null, RegistryValueOptions.DoNotExpandEnvironmentNames) is not string cmd) continue;
                    if (off?.GetValue(v) is byte[] b && b.Length > 0 && (b[0] & 1) == 1) continue;
                    found.Add(("run", v.Length > 0 ? v : "(unnamed)", cmd, scope));
                }
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException) { }
        }
        const string RunKey = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run", Approved = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
        Run(Registry.LocalMachine, RunKey, Approved, "pc");
        Run(Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run", @"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32", "pc");
        using (var user = sid != null ? Registry.Users.OpenSubKey(sid, writable: false) : null) Run(user, RunKey, Approved, "you");
        // Startup folders: each shortcut's target.
        string programData = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
        foreach (var (dir, scope) in new[] { (Path.Combine(programData, @"Microsoft\Windows\Start Menu\Programs\StartUp"), "pc"), (profile == null ? "" : Path.Combine(profile, @"AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup"), "you") })
        {
            try
            {
                if (dir.Length == 0 || !Directory.Exists(dir)) continue;
                foreach (var f in Directory.EnumerateFiles(dir).Take(50))
                {
                    if (Path.GetFileName(f).Equals("desktop.ini", StringComparison.OrdinalIgnoreCase)) continue;
                    string target = f.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase) ? ShortcutTarget(f) ?? f : f;
                    found.Add(("startup", Path.GetFileNameWithoutExtension(f), $"\"{target}\"", scope));
                }
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        found.AddRange(Tasks());
        // Who signed each program, in parallel: a catalog lookup takes a moment each.
        var rows = new JsonObject?[found.Count];
        Parallel.For(0, Math.Min(found.Count, 600), new ParallelOptions { MaxDegreeOfParallelism = 4 }, i =>
        {
            var (kind, name, command, scope) = found[i];
            string? path = ProgramOf(command, profile);
            var o = new JsonObject { ["kind"] = kind, ["name"] = Clip(name, 120), ["scope"] = scope };
            if (path != null)
            {
                o["path"] = path;
                if (!File.Exists(path)) o["gone"] = true;
                else if (Signers.GetOrAdd(path, p => Signature.Signer(p)) is { Length: > 0 } signer) o["signer"] = signer;
            }
            rows[i] = o;
        });
        return new JsonArray(rows.Where(r => r != null).Select(r => (JsonNode)r!).ToArray());
    }

    static string? ShortcutTarget(string lnk)
    {
        object? shell = null;
        try
        {
            var type = Type.GetTypeFromProgID("WScript.Shell");
            if (type == null) return null;
            shell = Activator.CreateInstance(type);
            var sc = shell!.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, [lnk]);
            string? target = sc?.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, sc, null) as string;
            if (sc != null) Marshal.ReleaseComObject(sc);
            return string.IsNullOrWhiteSpace(target) ? null : target;
        }
        catch (Exception e) when (e is COMException or TargetInvocationException or UnauthorizedAccessException) { return null; }
        finally { if (shell != null) Marshal.ReleaseComObject(shell); }
    }

    /// Enabled scheduled tasks that start a program, by their path in Task Scheduler, at most 400.
    static List<(string, string, string, string)> Tasks()
    {
        var out_ = new List<(string, string, string, string)>();
        object? service = null;
        static object? Get(object o, string m, params object?[] a) => o.GetType().InvokeMember(m, BindingFlags.GetProperty, null, o, a);
        static object? Call(object o, string m, params object?[] a) => o.GetType().InvokeMember(m, BindingFlags.InvokeMethod, null, o, a);
        try
        {
            var type = Type.GetTypeFromProgID("Schedule.Service");
            if (type == null) return out_;
            service = Activator.CreateInstance(type)!;
            Call(service, "Connect");
            var folders = new Stack<object>();
            folders.Push(Call(service, "GetFolder", "\\")!);
            while (folders.Count > 0 && out_.Count < 400)
            {
                var folder = folders.Pop();
                try
                {
                    var subs = Call(folder, "GetFolders", 0)!;
                    int n = Convert.ToInt32(Get(subs, "Count"), CultureInfo.InvariantCulture);
                    for (int i = 1; i <= n; i++) folders.Push(Get(subs, "Item", i)!);
                    var tasks = Call(folder, "GetTasks", 1)!; // TASK_ENUM_HIDDEN
                    int m = Convert.ToInt32(Get(tasks, "Count"), CultureInfo.InvariantCulture);
                    for (int i = 1; i <= m && out_.Count < 400; i++)
                    {
                        try
                        {
                            var t = Get(tasks, "Item", i)!;
                            if (Get(t, "Enabled") is not true) continue;
                            var actions = Get(Get(t, "Definition")!, "Actions")!;
                            int a = Convert.ToInt32(Get(actions, "Count"), CultureInfo.InvariantCulture);
                            for (int j = 1; j <= a; j++)
                            {
                                var act = Get(actions, "Item", j)!;
                                if (Convert.ToInt32(Get(act, "Type"), CultureInfo.InvariantCulture) != 0) continue; // TASK_ACTION_EXEC
                                if (Get(act, "Path") is string p && p.Length > 0) { out_.Add(("task", Get(t, "Path")?.ToString()?.TrimStart('\\') ?? "", $"\"{p.Trim('"')}\"", "pc")); break; }
                            }
                        }
                        catch (Exception e) when (e is COMException or TargetInvocationException or InvalidCastException) { }
                    }
                }
                catch (Exception e) when (e is COMException or TargetInvocationException) { }
            }
        }
        catch (Exception e) when (e is COMException or TargetInvocationException or UnauthorizedAccessException) { }
        finally { if (service != null) Marshal.ReleaseComObject(service); }
        return out_;
    }

    // ----- Hosts file -----

    static string? Hosts()
    {
        string path = Path.Combine(Environment.SystemDirectory, @"drivers\etc\hosts");
        if (!File.Exists(path)) return "";
        using var s = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        var buf = new byte[Math.Min(s.Length, HostsMax)];
        s.ReadExactly(buf);
        return System.Text.Encoding.UTF8.GetString(buf);
    }

    // ----- Browser extensions -----

    static readonly (string Browser, string Folder)[] Chromium = [("Chrome", @"Google\Chrome\User Data"), ("Edge", @"Microsoft\Edge\User Data"), ("Brave", @"BraveSoftware\Brave-Browser\User Data")];
    static readonly Regex StoreUpdate = new(@"^https://(clients2\.google\.com/service/update2/crx|edge\.microsoft\.com/extensionwebstorebase/)", RegexOptions.IgnoreCase);

    static JsonArray Extensions(string profile)
    {
        var rows = new List<JsonObject>();
        var seen = new HashSet<string>();
        string local = Path.Combine(profile, "AppData", "Local"), roaming = Path.Combine(profile, "AppData", "Roaming");
        foreach (var (browser, folder) in Chromium)
        {
            string root = Path.Combine(local, folder);
            if (!Directory.Exists(root)) continue;
            foreach (var prof in SafeDirs(root).Where(d => Regex.IsMatch(Path.GetFileName(d), @"^(Default|Profile \d{1,3})\z")))
            {
                foreach (var ext in SafeDirs(Path.Combine(prof, "Extensions")).Take(80))
                {
                    string id = Path.GetFileName(ext);
                    if (!Regex.IsMatch(id, @"^[a-p]{32}\z") || !seen.Add($"{browser}/{id}")) continue;
                    string? version = SafeDirs(ext).OrderByDescending(d => File.GetLastWriteTimeUtc(d)).FirstOrDefault();
                    if (version == null) continue;
                    if (ChromiumManifest(browser, id, version) is JsonObject o) rows.Add(o);
                    if (rows.Count >= 80) break;
                }
            }
        }
        string fox = Path.Combine(roaming, @"Mozilla\Firefox\Profiles");
        foreach (var prof in SafeDirs(fox))
        {
            string dir = Path.Combine(prof, "extensions");
            if (!Directory.Exists(dir)) continue;
            foreach (var xpi in Directory.EnumerateFiles(dir, "*.xpi").Take(60))
                if (seen.Add("Firefox/" + Path.GetFileName(xpi)) && FirefoxManifest(xpi) is JsonObject o) rows.Add(o);
        }
        return new JsonArray(rows.Take(100).Select(r => (JsonNode)r).ToArray());
    }

    static IEnumerable<string> SafeDirs(string dir)
    {
        try { return Directory.Exists(dir) ? Directory.GetDirectories(dir) : []; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return []; }
    }

    static JsonObject? ChromiumManifest(string browser, string id, string dir)
    {
        try
        {
            string file = Path.Combine(dir, "manifest.json");
            if (!File.Exists(file) || new FileInfo(file).Length > 1 << 20) return null;
            var m = JsonNode.Parse(File.ReadAllText(file), documentOptions: new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true }) as JsonObject;
            if (m == null) return null;
            string name = Message(m["name"]?.ToString() ?? "", m["default_locale"]?.ToString(), loc => Path.Combine(dir, "_locales", loc, "messages.json"), File.Exists, File.ReadAllText);
            return Row(browser, id, name, m, m["update_url"]?.ToString() is string u && StoreUpdate.IsMatch(u));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException) { return null; }
    }

    static JsonObject? FirefoxManifest(string xpi)
    {
        try
        {
            if (new FileInfo(xpi).Length > 64 << 20) return null;
            using var zip = ZipFile.OpenRead(xpi);
            string Read(string n) { using var r = new StreamReader(zip.GetEntry(n)!.Open()); return r.ReadToEnd(); }
            var entry = zip.GetEntry("manifest.json");
            if (entry == null || entry.Length > 1 << 20) return null;
            var m = JsonNode.Parse(Read("manifest.json"), documentOptions: new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true }) as JsonObject;
            if (m == null) return null;
            string id = m["browser_specific_settings"]?["gecko"]?["id"]?.ToString() ?? m["applications"]?["gecko"]?["id"]?.ToString() ?? Path.GetFileNameWithoutExtension(xpi);
            string name = Message(m["name"]?.ToString() ?? "", m["default_locale"]?.ToString(), loc => $"_locales/{loc}/messages.json", n => zip.GetEntry(n) != null, Read);
            // Firefox runs only extensions Mozilla signed; one listed on its store carries Mozilla's signature file.
            return Row("Firefox", id, name, m, zip.GetEntry("META-INF/mozilla.rsa") != null || zip.GetEntry("META-INF/cose.sig") != null);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException or InvalidDataException or InvalidOperationException or NullReferenceException) { return null; }
    }

    /// A manifest's "__MSG_name__" from its default locale's messages, else the text as it is.
    static string Message(string name, string? locale, Func<string, string> at, Func<string, bool> exists, Func<string, string> read)
    {
        var m = Regex.Match(name, @"^__MSG_(\w+)__\z");
        if (!m.Success) return name;
        foreach (string loc in new[] { locale ?? "", "en", "en_US" }.Where(l => Regex.IsMatch(l, @"^[A-Za-z_]{2,8}\z")).Distinct())
        {
            try
            {
                string file = at(loc);
                if (!exists(file)) continue;
                if (JsonNode.Parse(read(file), documentOptions: new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true }) is JsonObject msgs)
                    foreach (var kv in msgs)
                        if (string.Equals(kv.Key, m.Groups[1].Value, StringComparison.OrdinalIgnoreCase) && kv.Value?["message"]?.ToString() is string s) return s;
            }
            catch (Exception e) when (e is IOException or JsonException or InvalidOperationException) { }
        }
        return name;
    }

    static JsonObject? Row(string browser, string id, string name, JsonObject m, bool store)
    {
        name = Clip(name, 80);
        if (name.Length == 0 || name.StartsWith("__MSG_", StringComparison.Ordinal)) return null;
        var perms = new List<string>();
        void Take(JsonNode? n) { if (n is JsonArray a) foreach (var p in a) if (p is JsonValue v && v.TryGetValue(out string? s) && s.Length <= 80) perms.Add(s); }
        Take(m["permissions"]);
        Take(m["host_permissions"]);
        if (m["content_scripts"] is JsonArray cs) foreach (var c in cs) Take(c?["matches"]);
        return new JsonObject
        {
            ["browser"] = browser, ["id"] = Clip(id, 80), ["name"] = name, ["version"] = Clip(m["version"]?.ToString() ?? "", 30),
            ["permissions"] = new JsonArray(perms.Distinct().Take(60).Select(p => (JsonNode)p).ToArray()), ["store"] = store,
        };
    }

    // ----- Camera and microphone -----

    static JsonArray? Privacy(string? sid)
    {
        if (sid == null) return null;
        using var user = Registry.Users.OpenSubKey($@"{sid}\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore", writable: false);
        if (user == null) return null;
        var rows = new JsonArray();
        foreach (var (key, what) in new[] { ("webcam", "camera"), ("microphone", "microphone") })
        {
            using var k = user.OpenSubKey(key, writable: false);
            if (k == null) continue;
            void Add(RegistryKey parent, string sub, bool packaged)
            {
                using var a = parent.OpenSubKey(sub, writable: false);
                if (a?.GetValue("LastUsedTimeStart") is not long start || start <= 0) return;
                long stop = a.GetValue("LastUsedTimeStop") is long s ? s : 0;
                var o = new JsonObject { ["what"] = what, ["app"] = Clip(sub, 300), ["packaged"] = packaged };
                try { o["lastUsedAt"] = DateTimeOffset.FromFileTime(Math.Max(start, stop)).ToUnixTimeMilliseconds(); } catch (ArgumentOutOfRangeException) { }
                if (stop == 0 || stop < start) o["inUse"] = true;
                if (rows.Count < 120) rows.Add(o);
            }
            foreach (string sub in k.GetSubKeyNames()) if (sub != "NonPackaged") Add(k, sub, true);
            using var np = k.OpenSubKey("NonPackaged", writable: false);
            if (np != null) foreach (string sub in np.GetSubKeyNames()) Add(np, sub, false);
        }
        return rows;
    }

    // ----- Self-test -----

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        try
        {
            string sys = Environment.SystemDirectory;
            if (ProgramOf("\"C:\\Program Files\\App\\app.exe\" --tray", null) != @"C:\Program Files\App\app.exe") problems.Add("a quoted Run line's program read wrong");
            if (ProgramOf(@"C:\Tools\tool.exe /start", null) != @"C:\Tools\tool.exe") problems.Add("an unquoted Run line's program read wrong");
            if (ProgramOf(@"%LOCALAPPDATA%\Discord\Update.exe --processStart Discord.exe", @"C:\Users\Alex") != @"C:\Users\Alex\AppData\Local\Discord\Update.exe") problems.Add("the person's own folders in a Run line didn't read from their profile");
            if (ProgramOf("rundll32.exe shell32.dll,Control_RunDLL", null) != Path.Combine(sys, "rundll32.exe")) problems.Add("a program named without its folder wasn't found in System32");
            // A live read: every part answers on Windows with Defender, and nothing in it throws.
            var r = Read(null);
            if (r["autoruns"] is not JsonArray runs || runs.Count == 0) problems.Add("nothing that starts by itself was read on this PC");
            else if (!runs.OfType<JsonObject>().Any(o => o["signer"]?.ToString()?.StartsWith("Microsoft", StringComparison.Ordinal) == true)) problems.Add("no program that starts by itself read as signed by Microsoft");
            if (r["hosts"] is not JsonValue) problems.Add("the hosts file wasn't read");
        }
        catch (Exception e) { problems.Add($"checkup self-test hit a problem: {e.Message}"); }
        foreach (var p in DefenderScanStep.SelfChecks()) problems.Add(p);
        return problems;
    }
}

/// Scan now: Defender's own MpCmdRun.exe with -Scan, a quick scan waited for or a full scan started in the background.
sealed class DefenderScanStep : INativeStep
{
    public const string OpName = "defenderScan";
    public const string NoUndo = "There's nothing to undo: a scan only looks. A file Defender quarantined can be restored in Windows Security, Protection history.";
    const string Why = "Only looks. Defender quarantines anything it finds, as it always does, and there's nothing for Rig to undo: a quarantined file can be restored in Windows Security, Protection history.";

    public string Name => OpName;
    public bool Admin => true;
    public int TimeoutMs => 35 * 60_000;
    static long fullStartedAt;

    public NativeCheck Check(JsonObject op)
    {
        string scan = op["scan"] is JsonValue v && v.TryGetValue(out string? s) ? s : "";
        if (scan is not ("quick" or "full")) throw new RigException("scan must be quick or full.");
        // A scan only looks, like drive care's error scan: tier 1, as defenderScanRule in packages/core/src/checkup.ts.
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["scan"] = scan }, 1, [Why], []);
    }

    /// Defender's own program, from the folder Defender says it runs from, else Program Files. Never one on the PATH.
    static string MpCmdRun()
    {
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows Defender", writable: false);
            if (k?.GetValue("InstallLocation") is string dir && dir.Length > 3 && Path.IsPathFullyQualified(dir))
            {
                string p = Path.Combine(dir, "MpCmdRun.exe");
                if (File.Exists(p)) return p;
            }
        }
        catch { }
        string fallback = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Windows Defender", "MpCmdRun.exe");
        return File.Exists(fallback) ? fallback : throw new RigException("Microsoft Defender's scanner isn't on this PC, so Rig can't scan with it. Another antivirus may be in charge: scan with that one.");
    }

    static string Stamp(long ms) => DateTimeOffset.FromUnixTimeMilliseconds(ms).ToLocalTime().ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);

    public string Preview(JsonObject op)
    {
        bool quick = op["scan"]?.ToString() == "quick";
        using var q = new ManagementObjectSearcher(@"root\Microsoft\Windows\Defender", "SELECT * FROM MSFT_MpComputerStatus");
        ManagementBaseObject? s;
        try { s = q.Get().Cast<ManagementBaseObject>().FirstOrDefault(); }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException) { s = null; }
        if (s == null) throw new RigException("Microsoft Defender didn't answer, so Rig can't scan with it. Another antivirus may be in charge: scan with that one.");
        long? last = Security.CimTime(s[quick ? "QuickScanEndTime" : "FullScanEndTime"]?.ToString() ?? "");
        int found = 0;
        try
        {
            using var t = new ManagementObjectSearcher(@"root\Microsoft\Windows\Defender", "SELECT ThreatID FROM MSFT_MpThreatDetection");
            found = t.Get().Cast<ManagementBaseObject>().Select(o => o["ThreatID"]?.ToString()).Distinct().Count();
        }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException) { }
        string threats = $"{found} {(found == 1 ? "threat" : "threats")} found";
        long started = Interlocked.Read(ref fullStartedAt);
        if (!quick && started > (last ?? 0) && DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - started < 6 * 3_600_000) return $"Full scan started {Stamp(started)}; {threats}";
        return $"{(quick ? "Last quick scan" : "Last full scan")} {(last is long l ? Stamp(l) : "never")}; {threats}";
    }

    public JsonObject Apply(JsonObject op)
    {
        bool quick = op["scan"]?.ToString() == "quick";
        var psi = new ProcessStartInfo(MpCmdRun()) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = Environment.SystemDirectory };
        foreach (var a in new[] { "-Scan", "-ScanType", quick ? "1" : "2" }) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi) ?? throw new RigException("Windows didn't start Defender's scanner.");
        var output = p.StandardOutput.ReadToEndAsync();
        _ = p.StandardError.ReadToEndAsync();
        if (!quick)
        {
            // A full scan runs on in the background; a scanner that stops at once with an error says so here.
            if (p.WaitForExit(8_000) && p.ExitCode is not (0 or 2)) throw new RigException($"Defender didn't start the full scan (code {p.ExitCode}).");
            Interlocked.Exchange(ref fullStartedAt, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            return new JsonObject { ["started"] = true };
        }
        if (!p.WaitForExit(30 * 60_000)) throw new RigException("Defender's quick scan didn't finish in 30 minutes, so Rig stopped waiting. It may still be scanning in the background.");
        // MpCmdRun ends with 0 when it found nothing and 2 when it found something and dealt with it.
        if (p.ExitCode is not (0 or 2)) throw new RigException($"Defender's scan stopped with code {p.ExitCode}. Try again, or scan from Windows Security.");
        return new JsonObject { ["found"] = p.ExitCode == 2 };
    }

    public string? Verify(JsonObject op) => null;

    public void Undo(JsonObject op, JsonObject back) => throw new RigException(NoUndo);

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new DefenderScanStep();
        try
        {
            var kept = step.Check(new JsonObject { ["name"] = OpName, ["scan"] = "quick", ["args"] = "-Restore -Name x" });
            if (kept.Op.Count != 2 || kept.Op["args"] != null || kept.Tier != 1 || kept.Touches.Count != 0) problems.Add("defenderScan's check kept more than the kind of scan, or isn't tier 1");
            foreach (var s in new[] { "offline", "", "-Restore", "QUICK" })
            {
                try { step.Check(new JsonObject { ["name"] = OpName, ["scan"] = s }); problems.Add($"defenderScan took scan '{s}'"); }
                catch (RigException) { }
            }
            try { step.Undo(kept.Op, []); problems.Add("defenderScan's undo didn't refuse"); } catch (RigException) { }
            // On a PC with Defender, its last scans read without error, in the line the app reads.
            try
            {
                string line = step.Preview(kept.Op);
                if (!Regex.IsMatch(line, @"^Last quick scan (\d{4}-\d{2}-\d{2} \d{2}:\d{2}|never); \d+ threats? found\z")) problems.Add($"defenderScan read Defender as \"{line}\"");
            }
            catch (RigException e) when (e.Message.StartsWith("Microsoft Defender didn't answer", StringComparison.Ordinal)) { }
        }
        catch (Exception e) { problems.Add($"defenderScan self-test hit a problem: {e.Message}"); }
        return problems;
    }
}
