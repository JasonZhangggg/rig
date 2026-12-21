// Which driver caused a blue screen (`step.crashes`, packages/core/src/crashCauses.ts): each small dump in Windows'
// Minidump folder is opened read-only and read the way the dump file lays itself out, with no debugger and no symbols.
//
// A small dump ("PAGEDU64", dump type 4, triage) is a 0x2000-byte header (stop code and its four values at 0x38 and
// 0x40, the crash's context record at 0x348, its exception record at 0xF00, the dump type at 0xF98) followed by a
// triage block whose offsets, all from the start of the file, point at the list of loaded drivers (each with where it
// sat in memory and how big it was), the pool of their names, a piece of the crashing thread's stack, and the name of a
// driver Windows itself called broken, when it did. The likely driver is the first maker's driver among: the one Windows
// named, the one the crash address falls in, one a stop code value points into, then the first one on the stack. When
// every one of those is Windows' own, the first is given and marked as Windows'.
//
// For that driver: the file on this PC (System32\drivers, or the service that loads it), what the file says about
// itself (maker, version, description), who validly signed it (Signature.Signer) and the devices whose service it is.
// Only reads. 64-bit dumps only; a dump Rig can't read says so.

using System.Diagnostics;
using System.Globalization;
using System.Management;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static class Minidump
{
    // ----- The dump's own layout -----

    const int HeaderSize = 0x2000, ContextAt = 0x348, ExceptionAt = 0xF00, DumpTypeAt = 0xF98;
    /// RIP in an x64 CONTEXT record.
    const int ContextRip = 0xF8;
    const uint TriageDump = 4;
    /// DUMP_DRIVER_ENTRY64: the name's offset, then a KLDR_DATA_TABLE_ENTRY64 at 8 (DllBase at 0x30, SizeOfImage at 0x40).
    const int EntrySize = 0x90, EntryBase = 0x08 + 0x30, EntrySizeOfImage = 0x08 + 0x40;
    /// At most this much of a dump is read: a small dump is a few hundred KB.
    const int MaxBytes = 16 << 20;

    public sealed record Driver(string Name, ulong Base, uint Size)
    {
        public bool Holds(ulong a) => a >= Base && a - Base < Size;
    }

    public sealed record Read(uint Code, ulong[] Params, IReadOnlyList<Driver> Drivers, string? Broken, ulong ExceptionAddress, ulong Rip, IReadOnlyList<ulong> Stack);

    static uint U32(byte[] b, long at) => at >= 0 && at + 4 <= b.Length ? BitConverter.ToUInt32(b, (int)at) : 0;
    static ulong U64(byte[] b, long at) => at >= 0 && at + 8 <= b.Length ? BitConverter.ToUInt64(b, (int)at) : 0;

    /// A DUMP_STRING at `at`: a character count, then that many UTF-16 characters.
    static string? DumpString(byte[] b, long at)
    {
        uint n = U32(b, at);
        if (at <= 0 || n == 0 || n > 260 || at + 4 + n * 2 > b.Length) return null;
        string s = Encoding.Unicode.GetString(b, (int)at + 4, (int)n * 2).TrimEnd('\0');
        return Regex.IsMatch(s, @"^[\w.+\-~ ]{1,128}\z") ? s : null;
    }

    /// What a small dump records about its crash, or why Rig can't read it.
    public static (Read? Read, string? Why) Parse(byte[] b)
    {
        if (b.Length < HeaderSize + 0x80) return (null, "The dump is too short to read");
        if (Encoding.ASCII.GetString(b, 0, 8) != "PAGEDU64") return (null, Encoding.ASCII.GetString(b, 0, 8) == "PAGEDUMP" ? "Rig reads only 64-bit dumps" : "This isn't a Windows crash dump");
        uint type = U32(b, DumpTypeAt);
        if (type != TriageDump) return (null, type is 1 or 2 or 5 or 6 ? "It's a full or kernel dump, which Rig doesn't open: only small dumps" : "Rig couldn't read this dump's kind");
        uint code = U32(b, 0x38);
        var ps = new ulong[4];
        for (int i = 0; i < 4; i++) ps[i] = U64(b, 0x40 + i * 8);
        const int t = HeaderSize;
        uint callStack = U32(b, t + 0x28), stackSize = U32(b, t + 0x2C), list = U32(b, t + 0x30), count = U32(b, t + 0x34), broken = U32(b, t + 0x40);
        if (count == 0 || count > 2000 || list < t || (long)list + (long)count * EntrySize > b.Length) return (null, "Rig couldn't find the list of drivers in this dump");
        var drivers = new List<Driver>();
        for (int i = 0; i < count; i++)
        {
            long e = list + (long)i * EntrySize;
            string? name = DumpString(b, U32(b, e));
            ulong at = U64(b, e + EntryBase);
            uint size = U32(b, e + EntrySizeOfImage);
            if (name == null || size == 0 || size > 512u << 20 || at < 0xFFFF800000000000UL) continue;
            drivers.Add(new Driver(name, at, size));
        }
        // A list where most entries don't read is a layout Rig doesn't know: better no answer than a wrong one.
        if (drivers.Count < Math.Max(1, count / 2)) return (null, "Rig couldn't read the list of drivers in this dump");
        var stack = new List<ulong>();
        if (callStack >= t && stackSize > 0 && callStack + (long)Math.Min(stackSize, 64u << 10) <= b.Length)
            for (long a = callStack; a + 8 <= callStack + Math.Min(stackSize, 64u << 10); a += 8) stack.Add(U64(b, a));
        return (new Read(code, ps, drivers, broken >= t ? DumpString(b, broken) : null, U64(b, ExceptionAt + 0x10), U64(b, ContextAt + ContextRip), stack), null);
    }

    /// The stop code values that hold an address in the code that crashed, by stop code (Microsoft's bug check reference).
    static readonly Dictionary<uint, int[]> AddressValues = new()
    {
        [0x0A] = [3], [0xD1] = [3], [0x1E] = [1], [0x3B] = [1], [0x7E] = [1], [0x1000007E] = [1], [0x8E] = [1], [0x1000008E] = [1],
        [0x50] = [2], [0xD5] = [2], [0xD6] = [2], [0xC1] = [0], [0x116] = [1], [0x117] = [1], [0xEA] = [1], [0x139] = [2], [0xBE] = [1], [0xFC] = [1],
    };

    /// Windows' own core: a crash in these points at whatever called it, so a maker's driver further on is preferred.
    static readonly HashSet<string> Core = new(StringComparer.OrdinalIgnoreCase) { "ntoskrnl.exe", "ntkrnlmp.exe", "ntkrnlpa.exe", "ntkrpamp.exe", "hal.dll", "win32k.sys", "win32kbase.sys", "win32kfull.sys" };

    /// Every driver the dump points at, in the order it counts: named by Windows, the crash address, a stop code value, the stack.
    public static List<(string Name, string By)> Candidates(Read r)
    {
        var out_ = new List<(string, string)>();
        void Add(string? name, string by) { if (name != null && !out_.Any(c => string.Equals(c.Item1, name, StringComparison.OrdinalIgnoreCase))) out_.Add((name, by)); }
        string? At(ulong a) => a < 0xFFFF800000000000UL ? null : r.Drivers.FirstOrDefault(d => d.Holds(a))?.Name;
        Add(r.Broken, "named");
        Add(At(r.ExceptionAddress), "address");
        Add(At(r.Rip), "address");
        if (AddressValues.TryGetValue(r.Code, out var which)) foreach (int i in which) Add(At(r.Params[i]), "value");
        foreach (var p in r.Params) Add(At(p), "value");
        foreach (var v in r.Stack.Take(8192)) Add(At(v), "stack");
        return out_;
    }

    /// Whether a driver is part of Windows: its core, or a file Microsoft Windows signed.
    static bool IsWindows(string name, string? signer) => Core.Contains(name) || (signer != null && signer.StartsWith("Microsoft Windows", StringComparison.OrdinalIgnoreCase) && !signer.Contains("Hardware Compatibility", StringComparison.OrdinalIgnoreCase));

    // ----- Reading the folder -----

    /// The Minidump folder's dumps, newest first, each with its likely driver. `when` names the self-test's own folder.
    public static JsonObject ReadAll(string? folder = null)
    {
        string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        string dir = folder ?? Path.Combine(windows, "Minidump");
        var rows = new JsonArray();
        var answer = new JsonObject { ["dumps"] = rows };
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\CrashControl", writable: false);
            if (k?.GetValue("CrashDumpEnabled") is int setting) answer["dumpSetting"] = setting;
        }
        catch { }
        FileInfo[] files;
        try { files = new DirectoryInfo(dir).Exists ? new DirectoryInfo(dir).GetFiles("*.dmp").OrderByDescending(f => f.LastWriteTimeUtc).Take(20).ToArray() : []; }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException) { answer["note"] = "Windows didn't let Rig open the Minidump folder"; return answer; }
        var services = new Lazy<Dictionary<string, (string Service, string Path)>>(Services);
        var known = new Dictionary<string, JsonObject>(StringComparer.OrdinalIgnoreCase);
        foreach (var f in files)
        {
            var o = new JsonObject { ["file"] = f.Name, ["at"] = new DateTimeOffset(f.LastWriteTimeUtc).ToUnixTimeMilliseconds() };
            try
            {
                byte[] b;
                using (var s = new FileStream(f.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                {
                    if (s.Length > MaxBytes) { o["note"] = "The dump is bigger than a small dump"; rows.Add(o); continue; }
                    b = new byte[s.Length];
                    s.ReadExactly(b);
                }
                if (LogParse.Dump(b) is LogParse.DumpHeader h) o["stopCode"] = LogParse.Hex(h.Code);
                var (read, why) = Parse(b);
                if (read == null) o["note"] = why;
                else if (Pick(read, services, known) is JsonObject cause) o["cause"] = cause.DeepClone();
                else o["note"] = "The dump doesn't point at a driver";
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { o["note"] = "Windows didn't let Rig open it"; }
            rows.Add(o);
        }
        return answer;
    }

    /// The likely driver with its details: the first maker's driver, else the first one.
    static JsonObject? Pick(Read r, Lazy<Dictionary<string, (string Service, string Path)>> services, Dictionary<string, JsonObject> known)
    {
        JsonObject? first = null;
        foreach (var (name, by) in Candidates(r).Take(12))
        {
            if (!known.TryGetValue(name, out var details)) known[name] = details = Details(name, services.Value);
            var c = (JsonObject)details.DeepClone();
            c["by"] = by;
            if (c["windows"]?.GetValue<bool>() != true) return c;
            first ??= c;
        }
        return first;
    }

    /// What the driver's file says about itself, who signed it, and the devices it serves.
    static JsonObject Details(string name, Dictionary<string, (string Service, string Path)> services)
    {
        var o = new JsonObject { ["file"] = name };
        string sys = Environment.SystemDirectory;
        services.TryGetValue(name, out var svc);
        string? path = new[] { svc.Path, Path.Combine(sys, "drivers", name), Path.Combine(sys, name) }.FirstOrDefault(p => !string.IsNullOrEmpty(p) && File.Exists(p));
        string? signer = null;
        if (path != null)
        {
            o["path"] = path;
            try
            {
                var v = FileVersionInfo.GetVersionInfo(path);
                if (Clean(v.CompanyName) is string m) o["maker"] = m;
                if (Clean(v.FileVersion) is string ver) o["version"] = ver.Split(' ')[0];
                if (Clean(v.FileDescription) is string d) o["description"] = d;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            signer = Signature.Signer(path);
            if (signer is { Length: > 0 }) o["signer"] = signer;
        }
        if (svc.Service != null)
        {
            o["service"] = svc.Service;
            var devices = Devices(svc.Service);
            if (devices.Count > 0) o["devices"] = new JsonArray(devices.Select(d => (JsonNode)d).ToArray());
        }
        o["windows"] = IsWindows(name, signer);
        return o;
    }

    static string? Clean(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        string t = new string(s.Where(c => !char.IsControl(c)).ToArray()).Trim();
        return t.Length == 0 ? null : t.Length > 100 ? t[..100] : t;
    }

    /// Each kernel driver's file name, with the service that loads it and the file's full path.
    static Dictionary<string, (string Service, string Path)> Services()
    {
        var map = new Dictionary<string, (string, string)>(StringComparer.OrdinalIgnoreCase);
        try
        {
            using var all = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services", writable: false);
            if (all == null) return map;
            foreach (string name in all.GetSubKeyNames())
            {
                try
                {
                    using var k = all.OpenSubKey(name, writable: false);
                    if (k?.GetValue("Type") is not int type || (type & 0x3) == 0) continue; // kernel or file system drivers only
                    if (k.GetValue("ImagePath", null, RegistryValueOptions.DoNotExpandEnvironmentNames) is not string image || image.Length == 0) continue;
                    string full = Full(image);
                    map.TryAdd(Path.GetFileName(full), (name, full));
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException) { }
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException) { }
        return map;
    }

    /// A driver's ImagePath as a full path: "\SystemRoot\System32\drivers\x.sys", "System32\drivers\x.sys" and "\??\C:\..." all occur.
    public static string Full(string image)
    {
        string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        string s = Environment.ExpandEnvironmentVariables(image.Trim().Trim('"'));
        if (s.StartsWith(@"\??\", StringComparison.Ordinal)) s = s[4..];
        if (s.StartsWith(@"\SystemRoot\", StringComparison.OrdinalIgnoreCase)) s = Path.Combine(windows, s[12..]);
        else if (s.StartsWith(@"System32\", StringComparison.OrdinalIgnoreCase) || s.StartsWith(@"SysWOW64\", StringComparison.OrdinalIgnoreCase)) s = Path.Combine(windows, s);
        return s;
    }

    /// The device instance ids of the devices this service drives, at most five.
    static List<string> Devices(string service)
    {
        var ids = new List<string>();
        if (!Regex.IsMatch(service, @"^[\w.\-]{1,80}\z")) return ids;
        try
        {
            using var q = new ManagementObjectSearcher(@"root\cimv2", $"SELECT PNPDeviceID FROM Win32_PnPEntity WHERE Service = '{service}'");
            q.Options.Timeout = TimeSpan.FromSeconds(10);
            foreach (var d in q.Get().Cast<ManagementBaseObject>().Take(5))
                if (d["PNPDeviceID"] is string id && id.Length is > 0 and <= 200) ids.Add(id);
        }
        catch (Exception e) when (e is ManagementException or System.Runtime.InteropServices.COMException or UnauthorizedAccessException) { }
        return ids;
    }

    /// The likely driver's file name alone, for the chat's crash read: a name Windows itself wrote in the dump.
    public static string? LikelyName(byte[] b)
    {
        var (read, _) = Parse(b);
        if (read == null) return null;
        var c = Candidates(read);
        return c.FirstOrDefault(x => !Core.Contains(x.Name)).Name ?? c.FirstOrDefault().Name;
    }

    // ----- Self-test -----

    /// A small dump made here, laid out as Windows lays one out: stop code 0x3B with its address in "maker.sys".
    public static byte[] Sample(uint code = 0x3B, string? broken = null, bool stackOnly = false)
    {
        const ulong Nt = 0xFFFFF80650000000UL, Maker = 0xFFFFF8065A600000UL, Other = 0xFFFFF8065B000000UL;
        var names = new[] { ("ntoskrnl.exe", Nt, 0x1046000u), ("maker.sys", Maker, 0x5A0000u), ("other.sys", Other, 0x40000u) };
        int list = HeaderSize + 0x100, pool = list + names.Length * EntrySize, stackAt = pool + 0x200, size = stackAt + 0x400;
        var b = new byte[size];
        Encoding.ASCII.GetBytes("PAGEDU64").CopyTo(b, 0);
        BitConverter.GetBytes(code).CopyTo(b, 0x38);
        ulong inMaker = Maker + 0x1C1D2B;
        BitConverter.GetBytes(0xC0000005UL).CopyTo(b, 0x40);
        BitConverter.GetBytes(stackOnly ? 0UL : inMaker).CopyTo(b, 0x48);
        BitConverter.GetBytes(Nt + 0x400000).CopyTo(b, ContextAt + ContextRip);
        BitConverter.GetBytes(TriageDump).CopyTo(b, DumpTypeAt);
        int t = HeaderSize;
        BitConverter.GetBytes((uint)size).CopyTo(b, t + 0x04);
        BitConverter.GetBytes((uint)stackAt).CopyTo(b, t + 0x28);
        BitConverter.GetBytes(0x400u).CopyTo(b, t + 0x2C);
        BitConverter.GetBytes((uint)list).CopyTo(b, t + 0x30);
        BitConverter.GetBytes((uint)names.Length).CopyTo(b, t + 0x34);
        BitConverter.GetBytes((uint)pool).CopyTo(b, t + 0x38);
        int at = pool;
        void Str(string s, int where) { BitConverter.GetBytes((uint)s.Length).CopyTo(b, where); Encoding.Unicode.GetBytes(s).CopyTo(b, where + 4); }
        for (int i = 0; i < names.Length; i++)
        {
            int e = list + i * EntrySize;
            BitConverter.GetBytes((uint)at).CopyTo(b, e);
            BitConverter.GetBytes(names[i].Item2).CopyTo(b, e + EntryBase);
            BitConverter.GetBytes(names[i].Item3).CopyTo(b, e + EntrySizeOfImage);
            Str(names[i].Item1, at);
            at += 4 + names[i].Item1.Length * 2 + 2;
        }
        if (broken != null) { Str(broken, at); BitConverter.GetBytes((uint)at).CopyTo(b, t + 0x40); }
        // The stack: Windows' own frames first, then the maker's driver, then another.
        BitConverter.GetBytes(Nt + 0x3F0000).CopyTo(b, stackAt);
        BitConverter.GetBytes(0x1234UL).CopyTo(b, stackAt + 8);
        BitConverter.GetBytes(stackOnly ? Other + 0x100 : Maker + 0x2000).CopyTo(b, stackAt + 16);
        BitConverter.GetBytes(Maker + 0x3000).CopyTo(b, stackAt + 24);
        return b;
    }

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        try
        {
            var (r, why) = Parse(Sample());
            if (r == null) problems.Add($"a small dump didn't read: {why}");
            else
            {
                if (r.Code != 0x3B || r.Drivers.Count != 3 || r.Drivers[1].Name != "maker.sys") problems.Add("a small dump's stop code or driver list read wrong");
                var c = Candidates(r);
                if (c.FirstOrDefault(x => x.Name != "ntoskrnl.exe") is not ("maker.sys", "value")) problems.Add($"a 0x3B dump's likely driver read as {string.Join(", ", c)}");
            }
            if (LikelyName(Sample(0x133, stackOnly: true)) != "other.sys") problems.Add("a dump with only its stack to go on didn't name the first maker's driver there");
            if (LikelyName(Sample(0xC4, broken: "named.sys")) != "named.sys") problems.Add("the driver Windows named as broken wasn't taken first");
            var full = Sample();
            BitConverter.GetBytes(1u).CopyTo(full, DumpTypeAt);
            if (Parse(full).Read != null) problems.Add("a full memory dump was read as a small one");
            var mdmp = Sample();
            Encoding.ASCII.GetBytes("MDMP\0\0\0\0").CopyTo(mdmp, 0);
            if (Parse(mdmp).Read != null) problems.Add("an app's minidump was read as a kernel dump");
            var cut = Sample()[..(HeaderSize + 0x120)];
            if (Parse(cut).Read != null) problems.Add("a cut-off dump's driver list was read");
            if (Full(@"\SystemRoot\System32\drivers\x.sys") != Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), @"System32\drivers\x.sys")) problems.Add("a driver's ImagePath under \\SystemRoot didn't read");
            if (Full(@"\??\C:\Drivers\y.sys") != @"C:\Drivers\y.sys") problems.Add("a driver's ImagePath under \\??\\ didn't read");
            // The folder read, on dumps made here, names the likely driver and keeps the stop code.
            string dir = Path.Combine(Path.GetTempPath(), "rig-minidump-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            try
            {
                File.WriteAllBytes(Path.Combine(dir, "122126-10921-01.dmp"), Sample());
                File.WriteAllBytes(Path.Combine(dir, "122026-1-01.dmp"), new byte[100]);
                var all = ReadAll(dir);
                var rows = all["dumps"] as JsonArray;
                var one = rows?.OfType<JsonObject>().FirstOrDefault(o => o["file"]?.ToString() == "122126-10921-01.dmp");
                if (rows?.Count != 2 || one?["stopCode"]?.ToString() != "0x0000003B" || one["cause"]?["file"]?.ToString() != "maker.sys") problems.Add($"the Minidump folder read wrong: {all.ToJsonString()}");
                if (rows?.OfType<JsonObject>().FirstOrDefault(o => o["file"]?.ToString() == "122026-1-01.dmp")?["note"] == null) problems.Add("a dump Rig couldn't read didn't say so");
            }
            finally { try { Directory.Delete(dir, true); } catch { } }
        }
        catch (Exception e) { problems.Add($"minidump self-test hit a problem: {e.Message}"); }
        return problems;
    }

    /// For the self-test's report: every small dump on this PC (Minidump and live kernel reports) read as the app would.
    /// Not a check: a runner may have none. A dump of the right kind whose driver list doesn't read is reported.
    public static JsonObject OnThisPc(List<string> problems)
    {
        string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        var seen = new JsonArray();
        foreach (var dir in new[] { Path.Combine(windows, "Minidump"), Path.Combine(windows, "LiveKernelReports") })
        {
            try
            {
                if (!Directory.Exists(dir)) continue;
                foreach (var f in new DirectoryInfo(dir).EnumerateFiles("*.dmp", new System.IO.EnumerationOptions { RecurseSubdirectories = true, MaxRecursionDepth = 2, IgnoreInaccessible = true }).Take(10))
                {
                    if (f.Length > MaxBytes) { seen.Add(new JsonObject { ["file"] = f.Name, ["note"] = "too big" }); continue; }
                    var b = File.ReadAllBytes(f.FullName);
                    var (r, why) = Parse(b);
                    var o = new JsonObject { ["file"] = f.Name, ["type"] = U32(b, DumpTypeAt) };
                    if (r != null) { o["drivers"] = r.Drivers.Count; o["likely"] = LikelyName(b); if (!r.Drivers.Any(d => Core.Contains(d.Name))) problems.Add($"{f.Name}: Windows' kernel isn't in its driver list as read"); }
                    else o["note"] = why;
                    seen.Add(o);
                }
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        var answer = new JsonObject { ["dumps"] = seen };
        try { answer["live"] = LiveTriage(problems); } catch (Exception e) { answer["live"] = $"couldn't: {e.Message}"; }
        return answer;
    }

    // ----- A real small dump, made here without a crash -----

    [System.Runtime.InteropServices.DllImport("ntdll.dll")]
    static extern int NtSystemDebugControl(int command, IntPtr input, uint inputLength, IntPtr output, uint outputLength, out uint returned);
    [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenThread(uint access, bool inherit, uint threadId);
    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    static extern uint GetCurrentThreadId();
    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr h);

    /// For the self-test only: Windows' own triage dump of this thread (SysDbgGetTriageDump, the kind a small dump is),
    /// read with Parse, so the layout is checked against a dump Windows wrote and not only Rig's own sample. When Windows
    /// won't make one (no debug privilege, a newer Windows), that's reported, not a problem. One it made that Parse can't
    /// read, or whose drivers don't include Windows' kernel, is a problem.
    static JsonNode LiveTriage(List<string> problems)
    {
        const int SysDbgGetTriageDump = 29;
        try { System.Diagnostics.Process.EnterDebugMode(); } catch (Exception e) { return $"no debug privilege: {e.Message}"; }
        IntPtr thread = OpenThread(0x1FFFFF, false, GetCurrentThreadId());
        if (thread == IntPtr.Zero) return "couldn't open this thread";
        IntPtr handles = System.Runtime.InteropServices.Marshal.AllocHGlobal(8), input = System.Runtime.InteropServices.Marshal.AllocHGlobal(56), output = System.Runtime.InteropServices.Marshal.AllocHGlobal(4 << 20);
        try
        {
            System.Runtime.InteropServices.Marshal.WriteIntPtr(handles, thread);
            var bytes = new byte[56];
            BitConverter.GetBytes(0xE2u).CopyTo(bytes, 4); // a made-up stop code, as Windows' own live reports use
            BitConverter.GetBytes(1u).CopyTo(bytes, 44);    // one thread handle
            System.Runtime.InteropServices.Marshal.Copy(bytes, 0, input, 56);
            System.Runtime.InteropServices.Marshal.WriteIntPtr(input, 48, handles);
            int status = NtSystemDebugControl(SysDbgGetTriageDump, input, 56, output, 4u << 20, out uint got);
            if (status != 0 || got < HeaderSize) return $"Windows didn't make one (status 0x{status:X8}, {got} bytes)";
            var b = new byte[got];
            System.Runtime.InteropServices.Marshal.Copy(output, b, 0, (int)got);
            var o = new JsonObject { ["bytes"] = got, ["signature"] = Encoding.ASCII.GetString(b, 0, 8), ["type"] = U32(b, DumpTypeAt) };
            var (r, why) = Parse(b);
            if (r == null)
            {
                o["note"] = why;
                if (o["signature"]?.ToString() == "PAGEDU64" && U32(b, DumpTypeAt) == TriageDump) problems.Add($"Windows' own triage dump didn't read: {why}");
            }
            else
            {
                o["drivers"] = r.Drivers.Count;
                o["first"] = new JsonArray(r.Drivers.Take(4).Select(d => (JsonNode)d.Name).ToArray());
                o["likely"] = Candidates(r).FirstOrDefault().Name;
                if (!r.Drivers.Any(d => Core.Contains(d.Name))) problems.Add("Windows' own triage dump read, but its driver list has no kernel");
            }
            return o;
        }
        finally
        {
            System.Runtime.InteropServices.Marshal.FreeHGlobal(output);
            System.Runtime.InteropServices.Marshal.FreeHGlobal(input);
            System.Runtime.InteropServices.Marshal.FreeHGlobal(handles);
            CloseHandle(thread);
        }
    }
}
