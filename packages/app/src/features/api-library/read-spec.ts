// A public spec is never fetched through the authenticated workbench client.
export const readSpec = async (input: string, signal: AbortSignal) => {
  const url = new URL(input);
  if (
    url.protocol !== 'https:' ||
    url.origin === location.origin ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error('请使用其他站点的公开 HTTPS 地址，不含账号、查询参数或片段');
  const response = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  if (!response.ok || !response.body) throw new Error('无法读取公开文档，请使用文件导入');
  const stream = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0,
    text = '';
  for (;;) {
    const { value, done } = await stream.read();
    if (done) return text + decoder.decode();
    bytes += value.length;
    if (bytes > 1048576) {
      await stream.cancel();
      throw new Error('请使用不超过 1 MiB 的文档');
    }
    text += decoder.decode(value, { stream: true });
  }
};
