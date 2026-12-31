export const flowPointer = (key: string): string => key.replaceAll('~', '~0').replaceAll('/', '~1');
