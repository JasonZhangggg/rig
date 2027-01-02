// Memory: one slow read as it runs now, over the same read at what's being tried.
import { useLayoutEffect, useRef } from "react";
import { gbps, inWords, memoryAt, tick, timingsAt, waitNs, type MemoryAt, type MemoryTool as Tool } from "@rig/core";
import { reducedMotion } from "../../appearance";
import { firstData, OneRead } from "../memory/OneRead";
import { Choice, type Fig } from "./draw";

export function MemoryTool({ tool, at, onMove }: { tool: Tool; at: MemoryAt; onMove: (at: MemoryAt) => void }) {
  const box = useRef<HTMLDivElement>(null), was = useRef<Map<string, number>>(new Map());
  const t = timingsAt(tool, at), now = tool.now, steps = Math.max(...tool.speeds.map((s) => s.steps.length));
  // The blocks go to their new places instead of jumping there: a tick is a few pixels, and easy to miss.
  useLayoutEffect(() => {
    const row = box.current?.querySelectorAll<HTMLElement>(".read-row")[1];
    if (!row) return;
    const last = was.current, next = new Map<string, number>();
    row.querySelectorAll<HTMLElement>(".read-step").forEach((el, i) => {
      const x = el.offsetLeft, from = last.get(String(i));
      next.set(String(i), x);
      if (from !== undefined && from !== x && !reducedMotion() && typeof el.animate === "function") el.animate([{ transform: `translateX(${from - x}px)` }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
    });
    was.current = next;
  }, [at.mts, at.step]);
  const first = firstData(t, "miss"), before = firstData(now, "miss"), d = first - before, alike = t.mts === now.mts && inWords(t) === inWords(now);
  return (
    <>
      <div className="tu-top">
        <Choice label="Memory speed" says="Speed" picks={tool.speeds.map((s) => ({ id: s.mts, text: String(s.mts) }))} at={at.mts} onPick={(mts) => onMove(memoryAt(tool, mts, at.step))} />
        {steps > 1 && <Choice label="Steps tighter" says="Steps tighter" picks={Array.from({ length: steps }, (_, i) => ({ id: i, text: String(i), ...(memoryAt(tool, at.mts, i).step === i ? {} : { off: "Not at this speed" }) }))} at={at.step} onPick={(step) => onMove(memoryAt(tool, at.mts, step))} />}
      </div>
      <div ref={box} className="tu-read">
        <OneRead kind="miss" rows={[{ label: `Current, ${now.name}`, timings: now }, { label: `Try, DDR${t.ddr}-${t.mts} ${inWords(t)}`, timings: t }]} />
        <p className="tu-sooner" data-none={Math.abs(d) < 0.05 || undefined}>{alike ? "No difference" : `${Math.abs(d).toFixed(1)} ns ${d < 0 ? "sooner" : "later"}`}</p>
      </div>
    </>
  );
}

export function memoryFigs(tool: Tool, at: MemoryAt): Fig[] {
  const t = timingsAt(tool, at), now = tool.now, bits = tool.bits;
  const ns = (what: string, a: number, b: number): Fig => ({ name: what, value: a.toFixed(1), unit: "ns", note: `was ${b.toFixed(1)}` });
  return [
    ns("First data", firstData(t, "miss"), firstData(now, "miss")), ns("CAS wait", waitNs(t), waitNs(now)),
    bits ? { name: "Most it moves", value: gbps(t.mts, bits).toFixed(1), unit: "GB/s", note: `was ${gbps(now.mts, bits).toFixed(1)}` } : { name: "One tick", value: tick(t.mts).toFixed(2), unit: "ns", note: `was ${tick(now.mts).toFixed(2)}` },
  ];
}
