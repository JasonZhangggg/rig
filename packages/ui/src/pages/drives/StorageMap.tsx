import { useId, useState } from "react";
import { moveOne, roomFor, roomWords, type DriveMap } from "@rig/core";
import { Row, RowFigure, Rows } from "../../components/Rows";
import { useApp, useAppSelector, useMachineWord, useTemp } from "../../state";
import { ago } from "../games/words";
import { useMarks } from "../../components/Tip";
import { Facts, Lede, numbered } from "../../components/Lede";

const size = (gb: number) => (gb >= 1000 ? `${(gb / 1000).toFixed(1)} TB` : `${Math.round(gb).toLocaleString()} GB`);
const mediaName: Record<DriveMap["media"], string> = { nvme: "NVMe SSD", ssd: "SATA SSD", hdd: "Hard drive", unknown: "Drive" };
/** Past this share used, the used part of a drive's bar needs a look. */
const FULL = 0.9;
/** Each share of a drive a step of graphite, darkest first; past the fifth they share the last. */
const STEP = ["s0", "s1", "s2", "s3", "s4"];

const plural = (n: number, one: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;

/** "12,242 hours, about 1 year 5 months": hours powered on, with a length people can picture. */
function hoursText(h: number) {
  const days = h / 24;
  const months = Math.round(days / 30.44);
  const about = months < 2 ? plural(Math.round(days), "day") : months < 12 ? plural(months, "month")
    : [plural(Math.floor(months / 12), "year"), months % 12 ? plural(months % 12, "month") : ""].filter(Boolean).join(" ");
  return `${h.toLocaleString("en-US")} hours, about ${about}`;
}

const freeOf = (d: DriveMap) => d.freeGb ?? d.fills.find((f) => f.kind === "free")?.gb ?? 0;
const totalOf = (d: DriveMap) => d.fills.reduce((n, f) => n + f.gb, 0) || d.sizeGb;

/** The Storage page's verdict: free space across the drives, and whether they're healthy. "2.6 TB free of 5.6 TB, both drives healthy". */
export function drivesLine(drives: DriveMap[]) {
  const free = drives.reduce((n, d) => n + freeOf(d), 0), total = drives.reduce((n, d) => n + totalOf(d), 0);
  const sick = drives.filter((d) => d.health.sev !== "ok");
  const health = sick.length ? `${sick.length === 1 ? sick[0].model : `${sick.length} drives`} ${sick.length === 1 ? "needs" : "need"} a look`
    : drives.length === 1 ? "healthy" : drives.length === 2 ? "both drives healthy" : `all ${drives.length} drives healthy`;
  return `${size(free)} free of ${size(total)}, ${health}`;
}

/**
 * The drives as one ruled list, a drive to a line: how much room it has in games as a sentence, one bar of used and
 * free under it with its two biggest shares named, its used, free and life as a quiet list under it, and the rest behind What's on it. The page puts what's safe to clear under it. Folder sizes come from a scan the helper runs in the background and
 * keeps for a day, so this never waits on the disk.
 */
export function DriveList({ opened, onToggle }: { opened?: ReadonlySet<number>; onToggle?: (i: number) => void } = {}) {
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  const noAdmin = useAppSelector((c) => !!c.pc.issues?.some((i) => i.id === "needs-admin"));
  const [own, setOwn] = useState<ReadonlySet<number>>(new Set());
  const open = opened ?? own;
  const toggle = onToggle ?? ((i: number) => setOwn((s) => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n; }));
  if (!drives?.length) return null;
  return (
    <ul className="sm-drives" aria-label="Drives">
      {drives.map((d, i) => <Drive key={`${d.model}-${i}`} id={`sm-drive-${i}`} d={d} all={drives} noAdmin={noAdmin} first={i === 0} open={open.has(i)} onToggle={() => toggle(i)} />)}
    </ul>
  );
}

/** When the folders were measured, and a way to measure again in the Rig app. */
function Measured() {
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  const { client, pc, toast } = useApp();
  const word = useMachineWord();
  const scanning = !!drives?.some((d) => d.scanning);
  const at = drives?.map((d) => d.scannedAt).filter(Boolean).sort()[0];
  const measure = client.caps.local && client.measureDrives
    ? () => client.measureDrives!(pc.id).catch((e) => toast(e instanceof Error ? e.message : "Couldn't measure the drives. Try again."))
    : null;
  return (
    <p className="sm-when">
      <span className="faint" aria-live="polite">{scanning ? `Measuring folders now. It runs slowly in the background so the ${word} stays quick.` : at ? `Folders measured ${ago(Date.parse(at))}.` : `Rig measures folders on the ${word} itself.`}</span>
      {measure && <button className="f-link" type="button" disabled={scanning} onClick={() => void measure()}>{scanning ? "Measuring…" : "Measure again"}</button>}
    </p>
  );
}

function Drive({ id, d, all, noAdmin, first, open, onToggle }: { id: string; d: DriveMap; all: DriveMap[]; noAdmin: boolean; first: boolean; open: boolean; onToggle: () => void }) {
  const temp = useTemp();
  const more = useId();
  const total = totalOf(d);
  const free = freeOf(d);
  const used = d.usedGb ?? total - free;
  const shares = d.fills.filter((f) => f.kind !== "free");
  const unscanned = shares.length === 1 && shares[0].label === "Used";
  const room = d.scanning && unscanned ? null : roomFor(d, all);
  const words = room && roomWords(room);
  const move = room && moveOne(d, all);
  const one = room?.big ? "big game" : "game";
  const full = total > 0 && used / total > FULL;
  const share = (gb: number) => { const p = (gb / total) * 100; return p > 0 && p < 1 ? "Under 1%" : `${Math.round(p)}%`; };
  const summary = d.fills.map((f) => `${f.label} ${size(f.gb)}`).join(", ");
  // The bar's shares and its free space, one Tab stop; the card opens under the bar, clear of the drive's name above it.
  const parts = [...shares.map((f) => ({ label: f.label, gb: f.gb })), ...(free > 0 ? [{ label: "Free", gb: free }] : [])];
  const m = useMarks({ n: parts.length, side: "below", tip: (k) => ({ title: parts[k].label, rows: [{ name: "Size", value: size(parts[k].gb) }, { name: "Share", value: share(parts[k].gb) }] }) });
  return (
    <li id={id} className="sm-drive">
      <div className="sm-main">
      <div className="sm-title">
        <div>
          <h3>{d.model}</h3>
          <p className="sm-cap">{[d.volumes.join(", "), mediaName[d.media], d.external ? "USB" : null, d.sizeGb ? size(d.sizeGb) : null].filter(Boolean).join(", ")}</p>
        </div>
        <span className={`sm-health-word is-${d.health.sev}`}>{d.health.text}</span>
      </div>

      <Lede size="section" className="sm-room">{words ? numbered(words.headline, { bare: true, tone: full && "look" }) : d.scanning ? "Measuring…" : numbered(`${size(free)} free`)}</Lede>

      {total > 0 && (
        <div className={`sm-bar${full ? " is-full" : ""}${d.scanning && unscanned ? " is-scanning" : ""}`} role="img" aria-label={`${d.model}: ${summary}`} {...m.groupProps}>
          {/* Each share a step of graphite, darkest first, so Details' key can name them; free is left empty. */}
          {shares.map((f, i) => (
            <i key={f.kind + f.label} className={`sm-step ${STEP[Math.min(i, 4)]}`} style={{ flexGrow: f.gb }} {...m.mark(i)} />
          ))}
          {free > 0 && <i className="sm-free" style={{ flexGrow: free }} {...m.mark(shares.length)} />}
        </div>
      )}

      {m.node}

      {/* The two biggest shades named under the bar, in words, so the bar reads without pointing at it (a phone can't). */}
      {!unscanned && shares.length > 0 && (
        <p className={`sm-key${full ? " is-full" : ""}`} aria-hidden="true">
          {shares.map((f, i) => ({ f, i })).sort((a, b) => b.f.gb - a.f.gb).slice(0, 2).sort((a, b) => a.i - b.i).map(({ f, i }) => (
            <span key={f.kind + f.label}><i className={`sm-step ${STEP[Math.min(i, 4)]}`} />{f.label} <span className="num">{size(f.gb)}</span></span>
          ))}
          {shares.length > 2 && <span className="faint">and {shares.length - 2} more</span>}
        </p>
      )}

      <button type="button" className="f-link sm-more-btn" aria-expanded={open} aria-controls={more} onClick={onToggle}>{open ? "Hide what's on it" : "What's on it"}</button>
      <div id={more} className="sm-more" hidden={!open}>
        {words && <p className="sm-detail">{words.detail}</p>}
        {!unscanned && shares.length > 0 && (
          <ul className="sm-fills" aria-label={`What fills ${d.model}`}>
            {shares.map((f, i) => (
              <li key={f.kind}>
                <i className={`sm-step ${STEP[Math.min(i, 4)]}`} aria-hidden="true" />
                <span className="sm-fill-name">{f.label}</span>
                <span className="num sm-fill-gb">{size(f.gb)}</span>
                {f.top?.length ? <span className="sm-fill-top">{f.top.slice(0, 3).map((x) => x.name).join(", ") + (f.top.length > 3 ? ` and ${f.top.length - 3} more` : "")}</span> : null}
              </li>
            ))}
          </ul>
        )}
        {(d.writtenTb != null || d.readTb != null || d.powerOnHours != null || d.powerCycles != null || d.unsafeShutdowns != null || d.temp != null || d.errors) && (
          <dl className="sm-health" role="group" aria-label={`Health of ${d.model}`}>
            {d.writtenTb != null && <div><dt>Written so far</dt><dd className="num">{d.writtenTb.toFixed(1)} TB</dd></div>}
            {d.readTb != null && <div><dt>Read so far</dt><dd className="num">{d.readTb.toFixed(1)} TB</dd></div>}
            {d.powerOnHours != null && <div><dt>Powered on</dt><dd className="num">{hoursText(d.powerOnHours)}</dd></div>}
            {d.powerCycles != null && <div><dt>Turned on</dt><dd className="num">{plural(d.powerCycles, "time")}</dd></div>}
            {d.unsafeShutdowns != null && <div><dt>Lost power</dt><dd className="num">{d.unsafeShutdowns ? `${plural(d.unsafeShutdowns, "time")} without shutting down` : "Never without shutting down"}</dd></div>}
            {d.temp != null && <div><dt>Temperature</dt><dd className="num">{temp(d.temp)}</dd></div>}
            {d.errors ? <div><dt>Errors it couldn't fix</dt><dd className="num">{d.errors.toLocaleString()}</dd></div> : null}
          </dl>
        )}
        {move && room && (
          <div className="sm-move">
            <p className="sm-move-label">{room.count === 0 ? "To make room" : "If it fills up"}</p>
            <Rows label={`Move one thing to ${move.to}`}>
              <Row name={move.game.name}
                title={<>Move {move.game.name} to {move.to}</>}
                meta={[size(move.game.gb), move.speed === "slower" ? "most likely loads slower from a hard drive" : move.speed === "faster" ? "most likely loads faster from an SSD" : null].filter(Boolean).join(", ")}
                figure={move.gain > 0 ? <RowFigure value={`+${move.gain}`} word={move.gain === 1 ? one : `${one}s`} /> : <RowFigure value={`+${size(move.game.gb)}`} word="free" />}
                details={<p>Move it from the launcher it came from, so the game still starts: Steam and the Xbox app have a Move button in the game's own settings. Dragging the folder yourself usually leaves the launcher looking in the old place.</p>} />
            </Rows>
          </div>
        )}
        {d.unknown.length > 0 && (
          <ul className="sm-unknown faint" aria-label={`What Windows doesn't tell Rig about ${d.model}`}>
            {d.unknown.map((u) => <li key={u}>{noAdmin && u.startsWith("Hours powered on") ? "Hours powered on: Rig needs admin rights to read them" : u}</li>)}
          </ul>
        )}
        {first && <Measured />}
      </div>
      </div>
      <Facts className="sm-facts" label={`${d.model}: space`} facts={[
        { key: "used", label: "Used", value: size(used), tone: full && "look" },
        { key: "free", label: "Free", value: size(free) },
        ...(d.lifeLeft != null ? [{ key: "life", label: "Life left", value: `${d.lifeLeft}%`, tone: d.lifeLeft < 20 && ("look" as const) }]
          : d.powerOnHours != null ? [{ key: "on", label: "Powered on", value: `${Math.round(d.powerOnHours / 24 / 365 * 10) / 10} yr` }] : []),
      ]} />
    </li>
  );
}
