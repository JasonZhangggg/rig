// Every process on the PC in one answer from Windows (NtQuerySystemInformation), and what never changes about each one.
//
// Windows' full table (class 148, admin rights) is what Task Manager itself reads: memory only that process uses, what
// Windows promised it, its threads and whether each one is held still, its handles, and what it really read from and wrote
// to drives. The plain table (class 5) has all of that but the drives, and the process list every Windows has
// (Toolhelp) is the last resort. The layouts are Windows' own for 64-bit, which Rig's helper always is; each figure is
// checked against Windows' documented calls in the self-test.

using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;

namespace Rig.Helper;

/// One process as read now. `Created` tells a reused process id apart. `DiskBytes` is what it moved to and from drives; when
/// `Drives` is false Windows only gave everything it read and wrote, network and pipes with it.
public sealed record Proc(int Pid, int Parent, string Exe, long Created, long CpuTicks, ulong DiskBytes, bool Drives, long MemBytes, int Session)
{
    public long CommitBytes { get; init; }
    public int Threads { get; init; }
    public int Handles { get; init; }
    /// Everything it read and wrote, network and pipes with it.
    public ulong AllBytes { get; init; }
    /// Every one of its threads is held still.
    public bool Suspended { get; init; }
    /// The account it runs as, when the table says.
    public string? Sid { get; init; }
}

/// What stays the same for as long as a process runs.
public sealed record ProcFacts(string? Path, string Name, string? Publisher, string? User, bool Admin, string? Kind);

/// What can change from one read to the next and isn't in the table.
public readonly record struct ProcNow(int? Priority, bool Eco);

static unsafe class ProcTable
{
    const int Full = 148, Plain = 5;
    const uint TooSmall = 0xC0000004;
    /// Of SYSTEM_PROCESS_INFORMATION, its threads, and what follows them in the full table.
    const int Header = 0x100, Thread = 0x50, LongThread = 0x88, SidOffset = 0x34, DiskCounters = 40;
    const int StateWaiting = 5, WaitSuspended = 5;
    static int size = 1 << 20;
    /// How long each thread is in the full table: the short form or the long one. Nothing Microsoft writes says which, so the
    /// first read finds out: each thread names its process. 0 until then.
    static int fullThread;
    /// Whether an account's place is counted from its process's entry or from what follows the threads, found the same way.
    static bool? sidFromEntry;

    /// Which of Windows' answers the last read came from, for the self-test: 148, 5 or 0 for Toolhelp.
    public static int From { get; private set; }

    public static List<Proc> Read()
    {
        foreach (int kind in new[] { Full, Plain })
            if (Table(kind) is { Count: > 0 } list) { From = kind; return list; }
        From = 0;
        return Toolhelp();
    }

    static List<Proc>? Table(int kind)
    {
        for (int tries = 0; tries < 6; tries++)
        {
            void* buffer = NativeMemory.Alloc((nuint)size);
            try
            {
                uint status = NtQuerySystemInformation(kind, buffer, (uint)size, out uint needed);
                // The table grows while it's asked for, so there's room to spare.
                if (status == TooSmall) { size = (int)Math.Min(1 << 28, Math.Max(size * 2L, needed + (1L << 17))); continue; }
                return status == 0 ? Parse((byte*)buffer, (int)Math.Min((uint)size, needed == 0 ? (uint)size : needed), kind == Full) : null;
            }
            finally { NativeMemory.Free(buffer); }
        }
        return null;
    }

    static List<Proc> Parse(byte* at, int length, bool full)
    {
        var list = new List<Proc>(300);
        bool counted = false;
        byte* end = at + length;
        if (full && fullThread == 0)
        {
            fullThread = Threads(at, end, LongThread) >= Threads(at, end, Thread) ? LongThread : Thread;
            sidFromEntry = Accounts(at, end, true) >= Accounts(at, end, false);
        }
        while (at + Header <= end)
        {
            uint next = *(uint*)at;
            byte* stop = next == 0 ? end : at + next;
            if (stop > end || next != 0 && next < Header) break;
            int pid = (int)*(long*)(at + 0x50), threads = *(int*)(at + 4), thread = full ? fullThread : Thread;
            if (pid != 0)
            {
                byte* t = at + Header, after = t + (long)threads * thread;
                bool still = threads > 0 && after <= stop;
                for (int i = 0; still && i < threads; i++) still = *(int*)(t + i * thread + 0x44) == StateWaiting && *(int*)(t + i * thread + 0x48) == WaitSuspended;
                bool drives = full && threads >= 0 && after + DiskCounters <= stop;
                ulong all = *(ulong*)(at + 0xE8) + *(ulong*)(at + 0xF0), disk = drives ? *(ulong*)after + *(ulong*)(after + 8) : all;
                counted |= drives && disk > 0;
                ushort nameBytes = *(ushort*)(at + 0x38);
                char* name = *(char**)(at + 0x40);
                string exe = name != null && nameBytes > 0 && (byte*)name >= at && (byte*)name + nameBytes <= end ? new string(name, 0, nameBytes / 2) : pid == 4 ? "System" : $"Process {pid}";
                // The full table names some by their whole path.
                exe = exe[(exe.LastIndexOf('\\') + 1)..];
                list.Add(new Proc(pid, (int)*(long*)(at + 0x58), exe, *(long*)(at + 0x20), *(long*)(at + 0x28) + *(long*)(at + 0x30), disk, drives, *(long*)(at + 0x08), *(int*)(at + 0x64))
                {
                    CommitBytes = *(long*)(at + 0xC8), Threads = threads, Handles = *(int*)(at + 0x60), Suspended = still, AllBytes = all, Sid = drives ? SidAt(sidFromEntry == true ? at : after, after, stop) : null,
                });
            }
            if (next == 0) break;
            at = stop;
        }
        // Windows Server doesn't count what goes to drives unless it's told to, and then every one of these is 0.
        return counted ? list : list.Select(p => p with { DiskBytes = p.AllBytes, Drives = false }).ToList();
    }

    /// Goes over the table's entries: where each starts, and where it stops.
    static int Count(byte* at, byte* end, delegate*<byte*, byte*, int, bool> fits, int with)
    {
        int n = 0;
        while (at + Header <= end)
        {
            uint next = *(uint*)at;
            byte* stop = next == 0 ? end : at + next;
            if (stop > end || next != 0 && next < Header) break;
            if (fits(at, stop, with)) n++;
            if (next == 0) break;
            at = stop;
        }
        return n;
    }

    /// How many processes' second thread names that process, with threads this long.
    static int Threads(byte* at, byte* end, int thread)
    {
        static bool Fits(byte* e, byte* stop, int thread) => *(uint*)(e + 4) > 1 && e + Header + 2 * thread <= stop && *(long*)(e + Header + thread + 0x28) == *(long*)(e + 0x50) && *(long*)(e + 0x50) != 0;
        return Count(at, end, &Fits, thread);
    }

    /// How many processes have a whole account, counted from the entry (1) or from what follows its threads (0).
    static int Accounts(byte* at, byte* end, bool fromEntry)
    {
        static bool Fits(byte* e, byte* stop, int from) => e + Header + (long)*(uint*)(e + 4) * fullThread is var after && SidAt(from == 1 ? e : after, after, stop) != null;
        return Count(at, end, &Fits, fromEntry ? 1 : 0);
    }

    /// The account in the full table: an offset from `start`. Taken only when what's there is a whole SID.
    static string? SidAt(byte* start, byte* extension, byte* stop)
    {
        if (extension + SidOffset + 4 > stop) return null;
        uint offset = *(uint*)(extension + SidOffset);
        byte* sid = start + offset;
        if (offset < SidOffset + 4 || offset > stop - start || sid + 8 > stop || sid[0] != 1 || sid[1] is 0 or > 15 || sid + 8 + sid[1] * 4 > stop) return null;
        try { return new SecurityIdentifier((IntPtr)sid).Value; } catch (ArgumentException) { return null; }
    }

    /// The list every Windows gives anyone, with what each process lets itself be asked.
    static List<Proc> Toolhelp()
    {
        var list = new List<Proc>(256);
        IntPtr snap = CreateToolhelp32Snapshot(2, 0);
        if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return list;
        try
        {
            var e = new PROCESSENTRY32W { dwSize = (uint)Marshal.SizeOf<PROCESSENTRY32W>() };
            if (!Process32FirstW(snap, ref e)) return list;
            do
            {
                int pid = (int)e.th32ProcessID;
                if (pid == 0) continue;
                long created = 0, cpu = 0, mem = 0, commit = 0;
                ulong io = 0;
                uint handles = 0;
                ProcessIdToSessionId(e.th32ProcessID, out uint session);
                IntPtr h = OpenProcess(QueryLimited, false, pid);
                if (h != IntPtr.Zero)
                {
                    try
                    {
                        if (GetProcessTimes(h, out long c, out _, out long k, out long u)) { created = c; cpu = k + u; }
                        if (GetProcessIoCounters(h, out IO_COUNTERS ioc)) io = ioc.ReadTransferCount + ioc.WriteTransferCount;
                        var pmc = new PROCESS_MEMORY_COUNTERS { cb = (uint)Marshal.SizeOf<PROCESS_MEMORY_COUNTERS>() };
                        if (K32GetProcessMemoryInfo(h, ref pmc, pmc.cb)) { mem = (long)pmc.WorkingSetSize; commit = (long)pmc.PagefileUsage; }
                        GetProcessHandleCount(h, out handles);
                    }
                    finally { CloseHandle(h); }
                }
                list.Add(new Proc(pid, (int)e.th32ParentProcessID, e.szExeFile, created, cpu, io, false, mem, (int)session) { CommitBytes = commit, Threads = (int)e.cntThreads, Handles = (int)handles });
            } while (Process32NextW(snap, ref e));
        }
        finally { CloseHandle(snap); }
        return list;
    }

    // ----- What each process is -----

    const uint QueryLimited = 0x1000;
    static readonly Dictionary<(int, long), ProcFacts> known = [];
    static readonly Dictionary<string, string?> accounts = new(StringComparer.Ordinal);
    static readonly Dictionary<string, (string? Description, string? Company)> files = new(StringComparer.OrdinalIgnoreCase);

    /// What each of these processes is, and its priority and efficiency mode now, by process id. What's known of processes
    /// that are gone is let go of.
    public static Dictionary<int, (ProcFacts Is, ProcNow Now)> About(List<Proc> list)
    {
        var all = new Dictionary<int, (ProcFacts, ProcNow)>(list.Count);
        foreach (var p in list)
        {
            IntPtr h = OpenProcess(QueryLimited, false, p.Pid);
            try
            {
                if (!known.TryGetValue((p.Pid, p.Created), out var facts)) known[(p.Pid, p.Created)] = facts = FactsOf(p, h);
                uint cls = h != IntPtr.Zero ? GetPriorityClass(h) : 0;
                all[p.Pid] = (facts, new ProcNow(cls != 0 ? (int)cls : null, h != IntPtr.Zero && Eco(h) == true));
            }
            finally { if (h != IntPtr.Zero) CloseHandle(h); }
        }
        if (known.Count > list.Count + 200)
        {
            var here = list.Select(p => (p.Pid, p.Created)).ToHashSet();
            foreach (var gone in known.Keys.Where(k => !here.Contains(k)).ToList()) known.Remove(gone);
        }
        return all;
    }

    static ProcFacts FactsOf(Proc p, IntPtr h)
    {
        string? path = null, sid = p.Sid;
        bool admin = false;
        if (h != IntPtr.Zero)
        {
            var sb = new StringBuilder(1024);
            int length = sb.Capacity;
            if (QueryFullProcessImageNameW(h, 0, sb, ref length) && length > 0) path = sb.ToString();
            if (OpenProcessToken(h, 0x8, out IntPtr token))
            {
                try
                {
                    admin = GetTokenInformation(token, 20, out int elevated, 4, out _) && elevated != 0;
                    if (sid == null) using (var id = new WindowsIdentity(token)) sid = id.User?.Value;
                }
                catch (Exception e) when (e is ArgumentException or System.Security.SecurityException) { }
                finally { CloseHandle(token); }
            }
        }
        // Windows' own four that are no program have only their names.
        var (description, company) = path != null && Path.IsPathFullyQualified(path) ? File(path) : (null, null);
        string fallback = p.Exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? p.Exe[..^4] : p.Exe;
        return new ProcFacts(path, description ?? fallback, company, sid != null ? Account(sid) : null, admin, h != IntPtr.Zero ? KindOf(h) : null);
    }

    /// A program file's own words for what it is and who made it.
    public static (string? Description, string? Company) File(string path)
    {
        lock (files) if (files.TryGetValue(path, out var was)) return was;
        string? description = null, company = null;
        try
        {
            var v = FileVersionInfo.GetVersionInfo(path);
            if (v.FileDescription?.Trim() is { Length: > 0 and <= 80 } d && !d.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) description = d;
            if (v.CompanyName?.Trim() is { Length: > 0 and <= 80 } c) company = c;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException) { }
        lock (files)
        {
            if (files.Count > 1000) files.Clear();
            return files[path] = (description, company);
        }
    }

    /// An account's name without the PC's or domain's in front: "SYSTEM". Asked once for each, since a domain can be slow to answer.
    static string? Account(string sid)
    {
        if (accounts.TryGetValue(sid, out var was)) return was;
        string? name = null;
        try { name = new SecurityIdentifier(sid).Translate(typeof(NTAccount)).Value is { } full ? full[(full.LastIndexOf('\\') + 1)..] : null; }
        catch (Exception e) when (e is IdentityNotMappedException or SystemException) { }
        return accounts[sid] = name;
    }

    const ushort X86 = 0x014C, Arm = 0x01C4, Arm64 = 0xAA64, Amd64 = 0x8664;

    static string? KindOf(IntPtr h)
    {
        if (!IsWow64Process2(h, out ushort runs, out ushort pc)) return null;
        if (runs is X86 or Arm) return "32-bit";
        // On an Arm PC only Windows 11 says which 64-bit programs are Arm's own.
        if (pc == Arm64) return GetProcessInformation(h, ProcessMachineTypeInfo, out Machine m, Marshal.SizeOf<Machine>()) ? m.Runs == Arm64 ? "Arm64" : "64-bit" : null;
        return "64-bit";
    }

    /// Whether Windows holds its speed down for it (efficiency mode). Null when Windows won't say.
    public static bool? Eco(IntPtr h)
    {
        return ThrottlingOf(h) is { } t ? (t.Control & t.State & ExecutionSpeed) != 0 : null;
    }

    public static Throttling? ThrottlingOf(IntPtr h)
    {
        var t = new Throttling { Version = 1 };
        return GetProcessInformation(h, ProcessPowerThrottling, ref t, Marshal.SizeOf<Throttling>()) ? t : null;
    }

    /// PROCESS_POWER_THROTTLING_STATE. `Control` picks what's set, and `State` is on or off for each.
    [StructLayout(LayoutKind.Sequential)] public struct Throttling { public uint Version, Control, State; }
    /// PROCESS_MACHINE_INFORMATION.
    [StructLayout(LayoutKind.Sequential)] struct Machine { public ushort Runs, Reserved; public uint Attributes; }
    public const int ProcessPowerThrottling = 4;
    const int ProcessMachineTypeInfo = 9;
    public const uint ExecutionSpeed = 1;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct PROCESSENTRY32W
    {
        public uint dwSize, cntUsage, th32ProcessID;
        public IntPtr th32DefaultHeapID;
        public uint th32ModuleID, cntThreads, th32ParentProcessID;
        public int pcPriClassBase;
        public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
    }
    [StructLayout(LayoutKind.Sequential)] struct IO_COUNTERS { public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount, OtherTransferCount; }
    [StructLayout(LayoutKind.Sequential)] struct PROCESS_MEMORY_COUNTERS { public uint cb, PageFaultCount; public UIntPtr PeakWorkingSetSize, WorkingSetSize, QuotaPeakPagedPoolUsage, QuotaPagedPoolUsage, QuotaPeakNonPagedPoolUsage, QuotaNonPagedPoolUsage, PagefileUsage, PeakPagefileUsage; }

    [DllImport("ntdll.dll")] static extern uint NtQuerySystemInformation(int kind, void* buffer, uint length, out uint needed);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool Process32FirstW(IntPtr snap, ref PROCESSENTRY32W e);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool Process32NextW(IntPtr snap, ref PROCESSENTRY32W e);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessTimes(IntPtr h, out long created, out long exited, out long kernel, out long user);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessIoCounters(IntPtr h, out IO_COUNTERS io);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessHandleCount(IntPtr h, out uint count);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool K32GetProcessMemoryInfo(IntPtr h, ref PROCESS_MEMORY_COUNTERS c, uint cb);
    [DllImport("kernel32.dll", SetLastError = true)] static extern uint GetPriorityClass(IntPtr h);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool ProcessIdToSessionId(uint pid, out uint session);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool QueryFullProcessImageNameW(IntPtr h, uint flags, StringBuilder name, ref int size);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool IsWow64Process2(IntPtr h, out ushort runs, out ushort pc);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessInformation(IntPtr h, int kind, ref Throttling info, int size);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessInformation(IntPtr h, int kind, out Machine info, int size);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr h, uint access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool GetTokenInformation(IntPtr token, int kind, out int value, int size, out int returned);

    /// This helper's own entry in the full table, for the self-test's record when it can't be made out: where its account is,
    /// and the bytes that follow its threads.
    static string Looked()
    {
        void* buffer = NativeMemory.Alloc((nuint)size);
        try
        {
            if (NtQuerySystemInformation(Full, buffer, (uint)size, out uint needed) != 0) return "not read again";
            byte* at = (byte*)buffer, end = at + needed;
            for (; at + Header <= end; at += *(uint*)at)
            {
                if (*(long*)(at + 0x50) == Environment.ProcessId)
                {
                    int length = (int)(*(uint*)at == 0 ? end - at : *(uint*)at), after = Header + *(int*)(at + 4) * fullThread;
                    var me = new SecurityIdentifier(Person.Mine());
                    var sid = new byte[me.BinaryLength];
                    me.GetBinaryForm(sid, 0);
                    var entry = new ReadOnlySpan<byte>(at, length);
                    return $"{length} bytes, {*(int*)(at + 4)} threads to {after}, account at {entry.IndexOf(sid)}, then {Convert.ToHexString(entry[Math.Min(after, length)..Math.Min(after + 0x50, length)])}, name at {*(long*)(at + 0x40) - (long)at}";
                }
                if (*(uint*)at == 0) break;
            }
            return "this helper isn't in it";
        }
        finally { NativeMemory.Free(buffer); }
    }

    /// For --selftest: the table's figures for this helper against Windows' documented calls for the same.
    public static IEnumerable<string> SelfChecks()
    {
        // Something to move to a drive, past Windows' own cache.
        string file = Path.Combine(Path.GetTempPath(), $"rig-selftest-{Guid.NewGuid():N}.bin");
        var before = Read().FirstOrDefault(p => p.Pid == Environment.ProcessId);
        try
        {
            using (var f = new FileStream(file, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 20, FileOptions.WriteThrough | FileOptions.DeleteOnClose))
                f.Write(new byte[8 << 20]);
        }
        catch (IOException) { }
        var list = Read();
        using var me = Process.GetCurrentProcess();
        var mine = list.FirstOrDefault(p => p.Pid == me.Id);
        if (before == null || mine == null) { yield return "Windows' process table doesn't hold this helper"; yield break; }
        Running.Note["table"] = $"{From}, threads of {fullThread} bytes, accounts from the {(sidFromEntry == true ? "entry" : "end of the threads")}, {list.Count(p => p.Sid != null)} of {list.Count} with one, drives {(mine.Drives ? "counted" : "not counted")}";
        if (From == Full && list.Count(p => p.Sid != null) < list.Count / 2) Running.Note["tableEntry"] = Looked();
        if (Native.IsAdmin() && From != Full) yield return $"Windows' full process table couldn't be read with admin rights (it came from {From})";
        if (!mine.Exe.Equals(Path.GetFileName(Environment.ProcessPath), StringComparison.OrdinalIgnoreCase)) yield return $"the process table calls this helper {mine.Exe}";
        if (Math.Abs(mine.Created - me.StartTime.ToFileTimeUtc()) > 10_000) yield return "the process table has this helper starting at another time";
        if (Math.Abs(mine.CpuTicks - me.TotalProcessorTime.Ticks) > 20_000_000) yield return $"the process table gives this helper {mine.CpuTicks / 1e7:0.0} s of processor time, not {me.TotalProcessorTime.TotalSeconds:0.0}";
        if (mine.MemBytes <= 0 || mine.MemBytes > me.WorkingSet64 + (32 << 20)) yield return $"the process table gives this helper {mine.MemBytes >> 20} MB of its own, of {me.WorkingSet64 >> 20} MB in all";
        if (Math.Abs(mine.CommitBytes - me.PrivateMemorySize64) > 64 << 20) yield return $"the process table gives this helper {mine.CommitBytes >> 20} MB promised, not {me.PrivateMemorySize64 >> 20}";
        if (Math.Abs(mine.Threads - me.Threads.Count) > 15 || Math.Abs(mine.Handles - me.HandleCount) > 400) yield return $"the process table gives this helper {mine.Threads} threads and {mine.Handles} handles, not {me.Threads.Count} and {me.HandleCount}";
        if (mine.Session != me.SessionId || mine.Suspended) yield return "the process table has this helper in another session, or held still";
        if (mine.Drives && mine.DiskBytes - before.DiskBytes is < 8 << 20 or > 200 << 20) yield return $"the process table says this helper moved {(mine.DiskBytes - before.DiskBytes) >> 20} MB to drives when it wrote 8";
        if (mine.AllBytes - before.AllBytes is < 8 << 20 or > 200 << 20) yield return $"the process table says this helper read and wrote {(mine.AllBytes - before.AllBytes) >> 20} MB when it wrote 8";
        if (mine.Sid != null && mine.Sid != Person.Mine()) yield return "the process table gives this helper another account";
        if (From == Full && mine.Sid == null) yield return "the process table has no account for this helper";
        // The list anyone gets has the same programs under the same ids.
        var plain = Toolhelp().ToDictionary(p => p.Pid);
        var off = list.Where(p => plain.TryGetValue(p.Pid, out var q) && !q.Exe.Equals(p.Exe, StringComparison.OrdinalIgnoreCase) && q.Exe != "[System Process]").Select(p => $"{p.Exe}/{plain[p.Pid].Exe}").ToList();
        if (off.Count > 0) yield return $"the process table names programs differently: {string.Join(", ", off.Take(5))}";
        if (plain.Count(p => list.Any(q => q.Pid == p.Key)) < plain.Count * 0.8) yield return "the process table misses programs";
        var is1 = About(list)[me.Id];
        if (is1.Is.Path?.Equals(Environment.ProcessPath, StringComparison.OrdinalIgnoreCase) != true || is1.Is.Admin != Native.IsAdmin() || is1.Is.Kind != "64-bit" || is1.Is.User?.Equals(Environment.UserName, StringComparison.OrdinalIgnoreCase) != true)
            yield return $"this helper reads as {(is1.Is.Admin ? "admin" : "not admin")}, {is1.Is.Kind}, with {(is1.Is.User == null ? "no" : "a")} user";
        if (is1.Now.Priority == null || Eco(Process.GetCurrentProcess().Handle) == null) yield return "a process's priority or efficiency mode can't be read";
    }
}
