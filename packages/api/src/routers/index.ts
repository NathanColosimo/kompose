import type { RouterClient } from "@orpc/server";
import { app } from "..";

export const appRouter = app.router({
  agents: app.agents.lazy(async () => ({
    default: (await import("./agents/router")).agentsRouter,
  })),
  crashes: app.crashes.lazy(async () => ({
    default: (await import("./crashes/router")).crashesRouter,
  })),
  cronometer: app.cronometer.lazy(async () => ({
    default: (await import("./cronometer/router")).cronometerRouter,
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

export type AppRouterClient = RouterClient<typeof appRouter>;
