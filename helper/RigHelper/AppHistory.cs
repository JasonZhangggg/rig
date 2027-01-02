// What each app used over the past weeks, as Windows itself counted it (AppsUsedRead in packages/core/src/appMore.ts):
// processor time, what it read and wrote, and what it moved over the network. It's the record behind Task Manager's App
// history: Windows' System Resource Usage Monitor keeps it, a row an hour for each app, for about a month.
//
// Windows holds its file open, so Rig reads a copy, in a folder only administrators can open: a plain copy where Windows
// allows one, else one from a snapshot of the drive, made by Windows' own esentutl. Such a copy is of a file in use, so
// Windows' own tool finishes it from its logs before it's read. Windows' file is only ever read. The copy is kept ten
// minutes at most, so another stretch of time is quick, and goes when the helper does. Only this person's apps and Windows'
// own are counted: another account's use of the PC is theirs.

using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static class AppHistory
{
    const string Folder = @"sru", File0 = "SRUDB.dat", Prefix = "rig-sru-";
    const string AppUse = "{D10CA2FE-6FCF-4F6D-848E-B2E99266FA89}", NetUse = "{973F5D5C-1D90-4944-BE8E-24B94231A174}", Ids = "SruDbIdMapTable";
    static readonly TimeSpan Keep = TimeSpan.FromMinutes(10), Again = TimeSpan.FromMinutes(5);
    /// All of it together, well inside the app's wait for an answer.
    static readonly TimeSpan Budget = TimeSpan.FromSeconds(75);
    const int MaxApps = 400;

    public sealed record UsedDto(string Key, string Name, string? Exe, string? Icon, double CpuS, double? FrontS, double ReadMb, double WriteMb, double DownMb, double UpMb);

    static readonly object gate = new();
    static string? copy;
    static long copied, failed;
    static Timer? expiry;
    static bool atExit;
    /// What it took, or why it couldn't, for the self-test.
    static string how = "";

    /// `{ from, to, apps }` for what was used between `from` and `to`, where the answer's own `from` and `to` are the whole
    /// stretch Windows' record covers. Null when Windows keeps none here or it can't be read.
    public static JsonNode? Read(JsonNode? p, string? owner)
    {
        double from = Json.Num(p?["from"], 0), to = Json.Num(p?["to"], double.MaxValue);
        lock (gate)
        {
            if (Copy() is not string file) return null;
            try
            {
                var (oldest, newest, apps) = Used(file, owner ?? Person.Mine(), from, to);
                return newest == 0 ? null : new JsonObject { ["from"] = oldest, ["to"] = newest, ["apps"] = new JsonArray(apps.Select(a => Json.From(a)).ToArray()) };
            }
            catch (Exception e) when (e is EsentException or IOException or UnauthorizedAccessException) { how += $"; it can't be read ({e.Message})"; Drop(); failed = Stopwatch.GetTimestamp(); return null; }
        }
    }

    static readonly object asking = new();
    static Task<JsonNode?>? job;
    static string asked = "";
    static long answered;

    /// `Read`, away from the helper's one line of answers: a first read can take many seconds, and the readings, the apps and
    /// any change waiting behind it would stand still. `{ reading: true }` until it's done, and the app asks again.
    public static JsonNode? Ask(JsonNode? p, string? owner)
    {
        string key = $"{owner}|{Json.Num(p?["from"], 0)}|{Json.Num(p?["to"], double.MaxValue)}";
        lock (asking)
        {
            bool mine = job != null && asked == key && (!job.IsCompleted || Stopwatch.GetElapsedTime(answered) < Again);
            if (!mine)
            {
                // One at a time: another stretch waits for the one being read.
                if (job is { IsCompleted: false }) return new JsonObject { ["reading"] = true };
                var what = p?.DeepClone();
                asked = key;
                job = Task.Run(() => { try { return Read(what, owner); } finally { answered = Stopwatch.GetTimestamp(); } });
            }
            try { return job!.Wait(300) ? job.Result?.DeepClone() : new JsonObject { ["reading"] = true }; }
            catch (AggregateException e) { job = null; throw new RigException($"Windows' record of what apps used can't be read: {e.InnerException?.Message}"); }
        }
    }

    // ----- The copy -----

    static string? Copy()
    {
        if (copy != null && Stopwatch.GetElapsedTime(copied) < Keep && File.Exists(copy)) return copy;
        Drop();
        if (failed != 0 && Stopwatch.GetElapsedTime(failed) < Again) return null;
        string source = Path.Combine(Environment.SystemDirectory, Folder);
        how = "";
        if (!Native.IsAdmin()) { how = "no admin rights"; return null; }
        if (!File.Exists(Path.Combine(source, File0))) { how = "this PC keeps no such record"; return null; }
        var clock = Stopwatch.StartNew();
        string dir = Path.Combine(Path.GetTempPath(), Prefix + Guid.NewGuid().ToString("N"));
        try
        {
            // One left by a helper that was killed.
            foreach (string old in Directory.EnumerateDirectories(Path.GetTempPath(), Prefix + "*")) try { Directory.Delete(old, true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            var only = new DirectorySecurity();
            only.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
            foreach (var who in new[] { WellKnownSidType.BuiltinAdministratorsSid, WellKnownSidType.LocalSystemSid })
                only.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(who, null), FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
            only.CreateDirectory(dir);
            string file = Path.Combine(dir, File0);
            if (!Whole(source, dir, file, clock)) throw new IOException("no copy could be made");
            copy = file;
            copied = Stopwatch.GetTimestamp();
            failed = 0;
            how += $", {new FileInfo(file).Length >> 20} MB in {clock.Elapsed.TotalSeconds:0.0} s";
            expiry = new Timer(_ => { lock (gate) if (copy == file) Drop(); }, null, Keep, Timeout.InfiniteTimeSpan);
            if (!atExit) { atExit = true; AppDomain.CurrentDomain.ProcessExit += (_, _) => Drop(); }
            return file;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.ComponentModel.Win32Exception)
        {
            how += $"; {e.Message}, after {clock.Elapsed.TotalSeconds:0.0} s";
            failed = Stopwatch.GetTimestamp();
            try { Directory.Delete(dir, true); } catch (Exception x) when (x is IOException or UnauthorizedAccessException) { }
            return null;
        }
    }

    static void Drop()
    {
        expiry?.Dispose();
        expiry = null;
        if (copy == null) return;
        try { Directory.Delete(Path.GetDirectoryName(copy)!, true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        copy = null;
    }

    /// Puts a copy in `file` that can be opened. Each way ends with the same question, whether it's whole, since a copy of a
    /// file in use has changes still waiting in its logs.
    static bool Whole(string source, string dir, string file, Stopwatch clock, bool snapshot = false)
    {
        string from = Path.Combine(source, File0);
        if (!snapshot && Plain(from, file)) { how = "a plain copy"; Logs(source, dir); }
        else
        {
            string said = Tool(clock, "/y", from, "/vss", "/d", file, "/o");
            if (!File.Exists(file)) { how = $"no snapshot ({said})"; return false; }
            how = "a copy from a snapshot";
            Logs(source, dir);
        }
        if (Clean(file)) return true;
        // Finished from the logs, for a database that's here now and not where they say.
        Tool(clock, "/r", "SRU", "/i", "/l" + dir, "/s" + dir, "/d" + dir, "/o");
        if (Clean(file)) { how += ", finished from its logs"; return true; }
        // Without its last logs: what they held, at most the last hour, is left out.
        string mended = Tool(clock, "/p", file, "/o");
        if (Clean(file)) { how += ", mended"; return true; }
        how += $", but it couldn't be finished ({mended})";
        return false;

        void Logs(string at, string to)
        {
            foreach (string log in Directory.EnumerateFiles(at).Where(f => Regex.IsMatch(Path.GetFileName(f), @"^SRU([0-9A-F]{4,8})?\.(log|chk)$", RegexOptions.IgnoreCase)))
            {
                string mine = Path.Combine(to, Path.GetFileName(log));
                if (!Plain(log, mine) && clock.Elapsed < Budget / 2) Tool(clock, "/y", log, "/vss", "/d", mine, "/o");
            }
        }
    }

    static bool Plain(string from, string to)
    {
        try
        {
            using var r = new FileStream(from, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 20, FileOptions.SequentialScan);
            using var w = new FileStream(to, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 20);
            r.CopyTo(w);
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { try { File.Delete(to); } catch (IOException) { } return false; }
    }

    /// Whether a copy was closed properly, from its own first page: the state is 3 when it was, at byte 52.
    static bool Clean(string file)
    {
        try
        {
            using var f = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            var head = new byte[56];
            f.ReadExactly(head);
            return BitConverter.ToUInt32(head, 4) == 0x89ABCDEF && BitConverter.ToInt32(head, 52) == 3;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return false; }
    }

    /// Runs Windows' own database tool, and gives its last line when it fails.
    static string Tool(Stopwatch clock, params string[] args)
    {
        double left = (Budget - clock.Elapsed).TotalMilliseconds;
        if (left < 1000) return "no time left";
        var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "esentutl.exe")) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = Environment.SystemDirectory };
        foreach (string a in args) start.ArgumentList.Add(a);
        using var p = Process.Start(start)!;
        var said = new StringBuilder();
        p.OutputDataReceived += (_, e) => { lock (said) said.AppendLine(e.Data); };
        p.BeginOutputReadLine();
        p.BeginErrorReadLine();
        if (!p.WaitForExit((int)left)) { try { p.Kill(); } catch (InvalidOperationException) { } return "it took too long"; }
        p.WaitForExit();
        lock (said) return p.ExitCode == 0 ? "done" : $"{p.ExitCode}: {said.ToString().Split('\n').Select(l => l.Trim()).LastOrDefault(l => l.Length > 0)}";
    }

    // ----- What's in it -----

    sealed class Sum { public double Front, Back, Read, Write, Down, Up; public string? Path, Package, Shown; }

    static (long From, long To, List<UsedDto> Apps) Used(string file, string owner, double from, double to)
    {
        using var db = new EsentFile(file, Path.GetDirectoryName(file)!);
        var names = new Dictionary<long, string>();
        var others = new HashSet<long>();
        db.Rows(Ids, ["IdType", "IdIndex", "IdBlob"], r =>
        {
            if (r.Whole(1) is not long id) return;
            var blob = r.Bytes(2);
            // 3 is an account, by its SID. The rest are programs, services and Store apps, by name.
            if (r.Whole(0) == 3) { if (Sid(blob) is string sid && IsPerson(sid) && sid != owner) others.Add(id); }
            else if (blob.Length > 2) names[id] = Encoding.Unicode.GetString(blob).TrimEnd('\0');
        });
        double hz = BaseHz();
        DateTime oldest = DateTime.MaxValue, newest = DateTime.MinValue;
        var by = new Dictionary<string, Sum>(StringComparer.OrdinalIgnoreCase);
        var keys = new Dictionary<long, (string Key, string? Path, string? Package, string Shown)?>();
        Sum? At(EsentFile.Row r)
        {
            if (r.Time(0) is not DateTime at) return null;
            if (at < oldest) oldest = at;
            if (at > newest) newest = at;
            double ms = new DateTimeOffset(at).ToUnixTimeMilliseconds();
            if (ms < from || ms > to || r.Whole(1) is not long id || r.Whole(2) is long who && others.Contains(who)) return null;
            if (!keys.TryGetValue(id, out var key)) keys[id] = key = names.TryGetValue(id, out string? name) ? KeyOf(name) : null;
            if (key is not var (k, path, package, shown)) return null;
            if (!by.TryGetValue(k, out var sum)) by[k] = sum = new();
            sum.Path ??= path;
            sum.Package ??= package;
            sum.Shown ??= shown;
            return sum;
        }
        db.Rows(AppUse, ["TimeStamp", "AppId", "UserId", "ForegroundCycleTime", "BackgroundCycleTime", "ForegroundBytesRead", "BackgroundBytesRead", "ForegroundBytesWritten", "BackgroundBytesWritten"], r =>
        {
            if (At(r) is not { } s) return;
            double Of(int column) => Math.Max(0, r.Whole(column) ?? 0);
            s.Front += Of(3); s.Back += Of(4); s.Read += Of(5) + Of(6); s.Write += Of(7) + Of(8);
        });
        try
        {
            db.Rows(NetUse, ["TimeStamp", "AppId", "UserId", "BytesRecvd", "BytesSent"], r =>
            {
                if (At(r) is not { } s) return;
                s.Down += Math.Max(0, r.Whole(3) ?? 0); s.Up += Math.Max(0, r.Whole(4) ?? 0);
            });
        }
        // A PC whose network record was never begun still has the rest.
        catch (EsentException) { }
        if (newest == DateTime.MinValue) return (0, 0, []);
        const double MB = 1 << 20;
        static double Mb(double bytes) => Math.Round(bytes / MB, 1);
        var apps = by.Select(e =>
        {
            var s = e.Value;
            string? path = Local(s.Path);
            string? exe = e.Key.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? e.Key : null;
            // Windows' own hosts come by name alone.
            if (path == null && exe != null && Path.Combine(Environment.SystemDirectory, exe) is var own && File.Exists(own)) path = own;
            bool there = path != null && File.Exists(path);
            string name = (there ? ProcTable.File(path!).Description : null) ?? (s.Package != null ? AppStartup.StoreName(s.Package) : null) ?? (s.Shown?.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) == true ? s.Shown[..^4] : s.Shown is { Length: > 0 } called ? char.ToUpperInvariant(called[0]) + called[1..] : e.Key);
            return (s.Front + s.Back + s.Read + s.Write + s.Down + s.Up, App: new UsedDto(e.Key, name, exe, path, Math.Round((s.Front + s.Back) / hz, 1), Math.Round(s.Front / hz, 1), Mb(s.Read), Mb(s.Write), Mb(s.Down), Mb(s.Up)));
        }).Where(a => a.Item1 > 0).Select(a => a.App).OrderByDescending(a => a.CpuS).ThenByDescending(a => a.DownMb + a.UpMb).Take(MaxApps).ToList();
        // Icons for those near the top of any list. `Icon` holds the file until here.
        var shown = new Func<UsedDto, double>[] { a => a.CpuS, a => a.DownMb + a.UpMb, a => a.ReadMb + a.WriteMb }.SelectMany(f => apps.OrderByDescending(f).Take(40)).Select(a => a.Key).ToHashSet();
        apps = apps.Select(a => a with { Icon = a.Icon != null && shown.Contains(a.Key) && File.Exists(a.Icon) ? Icons.Of(a.Icon) : null }).ToList();
        return (new DateTimeOffset(oldest).ToUnixTimeMilliseconds(), new DateTimeOffset(newest).ToUnixTimeMilliseconds(), apps);
    }

    /// An app in Windows' record, as Rig groups them: by its program's name, or a Store app's family. Windows writes a
    /// program as its whole path ("\Device\HarddiskVolume3\...\chrome.exe"), a service host with its services
    /// ("svchost.exe [netsvcs]", "!!svchost.exe!2015/11/22:02:11:10!1a2b!netsvcs [Schedule]"), and a Store app by its package.
    internal static (string Key, string? Path, string? Package, string Shown)? KeyOf(string name)
    {
        name = name.Trim();
        if (Regex.Match(name, @"^(.+\.exe) \[[^\]]*\]$", RegexOptions.IgnoreCase) is { Success: true } host) name = host.Groups[1].Value;
        if (name.StartsWith("!!", StringComparison.Ordinal)) name = name[2..].Split('!')[0];
        if (name.Length is 0 or > 1000) return null;
        if (name.Contains('\\')) return name[(name.LastIndexOf('\\') + 1)..] is { Length: > 0 } exe ? (exe.ToLowerInvariant(), name, null, exe) : null;
        string package = name.Split('!')[0];
        var parts = package.Split('_');
        // "Microsoft.WindowsCalculator" says enough when the app itself is gone.
        string shown = parts[0][(parts[0].LastIndexOf('.') + 1)..];
        if (parts.Length == 5) return ($"{parts[0]}_{parts[4]}".ToLowerInvariant(), null, package, shown);
        if (parts.Length == 2 && parts[1].Length == 13) return (package.ToLowerInvariant(), null, package, shown);
        return name.Length <= 200 ? (name.ToLowerInvariant(), null, null, name) : null;
    }

    static string? Sid(byte[] blob) { try { return new SecurityIdentifier(blob, 0).Value; } catch (ArgumentException) { return null; } }
    /// A person's account, on this PC, a domain or Microsoft's, as against Windows' own.
    static bool IsPerson(string sid) => sid.StartsWith("S-1-5-21-", StringComparison.Ordinal) || sid.StartsWith("S-1-12-1-", StringComparison.Ordinal);

    /// A cycle is a tick of the processor's clock at the speed it's sold at.
    static double BaseHz() => Registry.GetValue(@"HKEY_LOCAL_MACHINE\HARDWARE\DESCRIPTION\System\CentralProcessor\0", "~MHz", null) is int mhz and > 100 ? mhz * 1e6 : 3e9;

    /// "\Device\HarddiskVolume3\a.exe" as "C:\a.exe", from where Windows has each letter now.
    static string? Local(string? path)
    {
        if (path == null) return null;
        if (Regex.IsMatch(path, @"^[A-Za-z]:\\")) return path;
        foreach (string drive in Environment.GetLogicalDrives())
        {
            var sb = new StringBuilder(512);
            if (QueryDosDeviceW(drive[..2], sb, sb.Capacity) != 0 && sb.Length > 0 && path.StartsWith(sb + "\\", StringComparison.OrdinalIgnoreCase)) return drive[..2] + path[sb.Length..];
        }
        return null;
    }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern uint QueryDosDeviceW(string name, StringBuilder target, int size);

    public static IEnumerable<string> SelfChecks()
    {
        foreach (var (name, key) in new[] { (@"\Device\HarddiskVolume3\Program Files\Google\Chrome\Application\chrome.exe", "chrome.exe"), ("!!svchost.exe!2015/11/22:02:11:10!1a2b!netsvcs [Schedule]", "svchost.exe"), ("Microsoft.WindowsCalculator_11.2_x64__8wekyb3d8bbwe", "microsoft.windowscalculator_8wekyb3d8bbwe"), ("Microsoft.WindowsStore_8wekyb3d8bbwe!App", "microsoft.windowsstore_8wekyb3d8bbwe"), ("svchost.exe [netsvcs]", "svchost.exe"), ("System", "system") })
            if (KeyOf(name)?.Key != key) yield return $"an app in Windows' record, {name}, reads as {KeyOf(name)?.Key}";
        if (KeyOf("") != null || KeyOf("!!") != null) yield return "an app with no name was taken from Windows' record";
        var clock = Stopwatch.StartNew();
        var read = Read(null, null);
        long first = clock.ElapsedMilliseconds;
        string? dir = copy != null ? Path.GetDirectoryName(copy) : null;
        if (read == null) { Running.Note["used"] = $"nothing read: {how}"; if (dir != null) yield return "Windows' record was copied and not read"; yield break; }
        var apps = read["apps"]!.AsArray();
        double from = Json.Num(read["from"], 0), to = Json.Num(read["to"], 0), now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        clock.Restart();
        var none = Read(new JsonObject { ["from"] = 1, ["to"] = 2 }, null);
        Running.Note["used"] = $"{how}; {apps.Count} apps over {(to - from) / 3_600_000:0.0} hours, to {(now - to) / 3_600_000:0.0} hours ago; {first} ms, then {clock.ElapsedMilliseconds}; {string.Join(", ", apps.Take(6).Select(a => $"{a!["name"]} {a["cpuS"]} s, {a["readMb"]} MB read, {a["downMb"]} MB down"))}";
        if (from <= 1_400_000_000_000 || to < from || to > now + 3_600_000) yield return $"Windows' record runs from {from} to {to}";
        if (apps.Count == 0 || apps.Any(a => Json.Num(a!["cpuS"], -1) < 0 || Json.Num(a["cpuS"], 0) > Math.Max(3600, (to - from) / 1000 + 3600) * Environment.ProcessorCount * 1.5)) yield return "an app used more than there was, or none did";
        if (none?["apps"]?.AsArray().Count != 0 || Json.Num(none["from"], 0) != from) yield return "Windows' record gave apps outside the time asked for";
        // The way round for a PC whose file Windows holds shut: the same record from a snapshot of the drive reads the same.
        if (dir != null)
        {
            string other = Directory.CreateDirectory(Path.Combine(dir, "snapshot")).FullName, file = Path.Combine(other, File0), said;
            clock.Restart();
            try { said = Whole(Path.Combine(Environment.SystemDirectory, Folder), other, file, clock, snapshot: true) ? $"{how}, {Used(file, Person.Mine(), 0, double.MaxValue).Apps.Count} apps" : how; }
            catch (Exception e) when (e is EsentException or IOException or UnauthorizedAccessException) { said = $"{how}; {e.Message}"; }
            Running.Note["usedSnapshot"] = $"{said}, in {clock.Elapsed.TotalSeconds:0.0} s";
        }
        // As the app asks: at once with "reading", then with the same answer.
        clock.Restart();
        JsonNode? asks = Ask(null, null);
        long longest = clock.ElapsedMilliseconds;
        while (asks?["reading"] != null && clock.Elapsed < Budget) { Thread.Sleep(200); long at = clock.ElapsedMilliseconds; asks = Ask(null, null); longest = Math.Max(longest, clock.ElapsedMilliseconds - at); }
        if (asks?["apps"]?.AsArray().Count is not > 0) yield return "Windows' record was read, and asking for it as the app does gave nothing";
        if (longest > 5000) yield return $"asking for Windows' record held the helper for {longest} ms";
        lock (gate) Drop();
        if (Directory.Exists(dir)) yield return "the copy of Windows' record was left behind";
    }
}
