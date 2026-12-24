// What's wrong, in the words people use: "no sound", "pc shuts off", "printer", for search. Each opens what Rig already
// found about it, else its guided check (guides.ts, the same ones Home's "What's wrong?" lists), else the page in Rig that
// deals with it.

import type { GuideAnswers, GuideId } from "./guided";
import type { HelpLink, Issue, PC } from "./model";

export interface Problem {
  id: string;
  /** How a person would say it. */
  say: string;
  /** What opening it does, in a few words. */
  sub: string;
  /** Other words for it, for search. */
  words: string;
  open: HelpLink;
  /** The guided check that starts from it, with what its words already answer. */
  guide?: { id: GuideId; answers?: GuideAnswers };
  /** What Rig has already found about it, which is opened instead when it's there. */
  found?: RegExp;
  /** Only on this kind of PC. */
  kind?: PC["kind"];
}

/** Most asked first. */
export const PROBLEMS: readonly Problem[] = [
  { id: "slow", say: "It's slow", sub: "Checks what's holding it back right now", words: "slow slower laggy lag sluggish performance speed up", guide: { id: "slow" }, open: { label: "Check now", dialog: "slowLoud" }, found: /^(mem-full|windows-on-hdd)$/ },
  { id: "no-internet", say: "The internet doesn't work", sub: "Checks the PC, the router and the internet in turn", words: "no internet connection offline wifi wi-fi wireless network ethernet disconnected drops dropping keeps slow internet dns router", guide: { id: "internet" }, open: { label: "Check now", dialog: "netCheck" } },
  { id: "no-sound", say: "There's no sound", sub: "Checks where sound goes, then what to try", words: "no sound audio speakers speaker headphones headset silent mute muted hear quiet", guide: { id: "sound" }, open: { label: "See sound", go: "devices", detail: "speakers" } },
  { id: "mic", say: "The microphone doesn't work", sub: "Checks which one apps use, then what to try", words: "microphone mic voice can't hear me recording discord teams", guide: { id: "sound", answers: { what: "mic" } }, open: { label: "See sound", go: "devices", detail: "microphones" } },
  { id: "turns-off", say: "It turns off by itself", sub: "Each sudden shutdown, and what to check", words: "shuts off turns off shut down shuts down shutdown sudden power off dies restarts reboots restarting random randomly power supply psu kernel power kernel-power event 41 unexpected lost power", guide: { id: "turns-off" }, open: { label: "See events", go: "events" }, found: /^shutdowns/ },
  { id: "blue-screen", say: "Windows crashes", sub: "Each blue screen, and the driver it blames", words: "blue screen bsod crash crashes crashing crashed stop code error whea minidump dump", guide: { id: "crashes" }, open: { label: "See events", go: "events" }, found: /^(crashes|whea-fatal|driver-resets)$/ },
  { id: "freezes", say: "An app is frozen", sub: "Finds what's holding it up", words: "frozen freezes freeze froze freezing hang hangs stuck not responding close", guide: { id: "freezes" }, open: { label: "See what's running", go: "running" } },
  { id: "hot", say: "It gets too hot", sub: "Each part's temperature against its limit", words: "hot heat overheating overheats temperature warm burning", guide: { id: "hot" }, open: { label: "See the parts", go: "pc" }, found: /^(cpu|gpu)-(hot|warm)/ },
  { id: "loud", say: "It's loud", sub: "Finds what the fans are cooling", words: "loud noise noisy fan fans speed buzzing", guide: { id: "loud" }, open: { label: "Check now", dialog: "slowLoud" } },
  { id: "game-stutters", say: "Games stutter or run slowly", sub: "The Windows settings that matter for games", words: "game games stutter stutters stuttering fps low frame rate frames lag choppy", guide: { id: "games", answers: { what: "stutter" } }, open: { label: "See games", go: "games" } },
  { id: "game-crashes", say: "A game crashes", sub: "When, and what it crashed in", words: "game games crash crashes crashing closes desktop", guide: { id: "games", answers: { what: "crash" } }, open: { label: "See events", go: "events" }, found: /^app-crash/ },
  { id: "game-start", say: "A game won't start", sub: "What games need, Secure Boot included", words: "game games wont start launch open secure boot anti-cheat anticheat tpm", guide: { id: "games", answers: { what: "start" } }, open: { label: "See games", go: "games" } },
  { id: "no-space", say: "A drive is full", sub: "What's safe to clear or move", words: "drive disk full low space storage room c: free up", guide: { id: "space" }, open: { label: "Free up space", go: "pc", part: "ssd", tab: "drives" }, found: /^vol-/ },
  { id: "drive-dying", say: "Is a drive failing?", sub: "Each drive's own health and life left", words: "drive disk ssd hdd hard failing fail dying die health bad sectors", open: { label: "See your drives", go: "pc", part: "ssd", tab: "drives" }, found: /^disk-/ },
  { id: "wont-sleep", say: "It won't sleep, or wakes up at night", sub: "What stops it, what woke it and how to stop that", words: "wont sleep awake wakes wake up night turns on by itself insomnia", guide: { id: "sleep" }, open: { label: "See sleep and wake", go: "sleep" } },
  { id: "slow-start", say: "It takes long to start", sub: "Which apps start with Windows", words: "slow start startup boot booting takes long forever apps open themselves", guide: { id: "slow", answers: { when: "start" } }, open: { label: "See startup apps", dialog: "startup" } },
  { id: "printer", say: "The printer doesn't print", sub: "Checks the printer and its queue", words: "printer print printing prints queue stuck offline scanner", guide: { id: "device", answers: { kind: "printer" } }, open: { label: "See printers", go: "devices", detail: "printers" } },
  { id: "bluetooth", say: "Bluetooth won't connect", sub: "Checks what Windows says of it, then what to try", words: "bluetooth connecting connect pair pairing controller headset disconnects", guide: { id: "device", answers: { kind: "bluetooth" } }, open: { label: "See devices", go: "devices", detail: "usb" } },
  { id: "usb", say: "A USB device doesn't work", sub: "Checks what Windows says of it, then what to try", words: "usb device recognized recognised detected port mouse keyboard controller plug", guide: { id: "device", answers: { kind: "usb" } }, open: { label: "See devices", go: "devices", detail: "usb" } },
  { id: "camera", say: "The camera doesn't work", sub: "Checks whether Windows sees it, then what to try", words: "camera webcam video call black", guide: { id: "device", answers: { kind: "camera" } }, open: { label: "See devices", go: "devices", detail: "microphones" } },
  { id: "screen", say: "The screen flickers or goes black", sub: "Each screen's settings and the graphics driver", words: "monitor screen display flicker flickers flickering black blank blinking refresh rate hz resolution blurry second", open: { label: "See screens", go: "devices", detail: "screens" }, found: /^driver-resets$/ },
  { id: "virus", say: "Do I have a virus?", sub: "Scans, and shows what starts by itself", words: "virus malware hacked popup popups pop-up ads adware suspicious scam safe weird browser", open: { label: "Check this PC", go: "safety", detail: "antivirus" }, found: /^(antivirus|firewall|defender)/ },
  { id: "update-stuck", say: "Windows Update is stuck", sub: "What's waiting, and Windows' own repair", words: "windows update updates stuck failed fails error wont install", open: { label: "See Windows Update", go: "safety", detail: "updates" }, found: /^update-/ },
  { id: "backup", say: "Are my files backed up?", sub: "What has a second copy, and what doesn't", words: "backup back up backed files copy lose lost photos save file history onedrive", open: { label: "See your backup", go: "safety", detail: "backup" }, found: /^no-backup$/ },
  { id: "driver", say: "A driver broke something", sub: "Go back to the one before, or put it in fresh", words: "driver drivers broke update updated roll back rollback graphics nvidia amd new install", open: { label: "See the drivers", go: "devices", detail: "drivers" }, found: /^gpu-driver-old$/ },
  { id: "overclock", say: "Is my graphics card overclocked?", sub: "Its power limit now and what it came with", words: "power limit overclock overclocked undervolt afterburner watts graphics card gpu", open: { label: "See the graphics card", go: "pc", part: "gpu", tab: "specs" } },
  { id: "fans", say: "A fan isn't spinning", sub: "Each fan's speed now", words: "fan fans spin spinning stopped curve speed rpm pump", open: { label: "See the fans", go: "pc", part: "fans" } },
  { id: "battery", say: "The battery runs out fast", sub: "What drained it, and how to stretch it", words: "battery drains drain dies fast charge charging life short", open: { label: "See the battery", go: "pc", part: "battery", tab: "life" }, found: /^(battery|sleep-drain)$/, kind: "laptop" },
  { id: "just-built", say: "I just built or changed it", sub: "A few minutes of load, to see it holds up", words: "built build new pc first stress test stable stability check works", open: { label: "Open the tests", go: "test" } },
];

/** The problems that fit this PC, each with the finding that's already about it. */
export function problemsFor(pc: Pick<PC, "kind" | "issues" | "parts">): (Problem & { finding?: Issue })[] {
  return PROBLEMS.filter((p) => (!p.kind || p.kind === pc.kind) && (!p.open.part || !!pc.parts?.[p.open.part]))
    .map((p) => { const finding = p.found && pc.issues?.find((i) => p.found!.test(i.id) && i.severity !== "ok"); return finding ? { ...p, finding } : p; });
}
