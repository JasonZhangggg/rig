// What Performance draws of a part, on its own: its sensors in a table, and its temperature on a ribbon. My PC has neither,
// so what they must get right is tested here, with no page around them.
import { render } from "@testing-library/react";
import type { DemoClient } from "@rig/core/demo";
import { SensorTable } from "../src/components/sheet";
import { useSensorRows } from "../src/pages/sensorRows";
import { rangePart, TempRange } from "../src/pages/TempRange";
import { AppProvider, useApp } from "../src/state";
import type { Part } from "@rig/core";

const Rows = ({ id, part }: { id: string; part: Part }) => <SensorTable id={id} rows={useSensorRows(id, part)} />;
function Of({ id }: { id: string }) {
  const { pc } = useApp(), part = pc.parts?.[id], ribbon = rangePart(id);
  return <main id="main">{part?.temp !== undefined && part.limit && ribbon && <TempRange part={{ ...part, temp: part.temp, limit: part.limit }} id={ribbon} />}{part && <Rows id={id} part={part} />}</main>;
}
export const readingsOf = (id: string, client: DemoClient) => render(<AppProvider client={client} fallback={() => null}><Of id={id} /></AppProvider>);
