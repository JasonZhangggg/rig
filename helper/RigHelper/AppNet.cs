// What each app moves over the network right now. Windows keeps no running count of it, so, like Task Manager, this listens
// to the network events Windows' own kernel writes (Microsoft-Windows-Kernel-Network, through Event Tracing for Windows):
// each says which process sent or got how many bytes. Never what was in them, and nothing is kept: an event's bytes are
// added to its process's count and the event is gone.
//
// Listening starts with the first read of the running apps and stops when nobody has read for half a minute, and at exit.
// A session outlives a program that was killed, so one left over under this name is ended before a new one starts. Needs
// admin rights; without them the apps have no network figure.

using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Rig.Helper;

static unsafe class AppNet
{
    const string Session = "Rig-AppNetwork";
    static readonly Guid Provider = new("7DD42A49-5329-4832-8DFD-43D979153A88");
    static readonly TimeSpan Unread = TimeSpan.FromSeconds(30), Again = TimeSpan.FromSeconds(60);

    static readonly object gate = new();
    /// What each process moved since the last read. Its own lock, so stopping never waits on an event being counted.
    static readonly Dictionary<int, long> bytes = [];
    static Dictionary<int, double>? latest;
    static ulong session, trace;
    static long since, read, failed;
    static readonly IntPtr name = Marshal.StringToHGlobalUni(Session);
    static Timer? idle;
    static bool atExit;

    /// Why it couldn't start, for the self-test.
    public static string? Problem { get; private set; }

    /// What each process moved each second since the last call, both ways together, in KB/s: a process that isn't in it
    /// moved nothing. Null while there's nothing to say yet, and where Windows doesn't let Rig listen.
    public static Dictionary<int, double>? Read()
    {
        lock (gate)
        {
            long now = read = Stopwatch.GetTimestamp();
            if (session == 0)
            {
                if (failed != 0 && Stopwatch.GetElapsedTime(failed) < Again) return null;
                if (!Start()) { Stop(); failed = now; }
                return null;
            }
            double secs = Stopwatch.GetElapsedTime(since, now).TotalSeconds;
            // Windows hands events over once a second.
            if (secs < 1) return latest;
            since = now;
            lock (bytes)
            {
                latest = bytes.ToDictionary(b => b.Key, b => Math.Round(b.Value / 1024.0 / secs, 1));
                bytes.Clear();
            }
            return latest;
        }
    }

    static bool Start()
    {
        if (!Native.IsAdmin()) { Problem = "no admin rights"; return false; }
        uint got = Begin();
        if (got == AlreadyExists) { Control(EndSession); got = Begin(); }
        if (got != 0) { Problem = $"the session didn't start ({got})"; return false; }
        var provider = Provider;
        got = EnableTraceEx2(session, ref provider, 1, Informational, Ipv4 | Ipv6, 0, 0, IntPtr.Zero);
        if (got != 0) { Problem = $"the events didn't start ({got})"; return false; }
        var log = new LogFile { LoggerName = name, Mode = RealTime | EventRecords, OnEvent = &OnEvent };
        trace = OpenTraceW(ref log);
        if (trace == ulong.MaxValue) { trace = 0; Problem = $"the events can't be read ({Marshal.GetLastWin32Error()})"; return false; }
        ulong mine = trace;
        new Thread(() => { ulong one = mine; ProcessTrace(&one, 1, null, null); Ended(mine); }) { IsBackground = true, Name = "apps' network" }.Start();
        since = Stopwatch.GetTimestamp();
        idle ??= new Timer(_ => { lock (gate) if (session != 0 && Stopwatch.GetElapsedTime(read) > Unread) Stop(); }, null, 5000, 5000);
        if (!atExit) { atExit = true; AppDomain.CurrentDomain.ProcessExit += (_, _) => { lock (gate) Stop(); }; }
        Problem = null;
        return true;
    }

    /// Someone else ended the session: it's started anew in a while.
    static void Ended(ulong mine) { lock (gate) if (trace == mine && session != 0) { Stop(); failed = Stopwatch.GetTimestamp(); } }

    /// Ends the session and lets go of it.
    public static void Stop()
    {
        lock (gate)
        {
            if (session != 0) Control(EndSession);
            if (trace != 0) CloseTrace(trace);
            session = trace = 0;
            latest = null;
            lock (bytes) bytes.Clear();
            idle?.Dispose();
            idle = null;
        }
    }

    public static bool Listening { get { lock (gate) return session != 0; } }

    // ----- One event -----

    [UnmanagedCallersOnly(CallConvs = [typeof(System.Runtime.CompilerServices.CallConvStdcall)])]
    static void OnEvent(byte* record)
    {
        // EVENT_RECORD: the event's number at 40, its data's length at 86 and the data at 96.
        if (Of(*(ushort*)(record + 40), *(byte**)(record + 96), *(ushort*)(record + 86)) is not (int pid, uint size)) return;
        lock (bytes) bytes[pid] = bytes.GetValueOrDefault(pid) + size;
    }

    /// The process and size in a "sent" or "received" event, or null for any other, and for what stays on this PC.
    static (int Pid, uint Size)? Of(ushort id, byte* data, int length)
    {
        // TCP sent and received over IPv4 and IPv6, then the same for UDP. Each begins with the process, the size, and the
        // two addresses.
        int address = id switch { 10 or 11 or 42 or 43 => 4, 26 or 27 or 58 or 59 => 16, _ => 0 };
        if (address == 0 || data == null || length < 8 + 2 * address) return null;
        var to = new ReadOnlySpan<byte>(data + 8, address);
        var from = new ReadOnlySpan<byte>(data + 8 + address, address);
        if (to.SequenceEqual(from) || Loopback(to) || Loopback(from)) return null;
        return (*(int*)data, *(uint*)(data + 4));
    }

    static bool Loopback(ReadOnlySpan<byte> ip) => ip.Length == 4 ? ip[0] == 127 : ip[15] == 1 && ip[..15].IndexOfAnyExcept((byte)0) < 0;

    // ----- Windows' event tracing -----

    const uint AlreadyExists = 183, EndSession = 1, RealTime = 0x100, EventRecords = 0x10000000;
    const byte Informational = 4;
    const ulong Ipv4 = 0x10, Ipv6 = 0x20;
    /// EVENT_TRACE_PROPERTIES is 120 bytes on 64-bit Windows, with room for the session's name after it.
    const int Fixed = 120, Whole = Fixed + 256;

    static uint Begin()
    {
        byte* p = stackalloc byte[Whole];
        Properties(p);
        return StartTraceW(out session, Session, p);
    }

    static void Control(uint what)
    {
        byte* p = stackalloc byte[Whole];
        Properties(p);
        ControlTraceW(0, Session, p, what);
    }

    static void Properties(byte* p)
    {
        new Span<byte>(p, Whole).Clear();
        *(uint*)p = Whole;                 // Wnode.BufferSize
        *(uint*)(p + 40) = 1;              // Wnode.ClientContext: the performance clock
        *(uint*)(p + 44) = 0x20000;        // Wnode.Flags: WNODE_FLAG_TRACED_GUID
        *(uint*)(p + 48) = 64;             // BufferSize, KB
        *(uint*)(p + 52) = 8;              // MinimumBuffers
        *(uint*)(p + 56) = 64;             // MaximumBuffers: 4 MB at the very most
        *(uint*)(p + 64) = RealTime;       // LogFileMode
        *(uint*)(p + 68) = 1;              // FlushTimer, seconds
        *(uint*)(p + 116) = Fixed;         // LoggerNameOffset
    }

    /// EVENT_TRACE_LOGFILEW on 64-bit Windows: 448 bytes, of which Rig sets these.
    [StructLayout(LayoutKind.Explicit, Size = 448)]
    struct LogFile
    {
        [FieldOffset(8)] public IntPtr LoggerName;
        [FieldOffset(28)] public uint Mode;
        [FieldOffset(424)] public delegate* unmanaged[Stdcall]<byte*, void> OnEvent;
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern uint StartTraceW(out ulong session, string name, byte* properties);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern uint ControlTraceW(ulong session, string name, byte* properties, uint what);
    [DllImport("advapi32.dll")] static extern uint EnableTraceEx2(ulong session, ref Guid provider, uint control, byte level, ulong any, ulong all, uint timeout, IntPtr parameters);
    [DllImport("advapi32.dll", SetLastError = true)] static extern ulong OpenTraceW(ref LogFile log);
    [DllImport("advapi32.dll")] static extern uint ProcessTrace(ulong* traces, uint count, long* from, long* to);
    [DllImport("advapi32.dll")] static extern uint CloseTrace(ulong trace);

    /// For --selftest: what an event says, and then, as administrator, bytes this helper really sends count as its own, a
    /// session left behind under this name is taken over, and none is left at the end.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        byte[] sent = [0xD2, 4, 0, 0, 0, 5, 0, 0, 1, 1, 1, 1, 192, 168, 1, 5, 0, 80, 200, 0], here = [0xD2, 4, 0, 0, 0, 5, 0, 0, 127, 0, 0, 1, 127, 0, 0, 1, 0, 80, 200, 0];
        fixed (byte* s = sent, h = here)
        {
            if (Of(10, s, sent.Length) is not (1234, 1280)) problems.Add("an app's network event reads wrong");
            if (Of(12, s, sent.Length) != null || Of(26, s, sent.Length) != null || Of(10, s, 8) != null || Of(10, h, here.Length) != null) problems.Add("an app's network counts what isn't network traffic");
        }
        if (sizeof(LogFile) != 448) problems.Add($"the event log's layout is {sizeof(LogFile)} bytes, not 448");
        Stop();
        failed = 0;
        // As a helper that was killed leaves it.
        bool left = Native.IsAdmin() && Begin() == 0;
        session = 0;
        Read();
        if (!Listening)
        {
            Running.Note["network"] = $"apps' network can't be read: {Problem}";
            if (Native.IsAdmin()) problems.Add($"apps' network can't be read with admin rights: {Problem}");
            return problems;
        }
        try
        {
            // To an address set aside for examples (TEST-NET-1), which goes out to the network and is nobody's.
            double got = 0;
            var asked = Stopwatch.StartNew();
            Thread.Sleep(1200);
            Read();
            using (var udp = new System.Net.Sockets.UdpClient())
                for (int i = 0; i < 300; i++) udp.Send(new byte[1000], 1000, "192.0.2.1", 9);
            for (int i = 0; i < 6 && got < 200; i++) { Thread.Sleep(1100); got += (Read()?.GetValueOrDefault(Environment.ProcessId) ?? 0) * 1.1; }
            Running.Note["network"] = $"{got:0} KB counted of 293 sent{(left ? ", after taking over a session left behind" : "")}";
            if (got is < 200 or > 2000) problems.Add($"apps' network counted {got:0} KB when this helper sent 293");
        }
        catch (System.Net.Sockets.SocketException e) { Running.Note["network"] = $"nothing could be sent: {e.Message}"; }
        Stop();
        if (Listening) problems.Add("apps' network is still listening after it was stopped");
        byte* p = stackalloc byte[Whole];
        Properties(p);
        if (ControlTraceW(0, Session, p, 0) == 0) problems.Add("apps' network left its session running");
        return problems;
    }
}
