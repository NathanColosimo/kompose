// Worker entry for the magic box parser (see use-magic-task.ts). It lives
// here so the bundler can resolve `new URL("./task-parser.worker.ts")`.
import { serve } from "@kompose/task-parser/worker";

declare const self: DedicatedWorkerGlobalScope | SharedWorkerGlobalScope;

if ("onconnect" in self) {
  self.addEventListener("connect", ({ ports: [port] }) => serve(port));
} else {
  serve(self);
}
