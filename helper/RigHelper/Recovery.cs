// Whether the PC can be recovered, in the shape of Rig's RecoveryFacts
// (packages/core/src/recovery.ts): restore points (how many, the newest,
// System Protection per fixed drive) and drive encryption per volume, with the
// kinds of key that unlock it and whether Windows saved the recovery key to a
// Microsoft account. Read here in C#, never through a command: the shared
// rules refuse BitLocker's cmdlets because they can show the key.
//
// No key is ever read. Only GetKeyProtectors and GetKeyProtectorType are
// called, which answer with protector ids and kinds; nothing here asks for a
// protector's password or key, and the ids aren't kept or sent. Only reads,
// each part is left out when Windows doesn't answer, and nothing here throws.
// Read with the safety facts (Security.cs), so it's kept as long as they are.

using System.Diagnostics;
using System.Diagnostics.Eventing.Reader;
using System.Globalization;
using System.Management;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static class Recovery
{
    static readonly TimeSpan QueryTimeout = TimeSpan.FromSeconds(5);
    const string EncryptionScope = @"root\cimv2\Security\MicrosoftVolumeEncryption";
    /// Where System Protection lists the volumes it protects, one "\\?\Volume{...}\:(C%3A)" each.
    const string SppClients = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\SPP\Clients";
    const string SppSystemRestore = "{09F7EDC5-294E-4180-AF6A-FB0E6A0E9513}";
    const string BitLockerLog = "Microsoft-Windows-BitLocker/BitLocker Management";
    /// The event BitLocker logs when it saved a volume's recovery information to an account online.
    const int SavedOnline = 845;

    public static object ReadNow() => new
    {
        restorePoints = RestorePoints(),
        encryption = Encryption(),
    };

    // ----- WMI -----

    static List<ManagementObject>? Query(string scope, string wql)
    {
        try
        {
            var options = new System.Management.EnumerationOptions { Timeout = QueryTimeout, ReturnImmediately = true, Rewindable = false };
            using var s = new ManagementObjectSearcher(new ManagementScope(scope), new ObjectQuery(wql), options);
            using var found = s.Get();
            return found.Cast<ManagementObject>().ToList();
        }
        catch { return null; }
    }

    static object? Prop(ManagementBaseObject o, string name)
    {
        try { return o[name]; } catch { return null; }
    }

    static long? Number(object? v)
    {
        try { return v == null ? null : Convert.ToInt64(v, CultureInfo.InvariantCulture); } catch { return null; }
    }

    // ----- Restore points -----

    /// The most restore points the list sends, newest first: Windows rarely keeps more.
    public const int MaxPoints = 30;
    const string SystemRestoreKey = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore";

    static object? RestorePoints()
    {
        int? count = null;
        long? newest = null;
        List<object>? list = null;
        var points = Query(@"root\default", "SELECT SequenceNumber, CreationTime, Description, RestorePointType FROM SystemRestore");
        if (points != null)
        {
            count = points.Count;
            var read = new List<(long Seq, long At, string Name, long? Type)>();
            foreach (var p in points)
            {
                try
                {
                    long t = new DateTimeOffset(ManagementDateTimeConverter.ToDateTime(Prop(p, "CreationTime")?.ToString() ?? "")).ToUnixTimeMilliseconds();
                    if (newest == null || t > newest) newest = t;
                    if (Number(Prop(p, "SequenceNumber")) is long seq) read.Add((seq, t, Clip(Prop(p, "Description")?.ToString() ?? ""), Number(Prop(p, "RestorePointType"))));
                }
                catch { }
                p.Dispose();
            }
            list = read.OrderByDescending(r => r.Seq).Take(MaxPoints)
                .Select(r => (object)new { seq = r.Seq, at = r.At, name = r.Name, type = r.Type }).ToList();
        }
        var drives = Protection();
        if (count == null && drives == null) return null;
        return new { count, newestAt = newest, drives, points = list, space = Space(), everyMinutes = EveryMinutes() };
    }

    /// A description other programs wrote: kept short and on one line.
    public static string Clip(string s)
    {
        var t = new string(s.Where(c => !char.IsControl(c)).ToArray()).Trim();
        return t.Length > 120 ? t[..120] : t;
    }

    /// SystemRestorePointCreationFrequency, in minutes, when it's set; null means Windows' own 24 hours.
    public static long? EveryMinutes()
    {
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey(SystemRestoreKey);
            return k?.GetValue("SystemRestorePointCreationFrequency") is int m ? (uint)m : null;
        }
        catch { return null; }
    }

    /// Win32_ShadowStorage's MaxSpace when Windows set no limit.
    const ulong NoLimit = ulong.MaxValue;

    /// Whether a shadow storage's Volume reference, Win32_Volume.DeviceID="\\\\?\\Volume{...}\\" with its backslashes
    /// doubled, names this volume's DeviceID.
    public static bool OnVolume(string reference, string id)
    {
        var m = Regex.Match(reference, "DeviceID=\"(.*)\"");
        return m.Success && id.Length > 0 && string.Equals(m.Groups[1].Value.Replace(@"\\", @"\"), id, StringComparison.OrdinalIgnoreCase);
    }

    /// The space set aside for restore points on the drive Windows is on: what they use, the most they may use, and the
    /// drive's size. Null when there is none (System Protection never set any aside) or Windows didn't answer.
    static object? Space()
    {
        try
        {
            string sys = (Environment.GetEnvironmentVariable("SystemDrive") ?? "C:").TrimEnd('\\').ToUpperInvariant();
            if (!Regex.IsMatch(sys, @"^[A-Z]:\z")) return null;
            var vol = Query(@"root\cimv2", $"SELECT DeviceID, Capacity FROM Win32_Volume WHERE DriveLetter = '{sys}'")?.FirstOrDefault();
            if (vol == null) return null;
            string id = Prop(vol, "DeviceID")?.ToString() ?? "";
            long? size = Number(Prop(vol, "Capacity"));
            vol.Dispose();
            if (id.Length == 0) return null;
            var all = Query(@"root\cimv2", "SELECT Volume, UsedSpace, MaxSpace FROM Win32_ShadowStorage");
            if (all == null) return null;
            object? found = null;
            foreach (var s in all)
            {
                if (found == null && OnVolume(Prop(s, "Volume")?.ToString() ?? "", id) && Number(Prop(s, "UsedSpace")) is long used)
                {
                    ulong max = Prop(s, "MaxSpace") is object m ? Convert.ToUInt64(m, CultureInfo.InvariantCulture) : NoLimit;
                    found = max == NoLimit
                        ? new { usedBytes = used, noLimit = true, driveBytes = size }
                        : new { usedBytes = used, maxBytes = (long)Math.Min(max, long.MaxValue), driveBytes = size };
                }
                s.Dispose();
            }
            return found;
        }
        catch { return null; }
    }

    /// System Protection on or off for each fixed drive. Null when the list couldn't be read.
    static List<object>? Protection()
    {
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey(SppClients);
            var on = ProtectedDrives(k?.GetValue(SppSystemRestore) as string[] ?? Array.Empty<string>());
            return DriveInfo.GetDrives()
                .Where(d => d.DriveType == DriveType.Fixed && d.Name.Length >= 2)
                .Select(d => d.Name[..2].ToUpperInvariant())
                .Distinct()
                .Take(26)
                .Select(d => (object)new { drive = d, on = on.Contains(d) })
                .ToList();
        }
        catch { return null; }
    }

    /// The drive letters in System Protection's list: "(C%3A)" is C:.
    public static HashSet<string> ProtectedDrives(IEnumerable<string> entries)
    {
        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var e in entries)
        {
            var m = Regex.Match(e ?? "", @"\(([A-Za-z])%3A\)");
            if (m.Success) set.Add(m.Groups[1].Value.ToUpperInvariant() + ":");
        }
        return set;
    }

    // ----- Drive encryption -----

    static List<object>? Encryption()
    {
        // SELECT * so a property an older Windows lacks (ConversionStatus) doesn't fail the whole query.
        var volumes = Query(EncryptionScope, "SELECT * FROM Win32_EncryptableVolume");
        if (volumes == null) return null;
        var saved = SavedToAccount();
        var list = new List<object>();
        foreach (var v in volumes)
        {
            using (v)
            {
                string drive = (Prop(v, "DriveLetter")?.ToString() ?? "").Trim().ToUpperInvariant();
                if (!Regex.IsMatch(drive, "^[A-Z]:$") || list.Count >= 26) continue;
                var protectors = Protectors(v);
                list.Add(new
                {
                    drive,
                    state = State(Number(Prop(v, "ProtectionStatus")), Number(Prop(v, "ConversionStatus"))),
                    protectors,
                    microsoftAccount = saved != null && saved.Contains(drive) ? true : (bool?)null,
                });
            }
        }
        return list;
    }

    /// ProtectionStatus 1 is on. Off with the drive still encrypted, or part way, means protection is paused.
    public static string State(long? protection, long? conversion) => protection switch
    {
        1 => "on",
        _ when conversion is > 0 => "paused",
        _ => "off",
    };

    /// The kinds of key that unlock a volume, from GetKeyProtectorType. Only kinds: never a key or a password.
    /// Null when Windows didn't answer, so a failed read never shows as a drive with no recovery key.
    static List<string>? Protectors(ManagementObject v)
    {
        try
        {
            using var args = v.GetMethodParameters("GetKeyProtectors");
            args["KeyProtectorType"] = 0u;
            using var got = v.InvokeMethod("GetKeyProtectors", args, null);
            if (got?["VolumeKeyProtectorID"] is not string[] ids) return null;
            var kinds = new List<string>();
            bool missed = false;
            foreach (var id in ids.Take(16))
            {
                try
                {
                    using var a = v.GetMethodParameters("GetKeyProtectorType");
                    a["VolumeKeyProtectorID"] = id;
                    using var t = v.InvokeMethod("GetKeyProtectorType", a, null);
                    string kind = Kind(Number(t?["KeyProtectorType"]));
                    if (!kinds.Contains(kind)) kinds.Add(kind);
                }
                catch { missed = true; }
            }
            return Known(kinds, missed);
        }
        catch { return null; }
    }

    /// With one protector unread, the list is only known if it already holds the recovery key.
    public static List<string>? Known(List<string> kinds, bool missed) => missed && !kinds.Contains("recovery-key") ? null : kinds;

    /// Win32_EncryptableVolume's key protector types, as recovery.ts names them. 3 is the 48-digit recovery key.
    public static string Kind(long? type) => type switch
    {
        1 => "tpm",
        2 => "startup-key",
        3 => "recovery-key",
        4 => "tpm-pin",
        5 => "tpm-startup-key",
        6 => "tpm-pin-startup-key",
        7 or 9 => "certificate",
        8 => "password",
        10 => "account",
        _ => "other",
    };

    /// The drives whose recovery key BitLocker logged saving to a Microsoft account. Null when its log couldn't be read.
    /// The message is in Windows' language, so a drive missing here is reported as not known, never as not saved.
    static HashSet<string>? SavedToAccount()
    {
        try
        {
            var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            using var reader = new EventLogReader(new EventLogQuery(BitLockerLog, PathType.LogName, $"*[System[EventID={SavedOnline}]]") { ReverseDirection = true });
            for (int seen = 0; seen < 200; seen++)
            {
                using var rec = reader.ReadEvent();
                if (rec == null) break;
                string text;
                try { text = rec.FormatDescription() ?? ""; } catch { continue; }
                foreach (var d in SavedDrives(text)) set.Add(d);
            }
            return set;
        }
        catch { return null; }
    }

    /// The drive a "saved to your Microsoft account" message names. A work or school account's message names neither.
    public static IEnumerable<string> SavedDrives(string message)
    {
        if (!message.Contains("Microsoft account", StringComparison.OrdinalIgnoreCase)) yield break;
        var m = Regex.Match(message, @"\b([A-Za-z]):");
        if (m.Success) yield return m.Groups[1].Value.ToUpperInvariant() + ":";
    }

    // ----- Self-test -----

    /// The parts that don't need Windows to answer, and how long the whole read takes on this PC.
    public static IEnumerable<string> SelfChecks()
    {
        var on = ProtectedDrives(new[] { @"\\?\Volume{1b2c}\:(C%3A)", @"\\?\Volume{9f}\:(d%3A)", "junk" });
        if (!on.SetEquals(new[] { "C:", "D:" })) yield return "System Protection's drive list read wrong";
        if (State(1, 1) != "on" || State(0, 0) != "off" || State(0, 1) != "paused" || State(null, null) != "off") yield return "a drive's encryption state read wrong";
        if (Kind(3) != "recovery-key" || Kind(1) != "tpm" || Kind(4) != "tpm-pin" || Kind(null) != "other") yield return "a key protector's kind read wrong";
        if (Known(new List<string> { "tpm" }, true) != null || Known(new List<string> { "tpm", "recovery-key" }, true) == null || Known(new List<string>(), false) == null) yield return "a protector that didn't read showed as no recovery key";
        if (!SavedDrives("BitLocker Drive Encryption recovery information for volume C: was backed up successfully to your Microsoft account.").SequenceEqual(new[] { "C:" })) yield return "a saved recovery key wasn't seen";
        if (SavedDrives("BitLocker Drive Encryption recovery information for volume C: was backed up successfully to your Azure AD.").Any()) yield return "a work account's backup read as a Microsoft account";
        if (!OnVolume(@"\\.\root\cimv2:Win32_Volume.DeviceID=""\\\\?\\Volume{1b2c}\\""", @"\\?\Volume{1b2c}\") || OnVolume(@"Win32_Volume.DeviceID=""\\\\?\\Volume{9f}\\""", @"\\?\Volume{1b2c}\"))
            yield return "a shadow storage's volume read wrong";
        if (Clip("Installed\r\nApp " + new string('x', 200)).Length != 120 || Clip(" Windows Update\t") != "Windows Update") yield return "a restore point's description wasn't kept short and on one line";
        // The first read of the space can start Windows' shadow copy service; the read after it is the one that counts.
        Space();
        var clock = Stopwatch.StartNew();
        ReadNow();
        if (clock.ElapsedMilliseconds > 500) yield return $"the recovery read took {clock.ElapsedMilliseconds} ms";
    }
}
