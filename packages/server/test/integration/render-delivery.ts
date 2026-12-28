import { Window } from 'happy-dom';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { patientServices } from '../fixtures/patients';

// Only run our fixed delivery fixtures, in a fresh process without platform credentials.
const dist = join(process.argv[2]!, 'dist');
const html = await readFile(join(dist, 'index.html'), 'utf8');
const entry = html.match(/src="[^"]*?(assets\/index-[\w-]+\.js)"/)?.[1];
assert.ok(entry);
const browser = new Window({ url: 'https://delivery.test/' });
const { document } = browser;
document.body.innerHTML = '<div id="root"></div>';
for (const name of [
  'window',
  'self',
  'document',
  'Node',
  'Element',
  'HTMLElement',
  'SVGElement',
  'HTMLInputElement',
  'HTMLSelectElement',
  'Event',
  'CustomEvent',
  'MouseEvent',
  'location',
  'history',
  'localStorage',
  'sessionStorage',
  'MutationObserver',
  'ResizeObserver',
  'ShadowRoot',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'matchMedia',
]) {
  const value = Reflect.get(browser, name);
  Object.defineProperty(globalThis, name, {
    value: typeof value === 'function' && /^[a-z]/.test(name) ? value.bind(browser) : value,
    configurable: true,
  });
}
const services = patientServices();
let queries = 0;
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  assert.equal(url.origin, 'https://delivery.test');
  const match = /^\/test\/(users|clinic)(\/.*)$/.exec(url.pathname);
  assert.ok(match);
  url.pathname = match[2]!;
  if (match[1] === 'clinic') queries++;
  return services[match[1] === 'clinic' ? 'clinic' : 'users'](new Request(url, init));
};
const wait = async (ready: () => boolean) => {
  for (let i = 0; i < 150; i++) {
    if (ready()) return;
    await delay(35);
  }
  throw Error('页面未就绪 ' + browser.location.href + ' ' + document.body.innerText.slice(0, 350));
};
try {
  await import(pathToFileURL(join(dist, entry)).href);
  const patients = process.argv.includes('--patients');
  if (patients) {
    await wait(() => !!document.querySelector('input') && !!document.querySelector('button'));
    const field = document.querySelector('input')!;
    Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')!.set!.call(
      field,
      'alice',
    );
    field.dispatchEvent(new browser.Event('input', { bubbles: true }));
    await delay(50);
    document.querySelector('button')!.click();
  }
  const marker = '[data-rebuilt="edited-source-verified"]';
  await wait(() => !!document.querySelector(marker));
  assert.equal(document.querySelector('iframe'), null);
  if (patients) {
    const selector = document.querySelector('select' + marker)!;
    const previous = queries;
    assert.ok(selector instanceof browser.HTMLSelectElement);
    selector.value = 'p1';
    selector.dispatchEvent(new browser.Event('change', { bubbles: true }));
    await wait(
      () =>
        queries > previous && !!document.querySelector('table')?.textContent?.includes('样例甲'),
    );
    console.log('Delivered selector triggered page query');
  }
  console.log('Rebuilt component mounted in delivered application');
} finally {
  await browser.happyDOM.close();
}

// The production page keeps application timers alive until its window closes.
process.exit(0);
