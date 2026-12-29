export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/**
 * Converts a value to plain JSON that PostgreSQL can store. NUL characters and unpaired surrogates
 * are valid in JavaScript strings but rejected by `jsonb`, so they become U+FFFD.
 *
 * Throws for values JSON cannot represent, such as circular references and bigints.
 */
export function toJsonValue(value: unknown): JsonValue {
  // JSON.stringify returns undefined for undefined and functions, despite its declared type.
  const json = JSON.stringify(value) as string | undefined;
  return json === undefined ? null : clean(JSON.parse(json) as JsonValue);
}

function clean(value: JsonValue): JsonValue {
  if (typeof value === "string") return cleanString(value);
  if (Array.isArray(value)) return value.map(clean);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [cleanString(key), clean(item)]),
    );
  }
  return value;
}

function cleanString(value: string): string {
  return value.toWellFormed().replaceAll("\0", "\uFFFD");
}
