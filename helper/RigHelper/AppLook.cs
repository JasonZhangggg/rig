// One process looked at closely, and who is signed in (AppLook and PcUser in packages/core/src/appMore.ts). Read when its
// details open, never with the list: how it was started, what its file says and who signed it, which process started it,
// what it talks to over the network, the services it runs and the cores it may use. Only reads, and what Windows won't say
// is left out. A command line can hold private words, so it goes to the person's own screen and nowhere else.

using System.Diagnostics;
using System.Net;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;

namespace Rig.Helper;

public static class AppLook
{
    /// Everything about one process, or a line that says it's gone.
    public static JsonObject Read(int pid)
    {
        var all = ProcTable.Read();
        var me = all.FirstOrDefault(p => p.Pid == pid) ?? throw new RigException("It isn't running anymore.");
        var facts = ProcTable.About([me])[pid].Is;
        var look = new JsonObject { ["pid"] = pid };
        void Set(string key, string? value) { if (!string.IsNullOrWhiteSpace(value)) look[key] = value.Trim(); }
        IntPtr h = OpenProcess(0x1000, false, pid);
        if (h != IntPtr.Zero)
        {
            try
            {
                Set("command", CommandLine(h));
                if (GetProcessAffinityMask(h, out nuint mine, out nuint pc) && pc != 0)
                {
                    // A program on more than one group of 64 cores has no one answer.
                    if (mine != 0) look["cores"] = new JsonArray(Enumerable.Range(0, 64).Where(i => ((ulong)mine >> i & 1) != 0).Select(i => (JsonNode)i).ToArray());
                    look["allCores"] = System.Numerics.BitOperations.PopCount((ulong)pc);
                }
            }
            finally { CloseHandle(h); }
        }
        Set("path", facts.Path);
        if (facts.Path != null && File.Exists(facts.Path))
        {
            try
            {
                var v = FileVersionInfo.GetVersionInfo(facts.Path);
                Set("product", v.ProductName);
                Set("version", v.FileMajorPart + v.FileMinorPart + v.FileBuildPart + v.FilePrivatePart > 0 ? $"{v.FileMajorPart}.{v.FileMinorPart}.{v.FileBuildPart}.{v.FilePrivatePart}" : v.FileVersion);
                Set("copyright", v.LegalCopyright);
            }
            catch (IOException) { }
            var (signer, trusted) = Signature.Look(facts.Path);
            // Written even when there's none: that nobody signed it is an answer.
            look["signer"] = signer;
            if (signer != null) look["trusted"] = trusted;
        }
        // A process id is used again, so a "parent" that started later is another program.
        if (all.FirstOrDefault(p => p.Pid == me.Parent && p.Created <= me.Created) is { } parent) look["parent"] = new JsonObject { ["pid"] = parent.Pid, ["exe"] = parent.Exe };
        look["connections"] = new JsonArray(Connections(pid).Select(c => Json.From(c)).ToArray());
        look["services"] = new JsonArray(AppServices.ByProcess()[pid].Select(s => (JsonNode)new JsonObject { ["name"] = s.Name, ["title"] = s.Title }).ToArray());
        return look;
    }

    /// Everything after the program's name too, as it was started. UNICODE_STRING, then its text.
    static string? CommandLine(IntPtr h)
    {
        NtQueryInformationProcess(h, 60, IntPtr.Zero, 0, out int size);
        if (size is <= 16 or > 1 << 17) return null;
        IntPtr b = Marshal.AllocHGlobal(size);
        try
        {
            if (NtQueryInformationProcess(h, 60, b, size, out _) != 0) return null;
            int bytes = (ushort)Marshal.ReadInt16(b);
            IntPtr text = Marshal.ReadIntPtr(b, 8);
            return text != IntPtr.Zero && bytes > 0 ? Marshal.PtrToStringUni(text, bytes / 2) : null;
        }
        finally { Marshal.FreeHGlobal(b); }
    }

    // ----- What it talks to -----

    public sealed record Connection(string Proto, string Local, string? Remote, string? State);
    const int MaxConnections = 200;

    static List<Connection> Connections(int pid)
    {
        var list = new List<Connection>();
        const int v4 = 2, v6 = 23;
        // MIB_TCPROW_OWNER_PID, MIB_TCP6ROW_OWNER_PID, MIB_UDPROW_OWNER_PID and MIB_UDP6ROW_OWNER_PID, each after a count.
        Rows(24, (IntPtr b, ref int n) => GetExtendedTcpTable(b, ref n, false, v4, 5, 0), r => { if (I(r, 20) == pid) list.Add(Tcp(Ip(r, 4, 4), Port(r, 8), Ip(r, 12, 4), Port(r, 16), I(r, 0))); });
        Rows(56, (IntPtr b, ref int n) => GetExtendedTcpTable(b, ref n, false, v6, 5, 0), r => { if (I(r, 52) == pid) list.Add(Tcp(Ip(r, 0, 16), Port(r, 20), Ip(r, 24, 16), Port(r, 44), I(r, 48))); });
        Rows(12, (IntPtr b, ref int n) => GetExtendedUdpTable(b, ref n, false, v4, 1, 0), r => { if (I(r, 8) == pid) list.Add(new("UDP", new IPEndPoint(Ip(r, 0, 4), Port(r, 4)).ToString(), null, null)); });
        Rows(28, (IntPtr b, ref int n) => GetExtendedUdpTable(b, ref n, false, v6, 1, 0), r => { if (I(r, 24) == pid) list.Add(new("UDP", new IPEndPoint(Ip(r, 0, 16), Port(r, 20)).ToString(), null, null)); });
        // The open ones first, then what waits for others to connect.
        return list.OrderBy(c => c.State == "Connected" ? 0 : c.Remote != null ? 1 : 2).ThenBy(c => c.Proto).Take(MaxConnections).ToList();
    }

    static Connection Tcp(IPAddress local, int localPort, IPAddress remote, int remotePort, int state) =>
        new("TCP", new IPEndPoint(local, localPort).ToString(), state is 1 or 2 ? null : new IPEndPoint(remote, remotePort).ToString(), StateWords(state));

    static string? StateWords(int state) => state switch { 2 => "Waiting for others", 3 or 4 => "Connecting", 5 => "Connected", 1 or (>= 6 and <= 12) => "Closing", _ => null };

    static int I(IntPtr r, int at) => Marshal.ReadInt32(r, at);
    /// A port is in network order, in the first two of its four bytes.
    static int Port(IntPtr r, int at) => Marshal.ReadByte(r, at) << 8 | Marshal.ReadByte(r, at + 1);
    static IPAddress Ip(IntPtr r, int at, int length) { var b = new byte[length]; Marshal.Copy(r + at, b, 0, length); return new IPAddress(b); }

    delegate uint Ask(IntPtr buffer, ref int size);
    static void Rows(int row, Ask ask, Action<IntPtr> each)
    {
        int size = 64 * 1024;
        for (int tries = 0; tries < 4; tries++)
        {
            IntPtr b = Marshal.AllocHGlobal(size);
            try
            {
                int room = size;
                uint said = ask(b, ref size);
                if (said == 122) { size += 16 * 1024; continue; } // ERROR_INSUFFICIENT_BUFFER: more opened since
                if (said != 0) return;
                for (int i = 0, count = I(b, 0); i < count && 4 + (i + 1) * row <= room; i++) each(b + 4 + i * row);
                return;
            }
            finally { Marshal.FreeHGlobal(b); }
        }
    }

    // ----- Who is signed in -----

    public sealed record UserDto(int Id, string Name, string State, bool? Me, long? Since, double? Cpu, double? MemMb, int? Processes);

    /// Each sign-in on this PC, with what its programs use together.
    public static List<UserDto> Users()
    {
        if (!WTSEnumerateSessionsW(IntPtr.Zero, 0, 1, out IntPtr list, out int count)) throw new RigException($"Windows didn't say who is signed in (error {Marshal.GetLastWin32Error()}).");
        var all = new List<UserDto>();
        int mine = Process.GetCurrentProcess().SessionId;
        var use = Running.BySession();
        try
        {
            for (int i = 0; i < count; i++)
            {
                var s = Marshal.PtrToStructure<WTS_SESSION_INFOW>(list + i * Marshal.SizeOf<WTS_SESSION_INFOW>());
                // Session 0 is Windows' own services, and one with no name has nobody in it.
                string? name = Info(s.Id, 5, (b, _) => Marshal.PtrToStringUni(b));
                if (s.Id == 0 || string.IsNullOrWhiteSpace(name)) continue;
                // WTSINFOW, 216 bytes: when they signed in is its fourth time, at 200.
                long since = Info(s.Id, 24, (b, size) => size >= 216 ? Marshal.ReadInt64(b, 200) : 0);
                var mineUse = use.GetValueOrDefault(s.Id);
                all.Add(new(s.Id, name, s.State == 0 ? "Active" : "Disconnected", s.Id == mine ? true : null, since > 0 ? DateTimeOffset.FromFileTime(since).ToUnixTimeMilliseconds() : null, mineUse?.Cpu, mineUse?.MemMb, mineUse?.Processes));
            }
        }
        finally { WTSFreeMemory(list); }
        return all;
    }

    static T? Info<T>(int session, int what, Func<IntPtr, int, T?> read)
    {
        if (!WTSQuerySessionInformationW(IntPtr.Zero, session, what, out IntPtr b, out int size)) return default;
        try { return read(b, size); } finally { WTSFreeMemory(b); }
    }

    [StructLayout(LayoutKind.Sequential)] struct WTS_SESSION_INFOW { public int Id; public IntPtr Station; public int State; }

    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessAffinityMask(IntPtr h, out nuint mine, out nuint pc);
    [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr h, int kind, IntPtr buffer, int size, out int needed);
    [DllImport("iphlpapi.dll")] static extern uint GetExtendedTcpTable(IntPtr buffer, ref int size, bool sorted, int family, int table, uint reserved);
    [DllImport("iphlpapi.dll")] static extern uint GetExtendedUdpTable(IntPtr buffer, ref int size, bool sorted, int family, int table, uint reserved);
    [DllImport("wtsapi32.dll", SetLastError = true)] static extern bool WTSEnumerateSessionsW(IntPtr server, int reserved, int version, out IntPtr sessions, out int count);
    [DllImport("wtsapi32.dll", SetLastError = true)] static extern bool WTSQuerySessionInformationW(IntPtr server, int session, int what, out IntPtr buffer, out int size);
    [DllImport("wtsapi32.dll")] static extern void WTSFreeMemory(IntPtr memory);

    /// For --selftest: this helper looked at closely, with connections of its own open to find, and Windows' own programs.
    public static IEnumerable<string> SelfChecks()
    {
        using var listener = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        int port = ((IPEndPoint)listener.LocalEndpoint).Port;
        using var client = new System.Net.Sockets.TcpClient();
        client.Connect(IPAddress.Loopback, port);
        using var udp = new System.Net.Sockets.UdpClient(new IPEndPoint(IPAddress.IPv6Loopback, 0));
        string udpAt = udp.Client.LocalEndPoint!.ToString()!;
        var clock = Stopwatch.StartNew();
        var me = Read(Environment.ProcessId);
        long ms = clock.ElapsedMilliseconds;
        if (me["command"]?.ToString() is not { } said || !said.Contains("--selftest", StringComparison.Ordinal)) yield return $"this helper's command reads as {me["command"] ?? "nothing"}";
        if (!string.Equals(me["path"]?.ToString(), Environment.ProcessPath, StringComparison.OrdinalIgnoreCase)) yield return "this helper's own file reads wrong";
        if (!me["version"]?.ToString().StartsWith(typeof(AppLook).Assembly.GetName().Version!.ToString(3), StringComparison.Ordinal) ?? true) yield return $"this helper's version reads as {me["version"] ?? "nothing"}";
        // A test build is signed by nobody, and says so.
        if (!me.ContainsKey("signer")) yield return "this helper's signer wasn't looked for";
        if (me["parent"]?["pid"] is null) Running.Note["look"] = "this helper's parent has gone";
        if (Json.Num(me["allCores"], 0) != Environment.ProcessorCount || me["cores"]?.AsArray().Count != Environment.ProcessorCount) yield return $"this helper's cores read as {me["cores"]?.ToJsonString()} of {me["allCores"]}";
        var open = me["connections"]!.AsArray().Select(c => (Proto: c!["proto"]!.ToString(), Local: c["local"]!.ToString(), Remote: c["remote"]?.ToString(), State: c["state"]?.ToString())).ToList();
        if (!open.Any(c => c is { Proto: "TCP", State: "Waiting for others", Remote: null } && c.Local == $"127.0.0.1:{port}") || !open.Any(c => c is { Proto: "TCP", State: "Connected" } && c.Remote == $"127.0.0.1:{port}") || !open.Any(c => c.Proto == "UDP" && c.Local == udpAt))
            yield return $"this helper's connections read as {string.Join("; ", open)}";
        // A Windows program signed through a catalog, and the service host behind one of Windows' services.
        string cmd = Path.Combine(Environment.SystemDirectory, "cmd.exe");
        if (Signature.Look(cmd) is not ({ } by, true) || !by.StartsWith("Microsoft", StringComparison.Ordinal)) yield return $"Windows' own cmd.exe reads as signed by {Signature.Look(cmd)}";
        if (AppServices.Read().FirstOrDefault(s => s.Name.Equals("EventLog", StringComparison.OrdinalIgnoreCase))?.Pid is int host)
        {
            var look = Read(host);
            if (!look["services"]!.AsArray().Any(s => s!["name"]!.ToString().Equals("EventLog", StringComparison.OrdinalIgnoreCase)) || look["parent"]?["exe"]?.ToString() != "services.exe") yield return $"Windows' event log process reads as {look.ToJsonString()}";
        }
        string? gone = null;
        try { Read(4242424); } catch (RigException e) { gone = e.Message; }
        if (gone == null) yield return "a process that isn't there was looked at";
        var users = Users();
        Running.Note["users"] = $"{users.Count} signed in, {users.Count(u => u.Me == true)} here; a look took {ms} ms";
        if (Process.GetCurrentProcess().SessionId != 0 && users.FirstOrDefault(u => u.Me == true) is not { State: "Active" or "Disconnected", Processes: > 0, MemMb: > 0, Since: > 1_600_000_000_000 }) yield return $"who is signed in reads as {string.Join("; ", users.Select(u => u with { Name = "" }))}";
        if (ms > 3000) yield return $"looking at one process took {ms} ms";
    }
}
