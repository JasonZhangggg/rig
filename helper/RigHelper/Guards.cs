// What no rule can know, checked on this PC before a red card is shown and
// again before it runs (the rules' `guard`): that a disk or drive a command
// erases or re-divides isn't the one Windows runs from, the partition Windows
// starts from, or the drive that holds Rig's own data; and that a local
// account a command renames or turns off isn't an administrator or the
// person's own. Anything it can't read is refused: a guard never guesses.
//
// It also looks at the program an unknown command would run, or that a change
// would have Windows start later: a file whose own details say it is a program
// Rig has rules for, under another name, is refused, and so is a service's
// program that anyone signed in could swap for another.
//
// It also keeps the copy of the boot settings a bcdedit change is undone
// with: `bcdedit /export` before the change, `bcdedit /import` to put it back.

using System.Diagnostics;
using System.Management;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32;

namespace Rig.Helper;

public static class Guards
{
    /// One partition as Windows lists it. `Boot`: Windows runs from it. `System`: this PC starts from it (the EFI or active partition).
    public sealed record Part(int Disk, char? Letter, bool Boot, bool System);

    public const string DisksUnread = "Rig couldn't read this PC's disks, so it can't be sure this leaves the drive Windows runs from alone. Nothing ran.";
    public const string AccountsUnread = "Rig couldn't read this PC's accounts, so it can't be sure this leaves administrators alone. Nothing ran.";
    public const string Unreadable = "Rig couldn't tell which disk, drive or account this would change, so it didn't offer it. Name it in full.";

    internal static Func<List<Part>?>? TestOnlyParts { get; set; }
    internal static Func<IReadOnlySet<char>>? TestOnlyOwn { get; set; }
    /// For a name: null when there is no such account, else whether it is an administrator or the person's own.
    internal static Func<string, string, bool?>? TestOnlyAccount { get; set; }

    static List<Part>? Parts()
    {
        if (TestOnlyParts != null) return TestOnlyParts();
        try
        {
            var options = new System.Management.EnumerationOptions { Timeout = TimeSpan.FromSeconds(20), ReturnImmediately = true, Rewindable = false };
            using var s = new ManagementObjectSearcher(new ManagementScope(@"root\Microsoft\Windows\Storage"), new ObjectQuery("SELECT DiskNumber, DriveLetter, IsBoot, IsSystem FROM MSFT_Partition"), options);
            using var found = s.Get();
            var list = new List<Part>();
            foreach (ManagementObject o in found.Cast<ManagementObject>())
            {
                using (o)
                {
                    char letter = o["DriveLetter"] is char c ? c : o["DriveLetter"] is ushort u ? (char)u : '\0';
                    list.Add(new Part(Convert.ToInt32(o["DiskNumber"]), char.IsAsciiLetter(letter) ? char.ToLowerInvariant(letter) : null, o["IsBoot"] is true, o["IsSystem"] is true));
                }
            }
            return list;
        }
        catch { return null; }
    }

    /// The drives Windows, Rig's data and Rig's own program are on.
    static IReadOnlySet<char> Own()
    {
        if (TestOnlyOwn != null) return TestOnlyOwn();
        var own = new HashSet<char>();
        void Add(string? path)
        {
            if (!string.IsNullOrEmpty(path) && path.Length >= 2 && path[1] == ':' && char.IsAsciiLetter(path[0])) own.Add(char.ToLowerInvariant(path[0]));
        }
        Add(Environment.SystemDirectory);
        Add(Environment.GetFolderPath(Environment.SpecialFolder.Windows));
        Add(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData));
        Add(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles));
        Add(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile));
        Add(AppContext.BaseDirectory);
        Add(Environment.ProcessPath);
        // Where Rig keeps what it downloads.
        own.Add('c');
        return own;
    }

    static bool? AccountProtected(string name, string personSid)
    {
        if (TestOnlyAccount != null) return TestOnlyAccount(name, personSid);
        if (!Accounts.Users().Any(u => string.Equals(u.Name, name, StringComparison.OrdinalIgnoreCase))) return null;
        var sid = (SecurityIdentifier)new NTAccount(Environment.MachineName, name).Translate(typeof(SecurityIdentifier));
        // Windows' own accounts (Administrator 500, Guest 501 and the others below 1000) count whatever group they are in:
        // turning one on lets someone in.
        bool builtIn = !int.TryParse(sid.Value[(sid.Value.LastIndexOf('-') + 1)..], out int rid) || rid < 1000;
        return sid.Value == personSid || builtIn || Accounts.Administrators().Contains(sid.Value);
    }

    /// What a program file says of itself. `Names`: its original and internal names. `Described`: its description and product.
    /// `OpenToAll`: someone who isn't an administrator may change the file or put another in its folder.
    public sealed record FileFacts(IReadOnlyList<string> Names, IReadOnlyList<string> Described, bool OpenToAll);

    /// For a path: null when there is no such file.
    internal static Func<string, FileFacts?>? TestOnlyFile { get; set; }

    // Administrators, SYSTEM, TrustedInstaller, and the owner's stand-in, which names no one by itself.
    static readonly HashSet<string> Trusted = ["S-1-5-32-544", "S-1-5-18", "S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464", "S-1-3-0"];
    const FileSystemRights Changes = FileSystemRights.WriteData | FileSystemRights.AppendData | FileSystemRights.WriteExtendedAttributes | FileSystemRights.WriteAttributes
        | FileSystemRights.Delete | FileSystemRights.DeleteSubdirectoriesAndFiles | FileSystemRights.ChangePermissions | FileSystemRights.TakeOwnership;

    static bool OpenToAll(FileSystemSecurity acl) =>
        acl.GetAccessRules(true, true, typeof(SecurityIdentifier)).Cast<FileSystemAccessRule>()
            .Any(r => r.AccessControlType == AccessControlType.Allow && (r.FileSystemRights & Changes) != 0 && !Trusted.Contains(r.IdentityReference.Value)
                // A rule that only passes down to what is made inside doesn't open the folder itself.
                && (r.PropagationFlags & PropagationFlags.InheritOnly) == 0);

    static FileFacts? Facts(string path)
    {
        if (TestOnlyFile != null) return TestOnlyFile(path);
        if (!File.Exists(path)) return null;
        var v = FileVersionInfo.GetVersionInfo(path);
        bool open;
        try
        {
            var file = new FileInfo(path);
            open = OpenToAll(file.GetAccessControl(AccessControlSections.Access)) || (file.Directory is DirectoryInfo dir && OpenToAll(dir.GetAccessControl(AccessControlSections.Access)));
        }
        // Rights that can't be read can't be trusted.
        catch (Exception e) when (e is UnauthorizedAccessException or IOException or InvalidOperationException or SystemException) { open = true; }
        // An internal name is often one plain word ("setup"), so it counts only when it is written as a program's file name.
        var names = new[] { v.OriginalFilename, v.InternalName?.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) == true ? v.InternalName : null }.OfType<string>().ToList();
        return new FileFacts(names, new[] { v.FileDescription, v.ProductName }.OfType<string>().ToList(), open);
    }

    static string Bare(string name)
    {
        string low = CommandCheck.Fold(name.Trim());
        low = low[(Math.Max(low.LastIndexOf('\\'), low.LastIndexOf('/')) + 1)..];
        foreach (string end in new[] { ".mui", ".exe", ".com", ".dll" }) if (low.EndsWith(end, StringComparison.Ordinal)) low = low[..^end.Length];
        return low;
    }

    /// Why Rig won't run this program, or have Windows start it later, or null. `kind`: "program" for one a command Rig doesn't
    /// know runs now, "later" for one Windows would start by itself, "service" for one it would start with full rights.
    /// `running`: the change is about to run, so a program that isn't there is no longer one a step before it may still install.
    public static string? Program(string place, string kind, bool running)
    {
        string path = place;
        FileFacts? facts;
        try
        {
            facts = Facts(path);
            // A plain name runs from Windows' own folder, or PowerShell's beside it.
            if (facts == null && kind == "program" && path.Contains(@"\system32\", StringComparison.Ordinal))
            {
                string name = path[(path.LastIndexOf('\\') + 1)..];
                foreach (string dir in new[] { Environment.SystemDirectory, Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0") })
                    if ((facts = Facts(Path.Combine(dir, name))) != null) break;
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException) { return $"Rig couldn't look at the program {place}, so it can't be sure what it is. Nothing ran."; }
        // A program that isn't there: PowerShell says so for one run now, and a startup entry or the person's own task would only fail to start.
        // One started with full rights must be there, or whatever is put at that path later would get them.
        if (facts == null)
            return kind != "service" || !running ? null : $"Rig couldn't find the program {place} on this PC, so it won't have Windows start it with full rights. Nothing ran.";
        string own = Bare(place);
        foreach (string n in facts.Names.Select(Bare).Where(n => n.Length > 0 && n != own))
            if (CommandCheck.KnownProgram(n) is string known)
                return $"The file {place} says it is really \"{known}\", a program Rig has its own rules for, under another name. Rig won't run it this way. Nothing ran.";
        if (facts.Described.FirstOrDefault(CommandCheck.HostDescribed) is string told)
            return $"The file {place} describes itself as \"{told}\": a script host or interpreter, which runs code the card can't show. Nothing ran.";
        if (kind == "service" && facts.OpenToAll)
            return $"Anyone signed in to this PC could swap the program {place} for another, and it would then run with full rights. Rig won't have Windows start it that way; install the app for all users first. Nothing ran.";
        return null;
    }

    /// Why Rig won't install this driver file, or null. One that says it is firmware flashes the BIOS, or a part's own
    /// firmware, at the next restart, which no command's text can show. A file that isn't there installs nothing.
    static string? Firmware(string path)
    {
        try
        {
            if (!File.Exists(path)) return null;
            if (new FileInfo(path).Length > 4 * 1024 * 1024) return $"The driver file {path} is too big for Rig to read, so it can't be sure it isn't a firmware update. Nothing ran.";
            string text = File.ReadAllText(path).ToLowerInvariant();
            return System.Text.RegularExpressions.Regex.IsMatch(text, @"^[ \t]*class[ \t]*=[ \t]*firmware", System.Text.RegularExpressions.RegexOptions.Multiline) || text.Contains("f2e7dd72-6468-4e36-b6f1-6488f42c1b52")
                ? $"The driver file {path} is a firmware (BIOS) update, which can stop this PC starting for good. Rig never installs those. Nothing ran."
                : null;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException or System.Security.SecurityException)
        {
            return $"Rig couldn't read the driver file {path}, so it can't be sure it isn't a firmware update. Nothing ran.";
        }
    }

    /// Why this step isn't offered or run on this PC, or null. `found` is every command the step's scripts hold. `running`:
    /// the change is about to run (not only shown).
    public static string? Check(IEnumerable<FoundCommand> found, string personSid, bool running = false)
    {
        var guards = found.Where(c => c.Script != "read").SelectMany(c => c.Guards ?? []).Distinct().ToList();
        if (guards.Count == 0) return null;
        if (guards.Contains("unreadable")) return Unreadable;

        // A task given an account or its rights may run with full rights, like a service.
        bool elevated = guards.Contains("elevated");
        foreach (string g in guards)
        {
            int colon = g.IndexOf(':');
            string kind = colon < 0 ? "" : g[..colon];
            if (kind is not ("program" or "later" or "service")) continue;
            if (Program(g[(colon + 1)..], kind == "later" && elevated ? "service" : kind, running) is string no) return no;
        }

        foreach (string g in guards.Where(g => g.StartsWith("inf:", StringComparison.Ordinal)))
            if (Firmware(g["inf:".Length..]) is string no) return no;

        if (guards.Any(g => g.StartsWith("disk:", StringComparison.Ordinal) || g.StartsWith("letter:", StringComparison.Ordinal)))
        {
            if (Parts() is not List<Part> parts) return DisksUnread;
            var own = Own();
            // Without Windows' own drive among them, the list isn't one to trust.
            if (!parts.Any(p => p.Letter is char l && own.Contains(l)) || !parts.Any(p => p.Boot)) return DisksUnread;
            var ownDisks = parts.Where(p => p.Boot || p.System || (p.Letter is char l && own.Contains(l))).Select(p => p.Disk).ToHashSet();
            foreach (string g in guards)
            {
                string value = g[(g.IndexOf(':') + 1)..];
                if (g.StartsWith("disk:", StringComparison.Ordinal))
                {
                    if (value.Length is 0 or > 2 || !value.All(char.IsAsciiDigit)) return Unreadable;
                    int disk = int.Parse(value);
                    if (ownDisks.Contains(disk)) return $"Disk {disk} holds Windows, the part this PC starts from, or Rig's own data, so Rig won't erase or re-divide it. Nothing ran.";
                }
                else if (g.StartsWith("letter:", StringComparison.Ordinal))
                {
                    string v = value.TrimEnd(':');
                    if (v.Length != 1 || !char.IsAsciiLetter(v[0])) return Unreadable;
                    char letter = char.ToLowerInvariant(v[0]);
                    string drive = $"{char.ToUpperInvariant(letter)}:";
                    if (own.Contains(letter)) return $"Drive {drive} holds Windows or Rig's own data, so Rig won't erase or re-divide it. Nothing ran.";
                    var here = parts.Where(p => p.Letter == letter).ToList();
                    if (here.Count != 1) return $"Rig couldn't find drive {drive} among this PC's own disks, so it can't be sure what this would erase. Nothing ran.";
                    if (here[0].Boot || here[0].System) return $"Drive {drive} is the part this PC starts from, so Rig won't erase or re-divide it. Nothing ran.";
                }
            }
        }

        foreach (string g in guards.Where(g => g.StartsWith("account:", StringComparison.Ordinal)))
        {
            string name = g["account:".Length..];
            bool? held;
            try { held = AccountProtected(name, personSid); }
            catch { return AccountsUnread; }
            // No such account: the command changes nothing, as when an undo runs after the account is already gone.
            if (held == true) return $"The account \"{name}\" is an administrator on this PC, one of Windows' own accounts, or yours, so Rig won't rename it, turn it on or off, or remove it. Nothing ran.";
        }
        return null;
    }

    public static bool Bcd(IEnumerable<FoundCommand> found, string script) => found.Any(c => c.Script == script && c.Guards?.Contains("bcd") == true);

    // ----- The boot settings' copy -----

    public const string BcdCopy = "bcd.bak";
    internal static Func<string, string, bool>? TestOnlyBcdedit { get; set; }

    static bool Bcdedit(string verb, string file)
    {
        if (TestOnlyBcdedit != null) return TestOnlyBcdedit(verb, file);
        try
        {
            var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "bcdedit.exe")) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
            psi.ArgumentList.Add(verb);
            psi.ArgumentList.Add(file);
            using var p = Process.Start(psi);
            if (p == null) return false;
            var o = p.StandardOutput.ReadToEndAsync();
            var e = p.StandardError.ReadToEndAsync();
            if (!p.WaitForExit(60_000)) { try { p.Kill(); } catch { } return false; }
            return p.ExitCode == 0;
        }
        catch { return false; }
    }

    /// Saves a copy of the boot settings in the change's own folder. False when Windows didn't write one.
    public static bool ExportBcd(string dir)
    {
        string file = Path.Combine(dir, BcdCopy);
        return Bcdedit("/export", file) && (TestOnlyBcdedit != null || (File.Exists(file) && new FileInfo(file).Length > 0));
    }

    /// Puts the saved copy of the boot settings back.
    public static bool ImportBcd(string dir)
    {
        string file = Path.Combine(dir, BcdCopy);
        return (TestOnlyBcdedit != null || File.Exists(file)) && Bcdedit("/import", file);
    }

    /// A fingerprint of the boot settings as the registry holds them, or null when they can't be read. The never-list watch uses the same one.
    public static string? BootFingerprint()
    {
        try
        {
            using var bcd = Registry.LocalMachine.OpenSubKey("BCD00000000");
            if (bcd == null) return null;
            using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            void Walk(RegistryKey k)
            {
                foreach (string v in k.GetValueNames().OrderBy(x => x, StringComparer.Ordinal)) sha.AppendData(Encoding.UTF8.GetBytes($"{k.Name}|{v}|{TouchStates.ReadValue(k, v).ToJsonString()}\n"));
                foreach (string s in k.GetSubKeyNames().OrderBy(x => x, StringComparer.Ordinal)) { using var c = k.OpenSubKey(s); if (c != null) Walk(c); }
            }
            Walk(bcd);
            return Convert.ToHexString(sha.GetHashAndReset());
        }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { return null; }
    }
}
