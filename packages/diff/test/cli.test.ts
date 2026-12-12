import { execFileSync, spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const cli = join(import.meta.dirname, '../dist/cli.js');
const before = join(import.meta.dirname, 'fixtures/before/package-lock.json');
const after = join(import.meta.dirname, 'fixtures/after/package-lock.json');
const pnpm = join(import.meta.dirname, 'fixtures/after-pnpm/pnpm-lock.yaml');
const expectedText = `1 added, 1 removed, 4 updated

+ semver@7.6.3
- lodash@4.17.20
~ picocolors 1.1.1 -> 1.0.1 (minor downgrade)
~ react 18.2.0 -> 18.3.1 (minor upgrade)
~ react-dom 18.2.0 -> 18.3.1 (minor upgrade)
~ typescript 5.5.4 -> 5.6.3 (minor upgrade)
`;

let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'lockfiles-diff-')));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function run(
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; tty?: boolean } = {},
) {
  const env = { ...process.env };
  delete env.NO_COLOR;
  delete env.FORCE_COLOR;
  const result = spawnSync(
    process.execPath,
    [
      ...(options.tty ? ['--import', 'data:text/javascript,process.stdout.isTTY=true'] : []),
      cli,
      ...args,
    ],
    {
      cwd: options.cwd ?? root,
      env: { ...env, ...options.env },
      encoding: 'utf8',
      timeout: 10_000,
    },
  );
  if (result.error) throw result.error;
  expect(result.signal).toBeNull();
  return result;
}

function expectError(result: ReturnType<typeof run>, message: string) {
  expect(result.status).toBe(2);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain(message);
  expect(result.stderr).not.toMatch(/\n\s+at /);
}

describe('CLI', () => {
  it('prints a text diff without treating differences as an error by default', () => {
    const result = run([before, after]);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe(expectedText);
    expect(result.stderr).toBe('');
  });

  it('detects different package managers and supports filenames after --', async () => {
    await copyFile(before, join(root, '-before.lock'));
    await copyFile(pnpm, join(root, '-after.lock'));
    const result = run(['--', '-before.lock', '-after.lock']);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe(expectedText);
    expect(result.stderr).toBe('');
  });

  it('only returns 1 for differences when --exit-code is requested', () => {
    const changed = run([before, after, '--exit-code']);
    expect(changed.status).toBe(1);
    expect(changed.stdout).toBe(expectedText);
    expect(changed.stderr).toBe('');

    const unchanged = run([after, pnpm, '--exit-code']);
    expect(unchanged.status).toBe(0);
    expect(unchanged.stdout).toBe('No changes.\n');
    expect(unchanged.stderr).toBe('');
  });

  it('writes standalone JSON with dependency sets preserved as arrays', () => {
    const result = run([before, after, '--format', 'json', '--exit-code'], { tty: true });

    expect(result.status).toBe(1);
    expect(result.stderr).toBe('');
    const diff = JSON.parse(result.stdout);
    expect(Object.keys(diff)).toEqual([
      'added',
      'removed',
      'changed',
      'integrityChanged',
      'isEmpty',
    ]);
    expect(diff.isEmpty).toBe(false);
    expect(diff.added).toMatchObject([{ name: 'semver', version: '7.6.3', dependencies: [] }]);
    expect(diff.removed).toMatchObject([{ name: 'lodash', version: '4.17.20' }]);
    expect(diff.changed).toHaveLength(4);
    expect(diff.changed).toContainEqual(
      expect.objectContaining({
        name: 'react',
        direction: 'upgrade',
        bump: 'minor',
        before: [
          expect.objectContaining({
            version: '18.2.0',
            dependencies: ['loose-envify@1.4.0'],
            optionalDependencies: [],
            peerDependencies: [],
          }),
        ],
        after: [expect.objectContaining({ version: '18.3.1' })],
      }),
    );
    expect(diff.integrityChanged).toEqual([]);

    const empty = run([after, after, '--format=json']);
    expect(empty.status).toBe(0);
    expect(JSON.parse(empty.stdout)).toEqual({
      added: [],
      removed: [],
      changed: [],
      integrityChanged: [],
      isEmpty: true,
    });
  });

  it('writes Markdown without terminal colours even on a terminal', () => {
    const result = run([before, after, '--format=markdown'], { tty: true });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('## Dependency changes\n\n1 added, 1 removed, 4 updated\n');
    expect(result.stdout).toContain('| `react` | 18.2.0 | 18.3.1 | minor upgrade |');
    expect(result.stdout).not.toContain('\u001B');
    expect(result.stderr).toBe('');
  });

  it('colours only terminal text and respects --no-color and NO_COLOR', () => {
    const coloured = run([before, after], { tty: true });
    expect(coloured.stdout).toContain('\u001B[32m+ semver@7.6.3\u001B[0m');
    expect(coloured.stdout).toContain('\u001B[31m- lodash@4.17.20\u001B[0m');
    expect(coloured.stdout).toContain('\u001B[33m~ react ');
    expect(run([before, after, '--no-color'], { tty: true }).stdout).toBe(expectedText);
    expect(run([before, after], { tty: true, env: { NO_COLOR: '' } }).stdout).toBe(expectedText);
  });

  it.each(['--help', '-h'])('shows help with %s without requiring files or Git', (flag) => {
    const result = run([flag], { env: { PATH: '' } });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('lofi-diff <before> <after>');
    expect(result.stdout).toContain('lofi-diff --from HEAD');
    expect(result.stderr).toBe('');
  });

  it.each(['--version', '-V'])('reads the package version with %s', async (flag) => {
    const { version } = JSON.parse(
      await readFile(join(import.meta.dirname, '../package.json'), 'utf8'),
    );
    const result = run([flag]);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`${version}\n`);
    expect(result.stderr).toBe('');
  });

  it.each([
    { args: [], message: 'Usage:' },
    { args: [before], message: 'Expected two file paths' },
    { args: [before, after, after], message: 'Expected two file paths' },
    { args: ['--unknown'], message: 'Unknown option' },
    { args: ['--format'], message: 'argument missing' },
    { args: [before, after, '--format=xml'], message: 'Choose text, json, or markdown' },
    { args: ['--from'], message: 'argument missing' },
    { args: ['--from='], message: 'Use --from <ref> without file arguments' },
    { args: ['--from', 'HEAD', before, after], message: 'Use --from <ref> without file arguments' },
  ])('rejects invalid arguments: $args', ({ args, message }) => {
    expectError(run(args), message);
  });

  it('identifies missing and malformed files without a stack trace or success output', async () => {
    expectError(run(['missing.lock', after, '--format=json']), 'Cannot read "missing.lock"');
    await writeFile(join(root, 'package-lock.json'), 'not json\n');
    expectError(run([before, 'package-lock.json']), 'Cannot parse "package-lock.json"');
  });

  it('includes integrity-only differences in output and exit status', async () => {
    const lock = (integrity: string) =>
      JSON.stringify({
        lockfileVersion: 3,
        packages: { 'node_modules/a': { version: '1.0.0', integrity } },
      });
    await writeFile(join(root, 'before.lock'), lock('sha512-before'));
    await writeFile(join(root, 'after.lock'), lock('sha512-after'));
    const result = run(['before.lock', 'after.lock', '--exit-code']);

    expect(result.status).toBe(1);
    expect(result.stdout).toBe(
      '0 added, 0 removed, 0 updated, 1 with changed integrity\n\n! a@1.0.0 has a different integrity hash\n',
    );
  });

  it('does not need Git for two-file comparisons', () => {
    const result = run([before, after], { env: { PATH: '' } });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(expectedText);
  });

  it('explains missing Git and use outside a repository', () => {
    expectError(
      run(['--from', 'HEAD'], { env: { PATH: '' } }),
      'Git is not installed or is not on PATH',
    );
    expectError(run(['--from', 'HEAD']), 'Not in a Git working tree');
  });
});

describe('CLI Git mode', () => {
  let repo: string;

  function git(...args: string[]): string {
    return execFileSync(
      'git',
      [
        '-c',
        `core.hooksPath=${join(root, 'no-hooks')}`,
        '-c',
        'commit.gpgsign=false',
        '-c',
        'user.name=CLI tests',
        '-c',
        'user.email=cli@example.invalid',
        ...args,
      ],
      {
        cwd: repo,
        encoding: 'utf8',
        env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
  }

  beforeEach(async () => {
    repo = join(root, 'project with spaces');
    await mkdir(repo);
    git('init', '-q', '-b', 'main');
    await copyFile(before, join(repo, 'package-lock.json'));
    git('add', 'package-lock.json');
    git('commit', '-qm', 'Before');
    await copyFile(after, join(repo, 'package-lock.json'));
  });

  it.each(['HEAD', 'main'])(
    'compares %s with working files without modifying the repository',
    (ref) => {
      const status = git('status', '--porcelain=v1');
      const result = run(['--from', ref, '--exit-code'], { cwd: repo });

      expect(result.status).toBe(1);
      expect(result.stdout).toBe(expectedText);
      expect(result.stderr).toBe('');
      expect(git('status', '--porcelain=v1')).toBe(status);
    },
  );

  it('uses the requested revision rather than always using HEAD', () => {
    git('branch', 'baseline');
    git('add', 'package-lock.json');
    git('commit', '-qm', 'After');
    const result = run(['--from', 'baseline'], { cwd: repo });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(expectedText);

    const head = run(['--from', 'HEAD', '--exit-code'], { cwd: repo });
    expect(head.status).toBe(0);
    expect(head.stdout).toBe('No changes.\n');
  });

  it('compares the revision itself rather than the merge base of diverged branches', async () => {
    git('branch', 'feature');
    git('add', 'package-lock.json');
    git('commit', '-qm', 'Update main');
    git('switch', '-q', 'feature');
    git('commit', '--allow-empty', '-qm', 'Diverged feature');
    await copyFile(after, join(repo, 'package-lock.json'));
    const result = run(['--from', 'main', '--exit-code'], { cwd: repo });

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('No changes.\n');
  });

  it('reads working-tree contents rather than the staging area', async () => {
    git('add', 'package-lock.json');
    await copyFile(before, join(repo, 'package-lock.json'));
    const result = run(['--from', 'HEAD', '--exit-code'], { cwd: repo });

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('No changes.\n');
  });

  it('searches parents and prefers the nearest lockfile', async () => {
    const nested = join(repo, 'packages/app space');
    await mkdir(join(nested, 'src'), { recursive: true });
    expect(run(['--from', 'HEAD'], { cwd: nested }).stdout).toBe(expectedText);

    await copyFile(pnpm, join(nested, 'pnpm-lock.yaml'));
    git('add', 'packages');
    git('commit', '-qm', 'Nested project');
    await copyFile(before, join(repo, 'package-lock.json'));
    const result = run(['--from', 'HEAD'], { cwd: join(nested, 'src') });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('No changes.\n');
  });

  it('rejects ambiguous lockfiles instead of choosing a package manager', async () => {
    await copyFile(pnpm, join(repo, 'pnpm-lock.yaml'));
    const result = run(['--from', 'HEAD'], { cwd: repo });
    expectError(result, 'Multiple lockfiles');
    expect(result.stderr).toContain('package-lock.json, pnpm-lock.yaml');
  });

  it('stops searching at the repository root', async () => {
    await rm(join(repo, 'package-lock.json'));
    await copyFile(before, join(root, 'package-lock.json'));
    expectError(run(['--from', 'HEAD'], { cwd: repo }), 'No supported lockfile found');
  });

  it.each(['missing-revision', '--help', 'main; echo unexpected'])(
    'rejects invalid revision %s',
    (ref) => {
      expectError(run([`--from=${ref}`], { cwd: repo }), `Cannot resolve Git revision "${ref}"`);
    },
  );

  it('explains when the selected lockfile is missing at the revision', async () => {
    const nested = join(repo, 'new-project');
    await mkdir(nested);
    await copyFile(after, join(nested, 'package-lock.json'));
    expectError(
      run(['--from', 'HEAD'], { cwd: nested }),
      'Cannot read "new-project/package-lock.json" at Git revision "HEAD"',
    );
  });

  it('parses historical files by filename and identifies malformed historical content', async () => {
    await writeFile(join(repo, 'package-lock.json'), 'not json\n');
    git('add', 'package-lock.json');
    git('commit', '-qm', 'Malformed lockfile');
    await copyFile(after, join(repo, 'package-lock.json'));
    expectError(run(['--from', 'HEAD'], { cwd: repo }), 'Cannot parse "HEAD:package-lock.json"');
  });

  it.each([
    { name: 'npm-shrinkwrap.json', text: '{"lockfileVersion":3,"packages":{}}' },
    { name: 'pnpm-lock.yaml', text: "lockfileVersion: '9.0'" },
    { name: 'yarn.lock', text: '' },
    { name: 'bun.lock', text: '\uFEFF{"lockfileVersion":1,"packages":{}}' },
  ])('handles empty and single-line historical $name files', async ({ name, text }) => {
    await rm(join(repo, 'package-lock.json'));
    await writeFile(join(repo, name), text);
    git('add', '-A');
    git('commit', '-qm', 'Empty lockfile');
    const result = run(['--from', 'HEAD', '--exit-code'], { cwd: repo });

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('No changes.\n');
    expect(result.stderr).toBe('');
  });
});
