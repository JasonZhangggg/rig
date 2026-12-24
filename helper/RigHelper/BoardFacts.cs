// The motherboard's sheet: what CPU-Z's Mainboard tab and HWiNFO's Motherboard, Bus and Ports trees show. The board
// describes itself in its SMBIOS table (SmBios.cs), Windows knows every device on PCI Express and USB (PciTree.cs,
// UsbTree.cs), and LibreHardwareMonitor finds the sensor chip. Names for PCI ids (the chipset) are core's
// (packages/core/src/sheet/derive/motherboard.ts).

using System.Globalization;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using LibreHardwareMonitor.Hardware;
using Microsoft.Win32;

namespace Rig.Helper;

public static class BoardFacts
{
    static T? Try<T>(Func<T?> read) { try { return read(); } catch (Exception) { return default; } }
    const string Unsaid = "The board doesn't say";

    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner)
    {
        var bios = Try(SmBios.Read);
        var pci = Try(PciTree.Read) ?? [];
        var board = bios?.First(2);
        string maker = board?.S(4) ?? "", model = board?.S(5) ?? "";
        var s = new FactSheet("motherboard", "board", $"{maker} {model}".Trim() is { Length: > 0 } n ? n : "Motherboard", main: true);
        if (bios == null) { Direct(s, pci, []); s.WhyAll(FromSmBios, No.Failed, "Windows has no description of this board"); }
        else Smbios(s, bios, pci);
        BiosMode(s);
        Pci(s, pci);
        SensorChip(s, hw);
        Usb(s, pci);
        OnBoard(s, pci);
        yield return s;
    }

    // ----- SMBIOS (DSP0134) -----

    static readonly string[] FromSmBios = ["motherboard.maker", "motherboard.model", "motherboard.version", "motherboard.socket", "motherboard.biosVersion", "motherboard.biosDate", "motherboard.biosMaker", "motherboard.biosSize",
        "motherboard.agesa", "motherboard.me", "motherboard.slots", "motherboard.direct", "motherboard.memSlots", "motherboard.memMax", "motherboard.memEcc", "motherboard.system", "motherboard.sku", "motherboard.family", "motherboard.case",
        "motherboard.smbios", "motherboard.biosSegment", "motherboard.uefi", "motherboard.onboard", "motherboard.connectors", "motherboard.serial", "motherboard.systemSerial", "motherboard.uuid"];

    /// Everything read from the board's own table. Public so the self-test can hand it one.
    public static void Smbios(FactSheet s, SmBios.Table t, IReadOnlyList<PciTree.Device> pci)
    {
        void Said(string field, string? v) => s.Put(field, v, No.Unsupported).Why(field, No.Unsupported, Unsaid);
        SmBios.Structure? firmware = t.First(0), system = t.First(1), board = t.First(2), box = t.First(3), cpu = t.Of(4).FirstOrDefault(x => x.B(5) == 3), array = t.Of(16).FirstOrDefault(x => x.B(5) == 3);

        Said("motherboard.maker", board?.S(4)); Said("motherboard.model", board?.S(5)); Said("motherboard.version", board?.S(6)); Said("motherboard.serial", board?.S(7));
        Said("motherboard.system", $"{system?.S(4)} {system?.S(5)}".Trim()); Said("motherboard.sku", system?.S(0x19)); Said("motherboard.family", system?.S(0x1A)); Said("motherboard.systemSerial", system?.S(7));
        Said("motherboard.uuid", Uuid(system)); Said("motherboard.case", box?.B(5) is byte c ? CaseType(c & 0x7F) : null);
        Said("motherboard.socket", cpu?.S(0x32) ?? (cpu?.B(0x19) is byte u ? CpuFacts.Sockets.GetValueOrDefault(u) : null) ?? (cpu?.S(4) is { } where && Regex.IsMatch(where, @"^(s?AM\d|LGA|BGA|FP\d|sTR|SP\d)", RegexOptions.IgnoreCase) ? where : null));

        Said("motherboard.biosMaker", firmware?.S(4)); Said("motherboard.biosVersion", firmware?.S(5)); Said("motherboard.biosDate", IsoDate(firmware?.S(8)));
        s.Put("motherboard.biosSize", BiosMb(firmware) is >= 0.5 and var mb ? mb : null, No.Unsupported).Why("motherboard.biosSize", No.Unsupported, Unsaid);
        Said("motherboard.biosSegment", firmware?.W(6) is > 0 and var seg ? $"{seg:X4}" : null);
        // Characteristics extension byte 2, bit 3: the UEFI Specification is supported.
        s.Put("motherboard.uefi", firmware?.B(0x13) is byte x ? (x & 8) != 0 : null, No.Unsupported);
        s.Put("motherboard.smbios", t.Version);

        if (array?.W(0x0D) is > 0 and <= 64 and var slots) s.Put("motherboard.memSlots", MemorySlots(t, array, slots));
        else s.Why("motherboard.memSlots", No.Unsupported, Unsaid);
        // In KB, or, when that is 80000000h, in bytes further on.
        double? max = array?.D(7) is uint kb ? kb == 0x80000000 ? array.Q(0x0F) / 1073741824.0 : kb / 1048576.0 : null;
        s.Put("motherboard.memMax", max is >= 1 and <= 65536 ? max : null, No.Unsupported).Why("motherboard.memMax", No.Unsupported, Unsaid);
        Said("motherboard.memEcc", array?.B(6) switch { 3 => "None", 4 => "Parity", 5 => "Fixes single errors (ECC)", 6 => "Fixes several errors at once (ECC)", 7 => "CRC", _ => null });

        var list = Slots(t, pci);
        if (list.Count > 0) s.Table("motherboard.slots", SlotCols, list); else s.Why("motherboard.slots", No.Unsupported, "The board lists no slots");
        Direct(s, pci, list);
        var on = OnBoardRows(t, pci);
        if (on.Count > 0) s.Table("motherboard.onboard", ["Name", "Kind", "On", "Device"], on); else s.Why("motherboard.onboard", No.Unsupported, "The board lists none");
        var plugs = Connectors(t);
        if (plugs.Count > 0) s.Table("motherboard.connectors", ["Inside", "Outside", "Plug", "Kind"], plugs); else s.Why("motherboard.connectors", No.Unsupported, "The board lists none");

        bool intel = cpu?.S(7)?.Contains("Intel", StringComparison.OrdinalIgnoreCase) == true, amd = cpu?.S(7)?.Contains("AMD", StringComparison.OrdinalIgnoreCase) == true || cpu?.S(7)?.Contains("Advanced Micro", StringComparison.OrdinalIgnoreCase) == true;
        s.Put("motherboard.me", ManagementEngine(t), No.Unsupported).Why("motherboard.me", No.Unsupported, amd ? "Only on Intel boards" : "This board doesn't pass it on");
        s.Put("motherboard.agesa", Agesa(t) ?? Try(() => AgesaInBios()), No.Unsupported).Why("motherboard.agesa", No.Unsupported, intel ? "Only on AMD boards" : "This board doesn't pass it on. The BIOS page on the maker's site often names it");
    }

    static string MemorySlots(SmBios.Table t, SmBios.Structure array, int slots)
    {
        // A stick (type 17) names its array at 04h; a size of 0 at 0Ch is an empty slot.
        var sticks = t.Of(17).Where(m => m.W(4) == array.Handle).ToList();
        int used = sticks.Count(m => m.W(0x0C) is > 0 and < 0xFFFF);
        return sticks.Count > 0 && used <= slots ? $"{slots}, {used} in use" : $"{slots}";
    }

    /// Bytes 08h to 17h. The first three fields are little-endian, as Windows' own GUIDs are, from SMBIOS 2.6 on.
    static string? Uuid(SmBios.Structure? system)
    {
        if (system is not { Data.Length: >= 0x18 }) return null;
        var b = system.Data[8..0x18];
        return b.All(x => x == 0) || b.All(x => x == 0xFF) ? null : new Guid(b).ToString("D").ToUpperInvariant();
    }

    /// "09/17/2024", as SMBIOS wants it, to "2024-09-17".
    public static string? IsoDate(string? s)
    {
        if (s == null || Regex.Match(s, @"^(\d{1,2})/(\d{1,2})/(\d{2}|\d{4})$") is not { Success: true } m) return s;
        int year = int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture);
        return $"{(year < 100 ? year + (year < 80 ? 2000 : 1900) : year):0000}-{int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture):00}-{int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture):00}";
    }

    /// 09h: (n + 1) × 64 KB. FFh means 16 MB or more, told at 18h: 14 bits of MB, or of GB when bit 14 is set.
    public static double? BiosMb(SmBios.Structure? firmware)
    {
        if (firmware?.B(9) is not byte n) return null;
        if (n != 0xFF) return (n + 1) / 16.0;
        return firmware.W(0x18) is > 0 and var x ? (x & 0x3FFF) * ((x >> 14) == 1 ? 1024.0 : 1) : 16;
    }

    static string? CaseType(int n) => n switch
    {
        3 => "Desktop", 4 => "Low profile desktop", 5 => "Flat desktop", 6 => "Mini tower", 7 => "Tower", 8 => "Portable", 9 => "Laptop", 10 => "Notebook", 11 => "Handheld", 12 => "Docking station", 13 => "All-in-one",
        14 => "Small notebook", 15 => "Small desktop", 16 => "Lunch box", 17 => "Main server case", 23 => "Rack mount", 24 => "Sealed PC", 30 => "Tablet", 31 => "Convertible", 32 => "Detachable", 34 => "Embedded PC", 35 => "Mini PC", 36 => "Stick PC", _ => null,
    };

    // ----- Slots (type 9) -----

    static readonly string[] SlotCols = ["Slot", "Kind", "Wired for", "In use", "What's in it", "Link now", "Link at most", "Slot at most", "Lanes from", "Address"];

    /// The slot's kind. From B8h on PCI Express counts up by generation, and each has five widths after a plain one.
    public static string? SlotKind(byte type)
    {
        string? Gen(int first, string name) => type - first is >= 0 and <= 5 and var i ? i == 0 ? name : $"{name} x{1 << i - 1}" : null;
        return type switch
        {
            0x06 or 0x0E => "PCI", 0x0F or 0x10 or 0x11 or 0x13 => "AGP", 0x12 => "PCI-X", 0x14 or 0x15 => "M.2 Socket 1", 0x16 => "M.2 Socket 2", 0x17 => "M.2 Socket 3", >= 0x18 and <= 0x1E => "MXM",
            0x1F => "U.2, PCIe 2.0", 0x20 => "U.2, PCIe 3.0", 0x21 or 0x22 or 0x23 => "Mini PCIe", 0x24 => "U.2, PCIe 4.0", 0x25 => "U.2, PCIe 5.0", 0xC4 => "PCIe 6.0 or newer",
            _ => Gen(0xA5, "PCIe") ?? Gen(0xAB, "PCIe 2.0") ?? Gen(0xB1, "PCIe 3.0") ?? Gen(0xB8, "PCIe 4.0") ?? Gen(0xBE, "PCIe 5.0"),
        };
    }
    /// 06h, the electrical width: 8 to 14 are x1, x2, x4, x8, x12, x16, x32.
    static string? SlotWidth(byte? w) => w switch { 8 => "x1", 9 => "x2", 10 => "x4", 11 => "x8", 12 => "x12", 13 => "x16", 14 => "x32", 5 => "32-bit", 6 => "64-bit", _ => null };

    public static List<object?[]> Slots(SmBios.Table t, IReadOnlyList<PciTree.Device> pci) => t.Of(9).Take(40).Select(x =>
    {
        // 0Fh and 10h: the bus, and the device and function in one byte. All ones for none.
        var place = x.B(0x0F) is byte bus && x.B(0x10) is byte df && !(bus == 0xFF && df == 0xFF) ? (bus, slot: df >> 3, function: df & 7) : ((byte bus, int slot, int function)?)null;
        var here = place is var (b, d, f) && x.W(0x0D) is 0 or null ? pci.FirstOrDefault(p => (p.Segment, p.Bus, p.Slot, p.Function) == (0, b, d, f)) : null;
        var card = here == null ? null : PciTree.InSlot(pci, here.Bus, here.Slot, here.Function);
        // An empty slot's address is its port's, when the board gives one.
        var port = card != null ? PciTree.Port(pci, card) : here is { Type: 8 or 10 } ? here : null;
        string? use = x.B(7) switch { 3 => "No", 4 => "Yes", 5 => "Can't be used", _ => null };
        return (object?[])[x.S(4) ?? "Slot", x.B(5) is byte k ? SlotKind(k) : null, SlotWidth(x.B(6)), card != null ? "Yes" : use, card?.Name, .. Links(pci, card, port), (card ?? port) is { } at ? PciTree.From(pci, at) : null, (card ?? here)?.Address ?? (place is var (b2, d2, f2) ? $"{b2}:{d2}:{f2}" : null)];
    }).ToList();

    /// A device's link now, the most it can do, and the most its slot can.
    static object?[] Links(IReadOnlyList<PciTree.Device> pci, PciTree.Device? d, PciTree.Device? port)
    {
        var edge = d == null ? null : PciTree.Edge(pci, d);
        return [PciTree.Link(edge?.Lanes, edge?.Gen), PciTree.Link(edge?.MaxLanes, edge?.MaxGen), PciTree.Link(port?.MaxLanes, port?.MaxGen)];
    }

    static readonly string[] DirectCols = ["What it is", "Kind", "Link now", "Link at most", "Slot at most", "Lanes from", "Address"];

    /// What else has PCI Express lanes, or is a drive controller: many boards list no M.2 slot, and chips on the board have none.
    static void Direct(FactSheet s, IReadOnlyList<PciTree.Device> pci, List<object?[]> slots)
    {
        var listed = slots.Select(r => r[^1] as string).ToHashSet();
        // A card's second function (its sound) is the same card. USB inside the processor or chipset has no lanes to speak of.
        bool Shown(PciTree.Device d) => d.Class switch { 1 => true, 2 or 3 => d.Lanes != null, 4 => d.Subclass != 3 && d.Lanes != null, 0xC => d.Subclass == 3 && d.Lanes != null && d.Vendor is not ("8086" or "1022"), _ => false }
            && (d.Class == 1 || d.Type is 2 or 3 && !PciTree.Inside(pci, d));
        var rows = pci.Where(Shown).GroupBy(d => (d.Segment, d.Bus, d.Slot)).Select(g => g.First()).Where(d => !listed.Contains(d.Address)).Take(40)
            .Select(d => (object?[])[d.Name, PciTree.ClassName(d.Class, d.Subclass), .. d.Type is 2 or 3 && !PciTree.Inside(pci, d) ? Links(pci, d, PciTree.Port(pci, d)) : [null, null, null], PciTree.From(pci, d), d.Address]).ToList();
        if (rows.Count > 0) s.Table("motherboard.direct", DirectCols, rows); else s.Why("motherboard.direct", No.Unsupported, "Nothing else that Windows shows");
    }

    // ----- On-board devices (types 41 and 10) and connectors (type 8) -----

    static string? OnBoardKind(int n) => n switch { 3 => "Video", 4 => "SCSI", 5 => "Ethernet", 6 => "Token Ring", 7 => "Sound", 8 => "PATA", 9 => "SATA", 10 => "SAS", 11 => "Wi-Fi", 12 => "Bluetooth", 13 => "Mobile data", 14 => "eMMC", 15 => "NVMe", 16 => "UFS", _ => null };

    static List<object?[]> OnBoardRows(SmBios.Table t, IReadOnlyList<PciTree.Device> pci)
    {
        var rows = t.Of(41).Select(x =>
        {
            // 09h and 0Ah: its place on PCI, like a slot's.
            var on = x.B(9) is byte bus && x.B(0xA) is byte df && bus != 0xFF ? pci.FirstOrDefault(d => (d.Segment, d.Bus, d.Slot, d.Function) == (0, bus, df >> 3, df & 7)) : null;
            return new object?[] { x.S(4), OnBoardKind((x.B(5) ?? 0) & 0x7F), (x.B(5) & 0x80) != 0, on?.Name };
        }).ToList();
        // The older list: pairs of a type and a text from 04h on.
        if (rows.Count == 0)
            foreach (var x in t.Of(10))
                for (int at = 4; at + 1 < x.Data.Length; at += 2) rows.Add([x.S(at + 1), OnBoardKind(x.Data[at] & 0x7F), (x.Data[at] & 0x80) != 0, null]);
        return rows.Where(r => r[0] != null || r[1] != null).Take(40).ToList();
    }

    static List<object?[]> Connectors(SmBios.Table t)
    {
        static string? Plug(byte? n) => n switch { 4 or 5 => "DB-25", 6 or 7 => "DB-15", 8 or 9 => "DB-9", 0x0A => "RJ-11", 0x0B => "RJ-45", 0x0D => "Mini DIN", 0x0F => "PS/2", 0x12 => "USB", 0x16 => "IDE", 0x17 => "Floppy", 0x18 or 0x19 or 0x1A or 0x1B => "Pin header", 0x1F => "Audio jack", 0x22 => "SATA", 0x23 => "USB Type-C", _ => null };
        static string? Kind(byte? n) => n switch { >= 1 and <= 5 => "Parallel", >= 6 and <= 9 => "Serial", 0x0D => "Keyboard", 0x0E => "Mouse", 0x10 => "USB", 0x11 => "FireWire", 0x1C => "Video", 0x1D => "Audio", 0x1F => "Network", 0x20 => "SATA", 0x21 => "SAS", 0x22 => "DisplayPort", 0x23 => "Thunderbolt", _ => null };
        return t.Of(8).Take(60).Select(x => new object?[] { x.S(4), x.S(6), Plug(x.B(7)) ?? Plug(x.B(5)), Kind(x.B(8)) }).Where(r => r.Any(v => v != null)).ToList();
    }

    // ----- Firmware inside the BIOS -----

    /// Intel's own list of firmware versions, which many boards pass on in OEM type 221 (edk2's FirmwareVersionInfo.h, BSD):
    /// a count, then for each a name's number, a text's number, and major, minor, revision and a 16-bit build.
    public static string? ManagementEngine(SmBios.Table t)
    {
        foreach (var x in t.Of(221))
            for (int i = 0, at = 5; i < (x.B(4) ?? 0) && at + 7 <= x.Data.Length; i++, at += 7)
            {
                if (x.Raw(at)?.Contains("ME Firmware Version", StringComparison.OrdinalIgnoreCase) != true) continue;
                int major = x.Data[at + 2], minor = x.Data[at + 3], hot = x.Data[at + 4], build = x.W(at + 5) ?? 0;
                if (major is > 0 and < 0xFF) return $"{major}.{minor}.{hot}.{build}" + (x.S(at + 1) is { } kind ? $" ({kind})" : "");
            }
        return null;
    }

    static readonly Regex agesa = new(@"AGESA[!\s]*(?:V\d+\s*)?([\x20-\x7E]{4,60})", RegexOptions.CultureInvariant);
    public static string? AgesaText(string s) => agesa.Match(s.Replace('\0', '\n')) is { Success: true } m && Regex.IsMatch(m.Groups[1].Value, @"\d+\.\d+") ? Regex.Replace(m.Groups[1].Value, @"\s+", " ").Trim() : null;
    static string? Agesa(SmBios.Table t) => t.All.SelectMany(x => x.Strings).Select(AgesaText).FirstOrDefault(x => x != null);

    [DllImport("kernel32.dll", SetLastError = true)] static extern uint GetSystemFirmwareTable(uint provider, uint id, byte[]? buffer, uint size);
    /// The part of the BIOS Windows can still see in memory (provider 'FIRM', 128 KB at E0000h), where some boards leave the text.
    static string? AgesaInBios()
    {
        const uint Firm = 0x4649524D;
        uint size = GetSystemFirmwareTable(Firm, 0xE0000, null, 0);
        if (size is 0 or > 1 << 20) return null;
        var buf = new byte[size];
        return GetSystemFirmwareTable(Firm, 0xE0000, buf, size) is > 0 and var got && got <= size ? AgesaText(Encoding.Latin1.GetString(buf, 0, (int)got)) : null;
    }

    [StructLayout(LayoutKind.Sequential)] struct TPM_DEVICE_INFO { public uint structVersion, tpmVersion, tpmInterfaceType, tpmImpRevision; }
    [DllImport("tbs.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)] static extern uint Tbsi_GetDeviceInfo(uint size, out TPM_DEVICE_INFO info);
    const uint TBS_E_TPM_NOT_FOUND = 0x8028400F;

    static void BiosMode(FactSheet s)
    {
        string mode = Try(Rig.Helper.Firmware.BootMode) ?? "", secure = Try(Rig.Helper.Firmware.SecureBoot) ?? "";
        s.Put("motherboard.bootMode", mode switch { "UEFI" => "UEFI", "legacy" => "Legacy BIOS (CSM on)", _ => null });
        s.Put("motherboard.secureBoot", secure switch { "on" => "On", "off" => "Off", "not supported" => mode == "legacy" ? "Not possible in Legacy mode" : "Not supported", _ => null });
        s.Put("motherboard.microcode", Try(CpuFacts.MicrocodeNow), No.Unsupported);

        uint got = 1;
        TPM_DEVICE_INFO info = default;
        try { got = Tbsi_GetDeviceInfo(16, out info); } catch (Exception) { }
        if (got == 0) s.Put("motherboard.tpm", info.tpmVersion switch { 1 => "Version 1.2", 2 => "Version 2.0", _ => null }, No.Unsupported);
        else if (got == TBS_E_TPM_NOT_FOUND) s.Put("motherboard.tpm", "None, or turned off in the BIOS");
        else s.Why("motherboard.tpm", No.Failed);
        if (got == TBS_E_TPM_NOT_FOUND) s.Why("motherboard.tpmMaker", No.Unsupported, "Windows sees no TPM");
        else if (Try(TpmMaker) is { } maker) s.Put("motherboard.tpmMaker", maker);
        else s.Why("motherboard.tpmMaker", Try(() => Native.IsAdmin()) ? No.Failed : No.Admin);
    }

    static string? TpmMaker()
    {
        var t = Wmi.Query(@"root\cimv2\Security\MicrosoftTpm", "SELECT ManufacturerIdTxt, ManufacturerVersion, SpecVersion FROM Win32_Tpm").FirstOrDefault();
        return t == null ? null : TpmText(t["ManufacturerIdTxt"] as string, t["ManufacturerVersion"] as string);
    }
    // The four letters come from the TCG's vendor id registry.
    public static string? TpmText(string? id, string? version)
    {
        string code = (id ?? "").Trim('\0', ' ').ToUpperInvariant();
        string? who = code switch { "INTC" => "Intel (in the processor or chipset)", "AMD" => "AMD (in the processor)", "IFX" => "Infineon", "STM" => "STMicroelectronics", "NTC" => "Nuvoton", "MSFT" => "Microsoft (virtual)", "ATML" => "Atmel", "NTZ" => "Nationz", "QCOM" => "Qualcomm", "" => null, _ => code };
        return who == null ? null : string.IsNullOrWhiteSpace(version) ? who : $"{who}, firmware {version.Trim()}";
    }

    // ----- PCI -----

    static readonly string[] PciCols = ["Address", "Kind", "Name", "Ids", "Link now", "Link at most", "Port", "Payload", "Uses", "Maker", "Driver", "Driver date"];

    static void Pci(FactSheet s, IReadOnlyList<PciTree.Device> all)
    {
        string[] mine = ["motherboard.pci", "motherboard.pcie", "motherboard.chipset", "motherboard.chipsetId", "motherboard.hostBridge", "motherboard.hostBridgeId", "motherboard.gpuLink", "motherboard.gpuLinkMax", "motherboard.chipsetLink"];
        if (all.Count == 0) { s.WhyAll(mine, No.Unsupported, "Windows sees no PCI devices here, as in most virtual machines"); return; }

        var uses = Try(Resources) ?? [];
        s.Table("motherboard.pci", PciCols, all.Take(300).Select(d => new object?[]
        {
            d.Address, PciTree.ClassName(d.Class, d.Subclass), d.Name, d.Pair + (d.Revision.Length > 0 ? $" rev {d.Revision}" : ""), PciTree.Link(d.Lanes, d.Gen), PciTree.Link(d.MaxLanes, d.MaxGen), PciTree.TypeName(d.Type),
            d.Payload is int p ? d.MaxPayload is int m ? $"{p} of {m} bytes" : $"{p} bytes" : null, uses.GetValueOrDefault(d.InstanceId.ToUpperInvariant()), d.Maker, string.Join(" ", new[] { d.DriverProvider, d.DriverVersion }.OfType<string>()) is { Length: > 0 } dr ? dr : null, d.DriverDate,
        }));
        // What the ports can do, not the devices: an empty slot counts.
        s.Put("motherboard.pcie", PciTree.Speed(all.Where(d => d.Type is 8 or 10).Max(d => d.MaxGen) ?? all.Max(d => d.MaxGen)), No.Unsupported);

        var lpc = all.FirstOrDefault(d => d.Is(6, 1));
        // AMD's ISA bridge has the same id on every board. Its chipset shows by the ids of its switch, USB or SATA parts: 1022:43xx, or 1022:57xx on X570.
        var amd = all.FirstOrDefault(d => d.Vendor == "1022" && (d.Id.StartsWith("43", StringComparison.Ordinal) || d.Id is "57AD" or "57A3"));
        var chip = lpc?.Vendor == "1022" ? amd ?? lpc : lpc;
        s.Put("motherboard.chipsetId", chip == null ? null : $"{chip.Pair} rev {chip.Revision}", No.Unsupported);
        s.Put("motherboard.chipset", chip == null || Generic(chip.Name) ? null : chip.Name, No.Unsupported).Why("motherboard.chipset", No.Unsupported, chip == null ? "Windows shows no chipset here" : chip.Id == "790E" ? "None that Windows shows: the processor does its work, as in most laptops" : $"One Rig doesn't know yet ({chip.Pair})");
        var host = all.FirstOrDefault(d => d is { Segment: 0, Bus: 0, Slot: 0, Function: 0 } && d.Is(6, 0)) ?? all.FirstOrDefault(d => d.Is(6, 0));
        s.Put("motherboard.hostBridgeId", host == null ? null : $"{host.Pair} rev {host.Revision}", No.Unsupported);
        s.Put("motherboard.hostBridge", host == null || Generic(host.Name) ? null : host.Name, No.Unsupported).Why("motherboard.hostBridge", No.Unsupported, host == null ? "Windows shows none" : $"One Rig doesn't know yet ({host.Pair})");

        // The card in a slot, not a chip in the processor, which has no link of its own.
        var card = all.Where(d => d.Class == 3 && d.Lanes != null && d.Type is 2 or 3 && !PciTree.Inside(all, d)).OrderByDescending(d => d.MaxLanes).FirstOrDefault();
        if (card != null) card = PciTree.Edge(all, card);
        s.Put("motherboard.gpuLink", card == null ? null : PciTree.Link(card.Lanes, card.Gen), No.Unsupported).Why("motherboard.gpuLink", No.Unsupported, "No graphics card on PCI Express");
        s.Put("motherboard.gpuLinkMax", card == null ? null : PciTree.Both(card, PciTree.Port(all, card)), No.Unsupported).Why("motherboard.gpuLinkMax", No.Unsupported, "No graphics card on PCI Express");

        // AMD's chipset is a switch on PCI Express, so its own link shows. Intel's (DMI) doesn't.
        var up = all.FirstOrDefault(d => d is { Vendor: "1022", Type: 9 } && PciTree.From(all, d) == "Chipset");
        s.Put("motherboard.chipsetLink", up == null ? null : PciTree.Link(up.Lanes, up.Gen), No.Unsupported).Why("motherboard.chipsetLink", No.Unsupported, lpc?.Vendor == "8086" ? "Windows doesn't show Intel's (DMI)" : "Windows shows none");
    }

    static bool Generic(string name) => Regex.IsMatch(name, @"^(PCI standard|Standard|Unknown|PCI Express|Base System|PCI Device)", RegexOptions.IgnoreCase);

    /// The interrupt and memory each device was given, as Windows lists them (Win32_PnPAllocatedResource), by device id.
    static Dictionary<string, string> Resources()
    {
        var by = new Dictionary<string, List<string>>();
        foreach (var o in Wmi.Query(@"root\cimv2", "SELECT Antecedent, Dependent FROM Win32_PnPAllocatedResource"))
            if (Resource(o["Antecedent"]?.ToString() ?? "", o["Dependent"]?.ToString() ?? "") is var (id, what)) (by.TryGetValue(id, out var l) ? l : by[id] = []).Add(what);
        return by.ToDictionary(kv => kv.Key, kv => string.Join(", ", kv.Value.Distinct().Take(8)));
    }

    /// One line of that list. Windows gives message-signaled interrupts numbers near the top of 32 bits.
    public static (string id, string what)? Resource(string resource, string device)
    {
        var d = Regex.Match(device, "DeviceID=\"(PCI[^\"]+)\"", RegexOptions.IgnoreCase);
        if (!d.Success) return null;
        string id = d.Groups[1].Value.Replace(@"\\", @"\").ToUpperInvariant();
        if (Regex.Match(resource, @"IRQNumber=(\d+)") is { Success: true } i) return (id, long.TryParse(i.Groups[1].Value, out long n) && n < 1024 ? $"IRQ {n}" : "IRQ by message (MSI)");
        if (Regex.Match(resource, "StartingAddress=\"?(\\d+)") is { Success: true } a && ulong.TryParse(a.Groups[1].Value, out ulong v)) return (id, resource.Contains("Port", StringComparison.OrdinalIgnoreCase) ? $"ports {v:X}h" : $"memory {v:X}h");
        return null;
    }

    // ----- The sensor chip -----

    static void SensorChip(FactSheet s, Sensors hw)
    {
        var board = Try(() => hw.Hardware.FirstOrDefault(h => h.HardwareType == HardwareType.Motherboard));
        var subs = Try(() => board?.SubHardware) ?? [];
        string? Names(HardwareType t) => string.Join(", ", subs.Where(h => h.HardwareType == t).Select(h => h.Name)) is { Length: > 0 } n ? n : null;
        s.Put("motherboard.superIo", Names(HardwareType.SuperIO), No.Unsupported).Put("motherboard.ec", Names(HardwareType.EmbeddedController), No.Unsupported);
        // A chip the sensor library met but doesn't know still gave its id.
        if (!s.Has("motherboard.superIo") && Try(() => board?.GetReport()) is { } report && UnknownChip(report) is { } unknown) s.Put("motherboard.superIo", unknown);
        bool admin = Try(() => Native.IsAdmin()), driver = Try<bool?>(() => LibreHardwareMonitor.PawnIo.PawnIo.IsInstalled) == true;
        foreach (string f in new[] { "motherboard.superIo", "motherboard.ec" })
            if (!admin) s.Why(f, No.Admin); else if (!driver) s.Why(f, No.PawnIO);
            else s.Why(f, No.Unsupported, f.EndsWith("ec", StringComparison.Ordinal) ? "None that Rig can read on this board" : "None that Rig knows on this board. Laptops use a chip of their own");
    }
    public static string? UnknownChip(string report) => Regex.Match(report, @"Chip ID: Unknown (.+?) with ID 0x([0-9A-F]+)") is { Success: true } m ? $"One Rig doesn't know yet ({m.Groups[1].Value}, id {m.Groups[2].Value})" : null;

    // ----- USB -----

    static void Usb(FactSheet s, IReadOnlyList<PciTree.Device> pci)
    {
        var controllers = pci.Where(d => d.Is(0xC, 3)).ToList();
        s.Put("motherboard.usbControllers", controllers.Count > 0 ? controllers.Select(d => d.Name) : null, No.Unsupported);
        // The controllers by the kind of USB they speak: 40h is USB4, 30h xHCI (USB 3), 20h EHCI (USB 2). Windows writes xHCI's version into the name.
        string? newest = controllers.Any(d => d.ProgIf == 0x40) ? "USB4" : controllers.Any(d => d.ProgIf == 0x30) ? "USB 3" : controllers.Any(d => d.ProgIf == 0x20) ? "USB 2.0" : null;
        string? xhci = controllers.Select(d => Regex.Match(d.Name, @"\b(1\.\d{1,2})\b")).Where(m => m.Success).Select(m => m.Groups[1].Value).OrderDescending(StringComparer.Ordinal).FirstOrDefault();
        s.Put("motherboard.usb", newest == null ? null : xhci != null && newest != "USB 2.0" ? $"{newest}, xHCI {xhci}" : newest, No.Unsupported);

        var ports = Try(UsbTree.Read) ?? [];
        if (ports.Count == 0) { s.WhyAll(["motherboard.usbPorts", "motherboard.usbSerials"], No.Unsupported, "Windows shows no USB ports here"); return; }
        s.Table("motherboard.usbPorts", UsbTree.Cols, ports.Select(UsbTree.Row));
        var serials = ports.Where(p => p.Device?.Serial != null).Select(p => $"{p.Device!.Name}: {p.Device.Serial}").ToList();
        s.Put("motherboard.usbSerials", serials.Count > 0 ? serials : null, No.Unsupported).Why("motherboard.usbSerials", No.Unsupported, "Nothing plugged in now has one");
    }

    // ----- Chips on the board -----

    static void OnBoard(FactSheet s, IReadOnlyList<PciTree.Device> pci)
    {
        void Names(string field, IEnumerable<string> names, string none) { var l = names.Distinct().ToList(); s.Put(field, l.Count > 0 ? l : null, No.Unsupported).Why(field, No.Unsupported, none); }
        bool Wireless(PciTree.Device d) => d.Class == 2 && d.Subclass != 0 || Regex.IsMatch(d.Name, @"wi-?fi|wireless|802\.11", RegexOptions.IgnoreCase);
        Names("motherboard.lan", pci.Where(d => d.Is(2, 0) && !Wireless(d)).Select(d => d.Name), "No network chip on PCI Express");
        Names("motherboard.wifi", pci.Where(d => d.Class == 2 && Wireless(d)).Select(d => d.Name), "None on PCI Express");
        Names("motherboard.storage", pci.Where(d => d.Class == 1).Select(d => $"{d.Name}{(PciTree.ClassName(d.Class, d.Subclass) is { } k && !d.Name.Contains(k, StringComparison.OrdinalIgnoreCase) ? $" ({k})" : "")}"), "None on PCI Express");
        Names("motherboard.audio", Try(() => Codecs(DevNodes.Under("HDAUDIO").Concat(DevNodes.Under("INTELAUDIO")))) ?? [], "None Windows can see. Some boards have it on USB");
        Names("motherboard.serialPorts", Try(() => (new[] { "ACPI", "PCI", "USB", "ISAPNP", "FTDIBUS" }).SelectMany(DevNodes.Under).Select(DevNodes.Node).OfType<uint>().Where(n => DevNodes.Text(n, DevNodes.Class) == "Ports").Select(DevNodes.Name).OfType<string>().ToList()) ?? [], "None");
        Names("motherboard.acpi", Try(() => DevNodes.Under("ACPI").Select(i => (id: i, node: DevNodes.Node(i))).Where(x => x.node != null && DevNodes.Text(x.node.Value, DevNodes.Class) != "Processor").Select(x => $"{DevNodes.Name(x.node!.Value) ?? "Device"} ({x.id.Split('\\').ElementAtOrDefault(1)})").ToList()) ?? [], "Windows shows none here");
    }

    /// The board's sound codecs from Windows' HD Audio ids, without the ones in graphics chips that feed HDMI.
    public static IEnumerable<string> Codecs(IEnumerable<string> ids) => ids.Select(i => Regex.Match(i, @"VEN_([0-9A-F]{4})&DEV_([0-9A-F]{4})", RegexOptions.IgnoreCase)).Where(m => m.Success)
        .Select(m => (v: m.Groups[1].Value.ToUpperInvariant(), d: m.Groups[2].Value.ToUpperInvariant())).Where(x => x.v is not ("10DE" or "1002" or "8086" or "1AF4" or "15AD")).Select(x => Codec(x.v, x.d)).Distinct();

    /// Realtek's codec ids spell the model (0892 is the ALC892), but for a few newer ones, which keep their id.
    static string Codec(string vendor, string device)
    {
        string? maker = vendor switch { "10EC" => "Realtek", "14F1" => "Conexant", "1013" => "Cirrus Logic", "1102" => "Creative", "1106" => "VIA", "11D4" => "Analog Devices", "111D" => "IDT", "8384" => "SigmaTel", "19E5" => "Huawei", _ => null };
        return vendor == "10EC" && Regex.IsMatch(device, @"^0[2-8]\d\d$") && device is not ("0867" or "0899") ? $"Realtek ALC{device[1..]}" : maker != null ? $"{maker} ({vendor}:{device})" : $"{vendor}:{device}";
    }

    public static IEnumerable<string> SelfChecks()
    {
        static byte[] W(int v) => BitConverter.GetBytes((ushort)v);
        static byte[] Pad(byte[] b, int length) => [.. b, .. new byte[Math.Max(0, length - b.Length)]];
        // A home-built PC on an MSI Z370 board, put together from DSP0134's layouts. The serials are invented.
        var raw = SmBios.Wrap(3, 2,
            SmBios.Build(0, 0, Pad([1, 2, 0, 0xF0, 3, 0xFF, .. new byte[8], 3, 13, 5, 12, 0xFF, 0xFF, .. W(16)], 0x16), "American Megatrends Inc.", "2.D0", "08/09/2024"),
            SmBios.Build(1, 1, Pad([1, 2, 3, 4, .. new Guid("00112233-4455-6677-8899-aabbccddeeff").ToByteArray(), 6, 5, 5], 0x17), "Micro-Star International Co., Ltd.", "MS-7B48", "1.0", "Default string", "To be filled by O.E.M."),
            SmBios.Build(2, 2, [1, 2, 3, 4], "Micro-Star International Co., Ltd.", "Z370-A PRO (MS-7B48)", "1.0", "INVENTED-0001"),
            SmBios.Build(3, 3, [1, 3], "Micro-Star International Co., Ltd."),
            // Its cores enabled (8, then 2 at 2Ch in the newer layout) must not be taken for the number of a text.
            SmBios.Build(4, 4, [.. Pad([1, 3, 0xC6, 2, .. new byte[8], 3, 0, .. W(100), .. W(8300), .. W(3000), 0x41, 0x32], 0x26), .. W(2), .. W(2), .. W(2)], "U3E1", "Intel(R) Corporation", "Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz"),
            SmBios.Build(9, 9, [1, 0xB6, 13, 4, 4, .. W(0), 0x0C, 1, .. W(0), 0, 0x08], "PCI_E1"),
            SmBios.Build(9, 10, [1, 0xB2, 8, 3, 3, .. W(1), 0x0C, 1, .. W(0), 0xFF, 0xFF], "PCI_E2"),
            SmBios.Build(16, 16, [3, 3, 3, .. BitConverter.GetBytes(64 << 20), 0xFE, 0xFF, .. W(4)]),
            SmBios.Build(17, 17, [.. W(16), 0xFE, 0xFF, 64, 0, 64, 0, .. W(8192)]), SmBios.Build(17, 18, [.. W(16), 0xFE, 0xFF, 0, 0, 0, 0, .. W(0)]),
            SmBios.Build(41, 41, [1, 0x85, 1, .. W(0), 0, 0xFE], "Onboard - Ethernet"),
            // Three entries, the last the ME's. Its build is invented.
            SmBios.Build(221, 42, [3, 1, 0, 11, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 3, 4, 11, 8, 93, 0x64, 0x11], "Reference Code - ME 11.0", "MEBx version", "ME Firmware Version", "Consumer SKU"),
            SmBios.Build(127, 99, []));
        var s = new FactSheet("motherboard", "board", "Sample");
        var t = SmBios.Parse(raw)!;
        PciTree.Device Card(uint node, string ids, int bus, int slot, int fn, uint cls, uint sub, string name, int? lanes, int most, uint parent) => new(node, "", ids[..4], ids[5..], "", "", 0, bus, slot, fn, name, cls, sub, 0, lanes == null ? 4u : cls == 6 ? 8u : 2u, lanes, lanes, lanes == null ? null : 1, lanes == null ? null : most, null, null, null, null, null, null, parent);
        PciTree.Device[] pci = [Card(1, "8086:1901", 0, 1, 0, 6, 4, "PCI Express Root Port", 16, 3, 9), Card(2, "10DE:2484", 1, 0, 0, 3, 0, "NVIDIA GeForce RTX 3070", 16, 4, 1), Card(6, "10DE:228B", 1, 0, 1, 4, 3, "High Definition Audio", 16, 4, 1), Card(3, "8086:15B8", 0, 0x1F, 6, 2, 0, "Intel(R) Ethernet Connection (2) I219-V", null, 0, 9),
            Card(4, "8086:A298", 0, 0x1C, 0, 6, 4, "PCI Express Root Port", 4, 3, 9), Card(5, "1BB1:5012", 2, 0, 0, 1, 8, "Seagate NVMe", 4, 4, 4), Card(7, "8086:A282", 0, 0x17, 0, 1, 6, "SATA AHCI Controller", null, 0, 9)];
        Smbios(s, t, pci);
        string Say(string f) => s.Facts.TryGetValue(f, out var v) ? v.ToJsonString(new System.Text.Json.JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }) : "nothing";
        var want = new (string field, string value)[]
        {
            ("model", "\"Z370-A PRO (MS-7B48)\""), ("socket", "\"LGA1151\""), ("biosVersion", "\"2.D0\""), ("biosDate", "\"2024-08-09\""), ("biosSize", "16"), ("biosSegment", "\"F000\""), ("uefi", "true"),
            ("memSlots", "\"4, 1 in use\""), ("memMax", "64"), ("memEcc", "\"None\""), ("case", "\"Desktop\""), ("smbios", "\"3.2\""), ("me", "\"11.8.93.4452 (Consumer SKU)\""), ("uuid", "\"00112233-4455-6677-8899-AABBCCDDEEFF\""),
            ("slots", """{"cols":["Slot","Kind","Wired for","In use","What's in it","Link now","Link at most","Slot at most","Lanes from","Address"],"rows":[["PCI_E1","PCIe 3.0 x16","x16","Yes","NVIDIA GeForce RTX 3070","x16 PCIe 1.0 (2.5 GT/s)","x16 PCIe 4.0 (16.0 GT/s)","x16 PCIe 3.0 (8.0 GT/s)","Processor","1:0:0"],["PCI_E2","PCIe 3.0 x1","x1","No",null,null,null,null,null,null]]}"""),
            ("direct", """{"cols":["What it is","Kind","Link now","Link at most","Slot at most","Lanes from","Address"],"rows":[["Seagate NVMe","NVMe","x4 PCIe 1.0 (2.5 GT/s)","x4 PCIe 4.0 (16.0 GT/s)","x4 PCIe 3.0 (8.0 GT/s)","Chipset","2:0:0"],["SATA AHCI Controller","SATA",null,null,null,"Chipset","0:23:0"]]}"""),
            ("onboard", """{"cols":["Name","Kind","On","Device"],"rows":[["Onboard - Ethernet","Ethernet","Yes","Intel(R) Ethernet Connection (2) I219-V"]]}"""),
            ("systemSerial", """{"why":"unsupported","say":"The board doesn't say"}"""),
        };
        foreach (var (f, v) in want) if (Say($"motherboard.{f}") != v) yield return $"the sample board's {f} reads {Say($"motherboard.{f}")}, not {v}";
        if (FromSmBios.Where(f => !s.Facts.ContainsKey(f)).ToList() is { Count: > 0 } missing) yield return $"the sample board says nothing of {string.Join(", ", missing)}";
        // An empty table still answers everything.
        var bare = new FactSheet("motherboard", "board", "Bare");
        Smbios(bare, SmBios.Parse(SmBios.Wrap(2, 0))!, []);
        if (FromSmBios.Any(f => !bare.Facts.ContainsKey(f)) || bare.Has("motherboard.model")) yield return "a board that says nothing left facts out";
        if (IsoDate("3/5/09") != "2009-03-05" || IsoDate("2024") != "2024" || IsoDate(null) != null) yield return "a BIOS date reads wrong";
        if (SlotKind(0xBD) != "PCIe 4.0 x16" || SlotKind(0xC3) != "PCIe 5.0 x16" || SlotKind(0xA5) != "PCIe" || SlotKind(0xB7) != null || SlotKind(0x17) != "M.2 Socket 3") yield return "a slot's kind reads wrong";
        if (AgesaText("AGESA!V9\0ComboAm4v2PI 1.2.0.7\0") is var a && a != "ComboAm4v2PI 1.2.0.7" || AgesaText("AGESA") != null) yield return $"AGESA's version reads {a}";
        if (string.Join("; ", Codecs([@"HDAUDIO\FUNC_01&VEN_10EC&DEV_0892&SUBSYS_1462FB48&REV_1003\4&2&0&1", @"HDAUDIO\FUNC_01&VEN_10DE&DEV_0099&SUBSYS_1\5", @"HDAUDIO\FUNC_01&VEN_10EC&DEV_0B00&SUBSYS_1\5"])) is var c && c != "Realtek ALC892; Realtek (10EC:0B00)") yield return $"sound codecs read {c}";
        if (Resource("\\\\PC\\root\\cimv2:Win32_IRQResource.IRQNumber=16", "\\\\PC\\root\\cimv2:Win32_PnPEntity.DeviceID=\"PCI\\\\VEN_8086&DEV_A2AF\\\\3&1\"") != (@"PCI\VEN_8086&DEV_A2AF\3&1", "IRQ 16")) yield return "a device's interrupt reads wrong";
        if (TpmText("INTC", "302.12.0.0") != "Intel (in the processor or chipset), firmware 302.12.0.0" || TpmText("", null) != null) yield return "the TPM's maker reads wrong";
        if (UnknownChip("Chip ID: Unknown Nuvoton with ID 0xD42B at 0x4E/0x4F") != "One Rig doesn't know yet (Nuvoton, id D42B)") yield return "an unknown sensor chip reads wrong";
    }
}
