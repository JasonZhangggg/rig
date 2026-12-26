// The motherboard's page: the board itself with what's in it (BoardViews.tsx), its fans, and under them everything the
// board says of itself in quiet rows. The long lists open in the side sheet.
import { isTable } from "@rig/core";
import { Cols, Doors, PartSheet, SheetCard, Stack, useFact, type SheetProps } from "../../components/sheet";
import { useWindowsName } from "../windows/WindowsSheet";
import { useSensorRows } from "../sensorRows";
import { BoardViews } from "./BoardViews";
import { FanRow } from "./FanRow";
import { useBoardNow } from "./useBoardNow";

export function BoardSheet(props: SheetProps) {
  const now = useBoardNow(props.unit), sensors = useSensorRows(props.id, props.part), windows = useWindowsName();
  return (
    <PartSheet {...props}>
      <BoardViews now={now} sensors={sensors} />
      <FanRow />
      <div className="bp-rows">
        <Cols>
          <SheetCard title="BIOS" of={["bios"]} words={{ "motherboard.biosMaker": { name: "Made by" } }} after={windows && <a className="bp-windows" href="#windows/about"><span>About this Windows</span><b>{windows}</b></a>} />
          <SheetCard title="Board" of={["board"]} words={{ "motherboard.maker": { name: "Maker" }, "motherboard.superIo": { name: "Sensor chip (Super I/O)" }, "motherboard.socket": { name: "Socket" } }} />
          <Stack>
            <SheetCard title="Slots" of={["slots"]} words={{ "motherboard.slots": { name: "Every slot" } }} />
            <SheetCard title="Built in" of={["onboard"]} />
          </Stack>
        </Cols>
      </div>
      <Everything />
    </PartSheet>
  );
}

/** The long lists, each with how many are in it. */
function Everything() {
  const count = (v: unknown, one: string, more: string) => (isTable(v) ? `${v.rows.length} ${v.rows.length === 1 ? one : more}` : undefined);
  return <Doors says={{ usb: count(useFact("motherboard.usbPorts").value, "port", "ports"), pci: count(useFact("motherboard.pci").value, "device", "devices") }} />;
}
