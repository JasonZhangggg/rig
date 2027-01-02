// A part's own readings, as Performance shows them: its figures, its chart and its sensors.
import { render } from "@testing-library/react";
import type { DemoClient } from "@rig/core/demo";

export async function readingsOf(id: string, client: DemoClient) {
  const { RigApp } = await import("../src/App");
  location.hash = `performance/${id}`;
  return render(<RigApp client={client} />);
}
