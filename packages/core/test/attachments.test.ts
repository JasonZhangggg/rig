// Pictures and files on a question, as Rig keeps and sends them.
import { describe, expect, it } from "vitest";
import { ATTACH_LIMITS, attachProblem, attachWords, chatRequest, chatTitle, cleanAttachments, keepText, shortName, type Attachment, type ChatMessage } from "../src/index";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const shot: Attachment = { name: "error.png", kind: "image", type: "image/png", size: 70, data: PNG };

describe("attachments", () => {
  it("takes pictures and text files, and says plainly why it won't take others", () => {
    expect(attachProblem("crash.log", "", 2000)).toBeNull();
    expect(attachProblem("Screenshot.png", "image/png", 300_000)).toBeNull();
    expect(attachProblem("settings.ini", "", 100)).toBeNull();
    expect(attachProblem("setup.exe", "application/x-msdownload", 1000)).toBe("Rig can read pictures and text files such as logs and settings files. setup.exe is neither.");
    expect(attachProblem("huge.log", "text/plain", ATTACH_LIMITS.textBytes + 1)).toMatch(/^huge\.log is too big for Rig to read \(4 MB\)/);
  });

  it("keeps the end of a long text, where a log's newest lines are", () => {
    const kept = keepText(`${"x".repeat(ATTACH_LIMITS.textChars)}\nthe last line`);
    expect(kept.cut).toBe(true);
    expect(kept.text.endsWith("the last line")).toBe(true);
    expect(kept.text).toHaveLength(ATTACH_LIMITS.textChars);
    expect(attachWords({ kind: "text", size: 300_000, cut: true })).toBe("Text · 293 KB, the end kept");
    expect(attachWords({ kind: "image", size: 1_572_864 })).toBe("Picture · 1.5 MB");
  });

  it("drops what a stored chat holds that isn't a real attachment", () => {
    const got = cleanAttachments([
      shot,
      { ...shot, data: "<script>" },
      { ...shot, type: "image/svg+xml" },
      { name: "a.log", kind: "text", type: "text/plain", size: 3, data: "ok\u0000\u0007!" },
      "nonsense",
    ]);
    expect(got.map((a) => a.name)).toEqual(["error.png", "a.log"]);
    expect(got[1].data).toBe("ok!");
    expect(cleanAttachments(Array(6).fill(shot))).toHaveLength(ATTACH_LIMITS.perMessage);
  });

  it("shortens a name to its file, keeping its ending", () => {
    expect(shortName("C:\\Users\\jason\\Documents\\My Games\\crash.log")).toBe("crash.log");
    expect(shortName("a very long screenshot name from the snipping tool of windows.png", 30)).toBe("a very long screenshot na….png");
  });

  it("sends a question's attachments with the chat, and names a chat that is only a picture by it", () => {
    const history: ChatMessage[] = [{ id: "q1", from: "you", text: "", attachments: [shot] }];
    expect(chatRequest("pc", history).messages[0]).toEqual({ from: "you", text: "", attachments: [shot] });
    expect(chatTitle(history)).toBe("error.png");
    // Rig's own messages never carry any.
    expect(chatRequest("pc", [{ id: "a", from: "rig", text: "x", attachments: [shot] }]).messages[0]).toEqual({ from: "rig", text: "x" });
  });
});
