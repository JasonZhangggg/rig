// Every state of a change card in Ask, with the text Rig really makes, for looking at and for pictures. Only the dev
// server serves it: pnpm dev:web, then /proto/cards.html?state=two-offer (add &dark). No state lists them all.
import { useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { checkStep, policyCommand, recipeCommand, registryCommand, reportLine, type ApplyReply, type CardEnd, type Command, type HelperStep, type PreviewReply, type Proposal, type Step, type StepOutcome } from "@rig/core";
import { demoApply, demoCards, demoNativeCards, demoPreview, demoProposal, demoSafeModeCard, demoUndo } from "@rig/core/demo";
import { ChangeCards } from "../../../packages/ui/src/components/change";
import { Answer } from "../../../packages/ui/src/pages/chat/Answer";
import { ReportLine } from "../../../packages/ui/src/pages/chat/ReportLine";
import "../../../packages/ui/src/styles/index.css";

const made = (c: Command | string) => { if (typeof c === "string") throw new Error(c); return c; };
const soon = () => new Date(Date.now() + 10 * 60_000).toISOString();
const stepOf = (cmd: Command): Step => ({ kind: "command", cmd });
const ready = (s: Step, values: (string | null)[], read = values.map((v) => v ?? "").join("\n"), tainted = false): PreviewReply => {
  const step = s.kind === "recipe" ? { kind: "command" as const, cmd: made(recipeCommand(s)) } : s as HelperStep;
  const verdict = checkStep(step, { tainted });
  if (verdict.status === "refused") return { outcome: "refused", verdict };
  return { outcome: "ready", nonce: Math.random().toString(36), expiresAt: soon(), verdict, read, touches: step.kind === "command" ? step.cmd.touches.map((touch, i) => ({ touch, value: values[i] ?? null })) : [] };
};
const ran = (s: Step, values: [string | null, string | null][], extra: Partial<Extract<ApplyReply, { outcome: "applied" }>["result"]> = {}): StepOutcome => {
  const cmd = s.kind === "recipe" ? made(recipeCommand(s)) : (s as Extract<Step, { kind: "command" }>).cmd;
  return { apply: { outcome: "applied", undo: { kind: "command", id: "u", outside: [], fingerprint: "f", restorePoint: { seq: 4, name: "Rig: before a change", at: new Date().toISOString() } }, result: { before: values[0]?.[0] ?? "", after: values[0]?.[1] ?? "", output: "", alsoChanged: [], touches: cmd.touches.map((touch, i) => ({ touch, before: values[i]?.[0] ?? null, after: values[i]?.[1] ?? null })), ...extra } } };
};
const undone = (o: StepOutcome): StepOutcome => ({ ...o, undo: { outcome: "undone", printed: "1", left: [] } });
const failed = (s: Step, output: string, error = "The change stopped with an error (exit code 1)."): StepOutcome => {
  const o = ran(s, [[null, null]], { output }).apply as Extract<ApplyReply, { outcome: "applied" }>;
  return { apply: { outcome: "rolledBack", result: o.result, sentinels: [], error } };
};
const offer = (title: string, steps: Step[], more: Partial<Proposal> = {}): Proposal => ({ id: "p", title, steps, tier: 2, rows: [], status: "waiting", by: "claude-code", ...more });

// The two steps Ask offered for the "ms-gamingoverlay" pop-up, as registryCommand writes them.
const dvr = stepOf(made(registryCommand({ key: "HKCU\\System\\GameConfigStore", name: "GameDVR_Enabled", type: "dword", value: 0 })));
const cap = stepOf(made(registryCommand({ key: "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\GameDVR", name: "AppCaptureEnabled", type: "dword", value: 0 })));
const plain = (s: Step, does: string): Step => stepOf({ ...(s as Extract<Step, { kind: "command" }>).cmd, does });
const words = !new URLSearchParams(location.search).has("raw");
const A = words ? plain(dvr, "Stops Windows recording your games, so it no longer looks for Game Bar.") : dvr;
const B = words ? plain(cap, "Stops Game Bar capturing clips and screenshots.") : cap;
const policy: Step = { kind: "recipe", id: "gameRecording", params: { state: "off" } };
const long = stepOf(made(registryCommand({ key: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StuckRects3\\AdvancedConfigurationForMultipleDisplays\\SecondaryTaskbarPlacement", name: "ThisIsAVeryLongRegistryValueNameThatGoesOnAndOn", type: "string", value: "C:\\Users\\Jason\\AppData\\Local\\Packages\\Microsoft.Windows.ShellExperienceHost_cw5n1h2txyewy\\LocalState\\settings.dat" })));
const service = stepOf({ does: words ? "Stops Xbox's background service starting with Windows." : "Makes the XblGameSave service never start (disabled). It doesn't start or stop it now.", read: "Get-Service -Name 'XblGameSave' | Select-Object -Property Name, DisplayName, Status, StartType", run: "Set-Service -Name 'XblGameSave' -StartupType Disabled", touches: [{ kind: "service", name: "XblGameSave" }] });
const managed = `This PC is managed by a work or school (it is joined to a domain or enrolled in device management), so Rig won't 
change its policies. Ask whoever manages it.
At C:\\ProgramData\\Rig\\Commands\\records\\7aa113c247e26284907105eb13047efb\\7aa113c247e26284907105eb13047efb-run.ps1:3 
char:231
+ ... alue '.') { throw 'This PC is managed by a work or school (it is join ...
+                 ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
    + CategoryInfo          : OperationStopped: (This PC is mana...ver manages it.:String) [], RuntimeException
    + FullyQualifiedErrorId : This PC is managed by a work or school (it is joined to a domain or enrolled in device management), so Rig won't change its policies. Ask whoever manages it.`;
const denied = `Set-ItemProperty : Requested registry access is not allowed.
At C:\\ProgramData\\Rig\\Commands\\records\\2f0c\\2f0c-run.ps1:2 char:1
+ Set-ItemProperty -LiteralPath 'HKCU:\\System\\GameConfigStore' -Name 'Ga ...
+ ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
    + CategoryInfo          : PermissionDenied: (HKEY_CURRENT_USER\\System\\GameConfigStore:String) [Set-ItemProperty], SecurityException
    + FullyQualifiedErrorId : System.Security.SecurityException,Microsoft.PowerShell.Commands.SetItemPropertyCommand`;

const two = (more: Partial<Proposal> = {}) => offer("Turn off game recording", [A, B], more);
const card = (key: string) => [...demoCards, ...demoNativeCards].find((c) => c.key === key)!;
const shown = (key: string, more: Partial<Proposal> = {}) => ({ ...demoProposal(card(key)), by: "chat" as const, ...more });
const applied = (key: string): Partial<Proposal> => ({ outcomes: [{ apply: demoApply(card(key)) }] });
const ASK = "I keep getting a no ms game overlay thing when I open games";
const SAID = "The card below turns off Windows' game recording, which should stop the \"ms-gamingoverlay\" pop-up. Your edition of Windows doesn't come with Game Bar, so Windows keeps looking for it when a game starts.";

interface Scene { ask?: string; says?: string; p: Proposal; then?: [CardEnd, string]; hang?: boolean; web?: boolean }
const scenes: Record<string, () => Scene> = {
  "two-offer": () => ({ p: two() }),
  "two-ready": () => ({ p: two({ previews: [ready(A, ["1"]), null] }) }),
  "two-applying": () => ({ hang: true, p: two({ previews: [ready(A, ["1"]), null] }) }),
  "two-half": () => ({ p: two({ previews: [ready(A, ["1"]), ready(B, [null])], outcomes: [ran(A, [["1", "0"]]), null] }) }),
  "two-done": () => ({ p: two({ previews: [ready(A, ["1"]), ready(B, [null])], outcomes: [ran(A, [["1", "0"]]), ran(B, [[null, "0"]])] }), then: ["done", "Windows' game recording is off now, so games shouldn't bring up the pop-up any more. Close any game that's open, start it again and see."] }),
  "two-undone": () => ({ p: two({ previews: [ready(A, ["1"]), ready(B, [null])], outcomes: [undone(ran(A, [["1", "0"]])), undone(ran(B, [[null, "0"]]))] }) }),
  "two-failed": () => ({ p: two({ previews: [ready(A, ["1"]), null], outcomes: [failed(A, denied), null] }), then: ["failed", "That didn't work, and nothing was left half done: Windows didn't let Rig write that setting. The card below turns it off through Windows' own policy instead."] }),
  "two-skipped": () => ({ p: two({ skipped: [0], previews: [null, ready(B, [null])] }) }),
  "two-declined": () => ({ p: two({ status: "declined" }) }),
  managed: () => ({ p: offer("Turn off game recording", [policy], { previews: [ready(policy, [null])], outcomes: [failed(policy, managed)] }), then: ["failed", "That didn't work, and nothing changed. Windows says a work or school manages this PC, and only they can change this setting, so ask whoever looks after it."] }),
  recipe: () => ({ p: offer("Turn off game recording", [policy]) }),
  "recipe-ready": () => ({ p: offer("Turn off game recording", [policy], { previews: [ready(policy, [null])] }) }),
  "recipe-done": () => ({ p: offer("Turn off game recording", [policy], { previews: [ready(policy, [null])], outcomes: [ran(policy, [[null, "0"]])] }) }),
  tainted: () => ({ p: two({ tainted: true, previews: [ready(A, ["1"]), null] }) }),
  one: () => ({ ask: card("registry").ask, says: card("registry").says, p: { ...shown("registry"), previews: [null] } }),
  "one-ready": () => ({ ask: card("registry").ask, says: card("registry").says, p: shown("registry") }),
  "one-done": () => ({ ask: card("registry").ask, says: card("registry").says, p: shown("registry", applied("registry")) }),
  admin: () => ({ ask: card("firewall").ask, says: card("firewall").says, p: shown("firewall") }),
  "admin-done": () => ({ ask: card("firewall").ask, says: card("firewall").says, p: shown("firewall", applied("firewall")) }),
  "admin-no": () => ({ ask: card("firewall").ask, says: card("firewall").says, p: shown("firewall", { outcomes: [{ apply: { outcome: "declined" } }] }) }),
  limit: () => ({ ask: card("firewall").ask, says: card("firewall").says, p: shown("firewall", { outcomes: [{ apply: { outcome: "limit", until: soon() } }] }) }),
  red: () => ({ ask: card("uninstall").ask, says: card("uninstall").says, p: shown("uninstall") }),
  "red-done": () => ({ ask: card("uninstall").ask, says: card("uninstall").says, p: shown("uninstall", applied("uninstall")) }),
  "red-lowers": () => ({ ask: demoSafeModeCard.ask, says: demoSafeModeCard.says, p: { ...demoProposal(demoSafeModeCard), by: "chat" } }),
  refused: () => ({ ask: card("refused").ask, says: card("refused").says, p: shown("refused"), then: ["refused", "Rig never adds places for Defender to skip, whoever asks, so nothing changed. You can do it yourself in Windows Security, under Virus & threat protection."] }),
  stopped: () => ({ ask: card("rollback").ask, says: card("rollback").says, p: shown("rollback", applied("rollback")) }),
  native: () => ({ ask: card("firmware").ask, says: card("firmware").says, p: shown("firmware") }),
  "native-done": () => ({ ask: card("gpu").ask, says: card("gpu").says, p: shown("gpu", applied("gpu")) }),
  file: () => ({ ask: card("fileEdit").ask, says: card("fileEdit").says, p: shown("fileEdit") }),
  many: () => ({ ask: "make my games run better", says: "Four small changes free up a little for games. Each one is separate, so skip any you don't want.", p: offer("Free up Windows for games", [A, service, policy, long], { previews: [ready(A, ["1"]), ready(service, ["Manual"]), null, null], outcomes: [ran(A, [["1", "0"]]), null, null, null] }) }),
  long: () => ({ ask: "move the second taskbar", says: "This points the second screen's taskbar at its own settings.", p: offer("Use separate settings for the second screen's taskbar", [long], { previews: [ready(long, ["C:\\Users\\Jason\\AppData\\Local\\Microsoft\\Windows\\Shell\\DefaultLayouts.xml"])] }) }),
  web: () => ({ web: true, p: two() }),
  // What the demo's own undo answers, for a change that can't all be put back.
  "admin-undone": () => ({ ask: card("firewall").ask, says: card("firewall").says, p: shown("firewall", { outcomes: [{ apply: demoApply(card("firewall")), undo: demoUndo(card("firewall")) }] }) }),
};

const Said = ({ children }: { children: ReactNode }) => <div className="msg claude is-last"><div className="body">{children}</div></div>;
function Show({ name }: { name: string }) {
  const [s] = useState(() => scenes[name]());
  const act = () => (s.hang ? new Promise<void>(() => {}) : undefined);
  return (
    <div className="thread" data-state={name}>
      <div className="msg you"><div className="bubble">{s.ask ?? ASK}</div></div>
      <Said>
        <Answer text={s.says ?? SAID} />
        <ChangeCards proposal={s.p} previews={s.p.previews} outcomes={s.p.outcomes} tainted={s.p.tainted} pcName="Atlas" canApply={!s.web} onReviewFixes={act} onDecline={act} onCommandStep={act} onSkip={act} onUndoAll={act} onSteps={act} />
      </Said>
      {s.then && <><ReportLine text={reportLine(s.then[0])} fresh={false} /><Said><Answer text={s.then[1]} /></Said></>}
    </div>
  );
}

const state = new URLSearchParams(location.search).get("state");
document.documentElement.style.setProperty("--z", "1");
createRoot(document.getElementById("root")!).render(
  <div style={{ container: "page / inline-size" }}><main className="page chat-page" style={{ padding: "0 20px", margin: 0, boxSizing: "border-box" }}>
    <div className="chat-main">{(state ? [state] : Object.keys(scenes)).map((n) => <Show key={n} name={n} />)}</div>
  </main></div>,
);
Object.assign(window, { cardStates: Object.keys(scenes), demoPreview });
