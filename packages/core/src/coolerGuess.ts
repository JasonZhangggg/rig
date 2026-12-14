// Liquid or air: Rig's guess at a desktop's processor cooler from what it already reads, for the 3D view to draw until
// the person picks one under Customize. Windows never names most coolers, so this only says liquid on evidence, and
// says what that evidence was; with none it keeps the typical air cooler.
import { coolerFromName, coolerSeen, type CoolerSeen } from "./build";
import type { Sensor } from "./telemetry";

export interface CoolerEvidence {
  /** The helper's sensors (a liquid cooler's own controller, the board's fan inputs and temperatures). */
  sensors?: readonly Pick<Sensor, "hw" | "hwName" | "type" | "name" | "value">[];
  /** Devices Windows lists (devices.ts), when Rig has read them: name and instance id ("USB\\VID_2433&PID_B200\\..."). */
  devices?: readonly { name: string; id?: string }[];
  /** Part names the person gave Rig, such as a cooler's model typed in for its manual. */
  names?: readonly string[];
}

// A USB controller that only liquid coolers carry, by the name Windows or the maker's driver gives it: the cooler's own
// name (coolerFromName), or the pump controllers that come in liquid coolers' boxes. Corsair's Commander Core comes with
// its liquid coolers; the Commander Core XT and Commander Pro are fan hubs sold alone, so they're left out.
const pumpControllers = /\bcommander core\b(?! xt)|\basetek\b|\bd5 ?next\b|\bhydro series\b/i;
// USB makers whose every product is a liquid cooler's controller: Asetek, which makes the pumps in many makers' coolers.
// NZXT, Corsair, Lian Li, Deepcool and Arctic also sell keyboards, mice and fan hubs on the same vendor id, so they go by name.
const liquidVendors = new Set(["2433"]);

/** A pump on a board's fan input, by the name LibreHardwareMonitor gives it ("AIO Pump", "Pump Fan", "W_PUMP+", "Water Pump"). */
const pumpInput = /\bpump\b|\bw_?pump|\bpump_?fan|\baio\b/i;
/** A board's coolant sensors ("Water In", "Water Out", "Coolant", "Water Flow"), which read only with a loop wired to them. */
const coolantInput = /\bwater\b|\bcoolant\b|\bliquid\b/i;
/** A coolant temperature a loop could have, in °C: an empty sensor input reads nothing, 0 or a fixed nonsense figure. */
const coolantTemp = (v: number) => v >= 10 && v <= 70;
/** Below this a fan input's reading is noise, not something turning. */
const TURNING_RPM = 100;

const vendorOf = (id = "") => /VID[_&](?:02)?([0-9A-F]{4})(?![0-9A-F])/i.exec(id)?.[1]?.toUpperCase();

/**
 * Liquid or air, and why. In order, the first that holds:
 * 1. A liquid cooler's own controller that reports a pump or coolant, or names a liquid cooler (coolerSeen).
 * 2. A part name the person gave that names a liquid or an air cooler.
 * 3. A USB device that is a liquid cooler's controller, by its name or by a maker that only makes those.
 * 4. A coolant temperature or flow the board reads (only a loop wired to its sensor gives one).
 * 5. Something turning on a board input named for a pump.
 * Otherwise nothing is returned and the view keeps its typical air cooler.
 *
 * The pump input is the weakest: a board's PUMP_FAN or AIO_PUMP header runs a fan just as well, and some people plug one
 * in there. It still counts, since that header is meant for a pump and most people use it for one, but only while it
 * reads a speed now: a pump runs whenever the PC is on, so an input at 0 (empty, or a fan stopped at rest) isn't one.
 * Its reason says "something is plugged into" the header rather than "a pump", so the screen claims no more than that.
 */
export function guessCooler(e: CoolerEvidence): CoolerSeen | undefined {
  const sensors = e.sensors ?? [];
  const own = coolerSeen(sensors);
  if (own?.liquid) return { ...own, because: own.name ? `it reports itself as ${own.name}` : "its controller reports a pump" };
  const ownShape = own?.name ? coolerFromName(own.name) : undefined;
  if (own && ownShape) return { ...own, because: `it reports itself as ${own.name}` };

  for (const n of e.names ?? []) {
    const shape = coolerFromName(n);
    if (shape) return { name: n.trim(), ...(shape.kind === "aio" ? { liquid: true } : {}), because: `you named it ${n.trim()}` };
  }

  for (const d of e.devices ?? []) {
    const name = d.name.trim();
    const shape = coolerFromName(name);
    if (shape?.kind === "aio") return { name, liquid: true, because: `${name} is plugged in by USB` };
    if (pumpControllers.test(name) || liquidVendors.has(vendorOf(d.id) ?? "")) return { liquid: true, because: `a liquid cooler's controller is plugged in by USB (${name})` };
  }

  const board = sensors.filter((s) => s.hw === "board");
  const coolant = board.find((s) => coolantInput.test(s.name) && !pumpInput.test(s.name) && s.value != null
    && (s.type === "temperature" ? coolantTemp(s.value) : /\bflow\b/i.test(s.name) && s.value > 0));
  if (coolant) return { liquid: true, because: `the board reads a water sensor (${coolant.name})` };

  const pump = board.find((s) => s.type === "fan" && pumpInput.test(s.name) && (s.value ?? 0) >= TURNING_RPM);
  if (pump) return { liquid: true, because: `something is plugged into the board's pump header (${pump.name})` };

  // A controller that says nothing of the kind (a fan hub) is still worth keeping by name, as coolerSeen did.
  return own;
}
