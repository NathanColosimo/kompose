import { clientEnv, deploymentEnvs } from "@kompose/env/client";
import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  client: {
    NEXT_PUBLIC_DEPLOYMENT_ENV: z.enum(deploymentEnvs),
    NEXT_PUBLIC_WEB_URL: z
      .string()
      .min(1)
      .regex(/^https?:\/\//u),
  },

  experimental__runtimeEnv: clientEnv,
  server: {
    APPLE_APP_BUNDLE_IDENTIFIER: z.string().min(1),
    APPLE_CLIENT_ID: z.string().min(1),
    APPLE_CLIENT_SECRET: z.string().min(1),
    // Axiom requires both values; OTEL_EXPORTER_OTLP_ENDPOINT takes priority.
    AXIOM_API_TOKEN: z.string().min(1).optional(),
    AXIOM_DATASET: z.string().min(1).optional(),
    BETTER_AUTH_SECRET: z.string().min(1),
    BETTER_AUTH_SECRET_V2: z.string().min(32),
    DATABASE_URL: z.string().min(1),
    GOOGLE_CLIENT_ID: z.string().min(1),
    GOOGLE_CLIENT_SECRET: z.string().min(1),
    GOOGLE_MAPS_API_KEY: z.string().min(1),
    GOOGLE_WEBHOOK_TOKEN: z.string().min(1),
    // Optional OTLP endpoint, e.g. http://localhost:4318 for Jaeger.
    OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
    REDIS_URL: z.string().min(1),
    // Set to "1" by Vercel at build and run time; unset locally.
    VERCEL: z.literal("1").optional(),
    SPOTIFY_CLIENT_ID: z.string().min(1).optional(),
    SPOTIFY_CLIENT_SECRET: z.string().min(1).optional(),
    WHOOP_CLIENT_ID: z.string().min(1).optional(),
    WHOOP_CLIENT_SECRET: z.string().min(1).optional(),
    YOUTUBE_API_KEY: z.string().min(1).optional(),
  },
  // CI type-check and lint jobs run without secrets.
  skipValidation: Boolean(process.env.SKIP_ENV_VALIDATION),
});

export const isProductionDeployment =
  env.NEXT_PUBLIC_DEPLOYMENT_ENV === "production";

/**
 * Where spans are exported. A local OTLP endpoint wins over Axiom; with
 * neither, tracing is off. See documents/otel.md.
 */
function getTraceExporter(): {
  headers?: Record<string, string>;
  url: string;
} | null {
  const otlpEndpoint = env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (otlpEndpoint) {
    return { url: `${otlpEndpoint}/v1/traces` };
  }

  const token = env.AXIOM_API_TOKEN;
  const dataset = env.AXIOM_DATASET;
  if (token !== undefined && dataset !== undefined) {
    return {
      headers: {
        Authorization: `Bearer ${token}`,
        "X-Axiom-Dataset": dataset,
      },
      url: "https://api.axiom.co/v1/traces",
    };
  }

  return null;
}

export const traceExporter = getTraceExporter();
