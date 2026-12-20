// The board's BIOS tab card: the BIOS version, then the settings that matter, each on or off as Windows reads them
// with a line on why it matters, a link to its page in the board's manual once that has been read, and Show me how
// where it's off. Rig only reads these: the steps come from the chat, and Restart into BIOS opens setup.
import { useEffect, useState } from "react";
import { biosRows, type BiosRow, type BiosRowKey, type FirmwareState, type Part, type RigClient } from "@rig/core";
import { useActions, useAppSelector, useStillPC } from "../../state";
import { askAbout } from "../../askAbout";
import { useManuals } from "../../manuals/useManuals";
import { openManual } from "../../manuals/viewerState";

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

const STATE: Record<BiosRow["state"], string> = { on: "ok", off: "look", unknown: "unknown" };

export function BiosCard({ id, part }: { id: string; part: Part }) {
  const { client, ask } = useActions();
  const pc = useStillPC();
  const board = useAppSelector((c) => c.pc.board, Object.is);
  const cpu = useAppSelector((c) => c.pc.parts?.cpu?.name);
  // undefined while reading; null when it can't be read here (the website, or a helper too old for it).
  const [fw, setFw] = useState<FirmwareState | null | undefined>(client.firmware ? undefined : null);
  useEffect(() => {
    if (!client.firmware) return;
    let live = true;
    setFw(undefined);
    client.firmware(pc.id).then((f) => { if (live) setFw(f); }, () => { if (live) setFw(null); });
    return () => { live = false; };
  }, [client, pc.id]);
  const rows = biosRows(board, fw, cpu);
  const manual = useManualPages(client, pc.id, rows);
  const bios = board?.bios;
  const about = { fresh: true, about: [askAbout.part(id, part)] };

  return (
    <section className="card bios-card" aria-labelledby="bios-card-h">
      <h2 id="bios-card-h" className="part-card-h">BIOS</h2>
      <ul className="bios-rows">
        {bios && (
          <li>
            <div>
              <b>Version</b>
              <span className="bios-value">{bios.version}{bios.date ? `, from ${bios.date}` : ""}</span>
              <span className="bios-why">Rig hasn't checked for a newer one, and never installs BIOS updates by itself.</span>
            </div>
            <div className="bios-acts">
              <button className="btn sm" type="button" onClick={() => ask(`Is there a newer BIOS for my ${part.name}? I have ${bios.version}.`, about)}>Ask if there's a newer one</button>
            </div>
          </li>
        )}
        {rows.map((r) => {
          const page = manual?.pages[r.key];
          return (
            <li key={r.key} data-state={STATE[r.state]}>
              <div>
                <b>{r.name}</b>
                <span className={`bios-value is-${STATE[r.state]}`}>{r.value}</span>
                <span className="bios-why">{r.why}</span>
              </div>
              <div className="bios-acts">
                {page && manual && <button type="button" className="f-link" aria-label={`${r.name} in your manual, page ${page}`} onClick={() => openManual(manual.manualId, page)}>Manual, page {page}</button>}
                {r.ask && <button type="button" className="btn sm" aria-label={`${r.action}: ${r.name}`} onClick={() => ask(r.ask!, about)}>{r.action}</button>}
              </div>
            </li>
          );
        })}
      </ul>
      {fw === undefined && <p className="faint bios-note" role="status">Reading Secure Boot, the security chip and virtualization…</p>}
      {fw === null && <p className="faint bios-note">Rig reads Secure Boot, the security chip and virtualization in the Rig app on {pc.name}.</p>}
      {fw && <p className="faint bios-note">Rig only reads these. Show me how gives the steps, and Restart into BIOS opens setup.</p>}
    </section>
  );
}
