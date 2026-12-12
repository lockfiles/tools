#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import {
  type Lockfile,
  parseBunLock,
  parseLockfile,
  parseNpmLock,
  parsePnpmLock,
  parseYarnLock,
} from '@lockfiles/parse';
import { diffLockfiles } from './diff.js';
import { formatDiff } from './format.js';

const usage = `Usage:
  lofi-diff <before> <after> [options]
  lofi-diff --from <ref> [options]`;

const help = `Compare dependency changes in lockfiles of any package manager.

${usage}

Options:
  --from <ref>                 Compare a Git revision with the working tree
  --format text|json|markdown  Output format (default: text)
  --exit-code                  Exit with 1 when differences exist
  --no-color                   Disable terminal colours (also respects NO_COLOR)
  -h, --help                   Show help
  -V, --version                Show version

Examples:
  lofi-diff old/package-lock.json package-lock.json
  lofi-diff package-lock.json pnpm-lock.yaml
  lofi-diff --from HEAD
  lofi-diff --from main --format markdown > changes.md
  lofi-diff --from HEAD --exit-code

Git mode finds the nearest lockfile from the current directory up to the
repository root. It compares the same path at <ref> with the working tree,
including staged and unstaged changes. It does not fetch or use a merge base.

Exit codes: 0 success, 1 differences with --exit-code, 2 error.
`;

// Git blobs need filename-based parsing too, especially empty or malformed lockfiles.
const parsers = new Map<string, (text: string) => Lockfile>([
  ['npm-shrinkwrap.json', parseNpmLock],
  ['package-lock.json', parseNpmLock],
  ['pnpm-lock.yaml', parsePnpmLock],
  ['yarn.lock', parseYarnLock],
  ['bun.lock', parseBunLock],
]);

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

async function parseContent(text: string, file: string, label: string): Promise<Lockfile> {
  try {
    if (text.startsWith('\uFEFF')) text = text.slice(1);
    const parser = parsers.get(basename(file));
    return parser ? parser(text) : await parseLockfile(`${text}\n`);
  } catch (error) {
    throw new Error(`Cannot parse "${label}": ${messageOf(error)}`, { cause: error });
  }
}

async function readLockfile(file: string): Promise<Lockfile> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    throw new Error(`Cannot read "${file}": ${messageOf(error)}`, { cause: error });
  }
  return parseContent(text, file, file);
}

const exec = promisify(execFile);

async function git(args: string[], cwd: string, context: string): Promise<string> {
  try {
    const { stdout } = await exec('git', ['--no-pager', ...args], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' },
    });
    return stdout;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new Error(
        'Git is not installed or is not on PATH. Install Git or pass two file paths.',
        {
          cause: error,
        },
      );
    }
    const detail =
      error instanceof Error && 'stderr' in error && typeof error.stderr === 'string'
        ? error.stderr.trim() || error.message
        : messageOf(error);
    throw new Error(`${context}\n${detail}`, { cause: error });
  }
}

async function findGitLockfile(start: string, root: string): Promise<string> {
  for (let dir = start; ; dir = dirname(dir)) {
    const files = (await readdir(dir)).filter((name) => parsers.has(name)).sort();
    if (files.length > 1) {
      throw new Error(
        `Multiple lockfiles in "${dir}": ${files.join(', ')}. Pass two explicit file paths instead.`,
      );
    }
    if (files[0]) return join(dir, files[0]);
    if (dir === root || dirname(dir) === dir) break;
  }
  throw new Error(
    'No supported lockfile found between the current directory and the repository root. ' +
      'Run from the lockfile directory or pass two file paths.',
  );
}

async function gitLockfiles(ref: string): Promise<[Lockfile, Lockfile]> {
  const cwd = await realpath(process.cwd());
  const root = await realpath(
    (
      await git(
        ['rev-parse', '--show-toplevel'],
        cwd,
        'Not in a Git working tree. Run inside a repository or pass two file paths.',
      )
    ).replace(/\r?\n$/, ''),
  );
  const file = await findGitLockfile(cwd, root);
  const commit = (
    await git(
      ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`],
      root,
      `Cannot resolve Git revision "${ref}". Use a local branch, tag, or commit.`,
    )
  ).trim();
  const path = relative(root, file).split(sep).join('/');
  const text = await git(
    ['cat-file', 'blob', `${commit}:${path}`],
    root,
    `Cannot read "${path}" at Git revision "${ref}". The lockfile must exist at the same path in both versions.`,
  );
  return Promise.all([parseContent(text, file, `${ref}:${path}`), readLockfile(file)]);
}

function colourText(text: string): string {
  return text.replace(/^[+~!-] .+$/gm, (line) => {
    const colour = line.startsWith('+') ? 32 : line.startsWith('~') ? 33 : 31;
    return `\u001B[${colour}m${line}\u001B[0m`;
  });
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    process.stderr.write(
      `${usage}\n\nExample: lofi-diff --from HEAD\nRun lofi-diff --help for more examples and options.\n`,
    );
    return 2;
  }
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      from: { type: 'string' },
      format: { type: 'string', default: 'text' },
      'exit-code': { type: 'boolean' },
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
  const [beforeFile, afterFile] = positionals;
  let lockfiles: [Lockfile, Lockfile];
  if (values.from !== undefined) {
    if (!values.from || positionals.length !== 0) {
      throw new Error('Use --from <ref> without file arguments, or pass two file paths.');
    }
    lockfiles = await gitLockfiles(values.from);
  } else {
    if (positionals.length !== 2 || beforeFile === undefined || afterFile === undefined) {
      throw new Error(`Expected two file paths, or --from <ref>.\n\n${usage}`);
    }
    lockfiles = await Promise.all([readLockfile(beforeFile), readLockfile(afterFile)]);
  }
  const diff = diffLockfiles(...lockfiles);
  let output =
    format === 'json'
      ? JSON.stringify(
          diff,
          (_key, value: unknown) => (value instanceof Set ? [...value].sort() : value),
          2,
        )
      : formatDiff(diff, { format });
  if (
    format === 'text' &&
    process.stdout.isTTY &&
    !values['no-color'] &&
    !('NO_COLOR' in process.env)
  ) {
    output = colourText(output);
  }
  process.stdout.write(`${output}\n`);
  return values['exit-code'] && !diff.isEmpty ? 1 : 0;
}

process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(process.exitCode ?? 0);
  process.stderr.write(`lofi-diff: ${error.message}\n`);
  process.exitCode = 2;
});

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`lofi-diff: ${messageOf(error)}\n`);
    process.exitCode = 2;
  },
);
