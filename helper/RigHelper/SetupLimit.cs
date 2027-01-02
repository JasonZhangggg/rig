// The installer waits for the helper while it sets up or removes the recorder, PawnIO and the helper's task
// (--install-recorder, --uninstall-recorder), and Windows can keep any of those waiting: a recorder that doesn't
// stop, a driver's setup, Task Scheduler. So the helper says in setup.log what it's doing before it does it, and
// ends itself when it has taken longer than all of it ever should.

using System.Runtime.InteropServices;

namespace Rig.Helper;

public static class SetupLimit
{
    /// Rig Setup gives up a little later (apps/setup/src/work.rs), so this log line is always there to read.
    public static readonly TimeSpan Most = TimeSpan.FromMinutes(3);

    static volatile string doing = "starting";
    static Timer? timer;

    public static void Begin(string what, Action<string> log)
    {
        log($"{what}: RigHelper {typeof(SetupLimit).Assembly.GetName().Version}");
        timer = new Timer(_ =>
        {
            log($"gave up after {Most.TotalSeconds:0} s while {doing}");
            // Nothing gentler: a thread stuck inside Windows would hold up a normal exit too.
            TerminateProcess(-1, RecorderSetup.Failed);
        }, null, Most, Timeout.InfiniteTimeSpan);
    }

    public static void Doing(string what, Action<string> log)
    {
        doing = what;
        log(what);
    }

    /// Runs a call into Windows that may not come back, for only so long. False when it hadn't by then; what it threw is thrown here.
    public static bool Within(TimeSpan most, Action act)
    {
        Exception? thrown = null;
        var t = new Thread(() => { try { act(); } catch (Exception e) { thrown = e; } }) { IsBackground = true };
        t.Start();
        if (!t.Join(most)) return false;
        if (thrown != null) System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(thrown).Throw();
        return true;
    }

    [DllImport("kernel32.dll")] static extern bool TerminateProcess(nint process, int code);

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var clock = System.Diagnostics.Stopwatch.StartNew();
        if (Within(TimeSpan.FromMilliseconds(200), () => Thread.Sleep(5000)) || clock.ElapsedMilliseconds > 3000) problems.Add("a setup step that hangs was waited for");
        if (!Within(TimeSpan.FromSeconds(5), () => { })) problems.Add("a setup step that finished was called stuck");
        try { Within(TimeSpan.FromSeconds(5), () => throw new InvalidOperationException()); problems.Add("a setup step's error was lost"); } catch (InvalidOperationException) { }
        return problems;
    }
}
