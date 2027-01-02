// Whether a work or school manages this PC, read from Windows before Rig offers a policy change, and again before one
// runs: such a PC gets its policies from them. Three things count, and nothing else:
//
//   domain  a member of an Active Directory domain (DsRoleGetPrimaryDomainInformation, which also answers with the
//           Workstation service off, where NetGetJoinInformation fails)
//   entra   joined to Microsoft Entra ID, which is for a PC the organization owns (NetGetAadJoinInformation). A work or
//           school account only added to the person's own PC is a registration, not a join, and doesn't count.
//   mdm     enrolled in device management: an active enrollment that names who manages it, under Enrollments.
//
// Windows keeps entries of its own under Enrollments too, active and with a name. Since version 24H2 (build 26100) every
// PC has the three in `WindowsOwn`, whoever owns it, so those say nothing. Any other name still counts, one left behind
// by a past employer included: Rig can't tell it from a live one.

using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static class Managed
{
    public const string Words = "A work or school manages this PC, so Rig won't change its policies. Ask whoever manages it. Nothing ran.";
    public const string Unread = "Rig couldn't tell whether a work or school manages this PC, so it won't change its policies. Nothing ran.";

    /// One entry under Enrollments: whether it's active, and who it says manages the PC.
    sealed record Enrollment(int? State, string? Provider);

    static readonly HashSet<string> WindowsOwn = new(StringComparer.OrdinalIgnoreCase) { "Deploy Authority", "Cloud Authority", "Local Authority" };

    internal static Func<string?>? TestOnlyBy { get; set; }

    /// How a work or school manages this PC ("domain", "entra" or "mdm"), or null when none does. Throws when Windows doesn't say.
    public static string? By() => TestOnlyBy != null ? TestOnlyBy() : Domain() ? "domain" : Entra() ? "entra" : Enrolled(Enrollments()) ? "mdm" : null;

    static bool Enrolled(IEnumerable<Enrollment> enrollments) =>
        enrollments.Any(e => e.State == 1 && e.Provider?.Trim() is { Length: > 0 } who && !WindowsOwn.Contains(who));

    /// Why Rig won't make a change that writes these places, or null. Only writes under Software\Policies are held to it.
    public static string? Check(IEnumerable<Write> writes)
    {
        if (!writes.Any(w => w.Places.Any(Policy))) return null;
        try { return By() == null ? null : Words; }
        catch (Exception e) when (e is not OutOfMemoryException) { return Unread; }
    }

    /// A place under Software\Policies, for the PC or an account, however the script names it.
    static bool Policy(string place) => Regex.IsMatch(place, @"^(hklm|hkcu|hku\\[^\\]+)\\software\\(wow6432node\\)?policies(\\|\z)", RegexOptions.IgnoreCase);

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

    [DllImport("netapi32.dll", CharSet = CharSet.Unicode)] static extern int DsRoleGetPrimaryDomainInformation(string? server, int level, out IntPtr info);
    [DllImport("netapi32.dll")] static extern void DsRoleFreeMemory(IntPtr info);
    [DllImport("netapi32.dll", CharSet = CharSet.Unicode)] static extern int NetGetAadJoinInformation(string? tenant, out IntPtr info);
    [DllImport("netapi32.dll")] static extern void NetFreeAadJoinInformation(IntPtr info);

    /// DSROLE_PRIMARY_DOMAIN_INFO_BASIC starts with its DSROLE_MACHINE_ROLE: 0 and 2 are a PC and a server in no domain.
    static bool Domain()
    {
        int said = DsRoleGetPrimaryDomainInformation(null, 1, out IntPtr info);
        if (said != 0 || info == IntPtr.Zero) throw new RigException($"Windows didn't say whether this PC is in a domain ({said}).");
        try { return Marshal.ReadInt32(info) is not (0 or 2); } finally { DsRoleFreeMemory(info); }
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

    public static IEnumerable<string> SelfChecks()
    {
        Enrollment[] own = [new(1, "Deploy Authority"), new(1, "Cloud Authority"), new(1, "Local Authority"), new(1, null), new(null, null)];
        foreach (var (what, more, want) in new (string, Enrollment[], bool)[]
        {
            ("a PC with only Windows' own entries", [], false),
            ("a PC enrolled in Intune", [new(1, "MS DM Server")], true),
            ("a PC enrolled with another manager", [new(1, "MiradoreMDM")], true),
            ("a PC whose enrollment isn't active", [new(0, "MS DM Server")], false),
        })
            if (Enrolled([.. own, .. more]) != want) yield return $"{what} reads as {(want ? "not enrolled" : "enrolled")}";

        // This PC, whoever manages it: Windows gives an answer.
        string? trouble = null;
        try { By(); } catch (Exception e) { trouble = e.Message; }
        if (trouble != null) yield return $"who manages this PC couldn't be read: {trouble}";

        try
        {
            TestOnlyBy = () => "mdm";
            static string? To(string place) => Check([new Write("path", [place])]);
            foreach (string policy in new[] { @"hklm\software\policies\microsoft\windows\gamedvr", @"hkcu\software\policies\microsoft\windows\explorer", @"hklm\software\wow6432node\policies\google\chrome", @"hku\s-1-5-21-1-2-3-1001\software\policies", @"hklm\software\policies" })
                if (To(policy) != Words) yield return $"a change to {policy} wasn't refused on a managed PC";
            foreach (string other in new[] { @"hkcu\software\microsoft\windows\currentversion\gamedvr", @"hklm\software\policiesother" })
                if (To(other) != null) yield return $"a change to {other}, which isn't a policy, was refused on a managed PC";
            TestOnlyBy = () => throw new RigException("no answer");
            if (To(@"hklm\software\policies") != Unread) yield return "a policy change was let through when Windows didn't say who manages the PC";
            TestOnlyBy = () => null;
            if (To(@"hklm\software\policies\microsoft\windows\gamedvr") != null) yield return "a policy change was refused on a PC nobody manages";
        }
        finally { TestOnlyBy = null; }
    }
}
