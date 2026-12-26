// The board's own description of the PC: the SMBIOS table its firmware leaves for Windows (GetSystemFirmwareTable 'RSMB',
// no admin rights needed), split into its structures. The table is written by the board's maker and often sloppy, so
// every length is checked, a field a structure is too short for is null, and filler text ("To Be Filled By O.E.M.") is
// no answer. The layout is DMTF's DSP0134; the offsets named below and in the readers are the ones in its tables.

using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

namespace Rig.Helper;

public static class SmBios
{
    /// One structure. Offsets count from its first byte, as DSP0134 writes them: B(4) is the field at offset 04h.
    public sealed record Structure(byte Type, ushort Handle, byte[] Data, string[] Strings)
    {
        public byte? B(int at) => at < Data.Length ? Data[at] : null;
        public ushort? W(int at) => at + 2 <= Data.Length ? BitConverter.ToUInt16(Data, at) : null;
        public uint? D(int at) => at + 4 <= Data.Length ? BitConverter.ToUInt32(Data, at) : null;
        public ulong? Q(int at) => at + 8 <= Data.Length ? BitConverter.ToUInt64(Data, at) : null;
        /// The text whose number is at `at`, as the firmware wrote it. Null for none.
        public string? Raw(int at) => B(at) is byte n && n > 0 && n <= Strings.Length ? Strings[n - 1] : null;
        /// The same, without the filler text makers leave in.
        public string? S(int at) => Clean(Raw(at));
    }

    public sealed record Table(int Major, int Minor, IReadOnlyList<Structure> All)
    {
        public string Version => $"{Major}.{Minor}";
        public IEnumerable<Structure> Of(byte type) => All.Where(s => s.Type == type);
        public Structure? First(byte type) => All.FirstOrDefault(s => s.Type == type);
    }

    [DllImport("kernel32.dll", SetLastError = true)] static extern uint GetSystemFirmwareTable(uint provider, uint id, byte[]? buffer, uint size);

    /// One of Windows' copies of a firmware table: provider 'RSMB' or 'ACPI', whose tables go by their own four letters.
    public static byte[]? Firmware(string provider, string? id = null)
    {
        // The provider is written high letter first ('ACPI' = 0x41435049); a table's name as it stands in memory.
        uint p = (uint)(provider[0] << 24 | provider[1] << 16 | provider[2] << 8 | provider[3]);
        uint t = id == null ? 0 : BitConverter.ToUInt32(Encoding.ASCII.GetBytes(id), 0);
        try
        {
            uint size = GetSystemFirmwareTable(p, t, null, 0);
            if (size is 0 or > 1 << 24) return null;
            var buf = new byte[size];
            uint got = GetSystemFirmwareTable(p, t, buf, size);
            return got is 0 || got > size ? null : buf[..(int)got];
        }
        catch (Exception e) when (e is DllNotFoundException or EntryPointNotFoundException) { return null; }
    }

    static readonly Lazy<Table?> table = new(() => Firmware("RSMB") is { } raw ? Parse(raw) : null);
    /// This PC's table, read once: the firmware writes it at start-up and it never changes after. Null when there is none.
    public static Table? Read() => table.Value;

    /// Windows' RawSMBIOSData: how it was called, the version (major, minor), the DMI revision, the length, then the structures.
    public static Table? Parse(byte[] raw)
    {
        if (raw.Length < 8) return null;
        long length = Math.Min(BitConverter.ToUInt32(raw, 4), (uint)(raw.Length - 8));
        return new Table(raw[1], raw[2], Structures(raw.AsSpan(8, (int)length)));
    }

    /// Each structure is a type, its length, a handle and its fields, then its texts, each ending in a zero, and one more zero.
    public static List<Structure> Structures(ReadOnlySpan<byte> t)
    {
        var all = new List<Structure>();
        int at = 0;
        while (at + 4 <= t.Length && all.Count < 4096)
        {
            byte type = t[at], length = t[at + 1];
            // A length that can't be: what follows can't be trusted either.
            if (length < 4 || at + length > t.Length) break;
            ushort handle = BitConverter.ToUInt16(t[(at + 2)..]);
            var data = t.Slice(at, length).ToArray();
            int p = at + length;
            var strings = new List<string>();
            if (p + 1 < t.Length && t[p] == 0 && t[p + 1] == 0) p += 2;
            else
            {
                while (p < t.Length && t[p] != 0)
                {
                    int end = p;
                    while (end < t.Length && t[end] != 0) end++;
                    strings.Add(Encoding.Latin1.GetString(t[p..end]));
                    p = end + 1;
                }
                p++;
            }
            all.Add(new Structure(type, handle, data, [.. strings]));
            if (type == 127) break;
            at = p;
        }
        return all;
    }

    static readonly Regex filler = new(@"^(to be filled.*|default string|not (specified|available|applicable|provided|defined|present)|unknown|none|null|n/?a|oem|o\.e\.m\.?|undefined|invalid|empty|(system|chassis|base ?board|board) (product name|manufacturer|version|serial number|asset tag|family)|type\d* - .*|asset[ -]?tag.*|sku|no (asset|serial).*|x+|[0.\- ]+|f{4,}|0?123456789.*|\?+|\W*)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    /// A text worth showing: trimmed, without control characters, and not the filler a maker forgot to replace.
    public static string? Clean(string? s)
    {
        if (s == null) return null;
        s = Regex.Replace(Regex.Replace(s, @"[\u0000-\u001F\u007F-\u009F]", " "), @"\s+", " ").Trim();
        return s.Length == 0 || filler.IsMatch(s) ? null : s;
    }

    /// A structure's bytes for the self-tests: its type, fields from offset 04h, and texts.
    public static byte[] Build(byte type, ushort handle, byte[] fields, params string[] strings) =>
        [type, (byte)(fields.Length + 4), (byte)handle, (byte)(handle >> 8), .. fields, .. strings.Length == 0 ? new byte[] { 0 } : strings.SelectMany(s => Encoding.Latin1.GetBytes(s).Append((byte)0)), 0];
    /// Windows' wrapper around structures, for the self-tests.
    public static byte[] Wrap(int major, int minor, params byte[][] structures)
    {
        var all = structures.SelectMany(s => s).ToArray();
        return [0, (byte)major, (byte)minor, 0, .. BitConverter.GetBytes(all.Length), .. all];
    }

    public static IEnumerable<string> SelfChecks()
    {
        var raw = Wrap(3, 2,
            Build(2, 2, [1, 2, 3, 4], "Micro-Star International Co., Ltd.", "Z370-A PRO (MS-7B48)", "1.0", "To be filled by O.E.M."),
            // A structure with no texts, then one with a single text.
            Build(16, 7, [3, 3, 3, 0, 0, 0, 4, 0xFE, 0xFF, 4, 0]),
            Build(17, 8, [7, 0, 0xFE, 0xFF, 64, 0, 64, 0, 0, 0x20, 9, 0, 1], "ChannelA-DIMM1"),
            Build(127, 9, []));
        var t = Parse(raw);
        if (t is not { Version: "3.2", All.Count: 4 }) { yield return $"the SMBIOS sample split into {t?.All.Count} structures"; yield break; }
        var board = t.First(2)!;
        if (board.S(4) != "Micro-Star International Co., Ltd." || board.S(5) != "Z370-A PRO (MS-7B48)" || board.S(6) != "1.0" || board.S(7) != null || board.Raw(7) == null) yield return "the SMBIOS sample's board reads wrong";
        if (t.First(16) is not { Handle: 7 } array || array.D(7) != 4 << 24 || array.W(13) != 4 || array.B(15) != null || array.W(14) != null || array.Q(8) != null) yield return "the SMBIOS sample's memory slots read wrong";
        if (t.First(17)?.W(12) != 0x2000 || t.First(17)?.Raw(16) != "ChannelA-DIMM1" || t.First(17)?.Raw(15) != null) yield return "the SMBIOS sample's stick reads wrong";
        // Cut anywhere, it gives what is whole and never fails.
        for (int cut = 0; cut <= raw.Length; cut++) if (Parse(raw[..cut])?.All.Count > 4) yield return "a cut SMBIOS table grew";
        if (Structures([1, 2, 0, 0, 0, 0]).Count != 0 || Structures([1, 200, 0, 0, 0, 0]).Count != 0) yield return "an SMBIOS structure with an impossible length was read";
        foreach (string s in new[] { "Default string", "To Be Filled By O.E.M.", "System Product Name", "Not Specified", "00000000", "  ", "0123456789", "FFFFFFFF", "N/A" })
            if (Clean(s) != null) yield return $"SMBIOS filler \"{s}\" was kept";
        foreach (string s in new[] { "MS-7B48", "None of these", "x570 AORUS", "1.0", "F000" })
            if (Clean(s) != s) yield return $"SMBIOS text \"{s}\" was dropped";
    }
}
