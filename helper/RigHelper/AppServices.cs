// Windows' services as the Services app lists them (PCService in packages/core/src/appMore.ts): every one that isn't a
// driver, running or not, with what it's for, how it starts, whose account it runs under and which file it is. Read-only;
// starting and stopping one is a command on a card like any other.

using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public sealed record ServiceDto(string Name, string Title, string? What, string State, string Start, int? Pid, string? Group, string? Account, bool? Windows, bool? Stops, string? Path);

public static class AppServices
{
    /// What a service is for changes only with an update, and Windows takes a while to look each one up.
    static readonly Dictionary<string, string?> words = new(StringComparer.OrdinalIgnoreCase);

    /// Every service, by name.
    public static List<ServiceDto> Read()
    {
        IntPtr manager = OpenSCManagerW(null, null, Connect | Enumerate);
        if (manager == IntPtr.Zero) throw new RigException($"Windows didn't let Rig list its services (error {Marshal.GetLastWin32Error()}).");
        // Each one's words and file are looked up apart, so several at once.
        try { return Listed(manager).AsParallel().Select(s => Of(manager, s)).ToList().OrderBy(s => s.Title, StringComparer.OrdinalIgnoreCase).ToList(); }
        finally { CloseServiceHandle(manager); }
    }

    /// The services each process runs, by its id.
    public static ILookup<int, (string Name, string Title)> ByProcess()
    {
        IntPtr manager = OpenSCManagerW(null, null, Connect | Enumerate);
        if (manager == IntPtr.Zero) return Enumerable.Empty<int>().ToLookup(x => x, _ => ("", ""));
        try { return Listed(manager).Where(s => s.Pid != 0).ToLookup(s => s.Pid, s => (s.Name, s.Title)); }
        finally { CloseServiceHandle(manager); }
    }

    readonly record struct Found(string Name, string Title, uint State, uint Accepts, int Pid);

    static List<Found> Listed(IntPtr manager)
    {
        var all = new List<Found>(300);
        const uint win32 = 0x30, everyState = 3;
        int size = 256 * 1024;
        for (int tries = 0; tries < 5; tries++)
        {
            IntPtr buffer = Marshal.AllocHGlobal(size);
            try
            {
                uint resume = 0;
                if (!EnumServicesStatusExW(manager, 0, win32, everyState, buffer, (uint)size, out uint more, out uint count, ref resume, null))
                {
                    if (Marshal.GetLastWin32Error() != MoreData) return all;
                    size += (int)more + 64 * 1024;
                    continue;
                }
                for (int i = 0; i < count; i++)
                {
                    var s = Marshal.PtrToStructure<ENUM_SERVICE_STATUS_PROCESSW>(buffer + i * Marshal.SizeOf<ENUM_SERVICE_STATUS_PROCESSW>());
                    if (Marshal.PtrToStringUni(s.Name) is { Length: > 0 } name) all.Add(new(name, Marshal.PtrToStringUni(s.Title) is { Length: > 0 } t ? t : name, s.State, s.Accepts, (int)s.Pid));
                }
                return all;
            }
            finally { Marshal.FreeHGlobal(buffer); }
        }
        return all;
    }

    static ServiceDto Of(IntPtr manager, Found s)
    {
        uint start = 0;
        string? command = null, account = null, what = null;
        bool delayed = false;
        IntPtr h = OpenServiceW(manager, s.Name, QueryConfig);
        if (h != IntPtr.Zero)
        {
            try
            {
                (start, command, account) = Asked(h, (b, n) => (QueryServiceConfigW(h, b, n, out uint need), need), b => ((uint)Marshal.ReadInt32(b, 4), Text(b, 16), Text(b, 48)));
                delayed = start == Automatic && Asked(h, (b, n) => (QueryServiceConfig2W(h, 3, b, n, out uint need), need), b => Marshal.ReadInt32(b) != 0);
                bool known;
                lock (words) known = words.TryGetValue(s.Name, out what);
                if (!known)
                {
                    what = Asked(h, (b, n) => (QueryServiceConfig2W(h, 1, b, n, out uint need), need), b => Text(b, 0));
                    lock (words) words[s.Name] = what;
                }
            }
            finally { CloseServiceHandle(h); }
        }
        // A service Windows won't open says how it starts in the registry all the same.
        using var key = Key(s.Name);
        if (start == 0 && key?.GetValue("Start") is int kept) { start = (uint)kept; delayed = key.GetValue("DelayedAutostart") is int and not 0; }
        command ??= key?.GetValue("ImagePath") as string;
        string? group = Group(command), file = group != null ? Dll(key) ?? Exe(command) : Exe(command);
        return new ServiceDto(s.Name, s.Title, what is { Length: > 0 } ? what : null, StateWords(s.State), StartWords(start, delayed), s.Pid != 0 ? s.Pid : null, group,
            account is { Length: > 0 } a ? a[(a.LastIndexOf('\\') + 1)..] : null, file != null && IsWindows(file) ? true : null, (s.Accepts & 1) != 0 ? true : null, file);
    }

    static RegistryKey? Key(string name)
    {
        try { return Registry.LocalMachine.OpenSubKey($@"SYSTEM\CurrentControlSet\Services\{name}"); }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { return null; }
    }

    /// Asks a service something whose answer's size isn't known: a try with room enough for nearly all, then with what it wants.
    static T? Asked<T>(IntPtr h, Func<IntPtr, uint, (bool, uint)> ask, Func<IntPtr, T> read)
    {
        uint size = 4096;
        for (int tries = 0; tries < 2; tries++)
        {
            IntPtr b = Marshal.AllocHGlobal((int)size);
            try
            {
                var (ok, need) = ask(b, size);
                if (ok) return read(b);
                if (need <= size || need > 64 * 1024) return default;
                size = need;
            }
            finally { Marshal.FreeHGlobal(b); }
        }
        return default;
    }

    static string? Text(IntPtr b, int at) => Marshal.PtrToStringUni(Marshal.ReadIntPtr(b, at));

    static string StateWords(uint state) => state switch { 4 or 5 => "Running", 2 => "Starting", 3 => "Stopping", 6 or 7 => "Paused", _ => "Stopped" };
    static string StartWords(uint start, bool delayed) => start switch { 0 or 1 or Automatic => delayed ? "Automatic, delayed" : "Automatic", 4 => "Off", _ => "When needed" };

    /// The group of services a shared host runs: "netsvcs" in "svchost.exe -k netsvcs -p".
    static string? Group(string? command) => command != null && Regex.Match(command, @"\\svchost\.exe""?\s+-k\s+(\S+)", RegexOptions.IgnoreCase) is { Success: true } m ? m.Groups[1].Value : null;

    /// The program in a service's command, as a full path: quoted, bare with its arguments, or in one of the forms only
    /// Windows' own service manager reads.
    internal static string? Exe(string? command)
    {
        if (string.IsNullOrWhiteSpace(command)) return null;
        command = Environment.ExpandEnvironmentVariables(command.Trim());
        string path = command[0] == '"' ? command[1..].Split('"')[0] : Regex.Match(command, @"^(.+?\.(?:exe|sys|dll|com|scr|bat|cmd))(?=\s|$|,)", RegexOptions.IgnoreCase) is { Success: true } m ? m.Groups[1].Value : command.Split(' ')[0];
        if (path.StartsWith(@"\??\", StringComparison.Ordinal)) path = path[4..];
        string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        if (path.StartsWith(@"\SystemRoot\", StringComparison.OrdinalIgnoreCase)) path = windows + path[11..];
        else if (path.StartsWith(@"system32\", StringComparison.OrdinalIgnoreCase)) path = Path.Combine(windows, path);
        return Path.IsPathFullyQualified(path) ? path : null;
    }

    /// The file of a service that runs in a shared host.
    static string? Dll(RegistryKey? key)
    {
        try
        {
            using var p = key?.OpenSubKey("Parameters");
            return Exe((p?.GetValue("ServiceDll") ?? key?.GetValue("ServiceDll")) as string);
        }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { return null; }
    }

    static readonly string[] Own = [Environment.GetFolderPath(Environment.SpecialFolder.Windows) + "\\", Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), @"Microsoft\Windows Defender\"), Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Windows Defender")];

    /// Part of Windows: in Windows' own folders, and Microsoft's by its file's own word, since makers' drivers live there too.
    static bool IsWindows(string file) => Own.Any(o => file.StartsWith(o, StringComparison.OrdinalIgnoreCase)) && ProcTable.File(file).Company?.Contains("Microsoft", StringComparison.OrdinalIgnoreCase) == true;

    const uint Connect = 1, Enumerate = 4, QueryConfig = 1, Automatic = 2;
    const int MoreData = 234;
    [StructLayout(LayoutKind.Sequential)] struct ENUM_SERVICE_STATUS_PROCESSW { public IntPtr Name, Title; public uint Type, State, Accepts, ExitCode, OwnExitCode, CheckPoint, WaitHint, Pid, Flags; }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr OpenSCManagerW(string? machine, string? database, uint access);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr OpenServiceW(IntPtr manager, string name, uint access);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool CloseServiceHandle(IntPtr h);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool EnumServicesStatusExW(IntPtr manager, int level, uint types, uint states, IntPtr buffer, uint size, out uint more, out uint count, ref uint resume, string? group);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool QueryServiceConfigW(IntPtr h, IntPtr buffer, uint size, out uint need);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool QueryServiceConfig2W(IntPtr h, uint level, IntPtr buffer, uint size, out uint need);

    public static IEnumerable<string> SelfChecks()
    {
        string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        foreach (var (command, file) in new[]
        {
            (@"""C:\Program Files\Some App\svc.exe"" --run", @"C:\Program Files\Some App\svc.exe"), (@"C:\Program Files\Some App\svc.exe -k x", @"C:\Program Files\Some App\svc.exe"),
            (@"%SystemRoot%\System32\svchost.exe -k netsvcs -p", windows + @"\System32\svchost.exe"), (@"\SystemRoot\System32\drivers\x.sys", windows + @"\System32\drivers\x.sys"), (@"\??\C:\Tools\y.exe", @"C:\Tools\y.exe"), ("", null), ("nothing", null),
        })
            if (!string.Equals(Exe(command), file, StringComparison.OrdinalIgnoreCase)) yield return $"a service's file in {command} reads as {Exe(command)}";
        if (Group(@"C:\Windows\system32\svchost.exe -k LocalSystemNetworkRestricted -p -s x") != "LocalSystemNetworkRestricted" || Group(@"C:\a\svc.exe -k x") != null) yield return "a service's group reads wrong";
        var clock = System.Diagnostics.Stopwatch.StartNew();
        var all = Read();
        Running.Note["services"] = $"{all.Count}, {all.Count(s => s.State == "Running")} running, {all.Count(s => s.Windows == true)} part of Windows, {all.Count(s => s.Path == null)} with no file, in {clock.ElapsedMilliseconds} ms{Again()}";
        string Again() { clock.Restart(); Read(); return $", then {clock.ElapsedMilliseconds}"; }
        if (all.Count < 80 || all.GroupBy(s => s.Name).Any(g => g.Count() > 1)) yield return $"Windows gave {all.Count} services";
        ServiceDto? One(string name) => all.FirstOrDefault(s => s.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
        if (One("EventLog") is not { State: "Running", Start: "Automatic", Pid: > 4, Group: "LocalServiceNetworkRestricted", Account: "LocalService", Windows: true, What: { Length: > 20 }, Path: string dll } || !dll.EndsWith("wevtsvc.dll", StringComparison.OrdinalIgnoreCase)) yield return $"Windows Event Log reads as {One("EventLog")}";
        if (One("RpcSs") is not { State: "Running", Stops: null }) yield return $"Remote Procedure Call reads as {One("RpcSs")}";
        // Windows PowerShell asks the same through a route of its own.
        foreach (var s in System.ServiceProcess.ServiceController.GetServices())
            using (s)
                if (One(s.ServiceName) is not { } mine || mine.Title != s.DisplayName) { yield return $"the service {s.ServiceName} is missing or named differently"; break; }
        if (all.Count(s => s.Path == null) > all.Count / 5) yield return "too many services have no file";
        if (One("EventLog")?.Pid is int pid && !ByProcess()[pid].Any(s => s.Name.Equals("EventLog", StringComparison.OrdinalIgnoreCase))) yield return "the services a process runs are off";
    }
}
