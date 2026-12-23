// Preserve code examples when a provider returns literal newline escapes.
export const formatQuestion = (text: string) =>
  text.replace(/```[\s\S]*?```|`[^`]*`|(?:\\r)?\\n/g, (part) =>
    part.startsWith('`') ? part : '\n',
  );
