import { defineConfig } from "vitest/config";
import { testWorkers } from "../../tools/testWorkers";
export default defineConfig({ test: { environment: "node", ...testWorkers() } });
