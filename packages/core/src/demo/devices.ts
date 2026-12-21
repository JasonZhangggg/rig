// The demo PCs' devices. Atlas, the tower: its LG runs at 60 of 165 Hz with HDR off, a Samsung T7 sits on a USB 2
// port, a controller stopped with code 43, and a Bluetooth headset reports its battery. Pebble, the laptop: HDR off on
// its OLED screen, a Bluetooth mouse nearly flat, and a dock's network adapter with no driver. Comet: nothing wrong, and
// its camera turned off in Device Manager on purpose. Screens come from the
// inventory, so a refresh rate the demo changed shows here too.

import type { Device, DevicesRead } from "../devices";
import type { Inventory } from "../telemetry";
import type { ScreenInfo } from "../screens";

const HDR_SCREENS = new Set(["LG 27GP850"]);

/** Each screen with its HDR as the demo's Screens set it, once they've been read, else as the PC came. */
function screens(inv: Inventory, oled: boolean, layout?: ScreenInfo[]): Device[] {
  return inv.displays.map((d) => {
    const own = layout?.find((s) => s.name === d.name);
    const hdr = own ? own.hdr : HDR_SCREENS.has(d.name) || (oled && d.connection === "internal") ? "off" as const : null;
    return { kind: "monitor", name: d.name, id: d.name, refreshHz: d.refreshHz, maxRefreshHz: d.maxRefreshHz, ...(hdr ? { hdr } : {}) };
  });
}

const atlas: Device[] = [
  { kind: "mouse", name: "Logitech G502 X LIGHTSPEED", id: "HID\\VID_046D&PID_C547&MI_01&COL01\\8&1B2C3D4E&0&0000" },
  { kind: "keyboard", name: "Keychron K8 Pro", id: "HID\\VID_3434&PID_0280&MI_00\\8&2A3B4C5D&0&0000" },
  { kind: "audio", name: "Speakers (Realtek USB Audio)", id: "SWD\\MMDEVAPI\\{0.0.0.00000000}.{A1B2C3D4-0001}" },
  { kind: "audio", name: "Headphones (WH-1000XM5)", id: "SWD\\MMDEVAPI\\{0.0.0.00000000}.{A1B2C3D4-0002}" },
  { kind: "audio", name: "Microphone (Shure MV7+)", id: "SWD\\MMDEVAPI\\{0.0.1.00000000}.{A1B2C3D4-0003}" },
  { kind: "controller", name: "8BitDo Ultimate 2C", id: "USB\\VID_2DC8&PID_310A\\6&3C4D5E6F&0&4", problem: 43 },
  { kind: "usb", name: "Samsung T7", id: "SCSI\\DISK&VEN_SAMSUNG&PROD_PSSD_T7\\7&1A2B3C4D&0&000000", usb: { now: 2, best: 3 } },
  { kind: "usb", name: "Logitech USB Receiver", id: "USB\\VID_046D&PID_C547\\5&2B3C4D5E&0&3" },
  { kind: "bluetooth", name: "WH-1000XM5", id: "BTHENUM\\DEV_A0B1C2D3E4F5\\7&2D3B5A8&0&BLUETOOTHDEVICE_A0B1C2D3E4F5", batteryPercent: 80 },
  { kind: "bluetooth", name: "Intel(R) Wireless Bluetooth(R)", id: "USB\\VID_8087&PID_0033\\5&3C4D5E6F&0&14" },
];

const pebble: Device[] = [
  { kind: "mouse", name: "ASUS Precision Touchpad", id: "HID\\ASUE140A&COL01\\5&1A2B3C4D&0&0000" },
  { kind: "keyboard", name: "Standard PS/2 Keyboard", id: "ACPI\\ASUS2001\\4&1F2E3D4C&0" },
  { kind: "audio", name: "Speakers (Realtek(R) Audio)", id: "SWD\\MMDEVAPI\\{0.0.0.00000000}.{B1C2D3E4-0001}" },
  { kind: "audio", name: "Microphone Array (Intel Smart Sound)", id: "SWD\\MMDEVAPI\\{0.0.1.00000000}.{B1C2D3E4-0002}" },
  { kind: "usb", name: "Realtek USB GbE Family Controller", id: "USB\\VID_0BDA&PID_8153\\000001000000", problem: 28 },
  { kind: "bluetooth", name: "MX Master 3S", id: "BTHLE\\DEV_D4E5F6A7B8C9\\7&3E4F5A6B&0&D4E5F6A7B8C9", batteryPercent: 15 },
  { kind: "bluetooth", name: "Intel(R) Wireless Bluetooth(R)", id: "USB\\VID_8087&PID_0036\\5&4D5E6F7A&0&10" },
];

const comet: Device[] = [
  { kind: "mouse", name: "ASUS Precision Touchpad", id: "HID\\ASUF1416&COL01\\5&2B3C4D5E&0&0000" },
  { kind: "keyboard", name: "Standard PS/2 Keyboard", id: "ACPI\\ASUS2002\\4&2E3D4C5B&0" },
  { kind: "audio", name: "Speakers (Realtek(R) Audio)", id: "SWD\\MMDEVAPI\\{0.0.0.00000000}.{C1D2E3F4-0001}" },
  { kind: "controller", name: "Xbox Wireless Controller", id: "USB\\VID_045E&PID_0B12\\3039363431313739383135353630" },
  { kind: "bluetooth", name: "MediaTek Bluetooth Adapter", id: "USB\\VID_0E8D&PID_0717\\000000000" },
  { kind: "camera", name: "Integrated Camera", id: "USB\\VID_13D3&PID_56FB&MI_00\\6&2A3B4C5D&0&0000", problem: 22 },
];

export function demoDevices(inv: Inventory, now: number, layout?: ScreenInfo[]): DevicesRead {
  const laptop = inv.machine.kind === "laptop";
  const rest = !laptop ? atlas : inv.machine.id === "demo-comet" ? comet : pebble;
  return { at: now, devices: [...screens(inv, laptop && inv.machine.id === "demo-pebble", layout), ...structuredClone(rest)] };
}
