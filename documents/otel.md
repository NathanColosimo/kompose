# OpenTelemetry

## Architecture Overview

All tracing lives server-side. Web and native use an `x-request-start` header for network latency measurement, avoiding client SDK bundle cost and cross-origin exporter requests.

```
Client (web/native)
  │  x-request-start: Date.now()
  │  traceparent: 00-{traceId}-{spanId}-01 (native)
  ▼
Next.js API route (apps/web/src/app/api/rpc/[[...rest]]/route.ts)
  │  ← reads x-request-start, sets network.latency_ms on active span
  │  ← createContext (auth session resolution, traced)
  ▼
oRPC handler
  │  ← ORPCInstrumentation auto-creates handler/middleware spans
  ▼
Effect.fn spans
  │  ← each service method is wrapped in Effect.fn("Service.method")
  │  ← all spans flow through the same global TracerProvider
  ▼
ExportSpanProcessor (a BatchSpanProcessor) → OTLPTraceExporter → Axiom (or Jaeger)
```

---

## Backend Telemetry

**File:** `packages/api/src/telemetry.ts`

### Components

1. **`TracerProvider`** (`@opentelemetry/sdk-trace`) — the single global provider, with a `BatchSpanProcessor` and `OTLPTraceExporter`. `telemetry.ts` also registers the async-hooks context manager, W3C `traceparent` propagation, and `ORPCInstrumentation` for automatic oRPC handler/middleware spans. It records every span (`AlwaysOnSampler`). The SDK's default follows the caller's `traceparent`, and an outside caller can send one marked "not sampled", which leaves no request span. WHOOP's webhook calls left none in Axiom while their `Webhook.work` traces arrived.
2. **Effect `layerGlobal` from `@effect/opentelemetry/OtelTracer`** — bridges `Effect.fn` spans into the same global `TracerProvider` so oRPC and Effect spans share parent-child links. It is `TelemetryLive` in `@kompose/db` (see [Effect telemetry layer](#effect-telemetry-layer)).
3. **`ExportSpanProcessor`** — a `BatchSpanProcessor` subclass that strips noisy Next.js internal attributes (`next.span_name`, `next.span_type`) and, on Vercel, flushes when a request's root span (or an `after()` job's `CONSUMER` root) ends (see [Flushing before Vercel freezes the instance](#flushing-before-vercel-freezes-the-instance)).

### Exporter priority

`traceExporter` in `@kompose/env` picks the target. It is the one place that decides whether tracing is on: `telemetry.ts` registers the provider with it, and `TelemetryLive` is empty without it.

| Priority | Source | Target |
|----------|--------|--------|
| 1 | `OTEL_EXPORTER_OTLP_ENDPOINT` | Local endpoint (e.g. Jaeger at `http://localhost:4318`) |
| 2 | `AXIOM_API_TOKEN` + `AXIOM_DATASET` | Axiom remote backend |
| 3 | Neither set | Tracing disabled (no-op) |

### Resource attributes

The resource is the OTel default (`telemetry.sdk.*`) plus `service.name`. No resource detectors run, so there are no host/process/runtime attributes adding noise without actionable value.

### Why not NodeSDK

`@opentelemetry/sdk-node` statically imports every exporter it can build from env vars (gRPC, protobuf, Prometheus, Zipkin) plus the logs and metrics SDKs. That put ~540 KB into the `/api/rpc` server bundle (2.67 MB → 2.13 MB without it). The API runs on Node 26 on Vercel; every cold start loads the server bundle. Wiring the provider by hand halved `register instrumentation` locally (~21 ms → ~10 ms) and saves ~8 MB RSS per instance. Keep new OTel imports to the specific packages, not `sdk-node` or the `@effect/opentelemetry` barrel (import `@effect/opentelemetry/OtelTracer`).

Next bundles `instrumentation.ts` apart from the routes, so a module that both `telemetry.ts` and a route import is loaded twice in that route's function. Keep `telemetry.ts` to the OTel SDK: it doesn't import `effect`, and no route imports it. When `runtime.ts` imported `TelemetryLive` from it, a cold `/api/rpc` function loaded a second copy of the SDK, and instrumentation loaded its own copy of `effect`: 4.84 MB of JavaScript against 4.43 MB now (a local production build, instrumentation plus the route module).

### Effect telemetry layer

`TelemetryLive` is exported from `@kompose/db`, next to `runtimeMemoMap`, because every `ManagedRuntime` in the process needs both and `@kompose/auth` can't import `@kompose/api`. Each runtime merges it into its layer:

```ts
// packages/api/src/runtime.ts
const AppLayer = Layer.mergeAll(DatabaseLive, TaskService.layer, /* ... */, TelemetryLive);
// packages/auth/src/runtime.ts
export const authRuntime = ManagedRuntime.make(Layer.merge(DatabaseLive, TelemetryLive), { memoMap: runtimeMemoMap });
```

A runtime without it records its spans with Effect's own tracer, which exports nothing. `authRuntime` had none, so the token refresh and the unlink cleanup that Better Auth's hooks run left no spans.

An Effect span with no Effect parent takes the active OpenTelemetry span as its parent, when that span was made active outside Effect. That is how a span from `authRuntime` lands under the Better Auth span of the hook that ran it (see [Better Auth hooks](#better-auth-hooks)). A span that another Effect fiber made active is skipped: calling `authRuntime` straight from an `appRuntime` handler, with no Better Auth span in between, would start a new trace.

When no exporter is configured, `TelemetryLive` resolves to `Layer.empty` — everything no-ops gracefully.

---

## Next.js Instrumentation Hook

**File:** `apps/web/src/instrumentation.ts`

```ts
export async function register() {
  await import("@kompose/api/telemetry");
}
```

This ensures the `TracerProvider` is registered at Next.js server startup, **before** Next.js creates its internal root spans (e.g. `BaseServer.handleRequest`, `resolve page components`). Without this, those root spans are created against a no-op provider and never exported, causing "missing parent span" issues in the OTel backend.

---

## Next.js Fetch Auto-Instrumentation

Next.js auto-instruments `fetch()` when it detects a global `TracerProvider`, creating a span per fetch call with the full URL (including query params). This causes high cardinality in the OTel backend.

**Disabled via:** `NEXT_OTEL_FETCH_DISABLED=1` in `.env`

We rely on `Effect.fn` spans for HTTP call observability instead.

---

## Trace Hierarchy

### Effect-based routers (tasks, tags, google-cal)

```
BaseServer.handleRequest (Next.js internal)
└── POST /api/rpc/[[...rest]] (Next.js internal)
    └── handler (ORPCInstrumentation)
        ├── middleware.decorated (ORPCInstrumentation)
        ├── middleware.ratelimit (ORPCInstrumentation)
        ├── validate_input (ORPCInstrumentation)
        ├── handler (ORPCInstrumentation)
        │   ├── GoogleCalendarCacheService.getCachedEvents (Effect.fn)
        │   ├── getGoogleCalendar → getLinkedAccessToken (Effect.fn, cache miss only)
        │   ├── GoogleCalendar.listEvents (Effect.fn via google-cal client)
        │   └── GoogleCalendarCacheService.setCachedEvents (Effect.fn)
        └── validate_output (ORPCInstrumentation)
```

### Better Auth hooks

Better Auth traces its own routes, hooks and database calls (scope `better-auth`). The Effect code its hooks run on `authRuntime` (`OAuthTokens.refreshExpiring`, the unlink cleanup) appears under the hook's span, whether the request came through `/api/auth` or through an oRPC handler that asks Better Auth for a token:

```
getLinkedAccessToken (Effect.fn, in an oRPC handler)
└── POST /get-access-token (better-auth)
    └── hook before /get-access-token plugin:plugin-oauth-tokens (better-auth)
        └── OAuthTokens.refreshExpiring (Effect.fn)
            └── <database name> (one per query, from @effect/sql-pg)
```

### SSE endpoint (sync)

The sync endpoint returns a long-lived `AsyncGenerator` for Server-Sent Events. The Next.js parent span (`BaseServer.handleRequest`) stays open for the connection lifetime (up to 11 minutes). Child spans finish and flush earlier, so the parent may appear "missing" in the OTel backend until the SSE connection closes.

---

## Network Latency Measurement

There is no client-side OTel SDK: Axiom's ingest endpoint sends no CORS headers, an SDK would add bundle size, and stitching browser spans to server spans suffers from clock skew. Instead, both web and native inject a lightweight header:

### Client side

**Web** (`apps/web/src/utils/orpc.ts`):
```ts
headers: async () => {
  if (typeof window !== "undefined") {
    return { "x-request-start": Date.now().toString() };
  }
  // SSR — forward existing headers
  const { headers } = await import("next/headers");
  return Object.fromEntries(await headers());
},
```

**Native** (`apps/native/utils/orpc.ts`):
```ts
headers.set("x-request-start", Date.now().toString());
```

### Server side

**File:** `apps/web/src/app/api/rpc/[[...rest]]/route.ts`

Reads `x-request-start`, computes one-way latency (subject to clock skew), and sets two span attributes:

| Attribute | Value | Purpose |
|-----------|-------|---------|
| `client.request_start` | ISO timestamp | When the client sent the request |
| `network.latency_ms` | `Date.now() - clientMs` | Estimated one-way network latency |

### Distributed tracing correlation

**Native:** Injects a `traceparent` header via `generateTraceparent()` (UUID v7-based) so server traces link back to the client request.

**Web:** The browser client sets `x-request-start` but does not inject `traceparent`; the server starts the request trace.

---

## Environment Variables

| Variable | Required | Location | Purpose |
|----------|----------|----------|---------|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | No | `packages/env` | Local OTLP endpoint (e.g. Jaeger). Takes priority over Axiom |
| `AXIOM_API_TOKEN` | No | `packages/env` | Axiom API token for production tracing |
| `AXIOM_DATASET` | No | `packages/env` | Axiom dataset name |
| `NEXT_OTEL_FETCH_DISABLED` | No | `apps/web/.env` | Set to `1` to disable Next.js fetch auto-instrumentation |

All OTel env vars are server-only (no `NEXT_PUBLIC_` prefix). When neither `OTEL_EXPORTER_OTLP_ENDPOINT` nor `AXIOM_*` are set, tracing is entirely disabled.

---

## Flushing before Vercel freezes the instance

Vercel freezes a function instance as soon as it responds, and `BatchSpanProcessor` exports on a 5 s timer. A batch still buffered at that point waits for the instance's next request, or is lost when the instance shuts down without one. Cold instances often serve only a request or two (a dashboard load after idle boots about one per parallel request), so before this most of their spans, including most root spans, never reached Axiom, and spans that did arrive were ingested minutes late.

On Vercel (`VERCEL=1`), `ExportSpanProcessor` flushes when a request's root span ends: a `SERVER` span with no local parent, including one parented by a remote `traceparent`. It asks Vercel to wait for that flush when the span starts: `waitUntil` (`@vercel/functions`) gets a promise that settles once the span has ended and its export has finished, and Vercel keeps the invocation alive until then.

Asking when the span ends is too late. Next ends the request span just after the response is sent (0.1–0.9 ms after, in a local production build), and Vercel can freeze the instance as soon as the response is sent with nothing left to wait for. An export frozen midway fails with a timeout when the instance next wakes (`OTEL_FLUSH_FAILED`), and its spans are late or lost. Cold instances were hit most, because their first export has to open a connection: over one day, 185 of 384 API requests left no root span in Axiom.

Boot spans (`register instrumentation`, `load route module`) are buffered by then and go out in the same export. Work in `after()` runs once that flush has started, so it gets a root `CONSUMER` span, which flushes the same way (a webhook's `Webhook.work`). `CONSUMER` rather than `SERVER` keeps it out of the dashboards, which count `server` spans as requests. Elsewhere (local dev) nothing changes: the batch exports on its timer.

Flushes are coalesced: at most one export runs, with one more queued for spans that end meanwhile. The OTLP exporter drops batches beyond 30 concurrent exports, which a flush per request could reach on a busy instance with a slow export (40 concurrent requests against a 1.5 s export peaked at 2 in flight). Each flush also waits on the exporter's own `forceFlush()`: the processor's only waits for batches it starts, not an automatic export (at 512 buffered spans) already sending, which can carry the request's spans. A failed export is logged as `OTEL_FLUSH_FAILED`.

`waitUntil` from `@vercel/functions` rather than Next's `after()`: span processors run inside Next's tracing code, where `after()` has no request scope to attach to, while `waitUntil` reads Vercel's request context from a global.

---

## Axiom Trace Explorer Dashboard

**Prod:** [Kompose Traces](https://app.axiom.co/kompose-i1rh/dashboards/efNB7rBxQm5oP4aNdY) (`kompose-api-prod`)
**Local:** [Kompose Traces](https://app.axiom.co/kompose-i1rh/dashboards/Vz0qGWifmO9IvNMsQE) (`kompose-api-local`)
**Source:** `documents/axiom-trace-explorer.dashboard.json`

A Vercel-log-style request explorer designed for operational debugging. Shows one row per HTTP request (not per span) ordered by most recent, with exact endpoint paths, status codes, and trace drill-down.

### Features

- **Request Log (LogStream):** Chronological list of all server requests. Each row shows method, exact endpoint path (extracted from `['attributes.custom']['http.target']`, query params stripped), status code, duration, network latency, and trace ID. Click a trace ID to see the full span waterfall.
- **SmartFilter controls:** Filter by endpoint (dynamic APL dropdown), status class (2xx/3xx/4xx/5xx), or search by trace ID.
- **Stats row:** Request count, error rate %, p95 latency (ms), error count. SSE `sync/events` connections are excluded from latency calculations.
- **TimeSeries:** Request rate and error rate over time.

### APL field paths

Dashboard queries filter to `kind == "server"` spans (one per HTTP request). Custom OTel attributes live in the `attributes.custom` map field and are accessed via bracket notation:

| Field | APL access | Example value |
|-------|------------|---------------|
| Exact URL | `['attributes.custom']['http.target']` | `/api/rpc/tasks/list?nxtPrest=...` |
| Status code | `['attributes.custom']['http.status_code']` | `200` |
| HTTP method | `['attributes.custom']['http.method']` | `POST` |
| Network latency | `['attributes.custom']['network.latency_ms']` | `68` |

Endpoint extraction strips the query params: `extract("^([^?]+)", 1, tostring(['attributes.custom']['http.target']))`.

### Updating the dashboard

Edit `documents/axiom-trace-explorer.dashboard.json`, then deploy via the Axiom v2 API:

```bash
BODY=$(jq '{dashboard: (. | del(.id, .version, .createdAt, .updatedAt, .createdBy, .updatedBy) | .refreshTime = 60)}' documents/axiom-trace-explorer.dashboard.json)
curl -X POST -H "Authorization: Bearer $AXIOM_TOKEN" -H "X-Axiom-Org-Id: kompose-i1rh" -H "Content-Type: application/json" -d "$BODY" "https://api.axiom.co/v2/dashboards"
# Note: The v2 API creates a new dashboard (no in-place update). Delete the old one from the Axiom UI afterwards.
```
