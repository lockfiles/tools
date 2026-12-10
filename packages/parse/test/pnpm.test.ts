import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePnpmLock } from '../src/pnpm.js';

const fixturesDir = join(import.meta.dirname, './fixtures');

const versions = [
  { dir: 'pnpm-v8', pnpmVersion: 8, lockfileVersion: '6.0', hasInstallScript: true },
  { dir: 'pnpm-v9', pnpmVersion: 9, lockfileVersion: '9.0', hasInstallScript: undefined },
  { dir: 'pnpm', pnpmVersion: 10, lockfileVersion: '9.0', hasInstallScript: undefined },
];

describe('pnpm lockfile parser', () => {
  for (const { dir, pnpmVersion, lockfileVersion, hasInstallScript } of versions) {
    describe(`pnpm v${pnpmVersion}`, () => {
      const load = async () =>
        parsePnpmLock(await readFile(join(fixturesDir, dir, 'pnpm-lock.yaml'), 'utf-8'));

      it(`should parse ${dir} pnpm-lock.yaml`, async () => {
        const lock = await load();

        expect(lock.kind).toBe('pnpm');
        expect(lock.lockfileVersion).toBe(lockfileVersion);
        expect(lock.entries.size).toBeGreaterThan(0);
      });

      it(`should extract package information from ${dir}`, async () => {
        const react = (await load()).get('react', '18.3.1')!;

        expect(react).toBeDefined();
        expect(react.integrity).toMatch(/^sha512-/);
        expect(react.source).toBe('registry');
        expect(react.engines).toEqual({ node: '>=0.10.0' });
      });

      it(`should extract the root project as importer in ${dir}`, async () => {
        const root = (await load()).importers.get('')!;

        expect([...root.dependencies].sort()).toEqual(['react-dom@18.3.1', 'react@18.3.1']);
        expect([...root.devDependencies].sort()).toEqual(['esbuild@0.24.0', 'typescript@5.6.3']);
        expect([...root.optionalDependencies]).toEqual(['fsevents@2.3.3']);
      });

      it(`should handle dependencies and peers in ${dir}`, async () => {
        const reactDom = (await load()).get('react-dom', '18.3.1')!;

        expect([...reactDom.dependencies].sort()).toEqual([
          'loose-envify@1.4.0',
          'react@18.3.1',
          'scheduler@0.23.2',
        ]);
        expect([...reactDom.peerDependencies]).toEqual(['react@18.3.1']);
      });

      it(`should mark dev and optional packages in ${dir}`, async () => {
        const lock = await load();

        expect(lock.get('react', '18.3.1')).toMatchObject({ dev: false, optional: false });
        expect(lock.get('typescript', '5.6.3')).toMatchObject({ dev: true, optional: false });
        expect(lock.get('fsevents', '2.3.3')).toMatchObject({
          dev: false,
          optional: true,
          os: ['darwin'],
        });
        expect(lock.get('@esbuild/darwin-arm64', '0.24.0')).toMatchObject({
          dev: true,
          optional: true,
          os: ['darwin'],
          cpu: ['arm64'],
        });
      });

      it(`should extract optional dependencies of a package in ${dir}`, async () => {
        const esbuild = (await load()).get('esbuild', '0.24.0')!;

        expect(esbuild.optionalDependencies.size).toBeGreaterThan(20);
        expect(esbuild.optionalDependencies).toContain('@esbuild/darwin-arm64@0.24.0');
        expect(esbuild.hasInstallScript).toBe(hasInstallScript);
      });
    });
  }

  it('parses the project graph instead of the pnpm boot document', () => {
    const lock = parsePnpmLock(`---
lockfileVersion: '9.0'
importers:
  .:
    configDependencies:
      boot-only:
        specifier: 1.0.0
        version: 1.0.0
packages:
  boot-only@1.0.0:
    resolution: {integrity: sha512-boot}
  used@1.0.0:
    resolution: {integrity: sha512-boot-used}
snapshots:
  boot-only@1.0.0: {}
  used@1.0.0: {}
---
lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      used: {specifier: ^1.0.0, version: 1.0.0}
packages:
  used@1.0.0:
    resolution: {integrity: sha512-project, tarball: https://example.com/used.tgz}
  transitive@1.0.0:
    resolution: {integrity: sha512-transitive}
snapshots:
  used@1.0.0:
    dependencies:
      transitive: 1.0.0
  transitive@1.0.0: {}
`);

    expect(lock.get('boot-only', '1.0.0')).toBeUndefined();
    expect(lock.get('used', '1.0.0')).toMatchObject({
      integrity: 'sha512-project',
      resolved: 'https://example.com/used.tgz',
      dependencies: new Set(['transitive@1.0.0']),
    });
    expect(lock.importers.get('')?.dependencies).toEqual(new Set(['used@1.0.0']));
  });

  it('accepts an empty project graph after a boot document', () => {
    const lock = parsePnpmLock(`---
lockfileVersion: '9.0'
importers:
  .:
    packageManagerDependencies:
      pnpm: {specifier: 12.0.0, version: 12.0.0}
---
lockfileVersion: '9.0'
importers:
  .: {}
`);

    expect(lock.entries.size).toBe(0);
    expect(lock.importers.has('')).toBe(true);
  });

  it('resolves dependencies whose spec contains an @, like scoped tarball URLs', () => {
    const lock = parsePnpmLock(`lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      '@types/ms':
        specifier: https://registry.yarnpkg.com/@types/ms/-/ms-2.1.0.tgz
        version: https://registry.yarnpkg.com/@types/ms/-/ms-2.1.0.tgz
packages:
  '@types/ms@https://registry.yarnpkg.com/@types/ms/-/ms-2.1.0.tgz':
    resolution: {tarball: https://registry.yarnpkg.com/@types/ms/-/ms-2.1.0.tgz}
    version: 2.1.0
snapshots:
  '@types/ms@https://registry.yarnpkg.com/@types/ms/-/ms-2.1.0.tgz': {}
`);

    expect(lock.importers.get('')?.dependencies).toEqual(new Set(['@types/ms@2.1.0']));
    expect(lock.get('@types/ms', '2.1.0')!.dev).toBe(false);
  });

  it('reads the name of non-registry packages in lockfile v6', () => {
    const lock = parsePnpmLock(`lockfileVersion: '6.0'
dependencies:
  '@types/ms':
    specifier: https://registry.yarnpkg.com/@types/ms/-/ms-2.1.0.tgz
    version: '@registry.yarnpkg.com/@types/ms/-/ms-2.1.0.tgz'
  is-number:
    specifier: github:jonschlinkert/is-number#98e8ff1
    version: github.com/jonschlinkert/is-number/98e8ff1
packages:
  '@registry.yarnpkg.com/@types/ms/-/ms-2.1.0.tgz':
    resolution: {tarball: https://registry.yarnpkg.com/@types/ms/-/ms-2.1.0.tgz}
    name: '@types/ms'
    version: 2.1.0
    dev: false
  github.com/jonschlinkert/is-number/98e8ff1:
    resolution: {tarball: https://codeload.github.com/jonschlinkert/is-number/tar.gz/98e8ff1}
    name: is-number
    version: 7.0.0
    dev: false
`);

    expect([...lock.entries.keys()]).toEqual(['@types/ms@2.1.0', 'is-number@7.0.0']);
    expect(lock.get('is-number', '7.0.0')).toMatchObject({
      source: 'git',
      resolved: 'https://codeload.github.com/jonschlinkert/is-number/tar.gz/98e8ff1',
    });
    expect(lock.importers.get('')?.dependencies).toEqual(
      new Set(['@types/ms@2.1.0', 'is-number@7.0.0']),
    );
  });

  const directoryLockfiles = {
    '6.0': `lockfileVersion: '6.0'
dependencies:
  '@acme/util':
    specifier: file:./vendor/@acme/util
    version: file:vendor/@acme/util
packages:
  /ms@2.1.3:
    resolution: {integrity: sha512-ms}
    dev: false
  file:vendor/@acme/util:
    resolution: {directory: vendor/@acme/util, type: directory}
    name: '@acme/util'
    dependencies:
      ms: 2.1.3
    dev: false
`,
    '9.0': `lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      '@acme/util':
        specifier: file:./vendor/@acme/util
        version: file:vendor/@acme/util
packages:
  '@acme/util@file:vendor/@acme/util':
    resolution: {directory: vendor/@acme/util, type: directory}
  ms@2.1.3:
    resolution: {integrity: sha512-ms}
snapshots:
  '@acme/util@file:vendor/@acme/util':
    dependencies:
      ms: 2.1.3
  ms@2.1.3: {}
`,
  };
  for (const [lockfileVersion, text] of Object.entries(directoryLockfiles)) {
    it(`adds local directory packages with their file: spec as version (v${lockfileVersion})`, () => {
      const lock = parsePnpmLock(text);
      const key = '@acme/util@file:vendor/@acme/util';

      expect(lock.get('@acme/util', 'file:vendor/@acme/util')).toMatchObject({
        source: 'file',
        resolved: 'vendor/@acme/util',
        dev: false,
        dependencies: new Set(['ms@2.1.3']),
      });
      expect(lock.importers.get('')?.dependencies).toEqual(new Set([key]));
      expect(lock.get('ms', '2.1.3')!.dev).toBe(false);
    });
  }

  it('rejects invalid YAML in the boot document', () => {
    expect(() =>
      parsePnpmLock("---\nlockfileVersion: '9.0'\ninvalid: [unclosed\n---\nlockfileVersion: '9.0'"),
    ).toThrow();
  });

  it('rejects a missing project document', () => {
    expect(() => parsePnpmLock("---\nlockfileVersion: '9.0'\n---\n")).toThrow(/lockfileVersion/);
  });

  it('should throw error for invalid YAML', () => {
    expect(() => parsePnpmLock('not valid yaml: [unclosed')).toThrow();
  });

  it('should throw error for non-pnpm lockfile', () => {
    expect(() => parsePnpmLock('valid: yaml\nbut: not-pnpm')).toThrow(/pnpm/);
  });

  it('should throw error for old lockfile versions', () => {
    expect(() => parsePnpmLock("lockfileVersion: '5.4'\npackages: {}")).toThrow(/not supported/);
  });
});
