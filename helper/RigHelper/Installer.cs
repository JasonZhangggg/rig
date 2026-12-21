// Starts an installer Rig downloaded: the native op `runInstaller` (RunInstallerOp in packages/core/src/installer.ts).
//
// The op names a place under Rig's downloads folder and a few words for the card. Everything else is the helper's own:
// - Which file. Only one a download step kept, by that download's record in the admin-only store of applied changes:
//   the download's own .exe or .msi, or one Rig unpacked from its zip. The record holds the SHA-256 Rig wrote down and
//   who signed the file, and only admins can write it.
// - Whether it is still that file. Its bytes must hash to the record's SHA-256, no folder on the way or the file itself
//   may be a link, and it must carry its own valid signature from a listed maker, the same one as when Rig downloaded it.
// - What runs. C:\Rig is the person's to write, so a program run from there with admin rights could load a DLL planted
//   beside it. The helper copies the files the record names into a fresh folder only admins can change, checking each
//   one's hash as it copies, checks the installer's copy again (hash and signature) and starts that copy: the file itself
//   for an .exe, Windows' own msiexec /i for an .msi, with no other argument.
// - With admin rights, behind Windows' permission prompt like every admin step, on the person's desktop so they see the
//   installer and click through it. The helper waits for it to close, at most `installers.minutes`, and says how it ended.
//
// Undo: none. Rig can't take back what an installer did; Windows' Apps list or the restore point made first can.

using System.ComponentModel;
using System.Diagnostics;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

/// The installer a download kept, as that download's record says: the folder it lives in, its path there, its SHA-256 and
/// signer when Rig kept it, and every file of the download, which is what gets copied.
public sealed record KeptInstaller(string Record, string Source, string Rel, string Sha256, string Signer, IReadOnlyList<(string Path, string Sha256)> Files)
{
    public JsonObject ToJson() => new()
    {
        ["record"] = Record, ["source"] = Source, ["rel"] = Rel, ["sha256"] = Sha256, ["signer"] = Signer,
        ["files"] = new JsonArray(Files.Select(f => (JsonNode)new JsonObject { ["path"] = f.Path, ["sha256"] = f.Sha256 }).ToArray()),
    };

    static string Str(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s : throw new RigException("Rig lost its note of which download this is, so it didn't start anything. Ask again.");

    public static KeptInstaller From(JsonNode? held) =>
        held is JsonObject o
            ? new KeptInstaller(Str(o["record"]), Str(o["source"]), Str(o["rel"]), Str(o["sha256"]), Str(o["signer"]), (o["files"] as JsonArray ?? []).Select(f => (Str(f?["path"]), Str(f?["sha256"]))).ToList())
            : throw new RigException("Rig lost its note of which download this is, so it didn't start anything. Ask again.");
}

/// How a started installer ended. `Ended` is false when it was still open when Rig stopped waiting.
public sealed record Started(bool Ended, int Exit);

/// Finds, checks, copies and starts an installer under `root` (Rig's downloads folder), copying into `copies`. `signer`
/// names who validly signed a file in itself (Signature.Embedded); `start` starts a program and waits for it.
public sealed class Installer(string root, string copies, Func<string, string?> signer, Func<string, IReadOnlyList<string>, string, int, Started> start, int minutes)
{
    public static Installer Real() => new(DownloadRules.Folder, Path.Combine(Path.GetDirectoryName(CommandStore.AdminRoot)!, "Installers"), Signature.Embedded, Start, DownloadRules.InstallerMinutes);

    /// The self-test's stand-in. Only code in this process can set it.
    internal static Installer? TestOnly { get; set; }
    public static Installer Now => TestOnly ?? Real();

    public const string NoRecord = "Rig has no record of downloading this file, so it won't start it. Download it with Rig first, then ask again.";
    public const string Undo = "Rig can't undo what an installer does. Uninstall it from Windows' Apps list, or go back to the restore point Rig made first.";

    // ----- The place, as installerPlace in installer.ts reads it -----

    public static readonly string PlaceWords = $"An installer step needs the full path of a file Rig downloaded: the download's own file, or one Rig unpacked from its zip, under {DownloadRules.Folder}.";
    public static readonly string KindWords = $"Rig only starts an installer: a file ending in {string.Join(" or ", DownloadRules.InstallerKinds.Order(StringComparer.Ordinal))}.";
    static readonly Regex Part = new(@"^[\x20-\x7e]{1,100}\z", RegexOptions.CultureInvariant);
    static readonly Regex Device = new(@"^(con|prn|aux|nul|com[0-9]|lpt[0-9])\z", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);
    const int MaxDepth = 10;

    /// The place as Rig keeps it, or null with `problem` saying why: the same answer as installerPlace in installer.ts.
    public static string? Place(string? raw, out string problem)
    {
        problem = PlaceWords;
        string folder = DownloadRules.Folder;
        if (raw == null || raw.Length > 400 || raw.Length <= folder.Length + 1 || !raw.StartsWith(folder + "\\", StringComparison.OrdinalIgnoreCase)) return null;
        string[] parts = raw[(folder.Length + 1)..].Split('\\');
        string host = parts[0].ToLowerInvariant();
        if (!DownloadRules.Hosts.Contains(host) || parts.Length < 2 || parts.Length - 1 > MaxDepth) return null;
        if (parts.Any(p => !Part.IsMatch(p) || p.IndexOfAny(['<', '>', ':', '"', '|', '?', '*', '/']) >= 0 || p is "." or ".." || p.EndsWith('.') || p.EndsWith(' ') || p.StartsWith(' ') || Device.IsMatch(p.Split('.')[0]))) return null;
        if (!DownloadRules.InstallerKinds.Contains(DownloadRules.End(parts[^1]))) { problem = KindWords; return null; }
        return string.Join('\\', [folder, host, .. parts[1..]]);
    }

    // ----- Which download -----

    static string? Text(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s : null;

    /// The installer at `place` that a download in these records kept, newest record first, or a refusal in plain words.
    public KeptInstaller Find(IEnumerable<JsonObject> records, string place)
    {
        string[] parts = place[(DownloadRules.Folder.Length + 1)..].Split('\\');
        string host = parts[0];
        foreach (var rec in records)
        {
            if (rec["undone"] != null || rec["step"]?["kind"]?.ToString() != "native" || rec["step"]?["op"] is not JsonObject op || Text(op["name"]) != DownloadStep.OpName) continue;
            if (MakerUrl.Parse(Text(op["url"])) is not MakerUrl url || url.Host != host || url.FileName() is not string name) continue;
            if (rec["back"] is not JsonObject back || Text(back["sha256"]) is not string sha) continue;
            string id = Text(rec["id"]) ?? "";
            string hostDir = Path.Combine(root, host);
            if (parts.Length == 2 && string.Equals(parts[1], name, StringComparison.OrdinalIgnoreCase) && DownloadRules.InstallerKinds.Contains(DownloadRules.End(name)))
                return new KeptInstaller(id, hostDir, name, sha, Text(back["signer"]) ?? throw Unsigned(name), [(name, sha)]);
            if (DownloadRules.End(name) != ".zip" || parts.Length < 3 || !string.Equals(parts[1], name[..^4], StringComparison.OrdinalIgnoreCase)) continue;
            string inner = string.Join('\\', parts[2..]);
            var entries = (back["unpacked"] as JsonArray ?? []).Select(e => (Path: Text(e?["path"]), Sha: Text(e?["sha256"]), Signer: Text(e?["signer"])))
                .Where(e => e.Path != null && e.Sha != null).Select(e => (Path: e.Path!, Sha: e.Sha!, e.Signer)).ToList();
            if (entries.FirstOrDefault(e => string.Equals(e.Path, inner, StringComparison.OrdinalIgnoreCase)) is not { Path: not null } match) continue;
            return new KeptInstaller(id, Path.Combine(hostDir, name[..^4]), match.Path, match.Sha, match.Signer ?? throw Unsigned(parts[^1]), entries.Select(e => (e.Path, e.Sha)).ToList());
        }
        throw new RigException(NoRecord);
    }

    static RigException Unsigned(string name) => new($"Rig's record of this download doesn't say who signed {name}, so it won't start it. Download it again with Rig, then ask again.");

    // ----- Is it still that file -----

    /// The path of a file in the download, which must stay inside its folder once Windows has read it.
    static string Full(string dir, string rel)
    {
        string full = Path.GetFullPath(Path.Combine([dir, .. rel.Split('\\')])), home = Path.GetFullPath(dir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        if (!full.StartsWith(home, StringComparison.OrdinalIgnoreCase) || rel.Split('\\').Any(p => p is "" or "." or "..")) throw new RigException("A file in this download would be outside its own folder, so Rig didn't start anything.");
        return full;
    }

    /// Whether the path, or any folder on the way to it from Rig's downloads folder (that one included), is a link.
    bool Linked(string path)
    {
        string top = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar);
        for (string? at = path; at != null && at.Length >= top.Length; at = Path.GetDirectoryName(at))
        {
            if ((File.Exists(at) || Directory.Exists(at)) && (File.GetAttributes(at) & FileAttributes.ReparsePoint) != 0) return true;
            if (string.Equals(at, top, StringComparison.OrdinalIgnoreCase)) break;
        }
        return false;
    }

    /// What is wrong with a file Rig is about to start as the installer, or null when it is the one the record vouches for.
    string? Wrong(string file, string shown, KeptInstaller kept)
    {
        if (!File.Exists(file)) return $"{shown} isn't there any more.";
        if (Linked(file)) return $"{shown}, or a folder it's in, points somewhere else now.";
        if (Downloader.HashOf(file) != kept.Sha256) return $"{shown} has changed since Rig downloaded it.";
        string? who = signer(file);
        if (who == null) return $"{shown} has no valid signature of its own.";
        if (!DownloadRules.Signers.Contains(who)) return $"{shown} is signed by {(who.Length == 0 ? "someone Windows can't name" : who)}, who isn't one of the makers Rig knows.";
        if (!string.Equals(who, kept.Signer, StringComparison.OrdinalIgnoreCase)) return $"{shown} is signed by {who} now, not by {kept.Signer} as when Rig downloaded it.";
        return null;
    }

    /// The installer as it is now, checked again from its bytes: the line the card shows, and what is wrong, if anything.
    public (string Line, string? Problem) Look(KeptInstaller kept)
    {
        string name = kept.Rel.Split('\\')[^1];
        string file = Full(kept.Source, kept.Rel);
        string where = $"{name} in {Path.GetDirectoryName(Place(file))}";
        string? problem = Wrong(file, name, kept);
        if (problem != null) return ($"{where}\n{problem}", problem);
        return ($"{where}\n{Downloader.Size(new FileInfo(file).Length)}. Signed by {kept.Signer}, as when Rig downloaded it. SHA-256 {kept.Sha256[..12]}.", null);
    }

    /// The path as the card shows it, under the real downloads folder, whatever folder a self-test keeps them in.
    string Place(string file) => DownloadRules.Folder + file[Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar).Length..];

    // ----- Copy and start -----

    /// Copies the download into a new folder only admins can change, checks the installer's copy again, and starts it.
    public Started Run(KeptInstaller kept)
    {
        var (_, problem) = Look(kept);
        if (problem != null) throw new RigException($"{problem} Rig didn't start it.");
        string dir = Copy(kept);
        string copy = Full(dir, kept.Rel);
        // The copy is what runs, so it is what is checked last, right before it starts.
        if (Wrong(copy, kept.Rel.Split('\\')[^1], kept) is string changed) throw new RigException($"{changed} Rig didn't start it.");
        bool msi = DownloadRules.End(copy) == ".msi";
        string exe = msi ? Path.Combine(Environment.SystemDirectory, "msiexec.exe") : copy;
        IReadOnlyList<string> args = msi ? ["/i", copy] : [];
        return start(exe, args, Path.GetDirectoryName(copy)!, minutes * 60_000);
    }

    string Copy(KeptInstaller kept)
    {
        if (OperatingSystem.IsWindows()) CommandStore.Secure(copies);
        else Directory.CreateDirectory(copies);
        // Copies from an earlier day are left from installers that finished long ago.
        foreach (var old in new DirectoryInfo(copies).EnumerateDirectories().Where(d => d.CreationTimeUtc < DateTime.UtcNow.AddDays(-1)))
            try { old.Delete(recursive: true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        string dir = Directory.CreateDirectory(Path.Combine(copies, CommandStore.NewId())).FullName;
        if (OperatingSystem.IsWindows() && !AdminFile.Trusted(Path.Combine(dir, "x"))) throw new RigException("Rig's folder for installers isn't one only admins can change, so Rig didn't start anything.");
        foreach (var (rel, sha) in kept.Files)
        {
            string from = Full(kept.Source, rel);
            bool installer = string.Equals(rel, kept.Rel, StringComparison.OrdinalIgnoreCase);
            // A file the person deleted since isn't copied; one that changed, or became a link, stops it all.
            if (!File.Exists(from) && !installer) continue;
            if (Linked(from)) throw new RigException($"{rel}, or a folder it's in, points somewhere else now, so Rig didn't start the installer.");
            string to = Full(dir, rel);
            Directory.CreateDirectory(Path.GetDirectoryName(to)!);
            using (var i = new FileStream(from, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (var o = new FileStream(to, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            using (var hash = System.Security.Cryptography.IncrementalHash.CreateHash(System.Security.Cryptography.HashAlgorithmName.SHA256))
            {
                var buffer = new byte[1 << 16];
                int n;
                while ((n = i.Read(buffer, 0, buffer.Length)) > 0) { hash.AppendData(buffer, 0, n); o.Write(buffer, 0, n); }
                if (Convert.ToHexString(hash.GetHashAndReset()).ToLowerInvariant() != sha) throw new RigException($"{rel} has changed since Rig downloaded it, so Rig didn't start the installer.");
            }
        }
        return dir;
    }

    /// Starts a program with these arguments in this folder, on the desktop the helper is on, and waits for it to close.
    public static Started Start(string exe, IReadOnlyList<string> args, string dir, int timeoutMs)
    {
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false, WorkingDirectory = dir };
        foreach (var a in args) psi.ArgumentList.Add(a);
        try
        {
            using var p = Process.Start(psi) ?? throw new RigException("Windows didn't start the installer. Nothing ran.");
            return p.WaitForExit(timeoutMs) ? new Started(true, p.ExitCode) : new Started(false, 0);
        }
        catch (Win32Exception e) { throw new RigException($"Windows didn't start the installer ({e.Message.TrimEnd('.')}). Nothing ran."); }
    }

    /// How the installer ended, in plain words, with its exit code. Windows Installer's own codes have their own words.
    public static string Says(Started s, int minutes) => !s.Ended
        ? $"The installer was still open after {minutes} minutes, so Rig stopped waiting. It may still be running: finish it in its own window."
        : s.Exit switch
        {
            0 => "The installer finished without an error (exit code 0).",
            3010 => "The installer finished, and Windows needs a restart to complete it (exit code 3010). Restart when you're ready.",
            1641 => "The installer finished and started a restart (exit code 1641).",
            1602 => "The installer was cancelled (exit code 1602).",
            1603 => "The installer stopped with an error (exit code 1603). Windows' Apps list shows whether anything was installed.",
            _ => $"The installer ended with exit code {s.Exit}. Rig doesn't know what that code means for this installer, so check Windows' Apps list.",
        };
}

sealed class RunInstallerStep : INativeStep
{
    public const string OpName = "runInstaller";
    public string Name => OpName;
    public bool Admin => true;
    public bool FreshRestorePoint => true;
    public IReadOnlySet<string> Expects { get; } = new HashSet<string> { "services", "run", "scheduledTasks" };

    public const string Tier = "Starts an installer Rig downloaded, only while it's the exact file Rig kept and the same maker signed it. Rig makes a restore point first. Rig can't undo what an installer does.";
    static readonly Regex What = new(@"^[\x20-\x7e]{1,120}\z", RegexOptions.CultureInvariant);
    static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s : null;

    public NativeCheck Check(JsonObject op)
    {
        if (!Native.IsAdmin()) throw new RigException(ProtectionStep.NeedsAdmin);
        string place = Installer.Place(Str(op["place"]), out string problem) ?? throw new RigException(problem);
        if (Str(op["what"]) is not string what || !What.IsMatch(what) || what.Trim().Length == 0) throw new RigException("An installer step needs a few plain words on what it installs.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["place"] = place, ["what"] = what }, 3, [Tier], []);
    }

    public NativeCheck CheckWith(JsonObject op, CommandStore store)
    {
        var found = Check(op);
        var installer = Installer.Now;
        var kept = installer.Find(store.Records(), found.Op["place"]!.ToString());
        if (installer.Look(kept).Problem is string problem) throw new RigException($"{problem} Rig won't start it.");
        return found with { Held = kept.ToJson() };
    }

    public string Preview(JsonObject op) => Installer.Now.Look(KeptInstaller.From(op["held"])).Line;

    public JsonObject Apply(JsonObject op)
    {
        var started = Installer.Now.Run(KeptInstaller.From(op["held"]));
        return new JsonObject { ["ended"] = started.Ended, ["exit"] = started.Exit, ["says"] = Installer.Says(started, DownloadRules.InstallerMinutes) };
    }

    // The installer changes what it installs, not the file Rig kept: there's nothing of Rig's to read back.
    public string? Verify(JsonObject op) => null;

    public void Undo(JsonObject op, JsonObject back) => throw new RigException(Installer.Undo);
}
