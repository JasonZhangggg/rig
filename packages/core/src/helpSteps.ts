// What to do about each problem Rig finds: a few steps in order, each with a button to what Rig already has for it, so
// nothing Rig finds ends in a question to an AI. Worked out from the finding's or alert's id and the PC on screen, so
// Home, Logs, Safety, an alert and the website say the same thing. Sudden shutdowns have their own list (stops.ts).
//
// The order in each list: what's free and quick first, then what costs time, then what costs money.

import type { Issue, IssueStep, PC, HelpLink } from "./model";
import { machineWord } from "./machineWord";

type StepPC = Pick<PC, "kind"> & { parts?: Record<string, { powerLimit?: NonNullable<PC["parts"]>[string]["powerLimit"]; type?: string }>; board?: PC["board"]; graphics?: PC["graphics"] };
type StepIssue = Pick<Issue, "id" | "part" | "hint">;

const link = (label: string, go: HelpLink["go"], more: Partial<HelpLink> = {}): HelpLink => ({ label, go, ...more });
const step = (id: string, title: string, detail: string, open?: HelpLink): IssueStep => ({ id, title, detail, ...(open ? { open } : {}) });

/** The steps several problems share. */
function shelf(pc: StepPC) {
  const laptop = pc.kind === "laptop", word = machineWord(pc.kind);
  const limit = pc.parts?.gpu?.powerLimit;
  // The card's own page has its driver, with Roll back.
  const card = !!pc.parts?.gpu, cardDriver = link("See the graphics driver", "pc", { part: "gpu", tab: "drivers", detail: "driver" });
  const speeds = (pc.board?.memory ?? []).map((m) => m.mts).filter((v): v is number => !!v);
  return {
    laptop, word,
    /** The memory runs above the standard speed for its kind, as with XMP or EXPO on. */
    fast: speeds.length > 0 && Math.min(...speeds) > (Math.min(...speeds) >= 4000 ? 5600 : 3200),
    backUp: step("backup", "Back up what matters now", "Before anything else, so a copy is safe whatever happens to the drive.", link("See your backup", "safety", { detail: "backup" })),
    memoryTest: step("memory", "Test the memory", `Windows' own test takes about 20 minutes and restarts the ${word}.`, link("Open the memory test", "pc", { part: "ram", tab: "test" })),
    loadTest: (detail: string) => step("load", "Try it under load", detail, link("Open the load test", "test")),
    driver: step("driver", "Go back to the driver before", "It takes a few minutes. If the trouble stops, the newer driver was the cause.", card ? cardDriver : link("See the drivers", "devices", { detail: "drivers" })),
    freshDriver: step("driver", "Put the graphics driver in fresh", "Get the newest one from the card maker's page and pick its clean install. If a new one just went in, go back to the one before instead.", card ? cardDriver : link("See the drivers", "devices", { detail: "drivers" })),
    drivers: step("drivers", "Update the drivers", "Chipset, network and sound first, each from the maker's own page.", link("See the drivers", "devices", { detail: "drivers" })),
    update: step("update", "Uninstall the last update", "If it began right after a Windows update went in, taking that one out is a quick test.", link("See recent updates", "safety", { detail: "updates" })),
    repair: step("repair", "Have Windows repair its own files", "It checks every system file and puts back the damaged ones. Nothing of yours changes.", link("Repair Windows", "safety", { detail: "repair" })),
    bios: step("bios", "Update the BIOS", `Only from the page for this ${laptop ? "laptop" : "motherboard"}, and only on steady power.`, laptop ? undefined : link("See your BIOS", "pc", { part: "motherboard", tab: "bios" })),
    slower: step("speed", "Try the memory at its standard speed", "Turn its XMP or EXPO profile off in the BIOS for a few days. If the trouble stops, the speed was the cause.", link("See your BIOS", "pc", { part: "motherboard", tab: "bios" })),
    stock: step("overclock", laptop ? "Undo any overclock or undervolt" : "Undo any overclock",
      limit?.usual != null && limit.watts > limit.usual ? `The graphics card is set to ${limit.watts} W, over its usual ${limit.usual} W. Put it back to default for a week in the app that raised it, most often MSI Afterburner, with anything else you raised.`
        : "Put the processor, graphics card and memory back to their defaults for a week, in the tool or BIOS that changed them.", link("See the graphics card", "pc", { part: "gpu", tab: "specs" })),
    fans: step("fans", "Check that every fan spins", `Rig shows each fan's speed. One at 0 while the ${word} is hot is the likely cause.`, link("See the fans", "pc", { part: "fans" })),
    dust: laptop ? step("dust", "Clear the vents", "Use it on a hard, flat surface, and blow the dust out of the vents with it turned off.")
      : step("dust", "Clean out the dust", "Turn it off and unplug it, then clean the filters and fans with short bursts of air.", link("Say when you cleaned it", "pc", { part: "fans" })),
    busy: step("busy", "See what's working it", "An app stuck in the background can keep it hot with nothing on screen.", link("See what's running", "running")),
    replace: (what: string) => step("replace", `Plan a replacement for the ${what}`, "Once your files are safe, there's no rush: pick one that fits.", link("See what fits", "upgrades")),
    watch: step("watch", "See how it goes", "Rig keeps watching, and this goes by itself once it's better.", link("See the readings", "logs")),
  };
}

/** The steps for a finding or an alert, in the order to try them. Empty when Rig has none for it: a change it can make itself is its own step. */
export function stepsFor(i: StepIssue, pc: StepPC): IssueStep[] {
  const s = shelf(pc), { laptop } = s;
  const id = i.id.replace(/^alert-/, "");
  const is = (...ids: string[]) => ids.includes(id);
  const like = (re: RegExp) => re.test(id);

  // Crashes: what the codes point at first, and what changed just before they began before that.
  if (is("crashes") || like(/^stopped:crash/)) {
    const changed = i.hint?.change === "driver" ? [s.driver] : i.hint?.change === "update" ? [s.update] : i.hint?.change === "app" ? [step("app", "Take out what you added last", "If they began right after you installed something, uninstall it for a few days and see.", link("See your apps", "apps"))] : [];
    const by = {
      memory: [s.memoryTest, ...(s.fast ? [s.slower] : []), s.stock],
      hardware: [s.stock, s.memoryTest, ...(s.fast ? [s.slower] : []), s.bios],
      graphics: [s.freshDriver, s.stock, s.loadTest("A few minutes of full load shows whether it still falls over, and how warm it got.")],
      storage: [s.backUp, step("drive", "Check the drive's health", "Then check its cable, if it has one.", link("See your drives", "pc", { part: "ssd", tab: "drives" })), s.repair],
      driver: [s.drivers, s.repair, s.memoryTest],
    };
    const list = [...changed, step("cause", "See which driver Windows blamed", "Each crash in Problems names the file it happened in.", link("See the crashes", "events")), ...(i.hint?.points ? by[i.hint.points] : [s.drivers, s.memoryTest, s.repair])];
    // A change to go back on and a fresh driver are the same step twice.
    return list.filter((x, n) => list.findIndex((y) => y.id === x.id) === n);
  }
  if (is("app-crash-graphics")) return [i.hint?.change === "driver" ? s.driver : i.hint?.change === "update" ? s.update : s.freshDriver, s.stock, s.loadTest("If the card holds up here, the game or the driver is the likelier cause.")];
  if (is("app-crash-system")) return [s.memoryTest, ...(s.fast ? [s.slower] : []), s.repair];
  if (is("app-crash")) return [step("verify", "Have its launcher check its files", "In Steam it's Properties, Installed Files. Others call it Verify or Repair."), step("app", "Update it", "A newer version often fixes this.", link("Check for app updates", "apps")), s.freshDriver, s.memoryTest];
  if (like(/^app-crash-(addon|module)-/)) return [
    step("off", "Turn the add-on off for a few days", "Most are switched off in their own app's settings. If the crashes stop, leave it off or update it.", link("See what's running", "running")),
    step("app", "Update it", "A newer version often fixes this.", link("Check for app updates", "apps")),
  ];
  if (is("driver-resets")) return [i.hint?.change === "driver" ? s.driver : i.hint?.change === "update" ? s.update : s.freshDriver, s.stock, step("heat", "Check how warm it gets", "A card near its limit can stop like this too.", link("See its temperature", "pc", { part: "gpu", tab: "sensors" })), s.loadTest("It shows whether the driver still stops with the card working hard.")];
  if (is("whea-fatal")) return [s.stock, s.memoryTest, ...(s.fast ? [s.slower] : []), s.bios, s.loadTest("A few minutes of full load shows whether it comes back. Save your work first.")];
  if (is("whea-corrected")) return [s.bios, s.stock, ...(laptop ? [] : [step("seat", "Seat the graphics card again", "With the power off and unplugged, take it out and push it back in until it clicks. Skip a riser cable if there is one.")])];
  if (is("mem-test-failed")) return [...(s.fast ? [s.slower] : []), step("again", "Run the test again", "To see whether that was enough.", link("Open the memory test", "pc", { part: "ram", tab: "test" })), ...(laptop ? [] : [step("stick", "Test one stick at a time", "Take the others out. The one that fails alone is the bad one, and most memory is covered for life.")]), s.replace("memory")];

  // Drives.
  if (like(/^disk-(errors|sectors|failing|smart)/)) return [s.backUp, step("drive", "Check the drive's health", "Its own counters say whether it's getting worse.", link("See your drives", "pc", { part: "ssd", tab: "drives" })), ...(laptop ? [] : [step("cable", "Check its cable", "On a SATA drive, a loose or worn cable does this too. Push it in at both ends or swap it.")]), s.replace("drive")];
  if (like(/^disk-hot-/)) return laptop ? [s.dust, s.busy, s.watch] : [s.fans, s.dust, step("sink", "Give it a heatsink", "An M.2 drive needs one, or the board's own cover, with some air over it."), s.watch];
  if (like(/^(disk-|drive-wearing|drive-failing)/)) return [s.backUp, s.replace("drive")];

  // Heat.
  if (is("cpu-hot", "cpu-warm", "cpu-hot-idle", "too-hot:cpu", "hotter-than-usual:cpu", "fan-stopped:cpu")) {
    const paste = laptop ? step("service", "Have it opened and cleaned", "If it still runs hot, a repair shop can clear the fan and put in fresh paste.") : step("paste", "Check the cooler", "Feel that it sits tight. Dried-out paste under it is the next cause, and fresh paste costs a few dollars.");
    return id === "cpu-hot-idle" ? [s.busy, s.fans, s.dust, paste] : id.startsWith("hotter") ? [s.dust, s.fans, paste] : [s.fans, s.dust, s.busy, paste];
  }
  if (like(/^gpu-(hot|warm|hotspot-hot|vram-hot)$|^(too-hot|hotter-than-usual|fan-stopped):gpu$/)) return [s.fans, s.dust, ...(pc.parts?.gpu?.powerLimit?.usual != null ? [s.stock] : []), laptop ? step("service", "Have it opened and cleaned", "If it still runs hot, a repair shop can clear the fan and put in fresh paste.") : step("air", "Give it more air", "A case fan blowing in at the front usually takes off a few degrees.", link("See what fits", "upgrades"))];
  if (is("gpu-hotspot-gap")) return [s.loadTest("It shows the gap at full load, to compare after a fix."), step("warranty", "Ask the card's maker", "Under warranty they can put on fresh paste. Opening it yourself can end the warranty.")];
  if (is("mem-full")) return [step("busy", "Close what's using it", "Performance lists every app by the memory it takes.", link("See what's running", "running")), step("startup", "Stop apps starting by themselves", "Fewer in the background leaves more for what you use.", { label: "See startup apps", dialog: "startup" }), step("more", "Add memory", "If it fills up most days, more of it is the real fix.", link("See what fits", "upgrades"))];

  if (is("mem-small")) return [step("startup", "Stop apps starting by themselves", "Fewer in the background leaves more for what you use.", { label: "See startup apps", dialog: "startup" }), step("more", "Add memory", "A second stick is often the cheapest upgrade there is.", link("See what fits", "upgrades"))];

  // Windows and its protection.
  if (is("update-restart")) return [step("restart", "Restart when it suits you", "Save your work, then open Start, Power and choose Update and restart.", link("See Windows Update", "safety", { detail: "updates" }))];
  if (is("update-old")) return [step("check", "Check for updates now", "If they're paused, resume them first.", link("See Windows Update", "safety", { detail: "updates" })), step("repair", "Repair Windows Update", "If it finds nothing or keeps failing, Rig can reset it.", link("Repair Windows", "safety", { detail: "repair" }))];
  if (like(/^(protection:)?(antivirus-off|firewall-off|defender-signatures|antivirus-old)$/)) {
    const wall = id.includes("firewall"), old = id.includes("signatures") || id.includes("old");
    return [
      step("on", wall ? "Turn the firewall back on" : old ? "Update it" : "Turn it back on", wall ? "Open Windows Security, Firewall & network protection, and turn it on for each network." : old ? "Open Windows Security, Virus & threat protection, and choose Check for updates." : "Open Windows Security, Virus & threat protection, and turn on Real-time protection."),
      step("scan", "Check for problems", "Then have Rig look at what starts by itself and what was found before.", link("Check this PC", "safety", { detail: "antivirus" })),
    ];
  }
  if (is("win10")) return [step("can", "See if it can move to Windows 11", `Windows' own PC Health Check says whether this ${s.word} can. A security chip that's off in the BIOS is the most common no.`, laptop ? undefined : link("See your BIOS", "pc", { part: "motherboard", tab: "bios" })), s.backUp];
  if (is("no-backup")) return [step("set", "Keep a second copy", "File History copies your files to another drive by itself. A copy on a drive inside this PC doesn't survive theft or a power surge, so a USB drive or OneDrive is better.", link("Set up a backup", "safety", { detail: "backup" }))];
  if (is("windows-on-hdd")) return [s.backUp, step("ssd", "Move Windows to an SSD", "Copy the whole drive to it with the SSD maker's own tool, then start from it. An SSD already inside with enough room does as well as a new one.", link("See what fits", "upgrades"))];

  // Speed and drivers.
  if (is("mem-slow")) return [step("profile", "Turn on its profile in the BIOS", "It's called XMP on Intel boards, and EXPO or DOCP on AMD. Rig can restart into the BIOS and show the page in your manual.", link("See your BIOS", "pc", { part: "motherboard", tab: "bios" })), step("check", "Test the memory after", "A few boards can't hold the full speed. Then the next one down is fine.", link("Open the memory test", "pc", { part: "ram", tab: "live" }))];
  if (is("bios-intel-fix", "bios-am5-fix")) return [step("get", "Get the newest BIOS from the board's maker", "Rig shows which board and version you have. Its page has the file and how to put it in.", link("See your BIOS", "pc", { part: "motherboard", tab: "bios" })), step("steady", "Don't let the power go while it runs", "It takes a few minutes and mustn't be stopped partway.")];
  if (is("gpu-driver-old")) return [s.freshDriver];
  if (is("needs-admin")) return [step("again", "Close Rig and open it again", "Choose Yes when Windows asks. Windows only shares these temperatures with apps that have that permission.")];
  if (is("sensors-off")) return [
    step("again", "Close Rig and open it again", "Choose Yes when Windows asks. That starts the helper fresh."),
    step("restart", `Restart the ${s.word}`, "It clears a helper that's stuck."),
    step("install", "Run Rig's installer again", "It puts the helper back if an antivirus took it away."),
  ];
  if (is("needs-driver")) return [step("again", "Run Rig's installer again", "It puts in PawnIO, the small signed driver the readings come through. Choose Yes when Windows asks.")];
  if (is("sleep-drain")) return [step("sleep", "See what kept it awake", "Rig lists what woke it and what stopped it sleeping.", link("See sleep and wake", "sleep"))];
  return [];
}

/** Whether the person can act on what Rig found with no AI: it has steps, a change of Rig's own, or a page that fixes it. */
export const hasWay = (i: Issue, pc: StepPC) => stepsFor(i, pc).length > 0 || !!i.fix?.length || !!i.open || i.go !== "chat";
