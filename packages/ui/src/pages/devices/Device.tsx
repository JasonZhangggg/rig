// One device's side sheet on the Devices tab: what's wrong with it and what to do, then Restart, Reinstall and, for a
// paired Bluetooth device, Forget, each on Rig's usual card (packages/core/src/deviceActions.ts).

import { bluetoothAddress, DEVICE_ACTION_WORDS, deviceActionCommand, deviceActions, findingAction, FORGET_WORDS, problemWhy, type Device, type DeviceAction, type DeviceFinding } from "@rig/core";
import { CheckAgain } from "../../reads";
import { Acts, useCan, type Act } from "./parts";

const OWN: Record<DeviceAction | "forget", string> = {
  restart: "To do it yourself: right-click Start, open Device Manager, right-click the device, choose Disable device, then Enable device.",
  reinstall: "To do it yourself: right-click Start, open Device Manager, right-click the device, choose Uninstall device, then Action and Scan for hardware changes.",
  forget: "To do it yourself: open Settings, Bluetooth & devices, Devices, open the ⋯ menu beside the device and choose Remove device.",
};
const SAYS: Record<DeviceAction, [name: string, says: string, button: string]> = {
  restart: ["Restart it", "Turns it off and on again. It's gone for a few seconds.", "Restart…"],
  reinstall: ["Reinstall it", "Windows removes it and sets it up fresh. Its settings start over.", "Reinstall…"],
};

/** Restart and Reinstall for a device Windows knows by `id`. `main` is the one that usually fixes what's wrong with it. */
export function deviceActs(actions: DeviceAction[], id: string, name: string, why: string, main?: DeviceAction | null): Act[] {
  return actions.flatMap((a) => {
    const cmd = deviceActionCommand(a, id, name);
    if (typeof cmd === "string") return [];
    const [does, says, button] = SAYS[a];
    return [{ key: a, name: does, says, button, main: a === main, step: { kind: "command", cmd } as const, title: DEVICE_ACTION_WORDS[a].done(name), why, own: OWN[a], rigBuilt: DEVICE_ACTION_WORDS[a].title(name) }];
  });
}

export function DeviceBody({ d, found, start, read }: { d: Device; /** What Rig found about it. */ found: DeviceFinding[]; start?: string | null; read: Parameters<typeof CheckAgain>[0]["read"] }) {
  const can = useCan();
  const address = d.kind === "bluetooth" ? bluetoothAddress(d.id) : null;
  const acts = !can ? [] : deviceActs(deviceActions(d), d.id, d.name, problemWhy(d), findingAction(d));
  if (can && address) {
    acts.push({
      key: "forget", name: "Forget it", says: "Unpairs it. You pair it again from Windows' Bluetooth page.", button: "Forget…",
      step: { kind: "native", op: { name: "bluetoothForget", address } }, title: FORGET_WORDS.title(d.name).replace(/^Forget/, "Forgot"), why: `You chose to forget ${d.name} on the Devices tab.`, own: OWN.forget,
    });
  }
  return (
    <div className="dv-sheet">
      {found.map((f) => (
        <div key={f.id} className="dv-about">
          {f.what !== "problem" && <p>{f.next}</p>}
          <p className="muted">{f.steps}</p>
          {f.what === "slowPort" && <p className="muted">Moved it? <CheckAgain read={read} /></p>}
        </div>
      ))}
      <Acts label={`What you can do with ${d.name}`} acts={acts} start={start} />
      {d.kind === "monitor" && d.hdr === "off" && <p className="muted">HDR is off. To turn it on, open Settings, System, Display, pick {d.name}, and turn on Use HDR. Leave it off if the desktop looks washed out with it.</p>}
      {!acts.length && !found.length && d.kind !== "monitor" && <p className="muted">There's nothing to do here{can ? "" : ". Restarting and reinstalling work from the Rig app on the PC itself"}.</p>}
    </div>
  );
}
