// The Upgrades tab of My PC: Rig's pick as the one card on top (a free change, if there is one, as a line under it),
// then parts of each kind checked against the parts Rig read: one row of search and order, makers and fit behind
// Filter, the first five parts with Show all, and a list to build. The catalog and prices are demo data until Rig has a shop feed, and
// every price in the demo says so. A real PC shows a price only where a real shop gave one. Photos come only from that feed.

import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as KeyEvent } from "react";
import { categoryState, drawWith, fixSteps, fitOf, gainOf, isTheirs, makersIn, matchesQuery, photoOf, priceOf, realPrices, psuFor, shopCategories, supplyWatts, withManual, withNamedParts, withReadLimits, wantsM2Slot, type Fit, type HardwareFacts, type NamedPart, type Shop, type ShopCategory, type ShopItem } from "@rig/core";
import { ReadFailed, readValue, useRead, type Read } from "../../reads";
import { useActions, useAppSelector, useStillPC, useUI } from "../../state";
import { partIcon, partOfShopCat } from "../shared";
import { partOf, type PCUpgrades } from "./PCUpgrades";
import { dateText } from "../../dateText";
import { useScrub } from "../../components/Tip";
import { arrowKeys, fitMenu, openedBy } from "../../components/modal";
import { checkWhat } from "./fitReason";
import { ManualQuote, useManualFacts } from "../../manuals/manualFacts";
import { Reveal } from "../../components/Reveal";
import { askAbout } from "../../askAbout";
import { useKept } from "../../nav";

const money = (n: number) => `$${n.toLocaleString("en-US", n % 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {})}`;

/** How a part fits, as words at the start of its grey line: sage fits, plain check (with what to check), terracotta won't. */
function FitWord({ fit }: { fit: Fit }) {
  if (fit.verdict === "fits") return <span className="shop-fitw ok">Fits</span>;
  if (fit.verdict === "no") return <span className="shop-fitw no">Won't fit</span>;
  const why = checkWhat(fit);
  return <span className="shop-fitw warn">Check first{why && <span className="shop-fitr">: {why}</span>}</span>;
}
/** How many parts a kind shows before Show all. */
const FIRST = 5;

/** The upgrade idea's part as a kind of part on this tab. */
const catOfIdea: Record<string, ShopCategory> = { Memory: "memory", Storage: "storage", Cooling: "fans", Processor: "cpu", "Graphics card": "gpu" };

const closedWord: Partial<Record<ShopCategory, string>> = { memory: "memory", gpu: "graphics", cpu: "processor" };
const andList = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);

type Sort = "rig" | "low" | "high";
/** What a list of parts comes to, as far as their prices are known. */
const sum = (items: readonly ShopItem[], own: readonly OwnPart[]) => items.reduce((n, i) => n + (priceOf(i) ?? 0), 0) + own.reduce((n, o) => n + (o.price ?? 0), 0);
/** Cheapest first, the ones with no price last. */
const byPrice = (a: ShopItem, b: ShopItem) => { const x = priceOf(a), y = priceOf(b); return x == null || y == null ? Number(x == null) - Number(y == null) : x - y; };

const sorts: [Sort, string][] = [["rig", "Best fit"], ["low", "Lowest price"], ["high", "Highest price"]];
const verdictRank = { fits: 0, check: 1, no: 2 };

/**
 * A part that would leave the PC with no more than it has: memory or a laptop's drive of the same size, a graphics card
 * with no more video memory. Best fit puts these after the parts that add something, however cheap they are.
 */
function addsNothing(i: ShopItem, f: HardwareFacts) {
  const is = i.is;
  if (isTheirs(i, f)) return true;
  if (i.category === "gpu") return !!(f.gpu?.vramGb && is.vramGb && is.vramGb <= f.gpu.vramGb);
  if (i.category === "memory" || i.category === "storage") return /same as now|down from/.test(gainOf(i, f) ?? "");
  return false;
}

/** A part the person added that isn't in Rig's catalog, so Rig hasn't checked it. */
interface OwnPart { id: string; category: ShopCategory; name: string; price?: number }
interface Prefs { list: string[]; psuW?: number; own?: OwnPart[] }

/** The glyph for a kind of part, shown where a photo would go. */
const glyphOf: Record<ShopCategory, string> = { memory: "ram", storage: "ssd", gpu: "gpu", cpu: "cpu", cooler: "fans", fans: "fans", psu: "psu" };

/** A feed's photo, or the kind of part's glyph until there is one. Only https photos are shown. */
function PartPhoto({ cat, image, big }: { cat: ShopCategory; image?: string; big?: boolean }) {
  const src = image?.startsWith("https://") ? image : undefined;
  return (
    <span className={`shop-photo${big ? " is-big" : ""}${src ? " has-img" : ""}`} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : partIcon[glyphOf[cat]]}
    </span>
  );
}

/** While the parts and Rig's pick load: grey places for the pick, the kinds and the first parts (the `.ph` places in
 * components.css), so nothing jumps once they come. */
function ShopWait({ name }: { name: string }) {
  return (
    <div className="shop shop-wait loading ph-list" role="status">
      <span className="sr-only">Looking at what fits {name}…</span>
      <div className="shop-wait-pick ph" aria-hidden="true" />
      <div className="shop-grid" aria-hidden="true">
        <ul className="shop-wait-rail">{Array.from({ length: 7 }, (_, n) => <li key={n} className="ph" />)}</ul>
        <ul className="shop-wait-rows">{Array.from({ length: 4 }, (_, n) => <li key={n} className="ph" />)}</ul>
      </div>
    </div>
  );
}

/** The person's list and power supply wattage, kept on this device per PC. */
function usePrefs(pcId: string) {
  const key = `rig.shop.${pcId}`;
  const read = (): Prefs => { try { return { list: [], ...JSON.parse(localStorage.getItem(key) ?? "{}") }; } catch { return { list: [] }; } };
  const [prefs, setPrefs] = useState<Prefs>(read);
  useEffect(() => setPrefs(read()), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (p: Prefs) => { setPrefs(p); try { localStorage.setItem(key, JSON.stringify(p)); } catch { /* storage unavailable */ } };
  return {
    prefs,
    toggle: (id: string) => save({ ...prefs, list: prefs.list.includes(id) ? prefs.list.filter((x) => x !== id) : [...prefs.list, id] }),
    clear: () => save({ ...prefs, list: [], own: [] }),
    addOwn: (p: Omit<OwnPart, "id">) => save({ ...prefs, own: [...(prefs.own ?? []), { ...p, id: `own-${Date.now().toString(36)}` }] }),
    removeOwn: (id: string) => save({ ...prefs, own: (prefs.own ?? []).filter((o) => o.id !== id) }),
    setPsu: (w?: number) => save({ ...prefs, psuW: w }),
  };
}

/**
 * The kinds of part are one Tab stop, on the kind open. The arrow keys move between them and open each, either way round
 * as the rail is a column on a desktop and a row on a phone; Home and End go to the ends.
 */
function railKeys(e: KeyEvent<HTMLElement>) {
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  const k = e.key;
  const to = k === "ArrowDown" || k === "ArrowRight" ? at + 1 : k === "ArrowUp" || k === "ArrowLeft" ? at - 1 : k === "Home" ? 0 : k === "End" ? items.length - 1 : null;
  if (to == null || at < 0) return;
  e.preventDefault();
  const next = items[(to + items.length) % items.length];
  next.focus();
  next.click();
}

/** The parts that fit. What it holds comes from the PC's own parts, which no change of Rig's touches. */
function useShop(): Read<Shop | null> {
  const { client } = useActions();
  return useRead<Shop | null>("shop", (id) => client.shop(id).then((s) => (s && client.kind !== "demo" ? realPrices(s) : s)), { onChange: false });
}

/** My PC's upgrade ideas come in from the page, which keeps them while you move between its tabs. */
/** Drawn again only when the ideas or the PC's parts change, not on every reading of the page around it. */
export const UpgradesTab = memo(function UpgradesTab({ ups }: { ups: PCUpgrades }) {
  const { set } = useActions();
  const ui = useUI();
  const pc = useStillPC();
  const fans = useBoardFans();
  const read = useShop(), shop = readValue(read);
  const manual = useManualFacts();
  // The cooler and power supply named in Your parts count as what the PC has.
  // The shop is read by Windows' name for the PC. Every line here says the name the person gave it, as the rest of Rig does.
  const facts = useMemo(() => shop && { ...withNamedParts(withReadLimits(withManual(shop.facts, manual), pc.units), pc, shop.items), name: pc.name }, [shop, manual, pc]);
  const store = usePrefs(pc.id);
  const { prefs } = store;
  const [q, setQ] = useKept("shop.search", "");
  // A kind picked with the pointer fades its parts in; the first kind shown, or one picked with the keys, is just there.
  const [still, setStill] = useState(true);
  // Wait for Rig's pick too, so the kind of part it starts on doesn't change under the person once it arrives.
  if (read.state === "reading" || ups.read.state === "reading") return <ShopWait name={pc.name} />;
  if (read.state === "failed") return <ReadFailed read={read} what="the parts" />;
  if (!shop || !facts) return <p className="muted">{`Rig hasn't read ${pc.name}'s parts yet. Parts that fit show up once it has.`}</p>;
  const { items, demo, retailFrom } = shop;
  const states = shopCategories.map((c) => categoryState(c.key, facts, prefs.psuW, fans));
  const open = states.filter((s) => s.open);
  // A laptop's cooler, fans and charger aren't upgrades, so only the parts people expect to swap are named.
  const closed = states.filter((s) => !s.open && closedWord[s.key]);
  const pickCat = ups.pick && catOfIdea[ups.pick.idea.part];
  const cat = ui.shopCat === "list" ? "list" : open.find((s) => s.key === ui.shopCat)?.key ?? pickCat ?? open[0]?.key;
  const listed = prefs.list.map((id) => items.find((i) => i.id === id)).filter((x): x is ShopItem => !!x);
  const own = prefs.own ?? [];
  const count = listed.length + own.length;
  const total = sum(listed, own);
  // How many parts of each kind that can change match the search, for "also in" hints.
  const matches = q.trim() ? open.map((s) => ({ key: s.key, label: s.label, n: items.filter((i) => i.category === s.key && matchesQuery(i, q)).length })) : [];
  const pick = (k: string, keyed = false) => { setStill(keyed); set({ shopCat: k }); };
  return (
    <div className="shop">
      <ReadFailed read={read} what="the parts" />
      <Lead facts={facts} showing={!!pickCat && cat === pickCat} pickText={ups.pick} listed={pickCat !== "memory" || items.some((i) => i.category === "memory" && !!i.is.partNumber && i.is.partNumber === facts.memory.partNumber)}
        onShow={pickCat ? () => {
          pick(pickCat);
          // The list is a screen further down on a phone: bring its heading into view and give it the keyboard.
          requestAnimationFrame(() => { const h = document.getElementById("shop-cat-h"); h?.focus({ preventScroll: true }); h?.scrollIntoView?.({ block: "nearest" }); });
        } : undefined} />
      <div className="shop-grid">
        <nav className="shop-rail" aria-label="Kinds of part" onKeyDown={railKeys}>
          <ul>
            {open.map((s) => (
              <li key={s.key}>
                <button type="button" aria-current={cat === s.key ? "true" : undefined} tabIndex={cat === s.key ? 0 : -1} onClick={(e) => pick(s.key, e.detail === 0)}>
                  <span className="shop-rail-l">{s.label}</span>
                  <RailNote text={s.have} />
                </button>
              </li>
            ))}
          </ul>
          {closed.length > 0 && <p className="faint shop-closed">Built into {pc.name}'s board, so not upgradable: {andList(closed.map((s) => (s.key === "memory" && facts.memory.soldered === "likely" ? "memory (most likely)" : closedWord[s.key]!)))}.</p>}
          <button type="button" className="shop-rail-list" aria-current={cat === "list" ? "true" : undefined} tabIndex={cat === "list" || !cat ? 0 : -1} onClick={(e) => pick("list", e.detail === 0)}>
            {/* On a phone the grey line under it is hidden, so the count rides on the name. */}
            <span className="shop-rail-l">Your list{count > 0 && <span className="shop-rail-n num"> ({count})</span>}</span>
            <RailNote text={count ? `${count} ${count === 1 ? "part" : "parts"}${total ? `, ${money(total)}` : ""}` : "Nothing yet"} />
          </button>
        </nav>
        <div className="shop-main" data-still={still || undefined}>
          {cat === "list"
            ? <ListView items={listed} own={own} facts={facts} store={store} demo={demo} from={retailFrom} />
            : cat && <CategoryView key={cat} cat={cat} items={items.filter((i) => i.category === cat)} facts={facts} store={store} demo={demo} from={retailFrom}
                q={q} setQ={setQ} elsewhere={matches.filter((m) => m.key !== cat && m.n > 0)} onElsewhere={pick} />}
        </div>
      </div>
    </div>
  );
});

/** A kind's grey line in the rail. When it changes, as a part goes on the list, the new words fade in over the old. */
function RailNote({ text }: { text: string }) {
  const first = useRef(text);
  return <span key={text} className="shop-rail-have" data-new={text !== first.current || undefined}>{text}</span>;
}

/**
 * The top of the tab: the one upgrade Rig would start with, and under it, a free change worth making first. `listed`:
 * the parts below hold one that is the pick. More of the memory a PC has is often in no list, and then the card says so
 * and what to match, and goes to Ask for what to buy, never to a list of other kits.
 */
function Lead({ facts, onShow, showing, listed, pickText }: { facts: HardwareFacts; onShow?: () => void; showing: boolean; listed: boolean; pickText: PCUpgrades["pick"] }) {
  const { ask, review } = useActions();
  const pc = useStillPC();
  const free = pc.issues?.find((i) => i.id.startsWith("hz-") && i.fix);
  // Rig reads the current settings before the review opens, which can take a moment.
  const [checking, setChecking] = useState(false);
  const fix = async () => {
    if (!free?.fix || checking) return;
    setChecking(true);
    try { await review(fixSteps(free.fix), { by: "you", why: free.title }); } finally { setChecking(false); }
  };
  if (!pickText && !free) return null;
  return (
    <div className="shop-lead">
      {pickText && (
        <section className="shop-pick" aria-labelledby="shop-pick-h">
          <div>
            <span className="label">Rig's pick for {facts.name}</span>
            <h2 id="shop-pick-h">{pickText.idea.title}</h2>
            <p className="muted">{pickText.why}{!listed && ` ${pickText.idea.detail} Rig's list below doesn't have that kit.`}</p>
          </div>
          {/* When the list below already shows the pick's kind, a button that does nothing would mislead: say so instead. */}
          {onShow && listed ? (showing ? <span className="faint shop-pick-here">Showing below</span> : <button type="button" className="btn primary" onClick={onShow}>See parts that fit</button>)
            : <button type="button" className="btn primary" onClick={() => { const part = partOf(pickText.idea, pc); ask(`${pickText.idea.title}: what exactly should I buy for ${pc.name}?`, { fresh: true, ...(part ? { about: [askAbout.upgrade(part, pickText.idea.title)] } : {}) }); }}>Ask what to buy</button>}
        </section>
      )}
      {free && (
        <p className="shop-free">
          <span className="shop-free-l">Free first</span>
          <span className="shop-free-t">{free.title}</span>
          <button type="button" className="linkish" disabled={checking} onClick={() => void fix()}>{checking ? "Checking…" : free.action}</button>
        </p>
      )}
    </div>
  );
}

function DemoNote({ from }: { from?: string }) {
  return (
    <p className="shop-demo faint" role="note">
      {from ? `Prices marked demo are made up. Rig hasn't found those parts at ${from} yet.` : "Demo prices: made up, to show how this will work."}
    </p>
  );
}

/** The sort menu as it opens: kept on the screen, with the order in use focused. */
const openSort = (el: HTMLElement | null) => { fitMenu(el); el?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(); };

/** The order of the parts, as one button with a short menu: the order in use is ticked. */
function SortMenu({ sort, setSort }: { sort: Sort; setSort: (s: Sort) => void }) {
  const [open, setOpen] = useState(false);
  const [how, setHow] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("click", click); document.removeEventListener("keydown", key, true); };
  }, [open]);
  const label = sorts.find(([k]) => k === sort)![1];
  return (
    <div className="more shop-sort" ref={box}>
      <button ref={btn} type="button" className="btn ghost sm shop-sort-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`Sort: ${label}`}
        onClick={(e) => { setHow(openedBy(e)); setOpen(!open); }}>
        {label}
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 8l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <div className={`sh-menu${how}`} role="menu" aria-label="Sort" onKeyDown={arrowKeys("menuitem")} ref={openSort}>
          {sorts.map(([k, l]) => (
            <button key={k} type="button" role="menuitemradio" aria-checked={sort === k} onClick={() => { setSort(k); setOpen(false); btn.current?.focus(); }}>
              <span className="sh-text">{l}</span>
              {sort === k && <svg className="shop-tick" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Where real photos and prices come from, named wherever they show, as the feed's terms require. */
function SourceNote({ from }: { from: string }) {
  return <p className="shop-source faint" role="note">Photos and prices marked {from} come from <span className="shop-source-mark">{from}</span>.</p>;
}

/** How many fans the board reads, as the Cooling page lists them: the card runs its own. A count, so it changes only when a fan does. */
const useBoardFans = () => useAppSelector((c) => c.pc.fans?.filter((f) => !f.card).length ?? 0, Object.is);

type Store = ReturnType<typeof usePrefs>;

interface CategoryProps {
  cat: ShopCategory; items: ShopItem[]; facts: HardwareFacts; store: Store; demo: boolean; from?: string;
  q: string; setQ: (q: string) => void;
  /** Other kinds of part with parts that match the search. */
  elsewhere: { key: ShopCategory; label: string; n: number }[];
  onElsewhere: (k: ShopCategory) => void;
}

function CategoryView({ cat, items, facts, store, demo, from, q, setQ, elsewhere, onElsewhere }: CategoryProps) {
  const psuW = store.prefs.psuW;
  const st = categoryState(cat, facts, psuW, useBoardFans());
  const [onlyFits, setOnlyFits] = useKept(`shop.${cat}.fits`, true);
  const [sort, setSort] = useKept<Sort>(`shop.${cat}.sort`, "rig");
  const [makers, setMakers] = useKept<string[]>(`shop.${cat}.makers`, []);
  const [openId, setOpenId] = useKept<string | null>(`shop.${cat}.open`, null);
  const [adding, setAdding] = useState(false);
  const [filtering, setFiltering] = useKept(`shop.${cat}.filtering`, false);
  const [all, setAll] = useKept(`shop.${cat}.all`, false);
  // With no socket Rig can't say any processor goes in, so none is listed as one that could until asked.
  const noSocket = cat === "cpu" && !facts.laptop && !facts.cpu.socket;
  const found = useMemo(() => items.filter((i) => matchesQuery(i, q)), [items, q]);
  // A maker stays on the row while it's picked, so it can be unpicked when the search no longer matches it.
  const makerList = [...makersIn(found), ...makers.filter((m) => !found.some((i) => i.maker === m)).map((maker) => ({ maker, count: 0 }))];
  const rows = useMemo(() => {
    const r = found.filter((i) => !makers.length || makers.includes(i.maker)).map((i) => ({ i, fit: fitOf(i, facts, psuW) }));
    const shown = !onlyFits ? r : noSocket ? [] : r.filter((x) => x.fit.verdict !== "no");
    return shown.sort((a, b) => sort === "low" ? byPrice(a.i, b.i)
      : sort === "high" ? byPrice(b.i, a.i)
      : verdictRank[a.fit.verdict] - verdictRank[b.fit.verdict] || +wantsM2Slot(a.i, facts) - +wantsM2Slot(b.i, facts) || +addsNothing(a.i, facts) - +addsNothing(b.i, facts) || byPrice(a.i, b.i));
  }, [found, makers, facts, psuW, onlyFits, sort, noSocket]);
  const filtered = found.filter((i) => !makers.length || makers.includes(i.maker));
  const hidden = filtered.length - rows.length;
  const searching = q.trim().length > 0;
  const kind = st.label.toLowerCase();
  const filters = makers.length + (onlyFits ? 0 : 1);
  const shownRows = all ? rows : rows.slice(0, FIRST);
  return (
    <section aria-labelledby="shop-cat-h">
      <div className="shop-cat-head">
        <h2 id="shop-cat-h" tabIndex={-1}>{st.label}</h2>
        <p className="muted">{headLine(cat, facts, st.have, st.room)}</p>
      </div>
      {(cat === "psu" || cat === "gpu") && <PsuAsk facts={facts} store={store} />}
      {/* The search, the order and Filter on one line; the makers and whether parts that can't go in show open under it. */}
      <div className="shop-bar">
        <input className="input shop-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${kind}`}
          placeholder={`Search ${kind}, like ${searchHint[cat]}`} />
        {items.some((i) => priceOf(i) != null) && <SortMenu sort={sort} setSort={setSort} />}
        <button type="button" className="btn ghost sm shop-filter-btn" aria-expanded={filtering} aria-controls="shop-filters" onClick={() => setFiltering(!filtering)}>
          Filter{filters ? <span className="num"> ({filters})</span> : null}
        </button>
      </div>
      <Reveal open={filtering} id="shop-filters" className="shop-filters">
        {makerList.length > 1 && (
          <div className="shop-makers" role="group" aria-label="Maker">
            {makerList.map((m) => {
              const on = makers.includes(m.maker);
              return <button key={m.maker} type="button" className="shop-maker" aria-pressed={on} onClick={() => setMakers(on ? makers.filter((x) => x !== m.maker) : [...makers, m.maker])}>{m.maker}<span className="num">{m.count}</span></button>;
            })}
          </div>
        )}
        <label className="shop-check"><input type="checkbox" checked={onlyFits} onChange={(e) => setOnlyFits(e.target.checked)} />Only parts that could fit</label>
      </Reveal>
      <ul className="shop-list" aria-label={`${st.label} that could go in ${facts.name}`}>
        {shownRows.map(({ i, fit }) => (
          <ItemRow key={i.id} item={i} fit={fit} facts={facts} open={openId === i.id} onToggle={() => setOpenId(openId === i.id ? null : i.id)}
            inList={store.prefs.list.includes(i.id)} onList={() => store.toggle(i.id)} demo={demo} />
        ))}
      </ul>
      {rows.length > shownRows.length && <button type="button" className="linkish shop-all" onClick={() => setAll(true)}>Show all {rows.length}</button>}
      {!rows.length && (
        <p className="muted shop-none" role="status">
          {searching && !found.length ? `No ${kind} ${verb(kind)} "${q.trim()}".` : !filtered.length ? `No ${kind} from ${andList(makers)}${searching ? ` ${verb(kind)} "${q.trim()}"` : ""}.` : noSocket && onlyFits ? `Rig can't say which of these go in ${facts.name} without its socket.` : `None of these could go in ${facts.name}.`}
        </p>
      )}
      {hidden > 0 && <button type="button" className="linkish shop-hidden" onClick={() => { setOnlyFits(false); setAll(true); }}>{noSocket ? `Show all ${hidden} anyway` : `Show ${hidden} that won't fit`}</button>}
      {searching && elsewhere.length > 0 && (
        <p className="shop-elsewhere">Also matching "{q.trim()}":{" "}
          {elsewhere.map((m, i) => <span key={m.key}>{i > 0 && ", "}<button type="button" className="linkish" onClick={() => onElsewhere(m.key)}>{m.label} ({m.n})</button></span>)}
        </p>
      )}
      <div className="shop-own">
        {adding
          ? <AddOwn cat={cat} kind={kind} name={searching && !found.length ? q.trim() : ""} store={store} onDone={() => setAdding(false)} />
          : <button type="button" className="linkish" onClick={() => setAdding(true)}>{searching && !found.length ? `Add "${q.trim()}" to your list anyway…` : "Add a part Rig doesn't list…"}</button>}
      </div>
      {/* Where the prices come from, once, at the foot of the list. */}
      {from && rows.some(({ i }) => i.retail) && <SourceNote from={from} />}
      {demo && items.some((i) => !i.retail) && <DemoNote from={from} />}
    </section>
  );
}

/** "matches" after a kind named as one thing (memory, storage), "match" after one named as many (case fans). */
const verb = (kind: string) => (/s$/.test(kind) ? "match" : "matches");

const searchHint: Record<ShopCategory, string> = {
  memory: '"64 GB" or "Corsair"', storage: '"4 TB" or "NVMe"', gpu: '"RTX 5070" or "16 GB"', cpu: '"X3D" or "16 cores"',
  cooler: '"360" or "Noctua"', fans: '"140 mm" or "5 pack"', psu: '"850 W" or "Gold"',
};

/** A part Rig's catalog doesn't have: its name and price go on the list, marked as not checked. */
function AddOwn({ cat, kind, name, store, onDone }: { cat: ShopCategory; kind: string; name: string; store: Store; onDone: () => void }) {
  const [n, setN] = useState(name);
  const [price, setPrice] = useState("");
  const ok = n.trim().length >= 2;
  return (
    <form className="callout shop-own-form" onSubmit={(e) => { e.preventDefault(); if (ok) { store.addOwn({ category: cat, name: n.trim(), price: price ? Number(price) : undefined }); onDone(); } }}>
      <p>Rig can't check a part it doesn't list, so it goes on your list marked "Not checked". Ask Rig about it before you buy.</p>
      <div className="shop-own-in">
        <label>Name<input className="input" value={n} onChange={(e) => setN(e.target.value)} placeholder={`The ${kind}'s model`} autoFocus /></label>
        <label>Price, if you know it<input className="input" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, "").slice(0, 5))} placeholder="$" /></label>
      </div>
      <div className="shop-actions">
        <button type="submit" className="btn sm primary" disabled={!ok}>Add to your list</button>
        <button type="button" className="btn ghost sm" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

/** What the PC has of this kind now, or what Rig can't see of it. */
function headLine(cat: ShopCategory, f: HardwareFacts, have: string, room?: string) {
  if (cat === "cooler" && f.cooler) return `${f.name} has the ${f.cooler.name}, as named in Your parts. ${f.cpu.socket ? `Rig checks each cooler fits the ${f.cpu.socket} socket, and its size is yours to check.` : "Rig couldn't tell its processor's socket, so the socket and the size are yours to check."}`;
  if (cat === "cooler") return f.cpu.socket
    ? `Windows can't see which cooler ${f.name} has. Rig checks each one fits the ${f.cpu.socket} socket, and its size is yours to check.`
    : `Windows can't see which cooler ${f.name} has, and Rig couldn't tell its processor's socket, so the socket and the size are yours to check.`;
  if (cat === "cpu" && !f.laptop && !f.cpu.socket) return `${f.name} has ${have}. Rig couldn't tell which socket its board has, so it can't say which processors fit.`;
  if (cat === "fans") return `Windows can't see ${f.name}'s free fan mounts, so each fan is yours to check against the case.`;
  if (cat === "psu" && f.psu) return `${f.name} has the ${f.psu.name}, as named in Your parts. It draws about ${f.draw.total} W at full load, estimated from its processor, graphics card and the rest.`;
  if (cat === "psu") return `${f.name} draws about ${f.draw.total} W at full load, estimated from its processor, graphics card and the rest.`;
  return `${f.name} has ${have}${room ? `. ${room}` : ""}.`;
}

/**
 * Windows can't see the power supply, so Rig asks for its wattage once, unless the model named in Your parts is one Rig
 * lists. Without facts (the power supply's own page), it just keeps the number.
 */
function PsuAsk({ facts, named = facts?.psu, store }: { facts?: HardwareFacts; named?: NamedPart; store: Store }) {
  const typed = store.prefs.psuW;
  const w = typed ?? named?.watts;
  const [val, setVal] = useState(w ? String(w) : "");
  const [editing, setEditing] = useState(!w);
  if (!editing && w) {
    const ok = facts && w >= psuFor(facts.draw.total);
    return (
      <div className="callout shop-psu">
        <span>Your power supply: <b>{named ? `${named.name}, ${w} W` : `${w} W`}</b>. {!facts ? "Upgrades checks each part against it." : ok ? `That covers ${facts.name}'s estimated ${facts.draw.total} W.` : `Rig would want ${psuFor(facts.draw.total)} W for ${facts.name}'s estimated ${facts.draw.total} W.`}</span>
        <button type="button" className="btn ghost sm" onClick={() => setEditing(true)}>Change</button>
      </div>
    );
  }
  const n = Number(val);
  const valid = Number.isFinite(n) && n >= 200 && n <= 2000;
  // A number that can't be a power supply's says what to type, once something is typed.
  const hint = val !== "" && !valid;
  return (
    <form className="callout shop-psu" onSubmit={(e) => { e.preventDefault(); if (valid) { store.setPsu(Math.round(n)); setEditing(false); } }}>
      <label htmlFor="psu-w">{named ? `What wattage is your ${named.name}?` : facts ? "Windows can't see the power supply. What wattage is yours?" : "What wattage is it?"} It's on the label on its side.</label>
      <span className="shop-psu-in">
        <input id="psu-w" className="input" inputMode="numeric" value={val} onChange={(e) => setVal(e.target.value.replace(/[^\d]/g, ""))} placeholder="750"
          aria-describedby={hint ? "psu-unit psu-hint" : "psu-unit"} aria-invalid={hint || undefined} />
        <span id="psu-unit" className="faint">W</span>
        {/* On the power supply's page, Add its model is the one filled button. */}
        <button type="submit" className={facts ? "btn sm primary" : "btn sm"} disabled={!valid}>Save</button>
        {w && <button type="button" className="btn ghost sm" onClick={() => { setVal(String(w)); setEditing(false); }}>Cancel</button>}
      </span>
      {hint && <p id="psu-hint" className="faint shop-psu-hint">Type the watts printed on the label, like 750.</p>}
    </form>
  );
}

/** The power supply's wattage on its own page, kept with the Upgrades tab's, so either place fills in both. */
export function PsuWatts() {
  const pc = useStillPC();
  const store = usePrefs(pc.id);
  const shop = readValue(useShop());
  // The model named in Your parts, matched against the same catalog as on Upgrades, so both say the same wattage.
  const named = shop ? withNamedParts(shop.facts, pc, shop.items).psu : undefined;
  return <PsuAsk key={named?.watts ?? 0} named={named} store={store} />;
}

/** The power supply's wattage for its own page, kept with the Upgrades tab's, so either place fills in both. */
export function useSupplyWatts(): { watts?: number; /** The model named in Your parts, matched against the same catalog as on Upgrades. */ named?: NamedPart; /** Undefined takes it back. */ set: (watts: number | undefined) => void } {
  const pc = useStillPC(), store = usePrefs(pc.id), shop = readValue(useShop());
  const named = useMemo(() => (shop ? withNamedParts(shop.facts, pc, shop.items).psu : undefined), [shop, pc]);
  return { watts: store.prefs.psuW ?? named?.watts, named, set: store.setPsu };
}

function ItemRow({ item, fit, facts, open, onToggle, inList, onList, demo }: { item: ShopItem; fit: Fit; facts: HardwareFacts; open: boolean; onToggle: () => void; inList: boolean; onList: () => void; demo: boolean }) {
  const { ask } = useActions();
  // What a part would add means nothing when it can't go in.
  const gain = fit.verdict === "no" ? null : gainOf(item, facts);
  // The one the person told Rig the PC already has: said so, and not offered again.
  const theirs = isTheirs(item, facts);
  const low = item.offers[0], price = priceOf(item);
  const live = item.retail;
  const photo = photoOf(item);
  const id = `shop-${item.id}`;
  // Going on the list, the button gives a little and springs back. Not for Enter or Space: keys don't wait on motion.
  const [pop, setPop] = useState(false);
  return (
    <li className={`shop-item${open ? " is-open" : ""}`}>
      <div className="shop-row">
        <button type="button" className="shop-row-main" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <PartPhoto cat={item.category} image={photo} />
          <span className="shop-name"><b>{item.name}</b><span className="shop-meta">{theirs ? <span className="shop-fitw ok">You have this</span> : <FitWord fit={fit} />}<span className="muted">{theirs ? item.spec : gain ?? item.spec}</span></span></span>
          <span className="shop-price">{price != null && <><b className="num">{money(price)}</b><span className="faint">{live ? live.shop : demo ? "demo price" : low.shop}</span></>}</span>
          <svg className="shop-chev" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 8l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <button type="button" className="btn ghost sm shop-add" aria-pressed={inList} data-pop={pop || undefined}
          onClick={(e) => { if (!inList && e.detail > 0) setPop(true); onList(); }} onAnimationEnd={() => setPop(false)} disabled={(fit.verdict === "no" || theirs) && !inList} aria-label={inList ? `Remove ${item.name} from your list` : theirs ? `You have the ${item.name}` : `Add ${item.name} to your list`}>{inList ? "On your list" : "Add"}</button>
      </div>
      <Reveal open={open} id={id} className="shop-detail">
        <div className="shop-top">
          <figure className="shop-fig">
            <PartPhoto cat={item.category} image={photo} big />
            {photo && live && !item.image && <figcaption className="faint">Photo: {live.shop}</figcaption>}
          </figure>
          <div className="shop-fit">
            {theirs && <p>{facts.name} has this one, as named in Your parts.</p>}
            <p>{fit.why}</p>
            {fit.also.map((a) => <p key={a} className="muted">{a}</p>)}
            {fit.manual?.map((l) => facts.board.manual && <ManualQuote key={l.text} line={l} manualId={facts.board.manual.manualId} />)}
            {item.category === "cpu" && <p className="faint">With it, {facts.name} would draw about {drawWith(item, facts)} W at full load.</p>}
          </div>
        </div>
        <div className="shop-cols">
          <div>
            {live ? (
              <>
                <span className="label">Price</span>
                <p className="shop-live"><b className="num">{money(live.price)}</b> at {live.shop}, {live.inStock ? "in stock online" : "sold out online"}. <span className="faint">Checked {dateText(new Date(live.checkedAt), { weekday: "short", hour: "numeric", minute: "2-digit" })}.</span></p>
                <a className="btn sm ghost" href={live.url} target="_blank" rel="noreferrer">See it at {live.shop}</a>
              </>
            ) : price != null && (
              <>
                <span className="label">Prices{demo ? " (demo)" : ""}</span>
                <table className="kv shop-offers"><tbody>
                  {item.offers.map((o) => <tr key={o.shop}><th>{o.shop}</th><td className="num">{money(o.price)}</td><td className={o.inStock ? "faint" : "faint shop-out"}>{o.inStock ? "In stock" : "Out of stock"}</td></tr>)}
                </tbody></table>
                <PriceHistory points={item.history} demo={demo} />
              </>
            )}
          </div>
          <div>
            <span className="label">Specs</span>
            <table className="kv"><tbody>{item.specs.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table>
          </div>
        </div>
        <div className="shop-actions">
          <button type="button" className="btn sm ghost" onClick={() => ask(`Would the ${item.name} be a good upgrade for ${facts.name}? Rig says: ${fit.why}`, { fresh: true, about: [askAbout.upgrade(partOfShopCat(item.category), item.name, item.id)] })}>Ask Rig about it</button>
        </div>
      </Reveal>
    </li>
  );
}

/** Twelve weeks of the lowest price as a line, with the low and high named. */
function PriceHistory({ points, demo }: { points: number[]; demo: boolean }) {
  const lo = Math.min(...points), hi = Math.max(...points);
  const w = 240, h = 40, pad = 4;
  const x = (i: number) => pad + (i / (points.length - 1)) * (w - pad * 2);
  const y = (v: number) => (hi === lo ? h / 2 : pad + (1 - (v - lo) / (hi - lo)) * (h - pad * 2));
  const d = points.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const now = points[points.length - 1];
  const words = `Lowest price over 12 weeks${demo ? " (demo)" : ""}: low ${money(lo)}, high ${money(hi)}, ${money(now)} now.`;
  const last = points.length - 1;
  const low = points.lastIndexOf(lo);
  const scrub = useScrub({
    n: points.length, x, w,
    tip: (i) => ({
      title: i === last ? "This week" : i === last - 1 ? "Last week" : `${last - i} weeks ago`,
      rows: [{ name: "Best price", value: money(points[i]) }],
      ...(points[i] === lo && hi > lo ? { note: "Lowest in 12 weeks" } : {}),
    }),
  });
  const s = scrub.i;
  return (
    <figure className="shop-hist">
      <div className="shop-hist-plot">
        <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={words} {...scrub.svgProps}>
          {s != null && <line className="scrub-line" x1={x(s)} x2={x(s)} y1={0} y2={h} />}
          <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
          {low !== last && hi > lo && <circle className="shop-hist-low" cx={x(low)} cy={y(lo)} r="3" />}
          <circle cx={x(last)} cy={y(now)} r="2.6" fill="currentColor" />
          {s != null && <circle className="shop-hist-dot" cx={x(s)} cy={y(points[s])} r="3.2" />}
        </svg>
        <b className="shop-hist-now num" aria-hidden="true">{money(now)}</b>
      </div>
      {scrub.node}
      <figcaption className="faint">12 weeks: low {money(lo)}, high {money(hi)}{now === lo ? ". Lowest it's been." : ""}</figcaption>
    </figure>
  );
}

/**
 * The list's power drawn above its sentence, which says the same in words: the fill is the draw at full load, the tick
 * what Rig would want, the track's end the supply. A draw past the supply runs on past the track's end, in amber.
 */
function PowerBar({ draw, want, supply }: { draw: number; want: number; supply: number }) {
  const scale = Math.max(supply, want, draw);
  const at = (n: number) => `${(n / scale) * 100}%`;
  return (
    <div className={`shop-power${draw > supply ? " over" : ""}`} aria-hidden="true" style={{ "--supply": at(supply), "--draw": at(draw), "--want": at(want) } as CSSProperties}>
      <i className="shop-power-draw" />
      <i className="shop-power-want" />
    </div>
  );
}

function ListView({ items, own, facts, store, demo, from }: { items: ShopItem[]; own: OwnPart[]; facts: HardwareFacts; store: Store; demo: boolean; from?: string }) {
  const [clearing, setClearing] = useState(false);
  const { ask } = useActions();
  const psuW = store.prefs.psuW;
  if (!items.length && !own.length) {
    return (
      <section aria-labelledby="shop-list-h">
        <div className="shop-cat-head"><h2 id="shop-list-h">Your list</h2><p className="muted">Add parts from any kind on the left. Rig checks that they fit and that the power supply can carry them.</p></div>
      </section>
    );
  }
  const total = sum(items, own);
  const unpriced = own.filter((o) => o.price == null).length + items.filter((i) => priceOf(i) == null).length;
  const count = items.length + own.length;
  // Power with every processor and graphics card on the list in place, and any power supply on it.
  const gpu = items.find((i) => i.category === "gpu");
  const cpu = items.find((i) => i.category === "cpu");
  const draw = facts.draw.total - (gpu ? facts.draw.gpu - (gpu.watts ?? 0) : 0) - (cpu ? facts.draw.cpu - (cpu.watts ?? 0) : 0);
  const newPsu = items.find((i) => i.category === "psu")?.is.psuW;
  const supply = newPsu ?? supplyWatts(facts, psuW);
  const want = psuFor(draw);
  const power = supply == null ? `About ${draw} W at full load. Tell Rig your power supply's wattage under Power supply to check it.`
    : supply >= want ? `About ${draw} W at full load, well within ${newPsu ? "the new" : "your"} ${supply} W supply. Rig would want ${want} W.`
    : supply >= draw ? `About ${draw} W at full load. ${newPsu ? "The new" : "Your"} ${supply} W supply is tight; Rig would want ${want} W.`
    : `About ${draw} W at full load, more than ${newPsu ? "the new" : "your"} ${supply} W supply gives. Rig would want ${want} W.`;
  const text = [...items.map((i) => (priceOf(i) == null ? i.name : `${i.name} (${money(priceOf(i)!)})`)), ...own.map((o) => o.price ? `${o.name} (${money(o.price)})` : o.name)].join(", ");
  return (
    <section aria-labelledby="shop-list-h">
      <div className="shop-cat-head">
        <h2 id="shop-list-h">Your list</h2>
        <p className="muted">{count} {count === 1 ? "part" : "parts"} for {facts.name}.</p>
      </div>
      {demo && items.some((i) => !i.retail) && <DemoNote from={from} />}
      <ul className="shop-list shop-mylist" aria-label="Your list">
        {items.map((i) => {
          const fit = fitOf(i, facts, psuW);
          // The grey line reads as the parts' rows do: how it fits, then what it adds. Why it fits is in its row there.
          const gain = fit.verdict === "no" ? null : gainOf(i, facts);
          return (
            <li key={i.id} className="shop-item">
              <div className="shop-row">
                <span className="shop-row-main is-static">
                  <PartPhoto cat={i.category} image={photoOf(i)} />
                  <span className="shop-name"><b>{i.name}</b><span className="shop-meta"><FitWord fit={fit} /><span className="muted">{gain ?? i.spec}</span></span></span>
                  <span className="shop-price">{priceOf(i) != null && <b className="num">{money(priceOf(i)!)}</b>}{i.retail && <span className="faint">{i.retail.shop}</span>}</span>
                </span>
                <button type="button" className="btn ghost sm" onClick={() => store.toggle(i.id)} aria-label={`Remove ${i.name}`}>Remove</button>
              </div>
            </li>
          );
        })}
        {own.map((o) => (
          <li key={o.id} className="shop-item">
            <div className="shop-row">
              <span className="shop-row-main is-static">
                <PartPhoto cat={o.category} />
                <span className="shop-name"><b>{o.name}</b><span className="shop-meta"><span className="shop-fitw unk">Not checked</span><span className="muted">Rig doesn't list this {shopCategories.find((c) => c.key === o.category)?.label.toLowerCase()}, so it hasn't checked it.</span></span></span>
                <span className="shop-price">{o.price != null ? <><b className="num">{money(o.price)}</b><span className="faint">your price</span></> : <span className="faint">No price</span>}</span>
              </span>
              <button type="button" className="btn ghost sm" onClick={() => store.removeOwn(o.id)} aria-label={`Remove ${o.name}`}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
      {from && items.some((i) => i.retail) && <SourceNote from={from} />}
      <div className="shop-sum">
        {total > 0 && <div className="shop-total"><span className="label">Total{demo && items.some((i) => !i.retail) ? " (with demo prices)" : ""}{unpriced ? `, without ${unpriced} ${unpriced === 1 ? "part" : "parts"} with no price` : ""}</span><b className="num">{money(total)}</b></div>}
        {supply != null && <PowerBar draw={draw} want={want} supply={supply} />}
        <p className={supply != null && supply < want ? "shop-power-short" : "muted"}>{power}</p>
        <div className="shop-actions">
          <button type="button" className="btn primary sm" onClick={() => ask(`Check this upgrade list for ${facts.name}: ${text}. Will it all work together, and what order should I install it in?`, { fresh: true })}>Ask Rig to check this list</button>
          {clearing
            ? <><span className="muted">Remove all {items.length + own.length} parts{own.length ? ", including the ones you added" : ""}?</span><button type="button" className="btn ghost sm" onClick={() => setClearing(false)} autoFocus>Keep them</button><button type="button" className="btn sm" onClick={() => { setClearing(false); store.clear(); }}>Clear list</button></>
            : <button type="button" className="btn ghost sm" onClick={() => setClearing(true)}>Clear list…</button>}
        </div>
      </div>
    </section>
  );
}
