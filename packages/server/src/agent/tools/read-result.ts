export type JsonObject = Record<string, unknown>;
const MAX_RESULT_BYTES = 64 * 1024;
export const MAX_PROP_KEYS = 24;
const MAX_STRING_LENGTH = 400;

export const compactValue = (value: unknown, depth = 0): unknown => {
  if (typeof value === 'string')
    return value.length > MAX_STRING_LENGTH
      ? `${value.slice(0, MAX_STRING_LENGTH)}…[truncated]`
      : value;
  if (value === null || typeof value !== 'object') return value;
  if (depth >= 4) return '[nested value omitted]';
  if (Array.isArray(value)) {
    const values = value.slice(0, 30).map((entry) => compactValue(entry, depth + 1));
    if (value.length > values.length)
      values.push(`[${value.length - values.length} items omitted]`);
    return values;
  }
  const entries = Object.entries(value as JsonObject);
  const result = Object.fromEntries(
    entries.slice(0, MAX_PROP_KEYS).map(([key, entry]) => [key, compactValue(entry, depth + 1)]),
  );
  if (entries.length > MAX_PROP_KEYS) result.$omittedKeys = entries.length - MAX_PROP_KEYS;
  return result;
};

export const boundedResult = (value: JsonObject): JsonObject => {
  const compact = compactValue(value) as JsonObject;
  const serialized = JSON.stringify(compact);
  if (Buffer.byteLength(serialized, 'utf8') <= MAX_RESULT_BYTES) return compact;
  let preview = serialized.slice(0, MAX_RESULT_BYTES / 2);
  const result = () => ({
    truncated: true,
    reason: 'result_size_limit',
    byteLimit: MAX_RESULT_BYTES,
    preview,
  });
  while (Buffer.byteLength(JSON.stringify(result()), 'utf8') > MAX_RESULT_BYTES)
    preview = preview.slice(0, Math.floor(preview.length / 2));
  return result();
};
