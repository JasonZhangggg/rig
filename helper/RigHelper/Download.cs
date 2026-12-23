// Downloads a maker's file and keeps it: the native op `download` (DownloadOp in packages/core/src/download.ts).
//
// It runs in the worker, as the person and never elevated. The op carries an address, the checksum the maker's page
// listed (when it listed one) and a few words for the card. Everything else is this code's own rule, from
// rules/downloads.json (embedded): which hosts, where the file goes and under what name, how big it may be, and whose
// signature it must carry. Nothing downloaded is ever run or opened by a program; a .zip is read by this code alone.
//
// Each of these can only happen one way, because the type that would let it happen otherwise doesn't exist:
// - A request goes to a host on the list over https. The fetcher takes a MakerUrl, and only MakerUrl.Parse makes one.
//   Redirects are followed here, one at a time, each parsed the same way.
// - A file is written inside Rig's downloads folder. Every path is built by Downloader from its root, a host from the
//   list and a name it cleaned; no path comes from the op, a header or a zip entry without passing Inside().
// - A file stays only if it passed. It is written under a part name, checked there, and renamed last. Any failure
//   deletes everything this run wrote.
// - Undo deletes a file only when its SHA-256 is the one this code wrote down when it kept it.
//
// As the person rather than with admin rights: anyone signed in may make a folder on C:, the files are the person's own
// to keep or delete, and a worker with their rights can't be turned on the rest of the PC by a bad zip or a bad address.

using System.Diagnostics;
using System.Globalization;
using System.IO.Compression;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

/// rules/downloads.json.
public static class DownloadRules
{
    static readonly JsonObject Table = JsonNode.Parse(CommandCheck.Resource("Rig.Rules.downloads.json"))!.AsObject();
    static HashSet<string> Set(JsonNode? list, IEqualityComparer<string> how) => new(list!.AsArray().Select(x => x!.GetValue<string>()), how);

    public static readonly HashSet<string> Hosts = Set(Table["hosts"], StringComparer.Ordinal);
    public static readonly HashSet<string> Signers = Set(Table["signers"], StringComparer.OrdinalIgnoreCase);
    public static readonly string Folder = Table["folder"]!.GetValue<string>();
    public static readonly long MaxBytes = Table["maxBytes"]!.GetValue<long>();
    public static readonly HashSet<string> Kinds = Set(Table["kinds"], StringComparer.Ordinal);
    public static readonly int UnpackFiles = Table["unpack"]!["files"]!.GetValue<int>();
    public static readonly long UnpackBytes = Table["unpack"]!["bytes"]!.GetValue<long>();
    public static readonly HashSet<string> Signed = Set(Table["unpack"]!["signed"], StringComparer.Ordinal);
    public static readonly HashSet<string> Skipped = Set(Table["unpack"]!["skipped"], StringComparer.Ordinal);
    public static readonly HashSet<string> InstallerKinds = Set(Table["installers"]!["kinds"], StringComparer.Ordinal);
    public static readonly int InstallerMinutes = Table["installers"]!["minutes"]!.GetValue<int>();

    /// A name's ending from its last dot, in lower case; "" when it has none.
    public static string End(string name) => name.LastIndexOf('.') is int at and >= 0 ? name[at..].ToLowerInvariant() : "";
}

/// An address on one of the makers' hosts, as Rig keeps it: makerUrl in download.ts gives the same answer.
public sealed class MakerUrl
{
    public string Text { get; }
    public string Host { get; }
    public string Path { get; }

    MakerUrl(string text, string host, string path) => (Text, Host, Path) = (text, host, path);

    const int MaxLength = 2000;
    static readonly Regex Address = new(@"^https://([a-z0-9.-]{1,253})(/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*)?(\?[A-Za-z0-9._~!$&'()*+,;=:@%/?-]*)?\z", RegexOptions.CultureInvariant);
    static readonly Regex Coded = new("%(2e|2f|5c|00)", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);
    static readonly Regex Device = new(@"^(con|prn|aux|nul|com[0-9]|lpt[0-9])\z", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);

    static string LowerAscii(string s) => string.Create(s.Length, s, (to, from) => { for (int i = 0; i < from.Length; i++) to[i] = from[i] is >= 'A' and <= 'Z' ? (char)(from[i] + 32) : from[i]; });

    /// Null for anything but https to a host on the list, written so every program reads the same address.
    public static MakerUrl? Parse(string? text)
    {
        if (text == null || text.Length > MaxLength) return null;
        int hash = text.IndexOf('#');
        string whole = hash < 0 ? text : text[..hash];
        if (whole.Length < 8 || !LowerAscii(whole[..8]).Equals("https://", StringComparison.Ordinal)) return null;
        int end = whole.IndexOfAny(['/', '?'], 8);
        if (end < 0) end = whole.Length;
        var m = Address.Match(LowerAscii(whole[..end]) + whole[end..]);
        if (!m.Success || !DownloadRules.Hosts.Contains(m.Groups[1].Value)) return null;
        string path = m.Groups[2].Value.Length > 0 ? m.Groups[2].Value : "/";
        if (path.Split('/').Any(part => part is "." or "..") || Coded.IsMatch(path)) return null;
        return new MakerUrl($"https://{m.Groups[1].Value}{path}{m.Groups[3].Value}", m.Groups[1].Value, path);
    }

    /// Where a redirect leads, or null when Rig won't follow it: a whole https address on the list, or a path on this host.
    public MakerUrl? Follow(string? location) =>
        location == null ? null
        : location.StartsWith('/') && !location.StartsWith("//", StringComparison.Ordinal) ? Parse($"https://{Host}{location}")
        : Parse(location);

    /// The name Rig keeps the file under, or null when it isn't a kind Rig keeps: downloadFileName in download.ts.
    public string? FileName()
    {
        string last = Path[(Path.LastIndexOf('/') + 1)..];
        var clean = new StringBuilder(last.Length);
        foreach (char c in last) clean.Append(c is (>= 'A' and <= 'Z') or (>= 'a' and <= 'z') or (>= '0' and <= '9') or '.' or '_' or '-' ? c : '_');
        string name = clean.ToString().TrimStart('.', '_', '-');
        if (name.Length > 80) name = name[^80..].TrimStart('.', '_', '-');
        string end = DownloadRules.End(name);
        if (end.Length == 0 || name.Length <= end.Length || !DownloadRules.Kinds.Contains(end)) return null;
        return Device.IsMatch(name[..name.IndexOf('.')]) ? null : name;
    }

    public override string ToString() => Text;
}

/// One answer from a maker's server. `Location` is the header as sent, read by MakerUrl alone.
public sealed record Fetched(int Status, string? Location, long? Length, Stream Body) : IDisposable
{
    public void Dispose() => Body.Dispose();
}

/// How Rig asks a maker's server for a file. It can only be asked for a MakerUrl, and never follows a redirect itself.
public interface IFetcher
{
    Fetched Get(MakerUrl url, CancellationToken stop);
}

sealed class HttpFetcher : IFetcher
{
    static readonly HttpClient Client = Make();

    static HttpClient Make()
    {
        var client = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, UseCookies = false, AutomaticDecompression = System.Net.DecompressionMethods.None, ConnectTimeout = TimeSpan.FromSeconds(30) })
        {
            Timeout = Timeout.InfiniteTimeSpan,
        };
        client.DefaultRequestHeaders.UserAgent.ParseAdd($"RigHelper/{typeof(HttpFetcher).Assembly.GetName().Version?.ToString(3) ?? "0"}");
        client.DefaultRequestHeaders.AcceptEncoding.ParseAdd("identity");
        return client;
    }

    public Fetched Get(MakerUrl url, CancellationToken stop)
    {
        var uri = new Uri(url.Text);
        // .NET's reading of the address must be Rig's own, or the request could go somewhere the check didn't see.
        if (uri.Scheme != "https" || uri.Host != url.Host || !uri.IsDefaultPort || uri.UserInfo.Length > 0) throw new RigException(Downloader.BadAddress);
        var response = Client.Send(new HttpRequestMessage(HttpMethod.Get, uri), HttpCompletionOption.ResponseHeadersRead, stop);
        string? location = response.Headers.TryGetValues("Location", out var values) ? values.FirstOrDefault() : null;
        return new Fetched((int)response.StatusCode, location, response.Content.Headers.ContentLength, response.Content.ReadAsStream(stop));
    }
}

/// What Rig kept: the file, and for a .zip the files it unpacked, each with the SHA-256 undo checks before it deletes.
/// `Signer` signed the file itself; `SignedBy` names who signed each unpacked file that had to be signed. The installer
/// step starts a file only while the same signer signs it.
public sealed record Kept(string File, long Bytes, string Sha256, bool Matched, IReadOnlyList<string> Signers, int SignedInside, int LeftInZip, IReadOnlyList<(string Path, string Sha256)> Unpacked, string? Signer = null, IReadOnlyDictionary<string, string>? SignedBy = null);

/// The person's Cancel, as the Rig app leaves it: an empty file beside the progress file, since the helper answers nothing
/// else while a step runs. All it can do is stop a download, which then keeps nothing.
public static class StepCancel
{
    static string Asking => Path.Combine(Path.GetDirectoryName(FolderMover.ProgressFile)!, "step-cancel");
    public static bool Asked() { try { return File.Exists(Asking); } catch { return false; } }
    /// Before a download starts and once it ends, so a Cancel only ever stops the one it was pressed for.
    public static void Clear() { try { File.Delete(Asking); } catch { } }
}

/// Fetches, checks and keeps one file under `root`. `signer` answers who validly signed a file, by its own signature or by
/// one of the given catalogs listing it (Signature.Signer, then Signature.SignerIn).
public sealed class Downloader(string root, IFetcher fetcher, Func<string, IReadOnlyList<string>, string?> signer, long maxBytes, TimeSpan budget)
{
    public const string BadAddress = "Rig only downloads from the makers' own sites on its list, over https.";
    public const string NotYet = "Not downloaded yet";
    public const string Cancelled = "You cancelled the download. Nothing was kept.";
    const string PartPrefix = "rig-part.";
    const int MaxRedirects = 5;

    public Downloader() : this(DownloadRules.Folder, new HttpFetcher(), (file, catalogs) => Signature.Signer(file) ?? Signature.SignerIn(file, catalogs), DownloadRules.MaxBytes, TimeSpan.FromMinutes(25)) { }

    /// Where a download goes. Only these three paths, and paths inside `Folder`, are ever written or deleted.
    public sealed record Place(string HostDir, string File, string? Folder, string Name);

    public Place PlaceOf(MakerUrl url)
    {
        string name = url.FileName() ?? throw new RigException(BadAddress);
        string dir = Path.Combine(root, url.Host), file = Path.Combine(dir, name);
        return new Place(dir, file, DownloadRules.End(name) == ".zip" ? file[..^4] : null, name);
    }

    /// A path Rig is about to write or delete must be inside `dir` once Windows has read it.
    static string Inside(string dir, string path)
    {
        string full = Path.GetFullPath(path), home = Path.GetFullPath(dir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        if (!full.StartsWith(home, StringComparison.OrdinalIgnoreCase) || full != path) throw new RigException("A file in this download would land outside Rig's downloads folder, so Rig kept nothing.");
        return full;
    }

    /// Makes Rig's folder for this host, refusing a link in place of any folder on the way: a link would send the file elsewhere.
    void MakeFolders(Place place)
    {
        foreach (string? dir in new[] { Path.GetDirectoryName(root.TrimEnd(Path.DirectorySeparatorChar)), root, place.HostDir })
        {
            if (string.IsNullOrEmpty(dir)) continue;
            Directory.CreateDirectory(dir);
            if ((new DirectoryInfo(dir).Attributes & FileAttributes.ReparsePoint) != 0) throw new RigException($"{dir} points somewhere else, so Rig didn't download anything. Delete it and ask again.");
        }
        Inside(root, place.File);
    }

    internal static string Size(long bytes) =>
        bytes >= 1L << 30 ? string.Create(CultureInfo.InvariantCulture, $"{bytes / (double)(1L << 30):0.00} GB")
        : bytes >= 1L << 20 ? string.Create(CultureInfo.InvariantCulture, $"{bytes / (double)(1L << 20):0.0} MB")
        : string.Create(CultureInfo.InvariantCulture, $"{Math.Max(1, bytes / 1024)} KB");

    static string Hex(byte[] hash) => Convert.ToHexString(hash).ToLowerInvariant();

    /// A checksum as a sentence shows it: enough to tell two apart at a glance.
    static string Short(string sha) => sha[..12];

    internal static string HashOf(string file)
    {
        using var f = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read);
        return Hex(SHA256.HashData(f));
    }

    static void Drop(string? path)
    {
        if (path == null) return;
        try
        {
            if (Directory.Exists(path)) Directory.Delete(path, recursive: true);
            else if (File.Exists(path)) { File.SetAttributes(path, FileAttributes.Normal); File.Delete(path); }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    /// Follows redirects itself: each one must be another address Rig would have fetched, and the last must name the same file.
    Fetched Open(MakerUrl url, string name, CancellationToken stop)
    {
        var at = url;
        for (int hop = 0; ; hop++)
        {
            var got = fetcher.Get(at, stop);
            if (got.Status is 301 or 302 or 303 or 307 or 308)
            {
                got.Dispose();
                if (hop >= MaxRedirects) throw new RigException("The maker's site kept sending Rig on to another address, so Rig stopped. Nothing was kept.");
                at = at.Follow(got.Location) ?? throw new RigException("The maker's site sent Rig on to an address that isn't one of the makers' own sites, so Rig stopped. Nothing was kept.");
                continue;
            }
            if (got.Status != 200)
            {
                got.Dispose();
                throw new RigException($"The maker's site didn't send the file (it answered {got.Status}). Nothing was kept.");
            }
            if (at.FileName() != name)
            {
                got.Dispose();
                throw new RigException($"The address led to a different file than {name}, so Rig stopped. Nothing was kept. Ask again with the file's own address.");
            }
            return got;
        }
    }

    static string TooBig(long max) => $"The file is bigger than the {Size(max)} Rig keeps, so Rig stopped. Nothing was kept.";

    /// Copies at most `max` bytes, hashing as it goes. One more byte than that is a refusal, whatever the server said the size was.
    static (long Bytes, string Sha256) Copy(Stream from, Stream to, long max, string tooBig, CancellationToken stop, Action<long>? each = null)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buffer = new byte[1 << 16];
        long total = 0;
        while (true)
        {
            int n = from.ReadAsync(buffer, stop).AsTask().GetAwaiter().GetResult();
            if (n <= 0) break;
            total += n;
            if (total > max) throw new RigException(tooBig);
            hash.AppendData(buffer, 0, n);
            to.Write(buffer, 0, n);
            each?.Invoke(total);
        }
        return (total, Hex(hash.GetHashAndReset()));
    }

    static readonly Dictionary<string, byte[]> Starts = new()
    {
        [".zip"] = "PK"u8.ToArray(), [".exe"] = "MZ"u8.ToArray(), [".cab"] = "MSCF"u8.ToArray(), [".msi"] = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1],
    };

    static bool StartsWith(string file, byte[] start)
    {
        using var f = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read);
        var head = new byte[start.Length];
        return f.ReadAtLeast(head, head.Length, throwOnEndOfStream: false) == head.Length && head.AsSpan().SequenceEqual(start);
    }

    /// The listed signer of this file, or what is wrong with its signature. `catalogs` are the package's own .cat files, each
    /// already found signed by a listed signer: a driver's files are often signed only by being listed in one.
    (string? Who, string? Problem) SignerOf(string file, string shown, IReadOnlyList<string> catalogs)
    {
        string? who = signer(file, catalogs);
        if (who == null) return (null, $"{shown} has no valid signature");
        if (!DownloadRules.Signers.Contains(who)) return (null, $"{shown} is signed by {(who.Length == 0 ? "someone Windows can't name" : who)}, who isn't one of the makers Rig knows");
        return (who, null);
    }

    string SignedBy(string file, string shown, IReadOnlyList<string> catalogs)
    {
        var (who, wrong) = SignerOf(file, shown, catalogs);
        return who ?? throw new RigException($"{wrong}, so Rig deleted the download. Nothing was kept.");
    }

    /// The files in a package that must be signed, catalogs first, so each program can be checked against the catalogs that passed.
    static IEnumerable<(string Shown, string File)> ToSign(IEnumerable<(string Shown, string File)> files) =>
        files.Where(f => MustBeSigned(f.File)).OrderBy(f => IsCatalog(f.File) ? 0 : 1);

    static bool IsCatalog(string file) => DownloadRules.End(file) == ".cat";

    static readonly char[] BadNameChars = ['<', '>', ':', '"', '|', '?', '*'];

    /// A zip entry's name as folders and a file under the unpack folder, or a refusal: nothing in it may climb out.
    static string[] Parts(string entry)
    {
        string[] parts = entry.Replace('/', '\\').Split('\\');
        bool bad = entry.Length is 0 or > 200 || parts.Any(p => p.Length is 0 or > 100 || p is "." or ".." || p.EndsWith('.') || p.EndsWith(' ') || p.StartsWith(' ')
            || p.Any(c => c < 0x20 || c == 0x7f || BadNameChars.Contains(c)) || DeviceName(p));
        if (bad) throw new RigException("The zip holds a file whose name would put it outside its own folder, or that Windows can't keep, so Rig deleted the download. Nothing was kept.");
        return parts;
    }

    static bool DeviceName(string part) => Regex.IsMatch(part.Split('.')[0], @"^(con|prn|aux|nul|com[0-9]|lpt[0-9])\z", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);

    /// Unpacks into `dir`, which this run made. Scripts and shortcuts stay in the zip. Returns each file written, with its hash.
    (List<(string Path, string Sha256)> Files, int Left) Unpack(string zip, string dir, CancellationToken stop)
    {
        const string unreadable = "The zip couldn't be read, so Rig deleted the download. Nothing was kept.";
        string tooMuch = $"The zip unpacks to more than Rig keeps ({DownloadRules.UnpackFiles:N0} files, {Size(DownloadRules.UnpackBytes)}), so Rig deleted the download. Nothing was kept.";
        var files = new List<(string, string)>();
        int left = 0;
        long room = DownloadRules.UnpackBytes;
        try
        {
            using var archive = ZipFile.OpenRead(zip);
            if (archive.Entries.Count > DownloadRules.UnpackFiles) throw new RigException(tooMuch);
            // Every name is checked before the first byte is written.
            var entries = archive.Entries.Where(e => !e.FullName.EndsWith('/') && !e.FullName.EndsWith('\\')).Select(e => (Entry: e, Parts: Parts(e.FullName))).ToList();
            foreach (var (entry, parts) in entries)
            {
                if (DownloadRules.Skipped.Contains(DownloadRules.End(parts[^1]))) { left++; continue; }
                string to = Inside(dir, Path.Combine([dir, .. parts]));
                Directory.CreateDirectory(Path.GetDirectoryName(to)!);
                using var from = entry.Open();
                // CreateNew: two entries can't share a name, whatever their case.
                using var o = new FileStream(to, FileMode.CreateNew, FileAccess.Write, FileShare.None);
                var (bytes, sha) = Copy(from, o, room, tooMuch, stop);
                room -= bytes;
                files.Add((string.Join('\\', parts), sha));
            }
        }
        catch (Exception e) when (e is InvalidDataException or NotSupportedException) { throw new RigException(unreadable); }
        return (files, left);
    }

    /// Whether a file's name or first bytes say it is a program, installer, driver or catalog: those must be signed.
    static bool MustBeSigned(string file) => DownloadRules.Signed.Contains(DownloadRules.End(file)) || StartsWith(file, Starts[".exe"]);

    /// Downloads, checks and keeps. Throws before anything is kept, and leaves nothing behind when it throws. `told` hears
    /// how many bytes of how many have come; `stopped` is asked twice a second whether the person pressed Cancel.
    public Kept Fetch(MakerUrl url, string? sha256, Action<long, long>? told = null, Func<bool>? stopped = null)
    {
        var place = PlaceOf(url);
        if (File.Exists(place.File) || Directory.Exists(place.File) || (place.Folder != null && (File.Exists(place.Folder) || Directory.Exists(place.Folder))))
            throw new RigException($"{place.Name} is already in Rig's downloads folder. Undo that download in Changes, or delete it, then ask again.");
        MakeFolders(place);
        foreach (string stale in Directory.EnumerateFileSystemEntries(place.HostDir, PartPrefix + "*")) Drop(stale);

        string id = Guid.NewGuid().ToString("N")[..8];
        // The part name keeps the file's ending, since Windows picks how to read a signature by it.
        string part = Inside(place.HostDir, Path.Combine(place.HostDir, $"{PartPrefix}{id}.{place.Name}"));
        string? partDir = place.Folder == null ? null : Inside(place.HostDir, Path.Combine(place.HostDir, $"{PartPrefix}{id}.{Path.GetFileName(place.Folder)}"));
        bool moved = false;
        using var clock = new CancellationTokenSource(budget);
        using var cancel = stopped == null ? null : new Timer(_ =>
        {
            try { if (stopped()) clock.Cancel(); }
            catch (ObjectDisposedException) { } // it finished just then
        }, null, 0, 500);
        try
        {
            long bytes;
            string sha;
            using (var got = Open(url, place.Name, clock.Token))
            {
                if (got.Length > maxBytes) throw new RigException(TooBig(maxBytes));
                using var o = new FileStream(part, FileMode.CreateNew, FileAccess.Write, FileShare.None);
                long all = got.Length ?? 0;
                (bytes, sha) = Copy(got.Body, o, maxBytes, TooBig(maxBytes), clock.Token, all > 0 && told != null ? done => told(done, all) : null);
            }
            if (bytes == 0) throw new RigException("The maker's site sent an empty file. Nothing was kept.");
            bool matched = sha256 != null && string.Equals(sha, sha256, StringComparison.OrdinalIgnoreCase);
            if (sha256 != null && !matched) throw new RigException($"The file's checksum isn't the one the maker's page lists (it starts {Short(sha)}), so Rig deleted the download. Nothing was kept.");
            string kind = DownloadRules.End(place.Name);
            if (!StartsWith(part, Starts[kind])) throw new RigException($"What the maker's site sent isn't a {kind} file, so Rig deleted the download. Nothing was kept.");

            var signers = new List<string>();
            var unpacked = new List<(string Path, string Sha256)>();
            var signedBy = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            string? fileSigner = null;
            int signedInside = 0, left = 0;
            if (partDir == null) signers.Add(fileSigner = SignedBy(part, place.Name, []));
            else
            {
                Directory.CreateDirectory(partDir);
                (unpacked, left) = Unpack(part, partDir, clock.Token);
                var catalogs = new List<string>();
                foreach (var (rel, file) in ToSign(unpacked.Select(f => (f.Path, Path.Combine([partDir, .. f.Path.Split('\\')])))))
                {
                    // A catalog vouches for others only with its own signature, never by being listed in another catalog.
                    string who = SignedBy(file, rel, IsCatalog(file) ? [] : catalogs);
                    signedBy[rel] = who;
                    if (IsCatalog(file)) catalogs.Add(file);
                    signedInside++;
                    if (!signers.Contains(who, StringComparer.OrdinalIgnoreCase)) signers.Add(who);
                }
                if (signedInside == 0 && !matched) throw new RigException("Nothing in the zip is signed and the maker's page lists no checksum for it, so Rig can't tell it is the maker's. Rig deleted the download. Nothing was kept.");
            }

            // Renamed last, so a file under its real name is always one that passed.
            if (partDir != null) Directory.Move(partDir, Inside(place.HostDir, place.Folder!));
            moved = true;
            File.Move(part, place.File, overwrite: false);
            MarkFromWeb(place.File, url);
            return new Kept(place.File, bytes, sha, matched, signers, signedInside, left, unpacked, fileSigner, signedBy);
        }
        catch (Exception e) when (e is not RigException)
        {
            if (moved) Drop(place.Folder);
            throw new RigException(e is OperationCanceledException && stopped?.Invoke() == true ? Cancelled
                : e is OperationCanceledException ? $"The download didn't finish in {budget.TotalMinutes:0} minutes, so Rig stopped it. Nothing was kept."
                : e is HttpRequestException or IOException ? $"The download stopped part way ({e.Message.TrimEnd('.')}). Nothing was kept."
                : $"Rig couldn't keep the download ({e.Message.TrimEnd('.')}). Nothing was kept.");
        }
        finally
        {
            Drop(part);
            Drop(partDir);
        }
    }

    /// Windows' own mark that a file came from the web, so SmartScreen still checks it if the person opens it themselves.
    static void MarkFromWeb(string file, MakerUrl url)
    {
        if (!OperatingSystem.IsWindows()) return;
        try { File.WriteAllText(file + ":Zone.Identifier", $"[ZoneTransfer]\r\nZoneId=3\r\nHostUrl={url.Text}\r\n"); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or NotSupportedException) { }
    }

    /// The kept file as it is now, checked again from its bytes: the line the card shows, and what is wrong with it, if anything.
    public (string Line, string? Problem) Look(MakerUrl url, string? sha256)
    {
        var place = PlaceOf(url);
        if (!File.Exists(place.File)) return (place.Folder != null && Directory.Exists(place.Folder) ? "Part of an earlier download is still there" : NotYet, "The file isn't there.");
        string sha = HashOf(place.File);
        long bytes = new FileInfo(place.File).Length;
        string? problem = sha256 != null && !string.Equals(sha, sha256, StringComparison.OrdinalIgnoreCase) ? "The file's checksum isn't the one the maker's page lists." : null;
        bool checksumOff = problem != null;
        var signers = new List<string>();
        int inside = 0, left = 0;
        // Nothing is deleted here: this reads a file Rig already kept, so a problem says what is wrong, not what Rig did.
        bool Signed(string file, string shown, IReadOnlyList<string> catalogs)
        {
            var (who, wrong) = SignerOf(file, shown, catalogs);
            if (who == null) { problem ??= $"{wrong}."; return false; }
            if (!signers.Contains(who, StringComparer.OrdinalIgnoreCase)) signers.Add(who);
            return true;
        }
        if (place.Folder == null) Signed(place.File, place.Name, []);
        else if (Directory.Exists(place.Folder))
        {
            var catalogs = new List<string>();
            var files = Directory.EnumerateFiles(place.Folder, "*", new EnumerationOptions { RecurseSubdirectories = true, AttributesToSkip = FileAttributes.ReparsePoint });
            foreach (var (shown, file) in ToSign(files.Select(f => (Path.GetRelativePath(place.Folder, f), f))))
            {
                if (!Signed(file, shown, IsCatalog(file) ? [] : catalogs)) continue;
                inside++;
                if (IsCatalog(file)) catalogs.Add(file);
            }
            left = LeftIn(place.File);
        }
        string sum = sha256 == null ? "The maker's page lists no checksum" : checksumOff ? "Checksum doesn't match the maker's page" : "Checksum matches the maker's page";
        string by = signers.Count == 0 ? "No signed files" : place.Folder == null ? $"Signed by {signers[0]}" : $"{inside:N0} signed {(inside == 1 ? "file" : "files")} inside, by {string.Join(" and ", signers)}";
        string stayed = left == 0 ? "" : $" {left:N0} {(left == 1 ? "script or shortcut" : "scripts and shortcuts")} stayed in the zip, not unpacked.";
        return ($"{Size(bytes)}. {sum}. {by}.{stayed} SHA-256 {Short(sha)}.", problem);
    }

    /// How many of the zip's files Rig left in it unpacked: the scripts and shortcuts Unpack skips.
    static int LeftIn(string zip)
    {
        try
        {
            using var archive = ZipFile.OpenRead(zip);
            return archive.Entries.Count(e => DownloadRules.Skipped.Contains(DownloadRules.End(e.FullName)));
        }
        catch (Exception e) when (e is InvalidDataException or IOException) { return 0; }
    }

    /// Deletes what Fetch kept, each file only while its SHA-256 is still the one written down then. Anything else stays.
    public void Remove(MakerUrl url, string sha256, IEnumerable<(string Path, string Sha256)> unpacked)
    {
        var place = PlaceOf(url);
        var changed = new List<string>();
        if (place.Folder != null && Directory.Exists(place.Folder))
        {
            if ((new DirectoryInfo(place.Folder).Attributes & FileAttributes.ReparsePoint) != 0) throw new RigException("The unpacked folder points somewhere else now, so Rig left it alone.");
            foreach (var (rel, sha) in unpacked)
            {
                string file = Inside(place.Folder, Path.Combine([place.Folder, .. Parts(rel)]));
                if (!File.Exists(file)) continue;
                if (HashOf(file) != sha) { changed.Add(rel); continue; }
                File.SetAttributes(file, FileAttributes.Normal);
                File.Delete(file);
            }
            // Folders go only when empty, deepest first: a file someone added stays, and so does its folder.
            foreach (string dir in Directory.EnumerateDirectories(place.Folder, "*", new EnumerationOptions { RecurseSubdirectories = true, AttributesToSkip = FileAttributes.ReparsePoint }).OrderByDescending(d => d.Length).Append(place.Folder))
                if (!Directory.EnumerateFileSystemEntries(dir).Any()) Directory.Delete(dir, recursive: false);
        }
        if (File.Exists(place.File))
        {
            if (HashOf(Inside(place.HostDir, place.File)) != sha256) changed.Add(place.Name);
            else { File.SetAttributes(place.File, FileAttributes.Normal); File.Delete(place.File); }
        }
        if (changed.Count > 0) throw new RigException($"{(changed.Count == 1 ? $"{changed[0]} has" : $"{changed.Count} files have")} changed since Rig downloaded {(changed.Count == 1 ? "it" : "them")}, so Rig left {(changed.Count == 1 ? "it" : "them")} where {(changed.Count == 1 ? "it is" : "they are")}.");
    }
}

sealed class DownloadStep : INativeStep
{
    public const string OpName = "download";
    public string Name => OpName;
    /// A big driver on a slow line: longer than other ops, and still bounded. The download itself stops sooner (Downloader's budget).
    public int TimeoutMs => 30 * 60_000;
    /// Previewing and verifying ask the maker's site again, which can be as slow as the download's first answer.
    public int CheckTimeoutMs => TimeoutMs;

    static readonly Regex Sha = new(@"^[0-9a-fA-F]{64}\z", RegexOptions.CultureInvariant);
    static readonly Regex What = new(@"^[\x20-\x7e]{1,120}\z", RegexOptions.CultureInvariant);
    static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue(out string? s) ? s : null;

    public NativeCheck Check(JsonObject op)
    {
        var url = MakerUrl.Parse(Str(op["url"]));
        if (url?.FileName() is not string name) throw new RigException($"A download needs the file's own https address on a maker's site Rig knows, ending in the file's name ({string.Join(", ", DownloadRules.Kinds)}).");
        string? sha = null;
        if (op["sha256"] is JsonNode given)
        {
            if (Str(given) is not string text || !Sha.IsMatch(text)) throw new RigException("A checksum is the SHA-256 the maker's page lists: 64 characters, 0-9 and a-f.");
            sha = text.ToLowerInvariant();
        }
        if (Str(op["what"]) is not string what || !What.IsMatch(what) || what.Trim().Length == 0) throw new RigException("A download needs a few plain words on what the file is.");
        var kept = new JsonObject { ["name"] = OpName, ["url"] = url.Text };
        if (sha != null) kept["sha256"] = sha;
        kept["what"] = what;
        // The places are the real folder's, whatever folder a self-test downloads into.
        string file = $@"{DownloadRules.Folder}\{url.Host}\{name}";
        var touches = new List<Touch> { new("other", file, null) };
        if (DownloadRules.End(name) == ".zip") touches.Add(new Touch("other", file[..^4], null));
        var reasons = new List<string> { "Rig downloads the file from the maker's own site, checks it and keeps it. It never runs it. Undo deletes what Rig kept." };
        if (sha == null) reasons.Add("The maker's page gave no checksum, so Rig goes by the file's signature alone.");
        return new NativeCheck(kept, 2, reasons, touches);
    }

    static (MakerUrl Url, string? Sha) Read(JsonObject op) =>
        (MakerUrl.Parse(Str(op["url"])) ?? throw new RigException(Downloader.BadAddress), Str(op["sha256"]));

    public string Preview(JsonObject op)
    {
        var (url, sha) = Read(op);
        return new Downloader().Look(url, sha).Line;
    }

    public JsonObject Apply(JsonObject op)
    {
        var (url, sha) = Read(op);
        FolderMover.Progress? progress = null;
        StepCancel.Clear();
        try { return Note(new Downloader().Fetch(url, sha, (done, all) => (progress ??= new FolderMover.Progress(all)).Tick(done), StepCancel.Asked)); }
        finally
        {
            progress?.Dispose();
            StepCancel.Clear();
        }
    }

    /// What Apply keeps in the change's record: what undo deletes, and who signed each file, which the installer step reads.
    internal static JsonObject Note(Kept kept)
    {
        JsonObject Entry((string Path, string Sha256) f)
        {
            var o = new JsonObject { ["path"] = f.Path, ["sha256"] = f.Sha256 };
            if (kept.SignedBy?.TryGetValue(f.Path, out string? who) == true) o["signer"] = who;
            return o;
        }
        var note = new JsonObject { ["sha256"] = kept.Sha256, ["bytes"] = kept.Bytes, ["unpacked"] = new JsonArray(kept.Unpacked.Select(f => (JsonNode)Entry(f)).ToArray()) };
        if (kept.Signer != null) note["signer"] = kept.Signer;
        return note;
    }

    public string? Verify(JsonObject op)
    {
        var (url, sha) = Read(op);
        return new Downloader().Look(url, sha).Problem;
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        var (url, _) = Read(op);
        if (Str(back["sha256"]) is not string sha) throw new RigException("Rig has no note of what it downloaded, so it deleted nothing.");
        var unpacked = (back["unpacked"] as JsonArray ?? []).Select(f => (Str(f?["path"]) ?? "", Str(f?["sha256"]) ?? "")).ToList();
        new Downloader().Remove(url, sha, unpacked);
    }

    // ----- Self-test -----

    /// Answers from a table instead of the network, and notes every address it was asked for.
    sealed class FakeFetcher : IFetcher
    {
        public readonly Dictionary<string, Func<Fetched>> Pages = new(StringComparer.Ordinal);
        public readonly List<string> Asked = [];
        public Fetched Get(MakerUrl url, CancellationToken stop)
        {
            Asked.Add(url.Text);
            return Pages.TryGetValue(url.Text, out var page) ? page() : new Fetched(404, null, null, new MemoryStream());
        }
    }

    /// A maker's server that answers and then sends nothing more.
    sealed class SilentBody(byte[] bytes) : MemoryStream(bytes)
    {
        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) { await Task.Delay(Timeout.Infinite, cancellationToken); return 0; }
    }

    static Fetched File200(byte[] bytes, long? says = null) => new(200, null, says ?? bytes.Length, new MemoryStream(bytes));
    static Fetched Moved(string to) => new(302, to, 0, new MemoryStream());

    /// A test file that "is signed" by whoever its text names after `signed:`, or else by whoever signed a catalog whose text
    /// holds `lists:` and the file's SHA-256; anything else has no signature.
    static string? FakeSigner(string file, IReadOnlyList<string> catalogs)
    {
        static string? Own(string file)
        {
            string text = Encoding.Latin1.GetString(File.ReadAllBytes(file));
            int at = text.IndexOf("signed:", StringComparison.Ordinal);
            return at < 0 ? null : text[(at + 7)..].TrimEnd();
        }
        string listed = "lists:" + Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(file))).ToLowerInvariant();
        return Own(file) ?? catalogs.Where(c => File.ReadAllText(c).Contains(listed, StringComparison.Ordinal)).Select(Own).FirstOrDefault(who => who != null);
    }

    static byte[] Catalog(string signedBy, params byte[][] lists) =>
        Encoding.ASCII.GetBytes($"catalog {string.Concat(lists.Select(f => $"lists:{Convert.ToHexString(SHA256.HashData(f)).ToLowerInvariant()} "))}signed:{signedBy}");

    static byte[] Exe(string? signedBy) => Encoding.Latin1.GetBytes("MZ test program " + (signedBy == null ? "" : "signed:" + signedBy));

    static byte[] Zip(params (string Name, byte[] Bytes)[] entries)
    {
        using var mem = new MemoryStream();
        using (var zip = new ZipArchive(mem, ZipArchiveMode.Create, leaveOpen: true))
            foreach (var (name, bytes) in entries)
            {
                using var o = zip.CreateEntry(name).Open();
                o.Write(bytes);
            }
        return mem.ToArray();
    }

    /// For --selftest, in a folder of its own with a fetcher that answers from a table: what Rig keeps, and each way it refuses.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        string root = Path.Combine(Path.GetTempPath(), "rig-download-selftest-" + Guid.NewGuid().ToString("N")[..8], "Downloads");
        const string intel = "Intel Corporation", host = "download.msi.com";
        string hostDir = Path.Combine(root, host);
        var web = new FakeFetcher();
        var rig = new Downloader(root, web, FakeSigner, maxBytes: 4096, TimeSpan.FromSeconds(30));
        MakerUrl Url(string path) => MakerUrl.Parse($"https://{host}{path}") ?? throw new InvalidOperationException(path);
        // Every refusal must leave the folder as it was: no file, no part file, no unpack folder.
        string[] Left() => Directory.Exists(hostDir) ? Directory.EnumerateFileSystemEntries(hostDir, "*", SearchOption.AllDirectories).Select(p => Path.GetRelativePath(hostDir, p)).Order().ToArray() : [];
        void Refuses(string what, string path, string says, string? sha = null)
        {
            try
            {
                rig.Fetch(Url(path), sha);
                problems.Add($"download kept {what}");
            }
            catch (RigException e)
            {
                if (!e.Message.Contains(says, StringComparison.OrdinalIgnoreCase)) problems.Add($"download refused {what} with other words: {e.Message}");
            }
            if (Left() is { Length: > 0 } left) problems.Add($"download left {string.Join(", ", left)} after refusing {what}");
        }
        try
        {
            // Addresses: the same answers as makerUrl in download.ts.
            foreach (string bad in new[] { "http://download.msi.com/a.zip", "https://example.com/a.zip", "https://download.msi.com.evil.io/a.zip", "https://download.msi.com@evil.io/a.zip", "https://download.msi.com:8443/a.zip",
                "https://download.msi.com\\@evil.io/a.zip", "https://download.m\u0455i.com/a.zip", "https://download.msi.com/a/../b.zip", "https://download.msi.com/a/%2E%2e/b.zip", "https://download.msi.com/a.zip\n", "//download.msi.com/a.zip" })
                if (MakerUrl.Parse(bad) != null) problems.Add($"download would fetch {bad.Trim()}");
            if (MakerUrl.Parse("HTTPS://Download.MSI.com/Dvr/A.zip?x=1#frag")?.Text != "https://download.msi.com/Dvr/A.zip?x=1") problems.Add("download keeps an address differently from the app");
            foreach (var (path, name) in new (string, string?)[] { ("/a/My%20Driver.zip", "My_20Driver.zip"), ("/a/x.exe:Zone.Identifier", null), ("/a/.hidden.zip", "hidden.zip"), ("/a/nul.zip", null), ("/a/COM1.driver.exe", null), ("/a/setup.ps1", null), ("/a/", null) })
                if (Url(path).FileName() != name) problems.Add($"download names {path} as {Url(path).FileName() ?? "nothing"}, not {name ?? "nothing"}");

            // A redirect to a host off the list, to plain http, or to another file is never followed or kept.
            web.Pages[Url("/off/setup.exe").Text] = () => Moved("https://evil.example/setup.exe");
            Refuses("a file a redirect sent off the makers' sites", "/off/setup.exe", "isn't one of the makers' own sites");
            web.Pages[Url("/http/setup.exe").Text] = () => Moved("http://download.msi.com/real/setup.exe");
            Refuses("a file a redirect sent to http", "/http/setup.exe", "isn't one of the makers' own sites");
            web.Pages[Url("/user/setup.exe").Text] = () => Moved("https://download.msi.com@evil.example/setup.exe");
            Refuses("a file a redirect sent to a disguised host", "/user/setup.exe", "isn't one of the makers' own sites");
            if (web.Asked.Any(a => !a.StartsWith($"https://{host}/", StringComparison.Ordinal))) problems.Add($"download asked {web.Asked.First(a => !a.StartsWith($"https://{host}/", StringComparison.Ordinal))}");
            web.Pages[Url("/swap/driver.zip").Text] = () => Moved("/swap/other.exe");
            web.Pages[Url("/swap/other.exe").Text] = () => File200(Exe(intel));
            Refuses("a different file than the card named", "/swap/driver.zip", "different file");
            web.Pages[Url("/loop/setup.exe").Text] = () => Moved("/loop/setup.exe");
            Refuses("a redirect that never ends", "/loop/setup.exe", "kept sending");
            Refuses("a missing file", "/none/setup.exe", "404");

            // The size cap holds whatever the server says the size is.
            web.Pages[Url("/big/setup.exe").Text] = () => File200(Exe(intel), says: 5000);
            Refuses("a file the server said was too big", "/big/setup.exe", "bigger than");
            web.Pages[Url("/liar/setup.exe").Text] = () => new Fetched(200, null, null, new MemoryStream([.. Exe(intel), .. new byte[5000]]));
            Refuses("a file that ran past the size cap", "/liar/setup.exe", "bigger than");

            // The checksum, the kind and the signature.
            byte[] good = Exe(intel);
            string goodSha = Convert.ToHexString(SHA256.HashData(good)).ToLowerInvariant();
            web.Pages[Url("/ok/setup.exe").Text] = () => File200(good);
            Refuses("a file with the wrong checksum", "/ok/setup.exe", "checksum isn't", new string('0', 64));
            web.Pages[Url("/html/setup.exe").Text] = () => File200(Encoding.ASCII.GetBytes("<html>Sign in to download signed:Intel Corporation"));
            Refuses("a web page saved as a program", "/html/setup.exe", "isn't a .exe");
            web.Pages[Url("/unsigned/setup.exe").Text] = () => File200(Exe(null));
            byte[] unsigned = Exe(null);
            Refuses("an unsigned program", "/unsigned/setup.exe", "no valid signature");
            Refuses("an unsigned program whose checksum matched", "/unsigned/setup.exe", "no valid signature", Convert.ToHexString(SHA256.HashData(unsigned)));
            web.Pages[Url("/other/setup.exe").Text] = () => File200(Exe("Evil Corp"));
            Refuses("a program signed by someone else", "/other/setup.exe", "isn't one of the makers");

            // Zips: nothing climbs out, nothing unsigned is kept, and scripts stay inside.
            byte[] inf = Encoding.ASCII.GetBytes("[Version]\r\nSignature=\"$Windows NT$\"\r\n");
            foreach (string climb in new[] { "../../evil.dll", "..\\evil.dll", "/evil.dll", "C:/Windows/evil.dll", "a/../../evil.dll", "nul.dll", "a/evil.dll.", "a:b.dll" })
            {
                web.Pages[Url("/slip/driver.zip").Text] = () => File200(Zip(("ok.inf", inf), (climb, Exe(intel))));
                Refuses($"a zip entry named {climb}", "/slip/driver.zip", "outside its own folder");
            }
            string above = Path.GetDirectoryName(root)!;
            if (Directory.EnumerateFiles(above, "evil*", SearchOption.AllDirectories).Any() || File.Exists(Path.Combine(Path.GetDirectoryName(above)!, "evil.dll"))) problems.Add("download wrote a zip entry outside its folder");
            web.Pages[Url("/zip-unsigned/driver.zip").Text] = () => File200(Zip(("driver.inf", inf), ("driver.sys", Exe(null))));
            Refuses("a zip with an unsigned driver", "/zip-unsigned/driver.zip", "no valid signature");
            web.Pages[Url("/zip-renamed/driver.zip").Text] = () => File200(Zip(("signed.dll", Exe(intel)), ("readme.txt", Exe(null))));
            Refuses("a zip with an unsigned program under another ending", "/zip-renamed/driver.zip", "no valid signature");
            web.Pages[Url("/zip-none/driver.zip").Text] = () => File200(Zip(("driver.inf", inf)));
            Refuses("a zip with nothing signed and no checksum", "/zip-none/driver.zip", "Nothing in the zip is signed");
            web.Pages[Url("/zip-twice/driver.zip").Text] = () => File200(Zip(("a.dll", Exe(intel)), ("A.DLL", Exe(intel))));
            if (OperatingSystem.IsWindows()) Refuses("a zip with two files of one name", "/zip-twice/driver.zip", "Nothing was kept");
            web.Pages[Url("/zip-bomb/driver.zip").Text] = () => File200(Zip(Enumerable.Range(0, DownloadRules.UnpackFiles + 1).Select(i => ($"f{i}.txt", Array.Empty<byte>())).ToArray()));
            var roomy = new Downloader(root, web, FakeSigner, maxBytes: 8 << 20, TimeSpan.FromSeconds(30));
            try { roomy.Fetch(Url("/zip-bomb/driver.zip"), null); problems.Add("download unpacked a zip with too many files"); }
            catch (RigException e) { if (!e.Message.Contains("more than Rig keeps")) problems.Add($"download refused a zip with too many files with other words: {e.Message}"); }
            if (Left().Length > 0) problems.Add("download left files after a zip with too many files");

            // A driver signed only by its package's catalog is kept when the catalog is a listed maker's and lists the file.
            byte[] bare = Exe(null);
            web.Pages[Url("/cat/pack.zip").Text] = () => File200(Zip(("driver.inf", inf), ("x64/driver.sys", bare), ("driver.cat", Catalog(intel, bare, inf))));
            try
            {
                var viaCat = rig.Fetch(Url("/cat/pack.zip"), null);
                if (viaCat.SignedInside != 2 || viaCat.Signers.SingleOrDefault() != intel) problems.Add("download didn't keep a driver its package's catalog signs");
                if (rig.Look(Url("/cat/pack.zip"), null).Problem is string catProblem) problems.Add($"a driver its package's catalog signs reads as: {catProblem}");
                rig.Remove(Url("/cat/pack.zip"), viaCat.Sha256, viaCat.Unpacked);
            }
            catch (RigException e) { problems.Add($"download refused a driver its package's catalog signs: {e.Message}"); }
            web.Pages[Url("/cat-other/pack.zip").Text] = () => File200(Zip(("x64/driver.sys", bare), ("driver.cat", Catalog("Evil Corp", bare))));
            Refuses("a driver whose catalog someone else signed", "/cat-other/pack.zip", "isn't one of the makers");
            web.Pages[Url("/cat-missing/pack.zip").Text] = () => File200(Zip(("x64/driver.sys", bare), ("driver.cat", Catalog(intel, inf))));
            Refuses("a driver its package's catalog doesn't list", "/cat-missing/pack.zip", "driver.sys has no valid signature");

            // Cancel stops a download at once, even one whose server has gone quiet, and keeps nothing.
            web.Pages[Url("/quiet/setup.exe").Text] = () => new Fetched(200, null, good.Length, new SilentBody(good));
            try { rig.Fetch(Url("/quiet/setup.exe"), null, stopped: () => true); problems.Add("a cancelled download was kept"); }
            catch (RigException e) { if (e.Message != Downloader.Cancelled) problems.Add($"a cancelled download says: {e.Message}"); }
            if (Left() is { Length: > 0 } halves) problems.Add($"a cancelled download left {string.Join(", ", halves)}");

            // What passes is kept under Rig's own name, and undo deletes exactly that.
            var told = new List<(long Done, long All)>();
            var kept = rig.Fetch(Url("/ok/setup.exe"), goodSha, (done, all) => told.Add((done, all)), () => false);
            if (told.LastOrDefault() != (good.Length, good.Length)) problems.Add($"a download's progress ended at {told.LastOrDefault()}, not {good.Length} bytes");
            if (kept.File != Path.Combine(hostDir, "setup.exe") || !File.ReadAllBytes(kept.File).SequenceEqual(good) || !kept.Matched || kept.Signers.SingleOrDefault() != intel) problems.Add("download didn't keep a signed program as it was sent");
            // The installer step starts a kept file only while the signer the record names still signs it.
            if (Note(kept)["signer"]?.ToString() != intel || Note(kept)["sha256"]?.ToString() != goodSha) problems.Add($"the download's record doesn't name who signed the file: {Note(kept).ToJsonString()}");
            var (line, problem) = rig.Look(Url("/ok/setup.exe"), goodSha);
            if (problem != null || !line.Contains("Checksum matches") || !line.Contains($"Signed by {intel}") || !line.EndsWith($"SHA-256 {goodSha[..12]}.")) problems.Add($"download reads a kept program as: {line} ({problem})");
            Refuses2(() => rig.Fetch(Url("/ok/setup.exe"), goodSha), "already in Rig's downloads folder", "a second copy over the first");
            string stranger = Path.Combine(hostDir, "mine.txt");
            File.WriteAllText(stranger, "the person's own file");
            rig.Remove(Url("/ok/setup.exe"), kept.Sha256, kept.Unpacked);
            if (File.Exists(kept.File) || !File.Exists(stranger)) problems.Add("undoing a download didn't delete exactly the file Rig kept");
            if (rig.Look(Url("/ok/setup.exe"), goodSha).Line != Downloader.NotYet) problems.Add("an undone download doesn't read as not downloaded");

            // A kept file someone changed since is theirs now: undo leaves it.
            kept = rig.Fetch(Url("/ok/setup.exe"), null);
            File.WriteAllBytes(kept.File, Exe("Intel Corporation, edited"));
            // Reading it again after it was kept says what is wrong, and never that Rig deleted anything.
            var (_, wrong) = rig.Look(Url("/ok/setup.exe"), null);
            if (wrong == null || !wrong.Contains("isn't one of the makers") || wrong.Contains("deleted") || wrong.Contains("Nothing was kept")) problems.Add($"a kept program whose signature changed reads as: {wrong ?? "nothing wrong"}");
            Refuses2(() => rig.Remove(Url("/ok/setup.exe"), kept.Sha256, kept.Unpacked), "changed since Rig downloaded", "deleting a file that changed since");
            if (!File.Exists(kept.File)) problems.Add("undoing a download deleted a file that had changed since");
            File.Delete(kept.File);
            File.Delete(stranger);

            byte[] zip = Zip(("driver.inf", inf), ("x64/driver.sys", Exe(intel)), ("x64/driver.cat", Encoding.ASCII.GetBytes("catalog signed:Microsoft Windows Hardware Compatibility Publisher")), ("install.bat", Encoding.ASCII.GetBytes("start driver.exe")));
            web.Pages[Url("/zip/driver.zip").Text] = () => File200(zip);
            var pack = rig.Fetch(Url("/zip/driver.zip"), null);
            string folder = Path.Combine(hostDir, "driver");
            if (!File.Exists(Path.Combine(folder, "driver.inf")) || !File.Exists(Path.Combine(folder, "x64", "driver.sys")) || pack.SignedInside != 2 || pack.Signers.Count != 2) problems.Add("download didn't unpack a signed driver zip beside it");
            if (File.Exists(Path.Combine(folder, "install.bat")) || pack.LeftInZip != 1) problems.Add("download unpacked a script");
            var packNote = (Note(pack)["unpacked"] as JsonArray ?? []).ToDictionary(e => e!["path"]!.ToString(), e => e!["signer"]?.ToString());
            if (packNote.GetValueOrDefault(@"x64\driver.sys") != intel || packNote.GetValueOrDefault("driver.inf") != null) problems.Add($"the download's record doesn't name who signed each unpacked program: {Note(pack).ToJsonString()}");
            if (rig.Look(Url("/zip/driver.zip"), null) is var (packLine, packProblem) && (packProblem != null || !packLine.Contains("1 script or shortcut stayed in the zip"))) problems.Add($"download reads a kept zip as: {packLine} ({packProblem})");
            if (Directory.EnumerateFileSystemEntries(hostDir, "rig-part.*").Any()) problems.Add("download left a part file after keeping a zip");
            string added = Path.Combine(folder, "x64", "notes.txt");
            File.WriteAllText(added, "the person's own notes");
            File.AppendAllText(Path.Combine(folder, "driver.inf"), "; the person's own edit");
            Refuses2(() => rig.Remove(Url("/zip/driver.zip"), pack.Sha256, pack.Unpacked), "driver.inf has changed since Rig downloaded it", "deleting an unpacked file that changed since");
            if (File.Exists(pack.File) || File.Exists(Path.Combine(folder, "x64", "driver.sys")) || File.Exists(Path.Combine(folder, "x64", "driver.cat"))) problems.Add("undoing a zip download left files Rig kept");
            if (!File.Exists(Path.Combine(folder, "driver.inf")) || !File.Exists(added)) problems.Add("undoing a zip download deleted a file that wasn't as Rig kept it");
            // A note of what to delete that names a file elsewhere is refused before anything goes.
            File.WriteAllText(stranger, "the person's own file");
            Refuses2(() => rig.Remove(Url("/zip/driver.zip"), pack.Sha256, [("..\\mine.txt", Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(stranger))).ToLowerInvariant())]), "outside its own folder", "deleting a file outside the unpack folder");
            if (!File.Exists(stranger)) problems.Add("undoing a download deleted a file outside its folder");

            // The op's own check: Rig's place and tier, whatever the op says.
            var check = new DownloadStep().Check(new JsonObject { ["name"] = OpName, ["url"] = "HTTPS://Download.MSI.com/zip/driver.zip#x", ["what"] = "A driver", ["to"] = @"C:\Windows\x.exe", ["tier"] = 0 });
            if (check.Tier != 2 || check.Op.Count != 3 || check.Op["url"]?.ToString() != "https://download.msi.com/zip/driver.zip" || check.Touches.Select(t => t.Text).FirstOrDefault() != @"C:\Rig\Downloads\download.msi.com\driver.zip" || check.Touches.Count != 2)
                problems.Add("the download op's check didn't give Rig's own place and tier");
            // The same op as packages/core/test/download.test.ts, pinned to the same fingerprint, so the app and the helper agree on what was approved.
            var pinned = new DownloadStep().Check(new JsonObject { ["name"] = OpName, ["url"] = "https://download.msi.com/dvr_exe/mb/intel_rst_w10.zip", ["what"] = "Intel RST driver for the Z370-A PRO", ["sha256"] = string.Concat(Enumerable.Repeat("3F", 32)) });
            if (new NativeOpStep(OpName, pinned.Op).Hash() is var print && print != "fc9fc5321ec3701cedc3a4db64b9bdd5137b999261c85f7ae6fff0967cd017dd") problems.Add($"the download's fingerprint is {print}, not the app's: {pinned.Op.ToJsonString()}");
        }
        catch (Exception e) { problems.Add($"the download self-test stopped: {e.Message}"); }
        finally { try { Directory.Delete(Path.GetDirectoryName(root)!, recursive: true); } catch { } }
        return problems;

        void Refuses2(Action act, string says, string what)
        {
            try { act(); problems.Add($"download allowed {what}"); }
            catch (RigException e) { if (!e.Message.Contains(says, StringComparison.OrdinalIgnoreCase)) problems.Add($"download refused {what} with other words: {e.Message}"); }
        }
    }
}
