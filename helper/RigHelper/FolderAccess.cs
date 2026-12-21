// "Access denied" on your own folder: the native op `folderAccess` (FolderAccessOp in packages/core/src/devSetup.ts).
//
// After a drive moves from an old PC, or Windows is set up again, the folders on it still name the old Windows' accounts,
// so the person's account can't open them. A Claude Code session runs takeown and icacls; Rig refuses those (they change
// who may open anything, for anyone). This op does one thing: it adds one entry to one folder's permissions, Full control
// for the account the Rig app runs as, passed on to what inside takes permissions from the folder. It never adds another
// account, never Everyone or Users, never changes the owner and never removes an entry.
//
// Where: a folder in the person's own profile (not AppData, not the profile itself), a folder on another drive (not its
// root), or a folder on Windows' drive that the person owns. Never Windows, Program Files, ProgramData or the other
// folders Windows keeps for itself on any drive, never another account of this Windows' profile, never Rig's own folders,
// never through a link. It reads and writes with Windows' backup and restore rights, held on this thread alone while it
// works, after Windows' permission prompt, since a folder that leaves the person out leaves the administrator out too.
// It saves the folder's permissions first (SDDL) and Undo writes them back exactly.

using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace Rig.Helper;

public sealed class FolderAccessStep : INativeStep
{
    public const string OpName = "folderAccess";
    public string Name => OpName;
    public bool Admin => true;
    public int TimeoutMs => 20 * 60_000;

    public const string Why = "Only your own account gets Full control: no other account, and the owner stays as it is. Rig saves the folder's permissions first and Undo puts them back exactly.";
    public const string WhyAdmin = "Windows' prompt approves it, because only an administrator can change permissions that leave you out.";
    const string Bad = "A folderAccess step needs path: the full path of one folder, like D:\\Photos.";

    static readonly HashSet<string> SystemTop = new(StringComparer.OrdinalIgnoreCase) { "windows", "program files", "program files (x86)", "programdata", "$recycle.bin", "system volume information", "recovery", "boot", "efi", "perflogs", "windowsapps", "$windows.~bt", "$windows.~ws", "$winreagent", "$sysreset", "config.msi", "msocache", "documents and settings", "rig" };
    static readonly HashSet<string> NotAPerson = new(StringComparer.OrdinalIgnoreCase) { "public", "default", "default user", "all users" };

    /// What Rig refuses whatever the PC reads: folderRefusal in devSetup.ts.
    public static string? Refusal(string path)
    {
        var parts = path[3..].Split('\\');
        if (SystemTop.Contains(parts[0])) return $"Rig never changes permissions in {path[..3]}{parts[0]}: Windows, your programs and Windows' own folders keep theirs.";
        if (parts[0].Equals("users", StringComparison.OrdinalIgnoreCase))
        {
            if (parts.Length == 1) return "Rig never changes permissions on the Users folder itself.";
            if (NotAPerson.Contains(parts[1])) return "Rig only changes permissions in a person's own folders, not the shared or default ones.";
            if (parts.Length == 2) return "Rig doesn't change permissions on a whole account's folder, only on a folder inside it.";
            if (parts[2].Equals("appdata", StringComparison.OrdinalIgnoreCase) || parts[2].Equals("ntuser.dat", StringComparison.OrdinalIgnoreCase)) return "Rig doesn't change permissions in AppData, where apps keep their own files.";
        }
        return null;
    }

    static bool Under(string path, string folder) => path.Equals(folder, StringComparison.OrdinalIgnoreCase) || path.StartsWith(folder.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);

    /// Each account's profile folder on this Windows, by SID.
    static Dictionary<string, string> Profiles()
    {
        var all = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        using var list = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList");
        foreach (var sid in list?.GetSubKeyNames() ?? [])
        {
            using var k = list!.OpenSubKey(sid);
            if (k?.GetValue("ProfileImagePath") is string p && p.Length > 3) all[sid] = Environment.ExpandEnvironmentVariables(p).TrimEnd('\\');
        }
        return all;
    }

    /// Rig's own folders, which it never hands to anyone: where the helper runs, its store, and the app's folders in the profile.
    static IEnumerable<string> RigFolders(string? profile)
    {
        if (Path.GetDirectoryName(Environment.ProcessPath) is string here) yield return here;
        yield return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Rig");
        if (profile != null) { yield return Path.Combine(profile, @"AppData\Local\Rig"); yield return Path.Combine(profile, @"AppData\Local\app.rig.desktop"); }
    }

    public NativeCheck Check(JsonObject op) => CheckFor(op, null!, Person.Mine);

    public NativeCheck CheckFor(JsonObject op, CommandStore store, Func<string> personSid)
    {
        string path = UserPathStep.Plain(op["path"] is JsonValue v && v.TryGetValue(out string? s) ? s : null) ?? throw new RigException(Bad);
        if (Refusal(path) is string no) throw new RigException(no);
        var kept = new JsonObject { ["name"] = OpName, ["path"] = path };
        if (CommandCheck.OnNeverList(path, "run") is string never) return new NativeCheck(kept, 2, [], [], Never: never);
        string sid = personSid();
        var profiles = Profiles();
        string? mine = profiles.GetValueOrDefault(sid);
        if (RigFolders(mine).Any(r => Under(path, r) || Under(r, path))) return new NativeCheck(kept, 2, [], [], Never: "Rig never changes its own files, log, guard or the service that turns protections back on: they are what keeps its checks and undo working");
        if (profiles.Where(p => p.Key != sid).Any(p => Under(path, p.Value))) throw new RigException("That folder belongs to another account on this PC, so Rig won't change its permissions.");
        if (mine != null && path.Equals(mine, StringComparison.OrdinalIgnoreCase)) throw new RigException("Rig doesn't change permissions on a whole account's folder, only on a folder inside it.");
        return new NativeCheck(kept, 2, [Why, WhyAdmin], [], Held: new JsonObject { ["sid"] = sid, ["profile"] = mine });
    }

    public NativeCheck Recheck(JsonObject op, JsonObject held) => CheckFor(op, null!, () => held["sid"]?.ToString() ?? throw new RigException("Rig lost which account this change was for."));

    static string Path_(JsonObject op) => op["path"]!.GetValue<string>();
    static string Sid(JsonObject op) => op["held"]?["sid"]?.ToString() ?? throw new RigException("Rig lost which account this change is for.");
    static string? Profile(JsonObject op) => op["held"]?["profile"]?.ToString();

    /// Whether the folder is one Rig may change, by what the PC reads now. Throws in plain words when it isn't.
    static void Place(JsonObject op)
    {
        if (!Native.IsAdmin()) throw new RigException(ProtectionStep.NeedsAdmin);
        string path = Path_(op);
        // Every part of the way must be a plain folder, so a link can't point the change somewhere else.
        var info = new DirectoryInfo(path);
        if (!info.Exists) throw new RigException($"Rig can't find the folder {path}.");
        for (var d = info; d != null && d.Parent != null; d = d.Parent)
            if ((d.Attributes & FileAttributes.ReparsePoint) != 0) throw new RigException($"{d.FullName} is a link to another folder, so Rig won't change permissions through it.");
        var drive = new DriveInfo(path[..3]);
        if (drive.DriveType is not (DriveType.Fixed or DriveType.Removable)) throw new RigException("Rig only changes permissions on this PC's own drives.");
        if (drive.DriveFormat is not ("NTFS" or "ReFS")) throw new RigException($"{path[..2]} uses {drive.DriveFormat}, which keeps no permissions. Your account can already open what's on it.");
        string windows = Path.GetPathRoot(Environment.GetFolderPath(Environment.SpecialFolder.Windows)) ?? "C:\\";
        bool system = path.StartsWith(windows, StringComparison.OrdinalIgnoreCase);
        string? profile = Profile(op);
        if (system && !(profile != null && Under(path, profile)))
        {
            var (owner, _, _) = Read(path);
            if (!owner.Equals(Sid(op), StringComparison.OrdinalIgnoreCase)) throw new RigException($"On {windows[..2]}, Rig only changes permissions on folders in your own profile or folders your account owns, and {path} isn't one.");
        }
    }

    // ----- Reading and writing permissions, with the backup and restore rights on this thread -----

    static readonly SecurityIdentifier[] Groups = [new(WellKnownSidType.WorldSid, null), new(WellKnownSidType.AuthenticatedUserSid, null), new(WellKnownSidType.BuiltinUsersSid, null), new(WellKnownSidType.InteractiveSid, null)];
    const int Full = 0x1F01FF, WriteBits = 0x2 | 0x4 | 0x10 | 0x40 | 0x100 | 0x10000 | 0x40000 | 0x80000;

    /// The owner's SID, the DACL as SDDL (with its protection flag), and the raw DACL.
    static (string Owner, string Sddl, RawSecurityDescriptor Sd) Read(string path)
    {
        string sddl = Privileged.Do(() => Win.GetSddl(path));
        var sd = new RawSecurityDescriptor(sddl);
        string dacl = new RawSecurityDescriptor(sd.ControlFlags, null, null, null, sd.DiscretionaryAcl).GetSddlForm(AccessControlSections.Access);
        return (sd.Owner?.Value ?? "", dacl, sd);
    }

    /// How much the account can do in the folder from the entries that name it or a group every signed-in account is in.
    public static string Level(RawSecurityDescriptor sd, string sid)
    {
        int allow = 0, deny = 0;
        var me = new SecurityIdentifier(sid);
        foreach (var ace in sd.DiscretionaryAcl?.OfType<CommonAce>() ?? [])
        {
            if ((ace.AceFlags & AceFlags.InheritOnly) != 0 || !(ace.SecurityIdentifier == me || Groups.Contains(ace.SecurityIdentifier))) continue;
            if (ace.AceQualifier == AceQualifier.AccessAllowed) allow |= ace.AccessMask; else if (ace.AceQualifier == AceQualifier.AccessDenied) deny |= ace.AccessMask;
        }
        // GENERIC_ALL reads as full control.
        if ((allow & 0x10000000) != 0) allow |= Full;
        int has = allow & ~deny;
        return (has & Full) == Full ? "full" : has == 0 ? "none" : (has & WriteBits) == 0 ? "read" : "some";
    }

    static string AccountName(string sid)
    {
        try { return new SecurityIdentifier(sid).Translate(typeof(NTAccount)).Value; }
        catch (Exception e) when (e is IdentityNotMappedException or SystemException) { return $"{sid} (an account from another Windows)"; }
    }

    static string Line(string path, string sid)
    {
        var (owner, _, sd) = Read(path);
        return $"Owner: {AccountName(owner)} | You: {Level(sd, sid)} | Entries: {sd.DiscretionaryAcl?.Count ?? 0}";
    }

    public string Preview(JsonObject op)
    {
        Place(op);
        string line = Line(Path_(op), Sid(op));
        return line;
    }

    public JsonObject Apply(JsonObject op)
    {
        Place(op);
        string path = Path_(op), sid = Sid(op);
        var (_, was, sd) = Read(path);
        if (Level(sd, sid) == "full") throw new RigException($"Your account already has Full control of {path}, so there's nothing to change. Nothing changed.");
        var dacl = sd.DiscretionaryAcl ?? new RawAcl(GenericAcl.AclRevision, 1);
        // Explicit entries come first in a folder's list, so the new one goes at the front.
        dacl.InsertAce(0, new CommonAce(AceFlags.ContainerInherit | AceFlags.ObjectInherit, AceQualifier.AccessAllowed, Full, new SecurityIdentifier(sid), false, null));
        bool whole = Privileged.Do(() => Win.SetDacl(path, dacl, (sd.ControlFlags & ControlFlags.DiscretionaryAclProtected) != 0));
        return new JsonObject { ["sddl"] = was, ["says"] = whole ? "" : "The folder is yours now, but Windows didn't pass the change to everything inside. Files that keep their own permissions may still say Access denied." };
    }

    public string? Verify(JsonObject op)
    {
        var (_, _, sd) = Read(Path_(op));
        string now = Level(sd, Sid(op));
        return now == "full" ? null : $"Your account reads as {now} access.";
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        Place(op);
        string sddl = back["sddl"]?.ToString() ?? throw new RigException("Rig lost the folder's permissions from before, so it can't put them back.");
        var old = new RawSecurityDescriptor(sddl);
        Privileged.Do(() => Win.SetDacl(Path_(op), old.DiscretionaryAcl ?? new RawAcl(GenericAcl.AclRevision, 0), (old.ControlFlags & ControlFlags.DiscretionaryAclProtected) != 0));
    }

    // ----- Self-checks -----

    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new FolderAccessStep();
        string me = Person.Mine();
        var c = step.CheckFor(new JsonObject { ["name"] = OpName, ["path"] = @"d:\Photos\", ["grant"] = "Everyone" }, null!, () => me);
        if (c.Tier != 2 || c.Op.ToJsonString() != """{"name":"folderAccess","path":"D:\\Photos"}""" || c.Held?["sid"]?.ToString() != me) problems.Add($"its check kept {c.Op.ToJsonString()} at tier {c.Tier}");
        foreach (var bad in new[] { @"C:\Windows\Temp", @"C:\Program Files\x", @"E:\ProgramData", @"D:\", @"C:\Users", @"C:\Users\Public\Documents", @"C:\Users\x\AppData\Local", @"\\nas\photos", @"D:\a\..\b" })
        {
            try { var got = step.CheckFor(new JsonObject { ["name"] = OpName, ["path"] = bad }, null!, () => me); if (got.Never == null) problems.Add($"it allowed {bad}"); } catch (RigException) { }
        }
        if (step.CheckFor(new JsonObject { ["name"] = OpName, ["path"] = @"D:\Tools\RigHelper" }, null!, () => me).Never == null) problems.Add("it would change Rig's own folder");
        if (Native.IsAdmin()) problems.AddRange(RoundTrip(step, me));
        return problems.Select(p => $"folder access: {p}");
    }

    /// The op on a folder that leaves even the administrator out, through its own Preview, Apply, Verify and Undo: the change
    /// must reach a file inside, and Undo must leave the permissions exactly as they were.
    static IEnumerable<string> RoundTrip(FolderAccessStep step, string me)
    {
        var problems = new List<string>();
        string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "RigAccessSelftest" + Guid.NewGuid().ToString("N")[..6]);
        string dir = Path.Combine(root, "Photos"), file = Path.Combine(dir, "a.txt");
        // A made-up account from another Windows, the only one left with access.
        var stranger = new SecurityIdentifier("S-1-5-21-1111111111-2222222222-3333333333-1001");
        string? original = null;
        try
        {
            Directory.CreateDirectory(dir);
            File.WriteAllText(file, "x");
            var locked = new RawAcl(GenericAcl.AclRevision, 2);
            locked.InsertAce(0, new CommonAce(AceFlags.ContainerInherit | AceFlags.ObjectInherit, AceQualifier.AccessAllowed, Full, stranger, false, null));
            locked.InsertAce(1, new CommonAce(AceFlags.ContainerInherit | AceFlags.ObjectInherit, AceQualifier.AccessAllowed, Full, new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), false, null));
            Privileged.Do(() => Win.SetDacl(dir, locked, protectedDacl: true));
            original = Read(dir).Sddl;
            // The folder is in this account's own profile, as the op's check would have held it.
            var op = new JsonObject { ["name"] = OpName, ["path"] = dir, ["held"] = new JsonObject { ["sid"] = me, ["profile"] = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile) } };
            string before = step.Preview(op);
            if (!before.Contains("You: none")) problems.Add($"it read {before} before");
            var back = step.Apply(op);
            if (step.Verify(op) is string off) problems.Add($"the change didn't read back: {off}");
            var inside = new RawSecurityDescriptor(Privileged.Do(() => Win.GetSddl(file)));
            if (Level(inside, me) != "full") problems.Add($"the file inside reads {Level(inside, me)}{(back["says"]?.ToString() is { Length: > 0 } s ? $" ({s})" : "")}");
            try { step.Apply(op); problems.Add("it changed a folder that was already yours"); } catch (RigException) { }
            step.Undo(op, back);
            if (Read(dir).Sddl != original) problems.Add($"undo left {Read(dir).Sddl}, not {original}");
            if (!step.Preview(op).Contains("You: none")) problems.Add("after undo, your account still has access");
        }
        catch (Exception e) { problems.Add($"its round trip failed: {e.Message}"); }
        finally
        {
            try
            {
                var open = new RawAcl(GenericAcl.AclRevision, 1);
                open.InsertAce(0, new CommonAce(AceFlags.ContainerInherit | AceFlags.ObjectInherit, AceQualifier.AccessAllowed, Full, new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), false, null));
                if (Directory.Exists(dir)) Privileged.Do(() => Win.SetDacl(dir, open, protectedDacl: false));
                Directory.Delete(root, recursive: true);
            }
            catch { }
        }
        return problems;
    }

    // ----- Windows' own calls -----

    static class Win
    {
        const uint READ_CONTROL = 0x20000, WRITE_DAC = 0x40000, OPEN_EXISTING = 3, FILE_FLAG_BACKUP_SEMANTICS = 0x02000000, SHARE_ALL = 7;
        const int SE_FILE_OBJECT = 1;
        const uint OWNER = 0x1, DACL = 0x4, PROTECTED_DACL = 0x80000000, UNPROTECTED_DACL = 0x20000000;

        /// The owner and DACL as SDDL, through a handle opened with backup rights, so a folder that leaves the administrator out still reads.
        public static string GetSddl(string path)
        {
            using var h = CreateFileW(path, READ_CONTROL, SHARE_ALL, IntPtr.Zero, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, IntPtr.Zero);
            if (h.IsInvalid) throw new RigException($"Windows wouldn't open {path} to read its permissions (error {Marshal.GetLastWin32Error()}).");
            int err = GetSecurityInfo(h, SE_FILE_OBJECT, OWNER | DACL, out _, out _, out _, out _, out IntPtr sd);
            if (err != 0) throw new RigException($"Windows didn't give {path}'s permissions (error {err}).");
            try
            {
                if (!ConvertSecurityDescriptorToStringSecurityDescriptorW(sd, 1, OWNER | DACL, out IntPtr text, out _)) throw new RigException("Windows didn't write the permissions out.");
                try { return Marshal.PtrToStringUni(text)!; } finally { LocalFree(text); }
            }
            finally { LocalFree(sd); }
        }

        /// Writes the folder's DACL. By name first, so what inside takes permissions from the folder follows; if Windows can't
        /// reach everything inside that way, through the folder's own handle, and says so (false).
        public static bool SetDacl(string path, RawAcl acl, bool protectedDacl)
        {
            var bytes = new byte[acl.BinaryLength];
            acl.GetBinaryForm(bytes, 0);
            var pin = GCHandle.Alloc(bytes, GCHandleType.Pinned);
            try
            {
                uint info = DACL | (protectedDacl ? PROTECTED_DACL : UNPROTECTED_DACL);
                int err = SetNamedSecurityInfoW(path, SE_FILE_OBJECT, info, IntPtr.Zero, IntPtr.Zero, pin.AddrOfPinnedObject(), IntPtr.Zero);
                if (err == 0) return true;
                using var h = CreateFileW(path, WRITE_DAC | READ_CONTROL, SHARE_ALL, IntPtr.Zero, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, IntPtr.Zero);
                if (h.IsInvalid) throw new RigException($"Windows wouldn't change {path}'s permissions (error {err}). Nothing changed.");
                int again = SetSecurityInfo(h, SE_FILE_OBJECT, info, IntPtr.Zero, IntPtr.Zero, pin.AddrOfPinnedObject(), IntPtr.Zero);
                if (again != 0) throw new RigException($"Windows wouldn't change {path}'s permissions (error {again}). Nothing changed.");
                return false;
            }
            finally { pin.Free(); }
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr sa, uint disposition, uint flags, IntPtr template);
        [DllImport("advapi32.dll")] static extern int GetSecurityInfo(Microsoft.Win32.SafeHandles.SafeFileHandle h, int type, uint info, out IntPtr owner, out IntPtr group, out IntPtr dacl, out IntPtr sacl, out IntPtr sd);
        [DllImport("advapi32.dll")] static extern int SetSecurityInfo(Microsoft.Win32.SafeHandles.SafeFileHandle h, int type, uint info, IntPtr owner, IntPtr group, IntPtr dacl, IntPtr sacl);
        [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern int SetNamedSecurityInfoW(string name, int type, uint info, IntPtr owner, IntPtr group, IntPtr dacl, IntPtr sacl);
        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool ConvertSecurityDescriptorToStringSecurityDescriptorW(IntPtr sd, uint revision, uint info, out IntPtr text, out uint length);
        [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
    }
}

/// Windows' backup and restore rights on this thread alone, while one piece of work runs: an administrator holds them but
/// they start turned off, and the helper turns them on for nothing else.
public static class Privileged
{
    public static T Do<T>(Func<T> work)
    {
        if (!ImpersonateSelf(2)) throw new RigException("Rig couldn't take its own Windows rights for this.");
        try
        {
            if (!OpenThreadToken(GetCurrentThread(), 0x0020 | 0x0008, false, out IntPtr token)) throw new RigException("Rig couldn't read its own Windows rights.");
            try
            {
                foreach (var name in new[] { "SeBackupPrivilege", "SeRestorePrivilege" })
                {
                    if (!LookupPrivilegeValueW(null, name, out long luid)) continue;
                    var p = new TokenPrivilege { Count = 1, Luid = luid, Attributes = 0x2 };
                    AdjustTokenPrivileges(token, false, ref p, Marshal.SizeOf<TokenPrivilege>(), IntPtr.Zero, IntPtr.Zero);
                }
            }
            finally { CloseHandle(token); }
            return work();
        }
        finally { RevertToSelf(); }
    }

    public static void Do(Action work) => Do(() => { work(); return 0; });

    [StructLayout(LayoutKind.Sequential, Pack = 4)] struct TokenPrivilege { public int Count; public long Luid; public int Attributes; }
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool ImpersonateSelf(int level);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool RevertToSelf();
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenThreadToken(IntPtr thread, uint access, bool openAsSelf, out IntPtr token);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentThread();
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool LookupPrivilegeValueW(string? system, string name, out long luid);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool AdjustTokenPrivileges(IntPtr token, bool disableAll, ref TokenPrivilege state, int length, IntPtr previous, IntPtr returned);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
}
