// How long Windows took to start, from its own start-up records: event 100 in
// Microsoft-Windows-Diagnostics-Performance/Operational, which Windows writes after each start it timed. Shaped like
// BootTime in packages/core/src/telemetry.ts.

using System.Diagnostics.Eventing.Reader;

namespace Rig.Helper;

/// One start: when it finished, the whole time in milliseconds, the part until the desktop showed, and the part after
/// that until the PC settled down.
public record BootTime(long T, long Ms, long? MainMs, long? PostMs);

public static class Boots
{
    public const string Channel = "Microsoft-Windows-Diagnostics-Performance/Operational";
    const int Days = 60;
    const int Max = 40;
    /// The log only changes when the PC starts, so one read lasts a while.
    const long KeepMs = 15 * 60_000;
    /// A start longer than this is a record Windows got wrong, not a start.
    const long LongestMs = 60 * 60_000;

    static readonly object gate = new();
    static List<BootTime>? last;
    static long lastAt;
    static Task? running;

    static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    /// The last read, newest first, with a fresh one started when it's old, or null before the first one finishes or when Windows won't let Rig read the log.
    public static List<BootTime>? Read()
    {
        Task t;
        lock (gate)
        {
            if (last != null && Now() - lastAt < KeepMs) return last;
            running ??= Task.Run(Refresh);
            // Only the first read is waited for: the temperatures come over the same pipe.
            if (last != null) return last;
            t = running;
        }
        try { t.Wait(2_000); } catch { }
        lock (gate) return last;
    }

    static void Refresh()
    {
        List<BootTime>? fresh = null;
        try { fresh = ReadNow(); } catch { }
        lock (gate)
        {
            if (fresh != null) { last = fresh; lastAt = Now(); }
            running = null;
        }
    }

    public static List<BootTime>? ReadNow()
    {
        var since = DateTime.UtcNow.AddDays(-Days);
        string xpath = $"*[System[EventID=100 and TimeCreated[@SystemTime>='{since:yyyy-MM-dd'T'HH:mm:ss.fff'Z'}']]]";
        var list = new List<BootTime>();
        try
        {
            using var reader = new EventLogReader(new EventLogQuery(Channel, PathType.LogName, xpath) { ReverseDirection = true });
            while (list.Count < Max)
            {
                using var rec = reader.ReadEvent();
                if (rec == null) break;
                if (rec.TimeCreated is not DateTime at) continue;
                string xml;
                try { xml = rec.ToXml(); } catch (EventLogException) { continue; }
                if (Parse(at, xml) is BootTime b) list.Add(b);
            }
        }
        catch (Exception e) when (e is EventLogException or UnauthorizedAccessException) { return null; }
        return list;
    }

    /// One record's times, or null when it has no whole time that makes sense.
    public static BootTime? Parse(DateTime at, string xml)
    {
        var v = LogParse.EventValues(xml);
        long? Ms(string name) => v.TryGetValue(name, out var s) && long.TryParse(s, out var n) && n > 0 && n < LongestMs ? n : null;
        if (Ms("BootTime") is not long ms) return null;
        long? main = Ms("MainPathBootTime"), post = Ms("BootPostBootTime");
        return new BootTime(new DateTimeOffset(at.ToUniversalTime()).ToUnixTimeMilliseconds(), ms, main <= ms ? main : null, post <= ms ? post : null);
    }

    public static IEnumerable<string> SelfChecks()
    {
        const string xml = """
            <Event xmlns="http://schemas.microsoft.com/win/2004/08/events/event"><System><EventID>100</EventID></System>
            <EventData><Data Name="BootTsVersion">2</Data><Data Name="BootTime">41234</Data><Data Name="MainPathBootTime">18200</Data>
            <Data Name="BootKernelInitTime">20</Data><Data Name="BootPostBootTime">23034</Data></EventData></Event>
            """;
        var at = new DateTime(2026, 11, 20, 8, 0, 0, DateTimeKind.Utc);
        if (Parse(at, xml) is not { Ms: 41234, MainMs: 18200, PostMs: 23034 } b || b.T != new DateTimeOffset(at).ToUnixTimeMilliseconds()) yield return "a start-up time record wasn't read";
        if (Parse(at, xml.Replace(">41234<", ">0<")) != null) yield return "a start-up record with no time was read as a start";
        if (Parse(at, xml.Replace(">41234<", ">99999999<")) != null) yield return "a start-up record over an hour was read as a start";
        if (Parse(at, xml.Replace(">18200<", ">50000<")) is not { MainMs: null }) yield return "a start-up record's desktop time longer than the whole start was kept";
    }
}
