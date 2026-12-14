// Repairs: fixed scripts for problems Windows' own tools fix, like Windows Update stuck on an error or a connection
// that Windows can't get working. Recipes in recipes.json name one with `repair`, so the chat and the app's buttons
// reach them by id, and nothing from the model is in a script. Each is checked by commands.json like any command.
// None can be undone the way a setting can, so each is tier 3; the card says what's left as the way back. Adding the
// Ultimate Performance plan is here too, as a fixed script: its undo deletes the plan again, which is tier 3 as well.

import type { Command } from "../change";

export type RepairId = "windowsUpdate" | "network" | "systemStore" | "systemFiles" | "ultimatePlan";

/** Windows' hidden Ultimate Performance plan, which Windows copies to make a plan people can pick. */
export const ULTIMATE_SOURCE = "e9a42b02-d5df-448d-aa00-03f14749eb61";
/** The copy Rig makes always has this id, so the undo deletes exactly the plan Rig added. */
export const ULTIMATE_PLAN = "5a3f6c1e-8d2b-4f7a-9c1e-2b7d4e6a9f03";
const BALANCED = "381b4222-f694-41f0-9685-ff5bb260df2e";

const PENDING = "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending";
/** Stops a repair while Windows is waiting to restart to finish installing, when repairing would get in its way. */
const notPending = `if (Test-Path -LiteralPath '${PENDING}') { throw 'Windows is waiting to restart to finish an update. Restart first, then try again.' }`;

const WU_SERVICES = ["wuauserv", "bits", "cryptsvc"] as const;
const SD = "C:\\Windows\\SoftwareDistribution", CR = "C:\\Windows\\System32\\catroot2";

/** The scripts; each recipe that names one gives its card sentence. */
export const REPAIRS: Readonly<Record<RepairId, Omit<Command, "does">>> = {
  windowsUpdate: {
    read: [
      `Get-Service -Name ${WU_SERVICES.join(", ")} | Select-Object -Property Name, Status, StartType`,
      `Test-Path -LiteralPath '${SD}'`,
      `Test-Path -LiteralPath '${CR}'`,
    ].join("\n"),
    run: [
      notPending,
      `if ((Test-Path -LiteralPath '${SD}.rig-old') -or (Test-Path -LiteralPath '${CR}.rig-old')) { throw 'Rig reset Windows Update before and the old folders are still there. Free up space first, then try again.' }`,
      // -Force would also stop services that need these and leave them stopped, so a running one stops the reset first.
      `if (Get-Service -Name ${WU_SERVICES.join(", ")} -DependentServices | Where-Object -Property Status -EQ -Value 'Running') { throw 'Another service that needs Windows Update is running, so Rig left Windows Update as it was. Restart, then try again.' }`,
      "try {",
      ...WU_SERVICES.map((s) => `Stop-Service -Name ${s} -ErrorAction Stop`),
      `Rename-Item -LiteralPath '${SD}' -NewName 'SoftwareDistribution.rig-old' -ErrorAction Stop`,
      `Rename-Item -LiteralPath '${CR}' -NewName 'catroot2.rig-old' -ErrorAction Stop`,
      "} finally {",
      ...[...WU_SERVICES].reverse().map((s) => `Start-Service -Name ${s}`),
      "}",
    ].join("\n"),
    touches: [
      ...WU_SERVICES.map((name) => ({ kind: "service" as const, name })),
      { kind: "other", name: `${SD} (moved aside)` },
      { kind: "other", name: `${CR} (moved aside)` },
    ],
  },
  network: {
    // Addresses and name servers typed in by hand are what the reset clears, so the card shows them first.
    read: "Get-CimInstance -ClassName Win32_NetworkAdapterConfiguration -Filter 'IPEnabled = True' | Select-Object -Property Description, DHCPEnabled, IPAddress, DefaultIPGateway, DNSServerSearchOrder",
    run: ["netsh winsock reset", "netsh int ip reset", "ipconfig /flushdns"].join("\n"),
    touches: [{ kind: "other", name: "Network add-ons (Winsock)" }, { kind: "other", name: "Internet settings of every adapter (TCP/IP)" }],
  },
  systemStore: {
    read: "Get-Volume -DriveLetter C | Select-Object -Property DriveLetter, SizeRemaining, Size",
    run: [notPending, "dism /online /cleanup-image /restorehealth"].join("\n"),
    touches: [{ kind: "other", name: "Windows' store of system files" }],
  },
  ultimatePlan: {
    read: "powercfg /list",
    run: [
      "$plans = powercfg /list | Out-String",
      `if ($plans -match '${ULTIMATE_PLAN}') { throw 'Rig added the Ultimate Performance plan before, and it is still there. Pick it under Power plan on Tune.' }`,
      `powercfg -duplicatescheme ${ULTIMATE_SOURCE} ${ULTIMATE_PLAN}`,
      "if ($LASTEXITCODE -ne 0) { throw 'Windows didn''t add the plan. What it printed is above.' }",
    ].join("\n"),
    // Windows can't delete the plan in use, so the undo moves to Balanced first when it is.
    undo: [
      "$now = powercfg /getactivescheme | Out-String",
      `if ($now -match '${ULTIMATE_PLAN}') { powercfg -setactive ${BALANCED} }`,
      `powercfg -delete ${ULTIMATE_PLAN}`,
    ].join("\n"),
    touches: [{ kind: "other", name: "Power plans (adds Ultimate Performance)" }],
  },
  systemFiles: {
    read: "Get-Volume -DriveLetter C | Select-Object -Property DriveLetter, SizeRemaining, Size",
    run: [notPending, "sfc /scannow"].join("\n"),
    touches: [{ kind: "other", name: "Windows' system files" }],
  },
};

export const REPAIR_IDS = Object.keys(REPAIRS) as RepairId[];
export const isRepair = (id: unknown): id is RepairId => typeof id === "string" && Object.hasOwn(REPAIRS, id);
