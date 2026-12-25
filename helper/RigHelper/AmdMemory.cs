// The command rate an AMD memory controller runs at, from its own register: UMC::CH::DramConfiguration, 200h into each
// channel's block at 50000h + channel * 100000h on the chip's internal bus (SMN). The offsets and bits are the ones
// illumos lists from AMD's programming references (usr/src/uts/intel/sys/amdzen/umc.h). The rest of the timings aren't
// described there, so they aren't guessed at. Reading goes through the sensor driver's signed AMD module.

using LibreHardwareMonitor.PawnIo;

namespace Rig.Helper;

public static class AmdMemory
{
    public sealed record Channel(double Mts, bool TwoTicks, bool GearDown);

    /// Which layout the register has. Null for a design whose layout isn't listed: Van Gogh and Mendocino mix the two, and servers have several dies.
    public static bool? Ddr5(int family, int model) => (family, model >> 4) switch
    {
        (0x17, 2 or 6 or 7) or (0x19, 2 or 5) => false,
        (0x19, 4 or 6 or 7) or (0x1A, 2 or 4 or 6 or 7) => true,
        _ => null,
    };

    /// Its clock is in thirds of 100 MHz on DDR4 (14h is 667), and in MHz on DDR5. Data moves twice in each.
    public static Channel? Decode(uint raw, bool ddr5)
    {
        if (raw is 0 or uint.MaxValue) return null;
        double mts = ddr5 ? (raw & 0xFFFF) * 2.0 : (raw & 0x7F) * 200 / 3.0;
        bool Bit(int four, int five) => (raw >> (ddr5 ? five : four) & 1) == 1;
        return new(mts, Bit(10, 17), Bit(11, 18));
    }

    /// The rate in words, or null unless every channel in use runs at the speed the board gives: that they agree is what
    /// says the right place was read.
    public static string? Rate(Func<uint, uint> smn, int family, int model, int? boardMts)
    {
        if (Ddr5(family, model) is not bool ddr5 || boardMts is not int mts) return null;
        var on = Enumerable.Range(0, 2).Select(i => Decode(smn(0x50200 + (uint)i * 0x100000), ddr5)).Where(c => c != null && Math.Abs(c.Mts - mts) <= mts * 0.015).Select(c => (c!.TwoTicks, c.GearDown)).Distinct().ToList();
        return on is [var (two, gear)] ? two ? "2T" : gear ? "1T, with Gear Down Mode" : "1T" : null;
    }

    /// Null when the driver isn't in, or it isn't one of these processors.
    public static string? Read(CpuId id, int? boardMts)
    {
        if (!id.Amd || CpuFacts.Vm(id) || Ddr5(id.Family, id.Model) == null || !PawnIo.IsInstalled) return null;
        Mutex? shared = null;
        bool held = false;
        AmdFamily17? module = null;
        try
        {
            // The bus is asked in two steps, so hardware programs take turns with this lock, the sensors' own library included.
            shared = new Mutex(false, @"Global\Access_PCI");
            try { held = shared.WaitOne(2000); } catch (AbandonedMutexException) { held = true; }
            if (!held) return null;
            module = new AmdFamily17();
            return Rate(module.ReadSmn, id.Family, id.Model, boardMts);
        }
        // A module that didn't load has nothing to ask, and another program can keep the lock to itself.
        catch (Exception) { return null; }
        finally
        {
            try { module?.Close(); } catch (Exception) { }
            if (held) shared!.ReleaseMutex();
            shared?.Dispose();
        }
    }

    public static IEnumerable<string> SelfChecks()
    {
        static Func<uint, uint> Both(uint raw) => a => a is 0x50200 or 0x150200 ? raw : 0;
        // DDR4-3600 is 36h, DDR5-6000 is 3000 MHz.
        if (Rate(Both(0x36 | 1 << 11), 0x19, 0x21, 3600) != "1T, with Gear Down Mode" || Rate(Both(0x30 | 1 << 10), 0x17, 0x71, 3200) != "2T") yield return "a DDR4 command rate reads wrong";
        if (Rate(Both(3000), 0x19, 0x61, 6000) != "1T" || Rate(a => a == 0x50200 ? 3000u | 1 << 17 : 0, 0x1A, 0x44, 6000) != "2T") yield return "a DDR5 command rate reads wrong";
        if (Rate(Both(2400), 0x19, 0x61, 6000) != null || Rate(Both(uint.MaxValue), 0x19, 0x61, 6000) != null || Rate(Both(3000), 0x17, 0x31, 6000) != null || Rate(Both(3000), 0x19, 0x61, null) != null || Rate(a => a == 0x50200 ? 3000u : 3000u | 1 << 17, 0x19, 0x61, 6000) != null) yield return "a command rate was given where none can be told";
    }
}
