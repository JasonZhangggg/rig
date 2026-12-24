import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { defineConfig, type Plugin } from "vitest/config";
import { testWorkers } from "../../tools/testWorkers";

const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };

// From Node 25 on, Node has a localStorage of its own that hides jsdom's, and without a file to back it, it's
// undefined. Turning it off lets the tests see jsdom's, as on Node 20 and 22.
const nodeStorage = Number(process.versions.node.split(".")[0]) >= 25 ? ["--no-experimental-webstorage"] : [];

// A `?url` import is a file Vite serves to the browser. Node can't load Vite's /@fs/ address, so in tests it's the
// file's own file:// address, and pdf.js can start its worker from it (test/manual-older-browsers.test.ts).
const fileUrls: Plugin = {
  name: "file-urls",
  enforce: "pre",
  load(id) {
    return id.endsWith("?url") ? `export default ${JSON.stringify(pathToFileURL(id.slice(0, -4)).href)};` : null;
  },
};

export default defineConfig({
  plugins: [fileUrls],
  define: { __RIG_VERSION__: JSON.stringify(version) },
  test: {
    ...testWorkers(), environment: "jsdom", css: false, setupFiles: ["./test/setup.ts"],
    poolOptions: { forks: { execArgv: nodeStorage }, threads: { execArgv: nodeStorage } },
  },
});
