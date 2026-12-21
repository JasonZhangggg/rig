// The demo PCs' Windows features, as "Look with admin rights" reads them: Atlas, the gaming desktop, has none of the
// developer features on; Pebble, the laptop, has WSL set up.

/** The read the demo's admin card shows: one Rig's rules mark as needing admin rights. */
export const DEMO_FEATURES_READ = "Get-WindowsOptionalFeature -Online | Where-Object -Property State -EQ -Value Enabled | Select-Object -Property FeatureName, State";

export interface DemoFeature { name: string; on: boolean; what: string }

export function demoFeatures(laptop: boolean): DemoFeature[] {
  return [
    { name: "Windows Subsystem for Linux", on: laptop, what: "Runs Linux tools inside Windows." },
    { name: "Virtual Machine Platform", on: laptop, what: "Lets WSL 2 and Android apps run." },
    { name: "Hyper-V", on: false, what: "Runs whole virtual PCs; some anti-cheat and emulators don't like it." },
    { name: "Windows Sandbox", on: false, what: "A throwaway Windows to try programs in." },
    { name: ".NET Framework 3.5", on: !laptop, what: "Older games and apps need it." },
  ];
}
