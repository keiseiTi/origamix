export const duplicatePageName = (name: string): string =>
  `${Array.from(name).slice(0, 77).join('')} 副本`;

export const duplicatePageSlug = async (
  slug: string,
  occupied: (candidate: string) => boolean | Promise<boolean>,
) => {
  const base = slug + '-copy';
  let candidate = base;
  for (let suffix = 2; await occupied(candidate); suffix++) candidate = base + '-' + suffix;
  return candidate;
};
