# @lockfiles/parse

## 0.4.0

### Minor Changes

- [#18](https://github.com/lockfiles/tools/pull/18) [`7ad7df6`](https://github.com/lockfiles/tools/commit/7ad7df6c2262f8791136c6c54689bfa0fa860cce) Thanks [@philSixZero](https://github.com/philSixZero)! - Add @lockfiles/kit with the lofi CLI for diff, licenses, why, duplicates and stats. Expose reusable command runners through the existing packages' /cli exports, keeping their standalone commands compatible. lofi-parse gets a stats command with --full, and --prod for stats and duplicates.

## 0.3.0

### Minor Changes

- [#16](https://github.com/lockfiles/tools/pull/16) [`01ab433`](https://github.com/lockfiles/tools/commit/01ab4333f060baf58a0649a6f7dd0dc95a6fd3d2) Thanks [@philSixZero](https://github.com/philSixZero)! - Add the `lofi-parse` CLI. It describes a lockfile of any package manager, explains why a package is installed with `why`, and lists the packages that exist in more than one version with `duplicates`. All commands can write JSON. The package description and keywords are improved as well.

## 0.2.0

### Minor Changes

- [#8](https://github.com/lockfiles/tools/pull/8) [`11a03c3`](https://github.com/lockfiles/tools/commit/11a03c3dbab4fff2ca0c564b0bfc38bf154eb390) Thanks [@philSixZero](https://github.com/philSixZero)! - Change which entries some lockfiles return and which lockfile is found first:
  
  - pnpm: local directory packages (`file:` dependencies) are entries now, with `source: 'file'` and the `file:` path as `version`, e.g. `util@file:vendor/util`.
  - yarn classic: npm aliases are entries under the real package name, like for the other package managers, e.g. `string-width@4.2.3` instead of `sw@4.2.3`.
  - `findLockfile` prefers `npm-shrinkwrap.json` over `package-lock.json`, because npm ignores `package-lock.json` if both exist.

### Patch Changes

- [#8](https://github.com/lockfiles/tools/pull/8) [`11a03c3`](https://github.com/lockfiles/tools/commit/11a03c3dbab4fff2ca0c564b0bfc38bf154eb390) Thanks [@philSixZero](https://github.com/philSixZero)! - Fix dependencies and flags that were lost or wrong:
  
  - pnpm: resolve dependencies whose spec contains an `@`, like scoped tarball URLs. They were missing from the importers and marked as `dev`.
  - pnpm: read the name of non-registry packages in lockfile v6. Tarball packages got a wrong name and git packages were missing.
  - yarn berry: add npm aliases like `"sw": "npm:string-width@4.2.3"` only under the real package name. They created a second entry under the alias name, and the real entry had no dependencies.
  - npm: don't mark `devOptional` packages as `dev` and `optional`. `getAll({ dev: false })` and `getAll({ optional: false })` keep them now, like `npm install --omit=dev` and `--omit=optional` do.
  - Ignore a UTF-8 byte order mark at the start of a lockfile.

## 0.1.2

### Patch Changes

- [#3](https://github.com/lockfiles/tools/pull/3) [`b38c36b`](https://github.com/lockfiles/tools/commit/b38c36b476c3524a01e3a0aa2a920940112d2780) Thanks [@philSixZero](https://github.com/philSixZero)! - Parse the project graph in multi-document pnpm lockfiles.

## 0.1.1

### Patch Changes

- [`4612a90`](https://github.com/lockfiles/tools/commit/4612a90128609c460881910ce5d594daf5872eac) Thanks [@philSixZero](https://github.com/philSixZero)! - Minor chores and changes in the release action.

## 0.1.0

### Minor Changes

- [`212d160`](https://github.com/lockfiles/tools/commit/212d16081a4799bb64777ed9fadc6f81b8ca9e78) Thanks [@philSixZero](https://github.com/philSixZero)! - Add `Lockfile.descriptors` and `Lockfile.resolve(name, range)` for yarn lockfiles, which find the package that a requested version range was resolved to. Export `inferScopes`, which fills `dev` and `optional` from the importers.

### Patch Changes

- [`212d160`](https://github.com/lockfiles/tools/commit/212d16081a4799bb64777ed9fadc6f81b8ca9e78) Thanks [@philSixZero](https://github.com/philSixZero)! - Detect packages from registries like GitHub Packages as `source: 'registry'`. Their tarball URLs have no `/-/` segment, so they were reported as `tarball`.
