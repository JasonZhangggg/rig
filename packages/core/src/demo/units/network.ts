// The demo PCs' network adapters as the helper answers it, matching their boards (motherboard.ts) and the connection check
// (network.ts). Every figure, name and address is made up.
import type { FactValue, NoValue, UnitFacts } from "../../sheet";
import { demoUnit, type DemoPc, type Without } from "./fill";

const no = (say: string): NoValue => ({ why: "unsupported", say });
const WIFI_LIVE = "band channel width signal strength radio rates security ssid bssid";

const wired = (id: string, name: string, have: Record<string, FactValue>, without: Without[] = []): UnitFacts => ({
  ...demoUnit("network", id, name, {
    name: "Ethernet", kind: "Wired, on PCI Express", state: true, duplex: "Yes, full duplex", mtu: "1500 bytes", ndis: "6.89",
    ip: "192.168.1.20, fe80::1c2d:3e4f:5a6b:7c8d", gateway: "192.168.1.1", dns: ["192.168.1.1"], dhcp: "The router (DHCP)", metric: 25, received: 18_420_000_000, sent: 2_310_000_000,
    wakeMagic: "Enabled", wakePattern: "Enabled", powerSave: "Enabled", jumbo: "Disabled", checksum: "Rx & Tx Enabled", lso: "Enabled", rsc: "Enabled", rss: "Enabled", moderation: "Enabled", ...have,
  }, [[no("It isn't Wi-Fi"), "standard"], [no("Its driver doesn't tell Windows"), "firmware"], ...without]),
  kind: "wired",
});
const wifi = (id: string, name: string, have: Record<string, FactValue>, main = true, without: Without[] = []): UnitFacts => {
  const { main: _, ...u } = demoUnit("network", id, name, {
    name: "Wi-Fi", kind: "Wi-Fi, on PCI Express", mtu: "1500 bytes", ndis: "6.89", ...(have.state ? { received: 6_140_000_000, sent: 742_000_000 } : {}), ...have,
  }, [[no("Wi-Fi's depends on the router as much as on it"), "speedMax"], [no("Wi-Fi takes turns"), "duplex"], [no("Only wired adapters have it"), "setting"], [no("Its driver doesn't tell Windows"), "firmware"],
    [no("The driver doesn't offer it"), "wakeMagic wakePattern powerSave jumbo checksum lso rsc rss moderation buffers"], ...without]);
  return { ...u, ...(main ? { main } : {}), kind: "wifi" };
};

const units: Record<DemoPc, () => UnitFacts[]> = {
  atlas: () => [
    wired("PCI\\VEN_10EC&DEV_8125&SUBSYS_7D751462&REV_05\\01000000684CE00000", "Realtek Gaming 2.5GbE Family Controller", {
      chip: "Realtek Gaming 2.5GbE Family Controller, revision 05", maker: "Realtek", id: "10EC:8125, made for 1462:7D75", mac: "D8:BB:C1:00:00:01", speed: "2.5 Gb/s", speedMax: "2.5 Gb/s", setting: "Auto Negotiation",
      bus: "x1 PCIe 2.0 (5.0 GT/s)", busMax: "x1 PCIe 2.0 (5.0 GT/s)", driverVersion: "10.72.603.2025", driverDate: "2025-06-03", driverMaker: "Realtek", driverFile: "rt25cx21x64.sys", buffers: "512 in, 128 out",
      advanced: { cols: ["Setting", "Now", "Can be"], rows: [["Energy-Efficient Ethernet", "Enabled", "Disabled, Enabled"], ["Flow Control", "Rx & Tx Enabled", "Disabled, Rx & Tx Enabled"], ["Gigabit Lite", "Enabled", "Disabled, Enabled"], ["Interrupt Moderation", "Enabled", "Disabled, Enabled"], ["Jumbo Frame", "Disabled", "Disabled, 2KB MTU, 4KB MTU, 9KB MTU"], ["Receive Buffers", "512", null], ["Receive Side Scaling", "Enabled", "Disabled, Enabled"], ["Speed & Duplex", "Auto Negotiation", "Auto Negotiation, 100 Mbps Full Duplex, 1.0 Gbps Full Duplex, 2.5 Gbps Full Duplex"], ["Transmit Buffers", "128", null], ["Wake on Magic Packet", "Enabled", "Disabled, Enabled"]] },
    }),
    wifi("PCI\\VEN_14C3&DEV_0616&SUBSYS_061614C3&REV_00\\00000000", "AMD RZ616 Wi-Fi 6E 160MHz", {
      chip: "AMD RZ616 Wi-Fi 6E 160MHz, revision 00", maker: "MediaTek, Inc.", id: "14C3:0616, made for 14C3:0616", mac: "D8:BB:C1:00:00:02", standard: "Wi-Fi 6 (802.11ax)", state: false, bus: "x1 PCIe 2.0 (5.0 GT/s)", busMax: "x1 PCIe 2.0 (5.0 GT/s)",
      driverVersion: "3.4.0.1144", driverDate: "2025-03-11", driverMaker: "MediaTek, Inc.", driverFile: "mtkwl6ex.sys", dhcp: "The router (DHCP)", metric: 35, advanced: { cols: ["Setting", "Now", "Can be"], rows: [["Preferred Band", "Prefer 5GHz band", "No Preference, Prefer 2.4GHz band, Prefer 5GHz band, Prefer 6GHz band"], ["Roaming Aggressiveness", "Medium", "Lowest, Medium, Highest"], ["Wake on Magic Packet", "Disabled", "Disabled, Enabled"]] },
    }, false, [[no("It isn't on a network now"), WIFI_LIVE], [no("Nothing is connected"), "speed ip gateway dns"], [no("Nothing yet"), "received sent"]]),
  ],
  pebble: () => [wifi("PCI\\VEN_8086&DEV_7E40&SUBSYS_00948086&REV_20\\3&11583659&0&A3", "Intel Wi-Fi 6E AX211 160MHz", {
    chip: "Intel Wi-Fi 6E AX211 160MHz, revision 20", maker: "Intel Corporation", id: "8086:7E40, made for 8086:0094", mac: "F4:C8:8A:00:00:03", standard: "Wi-Fi 6 (802.11ax)", state: true, speed: "72 Mb/s",
    band: "2.4 GHz", channel: "6", width: "20 MHz", signal: 34, strength: "-78 dBm", radio: "Wi-Fi 4 (802.11n)", rates: "72 Mb/s down, 58 Mb/s up", security: "WPA2 Personal, AES", ssid: "Pebble's home", bssid: "02:00:00:00:00:10",
    driverVersion: "22.250.1.2", driverDate: "2023-08-14", driverMaker: "Intel", driverFile: "Netwtw14.sys", ip: "192.168.1.34, fe80::9a8b:7c6d:5e4f:3a2b", gateway: "192.168.1.1", dns: ["192.168.1.1"], dhcp: "The router (DHCP)", metric: 50,
    advanced: { cols: ["Setting", "Now", "Can be"], rows: [["802.11n/ac/ax Wireless Mode", "4. 802.11ax", "1. Disabled, 2. 802.11n, 3. 802.11ac, 4. 802.11ax"], ["Channel Width for 5GHz", "Auto", "20 MHz Only, Auto"], ["Preferred Band", "1. No Preference", "1. No Preference, 2. Prefer 2.4GHz band, 3. Prefer 5GHz band, 4. Prefer 6GHz band"], ["Roaming Aggressiveness", "3. Medium", "1. Lowest, 2. Medium-Low, 3. Medium, 4. Medium-High, 5. Highest"], ["Transmit Power", "5. Highest", "1. Lowest, 2. Medium-low, 3. Medium, 4. Medium-High, 5. Highest"]] },
  }, true, [[no("It's built into the processor or chipset, or doesn't say"), "bus busMax"]])],
  comet: () => [wifi("PCI\\VEN_14C3&DEV_0616&SUBSYS_E0C614C3&REV_00\\00000001", "MediaTek Wi-Fi 6E MT7922 (RZ616) 160MHz", {
    chip: "MediaTek Wi-Fi 6E MT7922 (RZ616) 160MHz, revision 00", maker: "MediaTek, Inc.", id: "14C3:0616, made for 14C3:E0C6", mac: "50:2E:91:00:00:04", standard: "Wi-Fi 6 (802.11ax)", state: true, speed: "2.4 Gb/s",
    band: "6 GHz", channel: "37", width: "160 MHz", signal: 91, strength: "-46 dBm", radio: "Wi-Fi 6E (802.11ax)", rates: "2.4 Gb/s down, 2.4 Gb/s up", security: "WPA3 Personal, AES", ssid: "Comet's home", bssid: "02:00:00:00:00:20",
    bus: "x1 PCIe 2.0 (5.0 GT/s)", busMax: "x1 PCIe 2.0 (5.0 GT/s)", driverVersion: "3.4.0.1144", driverDate: "2025-03-11", driverMaker: "MediaTek, Inc.", driverFile: "mtkwl6ex.sys", ip: "192.168.1.41", gateway: "192.168.1.1", dns: ["192.168.1.1"], dhcp: "The router (DHCP)", metric: 30,
    advanced: { cols: ["Setting", "Now", "Can be"], rows: [["Preferred Band", "Prefer 6GHz band", "No Preference, Prefer 2.4GHz band, Prefer 5GHz band, Prefer 6GHz band"], ["Roaming Aggressiveness", "Medium", "Lowest, Medium, Highest"]] },
  })],
  forge: () => [wired("PCI\\VEN_8086&DEV_15B8&SUBSYS_7B481462&REV_00\\3&11583659&0&FE", "Intel Ethernet Connection (2) I219-V", {
    chip: "Intel Ethernet Connection (2) I219-V, revision 00", maker: "Intel", id: "8086:15B8, made for 1462:7B48", mac: "30:9C:23:00:00:05", speed: "1 Gb/s", speedMax: "1 Gb/s", setting: "Auto Negotiation",
    driverVersion: "12.19.2.45", driverDate: "2022-08-01", driverMaker: "Intel", driverFile: "e1d68x64.sys", buffers: "256 in, 512 out",
    advanced: { cols: ["Setting", "Now", "Can be"], rows: [["Energy Efficient Ethernet", "On", "Off, On"], ["Flow Control", "Rx & Tx Enabled", "Disabled, Tx Enabled, Rx Enabled, Rx & Tx Enabled"], ["Jumbo Packet", "Disabled", "Disabled, 4088 Bytes, 9014 Bytes"], ["Receive Buffers", "256", null], ["Speed & Duplex", "Auto Negotiation", "Auto Negotiation, 10 Mbps Half Duplex, 10 Mbps Full Duplex, 100 Mbps Half Duplex, 100 Mbps Full Duplex, 1.0 Gbps Full Duplex"], ["Transmit Buffers", "512", null], ["Wake on Magic Packet", "Enabled", "Disabled, Enabled"]] },
  }, [[no("It's built into the processor or chipset, or doesn't say"), "bus busMax"]])],
};
export const networkUnits = (pc: DemoPc): UnitFacts[] => units[pc]();

const lines = new Map<string, { name: string; got: number; sent: number; signal?: number } | null>();
/** The adapter a demo PC is on the network with, by its machine id, for its live sensors (simulate.ts). */
export function demoLine(machine: string) {
  let line = lines.get(machine);
  if (line === undefined) {
    const u = units[machine.replace("demo-", "") as DemoPc]?.().find((x) => x.facts["network.state"] === true), f = u?.facts ?? {}, gb = (v: unknown) => Number(v) / 2 ** 30;
    lines.set(machine, line = u ? { name: u.name, got: gb(f["network.received"]), sent: gb(f["network.sent"]), ...(typeof f["network.signal"] === "number" ? { signal: f["network.signal"] } : {}) } : null);
  }
  return line;
}
