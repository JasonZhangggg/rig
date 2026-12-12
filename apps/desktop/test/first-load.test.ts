// @vitest-environment node
// The Windows app's first screen loads only what it shows. three.js and Rig's 3D models come once a page draws one, and
// Anthropic's SDK once someone asks Rig something with their own key; either one back in the first load is hundreds of
// kilobytes for the window to read before Rig can show a word.
import { describe, expect, it } from "vitest";
import { firstLoadModules } from "../../../packages/ui/firstLoad";

describe("the app's first load", () => {
  it("leaves out the 3D views and Anthropic's SDK", async () => {
    const mods = await firstLoadModules(new URL("../vite.config.ts", import.meta.url).pathname, /index\.html$/);
    expect(mods.some((m) => /packages\/ui\/src\/App\.tsx$/.test(m))).toBe(true);
    expect(mods.some((m) => /packages\/core\/src\/startup\.ts$/.test(m))).toBe(true);
    expect(mods.filter((m) => /node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?three\//.test(m))).toEqual([]);
    expect(mods.filter((m) => /packages\/ui\/src\/(scene|boardScene|gpuScene|parts3d)\.ts$/.test(m))).toEqual([]);
    expect(mods.filter((m) => /@anthropic-ai\/sdk/.test(m))).toEqual([]);
  }, 180_000);
});
