const sensitive = /token|key|cookie|password|passwd|authorization|secret|密码|密钥/i;
export const redact = (value: string) =>
  value
    .replace(
      /("(?:[^"]*(?:token|secret|password|passwd|密码|密钥|authorization|cookie|api[-_]?key)[^"]*)"\s*:\s*)"(?:[^"\\]|\\.)*(?:"|$)/gi,
      '$1"***"',
    )
    .replace(/Bearer\s+[^\s"]+/gi, 'Bearer ***');
export const safeHeaders = (headers: Headers) =>
  Object.fromEntries([...headers].map(([k, v]) => [k, sensitive.test(k) ? '***' : redact(v)]));
export const safeUrl = (url: string) => {
  const target = new URL(url);
  for (const name of target.searchParams.keys())
    if (sensitive.test(name)) target.searchParams.set(name, '***');
  return target.href;
};

export const debugBody = (body: RequestInit['body']) => {
  if (body instanceof URLSearchParams || body instanceof FormData) {
    return [...body.entries()].map(([name, value]) => [
      name,
      sensitive.test(name) ? '***' : typeof value === 'string' ? redact(value) : '[文件]',
    ]);
  }
  return redact(String(body ?? ''));
};

// Read the wire response once. Keep the workbench and Runtime on the same bounded payload.
export const readDebugResponse = async (response: Response) => {
  const reader = response.body?.getReader();
  if (!reader) return { text: '', response };
  const decoder = new TextDecoder();
  const limit = 65536;
  let text = '';
  try {
    while (text.length <= limit) {
      const { value, done } = await reader.read();
      if (done) {
        text += decoder.decode();
        break;
      }
      text += decoder.decode(value, { stream: true });
    }
    if (text.length > limit) {
      await reader.cancel();
      text = text.slice(0, limit) + '…';
    }
    return {
      text,
      response: new Response(text, { status: response.status, headers: response.headers }),
    };
  } finally {
    reader.releaseLock();
  }
};
