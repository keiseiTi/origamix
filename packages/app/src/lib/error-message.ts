// Only display an explicit Error message. Arbitrary rejected values may contain request details.
export const errorMessage = (reason: unknown, fallback: string): string =>
  reason instanceof Error && typeof reason.message === 'string' && reason.message.trim()
    ? reason.message
    : fallback;
