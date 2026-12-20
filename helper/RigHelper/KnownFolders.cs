// The person's own folders (Downloads, Documents, Pictures, Videos, Music, Desktop): where they are and how big
// (`step.folders`), and the native op `moveKnownFolder` (MoveFolderOp in packages/core/src/moveFolders.ts), which moves
// one to another drive the way Windows' Location tab does.
//
// Everything here runs in the worker, as the person and never elevated, so it can only copy, point and delete what the
// person could themselves. The op carries only which folder and a drive letter (or a folder path); where the folder is
// now is Windows' own answer for this account (SHGetKnownFolderPath), never something the proposal says.
//
// A move refuses: a folder kept in OneDrive (OneDrive moves it), a drive the folder is already on, a removable or network
// drive, the top of a drive, Windows' own and programs' folders, inside or around another known folder, a target that
// already holds files, and a drive without room for the folder and 10 GB more. Then it copies every file with Windows'
// own copy (CopyFileEx, which keeps a download's mark of the web), checks each copy's size and time against the original
// and that the original didn't change meanwhile, points Windows at the new place (SHSetKnownFolderPath, which writes
// User Shell Folders and Shell Folders), reads that back, and only then deletes the originals it checked. A file in use
// stays where it was and is counted; links are never followed, copied or deleted. Anything that goes wrong before
// Windows is pointed takes back the copies Rig made, so nothing changed. Undo is the same move the other way.
//
// While it copies, it writes how far it has come to a small file the Rig app reads beside the helper, which is busy
// with the move: `done total` in bytes, in the app's own folder under the person's local app data.

using System.ComponentModel;
using System.Diagnostics;
using System.IO.Enumeration;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static partial class KnownFolders
{
    public sealed record Folder(string Id, string Name, Guid Guid);

    /// The folders Rig moves, by their op id. `Name` is also the folder's own name.
    public static readonly Folder[] All =
    [
        new("downloads", "Downloads", new Guid("374DE290-123F-4565-9164-39C4925E467B")),
        new("documents", "Documents", new Guid("FDD39AD0-238F-46AF-ADB4-6C85480369C7")),
        new("pictures", "Pictures", new Guid("33E28130-4E1E-4676-835A-98395C3BC3BB")),
        new("videos", "Videos", new Guid("18989B1D-99B5-455B-841C-AB7C74E4DDFC")),
        new("music", "Music", new Guid("4BD8D571-6D19-48D3-BE97-422220080E43")),
        new("desktop", "Desktop", new Guid("B4BFCC3A-DB2C-424C-B029-7FE99A87C641")),
    ];

    public static Folder? Find(string? id) => All.FirstOrDefault(f => f.Id == id);

    const uint KF_FLAG_DONT_VERIFY = 0x00004000;
    [DllImport("shell32.dll")] static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id, uint flags, IntPtr token, out IntPtr path);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHSetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id, uint flags, IntPtr token, string path);
    [DllImport("ole32.dll")] static extern int CoInitializeEx(IntPtr reserved, uint coinit);

    /// Where Windows has the folder for this account now.
    public static string Where(Folder f)
    {
        CoInitializeEx(IntPtr.Zero, 0);
        int hr = SHGetKnownFolderPath(f.Guid, KF_FLAG_DONT_VERIFY, IntPtr.Zero, out IntPtr p);
        try
        {
            if (hr != 0 || p == IntPtr.Zero) throw new RigException($"Windows didn't say where your {f.Name} folder is (error 0x{hr:X8}).");
            return Path.TrimEndingDirectorySeparator(Marshal.PtrToStringUni(p) ?? "");
        }
        finally { if (p != IntPtr.Zero) Marshal.FreeCoTaskMem(p); }
    }

    /// Points Windows at the folder's new place for this account: what the Location tab's OK does.
    public static void Point(Folder f, string path)
    {
        CoInitializeEx(IntPtr.Zero, 0);
        int hr = SHSetKnownFolderPath(f.Guid, 0, IntPtr.Zero, path);
        if (hr != 0) throw new RigException($"Windows wouldn't point {f.Name} at the new place (error 0x{hr:X8}).");
    }

    public static bool Same(string a, string b) =>
        string.Equals(Path.TrimEndingDirectorySeparator(Path.GetFullPath(a)), Path.TrimEndingDirectorySeparator(Path.GetFullPath(b)), StringComparison.OrdinalIgnoreCase);

    /// `inner` is somewhere under `outer`.
    public static bool Inside(string inner, string outer) =>
        Path.GetFullPath(inner).StartsWith(Path.TrimEndingDirectorySeparator(Path.GetFullPath(outer)) + "\\", StringComparison.OrdinalIgnoreCase);

    /// The folders OneDrive keeps for this account: its own settings and the environment it sets.
    static IEnumerable<string> OneDriveRoots()
    {
        foreach (var name in new[] { "OneDrive", "OneDriveConsumer", "OneDriveCommercial" })
            if (Environment.GetEnvironmentVariable(name) is { Length: > 3 } env) yield return env;
        var found = new List<string>();
        try
        {
            using var accounts = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\OneDrive\Accounts");
            foreach (var a in accounts?.GetSubKeyNames() ?? [])
            {
                using var k = accounts!.OpenSubKey(a);
                if (k?.GetValue("UserFolder") is string { Length: > 3 } folder) found.Add(folder);
            }
        }
        catch { }
        foreach (var f in found) yield return f;
    }

    /// The folder is kept in OneDrive, which backs it up and moves it in its own settings.
    public static bool InOneDrive(string path) =>
        OneDriveRoots().Any(r => Same(path, r) || Inside(path, r)) || Regex.IsMatch(path, @"\\OneDrive( - [^\\]+)?\\", RegexOptions.IgnoreCase);

    /// RigHelper's `step.folders`, made in the worker: each folder's place and size, sized within a few seconds in all.
    public static JsonObject Read()
    {
        var clock = Stopwatch.StartNew();
        var list = new JsonArray();
        foreach (var f in All)
        {
            string path;
            try { path = Where(f); } catch (RigException) { continue; }
            var o = new JsonObject { ["id"] = f.Id, ["path"] = path };
            if (InOneDrive(path)) o["oneDrive"] = true;
            var (bytes, files, partial) = Size(path, clock, TimeSpan.FromSeconds(12));
            o["bytes"] = bytes;
            o["files"] = files;
            if (partial) o["partial"] = true;
            list.Add(o);
        }
        return new JsonObject { ["folders"] = list };
    }

    // Files that live in OneDrive's cloud take no space here.
    const FileAttributes InCloud = FileAttributes.Offline | (FileAttributes)0x00040000 | (FileAttributes)0x00400000;

    static (long Bytes, long Files, bool Partial) Size(string dir, Stopwatch clock, TimeSpan budget)
    {
        long bytes = 0, files = 0;
        if (!Directory.Exists(dir)) return (0, 0, false);
        try
        {
            var opts = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = 0, ReturnSpecialDirectories = false };
            var all = new FileSystemEnumerable<long>(dir, (ref FileSystemEntry e) => e.Length, opts)
            {
                ShouldIncludePredicate = (ref FileSystemEntry e) => !e.IsDirectory && (e.Attributes & (FileAttributes.ReparsePoint | InCloud)) == 0,
                ShouldRecursePredicate = (ref FileSystemEntry e) => (e.Attributes & FileAttributes.ReparsePoint) == 0,
            };
            foreach (long n in all)
            {
                bytes += n;
                files++;
                if (clock.Elapsed > budget) return (bytes, files, true);
            }
        }
        catch { }
        return (bytes, files, false);
    }
}

/// One file or folder to move, relative to the folder's top, as it was when Rig listed it.
sealed record Entry(string Rel, bool Dir, long Length, DateTime Written, FileAttributes Attributes);

/// The copy, check and clean-up a move is made of, on any two folders: KnownFolders points Windows, this moves files.
static class FolderMover
{
    public const long KeepFreeBytes = 10L << 30;
    const FileAttributes InCloud = FileAttributes.Offline | (FileAttributes)0x00040000 | (FileAttributes)0x00400000;

    /// Every file and folder under `dir`, never past a link. Throws when the person can't read part of it, or a file lives online.
    public static (List<Entry> Entries, int Links) List(string dir)
    {
        var entries = new List<Entry>();
        int links = 0;
        var opts = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = false, AttributesToSkip = 0, ReturnSpecialDirectories = false };
        try
        {
            var all = new FileSystemEnumerable<Entry?>(dir, (ref FileSystemEntry e) =>
            {
                if ((e.Attributes & FileAttributes.ReparsePoint) != 0) return null;
                return new Entry(Path.GetRelativePath(dir, e.ToFullPath()), e.IsDirectory, e.IsDirectory ? 0 : e.Length, e.LastWriteTimeUtc.UtcDateTime, e.Attributes);
            }, opts)
            {
                ShouldRecursePredicate = (ref FileSystemEntry e) => (e.Attributes & FileAttributes.ReparsePoint) == 0,
            };
            foreach (var e in all)
            {
                if (e == null) { links++; continue; }
                if (!e.Dir && (e.Attributes & InCloud) != 0) throw new RigException($"Some files in it live online and aren't on this PC ({e.Rel}), so Rig didn't move it. Open them once, or move it with the app that keeps them.");
                entries.Add(e);
            }
        }
        catch (UnauthorizedAccessException e) { throw new RigException($"Rig can't read everything in it as you ({e.Message.TrimEnd('.')}), so it didn't move it."); }
        catch (IOException e) { throw new RigException($"Rig couldn't list everything in it ({e.Message.TrimEnd('.')}), so it didn't move it."); }
        return (entries, links);
    }

    public static long Bytes(IEnumerable<Entry> entries) => entries.Where(e => !e.Dir).Sum(e => e.Length);

    /// A copy's time against its original's: a drive formatted FAT or exFAT keeps times to two seconds.
    static bool SameTime(DateTime copy, DateTime original) => Math.Abs((copy - original).TotalSeconds) <= 2;

    [UnmanagedFunctionPointer(CallingConvention.Winapi)]
    delegate uint CopyProgress(long total, long transferred, long streamSize, long streamTransferred, uint stream, uint reason, IntPtr src, IntPtr dst, IntPtr data);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CopyFileEx(string from, string to, CopyProgress progress, IntPtr data, IntPtr cancel, uint flags);
    const uint COPY_FILE_FAIL_IF_EXISTS = 0x1;

    /// What a copy made, so a failure can take back exactly that and no more.
    public sealed class Made
    {
        public readonly List<string> Files = [];
        public readonly List<string> Dirs = [];
    }

    /// Copies every listed entry from `from` to `to`, then checks each copy, and that no original changed meanwhile. A file
    /// already in `to` that matches its original (left there by an earlier move) counts as copied; one that differs stops it.
    /// `tick` hears the bytes copied so far. Throws after taking back what it made when anything doesn't match.
    public static Made Copy(string from, string to, List<Entry> entries, Action<long> tick)
    {
        var made = new Made();
        long done = 0, before = 0;
        // Keep the callback alive while Windows holds it.
        CopyProgress progress = (_, transferred, _, _, _, _, _, _, _) => { tick(before + transferred); return 0; };
        try
        {
            if (!Directory.Exists(to)) { MakeDirs(to, made); }
            foreach (var e in entries.Where(e => e.Dir))
            {
                string d = Path.Combine(to, e.Rel);
                if (!Directory.Exists(d)) MakeDirs(d, made);
            }
            foreach (var e in entries.Where(e => !e.Dir))
            {
                string src = Path.Combine(from, e.Rel), dst = Path.Combine(to, e.Rel);
                if (File.Exists(dst))
                {
                    var there = new FileInfo(dst);
                    if (there.Length != e.Length || !SameTime(there.LastWriteTimeUtc, e.Written)) throw new RigException($"{dst} is already there and isn't the same file, so Rig didn't move anything.");
                }
                else
                {
                    before = done;
                    if (!CopyFileEx(src, dst, progress, IntPtr.Zero, IntPtr.Zero, COPY_FILE_FAIL_IF_EXISTS))
                        throw new RigException($"Windows couldn't copy {e.Rel} ({new Win32Exception(Marshal.GetLastWin32Error()).Message.TrimEnd('.')}), so Rig didn't move anything.");
                    made.Files.Add(dst);
                }
                done += e.Length;
                tick(done);
            }
            Check(from, to, entries);
            // Folders last, deepest first, so their attributes (a known folder's custom icon and name) and times stick.
            foreach (var e in entries.Where(e => e.Dir).OrderByDescending(e => e.Rel.Length)) Stamp(Path.Combine(from, e.Rel), Path.Combine(to, e.Rel));
            Stamp(from, to);
            return made;
        }
        catch
        {
            TakeBack(made);
            throw;
        }
    }

    /// Every copy is there with its original's size and time, and no original changed since Rig listed it.
    public static void Check(string from, string to, List<Entry> entries)
    {
        foreach (var e in entries.Where(e => !e.Dir))
        {
            var src = new FileInfo(Path.Combine(from, e.Rel));
            var dst = new FileInfo(Path.Combine(to, e.Rel));
            if (!src.Exists || src.Length != e.Length || src.LastWriteTimeUtc != e.Written)
                throw new RigException($"{e.Rel} changed while Rig copied it, so Rig didn't move anything. Close what's using it and try again.");
            if (!dst.Exists || dst.Length != e.Length || !SameTime(dst.LastWriteTimeUtc, e.Written))
                throw new RigException($"The copy of {e.Rel} didn't match the original, so Rig didn't move anything.");
        }
    }

    static void MakeDirs(string dir, Made made)
    {
        var missing = new Stack<string>();
        for (string? d = dir; d != null && !Directory.Exists(d); d = Path.GetDirectoryName(d)) missing.Push(d);
        while (missing.Count > 0)
        {
            string d = missing.Pop();
            Directory.CreateDirectory(d);
            made.Dirs.Add(d);
        }
    }

    static void Stamp(string src, string dst)
    {
        try
        {
            var s = new DirectoryInfo(src);
            var d = new DirectoryInfo(dst) { Attributes = s.Attributes & ~FileAttributes.ReparsePoint };
            d.CreationTimeUtc = s.CreationTimeUtc;
            d.LastWriteTimeUtc = s.LastWriteTimeUtc;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    /// Takes back what a copy made, newest first: its files, then its folders when they're empty.
    public static void TakeBack(Made made)
    {
        foreach (var f in Enumerable.Reverse(made.Files)) Delete(f);
        foreach (var d in Enumerable.Reverse(made.Dirs)) DeleteDirIfEmpty(d);
    }

    static bool Delete(string file)
    {
        try
        {
            var fi = new FileInfo(file);
            if (!fi.Exists) return true;
            if ((fi.Attributes & FileAttributes.ReadOnly) != 0) fi.Attributes &= ~FileAttributes.ReadOnly;
            fi.Delete();
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return false; }
    }

    public static void DeleteDirIfEmpty(string dir)
    {
        try
        {
            var di = new DirectoryInfo(dir);
            if (!di.Exists || (di.Attributes & FileAttributes.ReparsePoint) != 0 || di.EnumerateFileSystemInfos().Any()) return;
            di.Attributes = FileAttributes.Directory;
            di.Delete(recursive: false);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    /// Deletes the originals Rig copied and checked, then their folders once empty, deepest first, then the folder itself.
    /// Never a link, and never a file Rig didn't list. Returns how many stayed: in use, or added while it copied.
    public static int RemoveOld(string from, List<Entry> entries)
    {
        foreach (var e in entries.Where(e => !e.Dir)) Delete(Path.Combine(from, e.Rel));
        foreach (var e in entries.Where(e => e.Dir).OrderByDescending(e => e.Rel.Length)) DeleteDirIfEmpty(Path.Combine(from, e.Rel));
        DeleteDirIfEmpty(from);
        if (!Directory.Exists(from)) return 0;
        try
        {
            var opts = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = 0 };
            return new FileSystemEnumerable<bool>(from, (ref FileSystemEntry _) => true, opts)
            {
                ShouldIncludePredicate = (ref FileSystemEntry e) => !e.IsDirectory && (e.Attributes & FileAttributes.ReparsePoint) == 0,
                ShouldRecursePredicate = (ref FileSystemEntry e) => (e.Attributes & FileAttributes.ReparsePoint) == 0,
            }.Count();
        }
        catch { return 0; }
    }

    /// The small file the Rig app reads to show how far a copy has come.
    public static string ProgressFile =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolderOption.DoNotVerify), "app.rig.desktop", "step-progress");

    /// Writes `done total`, at most a few times a second.
    public sealed class Progress(long total) : IDisposable
    {
        readonly Stopwatch clock = Stopwatch.StartNew();
        long last = -1;

        public void Tick(long done)
        {
            if (clock.ElapsedMilliseconds - last < 250 && done < total) return;
            last = clock.ElapsedMilliseconds;
            try
            {
                string file = ProgressFile, tmp = file + ".tmp";
                Directory.CreateDirectory(Path.GetDirectoryName(file)!);
                File.WriteAllText(tmp, $"{Math.Min(done, total)} {total}");
                File.Move(tmp, file, overwrite: true);
            }
            catch { }
        }

        public void Dispose()
        {
            try { File.Delete(ProgressFile); } catch { }
        }
    }
}

/// The native op `moveKnownFolder`: one of the person's own folders to another drive, the way Windows' Location tab does.
sealed partial class MoveFolderStep : INativeStep
{
    public const string OpName = "moveKnownFolder";
    public string Name => OpName;

    /// A big folder takes a long time to copy, well past the worker's usual two minutes. The app gives an apply 68.
    public int TimeoutMs => 55 * 60_000;

    // The same words and rules as canonicalMove in packages/core/src/moveFolders.ts.
    const string RootWords = "Rig won't move a folder into the top of a drive. Give the drive's letter, and Rig makes a folder for it there.";
    const string SystemWords = "Rig won't move a folder into Windows' or programs' own folders.";
    const string PathWords = "That isn't a folder Rig can move to. Give a drive letter, like D, or a full folder path on a drive inside the PC.";
    const string FolderWords = "Rig moves only Downloads, Documents, Pictures, Videos, Music and Desktop.";
    public const string TierWords = "Rig copies the folder, checks every file, points Windows and your apps at the new place, and only then removes the old copy.";

    [GeneratedRegex(@"^([A-Za-z]):?\z")] private static partial Regex LetterRx();
    [GeneratedRegex(@"^[A-Za-z]:\\?\z")] private static partial Regex RootRx();
    [GeneratedRegex(@"^[A-Za-z]:\\.+\\\z")] private static partial Regex TrailingRx();
    [GeneratedRegex("^[A-Za-z]:\\\\[^<>:\"|?*\\x00-\\x1f]{1,200}\\z")] private static partial Regex PathRx();
    [GeneratedRegex(@"\\\.{1,2}(\\|\z)|\\\\|[. \\]\z|[. ]\\")] private static partial Regex BadRx();
    [GeneratedRegex(@"^[a-z]:\\(windows|program files|program files \(x86\)|programdata|recovery|boot|system volume information|\$[^\\]*)(\\|\z)", RegexOptions.IgnoreCase)] private static partial Regex SystemTopRx();

    /// The op as Rig keeps it: canonicalMove's answer, with the same words when it's refused.
    public static JsonObject Canonical(JsonObject op)
    {
        string folder = (op["folder"] is JsonValue fv && fv.TryGetValue(out string? f) ? f : "").ToLowerInvariant();
        if (KnownFolders.Find(folder) == null) throw new RigException(FolderWords);
        string given = (op["to"] is JsonValue tv && tv.TryGetValue(out string? t) ? t : "").Trim();
        if (LetterRx().Match(given) is { Success: true } m) return Kept(folder, m.Groups[1].Value.ToUpperInvariant());
        if (RootRx().IsMatch(given)) throw new RigException(RootWords);
        string to = TrailingRx().IsMatch(given) ? given[..^1] : given;
        if (!PathRx().IsMatch(to) || BadRx().IsMatch(to)) throw new RigException(PathWords);
        if (SystemTopRx().IsMatch(to)) throw new RigException(SystemWords);
        return Kept(folder, char.ToUpperInvariant(to[0]) + to[1..]);
    }

    static JsonObject Kept(string folder, string to) => new() { ["name"] = OpName, ["folder"] = folder, ["to"] = to };

    public NativeCheck Check(JsonObject op) => new(Canonical(op), 2, [TierWords], []);

    static KnownFolders.Folder FolderOf(JsonObject op) => KnownFolders.Find(op["folder"]?.GetValue<string>()) ?? throw new RigException(FolderWords);

    /// Where the op puts the folder: a drive letter's own Users folder, like the Windows drive's, or the path it names.
    internal static string Target(JsonObject op, KnownFolders.Folder f, string? profile = null)
    {
        string to = op["to"]!.GetValue<string>();
        if (to.Length != 1) return to;
        profile ??= Environment.GetFolderPath(Environment.SpecialFolder.UserProfile, Environment.SpecialFolderOption.DoNotVerify);
        string account = Path.GetFileName(Path.TrimEndingDirectorySeparator(profile));
        if (string.IsNullOrEmpty(account)) throw new RigException("Rig couldn't find your account's folder name, so it didn't move anything.");
        return $@"{to}:\Users\{account}\{f.Name}";
    }

    static string Gb(long bytes) => $"{Math.Round(bytes / (1024.0 * 1024 * 1024)):N0} GB";

    /// Why the folder can't go from `from` to `to`, in the person's words, or null. `back`: Undo's way back to where it was.
    internal static string? Refusal(KnownFolders.Folder f, string from, string to, bool back, Func<string, (DriveType Type, bool Ready)> drive, IEnumerable<(string Name, string Path)> others, bool oneDrive)
    {
        string fromRoot = Path.GetPathRoot(from) ?? "", toRoot = Path.GetPathRoot(to) ?? "";
        string letter = toRoot.TrimEnd('\\');
        if (oneDrive) return $"{f.Name} is kept in OneDrive, which moves it in its own settings: open OneDrive from the taskbar, choose Settings, then Sync and backup, Manage backup.";
        if (KnownFolders.Same(toRoot, to)) return RootWords;
        if (!back && string.Equals(fromRoot, toRoot, StringComparison.OrdinalIgnoreCase)) return $"{f.Name} is already on {letter}.";
        if (SystemTopRx().IsMatch(to)) return SystemWords;
        var (type, ready) = drive(toRoot);
        if (!ready) return $"Rig can't find {letter} on this PC.";
        if (type == DriveType.Removable) return $"{letter} is a removable drive. Windows loses track of a folder on a drive that's unplugged, so Rig moves folders only to drives inside the PC.";
        if (type != DriveType.Fixed) return $"{letter} isn't a drive inside this PC, so Rig won't move a folder there.";
        if (KnownFolders.Inside(to, from)) return $"That's inside {f.Name} itself.";
        foreach (var (name, path) in others)
        {
            if (KnownFolders.Same(path, to) || KnownFolders.Inside(to, path)) return $"That's inside your {name} folder, so Rig won't move {f.Name} there.";
            if (KnownFolders.Inside(path, to)) return $"Your {name} folder is inside that folder, so Rig won't move {f.Name} there.";
        }
        return null;
    }

    static (DriveType, bool) DriveOf(string root)
    {
        try { var d = new DriveInfo(root); return (d.DriveType, d.IsReady); } catch { return (DriveType.Unknown, false); }
    }

    static IEnumerable<(string, string)> Others(KnownFolders.Folder f) =>
        KnownFolders.All.Where(g => g != f).Select(g => { try { return (g.Name, KnownFolders.Where(g)); } catch (RigException) { return (g.Name, ""); } }).Where(x => x.Item2.Length > 0);

    /// Everything a move checks before it copies: where, the refusals, the files, a target with nothing in it, and room.
    static (List<Entry> Entries, long Bytes) Ready(KnownFolders.Folder f, string from, string to, bool back)
    {
        if (Refusal(f, from, to, back, DriveOf, back ? [] : Others(f), !back && KnownFolders.InOneDrive(from)) is string no) throw new RigException(no);
        for (string? d = to; d != null; d = Path.GetDirectoryName(d))
            if (Directory.Exists(d) && (new DirectoryInfo(d).Attributes & FileAttributes.ReparsePoint) != 0) throw new RigException($"{d} points somewhere else, so Rig won't move {f.Name} there.");
        if (!back && Directory.Exists(to) && Directory.EnumerateFileSystemEntries(to).Any()) throw new RigException($"{to} already has files in it. Rig moves a folder only into an empty or new one.");
        var (entries, _) = Directory.Exists(from) ? FolderMover.List(from) : ([], 0);
        long bytes = FolderMover.Bytes(entries);
        string root = Path.GetPathRoot(to)!;
        long free;
        try { free = new DriveInfo(root).AvailableFreeSpace; } catch (Exception e) { throw new RigException($"Rig couldn't read the free space on {root.TrimEnd('\\')} ({e.Message.TrimEnd('.')})."); }
        if (free - bytes < FolderMover.KeepFreeBytes)
            throw new RigException($"{root.TrimEnd('\\')} has {Gb(free)} free, and {f.Name} needs {Gb(bytes)} with 10 GB to spare, so Rig didn't move it.{(back ? $" Make room on {root.TrimEnd('\\')} first." : "")}");
        return (entries, bytes);
    }

    /// One line while the folder is where it should end up; two before: where it is, and "to" where it goes.
    public string Preview(JsonObject op)
    {
        var f = FolderOf(op);
        string from = KnownFolders.Where(f), to = Target(op, f);
        if (KnownFolders.Same(from, to)) return from;
        Ready(f, from, to, back: false);
        return $"{from}\nto {to}";
    }

    public JsonObject Apply(JsonObject op)
    {
        var f = FolderOf(op);
        string from = KnownFolders.Where(f), to = Target(op, f);
        if (KnownFolders.Same(from, to)) throw new RigException($"{f.Name} is already there.");
        return Move(f, from, to, back: false);
    }

    /// The move itself: check, copy and check, point Windows, read it back, then remove the originals.
    static JsonObject Move(KnownFolders.Folder f, string from, string to, bool back)
    {
        var (entries, bytes) = Ready(f, from, to, back);
        FolderMover.Made made;
        using (var progress = new FolderMover.Progress(Math.Max(1, bytes)))
        {
            progress.Tick(0);
            made = FolderMover.Copy(from, to, entries, progress.Tick);
        }
        try
        {
            KnownFolders.Point(f, to);
            if (!KnownFolders.Same(KnownFolders.Where(f), to)) throw new RigException($"Windows still has {f.Name} in the old place after Rig pointed it at the new one.");
        }
        catch
        {
            try { KnownFolders.Point(f, from); } catch (RigException) { }
            FolderMover.TakeBack(made);
            throw;
        }
        int left = FolderMover.RemoveOld(from, entries);
        // The folders a move made around the new place (D:\Users and the account's folder), for Undo to take away once empty.
        var around = made.Dirs.Where(d => !KnownFolders.Same(d, to) && KnownFolders.Inside(to, d)).Select(d => (JsonNode)d).ToArray();
        return new JsonObject { ["from"] = from, ["to"] = to, ["files"] = entries.Count(e => !e.Dir), ["bytes"] = bytes, ["left"] = left, ["made"] = new JsonArray(around) };
    }

    public string? Verify(JsonObject op)
    {
        var f = FolderOf(op);
        string now = KnownFolders.Where(f);
        return KnownFolders.Same(now, Target(op, f)) ? null : $"Windows has {f.Name} in {now}.";
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        var f = FolderOf(op);
        string from = back["from"]?.GetValue<string>() ?? throw new RigException("Rig has no note of where the folder was."), to = back["to"]?.GetValue<string>() ?? throw new RigException("Rig has no note of where the folder went.");
        string now = KnownFolders.Where(f);
        if (!KnownFolders.Same(now, to)) throw new RigException($"{f.Name} isn't where Rig moved it any more (it's in {now}), so Rig left it alone.");
        Move(f, to, from, back: true);
        // Deepest first, and only while empty: what the move made around the new place.
        foreach (var d in (back["made"] as JsonArray ?? []).Select(n => n?.GetValue<string>()).OfType<string>().Where(d => KnownFolders.Inside(to, d)).OrderByDescending(d => d.Length))
            FolderMover.DeleteDirIfEmpty(d);
    }

    // ----- Self-test -----

    /// For --selftest: the rules on made-up places, a made-up folder copied, checked, moved and moved back, and on CI's
    /// runner (only there) its own Music folder moved to another drive with Windows pointed at it, and back.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        Rules(problems);
        Mover(problems);
        if (Environment.GetEnvironmentVariable("GITHUB_ACTIONS") == "true") Whole(problems);
        else WholeNote = "not on CI's runner, so Rig left this PC's own folders alone";
        return problems;
    }

    /// What the self-test's whole move did, for its report.
    public static string WholeNote { get; private set; } = "";

    static void Rules(List<string> problems)
    {
        void Expect(JsonObject op, string want)
        {
            try { var got = Canonical(op).ToJsonString(); if (got != want) problems.Add($"moveKnownFolder kept {got}, not {want}"); }
            catch (RigException e) { if (e.Message != want) problems.Add($"moveKnownFolder said \"{e.Message}\", not \"{want}\""); }
        }
        Expect(new JsonObject { ["folder"] = "Downloads", ["to"] = "d:", ["run"] = "robocopy" }, "{\"name\":\"moveKnownFolder\",\"folder\":\"downloads\",\"to\":\"D\"}");
        Expect(new JsonObject { ["folder"] = "videos", ["to"] = @"e:\Media\" }, "{\"name\":\"moveKnownFolder\",\"folder\":\"videos\",\"to\":\"E:\\\\Media\"}");
        Expect(new JsonObject { ["folder"] = "videos", ["to"] = @"D:\" }, RootWords);
        Expect(new JsonObject { ["folder"] = "videos", ["to"] = @"D:\Program Files\x" }, SystemWords);
        Expect(new JsonObject { ["folder"] = "videos", ["to"] = @"D:\a\..\b" }, PathWords);
        Expect(new JsonObject { ["folder"] = "appdata", ["to"] = "D" }, FolderWords);
        var dl = KnownFolders.Find("downloads")!;
        if (Target(new JsonObject { ["to"] = "D" }, dl, @"C:\Users\Alex") != @"D:\Users\Alex\Downloads") problems.Add("moveKnownFolder's target for a drive letter is wrong");
        (DriveType, bool) Fixed(string _) => (DriveType.Fixed, true);
        (DriveType, bool) Usb(string _) => (DriveType.Removable, true);
        var others = new[] { ("Pictures", @"D:\Pics") };
        string from = @"C:\Users\Alex\Downloads";
        string? Why(string to, bool back = false, Func<string, (DriveType, bool)>? drive = null, bool oneDrive = false) => Refusal(dl, from, to, back, drive ?? Fixed, others, oneDrive);
        if (Why(@"D:\Users\Alex\Downloads") != null) problems.Add("moveKnownFolder refused an ordinary move");
        if (Why(@"C:\Elsewhere\Downloads") is not string same || !same.Contains("already on C:")) problems.Add("moveKnownFolder didn't refuse a move on the same drive");
        if (Why(@"C:\Elsewhere\Downloads", back: true) != null) problems.Add("moveKnownFolder's undo refused going back to its own drive");
        if (Why(@"D:\") != RootWords) problems.Add("moveKnownFolder didn't refuse a drive's top");
        if (Why(@"D:\Pics\Downloads") is not string inside || !inside.Contains("inside your Pictures")) problems.Add("moveKnownFolder didn't refuse moving into another known folder");
        if (Why(@"D:\Pics") is not string onto || !onto.Contains("inside your Pictures")) problems.Add("moveKnownFolder didn't refuse moving onto another known folder");
        if (Refusal(dl, from, @"D:\All", false, Fixed, [("Pictures", @"D:\All\Pics")], false) is not string around || !around.Contains("Pictures folder is inside")) problems.Add("moveKnownFolder didn't refuse a folder around another known folder");
        if (Why(@"E:\Downloads", drive: Usb) is not string usb || !usb.Contains("removable")) problems.Add("moveKnownFolder didn't refuse a removable drive");
        if (Why(@"D:\Downloads", oneDrive: true) is not string od || !od.Contains("OneDrive")) problems.Add("moveKnownFolder didn't send a OneDrive folder to OneDrive");
        if (!KnownFolders.InOneDrive(@"C:\Users\Alex\OneDrive - Contoso\Documents")) problems.Add("moveKnownFolder didn't see a work OneDrive folder");
        try { foreach (var f in KnownFolders.All) KnownFolders.Where(f); } catch (RigException e) { problems.Add($"moveKnownFolder couldn't read a known folder: {e.Message}"); }
    }

    /// Copies a made-up folder with a hidden file, a read-only file, a download's mark and a link in it, checks it, moves
    /// it and moves it back; a file that differs where it goes stops the copy and takes back what it made.
    static void Mover(List<string> problems)
    {
        string root = Path.Combine(Path.GetTempPath(), "rig-move-selftest-" + Guid.NewGuid().ToString("N")[..8]);
        string src = Path.Combine(root, "from", "Stuff"), dst = Path.Combine(root, "to", "Stuff"), outside = Path.Combine(root, "outside");
        FileStream? locked = null;
        try
        {
            Directory.CreateDirectory(Path.Combine(src, "deep", "deeper"));
            Directory.CreateDirectory(outside);
            File.WriteAllText(Path.Combine(outside, "keep.txt"), "outside");
            File.WriteAllText(Path.Combine(src, "a.txt"), new string('a', 5000));
            File.WriteAllText(Path.Combine(src, "deep", "deeper", "b.bin"), new string('b', 70_000));
            string ini = Path.Combine(src, "desktop.ini");
            File.WriteAllText(ini, "[.ShellClassInfo]");
            File.SetAttributes(ini, FileAttributes.Hidden | FileAttributes.System);
            string ro = Path.Combine(src, "deep", "ro.txt");
            File.WriteAllText(ro, "ro");
            File.SetAttributes(ro, FileAttributes.ReadOnly);
            File.WriteAllText(Path.Combine(src, "a.txt:Zone.Identifier"), "[ZoneTransfer]\r\nZoneId=3");
            string link = Path.Combine(src, "link");
            bool linked = Process.Start(new ProcessStartInfo("cmd.exe", $"/c mklink /J \"{link}\" \"{outside}\"") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true })!.WaitForExit(10_000) && Directory.Exists(link);

            var (entries, links) = FolderMover.List(src);
            if (entries.Count(e => !e.Dir) != 4 || (linked && links != 1)) problems.Add($"moveKnownFolder listed {entries.Count(e => !e.Dir)} files and {links} links, not 4 and 1");
            long ticks = 0, last = 0;
            var made = FolderMover.Copy(src, dst, entries, b => { ticks++; last = b; });
            if (last != FolderMover.Bytes(entries) || ticks == 0) problems.Add($"moveKnownFolder's progress ended at {last}, not {FolderMover.Bytes(entries)}");
            if (!File.Exists(Path.Combine(dst, "deep", "deeper", "b.bin")) || new FileInfo(Path.Combine(dst, "deep", "deeper", "b.bin")).Length != 70_000) problems.Add("moveKnownFolder's copy is missing a file");
            if ((File.GetAttributes(Path.Combine(dst, "desktop.ini")) & FileAttributes.Hidden) == 0) problems.Add("moveKnownFolder's copy lost a hidden file's attributes");
            try { if (!File.ReadAllText(Path.Combine(dst, "a.txt:Zone.Identifier")).Contains("ZoneId=3")) problems.Add("moveKnownFolder's copy lost a download's mark"); }
            catch (Exception e) { problems.Add($"moveKnownFolder's copy lost a download's mark ({e.Message})"); }
            if (Directory.Exists(Path.Combine(dst, "link"))) problems.Add("moveKnownFolder copied a link");

            locked = new FileStream(Path.Combine(src, "a.txt"), FileMode.Open, FileAccess.Read, FileShare.Read);
            int left = FolderMover.RemoveOld(src, entries);
            if (left != 1 || !File.Exists(Path.Combine(src, "a.txt"))) problems.Add($"moveKnownFolder left {left} files, not the 1 in use");
            if (File.Exists(Path.Combine(src, "deep", "ro.txt")) || File.Exists(Path.Combine(src, "deep", "deeper", "b.bin"))) problems.Add("moveKnownFolder left an original it copied");
            if (!File.Exists(Path.Combine(outside, "keep.txt"))) problems.Add("moveKnownFolder deleted something past a link");
            if (linked && !Directory.Exists(link)) problems.Add("moveKnownFolder deleted a link");
            locked.Dispose();
            locked = null;
            File.Delete(Path.Combine(src, "a.txt"));
            if (linked) Directory.Delete(link);
            FolderMover.RemoveOld(src, entries);
            if (Directory.Exists(src)) problems.Add("moveKnownFolder left the old folder once it was empty");

            // Back the other way, onto an earlier copy that matches, as Undo does when a file stayed behind.
            var (again, _) = FolderMover.List(dst);
            Directory.CreateDirectory(src);
            File.Copy(Path.Combine(dst, "a.txt"), Path.Combine(src, "a.txt"));
            File.SetLastWriteTimeUtc(Path.Combine(src, "a.txt"), File.GetLastWriteTimeUtc(Path.Combine(dst, "a.txt")));
            FolderMover.Copy(dst, src, again, _ => { });
            FolderMover.RemoveOld(dst, again);
            if (!File.Exists(Path.Combine(src, "deep", "deeper", "b.bin")) || Directory.Exists(dst)) problems.Add("moveKnownFolder didn't move the folder back");

            // A different file already where it goes: nothing is copied, and what it made is taken back.
            Directory.CreateDirectory(dst);
            File.WriteAllText(Path.Combine(dst, "a.txt"), "different");
            var (third, _) = FolderMover.List(src);
            try { FolderMover.Copy(src, dst, third, _ => { }); problems.Add("moveKnownFolder copied over a different file"); }
            catch (RigException) { }
            if (Directory.Exists(Path.Combine(dst, "deep"))) problems.Add("moveKnownFolder didn't take back what it made after a failed copy");
            if (made.Files.Count == 0) problems.Add("moveKnownFolder kept no note of what it made");
        }
        catch (Exception e) { problems.Add($"moveKnownFolder self-test hit a problem: {e.Message}"); }
        finally
        {
            locked?.Dispose();
            try { if (Directory.Exists(Path.Combine(src, "link"))) Directory.Delete(Path.Combine(src, "link")); } catch { }
            try
            {
                foreach (var f in Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories)) File.SetAttributes(f, FileAttributes.Normal);
                Directory.Delete(root, recursive: true);
            }
            catch { }
        }
    }

    /// On CI's runner only: its own Music folder, with a file in it, moved to another drive inside the PC through the
    /// op's own Preview, Apply, Verify and Undo, with Windows pointed there and back.
    static void Whole(List<string> problems)
    {
        var music = KnownFolders.Find("music")!;
        string? other = DriveInfo.GetDrives().FirstOrDefault(d => d.DriveType == DriveType.Fixed && d.IsReady && !string.Equals(d.Name, Path.GetPathRoot(Environment.SystemDirectory), StringComparison.OrdinalIgnoreCase) && d.AvailableFreeSpace > FolderMover.KeepFreeBytes + (1L << 30))?.Name;
        if (other == null) { WholeNote = "skipped: the runner has no second drive with 11 GB free"; return; }
        string was = KnownFolders.Where(music);
        var step = new MoveFolderStep();
        var op = step.Check(new JsonObject { ["name"] = OpName, ["folder"] = "music", ["to"] = other[..1] }).Op;
        string to = Target(op, music);
        try
        {
            Directory.CreateDirectory(was);
            string file = Path.Combine(was, "rig-selftest.txt");
            File.WriteAllText(file, "Rig's self-test");
            string line = step.Preview(op);
            if (line != $"{was}\nto {to}") problems.Add($"moveKnownFolder's preview read \"{line}\"");
            var back = step.Apply(op);
            if (step.Verify(op) is string notThere) problems.Add($"moveKnownFolder didn't hold: {notThere}");
            if (!File.Exists(Path.Combine(to, "rig-selftest.txt")) || File.Exists(file)) problems.Add("moveKnownFolder didn't move the file with the folder");
            using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders"))
                if (k?.GetValue("My Music", null, RegistryValueOptions.DoNotExpandEnvironmentNames) is not string reg || !KnownFolders.Same(Environment.ExpandEnvironmentVariables(reg), to)) problems.Add("moveKnownFolder didn't point User Shell Folders at the new place");
            if (step.Preview(op) != to) problems.Add("moveKnownFolder's read after the move isn't one line");
            step.Undo(op, back);
            if (!KnownFolders.Same(KnownFolders.Where(music), was) || !File.Exists(file) || Directory.Exists(to)) problems.Add("moveKnownFolder's undo didn't move it back");
            if (Directory.Exists(Path.GetDirectoryName(to)) && !Directory.EnumerateFileSystemEntries(Path.GetDirectoryName(to)!).Any()) problems.Add("moveKnownFolder's undo left the empty folder it made for the account");
            File.Delete(file);
            WholeNote = $"moved Music from {was} to {to} and back";
        }
        catch (Exception e) { problems.Add($"moveKnownFolder's whole move hit a problem: {e.Message}"); }
        finally
        {
            try { if (!KnownFolders.Same(KnownFolders.Where(music), was)) KnownFolders.Point(music, was); } catch { }
        }
    }
}
