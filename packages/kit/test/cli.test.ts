import { execFileSync, spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const cli = join(import.meta.dirname, '../dist/cli.js');
const packages = join(import.meta.dirname, '../..');
const npm = join(packages, 'parse/test/fixtures/npm');
const yarn = join(packages, 'parse/test/fixtures/yarn-v1');
const before = join(packages, 'diff/test/fixtures/before/package-lock.json');
const after = join(packages, 'diff/test/fixtures/after/package-lock.json');
const commands = ['stats', 'why', 'duplicates', 'diff', 'licenses'];
let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'lockfiles-kit-')));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function run(args: string[], cwd = root, file = cli) {
  const result = spawnSync(process.execPath, [file, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (result.error) throw result.error;
  expect(result.signal).toBeNull();
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('lofi', () => {
  it.each([[], ['--help'], ['-h'], ['help']])('shows an overview with %j', (...args) => {
    const result = run(args);

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('lofi - the lockfile toolkit');
    for (const command of commands) expect(result.stdout).toContain(`  ${command}`);
    expect(result.stdout).not.toContain('enrich');
  });

  it.each(commands)('shows contextual help for %s', (command) => {
    const result = run([command, '--help']);

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain(`Usage:\n  lofi ${command}`);
    expect(result.stdout).not.toMatch(/lofi-(parse|diff|enrich)|lofi stats (why|duplicates)/);
    expect(run(['help', command])).toEqual(result);
    expect(run([command, '-h'])).toEqual(result);
  });

  it('only advertises the options that a command supports', () => {
    expect(run(['why', '--help']).stdout).toContain('--limit');
    expect(run(['stats', '--help']).stdout).not.toContain('--limit');
    expect(run(['duplicates', '--help']).stdout).not.toContain('--limit');
    expect(run(['stats', '--help']).stdout).toContain('--full');
    expect(run(['duplicates', '--help']).stdout).not.toContain('--full');
    expect(run(['why', '--help']).stdout).not.toContain('--prod');
  });

  it('uses the kit version at the top level and in every command', async () => {
    const { version } = JSON.parse(await readFile(join(packages, 'kit/package.json'), 'utf8'));
    for (const args of [['--version'], ['-V'], ...commands.map((c) => [c, '--version'])]) {
      expect(run(args)).toEqual({ status: 0, stdout: `${version}\n`, stderr: '' });
    }
  });

  it.each([
    { command: ['stats'], package: 'parse', args: ['stats'] },
    {
      command: ['stats', '--full', '--prod', '--format', 'json'],
      package: 'parse',
      args: ['stats', '--full', '--prod', '--format', 'json'],
    },
    {
      command: ['why', 'js-tokens', '--limit', '1'],
      package: 'parse',
      args: ['why', 'js-tokens', '--limit', '1'],
    },
    {
      command: ['why', '@esbuild/linux-x64@0.24.0', '--format', 'json'],
      package: 'parse',
      args: ['why', '@esbuild/linux-x64@0.24.0', '--format', 'json'],
    },
    {
      command: ['duplicates', '--format', 'json'],
      package: 'parse',
      args: ['duplicates', '--format', 'json'],
    },
    {
      command: ['duplicates', '--prod', '--format', 'json'],
      package: 'parse',
      args: ['duplicates', '--prod', '--format', 'json'],
    },
    {
      command: ['diff', before, after, '--exit-code'],
      package: 'diff',
      args: [before, after, '--exit-code'],
    },
    {
      command: ['diff', before, after, '--format', 'json'],
      package: 'diff',
      args: [before, after, '--format', 'json'],
    },
    {
      command: ['licenses', '--prod', '--list'],
      package: 'enrich',
      args: ['licenses', '--prod', '--list'],
    },
    {
      command: ['licenses', '--deny', 'MIT', '--deny', 'Apache-2.0', '--format', 'json'],
      package: 'enrich',
      args: ['licenses', '--deny', 'MIT', '--deny', 'Apache-2.0', '--format', 'json'],
    },
  ])('preserves the standalone output and exit status for $command', (example) => {
    const standalone = join(packages, example.package, 'dist/cli.js');
    const expected = run(example.args, npm, standalone);

    expect(expected.status).toBe(
      example.command.includes('--exit-code') || example.command.includes('--deny') ? 1 : 0,
    );
    expect(run(example.command, npm)).toEqual(expected);
  });

  it('lists duplicate versions from the dependency graph', () => {
    const cwd = join(packages, 'parse/test/fixtures/workspaces/yarn-berry');
    const result = run(['duplicates', '--format', 'json'], cwd);

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual([
      { name: 'js-tokens', versions: ['3.0.2', '4.0.0'] },
    ]);
  });

  it('reads the dev dependencies of a yarn project from package.json', () => {
    const cwd = join(packages, 'parse/test/fixtures/workspaces/yarn-v1');

    const stats = run(['stats', '--format', 'json'], cwd);
    expect(stats.status).toBe(0);
    expect(JSON.parse(stats.stdout)).toMatchObject({
      packages: 7,
      production: 6,
      development: 1,
      direct: 5,
      transitive: 2,
      workspaces: 2,
      duplicates: 1,
    });
    expect(run(['stats', '--prod'], cwd).stdout).toMatch(/production only\n\nPackages +6\n/);
    expect(run(['duplicates', '--prod'], cwd)).toEqual({
      status: 0,
      stdout: '1 package has more than one version\n\njs-tokens  3.0.2, 4.0.0\n',
      stderr: '',
    });
  });

  it('treats stats operands as paths even when they are command names or flags', async () => {
    for (const file of ['why', 'duplicates', '--help']) {
      await copyFile(join(npm, 'package-lock.json'), join(root, file));
      const result = run(['stats', '--', file]);

      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      expect(result.stdout).toMatch(
        new RegExp(`^${file} \\(npm, lockfile version 3\\)\\n\\nPackages +32\\n`),
      );
    }
  });

  it('forwards -- to diff without interpreting the filenames', async () => {
    await copyFile(before, join(root, '--help'));
    await copyFile(after, join(root, '--version'));

    const result = run(['diff', '--', '--help', '--version']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('1 added, 1 removed, 4 updated');
    expect(result.stderr).toBe('');
  });

  it('finds a lockfile from a nested folder', async () => {
    await mkdir(join(root, '.git'));
    await mkdir(join(root, 'app'));
    await copyFile(join(npm, 'package-lock.json'), join(root, 'package-lock.json'));

    const result = run(['stats'], join(root, 'app'));

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('../package-lock.json (npm, lockfile version 3)');
    expect(result.stderr).toBe('');
  });

  it('compares the working tree with Git and preserves diff exit codes', async () => {
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
        cwd: root,
        stdio: 'pipe',
      });
    git('init', '--quiet');
    await copyFile(before, join(root, 'package-lock.json'));
    git('add', '.');
    git('commit', '--quiet', '--message', 'before');
    expect(run(['diff', '--from', 'HEAD', '--exit-code'])).toEqual({
      status: 0,
      stdout: 'No changes.\n',
      stderr: '',
    });
    await copyFile(after, join(root, 'package-lock.json'));

    const result = run(['diff', '--from', 'HEAD', '--exit-code', '--format', 'markdown']);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('## Dependency changes\n\n1 added, 1 removed, 4 updated');
    expect(result.stderr).toBe('');
  });

  it('reports a missing package with the lofi name and exit code 1', () => {
    expect(run(['why', 'not-installed', '--format', 'json'], npm)).toEqual({
      status: 1,
      stdout: '[]\n',
      stderr: 'lofi: not-installed is not in the lockfile.\n',
    });
  });

  it('uses the lofi name for approximate dependency explanations', () => {
    const result = run(['why', 'react'], yarn);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('react@18.3.1');
    expect(result.stderr).toMatch(/^lofi: This lockfile does not list the dependencies/);
  });

  it('keeps unknown licenses offline and fails an allow policy', () => {
    const result = run(['licenses', '--allow', 'MIT', '--format', 'json'], yarn);

    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: false });
    expect(result.stderr).toMatch(/^lofi: \d+ packages have no license information/);
    expect(result.stderr).toContain('--online');
  });

  it.each([
    { args: ['enrich'], message: 'Unknown command "enrich"' },
    { args: ['parse'], message: 'Unknown command "parse"' },
    { args: ['--unknown'], message: 'Unknown command "--unknown"' },
    { args: ['help', 'missing'], message: 'Unknown command "missing"' },
    { args: ['help', 'diff', 'extra'], message: 'Use lofi help [command]' },
    { args: ['why'], message: 'Expected a package' },
    { args: ['stats', '--limit', '1'], message: '--limit only works with why' },
    { args: ['duplicates', '--full'], message: '--full only works with stats' },
    { args: ['why', 'react', '--prod'], message: '--prod only works with stats and duplicates' },
    { args: ['stats', '--format', 'markdown'], message: 'Unknown format "markdown"' },
    { args: ['licenses', '--registry', 'file:///tmp/registry'], message: 'Invalid registry URL' },
    { args: ['licenses', '--unknown'], message: "Unknown option '--unknown'" },
  ])('rejects invalid arguments: $args', ({ args, message }) => {
    const result = run(args);

    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/^lofi: /);
    expect(result.stderr).toContain(message);
    expect(result.stderr).not.toMatch(/lofi-(parse|diff|enrich)|\n\s+at /);
  });

  it('uses the invoked command in usage errors', () => {
    const result = run(['diff']);

    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Example: lofi diff --from HEAD');
    expect(result.stderr).toContain('Run lofi diff --help');
  });

  it('imports the runners without running a command or installing process handlers', () => {
    const script = `
      import assert from 'node:assert/strict';
      const listeners = process.stdout.listenerCount('error');
      for (const name of ['parse', 'diff', 'enrich']) {
        const { runCli } = await import('@lockfiles/' + name + '/cli');
        assert.equal(typeof runCli, 'function');
      }
      assert.equal(process.stdout.listenerCount('error'), listeners);
      assert.equal(process.exitCode, undefined);
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: join(packages, 'kit'),
      encoding: 'utf8',
      timeout: 10_000,
    });
    if (result.error) throw result.error;
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
  });
});
