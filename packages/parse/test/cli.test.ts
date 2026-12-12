import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const cli = join(import.meta.dirname, '../dist/cli.js');
const fixtures = join(import.meta.dirname, 'fixtures');
const npm = join(fixtures, 'npm');
const pnpm = join(fixtures, 'pnpm');
const yarnClassic = join(fixtures, 'yarn-v1');
const yarnBerry = join(fixtures, 'yarn-berry');
const bun = join(fixtures, 'bun');
const workspaces = join(fixtures, 'workspaces');

const npmLockfile = (packages: Record<string, object>): string =>
  JSON.stringify({ lockfileVersion: 3, packages });

const fan = npmLockfile({
  '': { dependencies: { m1: '1', m2: '1', m3: '1' } },
  'node_modules/m1': { version: '1.0.0', dependencies: { leaf: '2', b: '1' } },
  'node_modules/m1/node_modules/b': { version: '1.5.0' },
  'node_modules/m2': { version: '1.0.0', dependencies: { leaf: '2', b: '2' } },
  'node_modules/m3': { version: '1.0.0', dependencies: { leaf: '10' } },
  'node_modules/m3/node_modules/leaf': { version: '10.0.0' },
  'node_modules/leaf': { version: '2.0.0' },
  'node_modules/b': { version: '2.0.0' },
});

interface Result {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'lockfiles-parse-cli-')));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function run(args: string[], cwd = root): Result {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (result.error) throw result.error;
  expect(result.signal).toBeNull();
  return result;
}

function expectError(result: Result, message: string) {
  expect(result.status).toBe(2);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain(message);
  expect(result.stderr).not.toMatch(/\n\s+at /);
}

const noProjectNote =
  'lofi-parse: This lockfile does not list the dependencies of the project. Every chain starts at a package that no other package depends on.\n';

describe('CLI', () => {
  describe('summary', () => {
    it.each([
      { name: 'npm', dir: npm, text: 'package-lock.json (npm, lockfile version 3)\n32 packages' },
      { name: 'pnpm', dir: pnpm, text: 'pnpm-lock.yaml (pnpm, lockfile version 9.0)\n32 packages' },
      {
        name: 'yarn classic',
        dir: yarnClassic,
        text: 'yarn.lock (yarn, lockfile version 1)\n32 packages',
      },
      {
        name: 'yarn berry',
        dir: yarnBerry,
        text: 'yarn.lock (yarn, lockfile version 10)\n52 packages',
      },
      { name: 'bun', dir: bun, text: 'bun.lock (bun, lockfile version 2)\n32 packages' },
    ])('describes the $name lockfile of the current folder', ({ dir, text }) => {
      const result = run([], dir);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(`${text}, 0 with more than one version\n`);
      expect(result.stderr).toBe('');
    });

    it('counts the packages that have more than one version', () => {
      const result = run([], join(workspaces, 'yarn-berry'));

      expect(result.stdout).toBe(
        'yarn.lock (yarn, lockfile version 10)\n27 packages, 1 with more than one version\n',
      );
    });

    it('names the lockfile relative to the current folder', async () => {
      const nested = join(root, 'packages/app');
      await mkdir(join(root, '.git'));
      await mkdir(nested, { recursive: true });
      await copyFile(join(npm, 'package-lock.json'), join(root, 'package-lock.json'));

      expect(run([], nested).stdout).toMatch(/^\.\.\/\.\.\/package-lock\.json \(npm,/);
      expect(run([nested]).stdout).toMatch(/^package-lock\.json \(npm,/);
    });

    it('leaves out an unknown lockfile version and counts one package', async () => {
      await writeFile(
        join(root, 'bun.lock'),
        '{"workspaces":{"":{"dependencies":{"a":"^1.0.0"}}},"packages":{"a":["a@1.0.0","",{},"sha512-x"]}}',
      );

      expect(run([]).stdout).toBe('bun.lock (bun)\n1 package, 0 with more than one version\n');
    });

    it('writes the whole lockfile as JSON', () => {
      const result = run(['--format', 'json'], npm);

      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      const lockfile = JSON.parse(result.stdout);
      expect(Object.keys(lockfile)).toEqual(['kind', 'lockfileVersion', 'entries', 'importers']);
      expect(lockfile.kind).toBe('npm');
      expect(Object.keys(lockfile.entries)).toHaveLength(32);
      expect(lockfile.entries['react-dom@18.3.1'].dependencies.sort()).toEqual([
        'loose-envify@1.4.0',
        'react@18.3.1',
        'scheduler@0.23.2',
      ]);
      expect(lockfile.importers['']).toMatchObject({ name: 'fixture', version: '1.0.0' });
    });
  });

  describe('duplicates', () => {
    it('lists the versions of each package that has more than one', async () => {
      await writeFile(join(root, 'package-lock.json'), fan);

      const result = run(['duplicates']);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        '2 packages have more than one version\n\nb     1.5.0, 2.0.0\nleaf  2.0.0, 10.0.0\n',
      );
      expect(result.stderr).toBe('');
    });

    it('says so when there is one package', () => {
      expect(run(['duplicates', join(workspaces, 'yarn-berry')]).stdout).toBe(
        '1 package has more than one version\n\njs-tokens  3.0.2, 4.0.0\n',
      );
    });

    it('says so when there are none', () => {
      const result = run(['duplicates'], npm);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe('No duplicates.\n');
    });

    it('writes JSON', async () => {
      await writeFile(join(root, 'package-lock.json'), fan);

      const result = run(['duplicates', '--format=json']);

      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual([
        { name: 'b', versions: ['1.5.0', '2.0.0'] },
        { name: 'leaf', versions: ['2.0.0', '10.0.0'] },
      ]);
      expect(run(['duplicates', '--format=json'], npm).stdout).toBe('[]\n');
    });
  });

  describe('why', () => {
    it('explains a package with the chains that lead to it', () => {
      const result = run(['why', 'js-tokens'], npm);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        [
          'js-tokens@4.0.0',
          '  react@18.3.1 > loose-envify@1.4.0 > js-tokens@4.0.0',
          '  react-dom@18.3.1 > loose-envify@1.4.0 > js-tokens@4.0.0',
          '  react-dom@18.3.1 > react@18.3.1 > loose-envify@1.4.0 > js-tokens@4.0.0',
          '  react-dom@18.3.1 > scheduler@0.23.2 > loose-envify@1.4.0 > js-tokens@4.0.0',
          '',
        ].join('\n'),
      );
      expect(result.stderr).toBe('');
    });

    it('shows a package that the project depends on as a chain of one', () => {
      expect(run(['why', 'react'], npm).stdout).toBe(
        'react@18.3.1\n  react@18.3.1\n  react-dom@18.3.1 > react@18.3.1\n',
      );
    });

    it.each([
      { name: 'npm', dir: npm },
      { name: 'pnpm', dir: pnpm },
      { name: 'bun', dir: bun },
      { name: 'yarn berry', dir: yarnBerry },
    ])('explains packages of the $name lockfile', ({ dir }) => {
      const result = run(['why', 'scheduler@0.23.2'], dir);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe('scheduler@0.23.2\n  react-dom@18.3.1 > scheduler@0.23.2\n');
      expect(result.stderr).toBe('');
    });

    it('explains every version of a package in order when no version is given', async () => {
      await writeFile(join(root, 'package-lock.json'), fan);

      const result = run(['why', 'leaf']);

      expect(result.stdout).toBe(
        [
          'leaf@2.0.0',
          '  m1@1.0.0 > leaf@2.0.0',
          '  m2@1.0.0 > leaf@2.0.0',
          '',
          'leaf@10.0.0',
          '  m3@1.0.0 > leaf@10.0.0',
          '',
        ].join('\n'),
      );
    });

    it('explains only the version that is asked for', async () => {
      await writeFile(join(root, 'package-lock.json'), fan);

      expect(run(['why', 'leaf@10.0.0']).stdout).toBe('leaf@10.0.0\n  m3@1.0.0 > leaf@10.0.0\n');
    });

    it('explains scoped packages with and without a version', () => {
      const expected =
        '@esbuild/darwin-arm64@0.24.0\n  esbuild@0.24.0 > @esbuild/darwin-arm64@0.24.0\n';

      expect(run(['why', '@esbuild/darwin-arm64'], npm).stdout).toBe(expected);
      expect(run(['why', '@esbuild/darwin-arm64@0.24.0'], npm).stdout).toBe(expected);
    });

    it('reads the lockfile at the path after the package', () => {
      const result = run(['why', 'react', join(npm, 'package-lock.json')]);

      expect(result.stdout).toContain('react@18.3.1\n  react@18.3.1\n');
    });

    it('limits the chains of each version and tells when there are more', async () => {
      await writeFile(join(root, 'package-lock.json'), fan);

      const result = run(['why', 'leaf', '--limit', '1']);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        [
          'leaf@2.0.0',
          '  m1@1.0.0 > leaf@2.0.0',
          '  More chains exist. Use --limit to show more.',
          '',
          'leaf@10.0.0',
          '  m3@1.0.0 > leaf@10.0.0',
          '',
        ].join('\n'),
      );
    });

    it('does not say there are more chains when the limit is exactly enough', async () => {
      await writeFile(join(root, 'package-lock.json'), fan);

      const result = run(['why', 'leaf', '--limit=2']);

      expect(result.stdout).not.toContain('More chains');
      expect(result.stdout).toContain('  m2@1.0.0 > leaf@2.0.0\n');
    });

    it('shows ten chains by default', async () => {
      const dependencies = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`m${i}`, '1']));
      const modules = Object.fromEntries(
        Array.from({ length: 12 }, (_, i) => [
          `node_modules/m${i}`,
          { version: '1.0.0', dependencies: { leaf: '1' } },
        ]),
      );
      await writeFile(
        join(root, 'package-lock.json'),
        npmLockfile({
          '': { dependencies },
          ...modules,
          'node_modules/leaf': { version: '1.0.0' },
        }),
      );

      const lines = run(['why', 'leaf']).stdout.trimEnd().split('\n');

      expect(lines).toHaveLength(12);
      expect(lines[0]).toBe('leaf@1.0.0');
      expect(lines[11]).toBe('  More chains exist. Use --limit to show more.');
    });

    it('writes JSON with the keys of the packages', async () => {
      await writeFile(join(root, 'package-lock.json'), fan);

      const result = run(['why', 'leaf', '--format', 'json', '--limit', '1']);

      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      expect(JSON.parse(result.stdout)).toEqual([
        { name: 'leaf', version: '2.0.0', chains: [['m1@1.0.0', 'leaf@2.0.0']], truncated: true },
        {
          name: 'leaf',
          version: '10.0.0',
          chains: [['m3@1.0.0', 'leaf@10.0.0']],
          truncated: false,
        },
      ]);
    });

    it('says when a package cannot be reached from the project', async () => {
      await writeFile(
        join(root, 'package-lock.json'),
        npmLockfile({
          '': { dependencies: { a: '1' } },
          'node_modules/a': { version: '1.0.0' },
          'node_modules/lost': { version: '1.0.0', dependencies: { found: '1' } },
          'node_modules/found': { version: '1.0.0' },
        }),
      );

      const result = run(['why', 'found']);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        'found@1.0.0\n  Not reachable from the dependencies of the project.\n',
      );
    });

    it('starts at the packages that nothing depends on in a lockfile without a project', () => {
      const result = run(['why', 'scheduler'], yarnClassic);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe('scheduler@0.23.2\n  react-dom@18.3.1 > scheduler@0.23.2\n');
      expect(result.stderr).toBe(noProjectNote);
    });

    it('shows a chain of one for the workspace dependencies of a yarn classic lockfile', () => {
      const result = run(['why', 'js-tokens', join(workspaces, 'yarn-v1')]);

      expect(result.stdout).toBe(
        [
          'js-tokens@3.0.2',
          '  js-tokens@3.0.2',
          '',
          'js-tokens@4.0.0',
          '  react@18.3.1 > loose-envify@1.4.0 > js-tokens@4.0.0',
          '  scheduler@0.23.2 > loose-envify@1.4.0 > js-tokens@4.0.0',
          '',
        ].join('\n'),
      );
      expect(result.stderr).toBe(noProjectNote);
    });

    it('exits with 1 when the package is not in the lockfile', () => {
      const result = run(['why', 'left-pad'], npm);

      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe('lofi-parse: left-pad is not in the lockfile.\n');
    });

    it('lists the installed versions when the version is not in the lockfile', async () => {
      await writeFile(join(root, 'package-lock.json'), fan);

      expect(run(['why', 'react@17.0.0'], npm).stderr).toBe(
        'lofi-parse: react@17.0.0 is not in the lockfile. Installed version: 18.3.1.\n',
      );
      const result = run(['why', 'leaf@^2.0.0']);
      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe(
        'lofi-parse: leaf@^2.0.0 is not in the lockfile. Installed versions: 2.0.0, 10.0.0.\n',
      );
    });

    it('writes an empty list as JSON when the package is not in the lockfile', () => {
      const result = run(['why', 'left-pad', '--format', 'json'], npm);

      expect(result.status).toBe(1);
      expect(result.stdout).toBe('[]\n');
      expect(result.stderr).toBe('lofi-parse: left-pad is not in the lockfile.\n');
    });
  });

  describe('lockfiles', () => {
    it('reads a lockfile with any name by its content', async () => {
      await copyFile(join(npm, 'package-lock.json'), join(root, 'deps.lock'));

      const result = run(['deps.lock']);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        'deps.lock (npm, lockfile version 3)\n32 packages, 0 with more than one version\n',
      );
    });

    it('reads a lockfile that starts with a byte order mark', async () => {
      await writeFile(join(root, 'package-lock.json'), `\uFEFF${fan}`);

      expect(run([]).stdout).toBe(
        'package-lock.json (npm, lockfile version 3)\n7 packages, 2 with more than one version\n',
      );
    });

    it('searches parent folders up to the repository root', async () => {
      const nested = join(root, 'packages/app/src');
      await mkdir(join(root, '.git'));
      await mkdir(nested, { recursive: true });
      await copyFile(join(npm, 'package-lock.json'), join(root, 'package-lock.json'));

      expect(run(['duplicates'], nested).stdout).toBe('No duplicates.\n');
      expect(run(['why', 'scheduler'], nested).status).toBe(0);
      expect(run(['why', 'scheduler', '../..'], nested).status).toBe(0);
    });

    it('does not search above the repository root', async () => {
      const repository = join(root, 'repository');
      await mkdir(join(repository, '.git'), { recursive: true });
      await copyFile(join(npm, 'package-lock.json'), join(root, 'package-lock.json'));

      expectError(run([], repository), 'No supported lockfile found in "."');
    });

    it('rejects ambiguous lockfiles instead of choosing a package manager', async () => {
      await mkdir(join(root, '.git'));
      await copyFile(join(npm, 'package-lock.json'), join(root, 'package-lock.json'));
      await copyFile(join(pnpm, 'pnpm-lock.yaml'), join(root, 'pnpm-lock.yaml'));

      const result = run(['duplicates']);

      expectError(result, `Multiple lockfiles in "${root}": package-lock.json, pnpm-lock.yaml.`);
      expect(result.stderr).toContain('Pass the path of one of them.');
      expect(run(['duplicates', 'pnpm-lock.yaml']).status).toBe(0);
    });

    it('identifies missing and malformed lockfiles without a stack trace', async () => {
      expectError(run(['missing.lock']), 'Cannot read "missing.lock"');
      await writeFile(join(root, 'package-lock.json'), 'not json\n');
      expectError(run(['package-lock.json']), 'Cannot parse');
      expectError(run(['why', 'react', 'package-lock.json']), 'Cannot parse');
    });
  });

  describe('usage', () => {
    it.each(['--help', '-h'])('shows help with %s without requiring a lockfile', (flag) => {
      const result = run([flag]);

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('lofi-parse why <package> [path] [options]');
      expect(result.stdout).toContain('lofi-parse why @types/node@22.10.2 pnpm-lock.yaml');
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
      { args: ['why'], message: 'Expected a package, like react or react@18.3.1' },
      { args: ['why', ''], message: 'Expected a package' },
      {
        args: ['why', 'react', 'a', 'b'],
        message: 'Expected a package and one lockfile or folder',
      },
      { args: ['a', 'b'], message: 'Expected one lockfile or folder' },
      { args: ['duplicates', 'a', 'b'], message: 'Expected one lockfile or folder' },
      { args: ['--format=xml'], message: 'Unknown format "xml". Choose text or json' },
      { args: ['--format'], message: 'argument missing' },
      { args: ['--unknown'], message: 'Unknown option' },
      { args: ['--limit=3'], message: '--limit only works with why' },
      { args: ['duplicates', '--limit=3'], message: '--limit only works with why' },
      { args: ['why', 'react', '--limit'], message: 'argument missing' },
      { args: ['why', 'react', '--limit=0'], message: 'Invalid limit "0"' },
      { args: ['why', 'react', '--limit=-1'], message: 'Invalid limit "-1"' },
      { args: ['why', 'react', '--limit=1.5'], message: 'Invalid limit "1.5"' },
      { args: ['why', 'react', '--limit=many'], message: 'Invalid limit "many"' },
      { args: ['why', 'react', '--limit=99999999999999999999'], message: 'Invalid limit' },
    ])('rejects invalid arguments: $args', ({ args, message }) => {
      const result = run(args, npm);

      expectError(result, message);
      expect(result.stderr.startsWith('lofi-parse: ')).toBe(true);
    });

    it('shows the usage with errors about the arguments', () => {
      expect(run(['why'], npm).stderr).toContain('Usage:\n  lofi-parse [path] [options]\n');
    });
  });
});
