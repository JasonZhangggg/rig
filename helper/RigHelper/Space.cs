// Making room for real (packages/core/src/clearSpace.ts): two native ops and two reads.
//
//   cleanup   CleanupStep, with admin rights after Windows' permission prompt. Rig writes no file in the Windows folder
//             itself: for one run it ticks Windows' own Disk Cleanup cleaners (the VolumeCaches handlers, by Rig's own
//             StateFlags number), runs System32's cleanmgr /sagerun with it, and takes the ticks away again. The op names
//             places from Rig's own list, never a path. Windows' caches are tier 2 with nothing to undo; the previous
//             Windows is tier 3 and goes alone.
//   recycle   RecycleStep, in the worker as the person. `send` moves the files and folders the person picked to the
//             Recycle Bin with the shell's own delete (SHFileOperation with undo), only when the bin on that drive has
//             room, so Windows never deletes one for good; Undo moves each back from the bin to where it was. `empty`
//             empties the person's Recycle Bin with SHEmptyRecycleBin: tier 3, no undo.
//   step.space, step.dupes   Space.Folder and Space.Dupes, made in the worker as the person, so they show only what the
//             person could open. They only read.
//
// What can be sent is held to one rule here and in recycleBlock (clearSpace.ts): a full local path, nothing Windows keeps
// at the top of a drive (Windows, Program Files, ProgramData and the like) or anything in it, never a drive, the Users
// folder or a whole account, and the never list besides (Rig's own files).

using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using System.IO.Enumeration;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static partial class Space
{
    // Files that live in OneDrive's cloud take no space here.
    internal const FileAttributes InCloud = FileAttributes.Offline | (FileAttributes)0x00040000 | (FileAttributes)0x00400000;

    static readonly HashSet<string> RootKept = new(StringComparer.OrdinalIgnoreCase)
    {
        "Windows", "Program Files", "Program Files (x86)", "ProgramData", "$Recycle.Bin", "System Volume Information", "Recovery", "Boot", "Config.Msi", "PerfLogs",
        "$WinREAgent", "$SysReset", "$Windows.~BT", "$Windows.~WS", "Windows.old", "Documents and Settings", "MSOCache", "OneDriveTemp",
        "Program Files (Arm)", "WindowsApps", "WpSystem", "WUDownloadCache", "DeliveryOptimization",
    };
    static readonly HashSet<string> RootFiles = new(StringComparer.OrdinalIgnoreCase) { "pagefile.sys", "hiberfil.sys", "swapfile.sys", "bootmgr", "BOOTNXT", "DumpStack.log", "DumpStack.log.tmp", ".GamingRoot" };
    /// The backups Windows itself makes at the top of a drive: a system image, and File History.
    static readonly HashSet<string> RootBackups = new(StringComparer.OrdinalIgnoreCase) { "WindowsImageBackup", "FileHistory" };
    /// Launchers' folders of installed games at the top of a drive. A game goes from its launcher, never by its folder.
    static readonly HashSet<string> GameRoots = new(StringComparer.OrdinalIgnoreCase) { "XboxGames", "SteamLibrary", "Epic Games", "Riot Games", "GOG Games", "EA Games", "Origin Games" };
    /// A person's own folders, which Windows and apps look for by place: what's inside can go, the folder itself stays.
    static readonly HashSet<string> OwnFolders = new(StringComparer.OrdinalIgnoreCase)
    {
        "Desktop", "Documents", "Downloads", "Pictures", "Music", "Videos", "Favorites", "Links", "Contacts", "Searches", "Saved Games", "3D Objects",
    };
    /// In AppData, folders that hold every app's settings and data. These keep all they hold.
    static readonly HashSet<string> AppDataWhole = new(StringComparer.OrdinalIgnoreCase) { @"Local\Packages", @"Local\Microsoft", @"Local\Programs", @"Roaming\Microsoft" };

    public const string BadPath = "Each item needs its full path, like D:\\Videos\\old.mp4.";

    [GeneratedRegex(@"^[A-Za-z]:\\")]
    private static partial Regex LetterPath();
    [GeneratedRegex(@"^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$", RegexOptions.IgnoreCase)]
    private static partial Regex Device();
    [GeneratedRegex(@"[\x00-\x1f*?""<>|/]")]
    private static partial Regex BadChars();

    /// Why a path can't go to the Recycle Bin by Rig's rule, or null: the same words as recycleBlock in clearSpace.ts.
    public static string? Blocked(string? path)
    {
        if (path == null || !LetterPath().IsMatch(path) || path.Length > 400 || BadChars().IsMatch(path) || path.IndexOf(':', 2) >= 0) return BadPath;
        string[] parts = path[3..].Split('\\');
        if (parts.Any(p => p.Length == 0 || p == "." || p == ".." || p.EndsWith(' ') || p.EndsWith('.') || Device().IsMatch(p)))
            return path.Length <= 3 ? "Rig never sends a whole drive to the Recycle Bin." : BadPath;
        string top = parts[0];
        if (top.Equals("inetpub", StringComparison.OrdinalIgnoreCase)) return "Keep inetpub, even when it's empty. It's part of a Windows security fix from April 2025, and Microsoft says not to delete it.";
        if (RootKept.Contains(top)) return $"{top} at the top of a drive is Windows' or your apps' own, so Rig never sends anything there to the Recycle Bin.";
        if (RootBackups.Contains(top)) return $"{top} holds the backups Windows made. Remove old ones in Windows' backup settings, so the ones left still work.";
        bool games = GameRoots.Contains(top);
        if (games || parts.Contains("steamapps", StringComparer.OrdinalIgnoreCase)) return GamesKept(games ? top : "A steamapps folder");
        if (parts.Length == 1 && RootFiles.Contains(top)) return $"{top} is Windows' own file, so Rig leaves it.";
        if (!top.Equals("Users", StringComparison.OrdinalIgnoreCase)) return null;
        if (parts.Length <= 2 || parts[1].ToLowerInvariant() is "all users" or "default" or "default user") return "Rig never sends a whole account's folder, or the Users folder, to the Recycle Bin.";
        string own = parts[2];
        if (parts.Length == 3 && own.StartsWith("ntuser.", StringComparison.OrdinalIgnoreCase)) return $"{own} holds an account's Windows settings, so Rig leaves it.";
        if (parts.Length == 3 && OwnFolders.Contains(own)) return $"Windows and your apps save to {own}, so Rig keeps the folder. Open it to pick what's inside.";
        if (parts.Length == 3 && (own.Equals("OneDrive", StringComparison.OrdinalIgnoreCase) || own.StartsWith("OneDrive - ", StringComparison.OrdinalIgnoreCase)))
            return "Sending the whole OneDrive folder away would delete your files online too. Open it to pick what's inside.";
        if (own.Equals("AppData", StringComparison.OrdinalIgnoreCase) && (parts.Length <= 4 || AppDataWhole.Contains($@"{parts[3]}\{parts[4]}")))
            return "Your apps keep their settings and data here, so Rig leaves it. Uninstall an app to remove what it keeps.";
        return null;
    }

    static string GamesKept(string name) => $"{name} holds installed games. Uninstall a game from its launcher instead, so it goes cleanly and you can install it again.";

    /// What only the PC can tell: a folder a launcher keeps games in, whatever it's called and wherever it is. Null when it isn't one.
    internal static string? BlockedHere(string path)
    {
        if (Blocked(path) is string no) return no;
        try
        {
            bool games = Directory.Exists(path) && (Directory.Exists(Path.Combine(path, "steamapps")) || Directory.Exists(Path.Combine(path, ".egstore"))
                || File.Exists(Path.Combine(path, "MicrosoftGame.config")) || File.Exists(Path.Combine(path, "Content", "MicrosoftGame.config")));
            return games ? GamesKept(Path.GetFileName(path)) : null;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }

    static string Gb2(long bytes) => (bytes / (1024.0 * 1024 * 1024)).ToString("0.00", CultureInfo.InvariantCulture);

    static EnumerationOptions Deep() => new() { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = 0, ReturnSpecialDirectories = false };

    /// Bytes, files and the newest change under a folder, without following links, until `until`.
    internal static (long Bytes, long Files, DateTime Newest, bool Partial) Size(string dir, DateTime until)
    {
        long bytes = 0, files = 0;
        DateTime newest = DateTime.MinValue;
        try
        {
            var all = new FileSystemEnumerable<(long Len, DateTime At, bool Cloud)>(dir, (ref FileSystemEntry e) => (e.Length, e.LastWriteTimeUtc.UtcDateTime, (e.Attributes & InCloud) != 0), Deep())
            {
                ShouldIncludePredicate = (ref FileSystemEntry e) => !e.IsDirectory,
                ShouldRecursePredicate = (ref FileSystemEntry e) => (e.Attributes & FileAttributes.ReparsePoint) == 0,
            };
            foreach (var (len, at, cloud) in all)
            {
                if (!cloud) bytes += len;
                files++;
                if (at > newest) newest = at;
                if ((files & 255) == 0 && DateTime.UtcNow > until) return (bytes, files, newest, true);
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return (bytes, files, newest, bytes > 0); }
        return (bytes, files, newest, false);
    }

    static long Ms(DateTime utc) => utc == DateTime.MinValue ? 0 : new DateTimeOffset(DateTime.SpecifyKind(utc, DateTimeKind.Utc)).ToUnixTimeMilliseconds();

    /// RigHelper's `step.space`, in the worker as the person: one folder's children, biggest first, each sized within `budget`.
    public static JsonObject Folder(string? path, TimeSpan? budget = null)
    {
        if (path == null || !LetterPath().IsMatch(path) || path.Length > 400 || BadChars().IsMatch(path) || path.IndexOf(':', 2) >= 0 || path.Contains(@"\..")) throw new RigException("Rig can only look in a folder on this PC's drives.");
        string dir = path.Length == 3 ? path.ToUpperInvariant() : path.TrimEnd('\\');
        var info = new DirectoryInfo(dir);
        if (!info.Exists) throw new RigException("That folder isn't there any more.");
        var until = DateTime.UtcNow + (budget ?? TimeSpan.FromSeconds(20));
        var shallow = new EnumerationOptions { IgnoreInaccessible = false, AttributesToSkip = 0, ReturnSpecialDirectories = false };
        List<FileSystemInfo> kids;
        try { kids = info.EnumerateFileSystemInfos("*", shallow).ToList(); }
        catch (UnauthorizedAccessException) { throw new RigException("Windows doesn't let your account open that folder."); }
        var entries = new ConcurrentBag<JsonObject>();
        Parallel.ForEach(kids, new ParallelOptions { MaxDegreeOfParallelism = 4 }, k =>
        {
            var o = new JsonObject { ["name"] = k.Name };
            bool link = (k.Attributes & FileAttributes.ReparsePoint) != 0;
            if (k is FileInfo fi)
            {
                o["kind"] = link ? "link" : "file";
                o["bytes"] = link || (fi.Attributes & InCloud) != 0 ? 0 : fi.Length;
                o["modified"] = Ms(fi.LastWriteTimeUtc);
            }
            else if (link)
            {
                o["kind"] = "link";
                o["bytes"] = 0;
            }
            else
            {
                o["kind"] = "folder";
                try { using var probe = Directory.EnumerateFileSystemEntries(k.FullName).GetEnumerator(); probe.MoveNext(); }
                catch (UnauthorizedAccessException) { o["denied"] = true; }
                var (bytes, files, newest, partial) = o["denied"] != null ? (0, 0, DateTime.MinValue, false) : Size(k.FullName, until);
                o["bytes"] = bytes;
                o["files"] = files;
                if (newest != DateTime.MinValue) o["modified"] = Ms(newest);
                if (partial) o["partial"] = true;
            }
            if (BlockedHere(k.FullName) is string kept) o["kept"] = kept;
            entries.Add(o);
        });
        var sorted = entries.OrderByDescending(e => (long)Json.Num(e["bytes"], 0)).ToList();
        long total = sorted.Sum(e => (long)Json.Num(e["bytes"], 0));
        var answer = new JsonObject { ["path"] = dir.Length == 2 ? dir + "\\" : dir, ["bytes"] = total, ["entries"] = new JsonArray(sorted.Take(40).Select(e => (JsonNode)e).ToArray()) };
        var rest = sorted.Skip(40).ToList();
        if (rest.Count > 0) answer["rest"] = new JsonObject { ["count"] = rest.Count, ["bytes"] = rest.Sum(e => (long)Json.Num(e["bytes"], 0)) };
        if (sorted.Any(e => e["partial"] != null)) answer["partial"] = true;
        return answer;
    }

    /// Files under this size aren't worth listing as duplicates.
    const long MinDupe = 20L * 1024 * 1024;
    /// A file bigger than this is compared at many places along it, not read whole, when there isn't time to read it all.
    const long WholeUpTo = 1024L * 1024 * 1024;

    /// Where duplicates are looked for, as the person: their own folders (not AppData), and each other fixed drive's
    /// folders that aren't Windows', apps' or games'.
    static List<(string Path, string Said)> DupeRoots()
    {
        var roots = new List<(string, string)>();
        string profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile, Environment.SpecialFolderOption.DoNotVerify);
        string sys = (Path.GetPathRoot(Environment.SystemDirectory) ?? @"C:\").ToUpperInvariant();
        if (profile.Length > 0 && Directory.Exists(profile))
            foreach (var c in Shallow(profile).Where(c => !Path.GetFileName(c).Equals("AppData", StringComparison.OrdinalIgnoreCase))) roots.Add((c, "your folders"));
        foreach (var d in DriveInfo.GetDrives().Where(d => d.DriveType == DriveType.Fixed && d.IsReady && !d.RootDirectory.FullName.Equals(sys, StringComparison.OrdinalIgnoreCase)))
            foreach (var c in Shallow(d.RootDirectory.FullName).Where(c => Blocked(c) == null && !Path.GetFileName(c).StartsWith('$')))
                roots.Add((c, d.RootDirectory.FullName.TrimEnd('\\')));
        return roots;
    }

    static List<string> Shallow(string dir)
    {
        try { return Directory.EnumerateDirectories(dir, "*", new EnumerationOptions { IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint }).ToList(); }
        catch { return []; }
    }

    /// RigHelper's `step.dupes`, in the worker as the person.
    public static JsonObject Dupes() => Dupes(DupeRoots(), TimeSpan.FromSeconds(24));

    internal static JsonObject Dupes(List<(string Path, string Said)> roots, TimeSpan budget, long minBytes = MinDupe)
    {
        var until = DateTime.UtcNow + budget;
        var findUntil = DateTime.UtcNow + budget * 0.4;
        bool partial = false;
        var bySize = new Dictionary<long, List<(string Path, DateTime At)>>();
        foreach (var (root, _) in roots)
        {
            if (DateTime.UtcNow > findUntil) { partial = true; break; }
            try
            {
                var files = new FileSystemEnumerable<(string Path, long Len, DateTime At)>(root, (ref FileSystemEntry e) => (e.ToFullPath(), e.Length, e.LastWriteTimeUtc.UtcDateTime), Deep())
                {
                    ShouldIncludePredicate = (ref FileSystemEntry e) => !e.IsDirectory && e.Length >= minBytes && (e.Attributes & (InCloud | FileAttributes.ReparsePoint)) == 0,
                    ShouldRecursePredicate = (ref FileSystemEntry e) => (e.Attributes & FileAttributes.ReparsePoint) == 0 && !e.FileName.Equals("AppData", StringComparison.OrdinalIgnoreCase),
                };
                int n = 0;
                foreach (var (path, len, at) in files)
                {
                    if (Blocked(path) != null) continue;
                    if (!bySize.TryGetValue(len, out var list)) bySize[len] = list = [];
                    list.Add((path, at));
                    if ((++n & 127) == 0 && DateTime.UtcNow > findUntil) { partial = true; break; }
                }
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        var groups = new JsonArray();
        // Biggest waste first, so the ones that matter most are checked before time runs out.
        foreach (var (len, list) in bySize.Where(kv => kv.Value.Count > 1).OrderByDescending(kv => kv.Key * (kv.Value.Count - 1)))
        {
            if (DateTime.UtcNow > until) { partial = true; break; }
            bool whole = len <= WholeUpTo || (until - DateTime.UtcNow).TotalSeconds > len * list.Count / (600.0 * 1024 * 1024);
            var byHash = new Dictionary<string, List<(string Path, DateTime At)>>();
            foreach (var f in list)
            {
                string? h = Hash(f.Path, len, whole, until);
                if (h == null) continue;
                if (!byHash.TryGetValue(h, out var same)) byHash[h] = same = [];
                same.Add(f);
            }
            foreach (var same in byHash.Values.Where(s => s.Count > 1))
            {
                var g = new JsonObject { ["bytes"] = len, ["files"] = new JsonArray(same.OrderByDescending(s => s.At).Take(10).Select(s => (JsonNode)new JsonObject { ["path"] = s.Path, ["modified"] = Ms(s.At) }).ToArray()) };
                if (!whole) g["sampled"] = true;
                groups.Add(g);
                if (groups.Count >= 30) break;
            }
            if (groups.Count >= 30) break;
        }
        var looked = roots.Select(r => r.Said).Distinct().ToArray();
        var o = new JsonObject { ["groups"] = groups, ["looked"] = new JsonArray(looked.Select(l => (JsonNode)l).ToArray()) };
        if (partial) o["partial"] = true;
        return o;
    }

    /// A file's SHA-256, whole or at 256 places along it, or null when it can't be read or time ran out.
    static string? Hash(string path, long len, bool whole, DateTime until)
    {
        try
        {
            using var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 20, FileOptions.SequentialScan);
            using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            var buf = new byte[1 << 20];
            if (whole)
            {
                int n;
                while ((n = f.Read(buf, 0, buf.Length)) > 0)
                {
                    sha.AppendData(buf, 0, n);
                    if (DateTime.UtcNow > until) return null;
                }
            }
            else
            {
                const int samples = 256, chunk = 64 * 1024;
                for (int i = 0; i < samples; i++)
                {
                    f.Position = (long)((len - chunk) * (i / (double)(samples - 1)));
                    int n = f.Read(buf, 0, chunk);
                    sha.AppendData(buf, 0, n);
                }
            }
            return Convert.ToHexString(sha.GetHashAndReset());
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }

    /// For --selftest, in a folder of its own: the rule, the folder read and duplicates.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        (string Path, bool Ok)[] rule =
        [
            (@"D:\Videos\old.mp4", true), (@"C:\Users\Alex\Downloads\Win11.iso", true), (@"C:\Windows\Temp", false), (@"E:\Program Files (x86)\Steam", false),
            (@"C:\ProgramData\NVIDIA", false), (@"C:\hiberfil.sys", false), (@"C:\Users\Alex", false), (@"D:\", false), (@"D:\a\..\Windows", false),
            (@"D:\Videos\*.mp4", false), (@"D:\Videos\a.mp4:zone", false), (@"D:\con\a.mp4", false), (@"\\server\share\a.mp4", false), (@"c:\program files\Adobe", false),
            (@"C:\inetpub", false), (@"C:\inetpub\wwwroot", false), (@"C:\XboxGames", false), (@"D:\XboxGames\Halo Infinite", false), (@"D:\WindowsApps", false), (@"E:\Play\Steam\steamapps\common\Portal 2", false),
            (@"D:\WindowsImageBackup", false), (@"C:\Users\Alex\AppData", false), (@"C:\Users\Alex\AppData\Local", false), (@"C:\Users\Alex\AppData\Local\Packages\Claude", false), (@"C:\Users\Alex\OneDrive", false),
            (@"C:\Users\Alex\Downloads", false), (@"C:\Users\All Users\NVIDIA", false), (@"C:\Users\Alex\AppData\Local\OldApp", true), (@"C:\Users\Alex\OneDrive\old.mp4", true), (@"D:\inetpub backup", true), (@"D:\Games\notes.txt", true),
        ];
        foreach (var (p, ok) in rule) if ((Blocked(p) == null) != ok) problems.Add($"space: the Recycle Bin rule {(ok ? "refused" : "allowed")} {p}");

        string root = Path.Combine(Path.GetTempPath(), "rig-space-selftest-" + Guid.NewGuid().ToString("N")[..8]);
        try
        {
            Directory.CreateDirectory(Path.Combine(root, "big", "deeper"));
            Directory.CreateDirectory(Path.Combine(root, "small"));
            Directory.CreateDirectory(Path.Combine(root, "outside"));
            void Make(string rel, int bytes, byte fill)
            {
                var b = new byte[bytes];
                Array.Fill(b, fill);
                File.WriteAllBytes(Path.Combine(root, rel), b);
            }
            Make(@"big\a.bin", 3_000_000, 1);
            Make(@"big\deeper\b.bin", 3_000_000, 1);
            Make(@"big\deeper\c.bin", 3_000_000, 2);
            Make(@"small\d.bin", 1000, 3);
            Make(@"outside\far.bin", 10_000_000, 4);
            Make("loose.bin", 2_000_000, 5);
            string link = Path.Combine(root, "link");
            bool linked = Process.Start(new ProcessStartInfo("cmd.exe", $"/c mklink /J \"{link}\" \"{Path.Combine(root, "outside")}\"") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true })!.WaitForExit(10_000) && Directory.Exists(link);

            var read = Folder(root);
            var entries = read["entries"]!.AsArray().Select(e => (Name: e!["name"]!.ToString(), Bytes: (long)Json.Num(e["bytes"], -1), Kind: e["kind"]!.ToString())).ToList();
            var first = entries.FirstOrDefault();
            if (first.Name != "outside" || first.Bytes != 10_000_000) problems.Add($"space: the folder read put {first.Name} ({first.Bytes}) first, not outside");
            if (entries.FirstOrDefault(e => e.Name == "big") is var big && big.Bytes != 9_000_000) problems.Add($"space: big read as {big.Bytes} bytes, not 9000000");
            if (entries.FirstOrDefault(e => e.Name == "loose.bin").Kind != "file") problems.Add("space: a file in the folder wasn't listed as a file");
            if (linked && entries.FirstOrDefault(e => e.Name == "link") is var l && (l.Kind != "link" || l.Bytes != 0)) problems.Add("space: the folder read followed a link");
            try { Folder(@"C:\Windows\..\x"); problems.Add("space: the folder read took a path with .."); } catch (RigException) { }

            var dupes = Dupes([(root, "test")], TimeSpan.FromSeconds(20), minBytes: 1_000_000);
            var groups = dupes["groups"]!.AsArray();
            if (groups.Count != 1 || groups[0]!["files"]!.AsArray().Count != 2) problems.Add($"space: duplicates found {groups.Count} sets, not one pair");
            else if (groups[0]!["files"]!.AsArray().Any(f => f!["path"]!.ToString().EndsWith("c.bin"))) problems.Add("space: duplicates paired files with different contents");
            if (linked) try { Directory.Delete(link); } catch { }
        }
        catch (Exception e) { problems.Add($"space self-test hit a problem: {e.Message}"); }
        finally { try { Directory.Delete(root, recursive: true); } catch { } }
        problems.AddRange(CleanupStep.SelfChecks());
        problems.AddRange(RecycleStep.SelfChecks());
        return problems;
    }
}

/// Windows' own Disk Cleanup for the places the person ticked (CleanupOp in clearSpace.ts).
sealed class CleanupStep : INativeStep
{
    public const string OpName = "cleanup";
    public const string NoUndo = "There's nothing to undo: Windows makes these again as it needs them.";
    const string Caches = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\VolumeCaches";
    /// Rig's own number for its Disk Cleanup run: StateFlags6476 marks a cleaner as ticked for /sagerun:6476.
    internal const int Run = 6476;
    static string Flag => $"StateFlags{Run:0000}";

    /// The places in Rig's order, each with Windows' own cleaners for it.
    internal static readonly (string Place, string[] Handlers)[] Places =
    [
        ("temp", ["Temporary Files"]),
        ("deliveryOptimization", ["Delivery Optimization Files"]),
        ("crashDumps", ["System error memory dump files", "System error minidump files"]),
        ("updateCleanup", ["Update Cleanup"]),
        ("windowsOld", ["Previous Installations"]),
    ];

    public string Name => OpName;
    public bool Admin => true;

    public NativeCheck Check(JsonObject op)
    {
        if (op["places"] is not JsonArray list || list.Count == 0) throw new RigException("Pick at least one place to clear.");
        var sent = new HashSet<string>();
        foreach (var p in list)
        {
            if (p is not JsonValue v || !v.TryGetValue(out string? s) || !Places.Any(x => x.Place == s)) throw new RigException("That isn't one of the places Rig clears.");
            sent.Add(s);
        }
        var places = Places.Select(x => x.Place).Where(sent.Contains).ToList();
        bool old = places.Contains("windowsOld");
        if (old && places.Count > 1) throw new RigException("The previous version of Windows goes on a card of its own, because it can't come back.");
        var kept = new JsonObject { ["name"] = OpName, ["places"] = new JsonArray(places.Select(p => (JsonNode)p).ToArray()) };
        return new NativeCheck(kept, old ? 3 : 2,
            [old ? "Removes the copy of your previous Windows. After this you can't go back to that version." : "Windows' own Disk Cleanup clears these. They're caches Windows makes again, so there's nothing to undo."], []);
    }

    static string Windows => Environment.GetFolderPath(Environment.SpecialFolder.Windows);

    /// The folders and files each place is sized from, the same as Cleanup.cs reads them.
    static IEnumerable<string> Where(string place)
    {
        string w = Windows, sys = Path.GetPathRoot(w) ?? @"C:\";
        return place switch
        {
            "temp" => [Path.Combine(w, "Temp"), Path.GetTempPath()],
            "deliveryOptimization" => [Path.Combine(w, @"ServiceProfiles\NetworkService\AppData\Local\Microsoft\Windows\DeliveryOptimization\Cache")],
            "crashDumps" => [Path.Combine(w, "Minidump"), Path.Combine(w, "LiveKernelReports"), Path.Combine(w, "MEMORY.DMP")],
            "windowsOld" => [Path.Combine(sys, "Windows.old")],
            _ => [],
        };
    }

    static IEnumerable<string> PlacesOf(JsonObject op) => op["places"]!.AsArray().Select(p => p!.GetValue<string>());

    /// "temp=4.4\nupdateCleanup=?": each place's gigabytes with one decimal, so the line reads the same while the card is open.
    public string Preview(JsonObject op)
    {
        var until = DateTime.UtcNow + TimeSpan.FromSeconds(90);
        var lines = new List<string>();
        foreach (var place in PlacesOf(op))
        {
            if (place == "updateCleanup") { lines.Add($"{place}=?"); continue; }
            long bytes = 0;
            foreach (var p in Where(place).Distinct(StringComparer.OrdinalIgnoreCase))
            {
                if (File.Exists(p)) { try { bytes += new FileInfo(p).Length; } catch { } }
                else if (Directory.Exists(p)) bytes += Space.Size(p, until).Bytes;
            }
            lines.Add($"{place}={(bytes / (1024.0 * 1024 * 1024)).ToString("0.0", CultureInfo.InvariantCulture)}");
        }
        return string.Join("\n", lines);
    }

    /// Takes Rig's tick off every cleaner, so only the ones this run sets are ticked.
    static void Untick()
    {
        using var caches = Registry.LocalMachine.OpenSubKey(Caches, writable: true);
        foreach (var name in caches?.GetSubKeyNames() ?? [])
        {
            try { using var k = caches!.OpenSubKey(name, writable: true); k?.DeleteValue(Flag, throwOnMissingValue: false); } catch { }
        }
    }

    public JsonObject Apply(JsonObject op)
    {
        string exe = Path.Combine(Environment.SystemDirectory, "cleanmgr.exe");
        if (!File.Exists(exe)) throw new RigException("Windows' Disk Cleanup isn't on this PC, so Rig didn't clear anything.");
        var handlers = PlacesOf(op).SelectMany(p => Places.First(x => x.Place == p).Handlers).ToList();
        var ticked = new List<string>();
        try
        {
            Untick();
            using (var caches = Registry.LocalMachine.OpenSubKey(Caches, writable: true) ?? throw new RigException("Windows' Disk Cleanup has no cleaners on this PC, so Rig didn't clear anything."))
            {
                foreach (var h in handlers)
                {
                    using var k = caches.OpenSubKey(h, writable: true);
                    if (k == null) continue;
                    k.SetValue(Flag, 2, RegistryValueKind.DWord);
                    ticked.Add(h);
                }
            }
            if (ticked.Count == 0) throw new RigException("Windows' Disk Cleanup on this PC has none of these cleaners, so Rig didn't clear anything.");
            var psi = new ProcessStartInfo(exe, $"/sagerun:{Run}") { UseShellExecute = false, WorkingDirectory = Environment.SystemDirectory };
            using var p = Process.Start(psi) ?? throw new RigException("Windows didn't start Disk Cleanup.");
            if (!p.WaitForExit((int)TimeSpan.FromMinutes(45).TotalMilliseconds))
            {
                try { p.Kill(entireProcessTree: true); } catch { }
                throw new RigException("Disk Cleanup didn't finish in 45 minutes, so Rig stopped it. Some of it may be cleared.");
            }
        }
        finally { Untick(); }
        return new JsonObject { ["says"] = $"Windows' Disk Cleanup ran {string.Join(", ", ticked)}." };
    }

    /// What Disk Cleanup leaves (files in use, newer temp files) isn't a failure: Preview's line after shows it.
    public string? Verify(JsonObject op) => null;

    public void Undo(JsonObject op, JsonObject back) => throw new RigException(NoUndo);

    public static IEnumerable<string> SelfChecks()
    {
        var step = new CleanupStep();
        NativeCheck Ok(params string[] places) => step.Check(new JsonObject { ["name"] = OpName, ["places"] = new JsonArray(places.Select(p => (JsonNode)p).ToArray()), ["path"] = @"C:\Windows" });
        var caches = Ok("updateCleanup", "temp", "temp");
        if (caches.Tier != 2 || caches.Op.Count != 2 || caches.Op["places"]!.ToJsonString() != "[\"temp\",\"updateCleanup\"]") yield return $"cleanup's check kept {caches.Op.ToJsonString()} at tier {caches.Tier}";
        if (Ok("windowsOld").Tier != 3) yield return "cleanup of the previous Windows isn't tier 3";
        foreach (var bad in new[] { new[] { "windowsOld", "temp" }, new[] { @"C:\Windows\WinSxS" }, Array.Empty<string>() })
        {
            bool refused = false;
            try { Ok(bad); } catch (RigException) { refused = true; }
            if (!refused) yield return $"cleanup's check took {string.Join(", ", bad)}";
        }
        if (!((INativeStep)step).Admin) yield return "cleanup would run without Windows' prompt";
        string line = step.Preview(Ok("temp", "updateCleanup").Op);
        if (!Regex.IsMatch(line, @"^temp=\d+\.\d\nupdateCleanup=\?$")) yield return $"cleanup's line reads {line}";
        bool undone = false;
        try { step.Undo(caches.Op, []); } catch (RigException) { undone = true; }
        if (!undone) yield return "cleanup's undo didn't refuse";
    }
}

/// The person's files and folders to the Recycle Bin and back, and emptying it (RecycleOp in clearSpace.ts). In the worker.
sealed class RecycleStep : INativeStep
{
    public const string OpName = "recycle";
    public const int Max = 50;
    const string Bins = @"Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume";

    public string Name => OpName;

    public NativeCheck Check(JsonObject op)
    {
        string action = op["action"] is JsonValue a && a.TryGetValue(out string? s) ? s : "";
        if (action == "empty") return new NativeCheck(new JsonObject { ["name"] = OpName, ["action"] = "empty" }, 3, ["Empties the Recycle Bin. What's in it is gone for good, and Rig can't bring it back."], []);
        if (action != "send") throw new RigException("action must be send or empty.");
        if (op["paths"] is not JsonArray list || list.Count == 0) throw new RigException(Space.BadPath);
        if (list.Count > Max) throw new RigException($"Rig sends up to {Max} items on one card.");
        var paths = new List<string>();
        foreach (var n in list)
        {
            if (n is not JsonValue v || !v.TryGetValue(out string? p)) throw new RigException(Space.BadPath);
            if (Space.BlockedHere(p) is string no) throw new RigException(no);
            string tidy = char.ToUpperInvariant(p[0]) + p[1..];
            if (paths.Any(q => q.Equals(tidy, StringComparison.OrdinalIgnoreCase) || tidy.StartsWith(q + "\\", StringComparison.OrdinalIgnoreCase) || q.StartsWith(tidy + "\\", StringComparison.OrdinalIgnoreCase)))
                throw new RigException("The same item is on the card twice.");
            paths.Add(tidy);
        }
        string? never = paths.Select(p => CommandCheck.OnNeverList(p, "run")).FirstOrDefault(x => x != null);
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["action"] = "send", ["paths"] = new JsonArray(paths.Select(p => (JsonNode)p).ToArray()) }, 2,
            ["Moves them to the Recycle Bin, like Delete in File Explorer. Undo puts each back where it was, while they're still in the Recycle Bin."], [], Never: never);
    }

    static bool Empty(JsonObject op) => op["action"]?.ToString() == "empty";
    static List<string> Paths(JsonObject op) => op["paths"]!.AsArray().Select(p => p!.GetValue<string>()).ToList();

    static bool Here(string p) => File.Exists(p) || Directory.Exists(p);
    static long BytesOf(string p) => File.Exists(p) ? new FileInfo(p).Length : Space.Size(p, DateTime.UtcNow + TimeSpan.FromSeconds(60)).Bytes;

    public string Preview(JsonObject op)
    {
        if (Empty(op))
        {
            var (items, bytes) = Query();
            return items == 0 ? "Empty" : $"{items} {(items == 1 ? "item" : "items")}, {(bytes / (1024.0 * 1024 * 1024)).ToString("0.00", CultureInfo.InvariantCulture)} GB";
        }
        var paths = Paths(op);
        var here = paths.Where(Here).ToList();
        foreach (var p in here) Ready(p);
        long bytes2 = here.Sum(BytesOf);
        if (here.Count == paths.Count) Room(here);
        return $"{here.Count} of {paths.Count} here{(here.Count > 0 ? $", {(bytes2 / (1024.0 * 1024 * 1024)).ToString("0.00", CultureInfo.InvariantCulture)} GB" : "")}";
    }

    /// What stops one item going: a link, or a drive with no Recycle Bin.
    static void Ready(string p)
    {
        var attrs = File.GetAttributes(p);
        if ((attrs & FileAttributes.ReparsePoint) != 0) throw new RigException($"{Path.GetFileName(p)} points to another place, so Rig leaves it.");
        var drive = new DriveInfo(Path.GetPathRoot(p)!);
        if (drive.DriveType != DriveType.Fixed) throw new RigException($"{drive.Name.TrimEnd('\\')} isn't a drive inside this PC, and Windows keeps no Recycle Bin there, so Rig won't delete from it.");
    }

    /// The bin on each drive must have room for what goes there, so Windows never deletes one for good to make room.
    static void Room(List<string> paths)
    {
        string sid = WindowsIdentity.GetCurrent().User?.Value ?? throw new RigException("Rig couldn't tell which account's Recycle Bin to use.");
        foreach (var drive in paths.GroupBy(p => p[..3].ToUpperInvariant()))
        {
            long need = drive.Sum(BytesOf);
            var (max, nuke) = Capacity(drive.Key);
            if (nuke) throw new RigException($"Windows is set to delete files on {drive.Key[..2]} right away instead of keeping them in the Recycle Bin, so Rig won't delete them there.");
            long used = Directory.Exists(Path.Combine(drive.Key, "$Recycle.Bin", sid)) ? Space.Size(Path.Combine(drive.Key, "$Recycle.Bin", sid), DateTime.UtcNow + TimeSpan.FromSeconds(20)).Bytes : 0;
            var biggest = drive.OrderByDescending(BytesOf).First();
            if (BytesOf(biggest) > max)
                throw new RigException($"{Path.GetFileName(biggest)} is too big for the Recycle Bin on {drive.Key[..2]}, so Windows would delete it for good. Rig won't do that. Delete it yourself in File Explorer if you're sure.");
            if (need > max - used)
                throw new RigException($"These need {Gb(need)} in the Recycle Bin on {drive.Key[..2]}, and it has room for {Gb(Math.Max(0, max - used))}. Send fewer at a time, or empty the Recycle Bin first.");
        }
    }

    static string Gb(long b) => b >= 1024L * 1024 * 1024 ? $"{(b / (1024.0 * 1024 * 1024)).ToString("0.0", CultureInfo.InvariantCulture)} GB" : $"{Math.Max(1, b / (1024 * 1024))} MB";

    /// The Recycle Bin's size limit on a drive in bytes, as Windows keeps it for the person, and whether it deletes at once.
    static (long Max, bool Nuke) Capacity(string root)
    {
        long total = new DriveInfo(root).TotalSize;
        var name = new StringBuilder(64);
        if (GetVolumeNameForVolumeMountPointW(root, name, (uint)name.Capacity))
        {
            var m = Regex.Match(name.ToString(), @"\{[0-9a-fA-F-]{36}\}");
            if (m.Success)
            {
                using var k = Registry.CurrentUser.OpenSubKey($@"{Bins}\{m.Value}");
                if (k != null)
                {
                    bool nuke = k.GetValue("NukeOnDelete") is int n && n != 0;
                    if (k.GetValue("MaxCapacity") is int mb && mb > 0) return (mb * 1024L * 1024, nuke);
                    if (nuke) return (0, true);
                }
            }
        }
        // Windows' own default: about 5% of the drive.
        return (total / 20, false);
    }

    public JsonObject Apply(JsonObject op)
    {
        if (Empty(op))
        {
            int hr = SHEmptyRecycleBinW(IntPtr.Zero, null, SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND);
            if (hr != 0 && Query().Items > 0) throw new RigException($"Windows couldn't empty the Recycle Bin (error {hr:X}). Nothing was deleted.");
            return [];
        }
        var paths = Paths(op).Where(Here).ToList();
        if (paths.Count == 0) throw new RigException("None of these are there any more, so nothing was sent.");
        foreach (var p in paths) Ready(p);
        Room(paths);
        var items = Send(paths);
        if (items.Count == 0) throw new RigException("Windows didn't move any of them to the Recycle Bin. They may be open in an app.");
        return new JsonObject { ["items"] = new JsonArray(items.Select(i => (JsonNode)new JsonObject { ["path"] = i.Path, ["bin"] = i.Bin }).ToArray()) };
    }

    /// Sends each path to the Recycle Bin with the shell's own delete, then finds where the bin put it: its $I record.
    internal static List<(string Path, string Bin)> Send(List<string> paths)
    {
        var started = DateTime.UtcNow.AddSeconds(-5);
        var op = new SHFILEOPSTRUCT
        {
            wFunc = FO_DELETE,
            pFrom = string.Join("\0", paths) + "\0\0",
            fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI | FOF_WANTNUKEWARNING,
        };
        int code = SHFileOperationW(ref op);
        var found = new List<(string, string)>();
        string sid = WindowsIdentity.GetCurrent().User?.Value ?? "";
        foreach (var drive in paths.GroupBy(p => p[..3].ToUpperInvariant()))
        {
            string bin = Path.Combine(drive.Key, "$Recycle.Bin", sid);
            if (!Directory.Exists(bin)) continue;
            foreach (var info in new DirectoryInfo(bin).EnumerateFiles("$I*", new EnumerationOptions { AttributesToSkip = 0, IgnoreInaccessible = true }))
            {
                if (info.LastWriteTimeUtc < started) continue;
                var (orig, _) = ReadI(info.FullName);
                var match = drive.FirstOrDefault(p => p.Equals(orig, StringComparison.OrdinalIgnoreCase));
                if (match != null && !Here(match)) found.Add((match, info.FullName));
            }
        }
        if (found.Count == 0 && code != 0) throw new RigException($"Windows couldn't move them to the Recycle Bin (error {code:X}). Nothing changed.");
        return found;
    }

    /// The original path and when it was deleted, from a Recycle Bin $I record (version 1 or 2).
    internal static (string Path, DateTime At) ReadI(string file)
    {
        var b = File.ReadAllBytes(file);
        if (b.Length < 24) return ("", default);
        long version = BitConverter.ToInt64(b, 0);
        var at = DateTime.FromFileTimeUtc(BitConverter.ToInt64(b, 16));
        string path = version >= 2 && b.Length >= 28
            ? Encoding.Unicode.GetString(b, 28, Math.Max(0, Math.Min(BitConverter.ToInt32(b, 24) * 2, b.Length - 28)))
            : Encoding.Unicode.GetString(b, 24, Math.Min(520, b.Length - 24));
        return (path.TrimEnd('\0').Split('\0')[0], at);
    }

    /// Puts each item back where it was from its $R copy, and drops its $I record. An item already back is left as it is.
    internal static (int Back, List<string> Not) Restore(JsonArray items)
    {
        int back = 0;
        var not = new List<string>();
        foreach (var it in items)
        {
            string path = it?["path"]?.ToString() ?? "", i = it?["bin"]?.ToString() ?? "";
            string dir = Path.GetDirectoryName(i) ?? "", r = Path.Combine(dir, "$R" + Path.GetFileName(i)[2..]);
            // Only a record in a Recycle Bin, for a path Rig's rule still allows.
            if (Space.Blocked(path) != null || !i.Contains(@"\$Recycle.Bin\", StringComparison.OrdinalIgnoreCase) || !Path.GetFileName(i).StartsWith("$I", StringComparison.Ordinal)) { not.Add(Path.GetFileName(path)); continue; }
            bool rHere = File.Exists(r) || Directory.Exists(r);
            if (Here(path))
            {
                if (rHere) not.Add($"{Path.GetFileName(path)} (a file with that name is there now)");
                else back++;
                continue;
            }
            if (!rHere) { not.Add($"{Path.GetFileName(path)} (it's no longer in the Recycle Bin)"); continue; }
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                if (Directory.Exists(r)) Directory.Move(r, path); else File.Move(r, path);
                try { File.Delete(i); } catch { }
                back++;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { not.Add($"{Path.GetFileName(path)} ({e.Message.TrimEnd('.')})"); }
        }
        return (back, not);
    }

    public string? Verify(JsonObject op)
    {
        if (Empty(op))
        {
            long left = Query().Items;
            return left == 0 ? null : $"{left} {(left == 1 ? "item is" : "items are")} still in the Recycle Bin. An app may have them open.";
        }
        var paths = Paths(op);
        int still = paths.Count(Here);
        return still == 0 ? null : $"{still} of {paths.Count} are still in their folders. An app may have them open.";
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        if (Empty(op)) throw new RigException("Emptied files are gone for good, so there's nothing to put back.");
        if (back["items"] is not JsonArray items) throw new RigException("Rig doesn't know where these went in the Recycle Bin. Use Restore in the Recycle Bin instead.");
        var (n, not) = Restore(items);
        if (not.Count > 0) throw new RigException($"Rig put back {n} of {items.Count}. Not put back: {string.Join("; ", not.Take(5))}.");
    }

    static (long Items, long Bytes) Query()
    {
        var info = new SHQUERYRBINFO { cbSize = (uint)Marshal.SizeOf<SHQUERYRBINFO>() };
        int hr = SHQueryRecycleBinW(null, ref info);
        if (hr != 0) throw new RigException($"Windows couldn't read the Recycle Bin (error {hr:X}).");
        return (info.i64NumItems, info.i64Size);
    }

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new RecycleStep();
        try
        {
            var send = step.Check(new JsonObject { ["name"] = OpName, ["action"] = "send", ["paths"] = new JsonArray("d:\\Videos\\old.mp4"), ["extra"] = 1 });
            if (send.Tier != 2 || send.Op.Count != 3 || send.Op["paths"]![0]!.ToString() != @"D:\Videos\old.mp4") problems.Add($"recycle's check kept {send.Op.ToJsonString()} at tier {send.Tier}");
            if (step.Check(new JsonObject { ["name"] = OpName, ["action"] = "empty" }).Tier != 3) problems.Add("emptying the Recycle Bin isn't tier 3");
            if (step.Check(new JsonObject { ["name"] = OpName, ["action"] = "send", ["paths"] = new JsonArray(@"C:\Users\Sam\AppData\Local\app.rig.desktop\logs\Rig.log") }).Never == null) problems.Add("recycle took Rig's own log");
            foreach (var bad in new[] { @"C:\Windows\System32", @"C:\Users\Sam", @"D:\" })
            {
                bool refused = false;
                try { step.Check(new JsonObject { ["name"] = OpName, ["action"] = "send", ["paths"] = new JsonArray(bad) }); } catch (RigException) { refused = true; }
                if (!refused) problems.Add($"recycle's check took {bad}");
            }
            if (((INativeStep)step).Admin) problems.Add("recycle would run with admin rights, not as the person");

            // A $I record of each version reads back its path.
            string t = Path.Combine(Path.GetTempPath(), "rig-i-" + Guid.NewGuid().ToString("N")[..8]);
            var path = @"D:\Videos\old clip.mp4";
            var v2 = new List<byte>();
            v2.AddRange(BitConverter.GetBytes(2L)); v2.AddRange(BitConverter.GetBytes(123L)); v2.AddRange(BitConverter.GetBytes(DateTime.UtcNow.ToFileTimeUtc()));
            v2.AddRange(BitConverter.GetBytes(path.Length + 1)); v2.AddRange(Encoding.Unicode.GetBytes(path + "\0"));
            File.WriteAllBytes(t, [.. v2]);
            if (ReadI(t).Path != path) problems.Add($"recycle read a $I record as {ReadI(t).Path}");
            File.Delete(t);

            // A round trip on this PC: a file goes to the Recycle Bin and Undo puts it back where it was.
            string dir = Path.Combine(Path.GetTempPath(), "rig-recycle-selftest-" + Guid.NewGuid().ToString("N")[..8]);
            Directory.CreateDirectory(dir);
            string file = Path.Combine(dir, "keep me.bin");
            File.WriteAllBytes(file, Enumerable.Repeat((byte)7, 4096).ToArray());
            try
            {
                var op = step.Check(new JsonObject { ["name"] = OpName, ["action"] = "send", ["paths"] = new JsonArray(file) }).Op;
                string before = step.Preview(op);
                if (before != "1 of 1 here, 0.00 GB") problems.Add($"recycle read {before} before");
                var back = step.Apply(op);
                if (File.Exists(file)) problems.Add("recycle left the file in its folder");
                if (step.Verify(op) != null) problems.Add($"recycle's read back said {step.Verify(op)}");
                if (step.Preview(op) != "0 of 1 here") problems.Add($"recycle read {step.Preview(op)} after");
                step.Undo(op, back);
                if (!File.Exists(file) || new FileInfo(file).Length != 4096) problems.Add("recycle's undo didn't put the file back");
                // A second undo finds it already back and changes nothing.
                step.Undo(op, back);
            }
            catch (RigException e) { problems.Add($"recycle's round trip stopped: {e.Message}"); }
            finally { try { Directory.Delete(dir, recursive: true); } catch { } }
            try { step.Undo(new JsonObject { ["name"] = OpName, ["action"] = "empty" }, []); problems.Add("emptying the Recycle Bin offered an undo"); } catch (RigException) { }
        }
        catch (Exception e) { problems.Add($"recycle self-test hit a problem: {e.Message}"); }
        return problems;
    }

    const uint FO_DELETE = 3;
    const ushort FOF_SILENT = 0x0004, FOF_NOCONFIRMATION = 0x0010, FOF_ALLOWUNDO = 0x0040, FOF_NOERRORUI = 0x0400, FOF_WANTNUKEWARNING = 0x4000;
    const uint SHERB_NOCONFIRMATION = 1, SHERB_NOPROGRESSUI = 2, SHERB_NOSOUND = 4;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct SHFILEOPSTRUCT
    {
        public IntPtr hwnd;
        public uint wFunc;
        public string pFrom;
        public string? pTo;
        public ushort fFlags;
        [MarshalAs(UnmanagedType.Bool)] public bool fAnyOperationsAborted;
        public IntPtr hNameMappings;
        public string? lpszProgressTitle;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct SHQUERYRBINFO
    {
        public uint cbSize;
        public long i64Size;
        public long i64NumItems;
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperationW(ref SHFILEOPSTRUCT op);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHQueryRecycleBinW(string? root, ref SHQUERYRBINFO info);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHEmptyRecycleBinW(IntPtr hwnd, string? root, uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool GetVolumeNameForVolumeMountPointW(string mount, StringBuilder name, uint size);
}
