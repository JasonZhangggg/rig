// Reads a table out of a database file in the format Windows' own services use (esent.dll, part of every Windows). Read
// only, and only of a copy in the helper's own folder: opening one can write beside it.

using System.Runtime.InteropServices;
using System.Text;

namespace Rig.Helper;

/// A database of that kind, open to read. Throws an EsentException with Windows' own number when it can't be.
sealed unsafe class EsentFile : IDisposable
{
    readonly nint instance, session;
    readonly uint database;
    readonly string path;

    /// `scratch`: a folder of its own to work in.
    public EsentFile(string path, string scratch)
    {
        this.path = path;
        uint page = 0;
        Must(JetGetDatabaseFileInfoW(path, &page, 4, 17), "size"); // JET_DbInfoPageSize
        Must(JetSetSystemParameterW(null, 0, PageSize, (nint)page, null), "page");
        nint i;
        Must(JetCreateInstance2W(&i, $"rig-{Guid.NewGuid():N}", null, 0), "start");
        scratch = scratch.TrimEnd('\\') + "\\";
        // No log of changes, since there will be none, no events in Windows' log, and everything it writes in the scratch folder.
        foreach (var (id, number, text) in new (uint, nint, string?)[] { (SystemPath, 0, scratch), (TempPath, 0, scratch), (LogPath, 0, scratch), (Recovery, 0, "Off"), (TempTables, 0, null), (NoEvents, 1, null) })
            JetSetSystemParameterW(&i, 0, id, number, text);
        try { Must(JetInit(&i), "start"); }
        catch { JetTerm(i); throw; }
        instance = i;
        try
        {
            nint s;
            Must(JetBeginSessionW(instance, &s, null, null), "session");
            session = s;
            Must(JetAttachDatabaseW(session, path, ReadOnly), "attach");
            uint db;
            Must(JetOpenDatabaseW(session, path, null, &db, ReadOnly), "open");
            database = db;
        }
        catch { Dispose(); throw; }
    }

    static void Must(int said, string what) { if (said < 0) throw new EsentException(said, what); }

    /// Walks a table's rows with only these columns, in the order given. `each` gets a row to ask for them by place.
    /// A column the table doesn't have answers null in every row.
    public void Rows(string table, string[] columns, Action<Row> each)
    {
        nint t;
        Must(JetOpenTableW(session, database, table, null, 0, ReadOnlyTable | Sequential, &t), table);
        try
        {
            var ids = new uint[columns.Length];
            for (int i = 0; i < columns.Length; i++)
            {
                ColumnDef def = new() { Size = (uint)sizeof(ColumnDef) };
                ids[i] = JetGetTableColumnInfoW(session, t, columns[i], &def, (uint)sizeof(ColumnDef), 0) >= 0 ? def.Id : 0;
            }
            var row = new Row(session, t, ids);
            int said = JetMove(session, t, int.MinValue, 0);
            for (; said >= 0; said = JetMove(session, t, 1, 0)) each(row);
            if (said != NoRecord) Must(said, table);
        }
        finally { JetCloseTable(session, t); }
    }

    public sealed class Row(nint session, nint table, uint[] ids)
    {
        readonly byte[] buffer = new byte[4096];

        ReadOnlySpan<byte> Get(int column)
        {
            if (ids[column] == 0) return [];
            uint got;
            fixed (byte* b = buffer)
            {
                int said = JetRetrieveColumn(session, table, ids[column], b, (uint)buffer.Length, &got, 0, null);
                // 1006: longer than the buffer, whose start is enough. 1004: nothing in it.
                if (said is not (0 or 1006)) return [];
            }
            return buffer.AsSpan(0, (int)Math.Min(got, buffer.Length));
        }

        /// A whole number of any size.
        public long? Whole(int column) => Get(column) is var b && b.Length switch { 1 => b[0], 2 => BitConverter.ToInt16(b), 4 => BitConverter.ToInt32(b), 8 => BitConverter.ToInt64(b), _ => (long?)null } is long v ? v : null;
        /// A time, which is kept as days since the end of 1899, UTC.
        public DateTime? Time(int column) => Get(column) is { Length: 8 } b && BitConverter.ToDouble(b) is > 30_000 and < 100_000 and var d ? DateTime.SpecifyKind(DateTime.FromOADate(d), DateTimeKind.Utc) : null;
        public byte[] Bytes(int column) => Get(column).ToArray();
    }

    public void Dispose()
    {
        if (session != 0)
        {
            if (database != 0) JetCloseDatabase(session, database, 0);
            JetDetachDatabaseW(session, path);
            JetEndSession(session, 0);
        }
        if (instance != 0) JetTerm2(instance, 1);
    }

    const uint SystemPath = 0, TempPath = 1, LogPath = 2, TempTables = 10, Recovery = 34, NoEvents = 50, PageSize = 64;
    const uint ReadOnly = 1, ReadOnlyTable = 4, Sequential = 0x8000;
    const int NoRecord = -1603;
    /// JET_COLUMNDEF.
    [StructLayout(LayoutKind.Sequential)] struct ColumnDef { public uint Size, Id, Type; public ushort Country, Language, CodePage, Collate; public uint Max, Bits; }

    [DllImport("esent.dll", CharSet = CharSet.Unicode)] static extern int JetGetDatabaseFileInfoW(string path, void* result, uint size, uint what);
    [DllImport("esent.dll", CharSet = CharSet.Unicode)] static extern int JetSetSystemParameterW(nint* instance, nint session, uint id, nint number, string? text);
    [DllImport("esent.dll", CharSet = CharSet.Unicode)] static extern int JetCreateInstance2W(nint* instance, string name, string? shown, uint bits);
    [DllImport("esent.dll")] static extern int JetInit(nint* instance);
    [DllImport("esent.dll")] static extern int JetTerm(nint instance);
    [DllImport("esent.dll")] static extern int JetTerm2(nint instance, uint bits);
    [DllImport("esent.dll", CharSet = CharSet.Unicode)] static extern int JetBeginSessionW(nint instance, nint* session, string? user, string? password);
    [DllImport("esent.dll")] static extern int JetEndSession(nint session, uint bits);
    [DllImport("esent.dll", CharSet = CharSet.Unicode)] static extern int JetAttachDatabaseW(nint session, string path, uint bits);
    [DllImport("esent.dll", CharSet = CharSet.Unicode)] static extern int JetDetachDatabaseW(nint session, string path);
    [DllImport("esent.dll", CharSet = CharSet.Unicode)] static extern int JetOpenDatabaseW(nint session, string path, string? connect, uint* database, uint bits);
    [DllImport("esent.dll")] static extern int JetCloseDatabase(nint session, uint database, uint bits);
    [DllImport("esent.dll", CharSet = CharSet.Unicode)] static extern int JetOpenTableW(nint session, uint database, string table, void* parameters, uint size, uint bits, nint* opened);
    [DllImport("esent.dll")] static extern int JetCloseTable(nint session, nint table);
    [DllImport("esent.dll", CharSet = CharSet.Unicode)] static extern int JetGetTableColumnInfoW(nint session, nint table, string column, void* result, uint size, uint level);
    [DllImport("esent.dll")] static extern int JetMove(nint session, nint table, int by, uint bits);
    [DllImport("esent.dll")] static extern int JetRetrieveColumn(nint session, nint table, uint column, void* data, uint size, uint* got, uint bits, void* more);
}

sealed class EsentException(int error, string what) : Exception($"{what}: {error}") { public int Error => error; }
