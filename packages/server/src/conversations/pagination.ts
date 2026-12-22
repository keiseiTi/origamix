export const conversationLimit = (limit: number) => Math.min(Math.max(limit, 1), 100);
export const messageLimit = (limit: number) => Math.min(Math.max(limit, 1), 500);
