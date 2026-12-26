// What Windows does here about the known flaws in processors that let programs read each other's memory (Spectre,
// Meltdown and those after). Windows answers through NtQuerySystemInformation; the flags and what they mean are the
// ones Microsoft documents for SYSTEM_SPECULATION_CONTROL_INFORMATION and reads in its own SpeculationControl module 1.0.19.

using System.Runtime.InteropServices;

namespace Rig.Helper;

public static class CpuMitigations
{
    [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int kind, byte[] buffer, int length, out int returned);
    const int KernelVaShadow = 196, SpeculationControl = 201;

    /// The structure's flags, as many as this Windows has. Null when it doesn't know the question.
    static uint[]? Flags(int kind)
    {
        foreach (int size in new[] { 8, 4 })
        {
            var buf = new byte[size];
            if (NtQuerySystemInformation(kind, buf, size, out int got) != 0) continue;
            return Enumerable.Range(0, Math.Min(got, size) / 4).Select(i => BitConverter.ToUInt32(buf, i * 4)).ToArray() is { Length: > 0 } f ? f : null;
        }
        return null;
    }

    public static readonly string[] Cols = ["Flaw", "Here", "About"];
    public static List<object?[]> Read(bool amd) => Rows(Flags(SpeculationControl), Flags(KernelVaShadow), amd);

    public static List<object?[]> Rows(uint[]? control, uint[]? shadow, bool amd)
    {
        const string on = "Guarded", safe = "Not affected", off = "Not guarded", microcode = "Not guarded: needs newer microcode, which a BIOS update brings", policy = "Turned off by a setting on this PC";
        var rows = new List<object?[]>();
        void Row(string flaw, string? state, string about) { if (state != null) rows.Add([flaw, state, about]); }
        if (control is { Length: > 0 })
        {
            uint f = control[0];
            bool Is(uint bit) => (f & bit) != 0;
            Row("Spectre variant 2", Is(0x01) ? Is(0x4000) ? $"{on}, with retpoline" : Is(0x10000) ? $"{on} by the processor (enhanced IBRS)" : on : Is(0x02) ? policy : Is(0x04) ? microcode : off, "Guessed jumps");
            if (shadow is { Length: > 0 })
            {
                bool required = (shadow[0] & 0x20) != 0 ? (shadow[0] & 0x10) != 0 : !amd;
                Row("Meltdown", !required ? safe : (shadow[0] & 0x01) != 0 ? on : off, "Programs reading Windows' own memory");
            }
            if (Is(0x100)) Row("Speculative store bypass", !Is(0x1000) ? safe : Is(0x400) ? $"{on} everywhere" : Is(0x200) ? "Ready for programs that ask for it" : microcode, "Reading a value before it's overwritten");
            if (Is(0x4000000)) Row("Data sampling (MDS)", amd || Is(0x1000000) ? safe : Is(0x2000000) ? on : off, "Leftovers in the chip's buffers");
        }
        if (control is { Length: > 1 })
        {
            uint g = control[1];
            bool Is(uint bit) => (g & bit) != 0;
            string? Status(uint reported, int shift, uint mask) => !Is(reported) ? null : (g >> shift & mask) switch { 0 => microcode, 1 => policy, 2 => safe, 3 or 4 => on, _ => null };
            if (Is(0x10)) Row("Stale data in I/O (MMIO)", amd || (g & 7) == 7 ? safe : Is(0x08) ? on : off, "Leftovers from devices' memory");
            if (!amd) Row("Branch history injection", Is(0x20) ? on : Is(0x40) ? policy : Is(0x80) ? "No guard for this processor" : null, "Steering guessed jumps from outside");
            if (amd) Row("Retbleed", Status(0x400, 8, 3), "Guessed returns");
            if (amd) Row("Inception (SRSO)", Status(0x20000, 18, 3), "Guessed returns on Zen 3 and Zen 4");
            if (amd && Is(0x100000)) Row("Divide by zero", Is(0x200000) ? on : safe, "A leftover result on the first Zen");
            if (!amd) Row("Downfall (GDS)", Status(0x2000, 14, 7), "Gathering from memory in AVX");
            if (!amd) Row("Register file sampling (RFDS)", Status(0x400000, 23, 3), "Leftovers on Atom-type cores");
        }
        return rows;
    }

    public static IEnumerable<string> SelfChecks()
    {
        string Say(uint[]? c, uint[]? s, bool amd) => string.Join("; ", Rows(c, s, amd).Select(r => $"{r[0]}: {r[1]}"));
        // A 9th Gen Core with retpoline on, safe from Meltdown and data sampling by its silicon.
        if (Say([0x01 | 0x4000 | 0x100 | 0x200 | 0x1000 | 0x4000000 | 0x1000000, 0x10 | 0x08 | 0x20 | 0x2000 | 3 << 14 | 0x400000 | 2 << 23], [0x20], false) is var a
            && a != "Spectre variant 2: Guarded, with retpoline; Meltdown: Not affected; Speculative store bypass: Ready for programs that ask for it; Data sampling (MDS): Not affected; Stale data in I/O (MMIO): Guarded; Branch history injection: Guarded; Downfall (GDS): Guarded; Register file sampling (RFDS): Not affected")
            yield return $"an Intel processor's protections read {a}";
        if (Say([0x04], [0x01], false) is var b && b != "Spectre variant 2: Not guarded: needs newer microcode, which a BIOS update brings; Meltdown: Guarded") yield return $"an older Windows' protections read {b}";
        if (Say([0x01, 0x400 | 3 << 8 | 0x20000 | 1 << 18], [0], true) is var c && c != "Spectre variant 2: Guarded; Meltdown: Not affected; Retbleed: Guarded; Inception (SRSO): Turned off by a setting on this PC") yield return $"an AMD processor's protections read {c}";
        if (Rows(null, null, false).Count != 0) yield return "protections were made up for a Windows that doesn't say";
    }
}
