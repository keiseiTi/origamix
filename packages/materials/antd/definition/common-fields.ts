export const disabledField = () => ({
  label: '禁用',
  field: 'disabled',
  uiType: 'checkbox' as const,
});

export const allowClearField = () => ({
  label: '允许清除',
  field: 'allowClear',
  uiType: 'checkbox' as const,
});
