import type { Context } from '@earendil-works/pi-ai';

// Only compact the provider copy. Keep call/result pairs, allocated IDs,
// the newest candidate and every distinct manifest page intact.
export const compactToolHistory = (
  messages: Context['messages'],
  windowUsage = 0,
): Context['messages'] => {
  const reads = new Map<string, string>();
  const candidates = new Set(['validate_page_operations']);
  if (windowUsage >= 0.7) candidates.add('complete_page_run');
  const latest = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== 'assistant') continue;
    for (const part of message.content)
      if (
        part.type === 'toolCall' &&
        candidates.has(part.name) &&
        Array.isArray(part.arguments.operations)
      )
        latest.set(part.name, part.id);
  }
  return messages.map((message) => {
    if (message.role === 'assistant' && latest.size) {
      return {
        ...message,
        content: message.content.map((part) => {
          if (
            part.type !== 'toolCall' ||
            !latest.has(part.name) ||
            !Array.isArray(part.arguments.operations) ||
            part.id === latest.get(part.name)
          )
            return part;
          return {
            ...part,
            arguments: {
              superseded: true,
              operationCount: part.arguments.operations.length,
            },
          };
        }),
      };
    }
    if (
      message.role === 'toolResult' &&
      !message.isError &&
      (message.toolName === 'get_capability_manifests' ||
        (windowUsage >= 0.5 && message.toolName.startsWith('get_')))
    ) {
      const key = JSON.stringify([message.toolName, message.content]);
      const original = reads.get(key);
      if (original)
        return {
          ...message,
          content: [
            { type: 'text' as const, text: JSON.stringify({ sameAsToolCallId: original }) },
          ],
        };
      reads.set(key, message.toolCallId);
    }
    return message;
  });
};
