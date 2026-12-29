import "@kompose/api/telemetry";
import "zod/compile";
import {
  context,
  propagation,
  SpanKind,
  SpanStatusCode,
  trace,
} from "@opentelemetry/api";
import { definePlugin } from "nitro";

const tracer = trace.getTracer("kompose-web");

/** One root span per request the function serves. See documents/otel.md. */
export default definePlugin((app) => {
  if (process.env.TSS_PRERENDERING) {
    return; // The build is asking for its pages.
  }
  const { fetch } = app;
  app.fetch = (request) => {
    // Without the query, which can hold search text and OAuth codes.
    const { pathname } = new URL(request.url);
    return tracer.startActiveSpan(
      `${request.method} ${pathname}`,
      {
        attributes: { "http.method": request.method, "http.target": pathname },
        kind: SpanKind.SERVER,
      },
      propagation.extract(
        context.active(),
        Object.fromEntries(request.headers)
      ),
      async (span) => {
        try {
          const response = await fetch(request);
          span.setAttribute("http.status_code", response.status);
          if (response.status >= 500) {
            span.setStatus({ code: SpanStatusCode.ERROR });
          }
          return response;
        } finally {
          span.end();
        }
      }
    );
  };
});
