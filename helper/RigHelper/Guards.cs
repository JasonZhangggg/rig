// What no rule can know, checked on this PC before a red card is shown and
// again before it runs (the rules' `guard`): that a disk or drive a command
// erases or re-divides isn't the one Windows runs from, the partition Windows
// starts from, or the drive that holds Rig's own data; and that a local
// account a command renames or turns off isn't an administrator or the
// person's own. Anything it can't read is refused: a guard never guesses.
//
// It also keeps the copy of the boot settings a bcdedit change is undone
// with: `bcdedit /export` before the change, `bcdedit /import` to put it back.

using System.Diagnostics;
using System.Management;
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

    /// Why this step isn't offered or run on this PC, or null. `found` is every command the step's scripts hold.
    public static string? Check(IEnumerable<FoundCommand> found, string personSid)
    {
        var guards = found.Where(c => c.Script != "read").SelectMany(c => c.Guards ?? []).Distinct().ToList();
        if (guards.Count == 0) return null;
        if (guards.Contains("unreadable")) return Unreadable;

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
