// The fans' Specs tab: the chip and hubs that run them, and which of them reads each fan. Their speeds are on Overview.
import { isTable } from "@rig/core";
import { DataTable, PartSheet, SheetCard, useFact, type SheetProps } from "../../components/sheet";

function Each() {
  const { value } = useFact("fans.list");
  return isTable(value) ? <div data-fact="fans.list"><DataTable table={value} label="Each fan" /></div> : null;
}

export function FansSheet(props: SheetProps) {
  return (
    <PartSheet {...props}>
      <div className="ps-grid">
        <div className="s4"><SheetCard title="What runs them" of={["fans.chip", "fans.headers", "fans.cooler"]} /></div>
        <div className="s8"><SheetCard title="Each fan" of={["fans.list"]} drawn={["fans.list"]}><Each /></SheetCard></div>
      </div>
    </PartSheet>
  );
}
