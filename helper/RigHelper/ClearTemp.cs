// Clears the person's own temp folder: the native op `clearTemp` (ClearTempOp in packages/core/src/change.ts).
//
// It runs in the worker, as the person and never elevated, so it can only delete what the person could delete
// themselves, and only in their own temp folder (their profile's AppData\Local\Temp). The op carries nothing: where it
// works and which files go are this code's own rule, never something a proposal says.
//
// Only files that haven't changed since before yesterday go, so a program's work in progress stays. A file in use, or one
// Windows won't let the person delete, is skipped. Links are never followed and never deleted, so nothing outside the
// folder is reached. Empty folders made before yesterday go too; the temp folder itself stays.
//
// The cut-off is the start of yesterday, local time, rather than "24 hours ago", so the line Preview reads stays the same
// while the person looks at the card and approves it, and only moves at midnight.
//
// Deleted files don't come back, so the step is tier 3 with no undo.

using System.Diagnostics;
using System.Globalization;
using System.IO.Enumeration;
using System.Text.Json.Nodes;

namespace Rig.Helper;

sealed class ClearTempStep : INativeStep
{
    public const string OpName = "clearTemp";
    public const string NoUndo = "Rig can't bring back deleted files.";
    /// Each pass stops after this long, well inside the worker's own two minutes.
    static readonly TimeSpan Budget = TimeSpan.FromSeconds(80);

    public string Name => OpName;

    public NativeCheck Check(JsonObject op) =>
        new(new JsonObject { ["name"] = OpName }, 3, ["Deletes files, and Rig can't bring them back."], []);

    /// The person's temp folder: the account the worker runs as.
    internal static string Folder(JsonObject op)
    {
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolderOption.DoNotVerify);
        string profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile, Environment.SpecialFolderOption.DoNotVerify);
        if (local.Length == 0 || profile.Length == 0) throw new RigException("Rig couldn't find your temp folder, so it didn't delete anything.");
        string dir = Path.GetFullPath(Path.Combine(local, "Temp"));
        if (!dir.StartsWith(Path.GetFullPath(profile).TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase))
            throw new RigException("Your temp folder isn't inside your own folders, so Rig didn't delete anything.");
        var info = new DirectoryInfo(dir);
        if (!info.Exists) throw new RigException("Rig couldn't find your temp folder, so it didn't delete anything.");
        if ((info.Attributes & FileAttributes.ReparsePoint) != 0) throw new RigException("Your temp folder points somewhere else, so Rig didn't delete anything.");
        return dir;
    }

    /// The start of yesterday, local time: files last changed before it go.
    internal static DateTime Cut(DateTime now) => now.Date.AddDays(-1).ToUniversalTime();

    internal record struct Found(long Bytes, long Files, bool Partial);

    static EnumerationOptions Options() => new() { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = 0, ReturnSpecialDirectories = false };

    /// The files that would go: older than the cut-off on both dates, not links, not in a linked folder.
    internal static IEnumerable<FileInfo> Old(string dir, DateTime cut) =>
        new FileSystemEnumerable<FileInfo>(dir, (ref FileSystemEntry e) => (FileInfo)e.ToFileSystemInfo(), Options())
        {
            ShouldIncludePredicate = (ref FileSystemEntry e) => !e.IsDirectory && (e.Attributes & FileAttributes.ReparsePoint) == 0
                && e.LastWriteTimeUtc < cut && e.CreationTimeUtc < cut,
            ShouldRecursePredicate = (ref FileSystemEntry e) => (e.Attributes & FileAttributes.ReparsePoint) == 0,
        };

    internal static Found Count(string dir, DateTime cut)
    {
        var clock = Stopwatch.StartNew();
        long bytes = 0, n = 0;
        foreach (var f in Old(dir, cut))
        {
            bytes += f.Length;
            n++;
            if (clock.Elapsed > Budget) return new(bytes, n, true);
        }
        return new(bytes, n, false);
    }

    /// One line that reads the same while nothing old in the folder changes.
    internal static string Line(Found f, DateTime cut)
    {
        string day = cut.ToLocalTime().ToString("MMM d", CultureInfo.InvariantCulture);
        if (f.Files == 0) return $"Nothing from before {day}";
        string size = f.Bytes >= 1024L * 1024 * 1024 ? $"{f.Bytes / (1024.0 * 1024 * 1024):0.00} GB" : f.Bytes >= 1024 * 1024 ? $"{(long)Math.Round(f.Bytes / (1024.0 * 1024)):N0} MB" : "Under 1 MB";
        string files = f.Files == 1 ? "1 file" : $"{f.Files:N0} files";
        return $"{(f.Partial ? "At least " : "")}{size} in {files} from before {day}";
    }

    public string Preview(JsonObject op)
    {
        var cut = Cut(DateTime.Now);
        return Line(Count(Folder(op), cut), cut);
    }

    public JsonObject Apply(JsonObject op)
    {
        string dir = Folder(op);
        var (deleted, bytes, skipped, partial) = Clear(dir, Cut(DateTime.Now));
        return new JsonObject { ["deleted"] = deleted, ["bytes"] = bytes, ["skipped"] = skipped, ["partial"] = partial };
    }

    /// Deletes the old files, then the empty folders made before the cut-off, deepest first. Never the folder itself.
    internal static (long Deleted, long Bytes, long Skipped, bool Partial) Clear(string dir, DateTime cut)
    {
        var clock = Stopwatch.StartNew();
        long deleted = 0, bytes = 0, skipped = 0;
        foreach (var f in Old(dir, cut).ToList())
        {
            if (clock.Elapsed > Budget) return (deleted, bytes, skipped, true);
            try
            {
                long len = f.Length;
                if ((f.Attributes & FileAttributes.ReadOnly) != 0) f.Attributes &= ~FileAttributes.ReadOnly;
                f.Delete();
                deleted++;
                bytes += len;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { skipped++; }
        }
        var folders = new FileSystemEnumerable<DirectoryInfo>(dir, (ref FileSystemEntry e) => (DirectoryInfo)e.ToFileSystemInfo(), Options())
        {
            ShouldIncludePredicate = (ref FileSystemEntry e) => e.IsDirectory && (e.Attributes & FileAttributes.ReparsePoint) == 0 && e.CreationTimeUtc < cut,
            ShouldRecursePredicate = (ref FileSystemEntry e) => (e.Attributes & FileAttributes.ReparsePoint) == 0,
        }.OrderByDescending(d => d.FullName.Length).ToList();
        foreach (var d in folders)
        {
            if (clock.Elapsed > Budget) return (deleted, bytes, skipped, true);
            try { if (!d.EnumerateFileSystemInfos().Any()) d.Delete(recursive: false); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        return (deleted, bytes, skipped, false);
    }

    /// Files in use stay, so what's left isn't a failure: Preview's line after shows it.
    public string? Verify(JsonObject op) => null;

    public void Undo(JsonObject op, JsonObject back) => throw new RigException(NoUndo);

    /// For --selftest, in a folder of its own: old files go, new, locked and linked ones stay, and nothing past a link is reached.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        string root = Path.Combine(Path.GetTempPath(), "rig-clear-selftest-" + Guid.NewGuid().ToString("N")[..8]);
        string dir = Path.Combine(root, "temp"), outside = Path.Combine(root, "outside");
        FileStream? locked = null;
        try
        {
            Directory.CreateDirectory(Path.Combine(dir, "old", "deeper"));
            Directory.CreateDirectory(outside);
            var old = DateTime.UtcNow.AddDays(-3);
            string Make(string path, bool aged)
            {
                File.WriteAllText(path, new string('x', 1000));
                if (aged) { File.SetCreationTimeUtc(path, old); File.SetLastWriteTimeUtc(path, old); }
                return path;
            }
            string gone = Make(Path.Combine(dir, "old.tmp"), true), deep = Make(Path.Combine(dir, "old", "deeper", "a.tmp"), true);
            string ro = Make(Path.Combine(dir, "readonly.tmp"), true);
            File.SetAttributes(ro, FileAttributes.ReadOnly);
            string fresh = Make(Path.Combine(dir, "new.tmp"), false), busy = Make(Path.Combine(dir, "busy.tmp"), true);
            string far = Make(Path.Combine(outside, "keep.tmp"), true);
            foreach (string d in new[] { Path.Combine(dir, "old", "deeper"), Path.Combine(dir, "old") }) Directory.SetCreationTimeUtc(d, old);
            locked = new FileStream(busy, FileMode.Open, FileAccess.Read, FileShare.None);
            string link = Path.Combine(dir, "link");
            bool linked = Process.Start(new ProcessStartInfo("cmd.exe", $"/c mklink /J \"{link}\" \"{outside}\"") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true })!.WaitForExit(10_000) && Directory.Exists(link);
            if (!linked) problems.Add("clearTemp self-test couldn't make its folder link");

            var cut = Cut(DateTime.Now);
            var before = Count(dir, cut);
            if (before.Files != 4) problems.Add($"clearTemp counted {before.Files} old files, not 4");
            var (deleted, _, skipped, partial) = Clear(dir, cut);
            if (deleted != 3 || skipped != 1 || partial) problems.Add($"clearTemp deleted {deleted} and skipped {skipped}, not 3 and 1");
            foreach (string f in new[] { gone, deep, ro }) if (File.Exists(f)) problems.Add($"clearTemp left an old file: {Path.GetFileName(f)}");
            foreach (string f in new[] { fresh, busy, far }) if (!File.Exists(f)) problems.Add($"clearTemp deleted a file it should leave: {Path.GetFileName(f)}");
            if (Directory.Exists(Path.Combine(dir, "old"))) problems.Add("clearTemp left an old empty folder");
            if (linked && !Directory.Exists(link)) problems.Add("clearTemp deleted a folder link");
            if (!Directory.Exists(dir)) problems.Add("clearTemp deleted the folder itself");
            string after = Line(Count(dir, cut), cut);
            if (!after.StartsWith("Under 1 MB in 1 file from before ", StringComparison.Ordinal)) problems.Add($"clearTemp read after: {after}");
            if (Line(new Found(0, 0, false), cut) != $"Nothing from before {cut.ToLocalTime().ToString("MMM d", CultureInfo.InvariantCulture)}") problems.Add("clearTemp's empty line is wrong");

            var step = new ClearTempStep();
            var checkd = step.Check(new JsonObject { ["name"] = OpName, ["path"] = @"C:\Windows" });
            if (checkd.Tier != 3 || checkd.Op.Count != 1 || checkd.Touches.Count != 0) problems.Add("clearTemp's check kept more than its name, or isn't tier 3");
            try { step.Undo(checkd.Op, []); problems.Add("clearTemp's undo didn't refuse"); } catch (RigException) { }
            try { Folder(checkd.Op); } catch (RigException e) { problems.Add($"clearTemp couldn't find the temp folder: {e.Message}"); }
        }
        catch (Exception e) { problems.Add($"clearTemp self-test hit a problem: {e.Message}"); }
        finally
        {
            locked?.Dispose();
            try { string link = Path.Combine(dir, "link"); if (Directory.Exists(link)) Directory.Delete(link); } catch { }
            try { Directory.Delete(root, recursive: true); } catch { }
        }
        return problems;
    }
}
