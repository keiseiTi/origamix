import { buildEntriesSequentially } from '../../../scripts/lib/build-entries.ts';
import { options } from './build-options.ts';

await buildEntriesSequentially({ ...options, clean: true });
