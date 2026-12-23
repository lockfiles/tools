import { access, readFile, readdir, stat } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  keyOf,
  parseBunLock,
  parseLockfile,
  parseNpmLock,
  parsePnpmLock,
  parseYarnLock,
} from './index.js';
import type { LockEntry, Lockfile, PackageManager, Source } from './index.js';

type Command = 'parse' | 'stats' | 'why' | 'duplicates';

const subcommands = new Set<string>(['stats', 'why', 'duplicates']);

function usageOf(name: string, command?: Command): string {
  if (command) {
    const subject = command === 'why' ? ' <package>' : '';
    return `Usage:\n  ${name} ${command}${subject} [path] [options]`;
  }
  return `Usage:
  ${name} [path] [options]
  ${name} stats [path] [options]
  ${name} why <package> [path] [options]
  ${name} duplicates [path] [options]`;
}

function helpOf(name: string, command?: Command): string {
  const shows = (...commands: Command[]): boolean => !command || commands.includes(command);
  const examples = {
    parse: `${name} parse pnpm-lock.yaml
  ${name} parse --format json`,
    stats: `${name} stats
  ${name} stats --full
  ${name} stats pnpm-lock.yaml --prod --format json`,
    why: `${name} why react
  ${name} why @types/node@22.10.2 pnpm-lock.yaml`,
    duplicates: `${name} duplicates
  ${name} duplicates --prod --format json`,
  };
  const sections = ['Explore a lockfile of any package manager.', usageOf(name, command)];
  if (!command) {
    sections.push(`Commands:
  (default)                    Show the stats, or the whole lockfile with --format json
  stats                        Show the stats of the lockfile
  why <package>                Show why a package is installed
  duplicates                   List the packages that have more than one version`);
  }
  const options = ['Options:'];
  if (shows('stats')) {
    options.push('  --full                       Show all stats, not just the important ones');
  }
  if (shows('stats', 'duplicates')) {
    options.push('  --prod                       Leave out dev dependencies');
  }
  if (shows('why')) {
    options.push(
      '  --limit <n>                  Show at most n chains for each version in why (default: 10)',
    );
  }
  options.push(`  --format text|json           Output format (default: text)
  -h, --help                   Show help
  -V, --version                Show version`);
  sections.push(options.join('\n'));
  const example = command
    ? examples[command]
    : `${name}
  ${name} stats --full
  ${name} why react
  ${name} why @types/node@22.10.2 pnpm-lock.yaml
  ${name} duplicates --prod --format json`;
  sections.push(`Examples:\n  ${example}`);
  sections.push(`The path is a lockfile or a folder. Folders are searched upwards for a lockfile,
up to the repository root.`);
  if (shows('stats')) {
    sections.push(`Packages are counted without your workspaces. Direct packages are dependencies
of your project or its workspaces, all others are transitive. Duplicates are
packages with more than one version. --full adds optional and unreachable
packages, extra versions, deprecated packages, install scripts, where the
packages come from and the direct dependencies that pull in the most packages.
Stats that the lockfile does not record are left out.`);
  }
  if (shows('why')) {
    sections.push(`The package is a name like react, or a name with an exact version like
react@18.3.1. Without a version, every installed version is explained. Each line
is a chain that starts with a dependency of your project, and every package in
it depends on the next one.`);
  }
  if (shows('parse')) {
    sections.push(`With --format json, ${command ? 'parse' : 'the default command'} prints the whole lockfile in a format
that is the same for all package managers.`);
  }
  sections.push(
    shows('why')
      ? 'Exit codes: 0 success, 1 package not found, 2 error.'
      : 'Exit codes: 0 success, 2 error.',
  );
  return `${sections.join('\n\n')}\n`;
}

const parsers = new Map<string, (text: string) => Lockfile>([
  ['npm-shrinkwrap.json', parseNpmLock],
  ['package-lock.json', parseNpmLock],
  ['pnpm-lock.yaml', parsePnpmLock],
  ['yarn.lock', parseYarnLock],
  ['bun.lock', parseBunLock],
]);

type Format = 'text' | 'json';

interface Duplicate {
  name: string;
  versions: string[];
}

interface Dependency {
  name: string;
  version: string;
  packages: number;
}

interface Stats {
  file: string;
  kind: PackageManager;
  lockfileVersion: string | null;
  packages: number;
  production: number | null;
  development: number | null;
  direct: number | null;
  transitive: number | null;
  workspaces: number;
  duplicates: number;
  optional?: number | null;
  unreachable?: number | null;
  extraVersions?: number;
  deprecated?: number;
  installScripts?: number;
  sources?: Record<string, number>;
  largest?: Dependency[];
}

interface Explanation {
  name: string;
  version: string;
  chains: string[][];
  truncated: boolean;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const compareVersions = (a: string, b: string): number =>
  a.localeCompare(b, 'en', { numeric: true });

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

const idOf = ({ name, version }: LockEntry): string => keyOf(name, version);

const write = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

async function locateLockfile(path: string): Promise<string> {
  const target = resolve(path);
  const info = await stat(target).catch((error: unknown) => {
    throw new Error(`Cannot read "${path}": ${messageOf(error)}`, { cause: error });
  });
  if (!info.isDirectory()) return target;

  for (let dir = target; ; dir = dirname(dir)) {
    const files = (await readdir(dir)).filter((name) => parsers.has(name)).sort();
    if (files.length > 1) {
      throw new Error(
        `Multiple lockfiles in "${dir}": ${files.join(', ')}. Pass the path of one of them.`,
      );
    }
    if (files[0]) return join(dir, files[0]);
    if ((await exists(join(dir, '.git'))) || dirname(dir) === dir) break;
  }
  throw new Error(
    `No supported lockfile found in "${path}" or its parent folders up to the repository root. Pass the path of a lockfile.`,
  );
}

async function readLockfile(file: string): Promise<Lockfile> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    throw new Error(`Cannot read "${file}": ${messageOf(error)}`, { cause: error });
  }
  try {
    if (text.startsWith('\uFEFF')) text = text.slice(1);
    const parser = parsers.get(basename(file));
    return parser ? parser(text) : await parseLockfile(`${text}\n`);
  } catch (error) {
    throw new Error(`Cannot parse "${file}": ${messageOf(error)}`, { cause: error });
  }
}

function limitOf(text: string | undefined): number {
  if (text === undefined) return 10;
  const limit = Number(text);
  if (!/^[1-9]\d*$/.test(text) || !Number.isSafeInteger(limit)) {
    throw new Error(`Invalid limit "${text}". Use a whole number greater than 0.`);
  }
  return limit;
}

function pathOf(args: string[], usage: string, subject = ''): string {
  const [path = '.', ...extra] = args;
  if (extra.length > 0) throw new Error(`Expected ${subject}one lockfile or folder.\n\n${usage}`);
  return path;
}

function scopeOf(lockfile: Lockfile, prod: boolean): LockEntry[] {
  return prod ? lockfile.getAll({ dev: false }) : [...lockfile];
}

function duplicatesOf(entries: LockEntry[]): Duplicate[] {
  const versions = new Map<string, string[]>();
  for (const { name, version } of entries) {
    versions.set(name, [...(versions.get(name) ?? []), version]);
  }
  return [...versions]
    .filter(([, list]) => list.length > 1)
    .map(([name, list]) => ({ name, versions: list.sort(compareVersions) }))
    .sort((a, b) => compare(a.name, b.name));
}

function directOf(lockfile: Lockfile, packages: Set<LockEntry>, prod: boolean): Set<LockEntry> {
  const direct = new Set<LockEntry>();
  for (const importer of lockfile.importers.values()) {
    const keys = [
      ...importer.dependencies,
      ...importer.optionalDependencies,
      ...importer.peerDependencies,
      ...(prod ? [] : importer.devDependencies),
    ];
    for (const key of keys) {
      const entry = lockfile.entries.get(key);
      if (entry && packages.has(entry)) direct.add(entry);
    }
  }
  return direct;
}

function largestOf(lockfile: Lockfile, direct: Set<LockEntry>): Dependency[] {
  return [...direct]
    .map((entry) => ({
      name: entry.name,
      version: entry.version,
      packages: [...lockfile.traverse({ from: [entry] })].filter(
        (dependency) => dependency !== entry && dependency.source !== 'workspace',
      ).length,
    }))
    .filter(({ packages }) => packages > 0)
    .sort(
      (a, b) =>
        b.packages - a.packages || compare(a.name, b.name) || compareVersions(a.version, b.version),
    )
    .slice(0, 5);
}

function statsOf(lockfile: Lockfile, file: string, prod: boolean, full: boolean): Stats {
  const scope = scopeOf(lockfile, prod);
  const packages = scope.filter((entry) => entry.source !== 'workspace');
  const countOf = (field: 'dev' | 'optional'): number | null =>
    packages.some((entry) => entry[field] === undefined)
      ? null
      : packages.filter((entry) => entry[field]).length;
  const development = countOf('dev');
  const hasProject = lockfile.importers.size > 0;
  const direct = directOf(lockfile, new Set(packages), prod);
  const duplicates = duplicatesOf(scope);
  const stats: Stats = {
    file: relative(process.cwd(), file),
    kind: lockfile.kind,
    lockfileVersion: lockfile.lockfileVersion ?? null,
    packages: packages.length,
    production: development === null ? null : packages.length - development,
    development,
    direct: hasProject ? direct.size : null,
    transitive: hasProject ? packages.length - direct.size : null,
    workspaces: [...lockfile.importers.keys()].filter((path) => path !== '').length,
    duplicates: duplicates.length,
  };
  if (!full) return stats;

  const reachable = new Set(lockfile.traverse());
  const sources = new Map<Source, number>();
  for (const { source } of packages) {
    if (source) sources.set(source, (sources.get(source) ?? 0) + 1);
  }
  return {
    ...stats,
    optional: countOf('optional'),
    unreachable: hasProject ? packages.filter((entry) => !reachable.has(entry)).length : null,
    extraVersions: duplicates.reduce((sum, { versions }) => sum + versions.length - 1, 0),
    deprecated: packages.filter((entry) => entry.deprecated !== undefined).length,
    installScripts: packages.filter((entry) => entry.hasInstallScript).length,
    sources: Object.fromEntries([...sources].sort((a, b) => b[1] - a[1] || compare(a[0], b[0]))),
    largest: hasProject ? largestOf(lockfile, direct) : [],
  };
}

function table(rows: [string, number][]): string[] {
  const width = Math.max(...rows.map(([label]) => label.length));
  const digits = Math.max(...rows.map(([, value]) => String(value).length));
  return rows.map(([label, value]) => `${label.padEnd(width)}  ${String(value).padStart(digits)}`);
}

function formatStats(stats: Stats, prod: boolean): string {
  const { kind, lockfileVersion } = stats;
  const type = lockfileVersion === null ? kind : `${kind}, lockfile version ${lockfileVersion}`;
  const rows: [string, number | null | undefined][] = [
    ['Packages', stats.packages],
    ['Production', prod ? null : stats.production],
    ['Development', prod ? null : stats.development],
    ['Optional', stats.optional],
    ['Direct', stats.direct],
    ['Transitive', stats.transitive],
    ['Unreachable', stats.unreachable],
    ['Workspaces', stats.workspaces || null],
    ['Duplicates', stats.duplicates],
    ['Extra versions', stats.extraVersions],
    ['Deprecated', stats.deprecated || null],
    ['Install scripts', stats.installScripts || null],
  ];
  const lines = [
    `${stats.file} (${type})${prod ? ', production only' : ''}`,
    '',
    ...table(rows.filter((row): row is [string, number] => typeof row[1] === 'number')),
  ];
  const sources = Object.entries(stats.sources ?? {});
  if (sources.length > 0) {
    lines.push('', 'Sources', ...table(sources).map((line) => `  ${line}`));
  }
  if (stats.largest?.length) {
    const largest = stats.largest.map(({ name, version, packages }): [string, number] => [
      keyOf(name, version),
      packages,
    ]);
    lines.push(
      '',
      'Direct dependencies that pull in the most packages',
      ...table(largest).map((line) => `  ${line}`),
    );
  }
  return lines.join('\n');
}

function formatDuplicates(duplicates: Duplicate[]): string {
  if (duplicates.length === 0) return 'No duplicates.';
  const width = Math.max(...duplicates.map(({ name }) => name.length));
  const verb = duplicates.length === 1 ? 'has' : 'have';
  return [
    `${plural(duplicates.length, 'package')} ${verb} more than one version`,
    '',
    ...duplicates.map(({ name, versions }) => `${name.padEnd(width)}  ${versions.join(', ')}`),
  ].join('\n');
}

function addProjectRoot(lockfile: Lockfile): void {
  const { dependencies } = lockfile.importer('');
  for (const entry of lockfile) {
    if (lockfile.dependentsOf(entry.name, entry.version).length === 0) {
      dependencies.add(idOf(entry));
    }
  }
}

function splitSpec(spec: string): { name: string; version?: string } {
  const at = spec.lastIndexOf('@');
  return at > 0 ? { name: spec.slice(0, at), version: spec.slice(at + 1) } : { name: spec };
}

function explain(lockfile: Lockfile, entry: LockEntry, limit: number): Explanation {
  const chains = lockfile.why(entry.name, entry.version, { limit: limit + 1 });
  return {
    name: entry.name,
    version: entry.version,
    chains: chains.slice(0, limit).map((chain) => chain.map(idOf)),
    truncated: chains.length > limit,
  };
}

function formatExplanations(explanations: Explanation[]): string {
  return explanations
    .map(({ name, version, chains, truncated }) => {
      const lines = chains.map((chain) => `  ${chain.join(' > ')}`);
      if (lines.length === 0) lines.push('  Not reachable from the dependencies of the project.');
      if (truncated) lines.push('  More chains exist. Use --limit to show more.');
      return [keyOf(name, version), ...lines].join('\n');
    })
    .join('\n\n');
}

function why(
  lockfile: Lockfile,
  spec: string,
  limit: number,
  format: Format,
  program: string,
): number {
  const { name, version } = splitSpec(spec);
  const installed = lockfile.entriesOf(name).sort((a, b) => compareVersions(a.version, b.version));
  const entries =
    version === undefined ? installed : installed.filter((entry) => entry.version === version);

  if (entries.length === 0) {
    const versions = installed.map((entry) => entry.version).join(', ');
    const hint =
      installed.length === 0
        ? ''
        : ` Installed ${installed.length === 1 ? 'version' : 'versions'}: ${versions}.`;
    process.stderr.write(`${program}: ${spec} is not in the lockfile.${hint}\n`);
    if (format === 'json') write('[]');
    return 1;
  }

  const hasProject = lockfile.importers.size > 0;
  if (!hasProject) addProjectRoot(lockfile);
  const explanations = entries.map((entry) => explain(lockfile, entry, limit));
  write(
    format === 'json' ? JSON.stringify(explanations, null, 2) : formatExplanations(explanations),
  );
  if (!hasProject) {
    process.stderr.write(
      `${program}: This lockfile does not list the dependencies of the project. Every chain starts at a package that no other package depends on.\n`,
    );
  }
  return 0;
}

export async function runCli(
  args: string[],
  {
    name = 'lofi-parse',
    version,
    command,
    prepare,
  }: {
    name?: string;
    version?: string;
    command?: Command;
    prepare?: (lockfile: Lockfile, file: string) => Promise<unknown>;
  } = {},
): Promise<number> {
  const usage = usageOf(name, command);
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      full: { type: 'boolean' },
      prod: { type: 'boolean' },
      limit: { type: 'string' },
      format: { type: 'string', default: 'text' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'V' },
    },
  });
  if (values.help) {
    process.stdout.write(helpOf(name, command));
    return 0;
  }
  if (values.version) {
    if (version === undefined) {
      const pkg: { version: string } = JSON.parse(
        await readFile(new URL('../package.json', import.meta.url), 'utf8'),
      );
      version = pkg.version;
    }
    process.stdout.write(`${version}\n`);
    return 0;
  }
  const format = values.format;
  if (format !== 'text' && format !== 'json') {
    throw new Error(`Unknown format "${format}". Choose text or json.`);
  }

  const [first = '', ...rest] = positionals;
  const action = command ?? (subcommands.has(first) ? (first as Command) : 'parse');
  const operands = command || action === 'parse' ? positionals : rest;
  if (values.limit !== undefined && action !== 'why') {
    throw new Error('--limit only works with why.');
  }
  if (values.full && action !== 'stats') throw new Error('--full only works with stats.');
  if (values.prod && action !== 'stats' && action !== 'duplicates') {
    throw new Error('--prod only works with stats and duplicates.');
  }

  let spec = '';
  let paths = operands;
  if (action === 'why') {
    [spec = '', ...paths] = operands;
    if (!spec) throw new Error(`Expected a package, like react or react@18.3.1.\n\n${usage}`);
  }
  const limit = limitOf(values.limit);
  const path = pathOf(paths, usage, action === 'why' ? 'a package and ' : '');
  const file = await locateLockfile(path);
  const lockfile = await readLockfile(file);
  await prepare?.(lockfile, file);
  if (action === 'why') return why(lockfile, spec, limit, format, name);

  const prod = values.prod ?? false;
  if (prod && lockfile.filter((entry) => entry.dev === undefined).length > 0) {
    throw new Error(
      `--prod needs to know which packages are dev dependencies, but ${basename(file)} does not record that.`,
    );
  }
  if (action === 'duplicates') {
    const list = duplicatesOf(scopeOf(lockfile, prod));
    write(format === 'json' ? JSON.stringify(list, null, 2) : formatDuplicates(list));
  } else if (action === 'parse' && format === 'json') {
    write(JSON.stringify(lockfile, null, 2));
  } else {
    const stats = statsOf(lockfile, file, prod, values.full ?? false);
    write(format === 'json' ? JSON.stringify(stats, null, 2) : formatStats(stats, prod));
  }
  return 0;
}
