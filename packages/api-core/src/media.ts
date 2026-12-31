import type { ApiBindingDescription, ApiExecutionManifest } from '@origamix/shared';
import { child, isObject, list, object, type JsonObject, type Operation } from './document.ts';
import type { Diagnostic } from './dependencies.ts';
import { fieldsOf } from './fields.ts';

type Plan = ApiExecutionManifest['operations'][number];
type Binding = ApiBindingDescription['operations'][number];
export type Encoding = Plan['bodies'][number]['encoding'];
const isJson = (type: string) => /^application\/(?:[\w.-]+\+)?json$/i.test(type);
const encodingOf = (type: string): Encoding | undefined => {
  if (isJson(type)) return 'json';
  if (type === 'application/x-www-form-urlencoded') return 'form';
  if (type === 'multipart/form-data') return 'multipart';
};

// Swagger has a single schema and separate media lists. Missing lists cannot imply JSON.
const swaggerContent = (types: unknown, schema: unknown) =>
  Object.fromEntries(
    list(types)
      .filter((type) => typeof type === 'string')
      .map((type) => [type, { schema }]),
  );

export const readMedia = (
  document: JsonObject,
  op: Operation,
  swaggerBody: JsonObject | undefined,
  dataPath: string | undefined,
  resolve: (value: unknown) => JsonObject,
  issues: Diagnostic[],
) => {
  const { definition, pointer } = op;
  const bodies: Binding['bodies'] = [];
  const responses: Binding['responses'] = [];
  const encoders: Plan['bodies'] = [];
  const decoders: Plan['responses'] = [];
  const reject = (pointer: string, message: string) =>
    issues.push({ code: 'UNSUPPORTED_MEDIA', pointer, message });

  // A parameterized or malformed key cannot be represented by the current wire format.
  const validMedia = (mediaType: string, at: string, item: unknown) => {
    if (isObject(item) && mediaType.length <= 200 && /^[^/;\s]+\/[^/;\s]+$/.test(mediaType))
      return true;
    reject(child(at + '/content', mediaType), '请检查媒体类型和格式定义');
    return false;
  };

  const request = swaggerBody ?? resolve(definition.requestBody);
  if (swaggerBody || definition.requestBody) {
    const at = pointer + (swaggerBody ? '/parameters' : '/requestBody');
    const content = swaggerBody
      ? swaggerContent(definition.consumes ?? document.consumes, request.schema)
      : object(request.content);
    if (!Object.keys(content).length) reject(at, '请声明请求体媒体类型');
    if (op.method === 'GET' || op.method === 'HEAD') reject(at, '该方法不能携带请求体');
    for (const [mediaType, item] of Object.entries(content)) {
      if (!validMedia(mediaType, at, item)) continue;
      const media = resolve(item);
      const required = request.required === true;
      const fields = fieldsOf(media.schema, resolve);
      bodies.push({ mediaType, required, fields });
      const encoding = encodingOf(mediaType);
      if (
        !encoding ||
        media.encoding ||
        media.itemSchema !== undefined ||
        media.prefixEncoding ||
        media.itemEncoding
      )
        reject(child(at + '/content', mediaType), '暂不支持该请求体编码');
      else encoders.push({ mediaType, required, encoding, ...(fields.length ? { fields } : {}) });
    }
  }

  for (const [status, value] of Object.entries(object(definition.responses))) {
    if (status.startsWith('x-')) continue;
    const at = child(pointer + '/responses', status);
    if (!/^(?:[1-5](?:[0-9]{2}|XX)|default)$/.test(status)) {
      reject(at, '请检查响应状态码');
      continue;
    }
    if (!isObject(value)) {
      reject(at, '响应定义必须是对象');
      continue;
    }
    const response = resolve(value);
    if (response.content !== undefined && !isObject(response.content))
      reject(at + '/content', '响应媒体类型集合必须是对象');
    const content =
      document.swagger && response.schema
        ? swaggerContent(definition.produces ?? document.produces, response.schema)
        : object(response.content);
    if (!Object.keys(content).length) {
      if (response.schema) reject(at, '请声明响应媒体类型');
      responses.push({ status, fields: [] });
      decoders.push({ status, decoder: 'empty' });
    }
    for (const [mediaType, item] of Object.entries(content)) {
      if (!validMedia(mediaType, at, item)) continue;
      const media = resolve(item);
      responses.push({ status, mediaType, fields: fieldsOf(media.schema, resolve, dataPath) });
      const decoder = isJson(mediaType) ? 'json' : mediaType === 'text/plain' ? 'text' : undefined;
      if (!decoder || media.itemSchema !== undefined)
        reject(child(at + '/content', mediaType), '暂不支持该响应格式或流式响应');
      else decoders.push({ status, mediaType, decoder });
    }
  }
  if (!responses.length) reject(pointer + '/responses', '请声明响应');
  return { bodies, responses, encoders, decoders };
};
