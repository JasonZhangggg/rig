// The processor's clock is Windows' average since the last reading, as Task Manager has it, not a core's step of the moment.
import { describe, expect, it } from "vitest";
import { coresOf, cpuNow, sensorRows, type Reading } from "../src";

const r = (name: string, value: number, type: Reading["type"] = "clock", id = `/intelcpu/0/${type}/${name}`): Reading => ({ id, part: "cpu", type, name, value } as Reading);
const steps = [r("Core #1", 4300), r("Core #2", 800)], ran = [r("CPU Clock", 4272.4), r("Core #1 Clock", 4281.7), r("Core #2 Clock", 3990.2)];

describe("the processor's clock", () => {
  it("is the average Windows counts, between the steps", () => {
    expect(cpuNow(undefined, sensorRows("cpu", "Intel Core i7-9700", [...steps, ...ran]))).toMatchObject({ mhz: 4272.4, average: true });
    expect(coresOf([...steps, ...ran]).map((c) => c.clock?.value)).toEqual([4281.7, 3990.2]);
  });
  it("is the fastest core's step where Windows gives no count, and says it isn't an average", () => {
    expect(cpuNow(undefined, sensorRows("cpu", "Intel Core i7-9700", steps))).toMatchObject({ mhz: 4300, average: false });
    expect(coresOf(steps).map((c) => c.clock?.value)).toEqual([4300, 800]);
  });
});
