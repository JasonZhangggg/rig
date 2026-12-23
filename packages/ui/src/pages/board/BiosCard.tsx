// The board's BIOS tab: the BIOS card, then the restart into BIOS setup under it. The card has one row per setting that
// matters (memory speed against its rated speed, Secure Boot, the TPM, virtualization, boot mode): why it matters, its
// page in the board's manual once that has been read, its value now at the end, and Show me how where it's off.
// Rig only reads these: the steps come from the chat, and Restart into BIOS opens setup. The tab's one main action is
// the way to UEFI when that has steps, else Show me how on the first setting that's off, else Restart into
// BIOS when nothing is.
import { useEffect, useState, type ReactNode } from "react";
import { biosRows, type BiosRow, type BiosRowKey, type BootDiskRead, type FirmwareState, type Part, type RigClient } from "@rig/core";
import { ReadFailed, readValue, useHoldBack, useRead, type Read } from "../../reads";
import { useActions, useAppSelector, useStillPC } from "../../state";
import { askAbout } from "../../askAbout";
import { useManuals } from "../../manuals/useManuals";
import { openManual } from "../../manuals/viewerState";
import { useDetail } from "../../components/DetailSheet";
import { BootMode, switchesBoot } from "./BootMode";
import { BiosRestart } from "../chat/FirmwareRestart";
import { OpenRow, OpenRows } from "../../components/OpenRows";

const fold = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Each row's page in the board's manual, searched by the setting's own words, the likeliest first. */
function useManualPages(client: RigClient, pcId: string, rows: BiosRow[]): { manualId: string; pages: Partial<Record<BiosRowKey, number>> } | null {
  const { manuals } = useManuals();
  const m = manuals?.find((x) => x.kind === "motherboard" && x.indexed);
  const [pages, setPages] = useState<Partial<Record<BiosRowKey, number>>>({});
  const wanted = rows.map((r) => `${r.key}:${r.find.join("|")}`).join(",");
  useEffect(() => {
    if (!m) return;
    let live = true;
    void (async () => {
      const found: Partial<Record<BiosRowKey, number>> = {};
      for (const r of rows) {
        for (const q of r.find) {
          const hits = await client.searchManuals(pcId, q, { manualId: m.id, limit: 3 }).catch(() => []);
          // Only a page with the setting's words together, not one that has "boot" here and "mode" there.
          const hit = hits.find((h) => fold(h.snippet).includes(fold(q)));
          if (hit) { found[r.key] = hit.page; break; }
        }
      }
      if (live) setPages(found);
    })();
    return () => { live = false; };
    // The rows' words are the key: a new array with the same words searches nothing again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, pcId, m?.id, wanted]);
  return m ? { manualId: m.id, pages } : null;
}

/** The rows Windows' firmware read fills in: their names hold their place while it reads. */
const READING = ["Secure Boot", "Security chip (TPM)", "Virtualization", "Boot mode"];

/** A row's value at its end. */
const valueOf = (r: BiosRow) => (r.tile ? `${r.tile.value}${r.tile.unit ? ` ${r.tile.unit}` : ""}` : r.state === "unknown" ? "Not known" : r.value);

/** What sits under the BIOS card waits for its read and the system disk's the first time, so it isn't pushed down as they come. */
export function AfterBios({ children }: { children: ReactNode }) {
  const { client } = useActions();
  const read = useRead<FirmwareState | null>("firmware", client.firmware && ((id) => client.firmware!(id)));
  const disk = useRead<BootDiskRead | null>("bootDisk", client.bootDisk && ((id) => client.bootDisk!(id)));
  return useHoldBack(read, disk) ? null : <>{children}</>;
}

/** The BIOS tab's card and the restart into BIOS setup under it. */
export function BiosSettings({ id, part }: { id: string; part: Part }) {
  const { client } = useActions();
  const read = useRead<FirmwareState | null>("firmware", client.firmware && ((id) => client.firmware!(id)));
  const hold = useHoldBack(read);
  // What the rows are worked out from: undefined while it isn't known yet, null when there's nothing to know.
  const fw = read.state === "reading" ? undefined : readValue(read);
  const board = useAppSelector((c) => c.pc.board, Object.is);
  const cpu = useAppSelector((c) => c.pc.parts?.cpu?.name);
  // Secure Boot can't be turned on until the PC starts the modern way, so that comes first (BootMode.tsx).
  const disk = readValue(useRead<BootDiskRead | null>("bootDisk", client.bootDisk && ((x) => client.bootDisk!(x))));
  const boot = switchesBoot(disk) && fw?.bootMode !== "UEFI";
  const rows = biosRows(board, fw, cpu, disk);
  // The first setting that's off and has steps: its Show me how is the tab's main action. Nothing off: the restart is.
  const first = rows.find((r) => r.ask)?.key;
  return (
    <>
      <BiosCard id={id} part={part} read={read} fw={fw} rows={rows} main={first} boot={boot} />
      {/* A press meant for it must not land on what the card grows over, so it waits for the card. */}
      {!hold && <BiosRestart main={fw !== undefined && !first && !boot} />}
    </>
  );
}

function BiosCard({ id, part, read, fw, rows, main, boot }: { id: string; part: Part; read: Read<FirmwareState | null>; fw: FirmwareState | null | undefined; rows: BiosRow[]; main?: BiosRowKey; /** Getting to UEFI has steps, in the Boot mode row's sheet. */ boot: boolean }) {
  const { client, ask } = useActions();
  const pc = useStillPC();
  const manual = useManualPages(client, pc.id, rows);
  const bios = useAppSelector((c) => c.pc.board?.bios, Object.is);
  const [open, setOpen] = useDetail("bios");
  const about = { fresh: true, about: [askAbout.part(id, part)] };

  return (
    <section className="dv-card rows-card bios-card" aria-labelledby="bios-card-h">
      <div className="or-head">
        <h2 id="bios-card-h">BIOS settings</h2>
        {bios && <button className="btn sm" type="button" onClick={() => ask(`Is there a newer BIOS for my ${part.name}? I have ${bios.version}.`, about)}>Ask if there's a newer one</button>}
      </div>
      <OpenRows label="BIOS settings">
        {rows.map((r) => {
          const page = manual?.pages[r.key];
          return (
            <OpenRow key={r.key} title={r.name} look={r.state === "off"} state={valueOf(r)}
              line={<>{r.why}{page && manual && <> <button type="button" className="linkish bios-page" aria-label={`${r.name} in your manual, page ${page}`} onClick={() => openManual(manual.manualId, page)}>Manual, page {page}</button></>}</>}
              action={r.key === "bootMode" && boot ? <button type="button" className="btn primary sm" aria-haspopup="dialog" onClick={() => setOpen("boot")}>See how to switch</button> : r.ask && <button type="button" className={r.key === main && !boot ? "btn primary sm" : "btn sm"} aria-label={`${r.action}: ${r.name}`} onClick={() => ask(r.ask!, about)}>{r.action}</button>} />
          );
        })}
        {fw === undefined && READING.filter((n) => !rows.some((r) => r.name === n)).map((n) => <OpenRow key={n} title={n} line="Reading…" />)}
      </OpenRows>
      {open === "boot" && <BootMode onClose={() => setOpen(null)} />}
      <ReadFailed read={read} what="Secure Boot, the security chip and virtualization" className="bios-note" />
      {(read.state === "off" || (read.state === "read" && !fw)) && <p className="faint bios-note">Rig reads Secure Boot, the security chip and virtualization in the Rig app on {pc.name}.</p>}
      {fw && <p className="faint bios-note">Rig only reads these. It never changes BIOS settings or installs BIOS updates by itself.</p>}
    </section>
  );
}
