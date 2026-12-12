// The website's first screen loads only what it shows. three.js and Rig's 3D models come once a page draws one, and
// Anthropic's SDK once someone asks Rig something; either one back in the first load adds hundreds of kilobytes that
// every page waits on before it can show a word.
import { describe, expect, it } from "vitest";
import { firstLoadModules } from "../../../packages/ui/firstLoad";

describe("the website's first load", () => {
  it("leaves out the 3D views, Anthropic's SDK and the demo's PCs", async () => {
    const mods = await firstLoadModules(new URL("../vite.config.ts", import.meta.url).pathname, /app\/index\.html$/);
    // The app itself is there, so the check is looking at the right chunks.
    expect(mods.some((m) => /packages\/ui\/src\/App\.tsx$/.test(m))).toBe(true);
    expect(mods.some((m) => /packages\/core\/src\/startup\.ts$/.test(m))).toBe(true);
    expect(mods.filter((m) => /node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?three\//.test(m))).toEqual([]);
    expect(mods.filter((m) => /packages\/ui\/src\/(scene|boardScene|gpuScene|parts3d)\.ts$/.test(m))).toEqual([]);
    expect(mods.filter((m) => /@anthropic-ai\/sdk/.test(m))).toEqual([]);
    expect(mods.filter((m) => /packages\/core\/src\/demo\//.test(m))).toEqual([]);
  }, 180_000);
});
