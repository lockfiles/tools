import type { LockEntry, Lockfile } from '@lockfiles/parse';
import { matcher, satisfies } from './spdx.js';
import type { LicenseCount, LicenseOptions, LicenseReport, LicensedPackage } from './types.js';

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const byNameAndVersion = (a: LicensedPackage, b: LicensedPackage): number =>
  compare(a.name, b.name) || a.version.localeCompare(b.version, 'en', { numeric: true });

const byCount = (a: LicenseCount, b: LicenseCount): number =>
  Number(a.license === null) - Number(b.license === null) ||
  b.count - a.count ||
  compare(a.license ?? '', b.license ?? '');

function policyOf({ allow, deny }: LicenseOptions): (license: string | null) => boolean {
  const isAllowed = allow?.length ? matcher(allow) : undefined;
  const isDenied = deny?.length ? matcher(deny) : undefined;
  return (license) => {
    if (license === null) return !isAllowed;
    return satisfies(license, (term) => (!isAllowed || isAllowed(term)) && !isDenied?.(term));
  };
}

const licensed = (entry: LockEntry): LicensedPackage => ({
  name: entry.name,
  version: entry.version,
  license: entry.license?.trim() || null,
});

export function reportLicenses(lockfile: Lockfile, options: LicenseOptions = {}): LicenseReport {
  const { allow, deny, ...scopes } = options;
  const isCompliant = policyOf({ allow, deny });
  const packages = lockfile
    .getAll(scopes)
    .filter((entry) => entry.source !== 'workspace')
    .map(licensed)
    .sort(byNameAndVersion);

  const counts = new Map<string | null, number>();
  for (const { license } of packages) counts.set(license, (counts.get(license) ?? 0) + 1);
  const licenses = [...counts].map(([license, count]) => ({ license, count })).sort(byCount);

  const violations = packages.filter(({ license }) => !isCompliant(license));
  return { licenses, packages, violations, ok: violations.length === 0 };
}
