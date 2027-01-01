import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { buildEntriesSequentially } from '../../../../scripts/lib/build-entries.ts';
import { options } from '../../scripts/build-options.ts';

it('loads isolated bundles and keeps host and evaluation exports separate', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'origamix-server-bundle-'));
  try {
    await buildEntriesSequentially({
      ...options,
      entry: {
        server: options.entry.server,
        runtime: options.entry.runtime,
        'web-runtime': options.entry['web-runtime'],
        tooling: options.entry.tooling,
      },
      outDir: directory,
      config: false,
      logLevel: 'silent',
    });
    // Stub only the Electron control port. Real Node module resolution must
    // load every bundled dependency, including the prefix-only node:sqlite.
    const output = execFileSync(
      process.execPath,
      [
        '-e',
        `
      process.parentPort = { on() {}, postMessage() {} };
      require('./server.cjs');
      const assert = require('node:assert/strict');
      assert.deepEqual(Object.keys(require('./runtime.cjs')), ['startServer']);
      assert.deepEqual(Object.keys(require('./web-runtime.cjs')), ['lockApiProject', 'openApiSource', 'startWebServer']);
      assert.equal(typeof require('./tooling.cjs').probeDeepSeekCapabilities, 'function');
      process.stdout.write('server loaded');
    `,
      ],
      { cwd: directory, encoding: 'utf8' },
    );
    expect(output).toBe('server loaded');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 20000);
