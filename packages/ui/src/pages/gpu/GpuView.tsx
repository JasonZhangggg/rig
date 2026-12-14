import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { plugPinout, type CardUse, type GpuPorts, type OutputUse } from "@rig/core";
import type { GpuHover, GpuScene } from "../../gpuScene";
import { statusOf } from "../../appearance";
import { useAppearance } from "../../state";
import { gpuStage, useCard } from "./gpuStage";

/** What the pointer is over on the card, in a line or two: the output or plug, what's on it, and the pin when it's on one. */
export function describePort(id: string, p: GpuPorts, use: CardUse, pin?: number) {
  const out = p.outputs.find((o) => o.id === id);
  if (out) {
    const g = use.groups.find((x) => x.kind === out.kind);
    const u = g?.outputs.find((o) => o.id === id);
    const on = u?.screen ? g?.screens.find((s) => s.name === u.screen) : undefined;
    const size = on ? `${on.width} × ${on.height} at ${on.hz} Hz${on.fix ? `. It can run at ${on.maxHz} Hz` : ""}` : undefined;
    return { title: out.label, code: out.version ?? "", state: u?.state, lines: [outputLine(u, g?.screens.map((s) => s.name) ?? [], g?.outputs.length ?? 1), ...(size ? [size] : [])] };
  }
  const plug = p.power.find((x) => x.id === id);
  if (!plug) return null;
  const po = plugPinout(plug.kind);
  const pins = [...po.rows.flat(), ...(po.sense ?? [])];
  const at = pin !== undefined ? pins[pin] : undefined;
  return {
    title: plug.label, code: plug.kind === "16-pin" ? "12V-2x6" : plug.kind === "12-pin" ? "12-pin" : "PCIe", state: undefined,
    lines: ["From the power supply. The card won't start without it."],
    pin: at ? (at.number ? `Pin ${at.number}: ${at.name}` : at.name === "Power" ? "Power pin (+12V or ground)" : `${at.name} pin`) : undefined,
  };
}

function outputLine(u: OutputUse | undefined, screens: string[], of: number) {
  if (!u) return "";
  const names = screens.join(" and ");
  if (u.state === "used") return u.screen ? `${u.screen} is on it` : of > 1 ? `In use. ${names} ${screens.length === 1 ? "is" : "are"} on these, and Windows doesn't say which is where.` : "In use";
  if (u.state === "some") return `${names} ${screens.length === 1 ? "is on one" : `are on ${screens.length}`} of these ${of}. Windows doesn't say which.`;
  if (u.state === "free") return "Free";
  return "Windows didn't say which plug each screen uses";
}

/**
 * The graphics card close up, in place of the 3D PC while the card is open: drag to turn, right-drag to move,
 * scroll to zoom, as in the 3D PC. Pointing at an output says what's on it; clicking zooms in, with a pin map on a
 * power plug. With intro, it opens zooming in from further out.
 */
export function GpuView({ intro = false }: { intro?: boolean }) {
  const c = useCard();
  const host = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const at = useRef({ x: 0, y: 0 });
  const [tip, setTip] = useState<{ id: string; pin?: number } | null>(null);
  const [no3d, setNo3d] = useState(false);
  const look = useAppearance();
  const accent = useMemo(() => statusOf(look).good.solid, [look]);
  const sceneRef = useRef<GpuScene | null>(null);
  const introRef = useRef(intro);
  const marks = useMemo(() => {
    const m: Record<string, "used" | "free" | "some"> = {};
    for (const g of c?.use.groups ?? []) for (const o of g.outputs) if (o.state !== "unknown") m[o.id] = o.state;
    return m;
  }, [c]);
  const marksRef = useRef(marks);
  marksRef.current = marks;
  useEffect(() => { sceneRef.current?.setUsage(marks); }, [marks]);

  const shape = c?.shape;
  useEffect(() => {
    if (!shape) return;
    let s: GpuScene | null = null, gone = false;
    // The card's code comes on its own, after the page: the page's words don't wait for it. The card fades itself in
    // once its shaders are ready (gpuScene.ts).
    void import("../../gpuScene").then(({ createGpuScene }) => {
      const el = host.current;
      if (gone || !el) return;
      let made: GpuScene;
      try {
        // A card Rig doesn't know is drawn without outputs or plugs, rather than with a guess at them.
        made = createGpuScene(el, shape, shape.ports ?? { outputs: [], power: [], from: "", exact: false }, {
          accent,
          intro: introRef.current,
          onHover: (h: GpuHover | null) => {
            gpuStage.pointed(h?.id ?? null);
            if (!h) { setTip(null); return; }
            at.current = { x: h.x, y: h.y };
            placeTip();
            setTip((t) => (t && t.id === h.id && t.pin === h.pin ? t : { id: h.id, pin: h.pin }));
          },
        });
      } catch {
        setNo3d(true);
        return;
      }
      introRef.current = false;
      made.setUsage(marksRef.current);
      s = sceneRef.current = made;
      gpuStage.attach(made);
    }, () => { if (!gone) setNo3d(true); });
    return () => {
      gone = true;
      if (!s) return;
      sceneRef.current = null; gpuStage.attach(null); gpuStage.pointed(null); s.dispose();
    };
  }, [shape, accent]);

  function placeTip() {
    const el = tipRef.current, box = host.current;
    if (!el || !box) return;
    const card = box.querySelector<HTMLElement>(".pinout:not([hidden])");
    const right = card && card.offsetTop < at.current.y + el.offsetHeight + 16 ? card.offsetLeft - 8 : box.clientWidth - 8;
    const x = at.current.x + 14 + el.offsetWidth > right ? at.current.x - 14 - el.offsetWidth : at.current.x + 14;
    const y = Math.min(at.current.y + 16, box.clientHeight - el.offsetHeight - 8);
    el.style.transform = `translate(${Math.round(Math.max(8, x))}px, ${Math.round(y)}px)`;
  }
  useLayoutEffect(placeTip, [tip]);

  if (!c) return null;
  const d = tip && shape?.ports ? describePort(tip.id, shape.ports, c.use, tip.pin) : null;
  const some = Object.values(marks).includes("some");
  return (
    <div className="board-stage gpu-stage" ref={host} aria-label={`${shape!.model}, close up`} role="img">
      {d && (
        <div className={`board-tip${d.state ? ` is-${d.state}` : ""}`} ref={tipRef} aria-hidden="true">
          <b>{d.title}{d.code && <small>{d.code}</small>}</b>
          {d.lines.map((l) => <span key={l}>{l}</span>)}
          {d.pin && <span className="board-tip-pin">{d.pin}</span>}
        </div>
      )}
      <div className="board-top">
        {no3d ? <p className="board-hint">This screen can't draw the card in 3D.</p> : <>
          <p className="board-hint">Drag to turn, right-drag to move, Ctrl + scroll to zoom</p>
          {Object.keys(marks).length > 0 && <p className="board-key" aria-hidden="true"><span><i className="is-used" />In use</span><span><i className="is-free" />Free</span>{some && <span><i className="is-some" />One of these is in use</span>}</p>}
        </>}
      </div>
    </div>
  );
}
