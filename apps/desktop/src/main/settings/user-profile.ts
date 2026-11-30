import { app } from 'electron';
import { join } from 'node:path';
import { writeFile, readFile } from 'node:fs/promises';

interface UserProfileSettings {
  name: string;
  iconBackground: string;
}

const allowedIconBackgrounds = new Set([
  '#2563eb',
  '#7c3aed',
  '#db2777',
  '#dc2626',
  '#d97706',
  '#059669',
  '#475569',
]);

const userProfileSettingsPath = (): string => {
  return join(app.getPath('userData'), 'user-profile.json');
};

export const readUserProfile = async (): Promise<UserProfileSettings> => {
  try {
    const value = JSON.parse(
      await readFile(userProfileSettingsPath(), 'utf8'),
    ) as UserProfileSettings;
    return {
      name: value.name?.trim().slice(0, 40) || 'Origamix 用户',
      iconBackground: allowedIconBackgrounds.has(value.iconBackground)
        ? value.iconBackground
        : '#2563eb',
    };
  } catch {
    return { name: 'Origamix 用户', iconBackground: '#2563eb' };
  }
};

export const saveUserProfile = async (input: {
  name: string;
  iconBackground: string;
}): Promise<UserProfileSettings> => {
  const name = input.name?.trim();
  if (!name || name.length > 40) throw new Error('用户名称应为 1–40 个字符');
  if (!allowedIconBackgrounds.has(input.iconBackground)) throw new Error('不支持该头像背景色');
  const profile = { name, iconBackground: input.iconBackground };
  await writeFile(userProfileSettingsPath(), `${JSON.stringify(profile, null, 2)}\n`, {
    mode: 0o600,
  });
  return profile;
};
