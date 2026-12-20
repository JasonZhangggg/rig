// Sets up a brand-new empty drive: the native op `diskSetup` (DiskSetupOp in packages/core/src/diskSetup.ts).
//
// The op names a disk by Windows' number, pins it by its serial number, and says the file system (NTFS or exFAT), the
// name and, if the person picked one, the letter. This code does the rest through Windows' storage interface
// (MSFT_Disk and MSFT_Volume in root\Microsoft\Windows\Storage, the ones Initialize-Disk, New-Partition and Format-Volume
// call): it makes the disk GPT, makes one partition over the whole of it with a letter, and formats it.
//
// It is the one narrow door to those cmdlets. Their rows in commands.json stay on the never list, so a command Claude
// writes can never partition or format anything; only this code can, and only a drive that holds nothing. The disk is read
// again by the check (when the card reads it, and again before the run), by Preview (whose line the person approved and
// which must read the same before the run) and inside Apply itself, right before it changes anything. Each time it must
// still be the drive with that serial number, not the drive Windows starts from, not a removable stick or card, and empty:
// never set up (RAW), or set up with no partitions but the reserved one Windows makes by itself. A drive Windows calls never
// set up must also show nothing at its start that Rig knows as a file system or partition table (from Linux or a Mac, say),
// since Windows calls those RAW too. Its size is in Preview's line, so a different drive of the same make is refused too.
//
// The storage interface needs admin rights, so the op runs in the helper after Windows' permission prompt, like the
// firmware ops. Nothing is undone: the drive was empty. A partition can be deleted again in Disk Management.

using System.Diagnostics;
using System.Globalization;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

sealed class DiskSetupStep : INativeStep
{
    public const string OpName = "diskSetup";
    const string Storage = @"root\Microsoft\Windows\Storage";
    /// The Microsoft Reserved partition Windows makes on a GPT disk by itself. It holds no files.
    internal const string ReservedGpt = "{e3c9e316-0b5c-4db8-817d-f92df00215ae}";
    public const string NoUndo = "Nothing to undo: the drive was empty. To start over, Windows' Disk Management can delete the partition.";
    /// The same reasons as diskSetupRule in packages/core/src/diskSetup.ts.
    static readonly string[] Reasons =
    [
        "It sets up a drive from empty: Windows writes a new partition and file system on it.",
        "Rig checked the drive is empty, and checks again right before it runs. It never sets up a drive with anything on it.",
    ];
    /// How much of the drive's start is read to look for a file system Windows doesn't know: past Btrfs's mark at 64 KiB.
    internal const int HeadBytes = 73_728;
    static readonly TimeSpan Limit = TimeSpan.FromMinutes(15);

    public string Name => OpName;
    public bool Admin => true;
    /// The self-test's own copy: a disk image file, which has no serial number, stands in for a new drive.
    internal bool TestImage { get; init; }

    /// The op as Rig keeps it. `Letter` is null when Windows gives the next free one.
    internal sealed record Op(int Disk, string Serial, string Fs, string Label, char? Letter);

    /// One disk as Windows' storage interface reads it. Style: 0 never set up (RAW), 1 MBR, 2 GPT. Partitions counts them
    /// all; Other leaves out the reserved one Windows makes on a GPT disk by itself. Bus 7 is USB, 15 a disk image file.
    internal sealed record DiskRow(int Number, string Model, string Serial, int Style, long Size, int Partitions, int Other, bool Boot, bool System, bool Offline, bool ReadOnly, bool Removable, int Bus);

    /// A volume on the disk: what Preview writes once it's set up.
    internal sealed record Vol(char? Letter, string Label, string Fs, long Size, long Free);

    static string Text(JsonObject op, string key) => op[key] is JsonValue v && v.TryGetValue(out string? s) ? s : "";

    static readonly Regex SerialRule = new(@"^[\x21-\x7e](?:[\x20-\x7e]{0,62}[\x21-\x7e])?\z");
    static readonly Regex LabelRule = new(@"^[\x20-\x7e]*\z");
    static readonly Regex LabelBad = new(@"[""*/:<>?\\|]");

    /// The op as Rig keeps it, or a RigException saying what is wrong. canonicalDiskSetup in diskSetup.ts gives the same answer.
    internal static Op Parse(JsonObject op)
    {
        if (!Whole(op["disk"], out int disk)) throw new RigException("disk must be Windows' disk number, like 1.");
        string serial = Text(op, "serial").Trim();
        if (!SerialRule.IsMatch(serial)) throw new RigException("Windows doesn't report this drive's serial number, so Rig can't be sure it would set up the right drive. serial must be the drive's serial number as Windows reads it.");
        if (op["style"] != null && Text(op, "style") != "gpt") throw new RigException("style must be gpt: Rig sets up a drive as GPT only.");
        string fs = Text(op, "fs");
        if (fs is not ("ntfs" or "exfat")) throw new RigException("fs must be ntfs or exfat.");
        if (op["label"] is JsonNode ln && !(ln is JsonValue lv && lv.TryGetValue(out string? _))) throw new RigException("label must be the drive's name.");
        string label = Text(op, "label").Trim();
        if (!LabelRule.IsMatch(label) || LabelBad.IsMatch(label)) throw new RigException("The name can use letters, numbers, spaces and most punctuation, but not \" * / : < > ? \\ or |.");
        int max = fs == "ntfs" ? 32 : 11;
        if (label.Length > max) throw new RigException($"The name can be at most {max} characters with {FsName(fs)}.");
        char? letter = null;
        if (op["letter"] is JsonNode lt && !(lt is JsonValue ev && ev.TryGetValue(out string? empty) && empty == ""))
        {
            string t = lt is JsonValue tv && tv.TryGetValue(out string? s) ? s.Trim().TrimEnd(':').ToUpperInvariant() : "";
            if (!Regex.IsMatch(t, @"^[D-Z]\z")) throw new RigException("letter must be one drive letter from D to Z.");
            letter = t[0];
        }
        return new Op(disk, serial, fs, label, letter);
    }

    /// A whole number from 0 to 255 written as a JSON number, however the node holds it.
    static bool Whole(JsonNode? n, out int value)
    {
        value = 0;
        if (n is not JsonValue || n.GetValueKind() != System.Text.Json.JsonValueKind.Number) return false;
        if (!double.TryParse(n.ToJsonString(), NumberStyles.Float, CultureInfo.InvariantCulture, out double d) || d != Math.Floor(d) || d < 0 || d > 255) return false;
        value = (int)d;
        return true;
    }

    internal static string FsName(string fs) => fs == "exfat" ? "exFAT" : "NTFS";

    static JsonObject Kept(Op o)
    {
        var kept = new JsonObject { ["name"] = OpName, ["disk"] = o.Disk, ["serial"] = o.Serial, ["style"] = "gpt", ["fs"] = o.Fs, ["label"] = o.Label };
        if (o.Letter is char l) kept["letter"] = l.ToString();
        return kept;
    }

    public NativeCheck Check(JsonObject op)
    {
        var o = Parse(op);
        CheckOp(o, readHead: Native.IsAdmin());
        return new NativeCheck(Kept(o), 3, Reasons, []);
    }

    /// The check before an undo, which this op never has: what it was is all there is to say.
    public NativeCheck Recheck(JsonObject op, JsonObject held) => new(Kept(Parse(op)), 3, Reasons, []);

    /// Refuses, in plain words, unless the disk is still the empty drive the person picked. The start of a drive Windows
    /// calls never set up is read only with admin rights; Apply always reads it, and it runs only with them.
    internal DiskRow CheckOp(Op o, bool readHead)
    {
        var row = Read(o.Disk);
        if (Refusal(row, o, TestImage) is string why) throw new RigException(why);
        if (readHead && row!.Style == 0 && Found(Head(o.Disk)) is string found) throw new RigException(Holds(o.Disk, found));
        return row!;
    }

    /// Why the disk can't be set up, or null when it can. No Windows calls here, so the self-test can check it with made-up rows.
    internal static string? Refusal(DiskRow? row, Op o, bool testImage = false)
    {
        int n = o.Disk;
        if (row == null) return $"Windows doesn't show a Disk {n} now. Check the drive is plugged in, then look again.";
        if (row.Boot || row.System) return $"Disk {n} is the drive Windows starts from. Rig never sets it up again.";
        if (!testImage && row.Serial.Length == 0) return $"Windows doesn't report a serial number for Disk {n}, so Rig can't be sure it's the drive you picked. Set it up in Disk Management instead.";
        if (!string.Equals(row.Serial, o.Serial, StringComparison.Ordinal)) return $"Disk {n} isn't the drive you picked any more: its serial number is different. Nothing ran. Look again.";
        if (row.Removable) return $"Disk {n} is a removable drive, like a USB stick or a memory card. Rig only sets up a drive it lists on the storage map.";
        if (!testImage && row.Bus == 15) return $"Disk {n} is a disk image file, not a drive. Rig leaves it alone.";
        if (row.Other > 0) return $"Disk {n} already has partitions, so it may hold files. Rig only sets up an empty drive. To change it, use Windows' Disk Management.";
        if (row.Style is not (0 or 1 or 2)) return $"Windows can't tell how Disk {n} is set up, so Rig leaves it alone.";
        if (row.Style != 0 && (row.Offline || row.ReadOnly)) return $"Windows has Disk {n} {(row.Offline ? "offline" : "read-only")}. Bring it online in Disk Management, then look again.";
        if (row.Size <= 0) return $"Windows reports no size for Disk {n}, so Rig leaves it alone.";
        return null;
    }

    /// A drive the storage map offers to set up: one the person's pick and its serial could pass Refusal for.
    /// The serial number doesn't count here: a drive without one is still shown, with the reason Rig can't set it up.
    internal static bool IsBlank(DiskRow row)
    {
        string serial = row.Serial.Length > 0 ? row.Serial : "-";
        return Refusal(row with { Serial = serial }, new Op(row.Number, serial, "ntfs", "", null)) == null;
    }

    static string Holds(int n, string found) =>
        $"The start of Disk {n} holds {found}, so it may have files Windows can't read, from Linux or a Mac perhaps. Rig leaves it alone. To use it anyway, set it up in Disk Management.";

    /// What Rig knows at the start of a drive: a partition table, a file system or a disk image, or null for none.
    internal static string? Found(ReadOnlySpan<byte> b)
    {
        bool At(ReadOnlySpan<byte> b, int at, string mark) => at + mark.Length <= b.Length && b.Slice(at, mark.Length).SequenceEqual(Encoding.ASCII.GetBytes(mark));
        if (At(b, 512, "EFI PART") || At(b, 4096, "EFI PART")) return "a GPT partition table";
        if (At(b, 3, "NTFS    ")) return "an NTFS file system";
        if (At(b, 3, "EXFAT   ")) return "an exFAT file system";
        if (At(b, 3, "ReFS")) return "a ReFS file system";
        if (At(b, 3, "-FVE-FS-")) return "a drive encrypted with BitLocker";
        if (At(b, 82, "FAT32   ") || At(b, 54, "FAT12   ") || At(b, 54, "FAT16   ") || At(b, 54, "FAT     ")) return "a FAT file system";
        if (b.Length > 1081 && b[1080] == 0x53 && b[1081] == 0xEF) return "a Linux file system (ext)";
        if (At(b, 0, "XFSB")) return "a Linux file system (XFS)";
        if (At(b, 65600, "_BHRfS_M")) return "a Linux file system (Btrfs)";
        if (At(b, 0, "LUKS")) return "a drive encrypted on Linux (LUKS)";
        if (At(b, 512, "LABELONE") || At(b, 1024, "LABELONE") || At(b, 1536, "LABELONE")) return "a Linux volume (LVM)";
        if (At(b, 4086, "SWAPSPACE2") || At(b, 4086, "SWAP-SPACE")) return "Linux swap space";
        if (At(b, 1024, "H+") || At(b, 1024, "HX")) return "a Mac file system (HFS+)";
        if (At(b, 32, "NXSB")) return "a Mac file system (APFS)";
        if (At(b, 32769, "CD001")) return "a disc image";
        if (b.Length > 511 && b[510] == 0x55 && b[511] == 0xAA) return "a partition table or boot sector";
        return null;
    }

    /// The first bytes of the drive, read straight from it. Needs admin rights.
    internal static byte[] Head(int disk)
    {
        try
        {
            using var h = File.OpenHandle($@"\\.\PhysicalDrive{disk}", FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            var buf = new byte[HeadBytes];
            int got = RandomAccess.Read(h, buf, 0);
            if (got < 4096) throw new IOException($"it gave {got} bytes");
            return buf[..got];
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or NotSupportedException)
        {
            throw new RigException($"Rig couldn't read the start of Disk {disk} to check it's empty, so it didn't set it up. ({e.Message.TrimEnd('.')})");
        }
    }

    static string Str(ManagementBaseObject o, string p) { try { return (o[p]?.ToString() ?? "").Trim(); } catch (ManagementException) { return ""; } }
    static long Num(ManagementBaseObject o, string p) { try { return Convert.ToInt64(o[p] ?? 0L, CultureInfo.InvariantCulture); } catch { return 0; } }
    static bool Yes(ManagementBaseObject o, string p) { try { return o[p] is bool b && b; } catch (ManagementException) { return false; } }

    static List<ManagementObject> Query(string wql, string ns = Storage)
    {
        try { return Wmi.Query(ns, wql); }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException)
        {
            throw new RigException($"Windows' storage interface didn't answer, so Rig can't check the drive. ({e.Message.TrimEnd('.')})");
        }
    }

    static DiskRow RowOf(ManagementBaseObject d, IEnumerable<ManagementBaseObject> parts, bool removable)
    {
        int style = (int)Num(d, "PartitionStyle");
        var list = parts.ToList();
        int reserved = style == 2 ? list.Count(p => string.Equals(Str(p, "GptType"), ReservedGpt, StringComparison.OrdinalIgnoreCase)) : 0;
        // An offline disk may list fewer partitions than it says it has: those it doesn't list count as holding files.
        int all = Math.Max(list.Count, (int)Num(d, "NumberOfPartitions"));
        return new DiskRow((int)Num(d, "Number"), Str(d, "FriendlyName"), Str(d, "SerialNumber"), style, Num(d, "Size"), all, all - reserved,
            Yes(d, "IsBoot"), Yes(d, "IsSystem"), Yes(d, "IsOffline"), Yes(d, "IsReadOnly"), removable, (int)Num(d, "BusType"));
    }

    static bool RemovableDisk(int number) =>
        Query($"SELECT Index, MediaType FROM Win32_DiskDrive WHERE Index = {number}", @"root\cimv2").Any(x => Str(x, "MediaType").Contains("Removable", StringComparison.OrdinalIgnoreCase));

    /// The disk as Windows reads it now, or null when it doesn't show that number.
    internal static DiskRow? Read(int number)
    {
        var d = Query($"SELECT * FROM MSFT_Disk WHERE Number = {number}").FirstOrDefault();
        if (d == null) return null;
        using (d) return RowOf(d, Query($"SELECT DiskNumber, GptType FROM MSFT_Partition WHERE DiskNumber = {number}"), RemovableDisk(number));
    }

    /// Every disk the storage map offers to set up, by number, for the inventory. Empty when Windows' storage interface doesn't answer.
    internal static Dictionary<int, DiskRow> Blanks()
    {
        try
        {
            var parts = Query("SELECT DiskNumber, GptType FROM MSFT_Partition").GroupBy(p => Num(p, "DiskNumber")).ToDictionary(g => g.Key, g => g.ToList());
            var removable = Query("SELECT Index, MediaType FROM Win32_DiskDrive", @"root\cimv2").Where(x => Str(x, "MediaType").Contains("Removable", StringComparison.OrdinalIgnoreCase)).Select(x => Num(x, "Index")).ToHashSet();
            var found = new Dictionary<int, DiskRow>();
            foreach (var d in Query("SELECT * FROM MSFT_Disk"))
                using (d)
                {
                    long n = Num(d, "Number");
                    var row = RowOf(d, parts.GetValueOrDefault(n) ?? [], removable.Contains(n));
                    if (IsBlank(row)) found[row.Number] = row;
                }
            return found;
        }
        catch (RigException) { return []; }
    }

    static char? LetterOf(object? v) => v switch
    {
        char c when char.IsLetter(c) => char.ToUpperInvariant(c),
        ushort u when char.IsLetter((char)u) => char.ToUpperInvariant((char)u),
        string s when s.Length > 0 && char.IsLetter(s[0]) => char.ToUpperInvariant(s[0]),
        _ => null,
    };

    /// The disk's one partition that isn't Windows' reserved one, as ManagementObjects so its volume can be found.
    static List<ManagementObject> DataPartitions(int number) =>
        Query($"SELECT * FROM MSFT_Partition WHERE DiskNumber = {number}").Where(p => !string.Equals(Str(p, "GptType"), ReservedGpt, StringComparison.OrdinalIgnoreCase)).ToList();

    static ManagementObject? VolumeObject(ManagementObject part)
    {
        try { return part.GetRelated("MSFT_Volume").Cast<ManagementObject>().FirstOrDefault(); }
        catch (Exception e) when (e is ManagementException or COMException) { return null; }
    }

    /// The disk's volume when it has exactly one partition besides the reserved one, or null.
    internal static Vol? VolumeOf(int number)
    {
        var parts = DataPartitions(number);
        if (parts.Count != 1) return null;
        using var part = parts[0];
        using var v = VolumeObject(part);
        if (v == null) return null;
        string fs = Str(v, "FileSystem");
        return new Vol(LetterOf(part["DriveLetter"]), Str(v, "FileSystemLabel"), fs.Length > 0 ? fs : "RAW", Num(v, "Size"), Num(v, "SizeRemaining"));
    }

    static string Gb(long bytes) => (Math.Round(bytes / (1024.0 * 1024 * 1024), 1)).ToString("0.0", CultureInfo.InvariantCulture);
    static string Plain(string s) => Regex.Replace(s, @"[^\x20-\x7e]", "").Replace("\"", "'").Replace("):", ")").Trim();

    /// Preview's one line: "Disk 1 (Samsung SSD 990 EVO 1TB): not set up; 1000204886016 bytes; serial S7GC…". diskLine in
    /// diskSetup.ts reads it.
    internal static string Line(DiskRow row, Vol? vol)
    {
        string state = vol != null ? $"{(vol.Letter is char l ? $"{l}: " : "")}\"{Plain(vol.Label)}\", {Regex.Replace(vol.Fs, "[^A-Za-z0-9]", "")}, {Gb(vol.Free)} GB free of {Gb(vol.Size)} GB"
            : row.Other > 0 ? "has partitions"
            : row.Style switch { 0 => "not set up", 1 => "set up as MBR, no partitions", 2 => "set up as GPT, no partitions", _ => "has partitions" };
        return $"Disk {row.Number} ({Plain(row.Model)}): {state}; {row.Size} bytes; serial {row.Serial}";
    }

    public string Preview(JsonObject op) => PreviewOp(Parse(op));

    internal static string PreviewOp(Op o)
    {
        var row = Read(o.Disk) ?? throw new RigException($"Windows doesn't show a Disk {o.Disk} now. Check the drive is plugged in, then look again.");
        return Line(row, row.Other > 0 ? VolumeOf(o.Disk) : null);
    }

    public JsonObject Apply(JsonObject op) => ApplyOp(Parse(op));

    /// Reads the disk once more and refuses as the check does, then sets it up. Runs on its own thread, so a drive that
    /// never answers can't hold the helper forever.
    internal JsonObject ApplyOp(Op o)
    {
        var run = Task.Run(() => SetUp(o));
        if (Task.WaitAny([run], Limit) < 0) throw new RigException($"Windows didn't finish setting up Disk {o.Disk} in {(int)Limit.TotalMinutes} minutes, so Rig stopped waiting. Look at it in Disk Management.");
        try { return run.GetAwaiter().GetResult(); }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException)
        {
            throw new RigException($"Windows' storage interface refused it: {e.Message.TrimEnd('.')}.");
        }
    }

    JsonObject SetUp(Op o)
    {
        var row = CheckOp(o, readHead: true);
        if (o.Letter is char want && LetterUsed(want)) throw new RigException($"{want}: is already used by another drive. Pick another letter, then look again.");
        string doing = "";
        try
        {
            if (row.Offline) { doing = "bring it online"; Invoke(DiskObject(o.Disk), "Online", null); }
            if (row.ReadOnly) { doing = "make it writable"; Invoke(DiskObject(o.Disk), "SetAttributes", a => a["IsReadOnly"] = false); }
            doing = "make it GPT";
            if (row.Style == 0) Invoke(DiskObject(o.Disk), "Initialize", a => a["PartitionStyle"] = (ushort)2);
            else if (row.Style == 1) Invoke(DiskObject(o.Disk), "ConvertStyle", a => a["PartitionStyle"] = (ushort)2);
            doing = "make its partition";
            Invoke(DiskObject(o.Disk), "CreatePartition", a =>
            {
                a["UseMaximumSize"] = true;
                if (o.Letter is char l) a["DriveLetter"] = l;
                else a["AssignDriveLetter"] = true;
            });
            doing = "format it";
            Invoke(NewVolume(o.Disk), "Format", a =>
            {
                a["FileSystem"] = FsName(o.Fs);
                a["FileSystemLabel"] = o.Label;
                a["Full"] = false;
            });
        }
        catch (Exception e) when (e is RigException or ManagementException or COMException or UnauthorizedAccessException)
        {
            string still = doing is "bring it online" or "make it writable" or "make it GPT" ? "It's still empty and nothing else changed." : "The drive holds no files.";
            throw new RigException($"Windows couldn't {doing}: {e.Message.TrimEnd('.')}. {still} Look at it again, or use Disk Management.");
        }
        return new JsonObject { ["disk"] = o.Disk };
    }

    static ManagementObject DiskObject(int number) =>
        Query($"SELECT * FROM MSFT_Disk WHERE Number = {number}").FirstOrDefault() ?? throw new RigException($"Windows doesn't show a Disk {number} now");

    /// The new partition's volume. Windows can take a moment to show it.
    static ManagementObject NewVolume(int number)
    {
        for (int i = 0; i < 20; i++)
        {
            var parts = DataPartitions(number);
            if (parts.Count == 1 && VolumeObject(parts[0]) is ManagementObject v) return v;
            foreach (var p in parts) p.Dispose();
            Thread.Sleep(500);
        }
        throw new RigException("Windows made the partition, but Rig couldn't find it to format");
    }

    /// Calls one of the storage interface's methods and turns its answer into plain words when it didn't work.
    static void Invoke(ManagementObject target, string method, Action<ManagementBaseObject>? fill)
    {
        using (target)
        {
            using var args = target.GetMethodParameters(method);
            if (args != null) fill?.Invoke(args);
            using var done = target.InvokeMethod(method, args, null);
            uint code = done?["ReturnValue"] is object c ? Convert.ToUInt32(c, CultureInfo.InvariantCulture) : 2;
            if (Failed(code) is string why) throw new RigException(why);
        }
    }

    /// The storage interface's answer as plain words, or null when it worked.
    internal static string? Failed(uint code) => code switch
    {
        0 => null,
        1 or 40000 => "Windows doesn't support this on this drive",
        3 => "Windows ran out of time",
        5 => "Windows said a value was wrong",
        6 => "the drive is in use",
        40001 => "Windows said Rig isn't allowed to",
        40002 => "Windows ran short of memory",
        41000 => "the drive isn't initialized",
        41001 => "the drive was already set up",
        41006 => "Windows doesn't take that partition style",
        _ => $"Windows stopped with code {code}",
    };

    static bool LetterUsed(char letter) => DriveInfo.GetDrives().Any(d => d.Name.Length > 0 && char.ToUpperInvariant(d.Name[0]) == letter);

    public string? Verify(JsonObject op) => VerifyOp(Parse(op));

    /// Reads the drive back: it holds one volume with the file system asked for. A name Windows wrote its own way, or a
    /// letter Windows didn't give, still leaves a drive that works, so neither counts as not holding.
    internal static string? VerifyOp(Op o)
    {
        if (Read(o.Disk) == null) return $"Windows doesn't show a Disk {o.Disk} now.";
        var v = VolumeOf(o.Disk);
        if (v == null) return $"Windows doesn't show a formatted partition on Disk {o.Disk}.";
        return string.Equals(v.Fs, FsName(o.Fs), StringComparison.OrdinalIgnoreCase) ? null : $"Disk {o.Disk} reads as {v.Fs}, not {FsName(o.Fs)}.";
    }

    public void Undo(JsonObject op, JsonObject back) => throw new RigException(NoUndo);

    // ----- For --selftest -----

    /// The rules against made-up disks and drive starts, a real read of the drive Windows starts from, and with admin
    /// rights a whole setup of a small disk image file made for the test and removed after.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        try { Rules(problems); } catch (Exception e) { problems.Add($"diskSetup's rules hit a problem: {e.Message}"); }
        try { RealReads(problems); } catch (Exception e) { problems.Add($"diskSetup's reads hit a problem: {e.Message}"); }
        if (Native.IsAdmin())
            try { WholeSetup(problems); } catch (Exception e) { problems.Add($"diskSetup's test setup hit a problem: {e.Message}"); }
        return problems;
    }

    static JsonObject OpJson(params (string k, JsonNode? v)[] parts)
    {
        var o = new JsonObject { ["name"] = OpName };
        foreach (var (k, v) in parts) o[k] = v;
        return o;
    }

    static void Rules(List<string> problems)
    {
        var step = new DiskSetupStep();
        // The op keeps only its own fields, written one way.
        var good = Parse(OpJson(("disk", 1), ("serial", " S7GCNX0W123456 "), ("fs", "ntfs"), ("label", " Data "), ("letter", "e:"), ("script", "format c:")));
        var kept = Kept(good);
        if (kept.ToJsonString() != "{\"name\":\"diskSetup\",\"disk\":1,\"serial\":\"S7GCNX0W123456\",\"style\":\"gpt\",\"fs\":\"ntfs\",\"label\":\"Data\",\"letter\":\"E\"}")
            problems.Add($"diskSetup's check kept {kept.ToJsonString()}");
        if (Kept(Parse(OpJson(("disk", 2), ("serial", "X1"), ("fs", "exfat"), ("label", "")))).ContainsKey("letter")) problems.Add("diskSetup kept a letter it wasn't given");
        var bad = new (string why, JsonObject op)[]
        {
            ("the system drive's letter", OpJson(("disk", 1), ("serial", "X1"), ("fs", "ntfs"), ("label", "Data"), ("letter", "C"))),
            ("FAT32", OpJson(("disk", 1), ("serial", "X1"), ("fs", "fat32"), ("label", "Data"))),
            ("MBR", OpJson(("disk", 1), ("serial", "X1"), ("style", "mbr"), ("fs", "ntfs"), ("label", "Data"))),
            ("no serial", OpJson(("disk", 1), ("fs", "ntfs"), ("label", "Data"))),
            ("a blank serial", OpJson(("disk", 1), ("serial", "  "), ("fs", "ntfs"), ("label", "Data"))),
            ("a disk number that isn't whole", OpJson(("disk", 1.5), ("serial", "X1"), ("fs", "ntfs"), ("label", "Data"))),
            ("a disk number as text", OpJson(("disk", "1"), ("serial", "X1"), ("fs", "ntfs"), ("label", "Data"))),
            ("a name with a colon", OpJson(("disk", 1), ("serial", "X1"), ("fs", "ntfs"), ("label", "C:Data"))),
            ("a name too long for exFAT", OpJson(("disk", 1), ("serial", "X1"), ("fs", "exfat"), ("label", "Twelve chars"))),
        };
        foreach (var (why, op) in bad)
        {
            try { step.Check(op); problems.Add($"diskSetup took {why}"); }
            catch (RigException) { }
        }
        try { step.Undo(kept, []); problems.Add("diskSetup's undo didn't refuse"); } catch (RigException e) { if (e.Message != NoUndo) problems.Add($"diskSetup's undo said: {e.Message}"); }

        // Made-up disks: a new NVMe drive, and the ways one can't be set up.
        var raw = new DiskRow(1, "Samsung SSD 990 EVO 1TB", "S7GCNX0W123456", 0, 1_000_204_886_016, 0, 0, false, false, false, false, false, 17);
        var pick = new Op(1, "S7GCNX0W123456", "ntfs", "Data", null);
        var cases = new (string what, DiskRow? row, string? want)[]
        {
            ("a new drive never set up", raw, null),
            ("a drive set up as GPT with only Windows' reserved partition", raw with { Style = 2, Partitions = 1, Other = 0 }, null),
            ("an empty MBR drive", raw with { Style = 1 }, null),
            ("a new drive Windows has offline", raw with { Offline = true, ReadOnly = true }, null),
            ("a drive that isn't there", null, "doesn't show a Disk 1"),
            ("the drive Windows starts from", raw with { Boot = true, Style = 2, Partitions = 4, Other = 3 }, "starts from"),
            ("the system drive", raw with { System = true }, "starts from"),
            ("another drive of the same make", raw with { Serial = "S7GCNX0W999999" }, "serial number is different"),
            ("a drive with no serial number", raw with { Serial = "" }, "doesn't report a serial number"),
            ("a memory card", raw with { Removable = true }, "removable"),
            ("a disk image file", raw with { Bus = 15 }, "disk image"),
            ("a drive with a partition", raw with { Style = 2, Partitions = 2, Other = 1 }, "already has partitions"),
            ("an MBR drive with a partition", raw with { Style = 1, Partitions = 1, Other = 1 }, "already has partitions"),
            ("an offline GPT drive", raw with { Style = 2, Offline = true }, "offline"),
            ("a drive Windows can't read the style of", raw with { Style = 3 }, "can't tell"),
        };
        foreach (var (what, row, want) in cases)
        {
            string? got = Refusal(row, pick);
            if (want == null ? got != null : got == null || !got.Contains(want, StringComparison.Ordinal)) problems.Add($"diskSetup on {what} said \"{got ?? "yes"}\"");
        }
        if (!IsBlank(raw) || IsBlank(raw with { Other = 1, Partitions = 1, Style = 2 }) || IsBlank(raw with { Boot = true }) || IsBlank(raw with { Removable = true }) || IsBlank(raw with { Bus = 15 }) || !IsBlank(raw with { Serial = "" }))
            problems.Add("diskSetup's choice of which drives the storage map offers to set up is off");

        // What it finds at a drive's start.
        byte[] Blank() => new byte[HeadBytes];
        byte[] With(int at, params byte[] bytes) { var b = Blank(); bytes.CopyTo(b, at); return b; }
        byte[] Mark(int at, string s) => With(at, Encoding.ASCII.GetBytes(s));
        var heads = new (string what, byte[] head, string? want)[]
        {
            ("an empty drive", Blank(), null),
            ("an NTFS boot sector", With(0, [0xEB, 0x52, 0x90, .. Encoding.ASCII.GetBytes("NTFS    ")]), "NTFS"),
            ("an ext4 drive", With(1080, 0x53, 0xEF), "ext"),
            ("a GPT header", Mark(512, "EFI PART"), "GPT"),
            ("a GPT header on a 4K drive", Mark(4096, "EFI PART"), "GPT"),
            ("Btrfs", Mark(65600, "_BHRfS_M"), "Btrfs"),
            ("LUKS", Mark(0, "LUKS"), "LUKS"),
            ("a boot sector Rig doesn't know", With(510, 0x55, 0xAA), "boot sector"),
            ("APFS", Mark(32, "NXSB"), "APFS"),
        };
        foreach (var (what, head, want) in heads)
        {
            string? got = Found(head);
            if (want == null ? got != null : got == null || !got.Contains(want, StringComparison.Ordinal)) problems.Add($"diskSetup found \"{got ?? "nothing"}\" on {what}");
        }

        // The line diskLine in diskSetup.ts reads (the same strings are in packages/core/test/diskSetup.test.ts).
        string before = Line(raw, null), after = Line(raw with { Style = 2, Partitions = 2, Other = 1 }, new Vol('E', "Data", "NTFS", 1_000_068_431_872, 999_929_733_120));
        if (before != "Disk 1 (Samsung SSD 990 EVO 1TB): not set up; 1000204886016 bytes; serial S7GCNX0W123456") problems.Add($"diskSetup's line before reads \"{before}\"");
        if (after != "Disk 1 (Samsung SSD 990 EVO 1TB): E: \"Data\", NTFS, 931.3 GB free of 931.4 GB; 1000204886016 bytes; serial S7GCNX0W123456") problems.Add($"diskSetup's line after reads \"{after}\"");
        if (Failed(0) != null || Failed(41001) is not string set || !set.Contains("already set up")) problems.Add("diskSetup's words for Windows' answers are off");
    }

    /// The drive Windows starts from, read for real: refused, and never offered on the storage map.
    static void RealReads(List<string> problems)
    {
        var boot = Query("SELECT * FROM MSFT_Disk WHERE IsBoot = TRUE").FirstOrDefault();
        if (boot == null) { problems.Add("diskSetup found no drive Windows starts from"); return; }
        int n;
        using (boot) n = (int)Num(boot, "Number");
        var row = Read(n);
        if (row == null) { problems.Add($"diskSetup couldn't read Disk {n}, the drive Windows starts from"); return; }
        string? why = Refusal(row, new Op(n, row.Serial, "ntfs", "", null));
        if (why == null || !why.Contains("starts from")) problems.Add($"diskSetup on the drive Windows starts from said \"{why ?? "yes"}\"");
        if (Blanks().ContainsKey(n)) problems.Add("the storage map would offer to set up the drive Windows starts from");
        if (!Regex.IsMatch(PreviewOp(new Op(n, row.Serial.Length > 0 ? row.Serial : "x", "ntfs", "", null)), $@"^Disk {n} \(.*\): .+; \d+ bytes; serial ")) problems.Add("diskSetup's line on the drive Windows starts from doesn't read as Rig's");
    }

    /// Makes a 64 MB disk image file, attaches it as a new drive and sets it up the whole way, through the same code a real
    /// drive gets, then checks it reads back and that a second setup is refused. The image is detached and deleted after.
    static void WholeSetup(List<string> problems)
    {
        string dir = Path.Combine(Path.GetTempPath(), "rig-disksetup-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(dir);
        string file = Path.Combine(dir, "test.vhdx");
        try
        {
            if (DiskPart(dir, $"create vdisk file=\"{file}\" maximum=64 type=expandable\r\nattach vdisk\r\n") is string made) { problems.Add($"diskSetup couldn't make its test disk image: {made}"); return; }
            DiskRow? row = null;
            for (int i = 0; i < 20 && row == null; i++)
            {
                var d = Query("SELECT * FROM MSFT_Disk").FirstOrDefault(x => string.Equals(Str(x, "Location"), file, StringComparison.OrdinalIgnoreCase));
                if (d != null) using (d) row = Read((int)Num(d, "Number"));
                else Thread.Sleep(500);
            }
            if (row == null) { problems.Add("diskSetup couldn't find its test disk image after attaching it"); return; }
            var step = new DiskSetupStep { TestImage = true };
            // A letter of its own, from the end of the alphabet, so the letter Rig asks Windows for is part of the test.
            char? letter = "ZYXWVUTSRQPONM".FirstOrDefault(l => !LetterUsed(l));
            var op = new Op(row.Number, row.Serial, "ntfs", "RigTest", letter == '\0' ? null : letter);
            if (row.Style != 0 || row.Other != 0) problems.Add($"diskSetup's test disk image reads as style {row.Style} with {row.Other} partitions, not new");
            step.CheckOp(op, readHead: true);
            string before = PreviewOp(op);
            if (!before.Contains(": not set up; ", StringComparison.Ordinal)) problems.Add($"diskSetup's test disk image read \"{before}\" before");
            step.ApplyOp(op);
            if (VerifyOp(op) is string notHeld) problems.Add($"diskSetup's test setup didn't hold: {notHeld}");
            string after = PreviewOp(op);
            if (!Regex.IsMatch(after, $@": {(op.Letter is char l ? $"{l}: " : "([D-Z]: )?")}""RigTest"", NTFS, [\d.]+ GB free of [\d.]+ GB; ")) problems.Add($"diskSetup's test disk image read \"{after}\" after");
            try { step.CheckOp(op, readHead: true); problems.Add("diskSetup took its test disk image a second time, after it held a partition"); }
            catch (RigException e) { if (!e.Message.Contains("already has partitions")) problems.Add($"diskSetup's second setup said: {e.Message}"); }
        }
        finally
        {
            DiskPart(dir, $"select vdisk file=\"{file}\"\r\ndetach vdisk\r\n");
            try { Directory.Delete(dir, recursive: true); } catch { }
        }
    }

    /// Runs Windows' diskpart with a script of Rig's own, for the self-test's disk image only. Null when it worked.
    static string? DiskPart(string dir, string script)
    {
        string path = Path.Combine(dir, "diskpart-" + Guid.NewGuid().ToString("N")[..6] + ".txt");
        File.WriteAllText(path, script);
        using var p = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "diskpart.exe"), $"/s \"{path}\"") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true });
        if (p == null) return "diskpart didn't start";
        string output = p.StandardOutput.ReadToEnd();
        if (!p.WaitForExit(120_000)) { try { p.Kill(); } catch { } return "diskpart didn't finish in two minutes"; }
        string said = Regex.Replace(output, @"\s+", " ").Trim();
        return p.ExitCode == 0 ? null : $"diskpart stopped with exit code {p.ExitCode}: {(said.Length > 200 ? said[^200..] : said)}";
    }
}
