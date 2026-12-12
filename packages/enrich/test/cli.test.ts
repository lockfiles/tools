import { spawn, spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fixturesDir, serveRegistry } from './helpers.js';

const cli = join(import.meta.dirname, '../dist/cli.js');
const npm = join(fixturesDir, 'npm');
const pnpm = join(fixturesDir, 'pnpm');
const yarn = join(fixturesDir, 'yarn-v1');

interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  tty?: boolean;
}

interface Result {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'lockfiles-enrich-cli-')));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function commandOf(args: string[], options: RunOptions) {
  const env = { ...process.env };
  delete env.NO_COLOR;
  delete env.FORCE_COLOR;
  return {
    args: [
      ...(options.tty ? ['--import', 'data:text/javascript,process.stdout.isTTY=true'] : []),
      cli,
      ...args,
    ],
    options: { cwd: options.cwd ?? root, env: { ...env, ...options.env } },
  };
}

function run(args: string[], options: RunOptions = {}): Result {
  const command = commandOf(args, options);
  const result = spawnSync(process.execPath, command.args, {
    ...command.options,
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (result.error) throw result.error;
  expect(result.signal).toBeNull();
  return result;
}

function runAsync(args: string[], options: RunOptions = {}): Promise<Result> {
  const command = commandOf(args, options);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, command.args, command.options);
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (status, signal) => resolve({ status, signal, stdout, stderr }));
  });
}

function expectError(result: Result, message: string) {
  expect(result.status).toBe(2);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain(message);
  expect(result.stderr).not.toMatch(/\n\s+at /);
}

describe('CLI', () => {
  it('prints the number of packages for each license', () => {
    const result = run(['licenses', npm]);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('32 packages, 2 licenses\n\nMIT         31\nApache-2.0   1\n');
    expect(result.stderr).toBe('');
  });

  it('lists the packages of each license with --list', () => {
    const result = run(['licenses', npm, '--list']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('\n\nMIT (31)\n  @esbuild/aix-ppc64@0.24.0\n');
    expect(result.stdout).toMatch(/\n\nApache-2\.0 \(1\)\n {2}typescript@5\.6\.3\n$/);
    expect(result.stderr).toBe('');
  });

  it('leaves out dev dependencies with --prod', () => {
    const result = run(['licenses', npm, '--prod']);

    expect(result.stdout).toBe('6 packages, 1 license\n\nMIT  6\n');
  });

  it('finds the dev dependencies of a yarn lockfile in the package.json', () => {
    const result = run(['licenses', yarn, '--prod', '--list']);

    expect(result.stdout).toContain('Unknown (6)\n  fsevents@2.3.3\n  js-tokens@4.0.0\n');
    expect(result.stdout).not.toContain('typescript');
  });

  it('writes standalone JSON', () => {
    const result = run(['licenses', npm, '--format', 'json', '--deny', 'MIT']);

    expect(result.status).toBe(1);
    expect(result.stderr).toBe('');
    const report = JSON.parse(result.stdout);
    expect(Object.keys(report)).toEqual(['licenses', 'packages', 'violations', 'ok']);
    expect(report.ok).toBe(false);
    expect(report.licenses).toEqual([
      { license: 'MIT', count: 31 },
      { license: 'Apache-2.0', count: 1 },
    ]);
    expect(report.packages).toHaveLength(32);
    expect(report.packages).toContainEqual({
      name: 'typescript',
      version: '5.6.3',
      license: 'Apache-2.0',
    });
    expect(report.violations).toHaveLength(31);
  });

  it('writes null for packages without a license in JSON', () => {
    const report = JSON.parse(run(['licenses', pnpm, '--format=json']).stdout);

    expect(report.licenses).toEqual([{ license: null, count: 32 }]);
    expect(report.ok).toBe(true);
  });

  it('writes Markdown without terminal colours even on a terminal', () => {
    const result = run(['licenses', npm, '--format=markdown', '--deny=MIT'], { tty: true });

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('## Licenses\n\n32 packages, 2 licenses\n');
    expect(result.stdout).toContain('| MIT | 31 |\n| Apache-2.0 | 1 |\n');
    expect(result.stdout).toContain('### Policy violations\n\n> [!WARNING]\n');
    expect(result.stdout).not.toContain('\u001B');
    expect(result.stderr).toBe('');
  });

  it('colours violations on a terminal and respects --no-color and NO_COLOR', () => {
    const args = ['licenses', npm, '--deny', 'Apache-2.0'];

    const coloured = run(args, { tty: true });
    expect(coloured.stdout).toContain('\u001B[31m! typescript@5.6.3 uses Apache-2.0\u001B[0m');

    const plain = run(args);
    expect(plain.stdout).toContain('\n! typescript@5.6.3 uses Apache-2.0\n');
    expect(plain.stdout).not.toContain('\u001B');
    expect(run([...args, '--no-color'], { tty: true }).stdout).toBe(plain.stdout);
    expect(run(args, { tty: true, env: { NO_COLOR: '' } }).stdout).toBe(plain.stdout);
  });

  it('exits with 1 when a package uses a denied license', () => {
    const result = run(['licenses', npm, '--deny', 'apache-*']);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      '\n\nLicense policy violated by 1 package\n\n! typescript@5.6.3 uses Apache-2.0\n',
    );
    expect(result.stderr).toBe('');
  });

  it('exits with 1 when a package uses a license that is not allowed', () => {
    const result = run(['licenses', npm, '--allow', 'MIT']);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('! typescript@5.6.3 uses Apache-2.0\n');
    expect(run(['licenses', npm, '--allow', 'MIT,Apache-2.0']).status).toBe(0);
  });

  it('takes comma-separated and repeated licenses', () => {
    expect(run(['licenses', npm, '--deny', 'GPL-*, Apache-2.0']).status).toBe(1);
    expect(run(['licenses', npm, '--deny', 'GPL-*', '--deny', 'Apache-2.0']).status).toBe(1);
    expect(run(['licenses', npm, '--allow', 'MIT', '--allow=Apache-2.0']).status).toBe(0);
    expect(run(['licenses', npm, '--deny', 'GPL-*,AGPL-*']).status).toBe(0);
  });

  it('ignores empty licenses so that an empty variable sets no policy', () => {
    expect(run(['licenses', npm, '--deny=']).status).toBe(0);
    expect(run(['licenses', npm, '--allow', ' , ']).status).toBe(0);
  });

  it('fails packages without a license only when licenses are allowed', () => {
    expect(run(['licenses', pnpm, '--deny', 'GPL-*']).status).toBe(0);

    const result = run(['licenses', pnpm, '--allow', 'MIT']);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('! react@18.3.1 has no license information\n');
  });

  it('reads licenses from node_modules when the lockfile has none', async () => {
    const project = join(root, 'project');
    await mkdir(join(project, 'node_modules/react'), { recursive: true });
    await copyFile(join(yarn, 'yarn.lock'), join(project, 'yarn.lock'));
    await copyFile(join(yarn, 'package.json'), join(project, 'package.json'));
    await writeFile(
      join(project, 'node_modules/react/package.json'),
      JSON.stringify({ name: 'react', version: '18.3.1', license: 'MIT' }),
    );

    const result = run(['licenses', project, '--prod', '--list']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('\n\nMIT (1)\n  react@18.3.1\n\nUnknown (5)\n');
    expect(result.stderr).toContain('5 packages have no license information');
  });

  it('suggests --online when the lockfile has no licenses', () => {
    const result = run(['licenses', pnpm]);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('32 packages, 0 licenses, 32 unknown\n\nUnknown  32\n');
    expect(result.stderr).toBe(
      'lofi-enrich: 32 packages have no license information. Install the dependencies or use --online to look them up on the npm registry.\n',
    );
  });

  it('does not suggest --online when the lockfile has no missing licenses', () => {
    expect(run(['licenses', npm]).stderr).toBe('');
  });

  it('tells when the registry cannot be reached', () => {
    const result = run(['licenses', pnpm, '--registry', 'http://127.0.0.1:1']);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('32 packages, 0 licenses, 32 unknown\n\nUnknown  32\n');
    expect(result.stderr).toMatch(
      /^lofi-enrich: Could not look up 32 packages on the registry, for example \S+@\S+: .+\n$/,
    );
  });

  it('accepts --online for lockfiles that already have licenses', () => {
    const result = run(['licenses', npm, '--online']);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('32 packages, 2 licenses\n\nMIT         31\nApache-2.0   1\n');
    expect(result.stderr).toBe('');
  });

  it('reads a lockfile with any name by its content', async () => {
    await copyFile(join(npm, 'package-lock.json'), join(root, 'deps.lock'));

    const result = run(['licenses', 'deps.lock']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('32 packages, 2 licenses');
  });

  it('searches parent folders up to the repository root', async () => {
    const nested = join(root, 'packages/app/src');
    await mkdir(join(root, '.git'));
    await mkdir(nested, { recursive: true });
    await copyFile(join(npm, 'package-lock.json'), join(root, 'package-lock.json'));

    expect(run(['licenses'], { cwd: nested }).stdout).toContain('32 packages, 2 licenses');
    expect(run(['licenses', '../..'], { cwd: nested }).stdout).toContain('32 packages');
  });

  it('does not search above the repository root', async () => {
    const repository = join(root, 'repository');
    await mkdir(join(repository, '.git'), { recursive: true });
    await copyFile(join(npm, 'package-lock.json'), join(root, 'package-lock.json'));

    expectError(run(['licenses'], { cwd: repository }), 'No supported lockfile found in "."');
  });

  it('rejects ambiguous lockfiles instead of choosing a package manager', async () => {
    await mkdir(join(root, '.git'));
    await copyFile(join(npm, 'package-lock.json'), join(root, 'package-lock.json'));
    await copyFile(join(pnpm, 'pnpm-lock.yaml'), join(root, 'pnpm-lock.yaml'));

    const result = run(['licenses']);

    expectError(result, `Multiple lockfiles in "${root}": package-lock.json, pnpm-lock.yaml.`);
    expect(result.stderr).toContain('Pass the path of one of them.');
    expect(run(['licenses', 'pnpm-lock.yaml']).status).toBe(0);
  });

  it('identifies missing and malformed lockfiles without a stack trace', async () => {
    expectError(run(['licenses', 'missing.lock']), 'Cannot read "missing.lock"');
    await writeFile(join(root, 'package-lock.json'), 'not json\n');
    expectError(run(['licenses', 'package-lock.json']), 'Cannot parse');
  });

  it.each(['--help', '-h'])('shows help with %s without requiring a lockfile', (flag) => {
    const result = run([flag]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('lofi-enrich licenses [path] [options]');
    expect(result.stdout).toContain("lofi-enrich licenses --deny 'GPL-*,AGPL-*'");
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
    { args: ['--prod'], message: 'Expected the licenses command' },
    { args: ['unknown'], message: 'Unknown command "unknown". Use licenses.' },
    { args: ['licenses', 'a', 'b'], message: 'Expected one lockfile or folder' },
    { args: ['licenses', '--unknown'], message: 'Unknown option' },
    { args: ['licenses', '--format'], message: 'argument missing' },
    { args: ['licenses', '--format=xml'], message: 'Choose text, json, or markdown' },
    { args: ['licenses', '--deny'], message: 'argument missing' },
    { args: ['licenses', '--registry=nonsense'], message: 'Invalid registry URL "nonsense"' },
    { args: ['licenses', '--registry=ftp://example.com'], message: 'Invalid registry URL' },
  ])('rejects invalid arguments: $args', ({ args, message }) => {
    expectError(run(args), message);
  });
});

describe('CLI with a registry', () => {
  let registry: Awaited<ReturnType<typeof serveRegistry>>;

  const pnpmLockfile = (name: string, version: string) =>
    [
      "lockfileVersion: '9.0'",
      '',
      'importers:',
      '  .:',
      '    dependencies:',
      `      ${name}:`,
      `        specifier: ^${version}`,
      `        version: ${version}`,
      '',
      'packages:',
      `  ${name}@${version}:`,
      '    resolution: {integrity: sha512-x}',
      '',
      'snapshots:',
      `  ${name}@${version}: {}`,
      '',
    ].join('\n');

  beforeEach(async () => {
    registry = await serveRegistry();
  });

  afterEach(async () => {
    await registry.close();
  });

  it('looks up missing licenses with --registry', async () => {
    await writeFile(join(root, 'pnpm-lock.yaml'), pnpmLockfile('react', '18.3.1'));

    const result = await runAsync(['licenses', '--registry', registry.url]);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('1 package, 1 license\n\nMIT  1\n');
    expect(result.stderr).toBe('');
    expect(registry.requests).toEqual(['/react/18.3.1']);
  });

  it('only looks up the packages that the report is about', async () => {
    await copyFile(join(pnpm, 'pnpm-lock.yaml'), join(root, 'pnpm-lock.yaml'));

    const result = await runAsync(['licenses', '--prod', '--registry', registry.url]);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('6 packages, 1 license, 2 unknown\n\nMIT      4\nUnknown  2\n');
    expect(result.stderr).toContain('Could not look up 2 packages on the registry');
    expect(registry.requests.sort()).toEqual([
      '/fsevents/2.3.3',
      '/js-tokens/4.0.0',
      '/loose-envify/1.4.0',
      '/react-dom/18.3.1',
      '/react/18.3.1',
      '/scheduler/0.23.2',
    ]);
  });

  it('tells which package the registry does not know and still reports the rest', async () => {
    await writeFile(join(root, 'pnpm-lock.yaml'), pnpmLockfile('left-pad', '1.3.0'));

    const result = await runAsync(['licenses', '--registry', registry.url]);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('1 package, 0 licenses, 1 unknown\n\nUnknown  1\n');
    expect(result.stderr).toBe(
      'lofi-enrich: Could not look up 1 package on the registry, for example left-pad@1.3.0: not found\n',
    );
  });
});
