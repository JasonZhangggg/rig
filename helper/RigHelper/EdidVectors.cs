// Four real screens' EDIDs, to hold the reader in Edid.cs to: an ASUS PG32UCDM (4K 240 Hz OLED) and a Samsung laptop panel
// (ATNA40CU07) on DisplayPort, an LG TV on HDMI 2.1, and a Lenovo R45w (5120 x 1440), whose real size is only in its last
// block. From github.com/linuxhw/EDID (CC BY 4.0), with the serial numbers taken out. What each should read as is
// edid-decode's answer for the same bytes.

using System.Text.Json.Nodes;

namespace Rig.Helper;

static class EdidVectors
{
    const string Oled =
        "00FFFFFFFFFFFF0006B3F2320000000020220104B54628783B0AD5AF4E3EB5240E5054254A008140818081C0A940D1C00101010101014DD000A0F0703E803020" +
        "3500BB8B2100001A000000FD0C30F0FFFFEA010A202020202020000000FC00504733325543444D0A20202020000000FF005249475445535430310A202020021F" +
        "020344F154767561605F5E5D3F40101F2221200413121103022309070783010000E305C000E60605018B4D01E200EA741A0000030330F000A08B014D01F00000" +
        "00008900565E00A0A0A0295030203500BB8B2100001AB8BC0050A0A0555008206800BB8B2100001A0000000000000000000000000000000000000000000000EB" +
        "7012790300030164CA9C0104FF099F002F801F009F05B20002000400CEAC0104FF0E9F006F801F006F087E0076000400E7610104FF0E9F002F801F006F086800" +
        "02000400EF8E0304FF0E9F002F801F006F080C01020004005FE400047F07B3003F803F0037044F0002000400000000000000000000000000000000000000E490";

    const string Laptop =
        "00FFFFFFFFFFFF004C8389410000000000210104B51E1378030CF1AE523CB9230C4E5200000001010101010101010101010101010101E9FF4064B00820702008" +
        "88002EBD1000001B000000FD003078DBDB420100000000000000000000000000000000000000000000000000000000FE0041544E413430435530372D302001DA" +
        "02031E00E3058000E6060501706007721A00000303307800A4700700007800000000000000000000000000000000000000000000000000000000000000000000" +
        "000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000DF";

    const string Tv =
        "00FFFFFFFFFFFF001E6D8481000000000121010380A05A780AEE91A3544C99260F5054A1080031404540614071408180D1C00101010108E80030F2705A80B058" +
        "8A0040846300001E6FC200A0A0A055503020350040846300001E000000FD0018781EFF77000A202020202020000000FC004C472054562053534352320A2001EA" +
        "02035FF15D616076756665DBDA101F04130514030212202122155D5E5F6263643F40230957076E030C003000B8442C0080010203046DD85DC40178806B433078" +
        "D33305E200CFE305C000E3060D01E20FFF6D1A000002015A7800000000000000000000000000000000000000000000000000000000000000000000000000002D";

    const string Wide =
        "00FFFFFFFFFFFF0030AEB1670000000002230103806D1F782A6485AA5149A7240E50542DCF80D1C0B300950081808140810081C00101565E00A0A0A029503020" +
        "35003F324100001A000000FF005249475445535430310A202020000000FD0030A51EF782000A202020202020000000FC00523435772D33300A202020202003CC" +
        "F0027000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000" +
        "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000009E" +
        "020345F14C5A593F901F13121104030201230907078301000067030C002000384467D85DC4017880606D1A0000020330A5E604662C0000E305C000E606050166" +
        "6601E200CAF8E300A0A0A03250302098043F324100001E70C200A0A0A05550302035003F324100001A0474801871382D40582C45003F324100001E000000005F" +
        "701279060003016492B80089FF139F002F801F009F05330005000700BEFB0189FF139F002F803F009F053300050007001FBB0109FF139F002F801F009F053300" +
        "0500070044710109FF139F002F801F009F05330005000700A2030109FF099F002F801F009F05280003000400000000000000000000000000000000000000AF90";

    static FactSheet Sheet(string hex, string name, uint tech, bool nvidia)
    {
        var raw = Convert.FromHexString(hex);
        var s = new FactSheet("display", "test", name);
        ScreenFacts.Itself(s, Edid.Parse(raw)!, raw, name);
        ScreenFacts.Rest(s, tech, nvidia, null, true);
        return s;
    }

    static string Said(FactSheet s, string field) => s.Facts["display." + field] is JsonValue v ? v.ToString() : s.Facts["display." + field]["say"]?.ToString() ?? s.Facts["display." + field].ToJsonString();

    internal static IEnumerable<string> Checks()
    {
        (string Hex, string Name, uint Tech, (string Field, string Want)[] Wants)[] all =
        [
            (Oled, "PG32UCDM", 10, [("maker", "ASUS"), ("model", "PG32UCDM"), ("id", "AUS32F2"), ("serial", "RIGTEST01"), ("made", "Week 32, 2024"), ("size", "31.6 inches"), ("area", "699 × 395 mm"), ("native", "3840 × 2160"), ("range", "48 to 240 Hz"),
                ("adaptive", "Yes, 48 to 240 Hz"), ("panelBits", "10-bit"), ("gamma", "2.2"), ("hdrKinds", "HDR10"), ("nits", "1,015 nits"), ("frameNits", "265 nits"), ("minNits", "Under 0.001 nits"), ("dolby", "false"), ("lines", "510 kHz"), ("maxPixel", "2340"),
                ("edid", "1.4"), ("blocks", "3 blocks of 128 bytes: the first, CTA-861, DisplayID 1.2"), ("tmds", "Only on HDMI")]),
            (Laptop, "Built-in screen", 11, [("maker", "Samsung Display"), ("model", "ATNA40CU07-0"), ("panelPart", "ATNA40CU07-0"), ("made", "2023"), ("size", "14.0 inches"), ("native", "2880 × 1800"), ("range", "48 to 120 Hz"), ("freesync", "48 to 120 Hz"), ("nits", "566 nits"), ("frameNits", "400 nits"), ("minNits", "0.004 nits")]),
            (Tv, "LG TV SSCR2", 5, [("maker", "LG"), ("native", "3840 × 2160"), ("size", "This screen doesn't say. TVs often don't"), ("hdmiVrr", "48 to 120 Hz"), ("tmds", "48 Gb/s over 4 lanes (HDMI 2.1)"), ("linkMax", "48 Gb/s over 4 lanes (HDMI 2.1)"), ("link", "HDMI doesn't tell a PC how fast the cable runs"), ("dolby", "false")]),
            (Wide, "R45w-30", 5, [("maker", "Lenovo"), ("native", "5120 × 1440"), ("size", "44.5 inches")]),
        ];
        foreach (var (hex, name, tech, wants) in all)
        {
            var s = Sheet(hex, name, tech, false);
            foreach (var (field, want) in wants) if (Said(s, field) != want) yield return $"{name}'s {field} read \"{Said(s, field)}\", not \"{want}\"";
        }
        if (Edid.Parse(Convert.FromHexString(Oled))!.Best is not { Width: 3840, Height: 2160, Hz: > 240 and < 240.1, PixelKhz: 2_332_000 }) yield return "a screen's fastest mode read wrong";
        if (Edid.Parse([]) != null || Edid.Parse(new byte[128]) != null) yield return "an empty EDID was read";
        // Cut short anywhere and with any byte wrong, it answers or says nothing, and never fails.
        string? broke = null;
        foreach (string hex in new[] { Oled, Laptop, Tv, Wide })
        {
            var good = Convert.FromHexString(hex);
            for (int i = 0; i < good.Length && broke == null; i++)
                try
                {
                    Edid.Parse(good.AsSpan(0, i));
                    foreach (byte bad in new byte[] { 0, 1, 127, 128, 255 }) { var b = (byte[])good.Clone(); b[i] = bad; Edid.Parse(b); }
                }
                catch (Exception e) { broke = $"a damaged EDID broke the reader at byte {i}: {e.GetType().Name}"; }
        }
        if (broke != null) yield return broke;
        if (NvApi.LinkWords(0x1E, 4) != "HBR3, 4 lanes (32.4 Gb/s)" || NvApi.LinkWords(0, 0) != null || NvApi.LinkWords(0x14, 3) != null) yield return "a DisplayPort link was written wrong";
        if (NvApi.GsyncWords(0b10011) != "Yes, as G-SYNC Compatible" || NvApi.GsyncWords(0b10101) != "G-SYNC, with NVIDIA's own chip inside" || !NvApi.GsyncWords(0).StartsWith("No", StringComparison.Ordinal)) yield return "a screen's G-SYNC was told wrong";
    }
}
