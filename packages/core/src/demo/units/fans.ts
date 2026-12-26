// What runs the demo PCs' fans, as the helper answers it, matching their boards (motherboard.ts) and the demo's readings.
import type { FactValue, NoValue, UnitFacts } from "../../sheet";
import { demoUnit, type DemoPc } from "./fill";

const no = (say: string): NoValue => ({ why: "unsupported", say });
const list = (rows: [string, string, "Yes" | "No"][]): FactValue => ({ cols: ["Fan", "Read by", "Power shown"], rows });
const tower = (chip: string, headers: number, card: string) =>
  demoUnit("fans", "fans", "Fans", { chip, headers, list: list([...Array.from({ length: headers }, (_, i): [string, string, "Yes"] => [`Fan #${i + 1}`, chip, "Yes"]), ["GPU Fan 1", card, "Yes"], ["GPU Fan 2", card, "Yes"]]) }, [[no("None that Rig knows how to read"), "cooler"]]);
const laptop = () => demoUnit("fans", "fans", "Fans", { cooler: "Laptop fans", list: list([["Fan #1", "Laptop fans", "No"], ["Fan #2", "Laptop fans", "No"]]) }, [[no("This PC's board doesn't let programs read its fans. Most laptops don't"), "chip headers"]]);

export const fansUnits = (pc: DemoPc): UnitFacts[] =>
  [pc === "atlas" ? tower("Nuvoton NCT6687D", 4, "NVIDIA GeForce RTX 4070 SUPER") : pc === "forge" ? tower("Nuvoton NCT6797D", 4, "NVIDIA GeForce GTX 1080") : laptop()];
