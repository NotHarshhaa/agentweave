import type { SpanAttributes, Trace, TraceSpan } from "./trace.js";

export interface OtlpOptions {
  /** The full address, which usually ends in "/v1/traces". */
  url: string;
  headers?: Record<string, string>;
  /** Defaults to "agentweave". */
  serviceName?: string;
  /** Defaults to 10 seconds. */
  timeoutMs?: number;
}

/**
 * Reads the standard variables of OpenTelemetry. Returns null if no address is set, or if the SDK
 * is disabled.
 */
export function otlpOptionsFrom(env: Record<string, string | undefined>): OtlpOptions | null {
  const base = env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  const url =
    env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT?.trim() ||
    (base && `${base.replace(/\/+$/, "")}/v1/traces`);
  if (!url || env.OTEL_SDK_DISABLED?.toLowerCase() === "true") return null;
  if (!/^https?:\/\//.test(url)) {
    throw new Error("OTEL_EXPORTER_OTLP_ENDPOINT must start with http:// or https://.");
  }
  const headers = env.OTEL_EXPORTER_OTLP_TRACES_HEADERS || env.OTEL_EXPORTER_OTLP_HEADERS || "";
  return {
    url,
    headers: parseHeaders(headers),
    ...(env.OTEL_SERVICE_NAME && { serviceName: env.OTEL_SERVICE_NAME }),
  };
}

/** Written as "name=value,other=value", with percent-encoded values. */
function parseHeaders(text: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const pair of text.split(",")) {
    const split = pair.indexOf("=");
    if (split < 1) continue;
    const value = pair.slice(split + 1).trim();
    try {
      headers[pair.slice(0, split).trim()] = decodeURIComponent(value);
    } catch {
      headers[pair.slice(0, split).trim()] = value;
    }
  }
  return headers;
}

/** Sends traces to an OpenTelemetry collector, as JSON over HTTP. Rejects if it does not accept. */
export async function sendTraces(
  traces: readonly Trace[],
  { url, headers, serviceName, timeoutMs = 10_000 }: OtlpOptions,
): Promise<void> {
  const response = await fetch(url, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(toOtlp(traces, serviceName)),
    signal: AbortSignal.timeout(timeoutMs),
  });
  // Otherwise the connection stays in use.
  await response.arrayBuffer();
  if (!response.ok) {
    throw new Error(`The OpenTelemetry collector answered with status ${response.status}.`);
  }
}

/** The request body that the OpenTelemetry protocol defines. */
export function toOtlp(traces: readonly Trace[], serviceName = "agentweave") {
  return {
    resourceSpans: [
      {
        resource: { attributes: toAttributes({ "service.name": serviceName }) },
        scopeSpans: [
          {
            scope: { name: "@agentweave/observability" },
            spans: traces.flatMap(({ id, spans }) => spans.map((span) => toOtlpSpan(id, span))),
          },
        ],
      },
    ],
  };
}

const INTERNAL = 1;
const CLIENT = 3;
const ERROR = 2;

function toOtlpSpan(traceId: string, span: TraceSpan) {
  return {
    traceId,
    spanId: span.id,
    ...(span.parentId && { parentSpanId: span.parentId }),
    name: span.name,
    kind: span.kind === "model" ? CLIENT : INTERNAL,
    startTimeUnixNano: toNanoseconds(span.startedAt),
    endTimeUnixNano: toNanoseconds(span.endedAt ?? span.startedAt),
    attributes: toAttributes(span.attributes),
    status: span.error === null ? {} : { code: ERROR, message: span.error },
  };
}

/** A string, because the number is too large for JSON. */
const toNanoseconds = (at: string) => `${Date.parse(at)}000000`;

function toAttributes(attributes: SpanAttributes) {
  return Object.entries(attributes).map(([key, value]) => ({ key, value: toValue(value) }));
}

function toValue(value: SpanAttributes[string]): object {
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map((stringValue) => ({ stringValue })) } };
  }
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { boolValue: value };
  // Whole numbers of 64 bits are strings in this format.
  return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value };
}
