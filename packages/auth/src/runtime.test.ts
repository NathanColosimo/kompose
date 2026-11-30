import { expect, mock, test } from "bun:test";
import { ProxyTracerProvider, trace } from "@opentelemetry/api";
import { Effect } from "effect";

// Tracing is on; no query runs, so Postgres is never reached.
mock.module("@kompose/env", () => ({
  env: { DATABASE_URL: "postgres://localhost:1/unused" },
  traceExporter: { url: "http://localhost:1/unused" },
}));

const started: string[] = [];
const noop = new ProxyTracerProvider().getTracer("noop");
trace.setGlobalTracerProvider({
  getTracer: () => ({
    startActiveSpan: noop.startActiveSpan.bind(noop),
    startSpan: (name, options, context) => {
      started.push(name);
      return noop.startSpan(name, options, context);
    },
  }),
});
const { authRuntime } = await import("./runtime");

test("spans from Better Auth's hooks reach the OpenTelemetry provider", async () => {
  await authRuntime.runPromise(Effect.void.pipe(Effect.withSpan("auth hook")));

  expect(started).toContain("auth hook");
});
