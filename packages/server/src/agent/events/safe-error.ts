/** Defense in depth for Agent errors and persisted failure messages. */
export const redactAgentMessage = (message: string): string =>
  message
    .replace(/\bBearer\s+[^\s,;'"<>]+/gi, 'Bearer [REDACTED]')
    .replace(
      /\b(api[_-]?key|token|secret|password|authorization)\s*[:=]\s*[^\s,;]+/gi,
      '$1=[REDACTED]',
    )
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
    .replace(
      /(?:file:\/\/)?\/(?:Users|home|private|tmp|var|workspace|Volumes|Applications)\/[^\s'"<>]+/g,
      '[REDACTED_PATH]',
    )
    .replace(/\b[A-Za-z]:[\\/][^\s'"<>]+/g, '[REDACTED_PATH]')
    .slice(0, 2_000);

const toolErrorMessage = (result: unknown): string => {
  if (result instanceof Error && result.message) return result.message.slice(0, 1_500);
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    const record = result as Record<string, unknown>;
    for (const key of ['safeMessage', 'message', 'error']) {
      if (typeof record[key] === 'string' && record[key]) return record[key].slice(0, 1_500);
    }
    if (Array.isArray(record.content)) {
      const text = record.content.find(
        (item): item is { text: string } =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as { text?: unknown }).text === 'string',
      )?.text;
      if (text) return text.slice(0, 1_500);
    }
    if (record.details instanceof Error && record.details.message) {
      return record.details.message.slice(0, 1_500);
    }
    if (record.details && typeof record.details === 'object') {
      const details = record.details as Record<string, unknown>;
      for (const key of ['safeMessage', 'message', 'error']) {
        if (typeof details[key] === 'string' && details[key]) {
          return details[key].slice(0, 1_500);
        }
      }
    }
  }
  const serialized = (() => {
    try {
      return JSON.stringify(result);
    } catch {
      return '';
    }
  })();
  return serialized.slice(0, 1_500) || 'Operation 校验失败';
};

export const safeToolError = (result: unknown): string =>
  redactAgentMessage(toolErrorMessage(result));
