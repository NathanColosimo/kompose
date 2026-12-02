import type { RouterClient } from "@orpc/server";
import { implement } from "@orpc/server";
import type { Context } from "../context";
import { sendPublicErrors } from "../errors";
import { agentsContract } from "./agents/contract";
import { daysContract } from "./days/contract";
import { googleCalContract } from "./google-cal/contract";
import { mapsContract } from "./maps/contract";
import { pluginsContract } from "./plugins/contract";
import { syncContract } from "./sync/contract";
import { tagContract } from "./tag/contract";
import { taskContract } from "./task/contract";
import { widgetsContract } from "./widgets/contract";

const appContract = {
  agents: agentsContract,
  days: daysContract,
  googleCal: googleCalContract,
  maps: mapsContract,
  plugins: pluginsContract,
  sync: syncContract,
  tags: tagContract,
  tasks: taskContract,
  widgets: widgetsContract,
};

const app = implement(appContract).$context<Context>().use(sendPublicErrors);

export const appRouter = app.router({
  agents: app.agents.lazy(async () => ({
    default: (await import("./agents/router")).agentsRouter,
  })),
  days: app.days.lazy(async () => ({
    default: (await import("./days/router")).daysRouter,
  })),
  googleCal: app.googleCal.lazy(async () => ({
    default: (await import("./google-cal/router")).googleCalRouter,
  })),
  maps: app.maps.lazy(async () => ({
    default: (await import("./maps/router")).mapsRouter,
  })),
  plugins: app.plugins.lazy(async () => ({
    default: (await import("./plugins/router")).pluginsRouter,
  })),
  sync: app.sync.lazy(async () => ({
    default: (await import("./sync/router")).syncRouter,
  })),
  tags: app.tags.lazy(async () => ({
    default: (await import("./tag/router")).tagRouter,
  })),
  tasks: app.tasks.lazy(async () => ({
    default: (await import("./task/router")).taskRouter,
  })),
  widgets: app.widgets.lazy(async () => ({
    default: (await import("./widgets/router")).widgetsRouter,
  })),
});

export type AppRouter = typeof appRouter;
export type AppRouterClient = RouterClient<typeof appRouter>;
