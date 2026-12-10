---
'@lockfiles/parse': patch
---

Fix dependencies and flags that were lost or wrong:

- pnpm: resolve dependencies whose spec contains an `@`, like scoped tarball URLs. They were missing from the importers and marked as `dev`.
- pnpm: read the name of non-registry packages in lockfile v6. Tarball packages got a wrong name and git packages were missing.
- yarn berry: add npm aliases like `"sw": "npm:string-width@4.2.3"` only under the real package name. They created a second entry under the alias name, and the real entry had no dependencies.
- npm: don't mark `devOptional` packages as `dev` and `optional`. `getAll({ dev: false })` and `getAll({ optional: false })` keep them now, like `npm install --omit=dev` and `--omit=optional` do.
- Ignore a UTF-8 byte order mark at the start of a lockfile.
