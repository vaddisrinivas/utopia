import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test } from 'vitest';

test('a waiver keeps its reason and leaves mirror.sh’s temp dir W alone', () => {
  const flags = join(__dirname, '..', 'scripts', 'mirror-flags.sh');
  const out = execFileSync('bash', ['-c', `. "${flags}"; W=/tmp/keep; MIRROR_WAIVE='audit=known issue'; waive_parse; waive_for "dependency audit"; printf '%s|%s' "$W" "$WAIVE_WHY"; waive_unused`]);
  expect(String(out)).toBe('/tmp/keep|known issue');
});
