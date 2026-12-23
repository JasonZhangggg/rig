import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { bytesGb, drivesNow, moveOne, roomFor, roomPlan, roomWords, type DriveMap, type DriveNow, spaceText, wearWords } from "@rig/core";
import { MAKE_ROOM_ID } from "./MakeRoom";
import { Row, RowFigure, Rows } from "../../components/Rows";
import { getStage } from "../../components/Stage";
import { heatWords, lastOnly } from "../../heatWords";
import { useBoardShape } from "../board/boardStage";
import { useActions, useApp, useAppSelector, useMachineWord, useTemp } from "../../state";
import { useHere } from "../logs/Recorder";
import { ago } from "../games/words";
import { useMarks } from "../../components/Tip";
import { Facts, Lede, numbered } from "../../components/Lede";
import { NewDrive, SetupDialog } from "./DiskSetup";
import { OptaneCard } from "./Optane";
import { DriveCare, useDriveCare } from "./DriveCare";
import { useKept } from "../../nav";

/** How each kind of drive connects, which says where to look for it in the PC. */
const kindName: Record<DriveMap["media"], string> = { nvme: "M.2 NVMe SSD", ssd: "SATA SSD", hdd: "SATA hard drive", unknown: "Drive" };
/** A name that already ends in its size ("Crucial MX500 500 GB") doesn't need the size again under it. */
const SIZED = /\d\s?(GB|TB)$/i;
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
export function drivesLine(all: DriveMap[]) {
  // An Optane cache module holds no files, so it's left out of the space. It's still a drive in the list, so its health counts.
  const drives = all.filter((d) => d.optane !== "module");
  // A new drive that isn't set up has no space to count yet; it's named at the end instead.
  const fresh = drives.filter((d) => d.blank).length;
  const set = drives.filter((d) => !d.blank);
  const free = set.reduce((n, d) => n + freeOf(d), 0), total = set.reduce((n, d) => n + totalOf(d), 0);
  const sick = all.filter((d) => d.health.sev === "warn" || d.health.sev === "bad");
  // A drive that gives no health reading (many USB ones) isn't sick, and isn't called healthy either.
  const unread = all.filter((d) => d.health.sev === "info").length, well = all.length - unread;
  const health = !sick.length && unread ? (well ? `${well === 1 ? "1 drive" : `${well} drives`} healthy, ${unread} with no health reading` : "no health reading")
    : sick.length ? `${sick.length === 1 ? sick[0].model : `${sick.length} drives`} ${sick.length === 1 ? "needs" : "need"} a look`
    : all.length === 1 ? "healthy" : all.length === 2 ? "both drives healthy" : `all ${all.length} drives healthy`;
  return `${spaceText(free)} free of ${spaceText(total)}, ${health}${fresh ? `, ${fresh === 1 ? "a new drive" : `${fresh} new drives`} to set up` : ""}`;
}

/**
 * The drives, each in its own box with its name over it: how it connects and where it sits, its letters and size, its
 * temperature and link, then how much room it has in games as a sentence, one bar of used and free with its two biggest
 * shares named, and the rest behind What's on it. Pointing at a drive's box, or pressing it, lights that drive up in the
 * 3D view beside the list. Folder sizes come from a scan the helper runs in the background and keeps for a day, so this
 * never waits on the disk.
 */
export function DriveList() {
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  const optane = useAppSelector((c) => c.pc.optane, Object.is);
  const noAdmin = useAppSelector((c) => !!c.pc.issues?.some((i) => i.id === "needs-admin"));
  const board = useBoardShape();
  const now = useMemo(() => new Map(drivesNow(drives ?? [], board).map((d) => [d.index, d])), [drives, board]);
  const [own, setOwn] = useKept<ReadonlySet<number>>("drives.open", () => new Set());
  const [pointed, setPointed] = useState<number | null>(null);
  const care = useDriveCare();
  const [picked, setPicked] = useState<number | null>(null);
  // A new drive being set up, as it was when its dialog opened.
  const [setup, setSetup] = useState<DriveMap | null>(null);
  const lit = pointed ?? picked;
  useEffect(() => { getStage().scene.markDrive(lit); }, [lit]);
  useEffect(() => () => getStage().scene.markDrive(null), []);
  const toggle = (i: number) => setOwn((s) => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n; });
  if (!drives?.length) return null;
  const guessed = [...now.values()].some((d) => d.slotGuessed);
  return (
    <>
      <ul className="sm-drives" aria-label="Drives">
        {drives.map((d, i) => d.optane === "module" && optane ? (
          <OptaneCard key={`${d.model}-${i}`} id={`sm-drive-${i}`} o={optane} lit={lit === i} onPoint={(on) => setPointed(on ? i : null)} onPick={() => setPicked(i)} />
        ) : (
          <Drive key={`${d.model}-${i}`} id={`sm-drive-${i}`} d={d} now={now.get(i)} all={drives} noAdmin={noAdmin} first={i === 0} open={own.has(i)} onToggle={() => toggle(i)} care={care}
            lit={lit === i} onPoint={(on) => setPointed(on ? i : null)} onPick={() => setPicked(i)} onSetup={() => setSetup(d)} />
        ))}
        {/* With acceleration on, Windows hides the module behind the drive it speeds up, so its card follows the drives. */}
        {optane && !drives.some((d) => d.optane === "module") && <OptaneCard id="sm-optane" o={optane} />}
      </ul>
      {setup && <SetupDialog d={setup} onClose={() => setSetup(null)} />}
      {guessed && <p className="bu-note sm-guess">Windows doesn't say which M.2 slot a drive is in, so these are Rig's guess: the drive Windows runs from in the first slot, then the order boards fill them.</p>}
    </>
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

type DriveProps = {
  id: string; d: DriveMap; now?: DriveNow; all: DriveMap[]; noAdmin: boolean; first: boolean; open: boolean; onToggle: () => void;
  lit: boolean; onPoint: (on: boolean) => void; onPick: () => void; onSetup: () => void;
  /** Check and tidy, where drives can be checked from here. */
  care: ReturnType<typeof useDriveCare>;
};

function Drive({ id, d, now, all, noAdmin, first, open, onToggle, lit, onPoint, onPick, onSetup, care }: DriveProps) {
  const temp = useTemp();
  const more = useId();
  const total = totalOf(d);
  const free = freeOf(d);
  const wear = wearWords(d.lifeLeft);
  const used = d.usedGb ?? total - free;
  const shares = d.fills.filter((f) => f.kind !== "free");
  const unscanned = shares.length === 1 && shares[0].label === "Used";
  const room = d.scanning && unscanned ? null : roomFor(d, all);
  const words = room && roomWords(room);
  // A nearly full drive gets the Make room panel under the list, which has every move; the one game tip would repeat it.
  const plan = roomPlan(d, all, null);
  const move = room && !plan && moveOne(d, all);
  const one = room?.big ? "big game" : "game";
  const full = total > 0 && used / total > FULL;
  const share = (gb: number) => { const p = (gb / total) * 100; return p > 0 && p < 1 ? "Under 1%" : `${Math.round(p)}%`; };
  const summary = d.fills.map((f) => `${f.label} ${spaceText(f.gb)}`).join(", ");
  // The bar's shares and its free space, one Tab stop; the card opens under the bar, clear of the drive's name above it.
  const parts = [...shares.map((f) => ({ label: f.label, gb: f.gb })), ...(free > 0 ? [{ label: "Free", gb: free }] : [])];
  const m = useMarks({ n: parts.length, side: "below", tip: (k) => ({ title: parts[k].label, rows: [{ name: "Size", value: spaceText(parts[k].gb) }, { name: "Share", value: share(parts[k].gb) }] }) });
  const name = useId();
  // The speed test is on My PC's Test tab, for a drive with a letter on the PC the Rig app runs on.
  const { client } = useActions();
  const testable = useHere() && !!client.startTest && d.volumes.some((v) => /^[A-Z]:/i.test(v));
  // How it connects and where it sits, then its letters and its size when the name doesn't say it.
  const where = d.external ? `USB ${d.media === "hdd" ? "hard drive" : d.media === "unknown" ? "drive" : "SSD"}` : now?.slot === "Drive bay" ? `${kindName[d.media]}, in the drive bay`
    : now?.slot && !/slot/i.test(now.slot) ? now.offBoard ? `${kindName[d.media]}, ${now.slot}` : `${kindName[d.media]}, slot ${now.slot}` : kindName[d.media];
  const last = useAppSelector((c) => lastOnly(c.pc), Object.is);
  const warm = now?.temp != null && !last && heatWords({ temp: now.temp, limit: now.limit }).look;
  const checks = [
    ...(warm ? [`It's at ${temp(now!.temp)}. ${d.media === "hdd" ? `Hard drives wear faster past ${temp(now!.limit)}` : `It slows itself down at ${temp(now!.limit)}`}, so more air over it helps.`] : []),
    ...(now?.link?.slow ? [now.link.slow.why] : []),
  ];
  return (
    <li id={id} className={`sm-drive${lit ? " is-lit" : ""}`} aria-labelledby={name}
      onPointerEnter={() => onPoint(true)} onPointerLeave={() => onPoint(false)}
      onFocus={() => onPoint(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onPoint(false); }} onClick={onPick}>
      <div className="sm-main">
      <div className="sm-title">
        <div>
          <h3 id={name}>{d.model}</h3>
          <p className="sm-cap">{[where, d.volumes.join(", "), d.sizeGb && !SIZED.test(d.model) ? spaceText(d.sizeGb) : null].filter(Boolean).join(" · ")}</p>
          {now && <LiveLine now={now} warm={warm} temp={temp} />}
        </div>
        <span className={`sm-health-word is-${d.health.sev}`}>{d.health.text}</span>
      </div>
      {checks.length > 0 && <ul className="bu-checks sm-checks">{checks.map((c) => <li key={c}>{c}</li>)}</ul>}

      {d.blank ? <NewDrive d={d} onSetup={onSetup} /> : <>
      <Lede size="section" className="sm-room">{words ? numbered(words.headline, { bare: true, tone: full && "look" }) : d.scanning ? "Measuring…" : numbered(`${spaceText(free)} free`)}</Lede>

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
            <span key={f.kind + f.label}><i className={`sm-step ${STEP[Math.min(i, 4)]}`} />{f.label} <span className="num">{spaceText(f.gb)}</span></span>
          ))}
          {shares.length > 2 && <span className="faint">and {shares.length - 2} more</span>}
        </p>
      )}

      {plan && plan.items.length > 0 && (
        <button type="button" className="btn sm sm-room-btn" onClick={() => document.getElementById(MAKE_ROOM_ID)?.scrollIntoView?.({ behavior: "smooth", block: "start" })}>
          Make room: move things to {plan.targets[0].letter}:
        </button>
      )}

      <div className="sm-links">
        <button type="button" className="f-link sm-more-btn" aria-expanded={open} aria-controls={more} onClick={onToggle}>{open ? "Hide what's on it" : "What's on it"}</button>
        {testable && <a className="f-link sm-test-link" href="#test" aria-label={`Test the speed of ${d.model}`}>Test speed</a>}
      </div>
      <div id={more} className="sm-more" hidden={!open}>
        {words && <p className="sm-detail">{words.detail}</p>}
        {!unscanned && shares.length > 0 && (
          <ul className="sm-fills" aria-label={`What fills ${d.model}`}>
            {shares.map((f, i) => (
              <li key={f.kind}>
                <i className={`sm-step ${STEP[Math.min(i, 4)]}`} aria-hidden="true" />
                <span className="sm-fill-name">{f.label}</span>
                <span className="num sm-fill-gb">{spaceText(f.gb)}</span>
                {f.top?.length ? <span className="sm-fill-top">{f.top.slice(0, 3).map((x) => x.name).join(", ") + (f.top.length > 3 ? ` and ${f.top.length - 3} more` : "")}</span> : null}
              </li>
            ))}
          </ul>
        )}
        {wear && <p className="sm-detail"><b>Life left.</b> {wear.long}</p>}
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
                meta={[spaceText(move.game.gb), move.speed === "slower" ? "most likely loads slower from a hard drive" : move.speed === "faster" ? "most likely loads faster from an SSD" : null].filter(Boolean).join(", ")}
                figure={move.gain > 0 ? <RowFigure value={`+${move.gain}`} word={move.gain === 1 ? one : `${one}s`} /> : <RowFigure value={`+${spaceText(move.game.gb)}`} word="free" />}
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
      </>}
      {care && <DriveCare d={d} care={care} />}
      </div>
      {d.blank ? (
        <Facts className="sm-facts" label={`${d.model}: space`} facts={[
          { key: "size", label: "Size", value: spaceText(bytesGb(d.blank.bytes)) },
          { key: "letter", label: "Drive letter", value: "None yet", tone: "look" },
        ]} />
      ) : <Facts className="sm-facts" label={`${d.model}: space`} facts={[
        { key: "used", label: "Used", value: spaceText(used), tone: full && "look" },
        { key: "free", label: "Free", value: spaceText(free) },
        ...(d.lifeLeft != null ? [{ key: "life", label: "Life left", value: `${d.lifeLeft}%`, tone: d.lifeLeft < 20 && ("look" as const), note: wear?.short }]
          : d.powerOnHours != null ? [{ key: "on", label: "Powered on", value: `${Math.round(d.powerOnHours / 24 / 365 * 10) / 10} yr` }] : []),
      ]} />}
    </li>
  );
}

/** Its temperature and the link an NVMe drive runs on, in one quiet line: "41°C, PCIe 4.0 x4". */
function LiveLine({ now, warm, temp }: { now: DriveNow; warm: boolean; temp: ReturnType<typeof useTemp> }) {
  const parts: ReactNode[] = [];
  if (now.temp != null) parts.push(warm ? <b key="t" className="num">{temp(now.temp)}</b> : temp(now.temp));
  if (now.link) {
    const s = now.link.slow;
    if (!s) parts.push(now.link.top ? `${now.link.text}, this board's fastest` : now.link.text);
    else {
      const [before, after] = now.link.text.split(s.now);
      parts.push(<span key="k">{before}<b>{s.now}</b> of {s.best}{after}</span>);
    }
  }
  if (!parts.length) return null;
  return <p className={`sm-live${warm || now.link?.slow ? " is-slow" : ""}`}>{parts.map((p, i) => <span key={i}>{i ? ", " : ""}{p}</span>)}</p>;
}
