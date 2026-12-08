export const spacingSides = ['top', 'right', 'bottom', 'left'] as const;
type SpacingSide = (typeof spacingSides)[number];
type SpacingEdges = Record<SpacingSide, number>;
export type Spacing = number | SpacingEdges;

export const isSpacingEdges = (value: unknown): value is SpacingEdges =>
  value !== null &&
  typeof value === 'object' &&
  spacingSides.every((side) => Number.isFinite((value as Partial<SpacingEdges>)[side]));

export const spacingToCss = (value: Spacing | string | undefined): number | string | undefined =>
  isSpacingEdges(value) ? spacingSides.map((side) => `${value[side]}px`).join(' ') : value;
