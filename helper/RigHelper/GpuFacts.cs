// Every graphics chip's own facts for its sheet (fields/gpu.json): the ones GPU-Z shows on its first tab and on its
// Resizable BAR page. What Windows and the PC's firmware know is read here, for any maker's chip. What only the maker's
// driver knows comes from GpuNvidia.cs, GpuAmd.cs and GpuIntel.cs. What nobody reads, like the size of the die, is in
// packages/core/src/partData.ts. A resting laptop chip is never woken: its driver isn't asked, and the sheet says it's asleep.

using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Rig.Helper;

public static class GpuFacts
{
    /// One real graphics chip Windows has now. `Problem` is Device Manager's code when it can't run.
    public sealed record Chip(Drivers.Device Device, uint? Node, string Vendor, bool Integrated, bool Basic, bool Asleep);

    static readonly Regex Ids = new(@"VEN_([0-9A-F]{4})&DEV_([0-9A-F]{4})(?:&SUBSYS_([0-9A-F]{4})([0-9A-F]{4}))?(?:&REV_([0-9A-F]{2}))?", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    static string Vendor(string pnp) => Ids.Match(pnp).Groups[1].Value.ToUpperInvariant() switch { "10DE" => "nvidia", "1002" => "amd", "8086" => "intel", _ => "other" };
    static string Who(string vendor) => vendor switch { "nvidia" => "NVIDIA", "amd" => "AMD", "intel" => "Intel", _ => "The maker" };

    /// The graphics chips on the PCI bus: a card, and the one built into the processor. Remote and virtual screens are no part of the PC.
    static List<Chip> Chips() => Drivers.Using().Select(u => u.Device)
        .Where(d => d.Class.Equals("Display", StringComparison.OrdinalIgnoreCase) && d.Id.StartsWith(@"PCI\", StringComparison.OrdinalIgnoreCase))
        .Select(d =>
        {
            uint? node = PciLink.Node(d.Id);
            string vendor = Vendor(d.Id);
            return new Chip(d, node, vendor, Inventory.Integrated(vendor, d.Name), Drivers.Basic(d.Inf, d.Name), node is uint n && GpuPci.Resting(n));
        }).ToList();

    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner)
    {
        var chips = Chips();
        var pc = Firmware();
        // The part's page is about the card, not the chip inside the processor: the one with the most memory when there are two.
        var main = chips.OrderBy(c => c.Integrated).ThenBy(c => c.Basic).ThenByDescending(c => MemoryMb(c) ?? 0).FirstOrDefault();
        return chips.Select(c => One(c, c == main, pc, chips)).ToList();
    }

    static FactSheet One(Chip c, bool main, Pc pc, IReadOnlyList<Chip> all)
    {
        var s = new FactSheet("gpu", c.Device.Id, c.Device.Name, main);
        using var kernel = Kmt.Open(c.Device.Id);
        Identity(s, c);
        var place = c.Node is uint n ? GpuPci.Location(n) : null;
        s.If("gpu.bus.location", place is var (bus, dev, fn) ? $"Bus {bus}, device {dev}, function {fn} ({bus}:{dev}:{fn})" : null);

        // The driver's own library comes first: it knows most.
        string? why = null;
        bool companion = !c.Asleep && all.Any(x => x != c && x.Vendor == c.Vendor && x.Asleep);
        if (!c.Asleep && !companion && !c.Basic && c.Device.Problem == null && place is var (b, d, _)) why = Library(s, c, b, d);

        Memory(s, c, kernel);
        Bios(s, c, kernel, pc, place);
        Driver(s, c, kernel);
        Bus(s, c);
        Rebar(s, c, pc);
        s.Put("gpu.outputs", Screens(c.Device.Id));
        Links(s, c, all);
        // DirectX, Vulkan and the rest, each asked in a program of its own (GpuApis.cs) and kept until the driver changes.
        GpuApis.Fill(s, c.Device.Id, null);
        Rest(s, c, why, companion);
        return s;
    }

    static string? Library(FactSheet s, Chip c, uint bus, uint device)
    {
        try
        {
            switch (c.Vendor)
            {
                case "nvidia":
                    string? nvml = Nvml.Fill(s, c.Device.Id, bus, out int? offset), nvapi = NvApi.Fill(s, bus, device, offset);
                    return nvml ?? nvapi;
                case "amd": return Adl.Fill(s, bus, device);
                case "intel": return Igcl.Fill(s, Convert.ToUInt32(Ids.Match(c.Device.Id).Groups[2].Value, 16), c.Device.Name);
                default: return null;
            }
        }
        catch (Exception e) when (e is RigException or DllNotFoundException or EntryPointNotFoundException or BadImageFormatException or IOException or UnauthorizedAccessException)
        { return $"{Who(c.Vendor)}'s driver didn't answer"; }
    }

    // ----- What it is -----

    static void Identity(FactSheet s, Chip c)
    {
        var m = Ids.Match(c.Device.Id);
        s.Put("gpu.name", c.Device.Name);
        s.Put("gpu.ids", IdsText(c.Device.Id));
        s.Put("gpu.revision", m.Groups[5].Success ? m.Groups[5].Value.ToUpperInvariant() : null);
    }

    /// "10DE 2484 - 10DE 146B": the chip's maker and model, then the card's, from a PNPDeviceID.
    public static string? IdsText(string pnp)
    {
        var m = Ids.Match(pnp);
        if (!m.Success) return null;
        string chip = $"{m.Groups[1].Value} {m.Groups[2].Value}", card = m.Groups[3].Success ? $"{m.Groups[4].Value} {m.Groups[3].Value}" : "";
        return (card == "" || card == "0000 0000" ? chip : $"{chip} - {card}").ToUpperInvariant();
    }

    // ----- Memory -----

    static RegistryKey? Key(Chip c) => c.Node is uint n && GpuPci.DriverKey(n) is string k ? Open(@"SYSTEM\CurrentControlSet\Control\Class\" + k) : null;

    static RegistryKey? Open(string path)
    {
        try { return Registry.LocalMachine.OpenSubKey(path); }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or IOException) { return null; }
    }

    /// What the driver told Windows the memory's size is. (WMI's AdapterRAM stops at 4 GB.)
    static double? MemoryMb(Chip c)
    {
        using var k = Key(c);
        ulong? bytes = k?.GetValue("HardwareInformation.qwMemorySize") switch { long n => (ulong)n, byte[] { Length: >= 8 } b => BitConverter.ToUInt64(b, 0), _ => null };
        return bytes is ulong x and > 0 and < 1UL << 42 ? Math.Round(x / 1048576.0) : null;
    }

    static void Memory(FactSheet s, Chip c, Kmt? kernel)
    {
        // D3DKMT_SEGMENTSIZEINFO (KMTQAITYPE_GETSEGMENTSIZE, 3): the chip's own memory, the PC's memory set aside for it, and what it may borrow.
        var sizes = kernel?.Ask(3, 24);
        double? Mb(int at) => sizes != null && BitConverter.ToUInt64(sizes, at) is ulong n and > 0 and < 1UL << 42 ? Math.Round(n / 1048576.0) : null;
        // A chip inside the processor has no memory of its own, only what the board sets aside.
        s.If("gpu.memory.size", c.Integrated ? Mb(0) ?? Mb(8) ?? MemoryMb(c) : MemoryMb(c) ?? Mb(0));
        s.If("gpu.memory.shared", Mb(16));
        if (c.Integrated)
        {
            const string Own = "It uses the PC's own memory";
            foreach (var f in new[] { "gpu.memory.type", "gpu.memory.maker", "gpu.memory.bus", "gpu.memory.rate", "gpu.memory.ecc" }) s.Why(f, No.Unsupported, Own);
        }
    }

    // ----- The video BIOS -----

    /// What the whole PC's firmware says, read once for every chip.
    sealed record Pc(string Mode, bool? Gpt, byte[]? OldRom, byte[]? Vfct);

    [DllImport("kernel32.dll", SetLastError = true)] static extern uint GetSystemFirmwareTable(uint provider, uint id, byte[]? buffer, uint size);

    static byte[]? Table(uint provider, uint id)
    {
        uint size = GetSystemFirmwareTable(provider, id, null, 0);
        if (size is 0 or > 16 << 20) return null;
        var b = new byte[size];
        uint got = GetSystemFirmwareTable(provider, id, b, size);
        return got == 0 || got > size ? null : b[..(int)got];
    }

    static Pc Firmware()
    {
        bool? gpt = BootDisk.SystemDisk()?["style"]?.ToString() switch { "gpt" => true, "mbr" => false, _ => null };
        // 'FIRM' 0xC0000 is the memory where a video BIOS sits when the board starts it the old way. 'ACPI' 'VFCT' is where an AMD card's UEFI start leaves its own.
        return new Pc(BootDisk.Mode(), gpt, Table(0x4649524D, 0xC0000), Table(0x41435049, BitConverter.ToUInt32("VFCT"u8)));
    }

    /// Whether a video BIOS was started the old way: its mark (55 AA) and its PCI header ("PCIR", where bytes 24 and 25 point)
    /// are at the start of that memory. Then CSM is on.
    public static bool OldVideoBios(byte[] rom) =>
        rom.Length > 0x20 && rom[0] == 0x55 && rom[1] == 0xAA && BitConverter.ToUInt16(rom, 0x18) is ushort at && at + 4 <= rom.Length && rom.AsSpan(at, 4).SequenceEqual("PCIR"u8);

    /// Whether CSM is off. A PC started in legacy mode has it on. One started in UEFI mode can still have it on, for the video BIOS.
    public static bool? CsmOff(string mode, byte[]? oldRom, bool gop) =>
        mode == "legacy" ? false : mode != "uefi" ? null : oldRom != null ? !OldVideoBios(oldRom) : gop ? true : null;

    /// Whether AMD's VFCT table (UEFI_ACPI_VFCT in Linux' atombios.h, MIT) holds the video BIOS of the card at this place:
    /// the first image is where byte 52 points, and each has a 28-byte head with its bus, device, function and, last, its length.
    public static bool InVfct(byte[] t, uint bus, uint device)
    {
        if (t.Length < 0x4C) return false;
        long at = BitConverter.ToUInt32(t, 0x34);
        for (int i = 0; i < 16 && at >= 0x4C && at + 28 <= t.Length; i++)
        {
            uint length = BitConverter.ToUInt32(t, (int)at + 24);
            if (length == 0) return false;
            if (BitConverter.ToUInt32(t, (int)at) == bus && BitConverter.ToUInt32(t, (int)at + 4) == device) return true;
            at += 28 + length;
        }
        return false;
    }

    /// NVIDIA's version as people write it, "94.04.3A.40.6A", from the way its driver puts it in the registry, "Version94.4.3a.40.6a".
    public static string? BiosWords(string? s)
    {
        string t = Regex.Replace((s ?? "").Replace('\0', ' ').Trim(), "^Version ?", "", RegexOptions.IgnoreCase);
        if (Regex.IsMatch(t, @"^[0-9a-f]{1,2}(\.[0-9a-f]{1,2}){4}\z", RegexOptions.IgnoreCase)) return string.Join('.', t.Split('.').Select(x => x.PadLeft(2, '0').ToUpperInvariant()));
        return t.Length is > 2 and <= 80 && t.Any(char.IsAsciiDigit) ? t : null;
    }

    static string Wide(byte[] b, int at, int bytes) => Encoding.Unicode.GetString(b, at, bytes) is var t && t.IndexOf('\0') is int end and >= 0 ? t[..end] : t;

    static void Bios(FactSheet s, Chip c, Kmt? kernel, Pc pc, (uint Bus, uint Device, uint Function)? place)
    {
        // D3DKMT_GPUVERSION (KMTQAITYPE 64): an index, then the video BIOS's version and the chip's family, 32 characters each.
        if (kernel?.Ask(64, 132) is byte[] v) s.If("gpu.bios", BiosWords(Wide(v, 4, 64)));
        using (var k = Key(c)) s.If("gpu.bios", BiosWords(k?.GetValue("HardwareInformation.BiosString") switch { string t => t, byte[] b => Encoding.Unicode.GetString(b), _ => null }));

        // D3DKMT_ADAPTERTYPE (KMTQAITYPE_ADAPTERTYPE, 15): bit 3 is the card the PC started its picture on.
        bool post = kernel?.Ask(15, 4) is byte[] kind && (kind[0] & 8) != 0;
        bool old = pc.OldRom != null && OldVideoBios(pc.OldRom);
        bool? gop = pc.Vfct != null && place is var (bus, device, _) && InVfct(pc.Vfct, bus, device) ? true : pc.Mode == "uefi" && post && !old ? true : null;
        if (gop == true) s.Put("gpu.uefi", true);
        else s.Why("gpu.uefi", No.Unsupported, c.Integrated ? "It has no video BIOS of its own: the board's BIOS starts it" : post ? "Can't be told while CSM is on" : "Can only be told for the card the PC starts its picture on");
        if (CsmOff(pc.Mode, pc.OldRom, gop == true) is bool off) s.Put("gpu.rebar.csm", off);
        else s.Why("gpu.rebar.csm", No.Failed, "Windows didn't say");
        if (pc.Gpt != null) s.Put("gpu.rebar.gpt", pc.Gpt);
        else s.Why("gpu.rebar.gpt", No.Failed, "Windows didn't say");
        if (pc.Mode is "uefi" or "legacy") s.Put("gpu.rebar.uefi", pc.Mode == "uefi");
        else s.Why("gpu.rebar.uefi", No.Failed, "Windows didn't say");
        s.Put("gpu.rebar.os64", Environment.Is64BitOperatingSystem);
    }

    // ----- The driver -----

    static readonly Guid DriverKeys = new("A8B865DD-2E3D-4094-AD97-E593A70C75D6");

    /// WDDM's version from D3DKMT_DRIVERVERSION: 3200 is 3.2, 1105 is 1.1.
    public static string? Wddm(uint n) => n is >= 1000 and < 10_000 ? $"{n / 1000}.{n % 1000 / 100}" : null;

    /// How the driver is signed, from what its signer's certificate is for (Enhanced Key Usage). Microsoft's hardware tests
    /// give ...10.3.5, signing without them ...10.3.5.1, and Windows' own files ...10.3.6.
    /// https://learn.microsoft.com/windows-hardware/drivers/dashboard/code-signing-validate
    public static string? Signature(IReadOnlyCollection<string> uses, string signer)
    {
        const string Hardware = "1.3.6.1.4.1.311.10.3.5";
        return uses.Contains(Hardware) ? "WHQL" : uses.Contains(Hardware + ".1") ? "Attested by Microsoft, without WHQL tests" : uses.Contains("1.3.6.1.4.1.311.10.3.6") ? "Part of Windows" : signer.Length > 0 ? $"Signed by {signer}" : null;
    }

    static string? SignatureOf(string inf)
    {
        try
        {
            if (Drivers.StoreLocation(Drivers.Published(inf)) is not string stored || Path.GetDirectoryName(stored) is not string folder) return null;
            foreach (string cat in Directory.EnumerateFiles(folder, "*.cat"))
            {
                var certs = new X509Certificate2Collection();
                certs.Import(File.ReadAllBytes(cat));
                try
                {
                    // The signer is the certificate that no other in the file was made from.
                    var signer = certs.FirstOrDefault(x => certs.All(y => y == x || y.Issuer != x.Subject));
                    if (signer == null) continue;
                    var uses = signer.Extensions.OfType<X509EnhancedKeyUsageExtension>().SelectMany(x => x.EnhancedKeyUsages.Cast<System.Security.Cryptography.Oid>()).Select(o => o.Value ?? "").ToList();
                    return Signature(uses, signer.GetNameInfo(X509NameType.SimpleName, forIssuer: false));
                }
                finally { foreach (var x in certs) x.Dispose(); }
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.Cryptography.CryptographicException) { }
        return null;
    }

    static string? Prop(Chip c, uint pid) => c.Node is uint n && PciLink.Property(n, DriverKeys, pid) is byte[] b && Encoding.Unicode.GetString(b).TrimEnd('\0') is { Length: > 0 } t ? t : null;

    static void Driver(FactSheet s, Chip c, Kmt? kernel)
    {
        var d = c.Device;
        using var k = Key(c);
        s.Put("gpu.driver.version", c.Basic ? "Windows' own basic driver" : c.Vendor == "nvidia" ? Inventory.DriverVersion("nvidia", d.Version) : k?.GetValue("RadeonSoftwareVersion") as string is { Length: > 0 } adrenalin ? adrenalin : d.Version);
        s.Put("gpu.driver.windows", d.Version);
        s.Put("gpu.driver.date", d.Date);
        s.Put("gpu.driver.signature", SignatureOf(d.Inf));
        s.Put("gpu.driver.provider", d.Provider);
        s.Put("gpu.driver.installed", d.Installed is long at ? DateTimeOffset.FromUnixTimeMilliseconds(at).LocalDateTime.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null);
        s.Put("gpu.driver.inf", d.Inf);
        s.Put("gpu.driver.section", Prop(c, 6));
        s.Put("gpu.driver.registry", c.Node is uint n && GpuPci.DriverKey(n) is string key ? @"HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\Class\" + key : null);
        s.Put("gpu.driver.wddm", kernel?.Ask(13, 4) is byte[] v ? Wddm(BitConverter.ToUInt32(v)) : null);
        s.If("gpu.driver.scheduling", GpuScheduling.Of(d.Id) switch { { Supported: false } => "Not supported", { On: true } => "On", { On: false } => "Off", _ => null });

        if (c.Basic) s.Why("gpu.driver.kind", No.Driver);
        else if (c.Vendor == "nvidia")
        {
            // NVIDIA's installer marks its DCH driver with DCHUVen, under the card's key or the driver's.
            using var service = Open(@"SYSTEM\CurrentControlSet\Services\nvlddmkm");
            s.Put("gpu.driver.kind", (k?.GetValue("DCHUVen") ?? service?.GetValue("DCHUVen")) != null ? "DCH" : "Standard");
        }
        else
        {
            // A DCH driver runs from Windows' driver store, never copied out of it.
            using var device = Open(@"SYSTEM\CurrentControlSet\Enum\" + d.Id);
            using var service = device?.GetValue("Service") is string name ? Open(@"SYSTEM\CurrentControlSet\Services\" + name) : null;
            s.Put("gpu.driver.kind", service?.GetValue("ImagePath") is string path ? path.Contains(@"DriverStore\FileRepository", StringComparison.OrdinalIgnoreCase) ? "DCH" : "Standard" : null);
        }
    }

    // ----- The bus -----

    /// A link as a person writes it: "3.0 x16". PCI Express's first speed is written 1.1, as every card since 2005 has it.
    static string Link((int Gen, int Lanes) l) => $"{l.Gen switch { 1 => "1.1", _ => $"{l.Gen}.0" }} x{l.Lanes}";

    /// The fastest link the card and its slot both do. Lanes never rest, so the ones in use now are the ones it has.
    public static (int Gen, int Lanes) Reach((int Gen, int Lanes) card, (int Gen, int Lanes)? slot, int lanesNow) => (Math.Min(card.Gen, slot?.Gen ?? card.Gen), Math.Min(card.Lanes, lanesNow));

    /// What keeps the link where it is, in plain words.
    public static string Limit((int Gen, int Lanes) card, (int Gen, int Lanes) slot, int lanesNow)
    {
        var why = new List<string>();
        if (slot.Gen < card.Gen) why.Add($"The slot and the processor behind it go up to PCIe {slot.Gen}.0, and the card to {card.Gen}.0. They work together at the slower of the two");
        if (lanesNow < card.Lanes) why.Add(slot.Lanes < card.Lanes ? $"The slot has {slot.Lanes} lanes and the card can use {card.Lanes}"
            : $"The card uses {lanesNow} of its {card.Lanes} lanes. Another slot or drive shares them, or the card isn't all the way in");
        return why.Count > 0 ? string.Join(". ", why) : slot.Gen > card.Gen ? $"The card: the slot goes up to PCIe {slot.Gen}.0" : "Nothing: the card and the slot match";
    }

    static void Bus(FactSheet s, Chip c)
    {
        string[] fields = ["gpu.bus.card", "gpu.bus.slot", "gpu.bus.reach", "gpu.bus.now", "gpu.bus.limit"];
        if (c.Integrated) { s.WhyAll(fields, No.Unsupported, "It's inside the processor, not in a slot"); return; }
        static (int, int)? Pair(uint? gen, uint? lanes) => gen is >= 1 and <= 8 && lanes is >= 1 and <= 32 ? ((int)gen, (int)lanes) : null;
        if (c.Node is uint chip)
        {
            uint edge = PciLink.Edge(chip);
            var card = Pair(PciLink.Read(edge, 11), PciLink.Read(edge, 12));
            var now = Pair(PciLink.Read(edge, 9), PciLink.Read(edge, 10));
            var slot = PciLink.Parent(edge) is uint port ? Pair(PciLink.Read(port, 11), PciLink.Read(port, 12)) : null;
            if (card is var (gen, lanes)) s.Put("gpu.bus.card", $"PCIe {Link((gen, lanes))}");
            if (slot is var (sg, sl)) s.Put("gpu.bus.slot", $"PCIe {Link((sg, sl))}");
            if (card is { } a && now is { } b)
            {
                var reach = Reach(a, slot, b.Item2);
                s.Put("gpu.bus.reach", $"PCIe {Link(reach)}");
                s.Put("gpu.bus.now", $"PCIe {Link(b)}{(b.Item1 < reach.Gen ? ", resting" : "")}");
                if (slot is { } from) s.Put("gpu.bus.limit", Limit(a, from, b.Item2));
            }
        }
        s.WhyAll(fields, No.Unsupported, "Windows doesn't say. In a virtual machine the card has no slot of its own");
    }

    // ----- Resizable BAR -----

    static void Rebar(FactSheet s, Chip c, Pc pc)
    {
        double[] bars = c.Node is uint n ? GpuPci.Bars(GpuPci.Ranges(n)) : [];
        for (int i = 0; i < 3; i++)
            if (i < bars.Length) s.Put($"gpu.rebar.bar{i}", bars[i]);
            else s.Why($"gpu.rebar.bar{i}", bars.Length > 0 ? No.Unsupported : No.Failed, bars.Length > 0 ? "It has no such window" : "Windows doesn't list the card's windows");
        s.If("gpu.rebar.above4g", c.Node is uint m ? GpuPci.Above4G(m) : null);
        s.Why("gpu.rebar.above4g", No.Failed, "Windows doesn't list the board's windows");
        if (c.Integrated)
        {
            const string Shared = "It uses the PC's own memory, which the processor always reaches in full";
            s.Why("gpu.rebar.on", No.Unsupported, Shared).Why("gpu.rebar.hardware", No.Unsupported, Shared);
        }
        // Without it a card's memory shows through a window of 256 MB at most.
        else if (bars.Length > 0) s.Put("gpu.rebar.on", bars.Max() > 256);
        else s.Why("gpu.rebar.on", No.Failed, "Windows doesn't list the card's windows");
    }

    // ----- Screens and links -----

    /// DISPLAYCONFIG_VIDEO_OUTPUT_TECHNOLOGY (wingdi.h) in words.
    static string Plug(uint tech) => tech switch { 0 => "VGA", 4 => "DVI", 5 => "HDMI", 6 or 11 or 13 or 0x80000000 => "built in", 10 => "DisplayPort", 15 => "Miracast", 16 or 17 => "virtual", 18 => "USB-C", _ => "other" };

    static List<string> Screens(string pnp)
    {
        // A screen names its chip by device path: "\\?\pci#ven_10de&dev_2484...#{...}", the id with # for every backslash.
        string path = pnp.Replace('\\', '#');
        try { return Native.Screens().Where(x => x.adapter.Contains(path, StringComparison.OrdinalIgnoreCase)).Select(x => $"{x.name} ({Plug(x.tech)})").ToList() is { Count: > 0 } on ? on : ["None"]; }
        catch (Exception e) when (e is EntryPointNotFoundException or MarshalDirectiveException) { return ["None"]; }
    }

    static void Links(FactSheet s, Chip c, IReadOnlyList<Chip> all)
    {
        if (c.Integrated) s.Put("gpu.external", false).Why("gpu.sli", No.Unsupported, "It's inside the processor, so there's no second one to link");
        else if (c.Vendor == "amd" && all.Count(x => x.Vendor == "amd" && !x.Integrated) == 1) s.Put("gpu.sli", "Off: it's the only AMD card");
        else if (c.Vendor == "intel") s.Why("gpu.sli", No.Unsupported, "Intel cards don't link up for games");
        if (c.Vendor is "amd" or "intel") s.Why("gpu.hdcp", No.Unsupported, $"{Who(c.Vendor)}'s driver only tells the app that plays the film");
    }

    // ----- Why the rest has no value -----

    static readonly string[] Windows = ["gpu.name", "gpu.ids", "gpu.revision", "gpu.memory.size", "gpu.memory.shared", "gpu.driver.version", "gpu.driver.windows", "gpu.driver.date", "gpu.driver.signature", "gpu.driver.provider", "gpu.driver.installed", "gpu.driver.inf", "gpu.driver.section", "gpu.driver.registry", "gpu.driver.wddm", "gpu.driver.scheduling", "gpu.driver.kind", "gpu.bus.location"];

    static void Rest(FactSheet s, Chip c, string? why, bool companion)
    {
        string who = Who(c.Vendor);
        s.WhyAll(Windows, c.Basic ? No.Driver : No.Failed, c.Basic ? null : "Windows doesn't say for this one");
        if (c.Integrated)
        {
            foreach (var f in new[] { "gpu.limit.fan", "gpu.board.part", "gpu.board.biosDate", "gpu.board.inforom", "gpu.board.serial", "gpu.board.uuid", "gpu.timings", "gpu.bios" }) s.Why(f, No.Unsupported, "It's part of the processor");
        }
        if (c.Vendor != "nvidia") s.Why("gpu.board.inforom", No.Unsupported, "Only NVIDIA cards have one").Why("gpu.clock.shader", No.Unsupported, "Its shaders run at the GPU clock");
        else s.Why("gpu.timings", No.Unsupported, "NVIDIA doesn't let programs see them").Why("gpu.clock.curve", No.Unsupported, "NVIDIA doesn't tell apps how to read it");
        // What Direct3D, Vulkan and the others can do on the chip (gpu.api.*) is another reader's to answer.
        var mine = PartFacts.Fields("gpu").Where(f => !f.StartsWith("gpu.api.", StringComparison.Ordinal));
        if (c.Asleep) s.WhyAll(mine, No.Asleep);
        else if (companion) s.WhyAll(mine, No.Asleep, $"Not asked, so the other {who} chip stays asleep");
        else if (c.Basic) s.WhyAll(mine, No.Driver);
        else if (c.Device.Problem is int code) s.WhyAll(mine, No.Failed, code == 22 ? "The card is turned off in Device Manager" : $"Windows can't run the card now (code {code} in Device Manager)");
        else if (why != null) s.WhyAll(mine, No.Failed, why);
        else
        {
            s.Why("gpu.clock.shader", No.Unsupported, "Its shaders run at the GPU clock");
            s.WhyAll(mine, No.Unsupported, c.Vendor == "other" ? "Its driver doesn't tell Windows" : $"{who}'s driver doesn't say for this one");
        }
    }

    // ----- For --selftest -----

    public static IEnumerable<string> SelfChecks()
    {
        foreach (var p in GpuPci.SelfChecks().Concat(NvApi.CardChecks()).Concat(Adl.SelfChecks()).Concat(Igcl.SelfChecks())) yield return p;
        if (IdsText(@"PCI\VEN_10DE&DEV_2484&SUBSYS_146B10DE&REV_A1\4&2283F625&0&0008") != "10DE 2484 - 10DE 146B" || IdsText(@"PCI\VEN_1414&DEV_5353&SUBSYS_00000000&REV_00\3") != "1414 5353") yield return "a graphics card's ids read wrong";
        if (BiosWords("Version94.4.3a.40.6a\0") != "94.04.3A.40.6A" || BiosWords("113-D5120700-102") != "113-D5120700-102" || BiosWords("") != null) yield return $"a video BIOS version reads wrong ({BiosWords("Version94.4.3a.40.6a")})";
        if (Wddm(3200) != "3.2" || Wddm(1105) != "1.1" || Wddm(0) != null) yield return "a WDDM version reads wrong";
        if (Signature(["1.3.6.1.5.5.7.3.3", "1.3.6.1.4.1.311.10.3.5"], "Microsoft Windows Hardware Compatibility Publisher") != "WHQL"
            || Signature(["1.3.6.1.4.1.311.10.3.5.1"], "Microsoft Windows Hardware Compatibility Publisher")?.StartsWith("Attested") != true || Signature([], "Some Maker") != "Signed by Some Maker") yield return "a driver's signature reads wrong";

        // An RTX 3070 on a Z370 board, at rest and at work, then a card in too small a slot.
        if (Link(Reach((4, 16), (3, 16), 16)) != "3.0 x16" || !Limit((4, 16), (3, 16), 16).Contains("PCIe 3.0") || Limit((4, 16), (4, 16), 16) != "Nothing: the card and the slot match") yield return "what limits a card's link reads wrong";
        if (Link(Reach((4, 16), (4, 4), 4)) != "4.0 x4" || !Limit((4, 16), (4, 4), 4).Contains("4 lanes") || !Limit((4, 16), (4, 16), 8).Contains("8 of its 16")) yield return "a card with too few lanes reads wrong";

        var rom = new byte[0x200];
        if (CsmOff("uefi", rom, false) != true || CsmOff("legacy", null, false) != false || CsmOff("uefi", null, false) != null) yield return "CSM reads wrong";
        rom[0] = 0x55; rom[1] = 0xAA; rom[0x18] = 0x40; "PCIR"u8.CopyTo(rom.AsSpan(0x40));
        if (CsmOff("uefi", rom, false) != false) yield return "a video BIOS started the old way wasn't seen";

        var vfct = new byte[0x4C + 28 + 100];
        BitConverter.TryWriteBytes(vfct.AsSpan(0x34), 0x4C); BitConverter.TryWriteBytes(vfct.AsSpan(0x4C), 3u); BitConverter.TryWriteBytes(vfct.AsSpan(0x4C + 24), 100u);
        if (!InVfct(vfct, 3, 0) || InVfct(vfct, 1, 0) || InVfct(new byte[10], 0, 0)) yield return "an AMD card's UEFI start reads wrong";

        // Every maker's chip, asleep, with Windows' own driver or gone from under Rig, still has an answer for every fact.
        var fields = PartFacts.Fields("gpu").Where(f => !f.StartsWith("gpu.api.", StringComparison.Ordinal)).ToList();
        var pc = new Pc("uefi", true, new byte[0x200], null);
        foreach (string ven in new[] { "10DE", "1002", "8086", "15AD" })
            foreach (var (built, basic, asleep) in new[] { (false, false, false), (true, false, false), (false, true, false), (false, false, true) })
            {
                var device = new Drivers.Device($@"PCI\VEN_{ven}&DEV_0000&SUBSYS_00000000&REV_00\RIGSELFTEST", "Stand-in", "Display", "oem0.inf");
                var chip = new Chip(device, null, Vendor(device.Id), built, basic, asleep);
                FactSheet? got = null;
                string? threw = null;
                try { got = One(chip, true, pc, [chip]); } catch (Exception e) { threw = e.ToString(); }
                if (threw != null) { yield return $"a {ven} chip's facts threw: {threw}"; continue; }
                var left = fields.Where(f => !got!.Facts.ContainsKey(f)).ToList();
                var extra = got!.Facts.Keys.Where(f => !fields.Contains(f)).ToList();
                if (left.Count > 0 || extra.Count > 0) yield return $"a {ven} chip (built in {built}, basic {basic}, asleep {asleep}) left out {string.Join(", ", left)} and added {string.Join(", ", extra)}";
            }
    }
}
