import { conflict, invalid } from '../../errors';
import { createElementId, SCHEMA_VERSION, type OrigamixPageSchema } from '@origamix/shared';
import { nanoid } from 'nanoid';

export const createInitialPageSchema = (): OrigamixPageSchema => {
  const root = createElementId('container', nanoid);
  return {
    elements: { [root]: { type: 'container', props: {} } },
    layout: { root, structure: { [root]: [] } },
    flows: {},
    bindElements: [],
    context: { globalVariables: [] },
    extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
  };
};

export const validatePageInput = (input: { name: string; slug: string }) => {
  const name = input.name.trim();
  if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.slug)) throw invalid('页面信息无效');
  return name;
};

export const assertPageAvailable = (
  pages: readonly { name: string; slug: string }[],
  name: string,
  slug: string,
  stepPageId?: string,
) => {
  if (stepPageId && pages.some((page) => page.name === name))
    throw conflict('已有同名页面，请指定已有页面或换一个名称');
  if (pages.some((page) => page.slug === slug)) throw conflict('页面标识已存在');
};
