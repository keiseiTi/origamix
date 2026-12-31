import { expect, it } from 'vitest';
import { isApiRequestReference, validApiBase } from '@/project/api-catalog';

it('keeps credentials and embedded contracts out of project references', () => {
  expect(validApiBase('https://user:secret@example.org')).toBe(false);
  expect(validApiBase('/clinic?token=secret')).toBe(false);
  expect(isApiRequestReference({ apiId: 'list', mockJson: '[]' })).toBe(false);
  expect(isApiRequestReference({ apiId: 'list', responseSchema: {} })).toBe(false);
});
