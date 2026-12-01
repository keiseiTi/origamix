export const loadWebUpstream = () => {
  const env = process.env;
  const value = env.ORIGAMIX_SERVER_PORT ?? '1029';
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535)
    throw new Error('ORIGAMIX_SERVER_PORT 必须为有效的上游端口');
  const token = env.ORIGAMIX_SERVER_TOKEN?.trim();
  if (!token) throw new Error('缺少 App 代理配置：ORIGAMIX_SERVER_TOKEN');
  return { port, token, serviceInstanceId: env.ORIGAMIX_SERVICE_ID?.trim() || 'origamix-web' };
};

export const loadAppConfig = () => {
  const env = process.env;
  const workbenchHost = env.ORIGAMIX_HOST ?? 'web';
  if (workbenchHost !== 'desktop' && workbenchHost !== 'web')
    throw new Error('ORIGAMIX_HOST 只接受 desktop 或 web');
  const port = env.ORIGAMIX_RENDERER_PORT ?? '9685';
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)
    throw new Error('ORIGAMIX_RENDERER_PORT 必须为有效端口');
  const host = env.ORIGAMIX_RENDERER_HOST ?? '127.0.0.1';
  if (host !== 'localhost' && host !== '127.0.0.1') throw new Error('开发宿主必须监听本机地址');
  return { workbenchHost, host, port: Number(port) };
};
