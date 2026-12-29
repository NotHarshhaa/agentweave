const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** PostgreSQL raises an error when a `uuid` column is compared with anything else. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}
