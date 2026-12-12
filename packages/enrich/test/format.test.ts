import { describe, expect, it } from 'vitest';
import { formatLicenseReport, reportLicenses } from '../src/index.js';
import { lockfileOf } from './helpers.js';

const lockfile = lockfileOf({
  'a@1.0.0': { license: 'MIT' },
  'b@1.0.0': { license: 'MIT' },
  'c@1.0.0': { license: 'ISC' },
  'd@1.0.0': {},
});

const report = reportLicenses(lockfile);
const violated = reportLicenses(lockfile, { allow: ['MIT'] });

describe('formatLicenseReport as text', () => {
  it('should print the number of packages for each license', () => {
    expect(formatLicenseReport(report)).toBe(
      ['4 packages, 2 licenses, 1 unknown', '', 'MIT      2', 'ISC      1', 'Unknown  1'].join(
        '\n',
      ),
    );
  });

  it('should align the counts to the right', () => {
    const wide = reportLicenses(
      lockfileOf({
        ...Object.fromEntries(
          Array.from({ length: 10 }, (_, index) => [`p${index}@1.0.0`, { license: 'MIT' }]),
        ),
        'q@1.0.0': { license: 'BSD-3-Clause' },
      }),
    );

    expect(formatLicenseReport(wide)).toBe(
      ['11 packages, 2 licenses', '', 'MIT           10', 'BSD-3-Clause   1'].join('\n'),
    );
  });

  it('should list the packages of each license', () => {
    expect(formatLicenseReport(report, { list: true })).toBe(
      [
        '4 packages, 2 licenses, 1 unknown',
        '',
        'MIT (2)',
        '  a@1.0.0',
        '  b@1.0.0',
        '',
        'ISC (1)',
        '  c@1.0.0',
        '',
        'Unknown (1)',
        '  d@1.0.0',
      ].join('\n'),
    );
  });

  it('should name the packages that break the policy', () => {
    expect(formatLicenseReport(violated)).toBe(
      [
        '4 packages, 2 licenses, 1 unknown',
        '',
        'MIT      2',
        'ISC      1',
        'Unknown  1',
        '',
        'License policy violated by 2 packages',
        '',
        '! c@1.0.0 uses ISC',
        '! d@1.0.0 has no license information',
      ].join('\n'),
    );
  });

  it('should use singular nouns for one package and one license', () => {
    const single = reportLicenses(lockfileOf({ 'a@1.0.0': { license: 'MIT' } }), {
      deny: ['MIT'],
    });

    expect(formatLicenseReport(single)).toBe(
      [
        '1 package, 1 license',
        '',
        'MIT  1',
        '',
        'License policy violated by 1 package',
        '',
        '! a@1.0.0 uses MIT',
      ].join('\n'),
    );
  });

  it('should say when there are no packages', () => {
    expect(formatLicenseReport(reportLicenses(lockfileOf({})))).toBe('No packages.');
  });
});

describe('formatLicenseReport as Markdown', () => {
  it('should write a table with the number of packages for each license', () => {
    expect(formatLicenseReport(report, { format: 'markdown' })).toBe(
      [
        '## Licenses',
        '',
        '4 packages, 2 licenses, 1 unknown',
        '',
        '| License | Packages |',
        '| --- | ---: |',
        '| MIT | 2 |',
        '| ISC | 1 |',
        '| Unknown | 1 |',
      ].join('\n'),
    );
  });

  it('should write a section with the packages of each license', () => {
    expect(formatLicenseReport(report, { format: 'markdown', list: true })).toBe(
      [
        '## Licenses',
        '',
        '4 packages, 2 licenses, 1 unknown',
        '',
        '### MIT (2)',
        '',
        '- `a@1.0.0`',
        '- `b@1.0.0`',
        '',
        '### ISC (1)',
        '',
        '- `c@1.0.0`',
        '',
        '### Unknown (1)',
        '',
        '- `d@1.0.0`',
      ].join('\n'),
    );
  });

  it('should warn about the packages that break the policy', () => {
    const markdown = formatLicenseReport(violated, { format: 'markdown' });

    expect(
      markdown.endsWith(
        [
          '| Unknown | 1 |',
          '',
          '### Policy violations',
          '',
          '> [!WARNING]',
          '> License policy violated by 2 packages.',
          '',
          '- `c@1.0.0` uses ISC',
          '- `d@1.0.0` has no license information',
        ].join('\n'),
      ),
    ).toBe(true);
  });

  it('should escape pipes in table cells', () => {
    const odd = reportLicenses(lockfileOf({ 'a@1.0.0': { license: 'SEE LICENSE IN a|b' } }));

    expect(formatLicenseReport(odd, { format: 'markdown' })).toContain(
      '| SEE LICENSE IN a\\|b | 1 |',
    );
  });

  it('should say when there are no packages', () => {
    expect(formatLicenseReport(reportLicenses(lockfileOf({})), { format: 'markdown' })).toBe(
      '## Licenses\n\nNo packages.',
    );
  });
});
