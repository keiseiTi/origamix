import { Type } from '@sinclair/typebox';
import { invalid } from '../../errors';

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

export const exactReadPagination = {
  offset: Type.Optional(Type.Integer({ minimum: 0 })),
  maxChars: Type.Optional(Type.Integer({ minimum: 256, maximum: 24_000 })),
};
/** Exact JSON pages never shorten code, nested values, or binding lists. */
export const exactReadResult = (
  data: unknown,
  workingVersion: number,
  input: { offset?: number; maxChars?: number },
) => {
  const json = JSON.stringify(data);
  const offset = input.offset ?? 0;
  if (offset > json.length) throw invalid('读取偏移超出内容范围');
  const maxChars = input.maxChars ?? 16_000;
  const full = { workingVersion, complete: true, data };
  if (
    !offset &&
    json.length <= maxChars &&
    Buffer.byteLength(JSON.stringify(full), 'utf8') <= MAX_RESULT_BYTES
  )
    return full;
  let end = Math.min(json.length, offset + maxChars);
  const page = () => ({
    workingVersion,
    complete: false,
    format: 'json_text_chunk',
    offset,
    totalChars: json.length,
    nextOffset: end < json.length ? end : null,
    json: json.slice(offset, end),
  });
  while (Buffer.byteLength(JSON.stringify(page()), 'utf8') > MAX_RESULT_BYTES)
    end = offset + Math.max(1, Math.floor((end - offset) / 2));
  return page();
};
