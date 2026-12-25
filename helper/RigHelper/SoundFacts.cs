// Each speaker's and microphone's facts for its sheet: one unit for every one Windows has ready to use, with the chip
// behind it, how it runs now, what it can take with nothing in between, and its jack. From Windows' audio interface
// (Audio.cs), its map from an endpoint to the device and jack behind it (devicetopology.h), and the device tree. It asks
// what formats would work and opens nothing, so it makes no sound and stops none.

using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

namespace Rig.Helper;

public static class SoundFacts
{
    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner) => Audio.FactSheets();
    public static IEnumerable<string> SelfChecks() => Audio.FactChecks();
}

public static partial class Audio
{
    static T? Try<T>(Func<T?> read) { try { return read(); } catch (Exception) { return default; } }

    [ComImport, Guid("2A07407E-6497-4A18-9787-32F79BD0D98F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDeviceTopology
    {
        [PreserveSig] int GetConnectorCount(out uint count);
        [PreserveSig] int GetConnector(uint index, out IConnector connector);
    }

    /// The methods after the last one used are left off; the ones before it hold its place in the table.
    [ComImport, Guid("9C2C4058-23F5-41DE-877A-DF3AF236A09E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IConnector
    {
        [PreserveSig] int GetKind(out int type);
        [PreserveSig] int GetDataFlow(out int flow);
        [PreserveSig] int ConnectTo(IntPtr other);
        [PreserveSig] int Disconnect();
        [PreserveSig] int IsConnected(out int connected);
        [PreserveSig] int GetConnectedTo(out IConnector other);
        [PreserveSig] int GetConnectorIdConnectedTo([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetDeviceIdConnectedTo([MarshalAs(UnmanagedType.LPWStr)] out string id);
    }

    [ComImport, Guid("AE2DE0E4-5BCA-4F2D-AA46-5D13F8FDB3A9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPart
    {
        [PreserveSig] int GetName(out IntPtr name);
        [PreserveSig] int GetLocalId(out uint id);
        [PreserveSig] int GetGlobalId(out IntPtr id);
        [PreserveSig] int GetPartType(out int type);
        [PreserveSig] int GetSubType(out Guid type);
        [PreserveSig] int GetControlInterfaceCount(out uint count);
        [PreserveSig] int GetControlInterface(uint index, out IntPtr control);
        [PreserveSig] int EnumPartsIncoming(out IntPtr parts);
        [PreserveSig] int EnumPartsOutgoing(out IntPtr parts);
        [PreserveSig] int GetTopologyObject(out IntPtr topology);
        [PreserveSig] int Activate(uint clsCtx, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    }

    [StructLayout(LayoutKind.Sequential)] struct KSJACK_DESCRIPTION { public uint channels, color; public int kind, where, box, port, connected; }

    [ComImport, Guid("4509F757-2D46-4637-8E62-CE7DB944F57B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IKsJackDescription
    {
        [PreserveSig] int GetJackCount(out uint count);
        [PreserveSig] int GetJackDescription(uint index, out KSJACK_DESCRIPTION description);
    }

    // PKEY_AudioEndpoint_FormFactor 0 and _Disable_SysFx 5, and PKEY_AudioEngine_DeviceFormat (mmdeviceapi.h).
    static readonly Guid EndpointSet = new("1da5d803-d492-4edd-8c23-e0c0ffee7f0e"), EngineSet = new("f19f064d-082c-4e27-bc73-6882a1bb8e4c");
    const int AUDCLNT_E_EXCLUSIVE_MODE_NOT_ALLOWED = unchecked((int)0x8889000E);

    static T? Prop<T>(IPropertyStore store, Guid set, uint pid, Func<PROPVARIANT, T?> read)
    {
        var key = new PROPERTYKEY { fmtid = set, pid = pid };
        if (store.GetValue(ref key, out var v) != 0) return default;
        try { return read(v); } finally { PropVariantClear(ref v); }
    }

    internal static IEnumerable<FactSheet> FactSheets()
    {
        var sheets = new List<FactSheet>();
        IMMDeviceEnumerator e;
        try { e = Enumerator(); } catch (Exception x) when (x is COMException or InvalidCastException) { return sheets; }
        try
        {
            foreach (var flow in new[] { Flow.Render, Flow.Capture })
            {
                string apps = DefaultId(e, flow, Role.Console), calls = DefaultId(e, flow, Role.Communications);
                foreach (var (id, name) in Active(e, flow))
                {
                    if (e.GetDevice(id, out var d) != 0) continue;
                    // An endpoint that fails half way keeps what it said.
                    var s = new FactSheet("audio", id, name.Length > 0 ? name : "Sound device", main: flow == Flow.Render && Same(id, apps), kind: flow == Flow.Render ? "output" : "input");
                    try { Fill(s, d, flow, Same(id, apps), Same(id, calls)); }
                    catch (Exception x) when (x is COMException or InvalidCastException or ExternalException) { }
                    finally { Marshal.ReleaseComObject(d); }
                    s.WhyAll(PartFacts.Fields("audio"), No.Unsupported, "This device doesn't say");
                    sheets.Add(s);
                }
            }
        }
        finally { Marshal.ReleaseComObject(e); }
        return sheets;
    }

    static void Fill(FactSheet s, IMMDevice d, Flow flow, bool apps, bool calls)
    {
        void Say(string field, string? v, string say) { if (!string.IsNullOrWhiteSpace(v)) s.Put("audio." + field, v); else s.Why("audio." + field, No.Unsupported, say); }
        Say("name", s.Name, "Windows has no name for it");
        Say("used", apps && calls ? "Everything" : apps ? "Apps and games" : calls ? "Calls" : "Only apps that pick it", "");
        Wave? now = null;
        if (d.OpenPropertyStore(STGM_READ, out var store) == 0)
            try
            {
                Say("kind", Prop(store, EndpointSet, 0, v => v.vt == 19 ? FormFactor(v.u, flow) : null), "Windows doesn't say");
                Say("effects", Prop(store, EndpointSet, 5, v => v.vt == 19 ? v.u == 0 ? "On" : "Off" : null), "The driver has no switch for them");
                now = Prop(store, EngineSet, 0, v => v.vt == 65 && v.u is >= 16 and <= 256 && v.blob != IntPtr.Zero ? WaveOf(Bytes(v.blob, (int)v.u)) : null);
            }
            finally { Marshal.ReleaseComObject(store); }
        if (now != null) s.Put("audio.rate", $"{Khz(now.Rate)} kHz").Put("audio.bits", $"{now.Bits}-bit{(now.Float ? " floating point" : "")}").Put("audio.channels", Channels(now.Channels, flow));

        var iid = IAudioClientId;
        if (d.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out object client) == 0)
            try { Client(s, (IAudioClient)client, now); } finally { Marshal.ReleaseComObject(client); }

        var (device, jack) = Behind(d);
        Jack(s, jack);
        Hardware(s, device);
    }

    static byte[] Bytes(IntPtr p, int size) { var b = new byte[size]; Marshal.Copy(p, b, 0, size); return b; }

    // ----- Formats -----

    /// A WAVEFORMATEX, with the real number of bits where the longer form gives it.
    internal sealed record Wave(int Channels, int Rate, int Bits, bool Float);
    internal static Wave? WaveOf(ReadOnlySpan<byte> b)
    {
        if (b.Length < 16) return null;
        int tag = BitConverter.ToUInt16(b), channels = BitConverter.ToUInt16(b[2..]), rate = BitConverter.ToInt32(b[4..]), bits = BitConverter.ToUInt16(b[14..]);
        bool wide = tag == 0xFFFE && b.Length >= 40;
        if (wide && BitConverter.ToUInt16(b[18..]) is > 0 and var real && real <= bits) bits = real;
        return channels is > 0 and <= 32 && rate is >= 4000 and <= 1_536_000 && bits is >= 8 and <= 64 ? new(channels, rate, bits, tag == 3 || wide && new Guid(b.Slice(24, 16)) == FloatSubtype) : null;
    }

    static readonly Guid PcmSubtype = new("00000001-0000-0010-8000-00aa00389b71");
    /// A WAVEFORMATEXTENSIBLE of whole-number samples: 40 bytes.
    internal static byte[] Pcm(int channels, int rate, int bits, int room)
    {
        var b = new byte[40];
        void Two(int at, int v) => BitConverter.TryWriteBytes(b.AsSpan(at), (ushort)v);
        Two(0, 0xFFFE); Two(2, channels); BitConverter.TryWriteBytes(b.AsSpan(4), rate); BitConverter.TryWriteBytes(b.AsSpan(8), rate * channels * room / 8); Two(12, channels * room / 8); Two(14, room); Two(16, 22); Two(18, bits);
        BitConverter.TryWriteBytes(b.AsSpan(20), channels switch { 1 => 4u, 2 => 3u, 4 => 0x33u, 6 => 0x3Fu, 8 => 0x63Fu, _ => 0u });
        PcmSubtype.TryWriteBytes(b.AsSpan(24));
        return b;
    }

    static string Khz(int rate) => (rate / 1000.0).ToString("0.###", CultureInfo.InvariantCulture);
    static string Channels(int n, Flow flow) => n switch { 1 => "Mono", 2 => "Stereo", 6 when flow == Flow.Render => "5.1 surround", 8 when flow == Flow.Render => "7.1 surround", _ => $"{n} channels" };

    static unsafe void Client(FactSheet s, IAudioClient client, Wave? now)
    {
        if (client.GetMixFormat(out IntPtr wfx) == 0 && wfx != IntPtr.Zero)
            try { var f = ReadFormat(wfx); s.Put("audio.mix", $"{f.Bits}-bit{(f.Float ? " floating point" : "")}, {Khz(f.Rate)} kHz"); } finally { CoTaskMemFree(wfx); }
        // In units of 100 nanoseconds.
        if (client.GetDevicePeriod(out _, out long least) == 0 && least is > 0 and < 10_000_000) s.Put("audio.latency", $"{(least / 10_000.0).ToString("0.#", CultureInfo.InvariantCulture)} ms");

        bool refused = false;
        var rows = new List<object?[]>();
        int channels = now?.Channels ?? 2;
        foreach (int rate in new[] { 44_100, 48_000, 88_200, 96_000, 176_400, 192_000, 384_000 })
        {
            var depths = new List<string>();
            foreach (var (bits, room) in new[] { (16, 16), (24, 24), (24, 32), (32, 32) })
                fixed (byte* p = Pcm(channels, rate, bits, room))
                {
                    int hr = client.IsFormatSupported(1 /* exclusive */, (IntPtr)p, out IntPtr closest);
                    if (closest != IntPtr.Zero) CoTaskMemFree(closest);
                    refused |= hr == AUDCLNT_E_EXCLUSIVE_MODE_NOT_ALLOWED;
                    if (hr == 0 && !depths.Contains($"{bits}-bit")) depths.Add($"{bits}-bit");
                }
            if (depths.Count > 0) rows.Add([$"{Khz(rate)} kHz", string.Join(", ", depths)]);
        }
        s.Put("audio.exclusive", refused ? "No: it's turned off in the device's Windows settings" : rows.Count > 0 ? "Yes" : "Its driver takes none of the usual formats that way");
        if (rows.Count > 0) s.Table("audio.formats", ["Sample rate", "Bit depths"], rows);
        else s.Why("audio.formats", No.Unsupported, refused ? "It can't be asked while exclusive mode is off" : "Its driver takes none of the usual ones on their own");
    }

    /// EndpointFormFactor (mmdeviceapi.h).
    static string? FormFactor(uint n, Flow flow) => n switch { 0 => "On another PC", 1 => "Speakers", 2 => flow == Flow.Render ? "Line out" : "Line in", 3 => "Headphones", 4 => "Microphone", 5 => "Headset", 6 => "Handset", 7 or 8 => "Digital (S/PDIF)", 9 => "Screen or TV", _ => null };

    // ----- The device and jack behind an endpoint -----

    /// The device's interface path, and the jack as its driver describes it. An endpoint has one connector, joined to the device's own.
    static (string? Device, KSJACK_DESCRIPTION? Jack) Behind(IMMDevice d)
    {
        var iid = typeof(IDeviceTopology).GUID;
        if (d.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out object o) != 0) return default;
        IConnector? mine = null, theirs = null;
        try
        {
            if (((IDeviceTopology)o).GetConnector(0, out mine) != 0) return default;
            string? device = mine.GetDeviceIdConnectedTo(out string id) == 0 ? id : null;
            if (mine.GetConnectedTo(out theirs) != 0) return (device, null);
            var ask = typeof(IKsJackDescription).GUID;
            if (((IPart)theirs).Activate(CLSCTX_ALL, ref ask, out object j) != 0) return (device, null);
            try { var jacks = (IKsJackDescription)j; return (device, jacks.GetJackCount(out uint n) == 0 && n > 0 && jacks.GetJackDescription(0, out var jack) == 0 ? jack : null); }
            finally { Marshal.ReleaseComObject(j); }
        }
        catch (InvalidCastException) { return default; }
        finally { if (theirs != null) Marshal.ReleaseComObject(theirs); if (mine != null) Marshal.ReleaseComObject(mine); Marshal.ReleaseComObject(o); }
    }

    static void Jack(FactSheet s, KSJACK_DESCRIPTION? jack)
    {
        const string None = "It has no jack of its own, or its driver doesn't describe it";
        if (jack is not { } j) { s.WhyAll(["audio.jack", "audio.jackKind", "audio.jackColor", "audio.plugged"], No.Unsupported, None); return; }
        // The enums EPcxGenLocation, EPcxGeoLocation, EPcxConnectionType and EPxcPortConnection of ksmedia.h.
        string? where = j.port == 1 || j.box == 1 ? "Built in" : j.where switch { 1 or 7 => "Back", 2 => "Front", 3 => "Left side", 4 => "Right side", 5 => "Top", 6 => "Underneath", 9 => "Inside the lid", 11 => "HDMI", 12 => "On the lid", _ => null };
        if (where != null) s.Put("audio.jack", where); else s.Why("audio.jack", No.Unsupported, "Its driver doesn't say where");
        string? kind = j.kind switch { 1 => "3.5 mm jack", 2 => "6.3 mm jack", 3 => "Inside the PC", 4 => "RCA", 5 => "Optical", 6 => "Digital", 7 => "Analog", 8 => "DIN", 9 => "XLR", 11 => "Several in one", _ => null };
        if (kind != null) s.Put("audio.jackKind", kind); else s.Why("audio.jackKind", No.Unsupported, "Its driver doesn't say");
        if (where != "Built in" && j.kind is 1 or 2 && Paint(j.color) is string color) s.Put("audio.jackColor", color); else s.Why("audio.jackColor", No.Unsupported, "Only 3.5 mm jacks have one");
        s.Put("audio.plugged", j.connected != 0);
    }

    /// A jack's color, red in the high byte, as the usual jack colors are called. Zero is a driver that doesn't say.
    internal static string? Paint(uint rgb)
    {
        double r = rgb >> 16 & 255, g = rgb >> 8 & 255, b = rgb & 255, max = Math.Max(r, Math.Max(g, b)), min = Math.Min(r, Math.Min(g, b));
        if (rgb == 0) return null;
        if (max - min < 24) return max < 60 ? "Black" : max > 200 ? "White" : "Grey";
        double hue = max == r ? 60 * ((g - b) / (max - min)) : max == g ? 120 + 60 * ((b - r) / (max - min)) : 240 + 60 * ((r - g) / (max - min));
        if (hue < 0) hue += 360;
        return hue < 12 || hue >= 345 ? min > 90 ? "Pink" : "Red" : hue < 45 ? "Orange" : hue < 70 ? "Yellow" : hue < 170 ? "Green" : hue < 255 ? "Blue" : hue < 290 ? "Purple" : "Pink";
    }

    /// "{2}.\\?\hdaudio#func_01&ven_10ec&dev_0892#4&1a2b#{guid}\topo" is the device "HDAUDIO\FUNC_01&VEN_10EC&DEV_0892\4&1a2b".
    internal static string? DeviceOf(string? path)
    {
        int at = path?.IndexOf(@"\\?\", StringComparison.Ordinal) ?? -1;
        string[] parts = at < 0 ? [] : path![(at + 4)..].Split('#');
        return parts.Length >= 3 && parts.Take(3).All(p => p.Length > 0 && !p.Contains('\\')) ? string.Join('\\', parts.Take(3)) : null;
    }

    static void Hardware(FactSheet s, string? path)
    {
        string[] fields = ["audio.adapter", "audio.codec", "audio.maker", "audio.ids", "audio.controller", "audio.driverVersion", "audio.driverDate", "audio.driverMaker"];
        if (DeviceOf(path) is not string instance || Try(() => DevNodes.Node(instance)) is not uint node) { s.WhyAll(fields, No.Unsupported, "Windows doesn't say which device is behind it"); return; }
        const string Quiet = "Windows doesn't say";
        void Say(string field, string? v, string say = Quiet) { if (!string.IsNullOrWhiteSpace(v)) s.Put("audio." + field, v); else s.Why("audio." + field, No.Unsupported, say); }
        Say("adapter", DevNodes.Name(node));
        Say("maker", DevNodes.Text(node, DevNodes.Maker));
        Say("driverVersion", DevNodes.Text(node, DevNodes.DriverVersion));
        Say("driverDate", DevNodes.Date(node, DevNodes.DriverDate));
        Say("driverMaker", DevNodes.Text(node, DevNodes.DriverProvider));
        var hd = Regex.Match(instance, @"VEN_([0-9A-F]{4})&DEV_([0-9A-F]{4})", RegexOptions.IgnoreCase);
        var usb = Regex.Match(instance, @"VID_([0-9A-F]{4})&PID_([0-9A-F]{4})", RegexOptions.IgnoreCase);
        var id = hd.Success ? hd : usb;
        Say("ids", id.Success ? $"{(usb.Success && !hd.Success ? "USB " : "")}{id.Groups[1].Value}:{id.Groups[2].Value}".ToUpperInvariant() : null);
        Say("codec", hd.Success ? Codec(hd.Groups[1].Value, hd.Groups[2].Value) : null, usb.Success ? "USB sound devices don't say which chip is inside" : "It has none this PC can see");
        Say("controller", DevNodes.Parent(node) is uint up ? DevNodes.Name(up) : null);
    }

    /// A High Definition Audio codec by its ids. Realtek's number is in the id itself, but for a few (as Linux's driver lists them).
    internal static string? Codec(string vendor, string device) => vendor.ToUpperInvariant() switch
    {
        "10EC" => device.ToUpperInvariant() switch { "0900" => "Realtek ALC1150", "0899" => "Realtek ALC898", "0B00" => "Realtek ALC S1200A", "1168" => "Realtek ALC1220", var d when d.All(char.IsAsciiDigit) => $"Realtek ALC{d.TrimStart('0')}", var d => $"Realtek ({d})" },
        "10DE" => "In the graphics card, for HDMI and DisplayPort (NVIDIA)", "1002" or "1AA8" => "In the graphics chip, for HDMI and DisplayPort (AMD)", "8086" => "In the graphics chip, for HDMI and DisplayPort (Intel)",
        "1013" => $"Cirrus Logic CS{device.TrimStart('0')}", "14F1" => $"Conexant CX{device}", "1102" => "Creative Sound Core", "1106" => "VIA", "11D4" => "Analog Devices", "111D" => "IDT", _ => null,
    };

    internal static IEnumerable<string> FactChecks()
    {
        if (WaveOf(Pcm(2, 48_000, 24, 32)) is not { Channels: 2, Rate: 48_000, Bits: 24, Float: false } || WaveOf(new byte[10]) != null || WaveOf(new byte[40]) != null) yield return "a sound format was read wrong";
        if (DeviceOf(@"{2}.\\?\hdaudio#func_01&ven_10ec&dev_0892#4&1a2b&0&0001#{6994ad04-93ef-11d0-a3cc-00a0c9223196}\topo") != @"hdaudio\func_01&ven_10ec&dev_0892\4&1a2b&0&0001" || DeviceOf(null) != null || DeviceOf("x") != null) yield return "a sound device's path was read wrong";
        if (Codec("10EC", "0892") != "Realtek ALC892" || Codec("10ec", "0900") != "Realtek ALC1150" || Codec("FFFF", "0000") != null) yield return "a sound chip was named wrong";
        if (Paint(0xB3C98C) != "Green" || Paint(0xF08080) != "Pink" || Paint(0x6A8BC8) != "Blue" || Paint(0) != null || Paint(0x101010) != "Black") yield return "a jack's color was told wrong";
        string? problem = null;
        try
        {
            foreach (var s in FactSheets()) if (PartFacts.Fields("audio").Where(f => !s.Facts.ContainsKey(f)).ToList() is { Count: > 0 } left) problem = $"\"{s.Name}\" left out {string.Join(", ", left)}";
        }
        catch (Exception e) { problem = $"reading the sound devices' facts failed: {e.Message}"; }
        if (problem != null) yield return problem;
    }
}
