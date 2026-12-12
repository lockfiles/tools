#!/usr/bin/env node
import { access, readFile, readdir, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  type Lockfile,
  parseBunLock,
  parseLockfile,
  parseNpmLock,
  parsePnpmLock,
  parseYarnLock,
} from '@lockfiles/parse';
import { enrich } from './enrich.js';
import { formatLicenseReport } from './format.js';
import { reportLicenses } from './licenses.js';
import type { RegistryOptions } from './types.js';

const usage = `Usage:
  lofi-enrich licenses [path] [options]`;

const help = `Report the licenses of the packages in a lockfile of any package manager.

${usage}

Options:
  --deny <licenses>            Exit with 1 when a package uses one of these licenses
  --allow <licenses>           Exit with 1 when a package uses any other license
  --list                       List the packages of each license
  --prod                       Leave out dev dependencies
  --online                     Look up missing licenses on the npm registry
  --registry <url>             Look them up on another registry (implies --online)
  --format text|json|markdown  Output format (default: text)
  --no-color                   Disable terminal colours (also respects NO_COLOR)
  -h, --help                   Show help
  -V, --version                Show version

Examples:
  lofi-enrich licenses
  lofi-enrich licenses --list --prod
  lofi-enrich licenses --deny 'GPL-*,AGPL-*'
  lofi-enrich licenses --allow 'MIT,ISC,Apache-2.0,BSD-*' --prod
  lofi-enrich licenses pnpm-lock.yaml --online --format markdown

The path is a lockfile or a folder. Folders are searched upwards for a lockfile,
up to the repository root.

npm lockfiles contain licenses. For pnpm, yarn and bun they are read from
node_modules. Use --online for packages that are not installed.

--deny and --allow take comma-separated licenses and can be repeated. Names are
compared without case, and * matches any characters. In an SPDX expression,
(MIT OR GPL-3.0-only) needs one usable license, and (MIT AND GPL-3.0-only) needs
both. Packages without a license only fail --allow.

Exit codes: 0 success, 1 license policy violated, 2 error.
`;

const parsers = new Map<string, (text: string) => Lockfile>([
  ['npm-shrinkwrap.json', parseNpmLock],
  ['package-lock.json', parseNpmLock],
  ['pnpm-lock.yaml', parsePnpmLock],
  ['yarn.lock', parseYarnLock],
  ['bun.lock', parseBunLock],
]);

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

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

const isHttpUrl = (text: string): boolean =>
  URL.canParse(text) && /^https?:$/.test(new URL(text).protocol);

function registryOf(
  url: string | undefined,
  online: boolean | undefined,
): boolean | RegistryOptions {
  if (url === undefined) return online ?? false;
  if (!isHttpUrl(url)) throw new Error(`Invalid registry URL "${url}". Use an http or https URL.`);
  return { url };
}

const listOf = (values: string[] | undefined): string[] =>
  (values ?? [])
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter(Boolean);

const colourText = (text: string): string =>
  text.replace(/^! .+$/gm, (line) => `\u001B[31m${line}\u001B[0m`);

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    process.stderr.write(
      `${usage}\n\nExample: lofi-enrich licenses\nRun lofi-enrich --help for more examples and options.\n`,
    );
    return 2;
  }
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      deny: { type: 'string', multiple: true },
      allow: { type: 'string', multiple: true },
      list: { type: 'boolean' },
      prod: { type: 'boolean' },
      online: { type: 'boolean' },
      registry: { type: 'string' },
      format: { type: 'string', default: 'text' },
      'no-color': { type: 'boolean' },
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
  if (format !== 'text' && format !== 'json' && format !== 'markdown') {
    throw new Error(`Unknown format "${format}". Choose text, json, or markdown.`);
  }
  const [command, path = '.', ...extra] = positionals;
  if (command !== 'licenses') {
    throw new Error(
      command === undefined
        ? `Expected the licenses command.\n\n${usage}`
        : `Unknown command "${command}". Use licenses.\n\n${usage}`,
    );
  }
  if (extra.length > 0) throw new Error(`Expected one lockfile or folder.\n\n${usage}`);
  const registry = registryOf(values.registry, values.online);

  const scope = { dev: !values.prod };
  const file = await locateLockfile(path);
  const lockfile = await readLockfile(file);
  const { failed } = await enrich(lockfile, {
    projectDir: dirname(file),
    fields: ['license'],
    scope,
    registry,
  });
  const report = reportLicenses(lockfile, {
    ...scope,
    allow: listOf(values.allow),
    deny: listOf(values.deny),
  });

  let output =
    format === 'json'
      ? JSON.stringify(report, null, 2)
      : formatLicenseReport(report, { format, list: values.list });
  if (
    format === 'text' &&
    process.stdout.isTTY &&
    !values['no-color'] &&
    !('NO_COLOR' in process.env)
  ) {
    output = colourText(output);
  }
  process.stdout.write(`${output}\n`);

  const unknown = report.licenses.find(({ license }) => license === null)?.count ?? 0;
  const [firstFailure] = failed;
  if (firstFailure) {
    process.stderr.write(
      `lofi-enrich: Could not look up ${failed.length} ${failed.length === 1 ? 'package' : 'packages'} on the registry, for example ${firstFailure.key}: ${firstFailure.error}\n`,
    );
  } else if (unknown > 0 && !registry && lockfile.kind !== 'npm') {
    process.stderr.write(
      `lofi-enrich: ${unknown} ${unknown === 1 ? 'package has' : 'packages have'} no license information. Install the dependencies or use --online to look them up on the npm registry.\n`,
    );
  }
  return report.ok ? 0 : 1;
}

process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(process.exitCode ?? 0);
  process.stderr.write(`lofi-enrich: ${error.message}\n`);
  process.exitCode = 2;
});

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`lofi-enrich: ${messageOf(error)}\n`);
    process.exitCode = 2;
  },
);
