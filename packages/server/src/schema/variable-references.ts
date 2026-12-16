export const referencesVariable = (value: unknown, names: ReadonlySet<string>): boolean => {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (item.scope === 'app' && typeof item.name === 'string' && names.has(item.name)) return true;
  if (
    typeof item.value === 'string' &&
    (item.type === 'contextValue' || typeof item.name === 'string') &&
    item.value.startsWith('app.') &&
    names.has(item.value.split('.')[1]!)
  )
    return true;
  if (typeof item.body === 'string') {
    const body = item.body;
    for (const [, name] of body.matchAll(
      /app\s*\.\s*store\s*\.\s*(?:get|set|reset)\s*\(\s*['"`]([\w$]+)['"`]/g,
    ))
      if (name && names.has(name)) return true;
  }
  return Object.values(item).some((entry) => referencesVariable(entry, names));
};
