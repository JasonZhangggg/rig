// The demo PC's past Ask conversations, so the list of past chats has something in it.

import type { SavedChat } from "../chats";

const DAY = 864e5;

export function demoPastChats(machineId: string, name: string, now: number): SavedChat[] {
  const at = (days: number, mins = 0) => new Date(now - days * DAY + mins * 60_000).toISOString();
  return [
    {
      id: "demo-past-hot", machineId, title: "Is 85° too hot for my graphics card while gaming?", startedAt: at(3), updatedAt: at(3, 2),
      messages: [
        { id: "demo-past-hot-q", from: "you", text: "Is 85° too hot for my graphics card while gaming?" },
        {
          id: "demo-past-hot-a", from: "rig", sources: [{ label: `${name}'s readings`, kind: "Your PC" }],
          text: `No, 85° is warm but safe. Graphics cards slow themselves down only past about 90°, and ${name}'s stayed under that in every game this week.\n\nIf it starts running hotter or louder over the next few weeks, dust in the front filter is the usual cause.`,
        },
      ],
    },
    {
      id: "demo-past-restart", machineId, title: "Why did my PC restart by itself?", startedAt: at(8), updatedAt: at(8, 4),
      messages: [
        { id: "demo-past-restart-q", from: "you", text: "Why did my PC restart by itself?" },
        {
          id: "demo-past-restart-a", from: "rig", sources: [{ label: `${name}'s Windows events`, kind: "Your PC" }],
          text: `Windows wrote down that ${name} shut off without warning and didn't save a crash report first. That usually means it lost power for a moment rather than crashed.\n\nIf it happens again, check that the power cable is pushed all the way into the back of the PC and the wall. I'll check back in a week and tell you whether it happened again.`,
          watch: { id: "w-demo-restart", label: "sudden shutdowns", mode: "check" },
        },
      ],
    },
    {
      id: "demo-past-corrected", machineId, title: "Windows says a hardware error was corrected. Should I worry?", startedAt: at(14), updatedAt: at(14, 3),
      messages: [
        { id: "demo-past-corrected-q", from: "you", text: "Windows says a hardware error was corrected. Should I worry?" },
        {
          id: "demo-past-corrected-a", from: "rig", sources: [{ label: `${name}'s Windows events`, kind: "Your PC" }],
          text: `Not yet. That entry is from WHEA-Logger, the part of Windows that notes hardware errors. The processor caught a small error and fixed it itself, and it happened once in a month.\n\nIf it starts showing up every day, update the BIOS and turn off any overclock. I'll tell you if it comes back.`,
        },
      ],
    },
  ];
}
