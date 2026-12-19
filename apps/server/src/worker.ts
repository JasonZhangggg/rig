import { createApp } from "./app";
import type { Env } from "./env";
import { hourly } from "./scheduled";

const app = createApp();

export default {
  fetch: app.fetch,
  scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(hourly(env));
  },
} satisfies ExportedHandler<Env>;
