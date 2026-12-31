import { agentsContract } from "./agents/contract";
import { crashesContract } from "./crashes/contract";
import { cronometerContract } from "./cronometer/contract";
import { daysContract } from "./days/contract";
import { googleCalContract } from "./google-cal/contract";
import { mapsContract } from "./maps/contract";
import { pluginsContract } from "./plugins/contract";
import { syncContract } from "./sync/contract";
import { tagContract } from "./tag/contract";
import { taskContract } from "./task/contract";
import { widgetsContract } from "./widgets/contract";

/** Every procedure the apps can call. */
export const appContract = {
  agents: agentsContract,
  crashes: crashesContract,
  cronometer: cronometerContract,
  days: daysContract,
  googleCal: googleCalContract,
  maps: mapsContract,
  plugins: pluginsContract,
  sync: syncContract,
  tags: tagContract,
  tasks: taskContract,
  widgets: widgetsContract,
};
