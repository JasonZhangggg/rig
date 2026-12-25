// Asks one drive what it is, through Windows' documented storage requests (winioctl.h, ntddscsi.h) and nothing else: no
// driver of Rig's own and no maker's commands. Everything here only reads. A drive on a USB cable is asked only what
// Windows itself knows, as some USB bridges hang on more, and a hard drive that rests is left to rest.

using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Rig.Helper;

public sealed record DriveAnswers
{
    /// Windows' bus number (STORAGE_BUS_TYPE): 3 ATA, 7 USB, 8 RAID, 11 SATA, 17 NVMe.
    public int? Bus;
    public string? Model, Firmware, Serial;
    public bool Resting;
    public long? Bytes;
    public int? Logical, Physical;
    public bool? Seeks, Trims, WriteCache, WriteCacheOn;
    public double? WarnC, CriticalC;
    /// GPT, MBR or nothing yet, and what is on it.
    public string? Style;
    public List<(int Number, string Kind, string? Name, long From, long Length)> Parts = [];
    public byte[]? NvmeController, NvmeNamespace, NvmeHealth, Ata, AtaSmart, AtaLimits;
    public bool? SelfCheck;
    /// The PC memory the drive has borrowed now, as Windows says: null when it can't.
    public bool? HostBufferOn;
}

public static class DriveRead
{
    const uint Query = 0x002D1400, GeometryEx = 0x000700A0, LayoutEx = 0x00070050, Extents = 0x00560000, AtaPassThrough = 0x0004D02C;
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool DeviceIoControl(SafeFileHandle device, uint code, byte[]? input, int inputSize, byte[] output, int outputSize, out int returned, IntPtr overlapped);

    static SafeFileHandle Open(string path, bool commands) => CreateFileW(path, commands ? 0xC0000000 : 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);

    /// The answer, cut to what came back, or null.
    static byte[]? Ask(SafeFileHandle h, uint code, byte[]? input, int size)
    {
        var output = new byte[size];
        return DeviceIoControl(h, code, input, input?.Length ?? 0, output, size, out int got, IntPtr.Zero) && got > 0 ? output[..Math.Min(got, size)] : null;
    }

    static int I32(byte[] d, int at) => BitConverter.ToInt32(d, at);
    static long I64(byte[] d, int at) => BitConverter.ToInt64(d, at);
    static byte[]? Property(SafeFileHandle h, int id, int size, int need) => Ask(h, Query, [.. BitConverter.GetBytes(id), 0, 0, 0, 0, 0, 0, 0, 0], size) is { } d && d.Length >= need ? d : null;

    /// Which letter sits where: the disk and the place on it where each one starts. Asking Windows doesn't wake a disk.
    public static List<(char Letter, int Disk, long From)> Letters()
    {
        var all = new List<(char, int, long)>();
        for (char c = 'A'; c <= 'Z'; c++)
        {
            using var v = Open($@"\\.\{c}:", false);
            // VOLUME_DISK_EXTENTS: how many, then each one's disk, where it starts and how long it is, 24 bytes apiece.
            if (v.IsInvalid || Ask(v, Extents, null, 8 + 24 * 8) is not { Length: >= 32 } d) continue;
            for (int i = 0; i < Math.Min(I32(d, 0), 8) && 8 + 24 * (i + 1) <= d.Length; i++) all.Add((c, I32(d, 8 + 24 * i), I64(d, 16 + 24 * i)));
        }
        return all;
    }

    public static DriveAnswers Read(int number, bool external, bool mayTurn)
    {
        var a = new DriveAnswers();
        if (mayTurn && Native.DiskAsleep(number)) return a with { Resting = true };
        string path = $@"\\.\PhysicalDrive{number}";
        using (var h = Open(path, false))
        {
            if (h.IsInvalid) return a;
            Descriptor(h, a);
            // Its own timer may have stopped it, which Windows can't see. CHECK POWER MODE never spins a drive up; 00h and
            // 01h are standby.
            if (mayTurn && !external && a.Bus is (3 or 11))
            {
                using var ask = Open(path, true);
                if (!ask.IsInvalid && Command(ask, 0xE5, data: false) is { } mode && mode.Registers[1] is (0x00 or 0x01)) return a with { Resting = true };
            }
            Known(h, a, external);
        }
        if (external || a.Bus is not (3 or 8 or 11 or 17)) return a;
        // The drive's own answers need admin rights, and a handle that may send it requests.
        using var own = Open(path, true);
        if (own.IsInvalid) return a;
        if (a.Bus is 17 or 8) Nvme(own, a);
        if (a.NvmeController == null && a.Bus != 17) Sata(own, a);
        return a;
    }

    static void Descriptor(SafeFileHandle h, DriveAnswers a)
    {
        // STORAGE_DEVICE_DESCRIPTOR: where each text starts, counted from the front, 0 for none.
        if (Property(h, 0, 1024, 36) is { } d)
        {
            string? Text(int at) => I32(d, at) is int from && from > 0 && from < d.Length && Array.IndexOf(d, (byte)0, from) is int end ? SmBios.Clean(Encoding.Latin1.GetString(d, from, (end < 0 ? d.Length : end) - from)) : null;
            a.Bus = I32(d, 28); a.Model = Text(16); a.Firmware = Text(20); a.Serial = Text(24);
        }
    }

    /// What Windows knows, or finds out in its own way.
    static void Known(SafeFileHandle h, DriveAnswers a, bool external)
    {
        // DISK_GEOMETRY_EX: 24 bytes of geometry, then the size.
        if (Ask(h, GeometryEx, null, 256) is { Length: >= 32 } g && I64(g, 24) > 0) a.Bytes = I64(g, 24);
        if (Property(h, 6, 28, 28) is { } al) { a.Logical = I32(al, 16) is >= 512 and <= 65536 and var l ? l : null; a.Physical = I32(al, 20) is >= 512 and <= 65536 and var p ? p : null; }
        if (Property(h, 7, 12, 9) is { } sk) a.Seeks = sk[8] != 0;
        if (Property(h, 8, 12, 9) is { } tr) a.Trims = tr[8] != 0;
        // STORAGE_WRITE_CACHE_PROPERTY: the kind of cache (1 none, 2 and 3 there), then whether it's on (1 off, 2 on).
        if (Property(h, 4, 32, 27) is { } wc) { a.WriteCache = I32(wc, 8) switch { 1 => false, 2 or 3 => true, _ => null }; a.WriteCacheOn = I32(wc, 12) switch { 1 => false, 2 => true, _ => null }; }
        // STORAGE_TEMPERATURE_DATA_DESCRIPTOR: the critical and the warning temperature, 8000h for not reported.
        if (!external && Property(h, 52, 1024, 14) is { } te)
        {
            static double? C(short v) => v is > 30 and < 150 ? v : null;
            a.CriticalC = C(BitConverter.ToInt16(te, 8)); a.WarnC = C(BitConverter.ToInt16(te, 10));
        }
        if (Ask(h, LayoutEx, null, 48 + 144 * 128) is { } la) Layout(la, a);
    }

    static readonly Dictionary<string, string> kinds = new(StringComparer.OrdinalIgnoreCase)
    {
        ["C12A7328-F81F-11D2-BA4B-00A0C93EC93B"] = "EFI (starts Windows)", ["E3C9E316-0B5C-4DB8-817D-F92DF00215AE"] = "Reserved by Windows", ["EBD0A0A2-B9E5-4433-87C0-68B6B72699C7"] = "Data", ["DE94BBA4-06D1-4D40-A16A-BFD50179D6AC"] = "Recovery",
        ["5808C8AA-7E8F-42E0-85D2-E1E90434CFB3"] = "Dynamic disk list", ["AF9B60A0-1431-4F62-BC68-3311714A69AD"] = "Dynamic disk", ["E75CAF8F-F680-4CEE-AFA3-B001E56EFC2D"] = "Storage Spaces", ["0FC63DAF-8483-4772-8E79-3D69D8477DE4"] = "Linux",
    };

    /// DRIVE_LAYOUT_INFORMATION_EX: the style (0 MBR, 1 GPT, 2 none), how many entries, 40 bytes about the disk, then the
    /// entries, 144 bytes each: where it starts, how long it is, its number, and from byte 32 what it's for.
    public static void Layout(byte[] d, DriveAnswers a)
    {
        if (d.Length < 48) return;
        a.Style = I32(d, 0) switch { 0 => "MBR", 1 => "GPT", 2 => "None yet", _ => null };
        for (int i = 0, at = 48; i < Math.Min(I32(d, 4), 128) && at + 144 <= d.Length; i++, at += 144)
        {
            long from = I64(d, at + 8), length = I64(d, at + 16);
            int number = I32(d, at + 24);
            if (length <= 0 || number <= 0) continue;
            string kind; string? name = null;
            if (a.Style == "GPT")
            {
                kind = kinds.GetValueOrDefault(new Guid(d.AsSpan(at + 32, 16)).ToString(), "Another system's");
                name = SmBios.Clean(Encoding.Unicode.GetString(d, at + 72, 72).Split('\0')[0]);
            }
            else kind = d[at + 32] switch { 0x07 => "Data", 0x0B or 0x0C or 0x0E or 0x06 => "Data (FAT)", 0x27 => "Recovery", 0x05 or 0x0F => "Extended", 0xEF => "EFI", 0x82 or 0x83 => "Linux", _ => "Another system's" };
            a.Parts.Add((number, kind, name, from, length));
        }
    }

    // ----- NVMe, through Windows' own protocol query (documented under "Working with NVMe drives") -----

    static byte[]? Protocol(SafeFileHandle h, int property, int type, uint value, uint sub, int size, out uint result)
    {
        result = 0;
        // STORAGE_PROPERTY_QUERY, then STORAGE_PROTOCOL_SPECIFIC_DATA: NVMe (3), what kind of data, which, and where it goes.
        var q = new byte[48 + size];
        void I(int at, uint v) => BitConverter.GetBytes(v).CopyTo(q, at);
        I(0, (uint)property); I(8, 3); I(12, (uint)type); I(16, value); I(20, sub); I(24, 40); I(28, (uint)size);
        if (Ask(h, Query, q, q.Length) is not { Length: >= 48 } d) return null;
        result = BitConverter.ToUInt32(d, 32);
        int from = 8 + I32(d, 24), length = I32(d, 28);
        return from < 48 || length < size || from + (long)size > d.Length ? null : d[from..(from + size)];
    }

    static void Nvme(SafeFileHandle h, DriveAnswers a)
    {
        const int adapter = 49, device = 50, identify = 1, log = 2;
        a.NvmeController = Protocol(h, adapter, identify, 1, 0, 4096, out _) is { } c && DriveData.Nvme(c) != null ? c : Protocol(h, device, identify, 1, 0, 4096, out _) is { } c2 && DriveData.Nvme(c2) != null ? c2 : null;
        if (a.NvmeController == null) return;
        // Windows' own driver fills in the drive's namespace for 0; others want it named.
        foreach (uint ns in new uint[] { 0, 1 })
            if (a.NvmeNamespace == null && Protocol(h, device, identify, 0, ns, 4096, out _) is { } n && DriveData.NvmeNamespace(n) != null) a.NvmeNamespace = n;
        foreach (uint ns in new[] { 0u, 0xFFFFFFFF })
            if (a.NvmeHealth == null && Protocol(h, device, log, 2, ns, 512, out _) is { } l && DriveData.NvmeHealth(l) != null) a.NvmeHealth = l;
        // The setting itself (feature 0Dh, Host Memory Buffer): its low bit is on or off. It has no use without support.
        if (DriveData.Nvme(a.NvmeController)!.HostBuffer && Protocol(h, device, 3, 0x0D, 0, 4096, out uint on) != null) a.HostBufferOn = (on & 1) == 1;
    }

    // ----- SATA, through Windows' ATA pass-through, with the standard's own reading commands -----

    /// Sends one command and gives its 512 bytes, or for a command without any, what the drive left in its registers.
    static (byte[]? Data, byte[] Registers)? Command(SafeFileHandle h, byte command, byte feature = 0, bool data = true, bool smart = false)
    {
        // ATA_PASS_THROUGH_EX, 48 bytes on 64-bit Windows, and the data right after it.
        var b = new byte[48 + (data ? 512 : 0)];
        BitConverter.GetBytes((ushort)48).CopyTo(b, 0);
        // The drive must be ready, except for the question whether it is; and data only ever comes in.
        BitConverter.GetBytes((ushort)((command == 0xE5 ? 0 : 1) | (data ? 2 : 0))).CopyTo(b, 2);
        BitConverter.GetBytes(data ? 512 : 0).CopyTo(b, 8);
        BitConverter.GetBytes(5).CopyTo(b, 12);
        BitConverter.GetBytes(48L).CopyTo(b, 24);
        b[40] = feature; b[41] = (byte)(data ? 1 : 0); b[42] = 0;
        if (smart) { b[43] = 0x4F; b[44] = 0xC2; } // the key every SMART command carries
        b[45] = 0xA0; b[46] = command;
        if (Ask(h, AtaPassThrough, b, b.Length) is not { } r || r.Length < b.Length) return null;
        var registers = r[40..48];
        // After a command the seventh register is the status: bit 0 is an error.
        return (registers[6] & 1) != 0 ? null : (data ? r[48..] : null, registers);
    }

    static void Sata(SafeFileHandle h, DriveAnswers a)
    {
        if (Command(h, 0xEC)?.Data is not { } id || DriveData.AtaIdentify(id) is not { } ata) return;
        a.Ata = id;
        if (!ata.Smart || !ata.SmartOn) return;
        a.AtaSmart = Command(h, 0xB0, 0xD0, smart: true)?.Data;
        a.AtaLimits = Command(h, 0xB0, 0xD1, smart: true)?.Data;
        // RETURN STATUS: the key comes back as it went for a drive that passes its own check, and turned round for one that fails.
        if (Command(h, 0xB0, 0xDA, data: false, smart: true) is { } s) a.SelfCheck = (s.Registers[3], s.Registers[4]) switch { (0x4F, 0xC2) => true, (0xF4, 0x2C) => false, _ => null };
    }
}
