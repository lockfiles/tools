#!/usr/bin/env node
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
import type { LockEntry, Lockfile } from './index.js';

const usage = `Usage:
  lofi-parse [path] [options]
  lofi-parse why <package> [path] [options]
  lofi-parse duplicates [path] [options]`;

const help = `Explore a lockfile of any package manager.

${usage}

Commands:
  (default)                    Show the lockfile type and the number of packages
  why <package>                Show why a package is installed
  duplicates                   List the packages that have more than one version

Options:
  --limit <n>                  Show at most n chains for each version in why (default: 10)
  --format text|json           Output format (default: text)
  -h, --help                   Show help
  -V, --version                Show version

Examples:
  lofi-parse
  lofi-parse why react
  lofi-parse why @types/node@22.10.2 pnpm-lock.yaml
  lofi-parse duplicates --format json

The path is a lockfile or a folder. Folders are searched upwards for a lockfile,
up to the repository root.

The package is a name like react, or a name with an exact version like
react@18.3.1. Without a version, every installed version is explained. Each line
is a chain that starts with a dependency of your project, and every package in
it depends on the next one.

With --format json, the default command prints the whole lockfile in a format
that is the same for all package managers.

Exit codes: 0 success, 1 package not found, 2 error.
`;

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

function pathOf(args: string[], subject = ''): string {
  const [path = '.', ...extra] = args;
  if (extra.length > 0) throw new Error(`Expected ${subject}one lockfile or folder.\n\n${usage}`);
  return path;
}

function summarize(lockfile: Lockfile, file: string): string {
  const { kind, lockfileVersion } = lockfile;
  const type =
    lockfileVersion === undefined ? kind : `${kind}, lockfile version ${lockfileVersion}`;
  return [
    `${relative(process.cwd(), file)} (${type})`,
    `${plural(lockfile.size, 'package')}, ${lockfile.duplicates().size} with more than one version`,
  ].join('\n');
}

function duplicatesOf(lockfile: Lockfile): Duplicate[] {
  return [...lockfile.duplicates()]
    .map(([name, entries]) => ({
      name,
      versions: entries.map(({ version }) => version).sort(compareVersions),
    }))
    .sort((a, b) => compare(a.name, b.name));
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

function why(lockfile: Lockfile, spec: string, limit: number, format: Format): number {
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
    process.stderr.write(`lofi-parse: ${spec} is not in the lockfile.${hint}\n`);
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
      'lofi-parse: This lockfile does not list the dependencies of the project. Every chain starts at a package that no other package depends on.\n',
    );
  }
  return 0;
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      limit: { type: 'string' },
      format: { type: 'string', default: 'text' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'V' },
    },
  });
  if (values.help) {
    process.stdout.write(help);
    return 0;
  }
  if (values.version) {
    const { version }: { version: string } = JSON.parse(
      await readFile(new URL('../package.json', import.meta.url), 'utf8'),
    );
    process.stdout.write(`${version}\n`);
    return 0;
  }
  const format = values.format;
  if (format !== 'text' && format !== 'json') {
    throw new Error(`Unknown format "${format}". Choose text or json.`);
  }

  const [first, ...rest] = positionals;
  if (first === 'why') {
    const [spec, ...args] = rest;
    if (!spec) throw new Error(`Expected a package, like react or react@18.3.1.\n\n${usage}`);
    const limit = limitOf(values.limit);
    const path = pathOf(args, 'a package and ');
    return why(await readLockfile(await locateLockfile(path)), spec, limit, format);
  }

  if (values.limit !== undefined) throw new Error('--limit only works with why.');
  const duplicates = first === 'duplicates';
  const path = pathOf(duplicates ? rest : positionals);
  const file = await locateLockfile(path);
  const lockfile = await readLockfile(file);
  if (duplicates) {
    const list = duplicatesOf(lockfile);
    write(format === 'json' ? JSON.stringify(list, null, 2) : formatDuplicates(list));
  } else {
    write(format === 'json' ? JSON.stringify(lockfile, null, 2) : summarize(lockfile, file));
  }
  return 0;
}

process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(process.exitCode ?? 0);
  process.stderr.write(`lofi-parse: ${error.message}\n`);
  process.exitCode = 2;
});

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`lofi-parse: ${messageOf(error)}\n`);
    process.exitCode = 2;
  },
);
