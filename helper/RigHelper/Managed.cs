// Whether a work or school manages this PC, read from Windows before Rig offers a policy change, and again before one
// runs: such a PC gets its policies from them. Three things count, and nothing else:
//
//   domain  joined to an Active Directory domain (NetGetJoinInformation)
//   entra   joined to Microsoft Entra ID, which is for a PC the organization owns (NetGetAadJoinInformation). A work or
//           school account only added to the person's own PC is a registration, not a join, and doesn't count.
//   mdm     enrolled in device management: an active enrollment that names who manages it, under Enrollments.
//
// Windows keeps entries of its own under Enrollments too, active and with a name. Since version 24H2 (build 26100) every
// PC has the three in `WindowsOwn`, whoever owns it, so those say nothing. Any other name still counts, one left behind
// by a past employer included: Rig can't tell it from a live one.

using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Rig.Helper;

public static class Managed
{
    public const string Words = "A work or school manages this PC, so Rig won't change its policies. Ask whoever manages it. Nothing ran.";
    public const string Unread = "Rig couldn't tell whether a work or school manages this PC, so it won't change its policies. Nothing ran.";

    /// One entry under Enrollments: whether it's active, and who it says manages the PC.
    public sealed record Enrollment(int? State, string? Provider);

    static readonly HashSet<string> WindowsOwn = new(StringComparer.OrdinalIgnoreCase) { "Deploy Authority", "Cloud Authority", "Local Authority" };

    internal static Func<string?>? TestOnlyBy { get; set; }

    /// How a work or school manages this PC ("domain", "entra" or "mdm"), or null when none does. Throws when Windows doesn't say.
    public static string? By() => TestOnlyBy != null ? TestOnlyBy() : By(Domain(), Entra(), Enrollments());

    public static string? By(bool domain, bool entra, IEnumerable<Enrollment> enrollments) =>
        domain ? "domain" : entra ? "entra" : enrollments.Any(e => e.State == 1 && e.Provider is string p && p.Trim() is { Length: > 0 } who && !WindowsOwn.Contains(who)) ? "mdm" : null;

    /// Why Rig won't make a change that writes these places, or null. Only writes under Software\Policies are held to it.
    public static string? Check(IEnumerable<Write> writes)
    {
        if (!writes.Any(w => w.Places.Any(Policy))) return null;
        try { return By() == null ? null : Words; }
        catch (Exception e) when (e is not OutOfMemoryException) { return Unread; }
    }

    static bool Policy(string place) => new[] { @"hklm\software\policies", @"hkcu\software\policies" }.Any(root =>
        place.StartsWith(root, StringComparison.OrdinalIgnoreCase) && (place.Length == root.Length || place[root.Length] == '\\'));

    static List<Enrollment> Enrollments()
    {
        using var all = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Enrollments");
        var list = new List<Enrollment>();
        foreach (string name in all?.GetSubKeyNames() ?? [])
        {
            using var k = all!.OpenSubKey(name);
            list.Add(new Enrollment(k?.GetValue("EnrollmentState") as int?, k?.GetValue("ProviderID") as string));
        }
        return list;
    }

    // ----- Windows' own answers -----

    [DllImport("netapi32.dll", CharSet = CharSet.Unicode)] static extern int NetGetJoinInformation(string? server, out IntPtr name, out int status);
    [DllImport("netapi32.dll", CharSet = CharSet.Unicode)] static extern int NetGetAadJoinInformation(string? tenant, out IntPtr info);
    [DllImport("netapi32.dll")] static extern void NetFreeAadJoinInformation(IntPtr info);
    [DllImport("netapi32.dll")] static extern int NetApiBufferFree(IntPtr buffer);

    /// NETSETUP_JOIN_STATUS: 3 is a domain.
    static bool Domain()
    {
        int said = NetGetJoinInformation(null, out IntPtr name, out int status);
        if (name != IntPtr.Zero) NetApiBufferFree(name);
        return said == 0 ? status == 3 : throw new RigException($"Windows didn't say whether this PC is in a domain ({said}).");
    }

    /// DSREG_JOIN_INFO starts with its DSREG_JOIN_TYPE: 1 is a joined device, 2 an account added to the person's own PC. No info means neither.
    static bool Entra()
    {
        int said = NetGetAadJoinInformation(null, out IntPtr info);
        if (said < 0) throw new RigException($"Windows didn't say whether this PC is joined to Entra ID (0x{said:x8}).");
        if (info == IntPtr.Zero) return false;
        try { return Marshal.ReadInt32(info) == 1; } finally { NetFreeAadJoinInformation(info); }
    }

    // ----- Checks -----

    /// Runs on the real PC too: CI's Windows machines belong to no work or school, and have Windows' own three entries.
    public static IEnumerable<string> SelfChecks()
    {
        Enrollment[] own = [new(1, "Deploy Authority"), new(1, "Cloud Authority"), new(1, "Local Authority"), new(1, null), new(null, null)];
        foreach (var (what, domain, entra, more, want) in new (string, bool, bool, Enrollment[], string?)[]
        {
            ("a PC with only Windows' own entries", false, false, [], null),
            ("a PC in a domain", true, false, [], "domain"),
            ("a PC joined to Entra ID", false, true, [], "entra"),
            ("a PC enrolled in Intune", false, false, [new(1, "MS DM Server")], "mdm"),
            ("a PC enrolled with another manager", false, false, [new(1, "MiradoreMDM")], "mdm"),
            ("a PC whose enrollment isn't active", false, false, [new(0, "MS DM Server")], null),
        })
            if (By(domain, entra, [.. own, .. more]) != want) yield return $"{what} reads as {By(domain, entra, [.. own, .. more]) ?? "not managed"}";

        try
        {
            TestOnlyBy = () => "mdm";
            Write To(string place) => new("path", [place]);
            if (Check([To(@"hklm\software\policies\microsoft\windows\gamedvr")]) != Words || Check([To(@"hkcu\software\policies\microsoft\windows\explorer")]) != Words) yield return "a policy change wasn't refused on a managed PC";
            if (Check([To(@"hkcu\software\microsoft\windows\currentversion\gamedvr"), To(@"hklm\software\policiesother")]) != null) yield return "a change that isn't a policy was refused on a managed PC";
            TestOnlyBy = () => throw new RigException("no answer");
            if (Check([To(@"hklm\software\policies")]) != Unread) yield return "a policy change was let through when Windows didn't say who manages the PC";
            TestOnlyBy = () => null;
            if (Check([To(@"hklm\software\policies\microsoft\windows\gamedvr")]) != null) yield return "a policy change was refused on a PC nobody manages";
        }
        finally { TestOnlyBy = null; }
    }
}
