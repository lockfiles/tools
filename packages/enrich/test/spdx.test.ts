import { describe, expect, it } from 'vitest';
import { matcher, parseExpression, satisfies } from '../src/spdx.js';

describe('parseExpression', () => {
  it('should return a single license as it is', () => {
    expect(parseExpression('MIT')).toBe('MIT');
    expect(parseExpression('  Apache-2.0  ')).toBe('Apache-2.0');
    expect(parseExpression('GPL-3.0+')).toBe('GPL-3.0+');
  });

  it('should bind AND tighter than OR', () => {
    expect(parseExpression('MIT OR ISC AND BSD-3-Clause')).toEqual({
      operator: 'OR',
      operands: ['MIT', { operator: 'AND', operands: ['ISC', 'BSD-3-Clause'] }],
    });
  });

  it('should follow parentheses', () => {
    expect(parseExpression('(MIT OR ISC) AND BSD-3-Clause')).toEqual({
      operator: 'AND',
      operands: [{ operator: 'OR', operands: ['MIT', 'ISC'] }, 'BSD-3-Clause'],
    });
    expect(parseExpression('((MIT))')).toBe('MIT');
  });

  it('should keep an exception together with its license', () => {
    expect(parseExpression('GPL-2.0-only WITH Classpath-exception-2.0 OR MIT')).toEqual({
      operator: 'OR',
      operands: ['GPL-2.0-only WITH Classpath-exception-2.0', 'MIT'],
    });
  });

  it('should ignore the case of operators', () => {
    expect(parseExpression('mit or isc')).toEqual({ operator: 'OR', operands: ['mit', 'isc'] });
  });

  it.each([
    '',
    '()',
    'MIT AND',
    'OR MIT',
    '(MIT',
    'MIT)',
    'MIT ISC',
    'GPL-2.0-only WITH',
    'SEE LICENSE IN LICENSE.md',
  ])('should give up on %j', (text) => {
    expect(parseExpression(text)).toBeUndefined();
  });
});

describe('satisfies', () => {
  const usable =
    (...licenses: string[]) =>
    (license: string) =>
      licenses.includes(license);

  it('should need one usable license for OR', () => {
    expect(satisfies('(MIT OR GPL-3.0-only)', usable('MIT'))).toBe(true);
    expect(satisfies('(MIT OR GPL-3.0-only)', usable('ISC'))).toBe(false);
  });

  it('should need every license for AND', () => {
    expect(satisfies('(MIT AND GPL-3.0-only)', usable('MIT'))).toBe(false);
    expect(satisfies('(MIT AND GPL-3.0-only)', usable('MIT', 'GPL-3.0-only'))).toBe(true);
  });

  it('should check an exception as part of its license', () => {
    const license = 'GPL-2.0-only WITH Classpath-exception-2.0';
    expect(satisfies(license, usable(license))).toBe(true);
    expect(satisfies(license, usable('GPL-2.0-only'))).toBe(false);
  });

  it('should treat what it cannot parse as one license', () => {
    expect(satisfies('SEE LICENSE IN LICENSE.md', usable('SEE LICENSE IN LICENSE.md'))).toBe(true);
    expect(satisfies('SEE LICENSE IN LICENSE.md', usable('MIT'))).toBe(false);
  });
});

describe('matcher', () => {
  it('should ignore case and match whole licenses', () => {
    const matches = matcher(['mit']);
    expect(matches('MIT')).toBe(true);
    expect(matches('MIT-0')).toBe(false);
    expect(matches('X-MIT')).toBe(false);
  });

  it('should let * match any characters', () => {
    const matches = matcher(['GPL-*', '*BSD*']);
    expect(matches('GPL-3.0-or-later')).toBe(true);
    expect(matches('LGPL-3.0-only')).toBe(false);
    expect(matches('0BSD')).toBe(true);
    expect(matches('BSD-3-Clause')).toBe(true);
  });

  it('should treat every other character literally', () => {
    const matches = matcher(['GPL-3.0+', 'Apache-2.0']);
    expect(matches('GPL-3.0+')).toBe(true);
    expect(matches('GPL-3x0+')).toBe(false);
    expect(matches('GPL-3.0')).toBe(false);
    expect(matches('Apache-2x0')).toBe(false);
  });

  it('should match nothing without patterns', () => {
    expect(matcher([])('MIT')).toBe(false);
  });
});
