import { invalid } from '../../errors';
export const requireProjectName = (name: string): string => {
  if (!name || /[\\/:*?"<>|]/.test(name)) throw invalid('项目名称无效');
  return name;
};

export const normalizePageDirectory = (value = 'pages'): string => {
  const pageDirectory = value.trim();
  if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(pageDirectory))
    throw invalid('页面目录必须是 src 下的相对路径');
  return pageDirectory;
};

export const requirePageName = (input: string) => {
  const name = input.trim();
  if (!name) throw invalid('页面名称无效');
  return name;
};
