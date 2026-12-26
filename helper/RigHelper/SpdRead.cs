// Reads the SPD chip of each memory stick over the board's memory bus, once per start. LibreHardwareMonitor already
// opens that bus for the sticks' temperatures, through RAMSPDToolkit and PawnIO's signed SMBus modules, so this asks the
// same library: it finds the sticks and turns the pages, and here is only reading, byte by byte.
//
// Nothing is written to a stick. The one thing sent besides a read is which page comes next, which the chips' own
// standards define for reading (EE1004's SPA0 and SPA1 at addresses 36h and 37h for DDR4, register MR11 of the SPD5118
// hub for DDR5), and which LibreHardwareMonitor sends too. The commands that set or clear write protection live at other
// addresses (30h, 31h and 33h to 35h) and are never used.

using System.Reflection;
using RAMSPDToolkit.I2CSMBus;
using RAMSPDToolkit.I2CSMBus.Interop;
using RAMSPDToolkit.I2CSMBus.Interop.Shared;
using RAMSPDToolkit.SPD;
using RAMSPDToolkit.SPD.Interfaces;
using RAMSPDToolkit.SPD.Interop.Shared;

namespace Rig.Helper;

public static class SpdRead
{
    /// A stick's bytes, its place on the bus (50h to 57h) and whether the library found a heat sensor on it.
    public sealed record Chip(int Address, byte[] Data, bool Sensor);

    // Kept for as long as the program runs: when one is thrown away, the library turns its stick back to page 0 from
    // another thread, which could fall in the middle of a read.
    static readonly List<SPDAccessor> kept = [];
    static List<Chip>? found;

    /// Every stick that answers. `type` is what the board says the memory is, so only that kind is looked for.
    public static List<Chip> Chips(string? type)
    {
        if (found != null) return found;
        var kind = type switch { "DDR4" => SPDMemoryType.SPD_DDR4_SDRAM, "DDR5" => SPDMemoryType.SPD_DDR5_SDRAM, _ => (SPDMemoryType?)null };
        if (kind == null) return [];
        var chips = Find(SMBusManager.RegisteredSMBuses.ToArray(), kind.Value);
        // None may only mean the bus isn't open yet, so it's looked for again on the next read.
        if (chips.Count > 0) found = chips;
        return chips;
    }

    static List<Chip> Find(IEnumerable<SMBusInterface> buses, SPDMemoryType kind)
    {
        var chips = new List<Chip>();
        foreach (var bus in buses)
            for (byte at = SPDConstants.SPD_BEGIN; at <= SPDConstants.SPD_END; at++)
            {
                try
                {
                    var spd = Alone(bus, () => new SPDDetector(bus, at, kind).Accessor);
                    if (spd == null) continue;
                    kept.Add(spd);
                    if (Read(bus, at, spd, kind == SPDMemoryType.SPD_DDR5_SDRAM) is not { } data) continue;
                    // Two ports of one controller can show the same stick twice.
                    if (chips.Any(c => c.Address == at && c.Data.AsSpan().SequenceEqual(data))) continue;
                    chips.Add(new Chip(at, data, spd is IThermalSensor { HasThermalSensor: true }));
                }
                // A bus that fails for one address may still answer for the next.
                catch (Exception e) when (e is not OutOfMemoryException) { }
            }
        return chips;
    }

    /// All of a stick's bytes, or null when they don't come back whole. Read again once when the checksum is off, which
    /// is what a page turned by another program would look like.
    static byte[]? Read(SMBusInterface bus, byte at, SPDAccessor spd, bool ddr5)
    {
        int page = ddr5 ? 128 : 256, pages = ddr5 ? 8 : 2;
        for (int attempt = 0; ; attempt++)
        {
            var data = new byte[page * pages];
            bool whole = Enumerable.Range(0, pages).All(p => Alone(bus, () => Page(bus, at, spd, data, p * page, page, ddr5)));
            // A board that locks the pages gives the first one over and over: that isn't the stick's data.
            if (whole && data.AsSpan(0, page).SequenceEqual(data.AsSpan(page, page))) whole = false;
            if (whole && Spd.Read(data) is { ChecksumOk: true } || attempt == 1) return whole ? data : null;
        }
    }

    static bool Page(SMBusInterface bus, byte at, SPDAccessor spd, byte[] data, int from, int length, bool ddr5)
    {
        // The library turns to the page that holds this byte, and reads it.
        data[from] = spd.At((ushort)from);
        for (int i = 1; i < length; i++)
        {
            // A DDR5 hub shows its page in the upper half of its addresses; the lower half is its own registers.
            byte offset = (byte)(ddr5 ? i | 0x80 : i);
            int got = -1;
            for (int retry = 0; got < 0 && retry < 4; retry++) got = bus.i2c_smbus_read_byte_data(at, offset);
            if (got < 0) return false;
            data[from + i] = (byte)got;
        }
        return true;
    }

    const string Shared = @"Global\Access_SMBUS.HTP.Method";
    static readonly FieldInfo? turns = typeof(SMBusInterface).GetField("_SMBusLock", BindingFlags.Instance | BindingFlags.NonPublic);

    /// Runs `read` with the lock that hardware programs share for this bus, so none turns the page halfway. The library
    /// takes the same lock for each byte, which the thread that already holds it may do. But it first takes a lock of its
    /// own for the bus, and then waits for the shared one without end: the sensors' thread doing that while this one held
    /// only the shared lock would stop both for good, and every other program with them. So both are taken here, in the
    /// library's order. Without both, nothing is asked.
    static T? Alone<T>(SMBusInterface bus, Func<T> read)
    {
        if (turns?.GetValue(bus) is not { } own) return default;
        // Lets the sensors in first when they wait for their turn.
        Thread.Sleep(1);
        lock (own)
        {
            Mutex? shared = null;
            bool held = false;
            try
            {
                shared = new Mutex(false, Shared);
                try { held = shared.WaitOne(3000); } catch (AbandonedMutexException) { held = true; }
                return held ? read() : default;
            }
            // Another program made it and keeps it to itself.
            catch (Exception e) when (!held && e is (UnauthorizedAccessException or IOException or WaitHandleCannotBeOpenedException)) { return default; }
            finally { if (held) shared!.ReleaseMutex(); shared?.Dispose(); }
        }
    }

    // ----- Self-checks -----

    /// A bus with one DDR4 stick on it that takes turns the way the library's own does: one call at a time, each inside the
    /// lock hardware programs share.
    sealed class StandIn : SMBusInterface
    {
        readonly Mutex shared = new(false, Shared);
        public readonly byte[] Stick = Spd.SampleDdr4();
        public volatile int Page;
        /// Something was sent that isn't a turn of the page.
        public volatile bool Wrote;

        protected override int I2CSMBusXfer(byte addr, byte read, byte command, int size, SMBusData data)
        {
            shared.WaitOne();
            try
            {
                if (read == I2CConstants.I2C_SMBUS_WRITE)
                {
                    if (addr is 0x36 or 0x37) { Page = addr - 0x36; return 0; }
                    // An empty message only asks who is there: no heat sensor on this stick.
                    Wrote |= size != I2CConstants.I2C_SMBUS_QUICK;
                    return -1;
                }
                if (addr != 0x50 || size != I2CConstants.I2C_SMBUS_BYTE_DATA) return -1;
                data.ByteData = Stick[Page * 256 + command];
                return 0;
            }
            finally { shared.ReleaseMutex(); }
        }
        protected override int I2CXfer(byte addr, byte read, int? size, byte[] data) => -1;
    }

    public static IEnumerable<string> SelfChecks()
    {
        var bus = new StandIn();
        List<Chip>? got = null;
        bool Done(Action what) { var t = new Thread(() => what()) { IsBackground = true }; t.Start(); return t.Join(20_000); }
        void Look() { got = null; got = Find([bus], SPDMemoryType.SPD_DDR4_SDRAM); }
        string? Wrong() => got is not [{ Address: 0x50 } c] ? $"found {got?.Count} memory sticks on a bus with one" : !c.Data.AsSpan().SequenceEqual(bus.Stick) ? "a memory stick's bytes came back mixed up" : bus.Wrote ? "reading a memory stick sent it something else than its page" : null;
        if (!Done(Look)) { yield return "reading a memory stick never ended"; yield break; }
        if (Wrong() is { } alone) yield return alone;
        if (bus.Page != 0) yield return "a memory stick was left on its second page, where the next program doesn't expect it";
        // As the sensors do every second or so for a stick's temperature: they turn the page back while it's being read.
        bool stop = false;
        new Thread(() => { while (!Volatile.Read(ref stop)) bus.i2c_smbus_write_byte_data(0x36, 0, 0xFF); }) { IsBackground = true }.Start();
        bool ended = Done(Look);
        Volatile.Write(ref stop, true);
        if (!ended) yield return "reading a memory stick and its temperature at once hangs both";
        else if (Wrong() is { } both) yield return both;
    }
}
