// Sound for My PC's Devices tab (packages/core/src/sound.ts): the speakers and microphones Windows has and which is the
// default, through Windows' own audio interface (the MMDevice API, the one Windows' sound settings use).
//
// Three things use it:
//   Read      the active endpoints with their names and the defaults for apps (console) and calls (communications),
//             with the devices read. Only reads.
//   audioDefault  the native op (AudioDefaultStep): makes one endpoint the default for apps, media and calls, as the
//             person, in the worker, through IPolicyConfig, the interface Windows' sound settings call. Preview reads the
//             three defaults first, Apply returns them, and Undo sets each back exactly. Tier 1.
//   Play and Listen   `audio.play` plays a short chime on one speaker; `audio.listen` opens one microphone for half a
//             second and answers only how loud it was in each 50 ms, never the sound. Both through WASAPI in shared
//             mode, like any app, and neither changes a setting, so they go straight to the helper like a read.

using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

public static partial class Audio
{
    public record Endpoint(string Id, string Name, bool IsDefault, bool IsCalls);

    internal enum Flow { Render = 0, Capture = 1 }
    internal enum Role { Console = 0, Multimedia = 1, Communications = 2 }

    const uint DEVICE_STATE_ACTIVE = 1, CLSCTX_ALL = 23, STGM_READ = 0;
    const int E_NOTFOUND = unchecked((int)0x80070490), E_ACCESSDENIED = unchecked((int)0x80070005);
    const int AUDCLNT_E_DEVICE_INVALIDATED = unchecked((int)0x88890004), AUDCLNT_E_DEVICE_IN_USE = unchecked((int)0x8889000A);

    /// {0.0.0.00000000}.{guid} for an output, {0.0.1.00000000}.{guid} for an input: endpointFlow in sound.ts.
    static readonly Regex EndpointId = new(@"^\{0\.0\.([01])\.00000000\}\.\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}\z", RegexOptions.IgnoreCase);

    /// Which flow an endpoint id is, or null when it isn't one.
    internal static Flow? FlowOf(string id) => EndpointId.Match(id) is { Success: true } m ? (m.Groups[1].Value == "0" ? Flow.Render : Flow.Capture) : null;

    // ----- Windows' audio interfaces -----

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCom { }
    [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] class PolicyConfigCom { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(Flow flow, uint stateMask, out IMMDeviceCollection devices);
        [PreserveSig] int GetDefaultAudioEndpoint(Flow flow, Role role, out IMMDevice endpoint);
        [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
    }

    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection
    {
        [PreserveSig] int GetCount(out uint count);
        [PreserveSig] int Item(uint index, out IMMDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, uint clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        [PreserveSig] int OpenPropertyStore(uint access, out IPropertyStore store);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetState(out uint state);
    }

    [StructLayout(LayoutKind.Sequential)] struct PROPERTYKEY { public Guid fmtid; public uint pid; }

    /// A PROPVARIANT: its type, then the value (a string's pointer, a number, or a blob's size and pointer). 24 bytes on 64-bit Windows.
    [StructLayout(LayoutKind.Explicit, Size = 24)] struct PROPVARIANT { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; [FieldOffset(8)] public uint u; [FieldOffset(16)] public IntPtr blob; }

    [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore
    {
        [PreserveSig] int GetCount(out uint count);
        [PreserveSig] int GetAt(uint index, out PROPERTYKEY key);
        [PreserveSig] int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);
    }

    /// IPolicyConfig, the interface Windows' own sound settings call to set the default. Only SetDefaultEndpoint is used;
    /// the methods before it are listed so it sits in its place in the table.
    [ComImport, Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPolicyConfig
    {
        [PreserveSig] int GetMixFormat([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr format);
        [PreserveSig] int GetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string id, int useDefault, IntPtr format);
        [PreserveSig] int ResetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string id);
        [PreserveSig] int SetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr endpointFormat, IntPtr mixFormat);
        [PreserveSig] int GetProcessingPeriod([MarshalAs(UnmanagedType.LPWStr)] string id, int useDefault, IntPtr defaultPeriod, IntPtr minPeriod);
        [PreserveSig] int SetProcessingPeriod([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr period);
        [PreserveSig] int GetShareMode([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr mode);
        [PreserveSig] int SetShareMode([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr mode);
        [PreserveSig] int GetPropertyValue([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr key, IntPtr value);
        [PreserveSig] int SetPropertyValue([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr key, IntPtr value);
        [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, Role role);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioClient
    {
        [PreserveSig] int Initialize(int shareMode, uint streamFlags, long bufferDuration, long periodicity, IntPtr format, IntPtr sessionGuid);
        [PreserveSig] int GetBufferSize(out uint frames);
        [PreserveSig] int GetStreamLatency(out long latency);
        [PreserveSig] int GetCurrentPadding(out uint padding);
        [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
        [PreserveSig] int GetMixFormat(out IntPtr format);
        [PreserveSig] int GetDevicePeriod(out long defaultPeriod, out long minPeriod);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(IntPtr handle);
        [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioRenderClient
    {
        [PreserveSig] int GetBuffer(uint frames, out IntPtr data);
        [PreserveSig] int ReleaseBuffer(uint frames, uint flags);
    }

    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioCaptureClient
    {
        [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
        [PreserveSig] int ReleaseBuffer(uint frames);
        [PreserveSig] int GetNextPacketSize(out uint frames);
    }

    [DllImport("ole32.dll")] static extern int PropVariantClear(ref PROPVARIANT pv);
    [DllImport("ole32.dll")] static extern void CoTaskMemFree(IntPtr p);

    /// PKEY_Device_FriendlyName: "Speakers (Realtek USB Audio)", as Windows' sound settings show it.
    static readonly Guid FriendlyNameSet = new("a45c254e-df1c-4efd-8020-67d146a850e0");
    const uint FriendlyNamePid = 14;

    static IMMDeviceEnumerator Enumerator() => (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();

    static string IdOf(IMMDevice d) => d.GetId(out string id) == 0 ? id : "";

    static string NameOf(IMMDevice d)
    {
        if (d.OpenPropertyStore(STGM_READ, out var store) != 0) return "";
        try
        {
            var key = new PROPERTYKEY { fmtid = FriendlyNameSet, pid = FriendlyNamePid };
            if (store.GetValue(ref key, out var v) != 0) return "";
            try { return v.vt == 31 && v.p != IntPtr.Zero ? (Marshal.PtrToStringUni(v.p) ?? "").Replace('|', '/').Trim() : ""; }
            finally { PropVariantClear(ref v); }
        }
        finally { Marshal.ReleaseComObject(store); }
    }

    /// The default endpoint's id for a flow and role, or "" when there is none.
    static string DefaultId(IMMDeviceEnumerator e, Flow flow, Role role)
    {
        if (e.GetDefaultAudioEndpoint(flow, role, out var d) != 0) return "";
        try { return IdOf(d); } finally { Marshal.ReleaseComObject(d); }
    }

    /// Every active endpoint of a flow, with its name.
    static List<(string Id, string Name)> Active(IMMDeviceEnumerator e, Flow flow)
    {
        var list = new List<(string, string)>();
        if (e.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE, out var all) != 0) return list;
        try
        {
            all.GetCount(out uint n);
            for (uint i = 0; i < n && i < 40; i++)
            {
                if (all.Item(i, out var d) != 0) continue;
                try { if (IdOf(d) is { Length: > 0 } id && FlowOf(id) == flow) list.Add((id, NameOf(d))); }
                finally { Marshal.ReleaseComObject(d); }
            }
        }
        finally { Marshal.ReleaseComObject(all); }
        return list;
    }

    /// The speakers and microphones for the devices read, or null when Windows' audio interface didn't answer.
    public static object? Read()
    {
        try
        {
            var e = Enumerator();
            try
            {
                List<Endpoint> Of(Flow f)
                {
                    string def = DefaultId(e, f, Role.Console), calls = DefaultId(e, f, Role.Communications);
                    return Active(e, f).Where(x => x.Name.Length > 0)
                        .Select(x => new Endpoint(x.Id, x.Name, Same(x.Id, def), Same(x.Id, calls))).ToList();
                }
                return new { outputs = Of(Flow.Render), inputs = Of(Flow.Capture) };
            }
            finally { Marshal.ReleaseComObject(e); }
        }
        catch (Exception ex) when (ex is COMException or InvalidCastException) { return null; }
    }

    static bool Same(string a, string b) => a.Length > 0 && string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    /// The active endpoint with this id, with Windows' own spelling of it, or a RigException in plain words.
    static (string Id, string Name) Find(IMMDeviceEnumerator e, string id)
    {
        var flow = FlowOf(id) ?? throw new RigException("That isn't a speaker's or microphone's id.");
        foreach (var x in Active(e, flow)) if (Same(x.Id, id)) return x;
        throw new RigException($"Windows doesn't see that {(flow == Flow.Render ? "speaker" : "microphone")} now. Check it's plugged in or connected, then look again.");
    }

    /// Windows' own spelling of an active endpoint's id, or a RigException when it isn't connected now.
    internal static string Resolve(string id)
    {
        var e = Enumerator();
        try { return Find(e, id).Id; } finally { Marshal.ReleaseComObject(e); }
    }

    /// "Default: Speakers | Calls: Speakers | Picked: Headphones": the line Preview gives (soundLine in sound.ts).
    internal static string Line(string picked)
    {
        var flow = FlowOf(picked) ?? throw new RigException("That isn't a speaker's or microphone's id.");
        var e = Enumerator();
        try
        {
            var active = Active(e, flow);
            string Name(string id) => active.FirstOrDefault(x => Same(x.Id, id)).Name is { Length: > 0 } n ? n : id.Length == 0 ? "None" : "One that isn't connected";
            var target = Find(e, picked);
            return $"Default: {Name(DefaultId(e, flow, Role.Console))} | Calls: {Name(DefaultId(e, flow, Role.Communications))} | Picked: {target.Name}";
        }
        finally { Marshal.ReleaseComObject(e); }
    }

    /// The three defaults now, by role, for Undo.
    internal static JsonObject Defaults(Flow flow)
    {
        var e = Enumerator();
        try { return new JsonObject { ["console"] = DefaultId(e, flow, Role.Console), ["multimedia"] = DefaultId(e, flow, Role.Multimedia), ["communications"] = DefaultId(e, flow, Role.Communications) }; }
        finally { Marshal.ReleaseComObject(e); }
    }

    /// Sets the default for one role, the way Windows' sound settings do.
    internal static void SetDefault(string id, Role role)
    {
        var pc = (IPolicyConfig)new PolicyConfigCom();
        try
        {
            int hr = pc.SetDefaultEndpoint(id, role);
            if (hr != 0) throw new RigException($"Windows didn't change the default (code 0x{hr:X8}).");
        }
        finally { Marshal.ReleaseComObject(pc); }
    }

    // ----- The chime and the meter -----

    static readonly Guid IAudioClientId = new("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
    static readonly Guid IAudioRenderClientId = new("F294ACFC-3146-4483-A7BF-ADDCA7C260E2");
    static readonly Guid IAudioCaptureClientId = new("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
    static readonly Guid FloatSubtype = new("00000003-0000-0010-8000-00aa00389b71");

    /// What the shared-mode mix format says about each sample.
    record Format(int Channels, int Rate, int Bits, bool Float, int BlockAlign);

    static Format ReadFormat(IntPtr wfx)
    {
        ushort tag = (ushort)Marshal.ReadInt16(wfx, 0);
        int channels = Marshal.ReadInt16(wfx, 2), rate = Marshal.ReadInt32(wfx, 4), block = Marshal.ReadInt16(wfx, 12), bits = Marshal.ReadInt16(wfx, 14);
        bool isFloat = tag == 3 || (tag == 0xFFFE && Marshal.PtrToStructure<Guid>(wfx + 24) == FloatSubtype);
        return new Format(channels, rate, bits, isFloat, block);
    }

    /// A failed call as the reason the app shows: privacy, gone, busy or other (SoundTestReply in sound.ts).
    static JsonObject Failed(int hr) => new() { ["reason"] = hr == E_ACCESSDENIED ? "privacy" : hr is AUDCLNT_E_DEVICE_INVALIDATED or E_NOTFOUND ? "gone" : hr == AUDCLNT_E_DEVICE_IN_USE ? "busy" : "other" };

    /// Opens one endpoint's audio client in shared mode with its own mix format.
    static (IAudioClient Client, Format Format, int Hr) Open(string id, long buffer)
    {
        var e = Enumerator();
        try
        {
            var found = Find(e, id);
            int hr = e.GetDevice(found.Id, out var dev);
            if (hr != 0) return (null!, null!, hr);
            try
            {
                var iid = IAudioClientId;
                hr = dev.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out object o);
                if (hr != 0) return (null!, null!, hr);
                var client = (IAudioClient)o;
                hr = client.GetMixFormat(out IntPtr wfx);
                if (hr != 0) { Marshal.ReleaseComObject(client); return (null!, null!, hr); }
                try
                {
                    var f = ReadFormat(wfx);
                    hr = client.Initialize(0, 0, buffer, 0, wfx, IntPtr.Zero);
                    if (hr != 0) { Marshal.ReleaseComObject(client); return (null!, null!, hr); }
                    return (client, f, 0);
                }
                finally { CoTaskMemFree(wfx); }
            }
            finally { Marshal.ReleaseComObject(dev); }
        }
        finally { Marshal.ReleaseComObject(e); }
    }

    static void Write(IntPtr data, int index, Format f, float sample)
    {
        if (f.Float && f.Bits == 32) { Marshal.WriteInt32(data, index * 4, BitConverter.SingleToInt32Bits(sample)); return; }
        int max = f.Bits == 16 ? short.MaxValue : int.MaxValue;
        int v = (int)Math.Clamp(sample * max, -max, max);
        if (f.Bits == 16) Marshal.WriteInt16(data, index * 2, (short)v);
        else if (f.Bits == 32) Marshal.WriteInt32(data, index * 4, v);
        else if (f.Bits == 24) { int x = v >> 8; Marshal.WriteByte(data, index * 3, (byte)x); Marshal.WriteByte(data, index * 3 + 1, (byte)(x >> 8)); Marshal.WriteByte(data, index * 3 + 2, (byte)(x >> 16)); }
    }

    static float Read(IntPtr data, int index, Format f)
    {
        if (f.Float && f.Bits == 32) return BitConverter.Int32BitsToSingle(Marshal.ReadInt32(data, index * 4));
        if (f.Bits == 16) return Marshal.ReadInt16(data, index * 2) / 32768f;
        if (f.Bits == 32) return Marshal.ReadInt32(data, index * 4) / 2147483648f;
        if (f.Bits == 24) { int x = Marshal.ReadByte(data, index * 3) | (Marshal.ReadByte(data, index * 3 + 1) << 8) | ((sbyte)Marshal.ReadByte(data, index * 3 + 2) << 16); return x / 8388608f; }
        return 0;
    }

    /// The chime: two soft notes, rising, half a second in all, at a quarter of full volume.
    internal static float Chime(double t)
    {
        static double Note(double t, double start, double len, double hz) => t < start || t > start + len ? 0 : Math.Sin(2 * Math.PI * hz * (t - start)) * Math.Min(1, (t - start) / 0.01) * Math.Exp(-4 * (t - start) / len);
        return (float)(0.25 * (Note(t, 0, 0.22, 880) + Note(t, 0.18, 0.4, 1318.5)));
    }

    /// Plays the chime on one speaker. `{ played: true }`, or the reason it couldn't.
    public static JsonObject Play(string id)
    {
        if (FlowOf(id) != Flow.Render) throw new RigException("That isn't a speaker's id.");
        var (client, f, hr) = Open(id, 2_000_000);
        if (hr != 0) return Failed(hr);
        try
        {
            var iid = IAudioRenderClientId;
            if ((hr = client.GetService(ref iid, out object o)) != 0) return Failed(hr);
            var render = (IAudioRenderClient)o;
            try
            {
                client.GetBufferSize(out uint size);
                int total = (int)(f.Rate * 0.62), written = 0;
                if ((hr = client.Start()) != 0) return Failed(hr);
                var until = DateTime.UtcNow.AddSeconds(3);
                while (written < total && DateTime.UtcNow < until)
                {
                    client.GetCurrentPadding(out uint pad);
                    int room = Math.Min((int)(size - pad), total - written);
                    if (room > 0 && render.GetBuffer((uint)room, out IntPtr data) == 0)
                    {
                        for (int i = 0; i < room; i++)
                        {
                            float s = Chime((written + i) / (double)f.Rate);
                            for (int c = 0; c < f.Channels; c++) Write(data, i * f.Channels + c, f, s);
                        }
                        render.ReleaseBuffer((uint)room, 0);
                        written += room;
                    }
                    Thread.Sleep(10);
                }
                // Let what's queued finish before stopping.
                for (int i = 0; i < 50 && client.GetCurrentPadding(out uint left) == 0 && left > 0; i++) Thread.Sleep(10);
                client.Stop();
                return new JsonObject { ["played"] = true };
            }
            finally { Marshal.ReleaseComObject(render); }
        }
        finally { Marshal.ReleaseComObject(client); }
    }

    /// A peak, 0 to 1, as the meter's 0 to 100: -60 dB and below is 0, full scale is 100.
    internal static int Level(float peak) => peak <= 0.001f ? 0 : (int)Math.Clamp(Math.Round((20 * Math.Log10(peak) + 60) / 60 * 100), 0, 100);

    /// Listens to one microphone for half a second: `{ levels }`, one 0 to 100 for each 50 ms, or the reason it couldn't.
    public static JsonObject Listen(string id)
    {
        if (FlowOf(id) != Flow.Capture) throw new RigException("That isn't a microphone's id.");
        var (client, f, hr) = Open(id, 1_000_000);
        if (hr != 0) return Failed(hr);
        try
        {
            var iid = IAudioCaptureClientId;
            if ((hr = client.GetService(ref iid, out object o)) != 0) return Failed(hr);
            var capture = (IAudioCaptureClient)o;
            try
            {
                const int windows = 10;
                var peaks = new float[windows];
                int perWindow = Math.Max(1, f.Rate / 20), frames = 0;
                if ((hr = client.Start()) != 0) return Failed(hr);
                var until = DateTime.UtcNow.AddMilliseconds(800);
                while (frames < perWindow * windows && DateTime.UtcNow < until)
                {
                    Thread.Sleep(10);
                    while (capture.GetNextPacketSize(out uint next) == 0 && next > 0)
                    {
                        if (capture.GetBuffer(out IntPtr data, out uint n, out uint flags, out _, out _) != 0) break;
                        bool silent = (flags & 2) != 0;
                        for (int i = 0; i < n && frames < perWindow * windows; i++, frames++)
                        {
                            if (silent) continue;
                            float peak = 0;
                            for (int c = 0; c < f.Channels; c++) peak = Math.Max(peak, Math.Abs(Read(data, i * f.Channels + c, f)));
                            int w = frames / perWindow;
                            peaks[w] = Math.Max(peaks[w], peak);
                        }
                        capture.ReleaseBuffer(n);
                    }
                }
                client.Stop();
                var levels = new JsonArray();
                foreach (var p in peaks) levels.Add(Level(p));
                return new JsonObject { ["levels"] = levels };
            }
            finally { Marshal.ReleaseComObject(capture); }
        }
        finally { Marshal.ReleaseComObject(client); }
    }

    /// For --selftest: ids, the chime and the meter's scale, then a read that must not fail even with no sound devices.
    public static IEnumerable<string> SelfChecks()
    {
        if (FlowOf("{0.0.0.00000000}.{a1b2c3d4-0000-4000-8000-000000000001}") != Flow.Render || FlowOf("{0.0.1.00000000}.{A1B2C3D4-0000-4000-8000-000000000001}") != Flow.Capture
            || FlowOf(@"SWD\MMDEVAPI\{0.0.0.00000000}.{a1b2c3d4-0000-4000-8000-000000000001}") != null || FlowOf("{0.0.2.00000000}.{a1b2c3d4-0000-4000-8000-000000000001}") != null)
            yield return "reading a sound endpoint's id is off";
        if (Level(1f) != 100 || Level(0.0005f) != 0 || Level(0.1f) is < 60 or > 70) yield return "the microphone meter's scale is off";
        if (Math.Abs(Chime(0.05)) > 0.5f || Chime(0.9) != 0) yield return "the test chime is too loud or too long";
        var step = new AudioDefaultStep();
        foreach (var bad in new[] { new JsonObject { ["name"] = "audioDefault", ["flow"] = "render", ["endpoint"] = "{0.0.1.00000000}.{a1b2c3d4-0000-4000-8000-000000000001}" }, new JsonObject { ["name"] = "audioDefault", ["flow"] = "render", ["endpoint"] = "x" } })
        {
            bool refused = false;
            try { step.Check(bad); } catch (RigException) { refused = true; }
            if (!refused) yield return $"audioDefault took {bad.ToJsonString()}";
        }
        var ok = step.Check(new JsonObject { ["name"] = "audioDefault", ["flow"] = "render", ["endpoint"] = "{0.0.0.00000000}.{A1B2C3D4-0000-4000-8000-000000000001}", ["extra"] = 1 });
        if (ok.Tier != 1 || ok.Op.Count != 3 || ok.Op["endpoint"]!.GetValue<string>() != "{0.0.0.00000000}.{a1b2c3d4-0000-4000-8000-000000000001}") yield return "audioDefault's check kept more than the flow and endpoint, or isn't tier 1";
        string? problem = null;
        try
        {
            var started = System.Diagnostics.Stopwatch.StartNew();
            var read = Read();
            if (started.ElapsedMilliseconds > 3000) problem = $"the sound read took {started.ElapsedMilliseconds} ms";
            // A runner with a speaker: the default's line reads as the card expects.
            if (read != null && Json.From(read)?["outputs"] is JsonArray { Count: > 0 } outs && outs[0]?["id"]?.GetValue<string>() is string first)
            {
                string line = Line(first);
                if (!Regex.IsMatch(line, @"^Default: .+ \| Calls: .+ \| Picked: .+\z")) problem = $"the default speaker's line reads \"{line}\"";
            }
        }
        catch (Exception e) { problem = $"the sound read failed: {e.Message}"; }
        if (problem != null) yield return problem;
    }
}

/// Makes one speaker or microphone the default for apps, media and calls: the native op `audioDefault` (sound.ts).
sealed class AudioDefaultStep : INativeStep
{
    public const string OpName = "audioDefault";
    public string Name => OpName;

    static string Text(JsonObject op, string key) => op[key] is JsonValue v && v.TryGetValue(out string? s) ? s : "";

    public NativeCheck Check(JsonObject op)
    {
        string endpoint = Text(op, "endpoint").Trim().ToLowerInvariant(), flow = Text(op, "flow");
        var f = Audio.FlowOf(endpoint) ?? throw new RigException("endpoint must be a speaker's or microphone's id from the devices read, like {0.0.0.00000000}.{…}.");
        if (flow != "render" && flow != "capture") throw new RigException("flow must be render (a speaker) or capture (a microphone).");
        if ((f == Audio.Flow.Render) != (flow == "render")) throw new RigException(flow == "render" ? "That id is a microphone's, not a speaker's." : "That id is a speaker's, not a microphone's.");
        return new NativeCheck(new JsonObject { ["name"] = OpName, ["flow"] = flow, ["endpoint"] = endpoint }, 1, ["Changes which device apps use. Rig noted the defaults now and puts each one back exactly on Undo."], []);
    }

    public string Preview(JsonObject op) => Audio.Line(Text(op, "endpoint"));

    static readonly (string Key, Audio.Role Role)[] Roles = [("console", Audio.Role.Console), ("multimedia", Audio.Role.Multimedia), ("communications", Audio.Role.Communications)];

    public JsonObject Apply(JsonObject op)
    {
        string endpoint = Text(op, "endpoint");
        var flow = Audio.FlowOf(endpoint)!.Value;
        var was = Audio.Defaults(flow);
        // Windows' own spelling of the id, from the device itself; refused when it isn't connected now.
        string id = Audio.Resolve(endpoint);
        foreach (var (_, role) in Roles) Audio.SetDefault(id, role);
        return new JsonObject { ["was"] = was };
    }

    public string? Verify(JsonObject op)
    {
        string endpoint = Text(op, "endpoint");
        var now = Audio.Defaults(Audio.FlowOf(endpoint)!.Value);
        return Roles.All(r => string.Equals(now[r.Key]?.GetValue<string>(), endpoint, StringComparison.OrdinalIgnoreCase)) ? null : "Windows still has another device as the default.";
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        if (back["was"] is not JsonObject was) throw new RigException("Rig has no record of the defaults before, so it can't put them back.");
        var missing = new List<string>();
        foreach (var (key, role) in Roles)
        {
            string id = was[key]?.GetValue<string>() ?? "";
            if (id.Length == 0) continue;
            try { Audio.SetDefault(id, role); } catch (RigException) { missing.Add(key); }
        }
        if (missing.Count > 0) throw new RigException("The device that was the default isn't connected now, so Windows keeps the one you picked. Plug it in and undo again.");
    }
}
