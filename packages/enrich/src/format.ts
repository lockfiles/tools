import type { LicenseFormatOptions, LicenseReport, LicensedPackage } from './types.js';

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

const nameOf = (license: string | null): string => license ?? 'Unknown';

const idOf = ({ name, version }: LicensedPackage): string => `${name}@${version}`;

const reasonOf = ({ license }: LicensedPackage): string =>
  license === null ? 'has no license information' : `uses ${license}`;

const cell = (text: string): string => text.replaceAll('|', '\\|');

function summary(report: LicenseReport): string {
  const unknown = report.licenses.find(({ license }) => license === null)?.count ?? 0;
  const known = report.licenses.length - (unknown > 0 ? 1 : 0);
  const parts = [plural(report.packages.length, 'package'), plural(known, 'license')];
  if (unknown > 0) parts.push(`${unknown} unknown`);
  return parts.join(', ');
}

function groupsOf(report: LicenseReport): Map<string | null, LicensedPackage[]> {
  const groups = new Map<string | null, LicensedPackage[]>();
  for (const { license } of report.licenses) groups.set(license, []);
  for (const entry of report.packages) {
    const group = groups.get(entry.license);
    if (group) group.push(entry);
    else groups.set(entry.license, [entry]);
  }
  return groups;
}

function formatText(report: LicenseReport, list: boolean): string {
  if (report.packages.length === 0) return 'No packages.';
  const lines = [summary(report)];

  if (list) {
    for (const [license, packages] of groupsOf(report)) {
      lines.push('', `${nameOf(license)} (${packages.length})`);
      for (const entry of packages) lines.push(`  ${idOf(entry)}`);
    }
  } else {
    const width = Math.max(...report.licenses.map(({ license }) => nameOf(license).length));
    const digits = Math.max(...report.licenses.map(({ count }) => String(count).length));
    lines.push('');
    for (const { license, count } of report.licenses) {
      lines.push(`${nameOf(license).padEnd(width)}  ${String(count).padStart(digits)}`);
    }
  }

  if (report.violations.length > 0) {
    lines.push('', `License policy violated by ${plural(report.violations.length, 'package')}`, '');
    for (const entry of report.violations) lines.push(`! ${idOf(entry)} ${reasonOf(entry)}`);
  }
  return lines.join('\n');
}

function formatMarkdown(report: LicenseReport, list: boolean): string {
  if (report.packages.length === 0) return '## Licenses\n\nNo packages.';
  const lines = ['## Licenses', '', summary(report)];

  if (list) {
    for (const [license, packages] of groupsOf(report)) {
      lines.push('', `### ${cell(nameOf(license))} (${packages.length})`, '');
      for (const entry of packages) lines.push(`- \`${idOf(entry)}\``);
    }
  } else {
    lines.push('', '| License | Packages |', '| --- | ---: |');
    for (const { license, count } of report.licenses) {
      lines.push(`| ${cell(nameOf(license))} | ${count} |`);
    }
  }

  if (report.violations.length > 0) {
    lines.push('', '### Policy violations', '');
    lines.push(
      '> [!WARNING]',
      `> License policy violated by ${plural(report.violations.length, 'package')}.`,
      '',
    );
    for (const entry of report.violations) lines.push(`- \`${idOf(entry)}\` ${reasonOf(entry)}`);
  }
  return lines.join('\n');
}

export function formatLicenseReport(
  report: LicenseReport,
  options: LicenseFormatOptions = {},
): string {
  const list = options.list ?? false;
  return options.format === 'markdown' ? formatMarkdown(report, list) : formatText(report, list);
}
