// The Simple page of the processor, the graphics card and the memory: one large chart, the figures people look at most over
// it, and a few facts under it. Everything else is on Full, one press away. Storage's is in drives/SimpleDrives.tsx.
import { useMemo, type ComponentType } from "react";
import type { SheetProps } from "../../components/sheet";
import { SheetCtx, unitSheet, type SheetPage } from "../../components/sheet/context";
import { useApp } from "../../state";
import { CpuSimple } from "./CpuSimple";
import { GpuSimple } from "./GpuSimple";
import { MemorySimple } from "./MemorySimple";

const PAGES: Record<string, ComponentType<SheetProps>> = { cpu: CpuSimple, gpu: GpuSimple, ram: MemorySimple };

export function SimplePage(props: SheetProps) {
  const { pc } = useApp(), Page = PAGES[props.id];
  const { unit } = props, coming = !!pc.unitsReading;
  // Nothing on it opens a sheet of facts: those are Full's.
  const page = useMemo<SheetPage>(() => ({ ...unitSheet(unit, coming), readings: [], open: () => {}, openIn: () => {} }), [unit, coming]);
  return <SheetCtx.Provider value={page}><div className="sp" data-view="simple"><Page {...props} /></div></SheetCtx.Provider>;
}
