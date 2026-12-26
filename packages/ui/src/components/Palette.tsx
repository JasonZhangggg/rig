import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { codeHelp, codeIn, problemsFor, eventTitle, findChats, gameLibrary, insightContext, machineWord, memoryGbOf, settingGroups, sheetOf, unitsOf, type AskContext, type ChatWords, type Change, type Game, type GameStats, type PC, type PCEvent, type Route, type Upgrade } from "@rig/core";
import { useApp, useTemp, useTempText, useUI } from "../state";
import { lastOnly } from "../heatWords";
import { focusSection, introOf, settingsSections } from "../pages/settings/sections";
import { clock, customWord, kindWord, minutes, shortDay, stateWord, whenRan } from "../pages/logs/words";
import { eventAbout, eventQuestion } from "../pages/logs/Events";
import { askAbout } from "../askAbout";
import { navItems, navLabel } from "./Shell";
import { arrowKeys, useModal } from "./modal";
import { useManualSearch } from "../manuals/Search";
import { useManuals } from "../manuals/useManuals";
import { openManual } from "../manuals/viewerState";
import { partOf } from "../pages/upgrades/PCUpgrades";
import { FINDING, followLink, openFreeSpace, shopCatOf } from "../pages/shared";
import { openDetail } from "./DetailSheet";
import { GUIDE, guideLink, openGuides } from "./Guided";
import { netCheckQuestion } from "./NetCheck";
import { dateText } from "../dateText";
import { gameSlug } from "../pages/Games";
import { hours } from "../pages/games/words";
import { deviceKinds, unitSlugs, useDeviceUnits } from "../pages/devices/deviceKinds";
import { useHomeIssues, useOpenIssue } from "../pages/overview/widgets";
import { useScrollFade } from "./scrollFade";
import { morePages, sheetPages } from "../pages/sheets";
import { tunedParts } from "../pages/tuning/useTuning";

/** What a page is about, so a search in a person's own words finds it. */
const pageWords = (word: string): Partial<Record<Route, [string, string]>> => ({
  overview: ["Your dashboard: health, temperatures and things to look at", "home dashboard overview health summary tiles customize"],
  pc: [`Your ${word} in 3D with every part and what it is`, "my pc laptop 3d parts specs components hardware"],
  performance: ["Task Manager and more: every app and part now, and back to the last month", "performance task manager live now real time monitor graphs graph charts sensors cores per core usage load clock speed temperature temps heat fps cpu gpu ram memory drive fans hwmonitor hwinfo"],
  games: ["On Performance: how your games ran and how warm they got", "games fps gaming performance tuning"],
  upgrades: [`On My ${word}: parts that fit, with prices`, "upgrades buy parts price prices compatible compatibility ram memory ssd storage graphics card gpu cpu processor cooler fan power supply psu wattage"],
  manuals: [`On My ${word}: every part's manual, drivers and BIOS`, "manuals manual diagrams pdf drivers driver bios update updates newest latest version"],
  safety: [`On Windows: Windows updates, virus protection, the firewall and backup`, "safety safe secure security up to date windows update updates restart antivirus anti-virus virus defender malware firewall backup backups backed up onedrive file history system image windows backup recovery options advanced startup protection system restore points safe mode bitlocker encryption"],
  devices: [`On My ${word}: monitors, mice, keyboards, audio, controllers, USB and Bluetooth`, "devices device manager monitor monitors second dual external screen display refresh rate hz hdr mouse mice keyboard audio headset headphones speakers microphone controller gamepad usb port drive bluetooth battery driver problem code not working"],
  sleep: [`On Windows: what keeps it awake, what wakes it at night, and wake timers`, "sleep wake wakes up woke night won't sleep wont sleep stays awake keeps waking turns on by itself powers on random power requests powercfg wake timers network card wake on lan mouse wakes lastwake insomnia"],
  apps: [`On Windows: update every app at once, WSL and Linux, Windows features, your PATH, and Access denied on a folder`, "apps app update updates update all upgrade winget software programs outdated wsl linux ubuntu debian hyper-v hyperv virtual machine sandbox .net 3.5 net framework windows features path environment variable variables add to path access denied permission permissions folder take ownership owner icacls takeown old drive old pc developer dev setup"],
  test: [`On Tune: test drive speed, and the processor and graphics card under load`, "test my pc benchmark speed test disk drive ssd nvme slow speed read write mb/s stress test load test burn in throttle throttling heat temperature clock overclock stable stability check upgrade worked"],
  chat: [`Ask Rig anything about your ${word}`, "ask chat chats help question past previous history conversation"],
  logs: ["On Performance: every sensor, live or back to the last month", "logs readings live now real time realtime sensors temperature history temps heat chart graph day week month usage load cpu gpu memory ram fans hwmonitor yesterday"],
  recorded: ["On Performance: what Rig recorded, and your custom logs", "recordings recorded recording background log logs closer look custom log"],
  events: ["What Rig found, and every crash and error, newest first", "events log feed tail alerts windows event log crash crashed crashes crashing errors blue screen bsod stop error driver shutdown restarted rebooted problems closer look freeze froze frozen freezing hang hung"],
  running: ["On Performance: what each app is using right now, with End and Lower priority", "right now running apps processes task manager end task kill close app frozen froze not responding hung stuck slow cpu hog processor memory ram disk graphics network priority lower priority"],
  changes: ["What Rig or you changed, with undo", "changes undo fixes applied review"],
  tune: [`Make your ${word} faster or quieter, and see what each change gained`, "tune faster speed speed up slow quiet quieter noise noisy loud fan fans startup background apps widgets power plan boost performance optimize lighter memory"],
  windows: ["Privacy, File Explorer, the taskbar, sleep and the rest, one page", "windows settings privacy ads start menu taskbar explorer look performance updates sleep network browsers"],
  settings: ["Appearance, units, notifications and your account", "settings preferences options"],
});

type Kind = "problems" | "check" | "pages" | "parts" | "chats" | "events" | "manuals" | "changes" | "games" | "upgrades" | "logs" | "windows" | "settings";
/** The order the groups show in. */
const kinds: Kind[] = ["problems", "check", "pages", "parts", "chats", "events", "manuals", "changes", "games", "upgrades", "logs", "settings", "windows"];
/**
 * searchOnly items show once something typed matches them. `ask` is what Ctrl Enter asks Rig about the item, with the item
 * as the question's context.
 */
interface Item { id: string; kind: Kind; title: string; sub: string; keys?: string; alias?: string; searchOnly?: boolean; hit?: boolean; rank?: number; badge?: { text: string; tone: string }; ask?: { q: string; about: AskContext }; run: () => void }

/**
 * Other names for a part, which find it as its own name does ("gpu" finds the RTX 4070), and words about it that find it
 * with its name ("drive health"). Read from its key and type.
 */
const partWords: [RegExp, string, string][] = [
  [/^cpu|processor/, "cpu processor", ""],
  [/^gpu|graphics/, "gpu graphics card video card", ""],
  [/^ram|memory/, "ram memory", ""],
  [/^(ssd|hdd|drive|disk)|storage/, "ssd hdd nvme hard drive disk storage", "health smart failing dying wear"],
  [/^(motherboard|board)|motherboard/, "motherboard mobo mainboard", ""],
  [/^psu|power supply/, "psu power supply", ""],
  [/^fans|cooling/, "fans fan cooling", ""],
  [/battery/, "battery", "health charge limit wear capacity"],
];
const partNames = (id: string, type: string) => {
  const of = `${id} ${type}`.toLowerCase();
  const hits = partWords.filter(([re]) => re.test(of));
  return { alias: hits.map(([, a]) => a).join(" "), keys: hits.map(([, , k]) => k).join(" ") };
};

/** What each part's Tuning tab is about, by page. */
const TUNING: Record<string, { title: string; sub: string; keys: string }> = {
  ram: { title: "Tune memory", sub: "Timings and speed to try, with the test", keys: "ram memory timings tighter cl cas latency trcd trp xmp expo docp speed mhz mt/s" },
  gpu: { title: "Tune the graphics card", sub: "Fan curve, power limit and undervolt", keys: "gpu graphics card undervolt undervolting voltage power limit fan curve memory clock afterburner frame cap quieter cooler" },
  cpu: { title: "Tune the processor", sub: "Power limits, clocks and undervolting", keys: "cpu processor undervolt power limit pl1 pl2 pbo curve optimizer turbo boost multiplier" },
  fans: { title: "Tune the fans", sub: "Curves from this PC's own log", keys: "fans fan curve quieter silent noise loud pump pwm dc smart fan" },
  motherboard: { title: "Tune the BIOS", sub: "Resizable BAR and what else helps", keys: "bios motherboard resizable bar rebar above 4g csm soc voltage" },
};

/** Words that say nothing about what's meant: a search leaves them out, so "is my drive failing" looks for "drive failing". */
const SMALL = new Set("a an and are at be been but by can cannot cant could did do does doesnt dont for from get gets getting go goes got had has have how i if im in is isnt it its just keep keeps let me my no not now of off on or our please rig should so some the their them then there these this to too up was wasnt we what when where which why will with wont work working works would you your pc computer laptop much many last".split(" "));

// "won't" is one word, and the same as "wont".
const wordsOf = (s: string) => s.toLowerCase().replace(/n['’]t\b/g, "nt").split(/[^\p{L}\p{N}°]+/u).filter(Boolean);
/** A number and its unit are looked for as the unit: "144hz" and "144 hz" find the refresh rate. */
const byUnit = (q: string) => q.replace(/\b\d+\s*hz\b/g, "hz");
/** At most one letter added, dropped, changed or two swapped: "temprature", "setings". */
function oneSlip(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1 || a === b) return a === b;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const ra = a.slice(i + 1), rb = b.slice(i + 1);
  return ra === b.slice(i) || a.slice(i) === rb || ra === rb || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}
interface Prepared { text: string; title: string[]; alias: string[]; rest: string[]; whole: string }
const prepared = new WeakMap<Item, Prepared>();
/** A board's name can end in WIFI: someone who types that means the internet, not the board. */
function prepare(i: Item): Prepared {
  let p = prepared.get(i);
  if (!p) {
    const wifi = (w: string) => i.kind === "parts" && /^wi-?fi$/.test(w);
    p = { text: `${i.title} ${i.sub} ${i.keys ?? ""} ${i.alias ?? ""}`.toLowerCase(), title: wordsOf(i.title).filter((w) => !wifi(w)), alias: wordsOf(i.alias ?? ""), rest: wordsOf(`${i.sub} ${i.keys ?? ""}`), whole: wordsOf(i.title).join(" ") };
    prepared.set(i, p);
  }
  return p;
}
/** How well one typed word fits one of a list of words: 3 a whole word, 2 a word's start, and whether only a slip fits. */
function wordFit(t: string, words: string[]): [number, boolean] {
  if (words.includes(t)) return [3, false];
  if (words.some((w) => w.startsWith(t))) return [2, false];
  if (t.length < 5) return [0, false];
  const near = words.filter((w) => w[0] === t[0]);
  if (near.some((w) => oneSlip(t, w))) return [2.4, true];
  if (near.some((w) => w.length > t.length && (oneSlip(t, w.slice(0, t.length)) || oneSlip(t, w.slice(0, t.length + 1))))) return [1.6, true];
  return [0, false];
}
/** The same for a typed word that holds more than one ("wi-fi"): each has to fit. */
function fit(parts: string[], words: string[]): [number, boolean] {
  let n = parts.length ? Infinity : 0, slip = false;
  for (const t of parts) {
    const [m, s] = wordFit(t, words);
    if (!m) return [0, false];
    n = Math.min(n, m);
    slip ||= s;
  }
  return [n, slip];
}
/** Things a person goes to, whose name is what they'd type; the rest are records whose titles are sentences. */
const places = new Set<Kind>(["problems", "check", "pages", "parts", "games", "settings"]);
/**
 * How well an item fits what's typed, 0 when it doesn't. Most of the words typed have to be in it somewhere, as they're
 * written or with one slip in a word of 5 letters or more. Another name of the thing counts most ("gpu" for the graphics card), then
 * a word in a place's name, then its description and keywords. A title that is just what's typed comes first, and a short
 * place name over a long one. A fit that needs a slip comes after every fit that doesn't.
 */
function score(i: Item, terms: string[], query: string, loose = false): number {
  const p = prepare(i);
  const place = places.has(i.kind);
  let sum = 0, inTitle = true, slipped = false, missed = 0;
  // One word in three may be a stray. What's wrong is said in many ways, so when nothing else fits, half of it is enough.
  const plain = i.kind === "windows", spare = plain ? 0 : Math.floor(terms.length / (loose ? 2 : 3));
  for (const t of terms) {
    const parts = wordsOf(t);
    const [title, alias, rest] = [p.title, p.alias, p.rest].map((words) => fit(parts, words));
    const tiers: [number, boolean][] = [[title[0] && title[0] + (place ? 2 : 0), title[1]], [alias[0] && alias[0] + 3, alias[1]], [plain ? Math.max(0, rest[0] - 1) : rest[0], rest[1]]];
    const exact = Math.max(...tiers.map(([n, slip]) => (slip ? 0 : n)));
    // A Windows setting's description is long, so a word in it counts for less, and part of one, or one like it, for nothing.
    let s = exact || (i.kind !== "problems" && !plain && p.text.includes(t) ? 1 : 0);
    if (!s) {
      s = plain ? tiers[0][0] : Math.max(...tiers.map(([n]) => n));
      slipped = true;
    }
    if (!s) { if (++missed > spare) return 0; continue; }
    if (!title[0]) inTitle = false;
    sum += s;
  }
  const q = wordsOf(query).join(" ");
  const total = sum / terms.length + (p.whole === q && i.kind !== "windows" ? 3 : 0) + (place && inTitle ? q.length / Math.max(p.whole.length, 1) : 0);
  // One with every word comes before any that lacks one.
  return (slipped ? total / 10 : total) / (1 + missed * 3);
}

const kindLabel: Record<Kind, string> = { problems: "Problems", check: "Check", pages: "Pages", parts: "Parts", chats: "Chats", events: "Events", manuals: "Manuals", changes: "Changes", games: "Games", upgrades: "Upgrades", logs: "Recordings", windows: "Windows settings", settings: "Settings" };
const recTone = { pending: "muted", recording: "info", done: "ok", cancelled: "muted", failed: "warn" } as const;
const icon: Record<Kind, string> = {
  problems: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM9.8 9.6a2.3 2.3 0 1 1 3.3 2.1c-.7.4-1.1.8-1.1 1.6M12 16.2h.01",
  check: "M3 12h4l2-5 4 10 2-5h6",
  pages: "M5 4h14v16H5zM5 9h14M9 9v11",
  parts: "M6 6h12v12H6zM9.5 9.5h5v5h-5zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3",
  chats: "M5 5h14v10H10l-4 4v-4H5z",
  events: "M12 4l9 16H3zM12 10v4M12 17h.01",
  manuals: "M5 18.5V5.5A1.5 1.5 0 0 1 6.5 4H19v13H6.5A1.5 1.5 0 0 0 5 18.5 1.5 1.5 0 0 0 6.5 20H19M9 8h6",
  changes: "M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4M12 8v4l3 2",
  games: "M5 9h14v7H5zM8.5 11v3M7 12.5h3M15 12h.01M17 13.5h.01",
  upgrades: "M12 19V6M7 11l5-5 5 5",
  logs: "M7 4h10v16H7zM10 8h4M10 12h4M10 16h2",
  windows: "M5 5h6v6H5zM13 5h6v6h-6zM5 13h6v6H5zM13 13h6v6h-6z",
  settings: "M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4",
};

/** The game in "can it run X", "can my pc run X", "requirements for X" or "X requirements", or null. */
export function canRunGame(q: string): string | null {
  const t = q.trim().replace(/\?+$/, "").trim();
  const m = t.match(/^(?:can\s+(?:it|i|my\s+pc|my\s+laptop|this\s+pc|\S+)\s+run|will\s+(?:it|my\s+pc|this\s+pc)\s+run|(?:system\s+)?(?:requirements|specs)\s+(?:for|of))\s+(.{2,100})$/i)
    ?? t.match(/^(.{2,100}?)\s+(?:system\s+)?(?:requirements|specs)$/i);
  return m ? m[1].trim() : null;
}

const FACTS = 4;
/**
 * The parts' facts named by every word typed, an exact name first. A few: the find box on the part's page has them all.
 * `to` is the page of a screen, a network adapter, a sound device or Windows, which aren't in the parts list.
 */
export function factsFound(pc: Pick<PC, "parts" | "units">, q: string): { key: string; part: string; unit: string; fact: string; label: string; text: string; deep?: string; to?: string }[] {
  const said = q.trim().toLowerCase().replace(/\brebar\b/g, "resizable bar"), words = wordsOf(said);
  if (said.length < 3 || !words.length) return [];
  const more = morePages(pc);
  const all = Object.entries(sheetPages).flatMap(([part, d]) => {
    const units = unitsOf(pc.units, d.sheet), device = part in deviceKinds, slugs = device ? unitSlugs(units) : null;
    const listed = device || part === "windows" || !!pc.parts?.[part] || !!more[part];
    // The page opens on the main graphics chip, so it's the one whose facts are offered.
    return (!listed ? [] : part === "gpu" ? units.slice(0, 1) : units).flatMap((u) => sheetOf(u).groups.flatMap((g) => g.rows.flatMap((r) => {
      const own = wordsOf(r.label), to = slugs ? `devices/${part}/${slugs.get(u.id)}` : part === "windows" ? "windows/about" : undefined;
      return r.text !== undefined && !r.serial && words.every((w) => own.some((o) => o.startsWith(w)))
        ? [{ key: `${u.id}:${r.id}`, part, unit: u.name, fact: `${u.id}|${r.id}`, label: r.label, text: r.text, ...(g.deep ? { deep: `${u.id}|${g.id}` } : {}), ...(to ? { to } : {}), exact: r.label.toLowerCase() === said }] : [];
    })));
  });
  return all.sort((a, b) => Number(b.exact) - Number(a.exact)).slice(0, FACTS).map(({ exact: _, ...f }) => f);
}

// Ctrl K search across the PC: parts, past chats, Windows events, changes, games, upgrades and recordings, plus "Ask Rig".
// Only there while it's open, so it isn't drawn again on every reading while it's closed.
export function Palette() {
  return useUI().palette ? <OpenPalette /> : null;
}

function OpenPalette() {
  const fade = useScrollFade<HTMLDivElement>();
  const ctx = useApp();
  const { ui, pc, data, set, go, ask, client, openRecording, openChat, chatWords } = ctx;
  const temp = useTemp(), inUnit = useTempText();
  const { open: looks } = useHomeIssues();
  const openIssue = useOpenIssue();
  const screens = useDeviceUnits("screen"), network = useDeviceUnits("network"), sound = useDeviceUnits("sound");
  const [extra, setExtra] = useState<{ games: Game[]; played: GameStats[]; upgrades: Upgrade[]; events: PCEvent[]; chats: ChatWords[] }>({ games: [], played: [], upgrades: [], events: [], chats: [] });
  useEffect(() => {
    if (!ui.palette) return;
    let live = true;
    // Each comes in on its own, so a slow one doesn't hold back the others.
    const add = (patch: Partial<typeof extra>) => { if (live) setExtra((x) => ({ ...x, ...patch })); };
    client.games(pc.id).then((games) => add({ games }), () => {});
    // The games played this month, most played first, as Logs > Games lists them.
    client.history(pc.id, "30d").then((points) => add({ played: gameLibrary(points, insightContext(pc)).games }), () => {});
    client.upgrades(pc.id).then((upgrades) => add({ upgrades }), () => {});
    client.events(pc.id).then((events) => add({ events }), () => {});
    chatWords().then((chats) => add({ chats }), () => {});
    return () => { live = false; };
  }, [ui.palette, client, pc.id, chatWords]);
  const [q, setQ] = useState("");
  const { manuals } = useManuals();
  const pages = useManualSearch(ui.palette ? q : "");
  const [tab, setTab] = useState<"all" | Kind>("all");
  const [active, setActive] = useState(0);
  // Whether the person moved to a line. Until then the first line is lit only for Enter, and Ctrl Enter asks what's typed.
  const [moved, setMoved] = useState(false);
  const restart = () => { setActive(0); setMoved(false); };
  // Whether the arrow keys or the pointer last moved the highlight: the keys' line also wears the focus ring.
  const [keyed, setKeyed] = useState(false);
  // What the arrow keys moved to, read out, since focus stays in the box while the highlight moves.
  const [said, setSaid] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useModal(box, ui.palette, { instant: true });
  const close = () => { set({ palette: false }); setQ(""); setTab("all"); restart(); };
  const open = (route: Route, patch: Parameters<typeof set>[0] = {}) => { set(patch); go(route); close(); };
  // Where one event or change opens. Logs and Changes open at the top of their list for now.
  const showEvent = (_e: PCEvent) => open("events", { recordingId: null });
  const showChange = (_c: Change) => open("changes");

  useEffect(() => { if (ui.palette) setTimeout(() => input.current?.focus(), 0); }, [ui.palette]);
  // Escape closes it wherever focus is, and focus goes back where it was.
  useEffect(() => {
    if (!ui.palette) return;
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("keydown", esc);
      if (!document.activeElement || document.activeElement === document.body) back?.focus();
    };
  }, [ui.palette]); // eslint-disable-line react-hooks/exhaustive-deps

  // A month of Windows events can run to hundreds, so their lines are made once, not on every key.
  const eventItems = useMemo<Item[]>(() => extra.events.map((e, n) => ({
    id: `e-${e.t}-${e.id}-${n}`, kind: "events", title: eventTitle(e), sub: `${shortDay(e.t)}, ${clock(e.t)}, ${e.source}, event ${e.id}`, keys: `${kindWord(e.kind)} ${e.message}`, searchOnly: true,
    ask: { q: eventQuestion(e, pc.name), about: eventAbout(e) },
    run: () => showEvent(e),
  })), [extra.events, pc.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo<Item[]>(() => {
    const items: Item[] = [];
    const word = machineWord(pc.kind);
    const words = pageWords(word);
    items.push({ id: "slow-loud", kind: "check", title: `Why is ${pc.name} slow or loud?`, sub: `Checks ${pc.name}'s readings and busiest apps now`, keys: "slow loud noisy noise fan fans laggy lag sluggish stutter hot busy why check now pc computer laptop freeze froze frozen freezing hang hangs stuck not responding", run: () => { set({ slowLoud: true }); close(); } });
    items.push({ id: "whats-wrong", kind: "check", title: `What's wrong with ${pc.name}?`, sub: "Pick a problem, and Rig gives you one thing to try at a time", keys: "whats wrong problem problems trouble troubleshoot troubleshooter fix fixes broken help diagnose repair guide", run: () => { close(); openGuides(); } });
    items.push({ id: "can-run", kind: "check", title: `Can ${pc.name} run a game?`, sub: `Compares a game's minimum and recommended specs with this ${word}`, keys: "can it run game games requirements specs system requirements minimum recommended play will run fps", run: () => { set({ canRun: "" }); close(); } });
    // "can it run forza", "requirements for cs2": the check for that game, whatever else matches.
    const named = canRunGame(q);
    if (named) items.push({ id: "can-run-named", kind: "check", title: `Can ${pc.name} run ${named}?`, sub: `Compares its minimum and recommended specs with this ${word}`, hit: true, rank: 100, searchOnly: true, run: () => { set({ canRun: named }); close(); } });
    for (const [route] of navItems) {
      const [sub, keys] = words[route] ?? ["", ""];
      items.push({ id: `page-${route}`, kind: "pages", title: navLabel(route, word), sub, keys, searchOnly: true, run: () => open(route, route === "recorded" || route === "events" ? { recordingId: null } : {}) });
    }
    // What's wrong, as people say it, each to what Rig already found about it or the check that finds out.
    for (const p of problemsFor(pc)) items.push({
      id: `pr-${p.id}`, kind: "problems", title: p.say, sub: p.finding ? p.finding.title : p.sub, keys: p.words, searchOnly: true, badge: p.finding && p.finding.severity !== "info" ? { text: "Needs a look", tone: "warn" } : undefined,
      run: () => { close(); if (p.finding) openIssue(p.finding); else if (p.guide) openDetail(GUIDE, guideLink(p.guide.id, p.guide.answers)); else followLink(p.open, { set, go }); },
    });
    // A code Windows showed, pasted in: what it means and what to do.
    const code = codeIn(q), says = code && codeHelp(code, pc);
    if (says) items.push({ id: `code-${says.code}`, kind: "problems", title: says.title, sub: says.known ? "What it means, and what to do" : "What to try, and asking Rig", hit: true, rank: 100, searchOnly: true, run: () => { close(); openDetail(FINDING, `code:${says.id}`); } });
    // Read-only checks that run on the PC and answer in a dialog.
    items.push({ id: "check-network", kind: "check", title: netCheckQuestion(word), sub: `Checks ${pc.name}'s connection, your router and the internet`, keys: "internet slow wifi wi-fi wireless network connection lag ping latency router modem dns vpn ethernet cable signal", run: () => { close(); set({ netCheck: true }); } });
    items.push({ id: "share-report", kind: "check", title: "Share a report", sub: `${pc.name}'s specs, health, crashes and drivers, to paste on a forum`, keys: "share report forum reddit post help specs export copy markdown text file send friend system info dxdiag speccy", run: () => { close(); set({ shareReport: true }); } });
    const startup = pc.settings?.startup;
    if (startup) {
      const on = startup.filter((a) => a.enabled).length;
      items.push({ id: "startup-apps", kind: "pages", title: "Startup apps", sub: `Choose which apps start with Windows, ${on} of ${startup.length} on`, keys: "startup apps start with windows boot slow autostart sign in login background", searchOnly: true, run: () => { close(); set({ startupApps: true }); } });
    }
    // The drive's Free up space list, which Tune lists only when the drive is nearly full.
    if (pc.drives?.length) items.push({ id: "free-space", kind: "pages", title: "Free up space", sub: `See what fills ${pc.name}'s drives and what's safe to clear`, keys: "disk space storage full drive full low on space clean up cleanup clear delete junk temp files big files", searchOnly: true, run: () => { openFreeSpace({ set, go }); close(); } });
    // The places people look for by name that are a tab or a sheet of their own.
    if (pc.parts?.motherboard && pc.board) items.push({ id: "bios", kind: "pages", title: "BIOS", sub: "Its version, its settings, and a restart into it", keys: "bios uefi update flash version newer firmware setup secure boot tpm xmp expo memory speed settings", searchOnly: true, run: () => open("pc", { selected: "motherboard", tab: "bios" }) });
    if (pc.security) items.push({ id: "restore-points", kind: "pages", title: "Restore points", sub: "On Safety: go back to how Windows was, or make one", keys: "system restore point points roll back rollback go back protection", searchOnly: true, run: () => { openDetail("safety", "restore"); open("safety"); } });
    // Each Windows setting Rig knows opens its own sheet, and the apps Windows came with have a list of their own.
    for (const g of settingGroups(null, { kind: pc.kind, memoryGb: memoryGbOf(pc), os: pc.os, cpu: pc.parts?.cpu?.name })) for (const { recipe: r } of g.rows) {
      items.push({ id: `w-${r.id}`, kind: "windows", title: r.title, sub: `In Windows settings, ${g.title}`, keys: `${r.when} ${typeof r.does === "string" ? r.does : Object.values(r.does).join(" ")}`, searchOnly: true, run: () => { openDetail("windows", r.id); open("windows"); } });
    }
    if (pc.units?.some((u) => u.part === "windows")) items.push({ id: "w-about", kind: "windows", title: "About this Windows", sub: "Version, build, Secure Boot, VBS, page file and timers", keys: "windows version build edition vbs hvci memory integrity virtualization hyper-v page file pagefile hpet timer whea hardware errors iommu vt-d uptime installed", searchOnly: true, run: () => { close(); location.hash = "windows/about"; } });
    items.push({ id: "w-apps", kind: "windows", title: "Apps that come with Windows", sub: "Remove the ones you don't use", keys: "uninstall remove delete app apps program bloatware store", searchOnly: true, run: () => { close(); location.hash = "windows/apps"; } });
    for (const [id, p] of Object.entries(pc.parts ?? {})) {
      items.push({
        id: `p-${id}`, kind: "parts", title: p.name, ...partNames(id, p.type), sub: [p.type, p.temp !== undefined ? `${temp(p.temp)} ${lastOnly(pc) ? "at the last reading" : "now"}` : p.sub].filter(Boolean).join(", "),
        // Said when Home lists something on it as needing a look, whatever that is, as its page says why.
        badge: looks.some((i) => i.part === id) ? { text: "Needs a look", tone: "warn" } : undefined,
        ask: { q: `How is ${pc.name}'s ${p.type.toLowerCase()} doing?`, about: askAbout.part(id, p) },
        run: () => open("pc", { selected: id, tab: "live" }),
      });
    }
    for (const [id, p] of Object.entries(morePages(pc))) items.push({ id: `p-${id}`, kind: "parts", title: p.name, sub: p.type, keys: `${id} ${p.type} specs`, searchOnly: true, run: () => open("pc", { selected: id, tab: "live" }) });
    // Each part's Tuning tab, by what people would tune on it.
    const tuned = tunedParts(pc);
    for (const [id, { title, sub, keys }] of Object.entries(TUNING)) if (pc.parts?.[id] && tuned.has(sheetPages[id].sheet)) items.push({ id: `t-${id}`, kind: "parts", title, sub, keys: `${keys} tuning tune tweak overclock overclocking oc advice try`, searchOnly: true, run: () => open("pc", { selected: id, tab: "tuning" }) });
    // One fact by its name, with its value: "vbios", "rops", "resizable bar". Its page opens on it.
    for (const f of factsFound(pc, q)) items.push({
      id: `f-${f.key}`, kind: "parts", title: f.label, sub: `${inUnit(f.text)}, ${f.unit}`, hit: true, searchOnly: true,
      // One word is more often a part, a page or a problem than a line on a page: "gpu", "smart", "temperature".
      ...(wordsOf(q).length > 1 ? {} : { rank: 1 }),
      run: () => { if (f.deep) openDetail(`sheet-${f.part}`, f.deep); else openDetail(`fact-${f.part}`, f.fact); if (f.to) { close(); location.hash = f.to; } else open("pc", { selected: f.part, tab: "specs" }); },
    });
    // Screens, network adapters and sound devices, which have pages of their own under Devices.
    for (const [kind, what, keys, list] of [
      ["screen", "Screen", "monitor display screen refresh rate hz hdr edid panel resolution g-sync freesync vrr specs", screens],
      ["network", "Network adapter", "network lan nic adapter mac address link specs", network],
      ["sound", "Sound device", "sound audio speakers headphones microphone sample rate codec specs", sound],
    ] as const) for (const { unit, to } of list) items.push({ id: `d-${kind}-${unit.id}`, kind: "parts", title: unit.name, sub: what, keys: kind === "network" ? `${keys} ${/wi-?fi|wireless|802\.11/i.test(unit.name) ? "wifi wi-fi wireless" : "ethernet cable"}` : keys, searchOnly: true, run: () => { close(); location.hash = to; } });
    // Past chats by anything said in them, found by the chat search, so they always count as a match.
    for (const f of findChats(extra.chats, q)) items.push({ id: `chat-${f.chat.id}`, kind: "chats", title: f.chat.title, sub: f.snippet, hit: true, searchOnly: true, run: () => { void openChat(f.chat.id); close(); } });
    items.push(...eventItems);
    for (const c of data.changes) items.push({
      id: `c-${c.id}`, kind: "changes", title: c.title, sub: `${c.by === "you" ? "By you" : "By Rig"}, ${dateText(new Date(c.at), { month: "short", day: "numeric" })}`,
      // What it changed, from what to what, and why: "starts with windows" finds the startup app that no longer does.
      keys: `${c.why} ${c.diff.flat().join(" ")}`,
      badge: { text: c.status === "applied" ? "Applied" : "Undone", tone: c.status === "applied" ? "ok" : "muted" },
      ask: { q: `What did "${c.title}" change on ${pc.name}, and should I keep it?`, about: askAbout.change(c.id, c.title) },
      run: () => showChange(c),
    });
    // A game opens its own page, as a part or a recording does.
    // Every game played this month, most played first, with what Rig measured for it, then measured games not played lately.
    const measured = new Map(extra.games.map((g) => [g.name.toLowerCase(), g]));
    const games = [...extra.played.map((s) => ({ name: s.name, played: s, g: measured.get(s.name.toLowerCase()) })), ...extra.games.filter((g) => !extra.played.some((s) => s.name.toLowerCase() === g.name.toLowerCase())).map((g) => ({ name: g.name, played: undefined, g }))];
    for (const { name, played, g } of games) items.push({
      id: `g-${g?.id ?? gameSlug(name)}`, kind: "games", title: name, sub: [played && `${hours(played.hours)} this month`, g?.res, g?.now && `${g.now.avg} fps`].filter(Boolean).join(", "),
      badge: g?.now && g.tuned ? { text: `+${g.tuned.avg - g.now.avg} fps possible`, tone: "info" } : undefined,
      ask: { q: `How does ${name} run on ${pc.name}, and can it run better?`, about: askAbout.game(g?.id ?? gameSlug(name), name) },
      run: () => { location.hash = `games/${gameSlug(name)}`; close(); },
    });
    for (const u of extra.upgrades) {
      const part = partOf(u, pc);
      items.push({ id: `u-${u.title}`, kind: "upgrades", title: u.title, sub: [u.part, u.price].filter(Boolean).join(", "), badge: u.fit === "fits" ? { text: "Fits", tone: "ok" } : u.fit === "check" ? { text: "Check first", tone: "warn" } : undefined, ask: part ? { q: `${u.title}: what exactly should I buy for ${pc.name}, and will it fit?`, about: askAbout.upgrade(part, u.title) } : undefined, run: () => open("upgrades", { shopCat: part ? shopCatOf[part] ?? null : null }) });
    }
    // Each as Logs lists it: a recording as one, the background recorder's logs and custom logs as logs, never as recordings.
    for (const r of data.recordings) {
      const label = r.custom?.spec.label ?? r.reason;
      const what = r.custom ? "custom log" : r.background ? "background log" : "recording";
      items.push({
        id: `r-${r.id}`, kind: "logs", title: label, keys: r.headline,
        sub: r.custom ? `Custom log, ${customWord(r.custom.state).toLowerCase()}` : r.background ? `Background log, in Readings and Events. ${whenRan(r)}` : `Recording for ${minutes(r.minutes)}. ${whenRan(r)}`,
        badge: r.custom || r.background ? undefined : { text: stateWord[r.state], tone: recTone[r.state] },
        ask: { q: `Look at the ${what} "${label}". What did it find?`, about: askAbout.recording(r.id, label) }, run: () => { openRecording(r.id); close(); },
      });
    }
    for (const m of manuals ?? []) {
      if (!m.indexed) continue;
      items.push({ id: `m-${m.id}`, kind: "manuals", title: m.title, sub: `Manual, ${m.pageCount ?? "?"} pages`, keys: `${m.maker} ${m.model} manual`, searchOnly: true, run: () => { openManual(m.id); close(); } });
      for (const d of m.diagrams) items.push({ id: `m-${m.id}-${d.kind}-${d.page}`, kind: "manuals", title: d.label, sub: `Page ${d.page} of the ${m.title}`, keys: "diagram", searchOnly: true, run: () => { openManual(m.id, d.page); close(); } });
    }
    // Pages whose words match what's typed: found by the manual search, so they always count as a match.
    for (const h of (pages.hits ?? []).slice(0, 5)) {
      items.push({ id: `mp-${h.manualId}-${h.page}`, kind: "manuals", title: `Page ${h.page} of the ${h.title}`, sub: h.snippet.replace(/[«»]/g, ""), hit: true, searchOnly: true, ask: { q: `Page ${h.page} of the ${h.title}: what does it show, and what do I need to know from it?`, about: askAbout.manualPage(h.manualId, h.title, h.page) }, run: () => { openManual(h.manualId, h.page); close(); } });
    }
    for (const sec of settingsSections) {
      if (sec.show && !sec.show(ctx)) continue;
      items.push({ id: `s-${sec.id}`, kind: "settings", title: sec.title, sub: `In Settings: ${introOf(sec, word)}`, keys: sec.keywords, searchOnly: true, run: () => { focusSection(sec.id); open("settings"); } });
    }
    return items;
  }, [pc, data.changes, data.recordings, extra, eventItems, temp, manuals, pages.hits, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const words = q.trim().toLowerCase();
  // Most words typed have to match, in any order, so "logs folder" finds the same thing as "folder logs". Small words count
  // only when there's nothing else.
  const typed = byUnit(words).split(/\s+/).filter(Boolean), telling = typed.filter((t) => !SMALL.has(wordsOf(t).join("")));
  const terms = telling.length ? telling : typed;
  // The best fit first; equal fits in the order the groups show in. With nothing typed, everything keeps its place.
  const fits = (loose: boolean) => all.flatMap((i, at) => {
    if (!terms.length) return i.searchOnly && !i.hit ? [] : [{ i, at, s: 0 }];
    if (loose && i.kind !== "problems") return [];
    const s = i.rank ?? (score(i, terms, words, loose) || (i.hit ? 1 : 0));
    return s ? [{ i, at, s }] : [];
  });
  const strict = fits(false);
  const matched = (strict.length ? strict : fits(true)).sort((a, b) => b.s - a.s || kinds.indexOf(a.i.kind) - kinds.indexOf(b.i.kind) || a.at - b.at).map((m) => m.i);
  // The same event again and again is one line under All, its newest; Events lists each time.
  const seen = new Set<string>();
  const once = matched.filter((i) => i.kind !== "events" || (!seen.has(i.title) && !!seen.add(i.title)));
  const counts = matched.reduce<Record<string, number>>((a, i) => ({ ...a, [i.kind]: (a[i.kind] ?? 0) + 1 }), {});
  const tabs = (["all", "parts", "chats", "events", "manuals", "changes", "games", "upgrades", "logs", "windows"] as const).filter((t) => t === "all" || t === tab || counts[t]);
  const picked = tab === "all"
    ? [...once.filter((i) => i.kind !== "settings").slice(0, 9), ...matched.filter((i) => i.kind === "settings")]
    : matched.filter((i) => i.kind === tab).slice(0, 20);
  // Each group where its best line falls, so the line on top is the best fit.
  const order = [...new Set(matched.filter((i) => picked.includes(i)).map((i) => i.kind))];
  const groups = order.map((k) => [k, picked.filter((i) => i.kind === k)] as const);
  // In the order they're drawn, so the line Enter opens is the line that's lit.
  const shown = groups.flatMap(([, l]) => l);
  const askText = words ? `Ask Rig about "${q.trim()}"` : `What's going on with ${pc.name}?`;
  const runAsk = () => { ask(words ? q.trim() : `What's going on with ${pc.name}?`); close(); };
  const askAboutIt = (i: Item) => { if (i.ask) ask(i.ask.q, { fresh: true, about: [i.ask.about] }); close(); };
  const total = shown.length + 1;
  const idx = Math.min(active, total - 1);
  const lit = idx < shown.length ? shown[idx] : null;
  const askLit = moved && lit?.ask ? lit : null;

  // The arrow keys keep the highlighted line in view as it moves past the edge of the list.
  useLayoutEffect(() => {
    if (ui.palette) box.current?.querySelector<HTMLElement>('.pal-item[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [ui.palette, idx]);

  const titleAt = (i: number) => (i < shown.length ? `${shown[i].title}, ${kindLabel[shown[i].kind]}` : askText);
  const moveTo = (i: number) => { setActive(i); setMoved(true); setKeyed(true); setSaid(`${titleAt(i)}, ${i + 1} of ${total}`); };
  const point = (i: number) => { setActive(i); setMoved(true); setKeyed(false); };
  // Tab moves focus as in any dialog; Ctrl Enter asks Rig about the line moved to, or else about what's typed.
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); moveTo((idx + 1) % total); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moveTo((idx - 1 + total) % total); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (askLit) askAboutIt(askLit); else runAsk(); }
    else if (e.key === "Enter" && e.target === input.current) { e.preventDefault(); if (idx < shown.length) shown[idx].run(); else runAsk(); }
  };

  let n = -1;
  return (
    <div className="palette-scrim" ref={box} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search" onKeyDown={onKey}>
        <div className="pal-search">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M13.5 13.5 17 17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); restart(); setSaid(""); }} placeholder="Search, or say what's wrong" aria-label="Search" aria-controls="pal-list" />
          <kbd>Esc</kbd>
        </div>
        {/* Only the kinds that have something for what's typed, and none at all when only All would be left. */}
        {tabs.length > 1 && <div className="pal-tabs" role="tablist" aria-label="Show" onKeyDown={arrowKeys("tab")}>
          {tabs.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} tabIndex={tab === t ? 0 : -1} onClick={() => { setTab(t); restart(); input.current?.focus(); }}>
              {t === "all" ? "All" : kindLabel[t]}<span>{t === "all" ? matched.length : counts[t] ?? 0}</span>
            </button>
          ))}
        </div>}
        <span className="sr-only" aria-live="polite">{said}</span>
        <div className={`pal-body${keyed ? " keyed" : ""}`} id="pal-list" ref={fade}>
          {groups.map(([k, list]) => (
            <div key={k} className="pal-group">
              <div className="pal-label">{kindLabel[k]}</div>
              {list.map((i) => {
                n++;
                const me = n;
                return (
                  <div key={i.id} className="pal-row" onMouseEnter={() => point(me)}>
                    <button type="button" className="pal-item" aria-current={idx === me} onClick={i.run}>
                      <span className="pal-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={icon[k]} /></svg></span>
                      <span className="pal-text"><b>{i.title}</b><span>{i.sub}</span></span>
                      {i.badge && <span className={`pal-badge ${i.badge.tone}`}>{i.badge.text}</span>}
                    </button>
                    {idx === me && i.ask && <button type="button" className="btn sm pal-ask" aria-label={`Ask Rig about ${i.title}`} onClick={() => askAboutIt(i)}>Ask Rig</button>}
                  </div>
                );
              })}
            </div>
          ))}
          {!shown.length && <div className="pal-empty" role="status">Nothing on {pc.name} matches. Rig can still look it up for you.</div>}
          <div className="pal-group">
            <div className="pal-label">Ask Rig</div>
            <button type="button" className="pal-item ask" aria-current={idx === shown.length} onMouseEnter={() => point(shown.length)} onClick={runAsk}>
              <span className="pal-ico spark"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" /></svg></span>
              <span className="pal-text"><b>{askText}</b><span>Answers from your parts' manuals and {pc.name}'s own readings</span></span>
            </button>
          </div>
        </div>
        <div className="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>Enter</kbd> to open</span><span><kbd>Ctrl</kbd><kbd>Enter</kbd> to ask Rig{askLit ? " about it" : ""}</span></div>
      </div>
    </div>
  );
}
