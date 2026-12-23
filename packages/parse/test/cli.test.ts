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

const withDev = npmLockfile({
  '': { dependencies: { app: '1' }, devDependencies: { tool: '1' } },
  'node_modules/app': { version: '1.0.0', dependencies: { b: '1' } },
  'node_modules/b': { version: '1.0.0' },
  'node_modules/tool': { version: '1.0.0', dev: true, dependencies: { b: '2' } },
  'node_modules/tool/node_modules/b': { version: '2.0.0', dev: true },
});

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
  describe('stats', () => {
    it.each([
      { name: 'npm', dir: npm, header: 'package-lock.json (npm, lockfile version 3)' },
      { name: 'pnpm', dir: pnpm, header: 'pnpm-lock.yaml (pnpm, lockfile version 9.0)' },
      { name: 'yarn classic', dir: yarnClassic, header: 'yarn.lock (yarn, lockfile version 1)' },
      { name: 'yarn berry', dir: yarnBerry, header: 'yarn.lock (yarn, lockfile version 10)' },
      { name: 'bun', dir: bun, header: 'bun.lock (bun, lockfile version 2)' },
    ])('describes the $name lockfile of the current folder', ({ dir, header }) => {
      const result = run([], dir);

      expect(result.status).toBe(0);
      expect(result.stdout.startsWith(`${header}\n\nPackages `)).toBe(true);
      expect(result.stdout).toMatch(/^Duplicates +0$/m);
      expect(result.stderr).toBe('');
      expect(run(['stats'], dir).stdout).toBe(result.stdout);
    });

    it('counts production, development, direct and transitive packages', async () => {
      await writeFile(join(root, 'package-lock.json'), withDev);

      expect(run(['stats']).stdout).toBe(
        [
          'package-lock.json (npm, lockfile version 3)',
          '',
          'Packages     4',
          'Production   2',
          'Development  2',
          'Direct       2',
          'Transitive   2',
          'Duplicates   1',
          '',
        ].join('\n'),
      );
    });

    it('counts only what a production install needs with --prod', async () => {
      await writeFile(join(root, 'package-lock.json'), withDev);

      expect(run(['stats', '--prod']).stdout).toBe(
        [
          'package-lock.json (npm, lockfile version 3), production only',
          '',
          'Packages    2',
          'Direct      1',
          'Transitive  1',
          'Duplicates  0',
          '',
        ].join('\n'),
      );
    });

    it('leaves out the stats that the lockfile does not record', () => {
      expect(run(['stats', '--full'], yarnClassic).stdout).toBe(
        [
          'yarn.lock (yarn, lockfile version 1)',
          '',
          'Packages        32',
          'Duplicates       0',
          'Extra versions   0',
          '',
          'Sources',
          '  registry  32',
          '',
        ].join('\n'),
      );
    });

    it('shows all stats with --full', () => {
      expect(run(['stats', '--full'], npm).stdout).toBe(
        [
          'package-lock.json (npm, lockfile version 3)',
          '',
          'Packages         32',
          'Production        6',
          'Development      26',
          'Optional         25',
          'Direct            5',
          'Transitive       27',
          'Unreachable       0',
          'Duplicates        0',
          'Extra versions    0',
          'Install scripts   2',
          '',
          'Sources',
          '  registry  32',
          '',
          'Direct dependencies that pull in the most packages',
          '  esbuild@0.24.0    24',
          '  react-dom@18.3.1   4',
          '  react@18.3.1       2',
          '',
        ].join('\n'),
      );
    });

    it('counts workspaces apart from the packages', () => {
      const result = run(['stats'], join(workspaces, 'npm'));

      expect(result.stdout).toMatch(/^Packages +6$/m);
      expect(result.stdout).toMatch(/^Workspaces +2$/m);
    });

    it('counts duplicates and extra versions', () => {
      const result = run(['stats', '--full'], join(workspaces, 'yarn-berry'));

      expect(result.stdout).toMatch(/^Duplicates +1$/m);
      expect(result.stdout).toMatch(/^Extra versions +1$/m);
    });

    it('writes the stats as JSON', async () => {
      await writeFile(join(root, 'package-lock.json'), withDev);

      expect(JSON.parse(run(['stats', '--format', 'json']).stdout)).toEqual({
        file: 'package-lock.json',
        kind: 'npm',
        lockfileVersion: '3',
        packages: 4,
        production: 2,
        development: 2,
        direct: 2,
        transitive: 2,
        workspaces: 0,
        duplicates: 1,
      });
      expect(JSON.parse(run(['stats', '--full', '--prod', '--format', 'json']).stdout)).toEqual({
        file: 'package-lock.json',
        kind: 'npm',
        lockfileVersion: '3',
        packages: 2,
        production: 2,
        development: 0,
        direct: 1,
        transitive: 1,
        workspaces: 0,
        duplicates: 0,
        optional: 0,
        unreachable: 0,
        extraVersions: 0,
        deprecated: 0,
        installScripts: 0,
        sources: {},
        largest: [{ name: 'app', version: '1.0.0', packages: 1 }],
      });
    });

    it('writes null for the stats that the lockfile does not record', () => {
      const stats = JSON.parse(run(['stats', '--format', 'json'], yarnClassic).stdout);

      expect(stats).toMatchObject({
        lockfileVersion: '1',
        production: null,
        development: null,
        direct: null,
        transitive: null,
      });
    });

    it('needs to know the dev dependencies for --prod', () => {
      expectError(
        run(['stats', '--prod'], yarnBerry),
        '--prod needs to know which packages are dev dependencies, but yarn.lock does not record that.',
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

      expect(run([]).stdout).toMatch(/^bun\.lock \(bun\)\n\nPackages +1\n/);
      expect(JSON.parse(run(['stats', '--format', 'json']).stdout).lockfileVersion).toBeNull();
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

    it('lists only what a production install needs with --prod', async () => {
      await writeFile(join(root, 'package-lock.json'), withDev);

      expect(run(['duplicates']).stdout).toBe(
        '1 package has more than one version\n\nb  1.0.0, 2.0.0\n',
      );
      expect(run(['duplicates', '--prod']).stdout).toBe('No duplicates.\n');
      expectError(
        run(['duplicates', '--prod'], yarnClassic),
        '--prod needs to know which packages are dev dependencies',
      );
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
      expect(result.stdout).toMatch(/^deps\.lock \(npm, lockfile version 3\)\n\nPackages +32\n/);
    });

    it('reads a lockfile that starts with a byte order mark', async () => {
      await writeFile(join(root, 'package-lock.json'), `\uFEFF${fan}`);

      expect(run([]).stdout).toMatch(/^Packages +7$/m);
      expect(run([]).stdout).toMatch(/^Duplicates +2$/m);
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
      expect(result.stdout).toContain('lofi-parse stats [path] [options]');
      expect(result.stdout).toContain('lofi-parse why <package> [path] [options]');
      expect(result.stdout).toContain('lofi-parse why @types/node@22.10.2 pnpm-lock.yaml');
      expect(result.stdout).toContain('--prod');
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
      { args: ['stats', 'a', 'b'], message: 'Expected one lockfile or folder' },
      { args: ['--full'], message: '--full only works with stats' },
      { args: ['duplicates', '--full'], message: '--full only works with stats' },
      { args: ['--prod'], message: '--prod only works with stats and duplicates' },
      { args: ['why', 'react', '--prod'], message: '--prod only works with stats and duplicates' },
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
