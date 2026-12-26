// The rest of Jason's PC: its network adapter, sound, power supply and fans on the MSI Z370-A PRO (MS-7B48). The chips are the
// board's; versions, addresses and settings are invented. And a Dell laptop's battery, by HWiNFO's own example, with one
// of a laptop that says almost nothing.
import type { NoValue, UnitFacts } from "../../../src";
import { networkUnits } from "../../../src/demo/units/network";
import { audioUnits } from "../../../src/demo/units/audio";
import { fansUnits } from "../../../src/demo/units/fans";
import { psuUnits } from "../../../src/demo/units/psu";
import { demoUnit } from "../../../src/demo/units/fill";

const no = (say: string): NoValue => ({ why: "unsupported", say });

// The demo's older PC is on the same board.
export const jasonNetwork = networkUnits("forge")[0], jasonSound = audioUnits("forge")[0], jasonFans = fansUnits("forge")[0], jasonPsu = psuUnits("forge")[0];

export const dellBattery: UnitFacts = demoUnit("battery", "battery0", "Battery", {
  full: "49.2 Wh", design: "57.0 Wh", cycles: 212, name: "DELL 0VG93N7", maker: "Simplo (SMP)", chemistry: "Lithium polymer", voltage: 11.4, made: "2023-05-02", serial: "1234", id: "1234SMPDELL 0VG93N7",
  low: "10% (4.9 Wh)", critical: "3% (1.5 Wh)", relative: "Watt-hours", reportEstimate: "4 h 5 min", reportNew: "4 h 44 min", history: { cols: ["Week from", "Held when full", "Charge cycles"], rows: [["2026-12-14", "49.2 Wh", 212], ["2026-12-07", "49.3 Wh", 210]] },
});
export const silentBattery: UnitFacts = demoUnit("battery", "battery0", "Battery", { full: "41.0 Wh", relative: "Watt-hours" }, [[no("This battery doesn't say"), "design name maker chemistry serial id low critical"], [no("This laptop doesn't count them for Windows"), "cycles"]]);
