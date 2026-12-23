// The board's BIOS tab: the BIOS card, then the restart into BIOS setup under it. The card opens with a strip of tiles,
// one per setting that matters (memory speed against its rated speed, Secure Boot, the TPM, virtualization, boot mode),
// each a figure or a word with a coloured dot, so the whole picture reads at a glance. Under the strip, one short row
// per setting: why it matters, its page in the board's manual once that has been read, and Show me how where it's off.
// Rig only reads these: the steps come from the chat, and Restart into BIOS opens setup. The tab's one main action is
// Show me how on the first setting that's off, or Restart into BIOS when nothing is.
import { useEffect, useState, type ReactNode } from "react";
import { biosRows, type BiosRow, type BiosRowKey, type BootDiskRead, type FirmwareState, type Part, type RigClient } from "@rig/core";
import { ReadFailed, readValue, useHoldBack, useRead, type Read } from "../../reads";
import { useActions, useAppSelector, useStillPC } from "../../state";
import { askAbout } from "../../askAbout";
import { useManuals } from "../../manuals/useManuals";
import { openManual } from "../../manuals/viewerState";
import { BiosRestart } from "../chat/FirmwareRestart";
import { Loading } from "../../components/Loading";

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

/** The dot: green for on, terracotta for off, grey for not known or still reading. */
const DOT: Record<BiosRow["state"], string> = { on: "ok", off: "warn", unknown: "quiet" };

/** The tiles Windows' firmware read fills in, greyed while it reads so the strip doesn't jump when it comes. */
const READING = ["Secure Boot", "TPM", "Virtualization", "Boot mode"];

/** A row's chip, only for the exception: what's off or not known. */
function chipOf(r: BiosRow): string | null {
  if (r.state === "on") return null;
  if (r.key === "certs") return r.value;
  if (r.state === "unknown") return "Not known";
  return r.key === "memory" ? "Slower than rated" : r.value;
}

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
  const rows = biosRows(board, fw, cpu);
  // The first setting that's off and has steps: its Show me how is the tab's main action. Nothing off: the restart is.
  const first = rows.find((r) => r.ask)?.key;
  return (
    <>
      <BiosCard id={id} part={part} read={read} fw={fw} rows={rows} main={first} />
      {/* A press meant for it must not land on what the card grows over, so it waits for the card. */}
      {!hold && <BiosRestart main={fw !== undefined && !first} />}
    </>
  );
}

function BiosCard({ id, part, read, fw, rows, main }: { id: string; part: Part; read: Read<FirmwareState | null>; fw: FirmwareState | null | undefined; rows: BiosRow[]; main?: BiosRowKey }) {
  const { client, ask } = useActions();
  const pc = useStillPC();
  const manual = useManualPages(client, pc.id, rows);
  const bios = useAppSelector((c) => c.pc.board?.bios, Object.is);
  const about = { fresh: true, about: [askAbout.part(id, part)] };

  return (
    <section className="card bios-card" aria-labelledby="bios-card-h">
      <div className="bios-head">
        <h2 id="bios-card-h" className="part-card-h">BIOS</h2>
        {bios && <span className="bios-ver">{bios.version}{bios.date && <span className="faint">, from {bios.date}</span>}</span>}
        {bios && <button className="btn sm" type="button" onClick={() => ask(`Is there a newer BIOS for my ${part.name}? I have ${bios.version}.`, about)}>Ask if there's a newer one</button>}
      </div>
      {(rows.length > 0 || fw === undefined) && (
        <ul className="pl-stats bios-tiles" aria-label="BIOS settings at a glance">
          {rows.map((r) => r.tile && (
            <li key={r.key} className="pl-stat bios-tile" data-state={r.state}>
              <b>{r.tile.value}{r.tile.unit && <small> {r.tile.unit}</small>}</b>
              <span className={`chip ${DOT[r.state]}`}>{r.tile.label}</span>
            </li>
          ))}
          {fw === undefined && READING.map((label) => (
            <li key={label} className="pl-stat bios-tile" data-state="reading" aria-hidden="true">
              <b>…</b>
              <span className="chip quiet">{label}</span>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 0 && (
        <ul className="bios-rows">
          {rows.map((r) => {
            const page = manual?.pages[r.key];
            const chip = chipOf(r);
            return (
              <li key={r.key} data-state={r.state}>
                <div>
                  <span className="bios-name"><b>{r.name}</b>{chip && <span className={`chip ${DOT[r.state]}`}>{chip}</span>}</span>
                  <span className="bios-why">
                    {r.why}
                    {page && manual && <> <button type="button" className="linkish bios-page" aria-label={`${r.name} in your manual, page ${page}`} onClick={() => openManual(manual.manualId, page)}>Manual, page {page}</button></>}
                  </span>
                </div>
                {r.ask && (
                  <div className="bios-acts">
                    <button type="button" className={r.key === main ? "btn primary sm" : "btn sm"} aria-label={`${r.action}: ${r.name}`} onClick={() => ask(r.ask!, about)}>{r.action}</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {fw === undefined && <Loading className="bios-note">Reading Secure Boot, the security chip and virtualization…</Loading>}
      <ReadFailed read={read} what="Secure Boot, the security chip and virtualization" className="bios-note" />
      {(read.state === "off" || (read.state === "read" && !fw)) && <p className="faint bios-note">Rig reads Secure Boot, the security chip and virtualization in the Rig app on {pc.name}.</p>}
      {fw && <p className="faint bios-note">Rig only reads these. It never changes BIOS settings or installs BIOS updates by itself.</p>}
    </section>
  );
}
