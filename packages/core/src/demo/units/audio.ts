// The demo PCs' speakers and microphones as the helper answers it, by the same endpoint ids as the demo's devices
// (devices.ts). Every figure is made up.
import type { FactTable, FactValue, NoValue, UnitFacts } from "../../sheet";
import { demoUnit, type DemoPc, type Without } from "./fill";

const no = (say: string): NoValue => ({ why: "unsupported", say });
const NO_JACK = no("It has no jack of its own, or its driver doesn't describe it");
const ep = (flow: 0 | 1, n: string) => `{0.0.${flow}.00000000}.{${n.padStart(8, "0")}-0000-4000-8000-00000000000${flow}}`;
const rates = (list: string[], bits: string): FactTable => ({ cols: ["Sample rate", "Bit depths"], rows: list.map((r) => [`${r} kHz`, bits]) });

function end(flow: 0 | 1, n: string, name: string, used: string, have: Record<string, FactValue>, without: Without[] = []): UnitFacts {
  const { main: _, ...u } = demoUnit("audio", ep(flow, n), name, { name, used, bits: "24-bit", rate: "48 kHz", channels: "Stereo", mix: "32-bit floating point, 48 kHz", exclusive: "Yes", latency: "3 ms", effects: "On", ...have },
    [[no("Its driver doesn't say"), "jackKind"], [no("Only 3.5 mm jacks have one"), "jackColor"], ...without]);
  return { ...u, ...(flow === 0 && used === "Everything" ? { main: true } : {}), kind: flow ? "input" : "output" };
}
const realtekUsb = { adapter: "Realtek USB Audio", maker: "Realtek", ids: "USB 0BDA:4014", controller: "USB Composite Device", driverVersion: "6.3.9600.2355", driverDate: "2025-09-10", driverMaker: "Realtek" };
const usbSound: Without = [no("USB sound devices don't say which chip is inside"), "codec"];
const NO_CHIP: Without = [no("It has none this PC can see"), "codec"];

const units: Record<DemoPc, () => UnitFacts[]> = {
  atlas: () => [
    end(0, "a1", "Speakers (Realtek USB Audio)", "Everything", { ...realtekUsb, kind: "Speakers", formats: rates(["44.1", "48", "96", "192"], "16-bit, 24-bit, 32-bit"), jack: "Back", jackKind: "3.5 mm jack", jackColor: "Green", plugged: true }, [usbSound]),
    end(0, "a2", "Headphones (WH-1000XM5)", "Only apps that pick it", { kind: "Headphones", bits: "16-bit", latency: "10 ms", adapter: "WH-1000XM5 Stereo", maker: "Microsoft", controller: "Microsoft Bluetooth A2dp Source", driverVersion: "10.0.26100.1882", driverMaker: "Microsoft", exclusive: "Yes", formats: rates(["44.1", "48"], "16-bit") }, [NO_CHIP, [NO_JACK, "jack jackKind jackColor plugged"], [no("Windows doesn't say"), "ids driverDate"]]),
    end(1, "a3", "Microphone (Shure MV7+)", "Everything", { kind: "Microphone", channels: "Mono", adapter: "Shure MV7+", maker: "(Generic USB Audio)", ids: "USB 14ED:1019", controller: "USB Composite Device", driverVersion: "10.0.26100.2605", driverDate: "2024-12-06", driverMaker: "Microsoft", formats: rates(["44.1", "48"], "16-bit, 24-bit") }, [usbSound, [NO_JACK, "jack jackKind jackColor plugged"]]),
    end(1, "a4", "Headset (WH-1000XM5 Hands-Free)", "Only apps that pick it", { kind: "Headset", bits: "16-bit", rate: "16 kHz", channels: "Mono", mix: "32-bit floating point, 16 kHz", adapter: "WH-1000XM5 Hands-Free AG Audio", maker: "Microsoft", controller: "WH-1000XM5 Hands-Free AG", driverVersion: "10.0.26100.1882", driverMaker: "Microsoft", exclusive: "Its driver takes none of the usual formats that way" }, [NO_CHIP, [NO_JACK, "jack jackKind jackColor plugged"], [no("Windows doesn't say"), "ids driverDate"], [no("Its driver takes none of the usual ones on their own"), "formats"]]),
  ],
  pebble: () => [
    end(0, "b1", "Speakers (Realtek(R) Audio)", "Everything", { kind: "Speakers", adapter: "Realtek(R) Audio", codec: "Realtek ALC294", maker: "Realtek", ids: "10EC:0294", controller: "Intel(R) Smart Sound Technology BUS", driverVersion: "6.0.9688.1", driverDate: "2024-05-28", driverMaker: "Realtek", formats: rates(["48"], "16-bit, 24-bit"), jack: "Built in", plugged: true }),
    end(1, "b2", "Microphone Array (Intel Smart Sound)", "Everything", { kind: "Microphone", adapter: "Intel Smart Sound Technology for Digital Microphones", maker: "Intel(R) Corporation", ids: "8086:AE20", controller: "Intel(R) Smart Sound Technology BUS", driverVersion: "20.41.0.12267", driverDate: "2024-07-03", driverMaker: "Intel(R) Corporation", channels: "4 channels", formats: rates(["48"], "16-bit, 24-bit"), jack: "Built in", plugged: true }, [NO_CHIP]),
  ],
  comet: () => [
    end(0, "c1", "Speakers (Realtek(R) Audio)", "Everything", { kind: "Speakers", adapter: "Realtek(R) Audio", codec: "Realtek ALC285", maker: "Realtek", ids: "10EC:0285", controller: "High Definition Audio Controller", driverVersion: "6.0.9700.1", driverDate: "2024-06-18", driverMaker: "Realtek", formats: rates(["44.1", "48", "96"], "16-bit, 24-bit"), jack: "Built in", plugged: true }),
  ],
  forge: () => [
    end(0, "d1", "Speakers (Realtek(R) Audio)", "Everything", { kind: "Speakers", adapter: "Realtek(R) Audio", codec: "Realtek ALC892", maker: "Realtek", ids: "10EC:0892", controller: "High Definition Audio Controller", driverVersion: "6.0.9205.1", driverDate: "2021-08-17", driverMaker: "Realtek", formats: rates(["44.1", "48", "96", "192"], "16-bit, 24-bit"), jack: "Back", jackKind: "3.5 mm jack", jackColor: "Green", plugged: true }),
  ],
};
export const audioUnits = (pc: DemoPc): UnitFacts[] => units[pc]();
