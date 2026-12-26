// A part's own readings, as Performance shows them: its sensors in a table, and its temperature on a ribbon.
import { render } from "@testing-library/react";
import type { DemoClient } from "@rig/core/demo";

export async function readingsOf(id: string, client: DemoClient) {
  const { RigApp } = await import("../src/App");
  location.hash = `performance/${id}`;
  return render(<RigApp client={client} />);
}
