// The sections of Settings, in order, the ones people change most first, all on one page. A new
// section is one entry here: the page, its side list and the Ctrl K search all read this list.

import type { ComponentType } from "react";
import type { Actions } from "../../state";
import { notifyLine } from "../../components/NotificationSettings";
import { AboutSection } from "./AboutSection";
import { AiSection } from "./AiSection";
import { AccountSection } from "./AccountSection";
import { AppSection } from "./AppSection";
import { AppearanceSection } from "./AppearanceSection";
import { DataSection } from "./DataSection";
import { NotificationsSection } from "./NotificationsSection";
import { PermissionsSection } from "./PermissionsSection";
import { UnitsSection } from "./UnitsSection";
import { UpdatesSection } from "./UpdatesSection";

export { SettingRow, SettingsGroup, sectionAnchor } from "./parts";
export { focusSection, onFocusSection, onSectionInView, peekFocusSection, sectionInView, setSectionInView, takeFocusSection } from "./focus";

export interface SettingsSectionDef {
  id: string;
  title: string;
  /** One line about the section, for Ctrl K search and a folded section's row. A function gets the machine's noun
   * ("PC" or "laptop"). */
  intro: string | ((word: string) => string);
  /** Shows the line under the section's heading too: only where it says something the settings under it don't. A
   * function gives a line of its own for the page, in place of the intro. */
  lineOnPage?: true | ((ctx: Actions) => string);
  /** Extra words that find this section in Ctrl K search. */
  keywords: string;
  /** Which small label it sits under in the Settings sidebar. */
  group: SettingsGroupId;
  /** Its 16px icon in the Settings sidebar, a path on a 20px grid. */
  icon: string;
  /** Leave out to always show. */
  show?: (ctx: Actions) => boolean;
  Body: ComponentType;
}

export type SettingsGroupId = "prefs" | "device" | "account" | "about";
/** The labels over the groups in the Settings sidebar. About sits on its own at the end, with no label. */
export const groupLabel = (g: SettingsGroupId, word: string): string | null => ({ prefs: "Preferences", device: `This ${word}`, account: "Account", about: null })[g];

/** A section's line under its title, for this machine. */
export const introOf = (s: SettingsSectionDef, word: string) => (typeof s.intro === "function" ? s.intro(word) : s.intro);

export const settingsSections: SettingsSectionDef[] = [
  { id: "ai", title: "AI", group: "prefs", icon: "M10 3.5l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z", intro: "How Rig's AI runs on this device.", keywords: "ai claude mcp api key anthropic claude code claude desktop model assistant chat ask sign in subscription console token", show: ({ host }) => !!host.ai, Body: AiSection },
  { id: "appearance", title: "Appearance", group: "prefs", icon: "M10 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM10 3v14M10 6.5h5.5M10 10h7M10 13.5h5.5", intro: "Saved on this device.", lineOnPage: true, keywords: "appearance look theme dark mode light mode night color colour colors color blind colorblind color blindness tell apart chrome graphite walnut ink forest plum page background warm stone mist corners rounded square density compact spacing text size bigger larger font zoom motion animation reduce reset", Body: AppearanceSection },
  { id: "units", title: "Units", group: "prefs", icon: "M8.5 4.5a1.5 1.5 0 0 1 3 0v7.1a3 3 0 1 1-3 0zM10 9v5", intro: "How temperatures show on every screen.", keywords: "units temperature celsius fahrenheit degrees °c °f", Body: UnitsSection },
  { id: "notifications", title: "Notifications", group: "prefs", icon: "M5.5 13.5V9a4.5 4.5 0 0 1 9 0v4.5l1.5 1.5h-12zM8.5 17.5h3", intro: "Which problems Rig alerts you about on this device.", lineOnPage: ({ client }) => notifyLine(client.kind === "desktop"), keywords: "notifications alerts alert notify warnings windows hot temperature fan stopped drive full disk space wearing recording finished logs", Body: NotificationsSection },
  { id: "app", title: "App", group: "device", icon: "M3 4.5h14v11H3zM3 8h14M5.5 6.2h.01M7.5 6.2h.01", intro: (word) => `How the Rig app runs on this ${word}.`, keywords: "app startup start with windows launch login autostart close closed closing quit exit tray icon clock background keep watching", show: ({ host }) => !!host.autostart, Body: AppSection },
  { id: "updates", title: "Updates", group: "device", icon: "M10 3.5v9M6.5 9 10 12.5 13.5 9M4 16.5h12", intro: "Which version of Rig this is, and getting the newest one.", keywords: "update updates upgrade new version newest latest install check release download", show: ({ host }) => !!host.updates, Body: UpdatesSection },
  { id: "permissions", title: "Permissions", group: "device", icon: "M10 3l6 2.5v4c0 3.6-2.5 6.3-6 7.5-3.5-1.2-6-3.9-6-7.5v-4z", intro: "How Rig acts in your apps, and the steps you let it take without asking.", lineOnPage: true, keywords: "permissions computer use apps drive control click mode ask every time auto plan only always allow revoke allow deny never touch", show: ({ client }) => !!client.computer, Body: PermissionsSection },
  { id: "account", title: "Account", group: "account", icon: "M10 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4.5 17a5.5 5.5 0 0 1 11 0", intro: "Who's signed in.", keywords: "account sign in sign out email delete remove", Body: AccountSection },
  { id: "data", title: "Your data", group: "account", icon: "M4 5.5C4 4.4 6.7 3.5 10 3.5s6 .9 6 2-2.7 2-6 2-6-.9-6-2zM4 5.5v9c0 1.1 2.7 2 6 2s6-.9 6-2v-9M4 10c0 1.1 2.7 2 6 2s6-.9 6-2", intro: "A copy of everything Rig keeps for you.", lineOnPage: true, keywords: "data download export backup json history copy", show: ({ client }) => !!client.exportData, Body: DataSection },
  { id: "about", title: "About", group: "about", icon: "M10 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM10 9v4.5M10 6.5v.01", intro: "Which version of Rig this is, and its logs.", keywords: "about version release build number server logs log rig.log folder file open debug troubleshoot bug report support", Body: AboutSection },
];
