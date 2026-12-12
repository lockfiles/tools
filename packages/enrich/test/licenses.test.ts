import { describe, expect, it } from 'vitest';
import { reportLicenses } from '../src/index.js';
import { loadFixture, lockfileOf } from './helpers.js';

const violationsOf = (...args: Parameters<typeof reportLicenses>): string[] =>
  reportLicenses(...args).violations.map(({ name }) => name);

describe('reportLicenses', () => {
  it('should count the licenses with the most common first and unknown last', () => {
    const lockfile = lockfileOf({
      'a@1.0.0': { license: 'MIT' },
      'b@1.0.0': { license: 'ISC' },
      'c@1.0.0': { license: 'MIT' },
      'd@1.0.0': {},
      'e@1.0.0': { license: 'Apache-2.0' },
      'f@1.0.0': { license: '  ' },
    });

    const report = reportLicenses(lockfile);

    expect(report.licenses).toEqual([
      { license: 'MIT', count: 2 },
      { license: 'Apache-2.0', count: 1 },
      { license: 'ISC', count: 1 },
      { license: null, count: 2 },
    ]);
    expect(report.ok).toBe(true);
    expect(report.violations).toEqual([]);
  });

  it('should sort the packages by name and then by version number', () => {
    const lockfile = lockfileOf({
      'b@1.0.0': { license: 'MIT' },
      'a@10.0.0': { license: 'MIT' },
      'a@9.0.0': { license: ' MIT ' },
      '@scope/x@1.0.0': { license: 'MIT' },
    });

    expect(reportLicenses(lockfile).packages).toEqual([
      { name: '@scope/x', version: '1.0.0', license: 'MIT' },
      { name: 'a', version: '9.0.0', license: 'MIT' },
      { name: 'a', version: '10.0.0', license: 'MIT' },
      { name: 'b', version: '1.0.0', license: 'MIT' },
    ]);
  });

  it('should leave out workspace packages', () => {
    const lockfile = lockfileOf({
      'app@1.0.0': { source: 'workspace' },
      'a@1.0.0': { license: 'MIT' },
    });

    expect(reportLicenses(lockfile).packages.map(({ name }) => name)).toEqual(['a']);
  });

  it('should leave out what getAll leaves out', () => {
    const lockfile = lockfileOf({
      'a@1.0.0': { license: 'MIT' },
      'b@1.0.0': { license: 'MIT', dev: true },
      'c@1.0.0': { license: 'MIT', optional: true },
    });

    expect(reportLicenses(lockfile, { dev: false }).packages.map(({ name }) => name)).toEqual([
      'a',
      'c',
    ]);
    expect(
      reportLicenses(lockfile, { dev: false, optional: false }).packages.map(({ name }) => name),
    ).toEqual(['a']);
  });

  it('should report the licenses of a real lockfile', async () => {
    const report = reportLicenses(await loadFixture('npm/package-lock.json'));

    expect(report.licenses).toEqual([
      { license: 'MIT', count: 31 },
      { license: 'Apache-2.0', count: 1 },
    ]);
    expect(report.packages).toHaveLength(32);
  });

  describe('policy', () => {
    const lockfile = lockfileOf({
      'mit@1.0.0': { license: 'MIT' },
      'gpl@1.0.0': { license: 'GPL-3.0-only' },
      'lgpl@1.0.0': { license: 'LGPL-3.0-only' },
      'either@1.0.0': { license: '(MIT OR GPL-3.0-only)' },
      'both@1.0.0': { license: '(MIT AND GPL-3.0-only)' },
      'unknown@1.0.0': {},
    });

    it('should accept everything without allow and deny', () => {
      expect(reportLicenses(lockfile).ok).toBe(true);
      expect(reportLicenses(lockfile, { allow: [], deny: [] }).ok).toBe(true);
    });

    it('should fail denied licenses regardless of case', () => {
      expect(violationsOf(lockfile, { deny: ['MIT'] })).toContain('mit');
      expect(violationsOf(lockfile, { deny: ['GPL-*'] })).toEqual(['both', 'gpl']);
      expect(violationsOf(lockfile, { deny: ['gpl-3.0-only'] })).toEqual(['both', 'gpl']);
      expect(reportLicenses(lockfile, { deny: ['MIT'] }).ok).toBe(false);
    });

    it('should not fail unknown licenses when only denying', () => {
      expect(violationsOf(lockfile, { deny: ['*'] })).toEqual([
        'both',
        'either',
        'gpl',
        'lgpl',
        'mit',
      ]);
    });

    it('should accept an OR expression when one of its licenses is usable', () => {
      expect(violationsOf(lockfile, { deny: ['GPL-*'] })).not.toContain('either');
      expect(violationsOf(lockfile, { allow: ['MIT'] })).not.toContain('either');
      expect(violationsOf(lockfile, { deny: ['GPL-*', 'MIT'] })).toContain('either');
    });

    it('should reject an AND expression when one of its licenses is not usable', () => {
      expect(violationsOf(lockfile, { deny: ['GPL-*'] })).toContain('both');
      expect(violationsOf(lockfile, { allow: ['MIT'] })).toContain('both');
      expect(violationsOf(lockfile, { allow: ['MIT', 'GPL-3.0-only'] })).not.toContain('both');
    });

    it('should fail every license that is not allowed, and unknown ones', () => {
      expect(violationsOf(lockfile, { allow: ['MIT'] })).toEqual([
        'both',
        'gpl',
        'lgpl',
        'unknown',
      ]);
      expect(violationsOf(lockfile, { allow: ['MIT', '*GPL-*'] })).toEqual(['unknown']);
    });

    it('should combine allow and deny', () => {
      expect(violationsOf(lockfile, { allow: ['*'], deny: ['GPL-*'] })).toEqual([
        'both',
        'gpl',
        'unknown',
      ]);
    });

    it('should compare exact licenses', () => {
      const lockfile = lockfileOf({
        'plus@1.0.0': { license: 'GPL-3.0+' },
        'later@1.0.0': { license: 'GPL-3.0-or-later' },
        'exception@1.0.0': { license: 'GPL-2.0-only WITH Classpath-exception-2.0' },
      });

      expect(violationsOf(lockfile, { deny: ['GPL-3.0-or-later'] })).toEqual(['later']);
      expect(violationsOf(lockfile, { deny: ['GPL-2.0-only'] })).toEqual([]);
      expect(violationsOf(lockfile, { deny: ['GPL-2.0-only WITH *'] })).toEqual(['exception']);
    });
  });
});
