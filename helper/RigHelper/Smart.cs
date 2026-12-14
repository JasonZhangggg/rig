// A SATA drive's own SMART attributes, from the block the storage driver hands out (MSStorageDriver_ATAPISmartData's
// VendorSpecific). Sent raw: what each attribute means depends on the drive's maker, so core decodes them
// (packages/core/src/smart.ts), where the rules can be tested. No Windows calls here, so the self-test can check it.

using System.Text.RegularExpressions;

namespace Rig.Helper;

public static class Smart
{
    /// One attribute: its number, its current and worst normalized values (usually 1 to 100 or 253) and its raw counter.
    public record Attr(int Id, int Current, int Worst, long Raw);

    /// The block is two bytes of version, then up to 30 entries of 12 bytes: number, two flag bytes, current, worst,
    /// six bytes of raw value (least significant first) and one reserved byte. Number 0 is an empty entry.
    public static List<Attr> Attributes(byte[] data)
    {
        var list = new List<Attr>();
        for (int at = 2, n = 0; at + 12 <= data.Length && n < 30; at += 12, n++)
        {
            int id = data[at];
            if (id == 0) continue;
            long raw = 0;
            for (int b = 5; b >= 0; b--) raw = (raw << 8) | data[at + 5 + b];
            list.Add(new Attr(id, data[at + 3], data[at + 4], raw));
        }
        return list;
    }

    /// The driver names each drive by its PNPDeviceID with "_0" on the end.
    public static string PnpOf(string instanceName) => Regex.Replace(instanceName.Trim(), @"_\d+$", "");

    public static IEnumerable<string> SelfChecks()
    {
        var data = new byte[512];
        // Power-on hours 12,242 (0x2FD2) at 100/100, then attribute 202 at 55/55 with raw 45.
        byte[] hours = [9, 0x32, 0, 100, 100, 0xD2, 0x2F, 0, 0, 0, 0, 0];
        byte[] life = [202, 0x30, 0, 55, 55, 45, 0, 0, 0, 0, 0, 0];
        hours.CopyTo(data, 2);
        life.CopyTo(data, 14 + 12); // an empty entry between them
        var got = Attributes(data);
        if (got.Count != 2) yield return $"read {got.Count} SMART attributes from a block with 2";
        else
        {
            if (got[0] != new Attr(9, 100, 100, 12242)) yield return $"read power-on hours as {got[0]}";
            if (got[1] != new Attr(202, 55, 55, 45)) yield return $"read attribute 202 as {got[1]}";
        }
        byte[] big = [241, 0, 0, 100, 100, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0];
        var b = new byte[14];
        big.CopyTo(b, 2);
        if (Attributes(b).FirstOrDefault()?.Raw != 0x060504030201) yield return "read a six-byte raw value in the wrong order";
        if (PnpOf(@"SCSI\Disk&Ven_&Prod_CT500MX500SSD1\4&2a2b&0&010000_0") != @"SCSI\Disk&Ven_&Prod_CT500MX500SSD1\4&2a2b&0&010000") yield return "kept the driver's _0 on a drive's name";
    }
}
