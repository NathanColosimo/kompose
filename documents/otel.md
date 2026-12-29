# OpenTelemetry

All tracing is on the server. One global `TracerProvider`
(`packages/api/src/telemetry.ts`) takes the web server's span for each request
(`apps/web/server/plugins/telemetry.ts`), those of `ORPCInstrumentation`
(handler and middleware spans) and every `Effect.fn("Service.method")`, and
exports them over OTLP to Axiom, or to a local endpoint such as Jaeger.

## Setup

- **Whether tracing is on is decided in one place:** `traceExporter` in
  `@kompose/env`. `OTEL_EXPORTER_OTLP_ENDPOINT` wins (a local endpoint, e.g.
  `http://localhost:4318`); otherwise `AXIOM_API_TOKEN` + `AXIOM_DATASET`;
  with neither, tracing is off and everything is a no-op. All three are
  server-only.
- **Every span is recorded** (`AlwaysOnSampler`). The SDK's default follows
  the caller's `traceparent`, and an outside caller can send one marked
  "not sampled", which leaves no request span. WHOOP's webhook calls left
  none in Axiom while their `Webhook.work` traces arrived.
- **No resource detectors run.** The resource is the OTel default plus
  `service.name`.
- **`ExportSpanProcessor`** is a `BatchSpanProcessor` that on Vercel flushes
  when a request ends (see [Flushing](#flushing-before-vercel-freezes-the-instance)).
- **No span per outside `fetch()`.** The `Effect.fn` spans cover those calls.

### Why not NodeSDK

`@opentelemetry/sdk-node` statically imports every exporter it can build
from env vars (gRPC, protobuf, Prometheus, Zipkin) plus the logs and metrics
SDKs. That put about 540 KB into the `/api/rpc` server bundle, which every
cold start loads. Wiring the provider by hand halved `register
instrumentation` locally (about 21 ms to 10 ms) and saves about 8 MB RSS per
instance.

- Keep new OTel imports to the specific packages, not `sdk-node` or the
  `@effect/opentelemetry` barrel (import `@effect/opentelemetry/OtelTracer`).
- **Keep `telemetry.ts` to the OTel SDK.** Nitro loads its plugins before the
  first request, for pages too, so an import here slows every cold start.

### Effect telemetry layer

`TelemetryLive` (`layerGlobal` from `@effect/opentelemetry/OtelTracer`)
sends Effect spans to the global provider, so oRPC and Effect spans share
parents. It is exported from `@kompose/db`, next to `runtimeMemoMap`,
because every `ManagedRuntime` in the process needs both and `@kompose/auth`
can't import `@kompose/api`.

- **Every runtime merges it into its layer** (`appRuntime`, `authRuntime`).
  A runtime without it records its spans with Effect's own tracer, which
  exports nothing: `authRuntime` once had none, and the token refresh and
  unlink cleanup left no spans.
- **Parents.** An Effect span with no Effect parent takes the active
  OpenTelemetry span as its parent, when that span was made active outside
  Effect. That is how a span from `authRuntime` lands under the Better Auth
  span of the hook that ran it. A span another Effect fiber made active is
  skipped: calling `authRuntime` straight from an `appRuntime` handler, with
  no Better Auth span in between, would start a new trace.
- With no exporter configured it is `Layer.empty`.

## What a trace looks like

- A request: the web server's root span, then the oRPC handler and middleware
  spans, then one span per service method.
- Better Auth traces its own routes, hooks and database calls (scope
  `better-auth`). The Effect code its hooks run (`OAuthTokens.refreshExpiring`,
  the unlink cleanup) appears under the hook's span.
- **The SSE stream** (`sync.events`): the request's span ends when the stream
  opens. The stream stays open up to 11 minutes, so `sync.connection` is its
  own root span too.
- **A webhook's work** can go on after its request's spans have been flushed,
  so it is its own root span, `Webhook.work`, of kind `CONSUMER`.
  `CONSUMER` rather than `SERVER` keeps it out of the dashboards, which
  count `server` spans as requests.
- **A crash screen** in a signed-in web or desktop window reports itself with
  `crashes.report`. The error, its stacks, the page and the browser are in the
  `events` of a span named `APP_CRASH`:
  `['kompose-api-prod'] | where name == 'APP_CRASH' | project _time, events`.

## Network latency without a client SDK

There is no OTel SDK in the web or native app: Axiom's ingest endpoint sends
no CORS headers, an SDK adds bundle size, and stitching browser spans to
server spans suffers from clock skew.

- Both clients send `x-request-start: Date.now()` (`utils/orpc.ts` in each
  app). The RPC route reads it and sets `client.request_start` and
  `network.latency_ms` on the request span: one-way latency, subject to
  clock skew.
- Neither the browser nor the native app creates a `traceparent`. Only create
  one for a span the client exports. Otherwise the web server and the oRPC
  handler both use the missing span as their parent, disconnecting the two
  spans.

## Flushing before Vercel freezes the instance

Vercel freezes a function instance as soon as it responds, and
`BatchSpanProcessor` exports on a 5 s timer. A batch still buffered then
waits for the instance's next request, or is lost when the instance shuts
down without one. Cold instances often serve only a request or two, so
before this most of their spans never reached Axiom, or arrived minutes
late.

- **On Vercel (`VERCEL=1`), `ExportSpanProcessor` flushes when a request's
  root span ends:** a `SERVER` span with no local parent, including one
  parented by a remote `traceparent`. A `CONSUMER` root (a webhook's work, an
  SSE stream) flushes the same way.
- **It asks Vercel to wait when the span starts, not when it ends.**
  `waitUntil` (`@vercel/functions`) gets a promise that settles once the
  span has ended and its export has finished. Once the response is sent it is
  too late: Vercel can freeze the instance at once. An export frozen midway
  fails with a timeout when the instance next wakes (`OTEL_FLUSH_FAILED`).
- **Flushes are coalesced:** at most one export runs, with one more queued
  for spans that end meanwhile. The OTLP exporter drops batches beyond 30
  concurrent exports, which a flush per request could reach on a busy
  instance with a slow export.
- **Each flush also waits on the exporter's own `forceFlush()`.** The
  processor's waits only for batches it starts, not for an automatic export
  (at 512 buffered spans) already sending, which can carry the request's
  spans.
- Elsewhere (local dev) nothing changes: the batch exports on its timer.

## Axiom dashboard

- Prod: [Kompose Traces](https://app.axiom.co/kompose-i1rh/dashboards/efNB7rBxQm5oP4aNdY) (`kompose-api-prod`)
- Local: [Kompose Traces](https://app.axiom.co/kompose-i1rh/dashboards/Vz0qGWifmO9IvNMsQE) (`kompose-api-local`)
- Source: `documents/axiom-trace-explorer.dashboard.json`

One row per HTTP request, not per span: the queries filter to
`kind == "server"`. SSE `sync/events` connections are left out of the
latency numbers.

Custom attributes live in the `attributes.custom` map and are read with
brackets:

| Field | APL |
|-------|-----|
| URL | `['attributes.custom']['http.target']` |
| Status code | `['attributes.custom']['http.status_code']` |
| HTTP method | `['attributes.custom']['http.method']` |
| Network latency | `['attributes.custom']['network.latency_ms']` |

The endpoint is the URL without its query:
`extract("^([^?]+)", 1, tostring(['attributes.custom']['http.target']))`.

To ask a question the dashboard doesn't answer, use the `axiom` CLI:

```bash
axiom query "['kompose-api-prod'] | where name == 'orpc.tasks/list' | summarize count(), avg(toreal(duration / 1us) / 1000.0)" \
  --start-time <UTC> --end-time <UTC> -f json --no-spinner
```

- Each API call has a span named `orpc.<router>/<procedure>`.
- `duration` is a timespan; the division above gives milliseconds.

To change the dashboard, edit the JSON and deploy it with the Axiom v2 API.
Set `AXIOM_DASHBOARD_OWNER` to the current dashboard’s owner ID to preserve its
audience. The [create endpoint](https://axiom.co/docs/restapi/endpoints/createDashboard)
requires an owner. Use `X-AXIOM-EVERYONE` only for an organization-wide dashboard.
Check the new dashboard and its sharing settings before removing the old one.

```bash
BODY=$(jq --arg owner "${AXIOM_DASHBOARD_OWNER:?Set the dashboard owner}" '{dashboard: (. + {owner: $owner})}' documents/axiom-trace-explorer.dashboard.json) &&
curl -X POST -H "Authorization: Bearer $AXIOM_TOKEN" -H "X-Axiom-Org-Id: kompose-i1rh" -H "Content-Type: application/json" -d "$BODY" "https://api.axiom.co/v2/dashboards"
```
