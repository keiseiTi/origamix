import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
export const parseModelEncryptionKey = (input?: string): Buffer | undefined => {
  if (input === undefined) return undefined;
  const key = Buffer.from(input, 'base64');
  if (key.length !== 32 || key.toString('base64') !== input)
    throw new Error('模型主密钥必须为 32 字节的 Base64 编码');
  return key;
};

export const credentials = (key: Buffer, scope: string) => {
  if (key.length !== 32) throw new Error('模型主密钥长度无效');
  const aad = (provider: string, workspaceId: string | null) =>
    Buffer.from(JSON.stringify(['origamix', 1, scope, provider, workspaceId]));
  return {
    seal(provider: string, workspaceId: string | null, value: string) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(aad(provider, workspaceId));
      const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return JSON.stringify({
        version: 1,
        iv: iv.toString('base64'),
        authTag: cipher.getAuthTag().toString('base64'),
        ciphertext: ciphertext.toString('base64'),
      });
    },
    open(provider: string, workspaceId: string | null, value: string) {
      try {
        const data = JSON.parse(value);
        if (data.version !== 1) throw new Error();
        const decode = (v: string) => {
          const bytes = Buffer.from(v, 'base64');
          if (!bytes.length || bytes.toString('base64') !== v) throw new Error();
          return bytes;
        };
        const iv = decode(data.iv);
        if (iv.length !== 12) throw new Error();
        const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
        decipher.setAAD(aad(provider, workspaceId));
        decipher.setAuthTag(decode(data.authTag));
        return Buffer.concat([decipher.update(decode(data.ciphertext)), decipher.final()]).toString(
          'utf8',
        );
      } catch {
        throw new Error('无法解密模型凭据，请恢复原主密钥并检查数据库');
      }
    },
  };
};
