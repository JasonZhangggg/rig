import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { eventTitle, findChats, machineWord, type AskContext, type ChatWords, type Change, type Game, type PCEvent, type Route, type Upgrade } from "@rig/core";
import { useApp, useTemp, useUI } from "../state";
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
import { shopCatOf } from "../pages/shared";
import { netCheckQuestion } from "./NetCheck";
import { dateText } from "../dateText";
import { gameSlug } from "../pages/Games";
import { useScrollFade } from "./scrollFade";

/** What a page is about, so a search in a person's own words finds it. */
const pageWords = (word: string): Partial<Record<Route, [string, string]>> => ({
  overview: ["Your dashboard: health, temperatures and things to look at", "home dashboard overview health summary tiles customize"],
  pc: [`Your ${word} in 3D with every part and how warm it runs`, "my pc laptop 3d parts specs components hardware temperature"],
  games: ["In Logs: how your games ran and how warm they got", "games fps gaming performance tuning"],
  upgrades: [`On My ${word}: parts that fit, with prices`, "upgrades buy parts price prices compatible compatibility ram memory ssd storage graphics card gpu cpu processor cooler fan power supply psu wattage"],
  manuals: [`On My ${word}: every part's manual, drivers and BIOS`, "manuals manual diagrams pdf drivers driver bios"],
  safety: [`On My ${word}: Windows updates, virus protection, the firewall and backup`, "safety safe secure security up to date windows update updates restart antivirus anti-virus virus defender malware firewall backup onedrive file history protection"],
  devices: [`On My ${word}: monitors, mice, keyboards, audio, controllers, USB and Bluetooth`, "devices device manager monitor monitors screen display refresh rate hz hdr mouse mice keyboard audio headset headphones speakers microphone controller gamepad usb port drive bluetooth battery driver problem code not working"],
  test: [`On My ${word}: test drive speed, and the processor and graphics card under load`, "test my pc benchmark speed test disk drive ssd nvme slow speed read write mb/s stress test load test burn in throttle throttling heat temperature clock overclock stable stability check upgrade worked"],
  chat: [`Ask Rig anything about your ${word}`, "ask chat help question"],
  logs: ["Every sensor, live or back to the last month", "logs readings live now real time realtime sensors temperature history temps heat chart graph day week month usage load cpu gpu memory ram fans performance task manager hwmonitor recordings recorded background log closer look custom log yesterday"],
  events: ["In Logs: everything that happened, newest first", "events log feed tail alerts windows event log crashes errors blue screen driver shutdown problems closer look"],
  changes: ["What Rig or you changed, with undo", "changes undo fixes applied review"],
  tune: [`Make your ${word} faster or quieter, and see what each change gained`, "tune faster speed speed up slow quiet quieter noise noisy loud fan fans startup background apps widgets power plan free up space boost performance optimize lighter memory"],
  settings: ["Appearance, units, notifications and your account", "settings preferences appearance colors theme units notifications account"],
});

type Kind = "check" | "pages" | "parts" | "chats" | "events" | "manuals" | "changes" | "games" | "upgrades" | "logs" | "settings";
/** The order the groups show in. */
const kinds: Kind[] = ["check", "pages", "parts", "chats", "events", "manuals", "changes", "games", "upgrades", "logs", "settings"];
/**
 * searchOnly items show once something typed matches them. `ask` is what Ctrl Enter asks Rig about the item, with the item
 * as the question's context.
 */
interface Item { id: string; kind: Kind; title: string; sub: string; keys?: string; searchOnly?: boolean; hit?: boolean; badge?: { text: string; tone: string }; ask?: { q: string; about: AskContext }; run: () => void }

const kindLabel: Record<Kind, string> = { check: "Check", pages: "Pages", parts: "Parts", chats: "Chats", events: "Events", manuals: "Manuals", changes: "Changes", games: "Games", upgrades: "Upgrades", logs: "Logs", settings: "Settings" };
const recTone = { pending: "muted", recording: "info", done: "ok", cancelled: "muted", failed: "warn" } as const;
const icon: Record<Kind, string> = {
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
  settings: "M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4",
};

/** The game in "can it run X", "can my pc run X", "requirements for X" or "X requirements", or null. */
export function canRunGame(q: string): string | null {
  const t = q.trim().replace(/\?+$/, "").trim();
  const m = t.match(/^(?:can\s+(?:it|i|my\s+pc|my\s+laptop|this\s+pc|\S+)\s+run|will\s+(?:it|my\s+pc|this\s+pc)\s+run|(?:system\s+)?(?:requirements|specs)\s+(?:for|of))\s+(.{2,100})$/i)
    ?? t.match(/^(.{2,100}?)\s+(?:system\s+)?(?:requirements|specs)$/i);
  return m ? m[1].trim() : null;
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
  const temp = useTemp();
  const [extra, setExtra] = useState<{ games: Game[]; upgrades: Upgrade[]; events: PCEvent[]; chats: ChatWords[] }>({ games: [], upgrades: [], events: [], chats: [] });
  useEffect(() => {
    if (!ui.palette) return;
    let live = true;
    // Each comes in on its own, so a slow one doesn't hold back the others.
    const add = (patch: Partial<typeof extra>) => { if (live) setExtra((x) => ({ ...x, ...patch })); };
    client.games(pc.id).then((games) => add({ games }), () => {});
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
    items.push({ id: "slow-loud", kind: "check", title: `Why is ${pc.name} slow or loud?`, sub: `Checks ${pc.name}'s readings and busiest apps now`, keys: "slow loud noisy noise fan fans laggy lag sluggish stutter hot busy why check now", run: () => { set({ slowLoud: true }); close(); } });
    items.push({ id: "can-run", kind: "check", title: `Can ${pc.name} run a game?`, sub: `Compares a game's minimum and recommended specs with this ${word}`, keys: "can it run game games requirements specs system requirements minimum recommended play will run fps", run: () => { set({ canRun: "" }); close(); } });
    // "can it run forza", "requirements for cs2": the check for that game, whatever else matches.
    const named = canRunGame(q);
    if (named) items.push({ id: "can-run-named", kind: "check", title: `Can ${pc.name} run ${named}?`, sub: `Compares its minimum and recommended specs with this ${word}`, hit: true, searchOnly: true, run: () => { set({ canRun: named }); close(); } });
    for (const [route] of navItems) {
      const [sub, keys] = words[route] ?? ["", ""];
      items.push({ id: `page-${route}`, kind: "pages", title: navLabel(route, word), sub, keys, searchOnly: true, run: () => open(route, route === "logs" || route === "events" ? { recordingId: null } : {}) });
    }
    // Read-only checks that run on the PC and answer in a dialog.
    items.push({ id: "check-network", kind: "check", title: netCheckQuestion(word), sub: `Checks ${pc.name}'s connection, your router and the internet`, keys: "internet slow wifi wi-fi wireless network connection lag ping latency router modem dns vpn ethernet cable signal", run: () => { close(); set({ netCheck: true }); } });
    const startup = pc.settings?.startup;
    if (startup) {
      const on = startup.filter((a) => a.enabled).length;
      items.push({ id: "startup-apps", kind: "pages", title: "Startup apps", sub: `Choose which apps start with Windows, ${on} of ${startup.length} on`, keys: "startup apps start with windows boot slow autostart sign in login background", searchOnly: true, run: () => { close(); set({ startupApps: true }); } });
    }
    for (const [id, p] of Object.entries(pc.parts ?? {})) {
      items.push({
        id: `p-${id}`, kind: "parts", title: p.name, sub: [p.type, p.temp !== undefined ? `${temp(p.temp)} now` : p.sub].filter(Boolean).join(", "),
        // A warned part may be hot, worn or draining: the word says only that it needs a look, as its page says why.
        badge: p.warn ? { text: "Needs a look", tone: "warn" } : undefined,
        ask: { q: `How is ${pc.name}'s ${p.type.toLowerCase()} doing?`, about: askAbout.part(id, p) },
        run: () => open("pc", { selected: id, tab: "live" }),
      });
    }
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
    for (const g of extra.games) items.push({ id: `g-${g.id}`, kind: "games", title: g.name, sub: [g.res, g.now && `${g.now.avg} fps`].filter(Boolean).join(", "), badge: g.now && g.tuned ? { text: `+${g.tuned.avg - g.now.avg} fps possible`, tone: "info" } : undefined, ask: { q: `How does ${g.name} run on ${pc.name}, and can it run better?`, about: askAbout.game(g.id, g.name) }, run: () => { location.hash = `games/${gameSlug(g.name)}`; close(); } });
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
  // Every word typed has to match, in any order, so "logs folder" finds the same thing as "folder logs".
  const terms = words.split(/\s+/).filter(Boolean);
  const matched = all.filter((i) => {
    if (i.hit) return true;
    if (!terms.length) return !i.searchOnly;
    const text = `${i.title} ${i.sub} ${i.keys ?? ""}`.toLowerCase();
    return terms.every((t) => text.includes(t));
  });
  const counts = matched.reduce<Record<string, number>>((a, i) => ({ ...a, [i.kind]: (a[i.kind] ?? 0) + 1 }), {});
  const tabs = (["all", "parts", "chats", "events", "manuals", "changes", "games", "upgrades", "logs"] as const).filter((t) => t === "all" || t === tab || counts[t]);
  const picked = tab === "all"
    ? [...matched.filter((i) => i.kind !== "settings").slice(0, 9), ...matched.filter((i) => i.kind === "settings")]
    : matched.filter((i) => i.kind === tab).slice(0, 20);
  const groups = kinds.map((k) => [k, picked.filter((i) => i.kind === k)] as const).filter(([, l]) => l.length);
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
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); restart(); setSaid(""); }} placeholder="Search parts, chats, events, manuals and logs" aria-label="Search" aria-controls="pal-list" />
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
