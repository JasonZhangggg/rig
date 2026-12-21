// Forgets one paired Bluetooth device: the native op `bluetoothForget` (BluetoothForgetOp in
// packages/core/src/deviceActions.ts).
//
// The op carries only the device's address. The worker, as the person, finds the paired device with that address in
// Windows' device list (BTHENUM\DEV_<address> or BTHLE\DEV_<address>) and has Windows forget it with
// BluetoothRemoveDevice, the call Windows' own Bluetooth page makes. It can't be undone: the device is paired again from
// Windows' Bluetooth page, in pairing mode, so the step is tier 3 with no Undo.

using System.Management;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

sealed class BluetoothForgetStep : INativeStep
{
    public const string OpName = "bluetoothForget";
    public const string NoUndo = "Rig can't pair it again: pair it again from Windows' Bluetooth page, with the device in pairing mode.";
    public string Name => OpName;

    [DllImport("bthprops.cpl", SetLastError = true)] static extern uint BluetoothRemoveDevice(ref ulong address);

    static string Address(JsonObject op) => op["address"] is JsonValue v && v.TryGetValue(out string? s) ? s : "";

    /// The address as the op keeps it: 12 hex digits in capitals, separators dropped.
    internal static string? Canonical(string raw)
    {
        string a = raw.Replace(":", "").Replace("-", "").Trim().ToUpperInvariant();
        return Regex.IsMatch(a, @"^[0-9A-F]{12}\z") && a != "000000000000" ? a : null;
    }

    public NativeCheck Check(JsonObject op)
    {
        string a = Canonical(Address(op)) ?? throw new RigException("address must be the device's Bluetooth address, 12 hex digits like A0B1C2D3E4F5.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["address"] = a }, 3, ["Rig can't pair it again for you: you do that from Windows' Bluetooth page, with the device in pairing mode."], []);
    }

    /// A paired device's own entry in Windows' device list with this address, or null.
    internal static bool IsPairedId(string id, string address) =>
        Regex.IsMatch(id, $@"^BTH(ENUM|LE)\\DEV_{address}\\", RegexOptions.IgnoreCase);

    /// The name of the paired device with this address, or null when Windows lists none now.
    static string? PairedName(string address)
    {
        try
        {
            using var s = new ManagementObjectSearcher(new ManagementScope(@"root\cimv2"), new ObjectQuery("SELECT Name, PNPDeviceID, Present FROM Win32_PnPEntity WHERE PNPClass = 'Bluetooth'"), new System.Management.EnumerationOptions { Timeout = TimeSpan.FromSeconds(10) });
            foreach (ManagementBaseObject o in s.Get())
            {
                using (o)
                {
                    if (o["Present"] is false || o["PNPDeviceID"]?.ToString() is not string id || !IsPairedId(id, address)) continue;
                    return (o["Name"]?.ToString() ?? "").Replace('\n', ' ').Trim() is { Length: > 0 } n ? n : "A Bluetooth device";
                }
            }
        }
        catch (Exception e) when (e is ManagementException or COMException) { throw new RigException("Windows' device list didn't answer, so Rig can't find the device."); }
        return null;
    }

    public string Preview(JsonObject op) => PairedName(Address(op)) is string n ? $"Paired: {n}" : "Not paired";

    public JsonObject Apply(JsonObject op)
    {
        string a = Address(op);
        if (PairedName(a) == null) throw new RigException("Windows doesn't list this device as paired now, so there's nothing to forget.");
        ulong address = Convert.ToUInt64(a, 16);
        uint code = BluetoothRemoveDevice(ref address);
        if (code == 1168) throw new RigException("Windows couldn't find this device among its paired ones. Remove it in Settings, Bluetooth & devices instead.");
        if (code != 0) throw new RigException($"Windows didn't forget the device (code {code}). Remove it in Settings, Bluetooth & devices instead.");
        return new JsonObject();
    }

    public string? Verify(JsonObject op)
    {
        // Windows takes a moment to drop the device from its list.
        for (int i = 0; i < 10; i++)
        {
            if (PairedName(Address(op)) == null) return null;
            Thread.Sleep(500);
        }
        return "Windows still lists the device as paired. Remove it in Settings, Bluetooth & devices.";
    }

    public void Undo(JsonObject op, JsonObject back) => throw new RigException(NoUndo);

    /// For --selftest: the check keeps only the address and refuses anything else, and reading a made-up address finds nothing.
    public static IEnumerable<string> SelfChecks()
    {
        var step = new BluetoothForgetStep();
        var problems = new List<string>();
        try
        {
            var kept = step.Check(new JsonObject { ["name"] = OpName, ["address"] = "a0:b1:c2:d3:e4:f5", ["extra"] = true });
            if (kept.Tier != 3 || kept.Op.Count != 2 || kept.Op["address"]!.GetValue<string>() != "A0B1C2D3E4F5") problems.Add("bluetoothForget's check kept more than the address, or isn't tier 3");
            foreach (var bad in new[] { "", "A0B1C2D3E4", "000000000000", "ZZB1C2D3E4F5", "A0B1C2D3E4F5;" })
            {
                try { step.Check(new JsonObject { ["name"] = OpName, ["address"] = bad }); problems.Add($"bluetoothForget took the address '{bad}'"); }
                catch (RigException) { }
            }
            if (!IsPairedId(@"BTHENUM\DEV_A0B1C2D3E4F5\7&2D3B5A8&0&BLUETOOTHDEVICE_A0B1C2D3E4F5", "A0B1C2D3E4F5") || !IsPairedId(@"BTHLE\Dev_a0b1c2d3e4f5\8&1", "A0B1C2D3E4F5")
                || IsPairedId(@"BTHENUM\{0000111E-0000-1000-8000-00805F9B34FB}_LOCALMFG&0002\7&1&A0B1C2D3E4F5_C00000000", "A0B1C2D3E4F5") || IsPairedId(@"USB\VID_8087&PID_0033\5&1", "A0B1C2D3E4F5"))
                problems.Add("telling a paired Bluetooth device's own entry is off");
            if (step.Preview(new JsonObject { ["name"] = OpName, ["address"] = "0A0B0C0D0E0F" }) != "Not paired") problems.Add("bluetoothForget found a made-up device paired");
            try { step.Undo(kept.Op, []); problems.Add("bluetoothForget's undo didn't refuse"); } catch (RigException) { }
        }
        catch (Exception e) { problems.Add($"bluetoothForget self-test hit a problem: {e.Message}"); }
        return problems;
    }
}
