import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

// package.json overrides plist to 5.x (GHSA-rwwr-mcmf-whxp). Its only consumer is simple-plist
// (CommonJS, used by `xcode` at prebuild), so prove that path still works on the ESM-only release.
const fromRoot = createRequire(import.meta.url);
const simplePlist = createRequire(fromRoot.resolve('simple-plist'))('simple-plist');

const value = {
  text: 'a <b> & "c" ü 漢',
  empty: '',
  int: 42,
  real: 1.5,
  yes: true,
  no: false,
  when: new Date('2026-01-02T03:04:05Z'),
  blob: Buffer.from([0, 1, 2, 255]),
  list: ['x', 1, []],
  nested: { 'com.apple.security.application-groups': ['group.example'] },
};

it('round-trips XML plists through simple-plist', () => {
  const xml = simplePlist.stringify(value);
  expect(xml).toContain('<!DOCTYPE plist');
  const back = simplePlist.parse(xml);
  expect({ ...back, blob: [...back.blob] }).toEqual({ ...value, blob: [...value.blob] });
});

it('rejects a document that is not a plist', () => {
  expect(() => simplePlist.parse('<?xml version="1.0"?><nope/>')).toThrow();
});
