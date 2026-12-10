---
'@lockfiles/parse': minor
---

Change which entries some lockfiles return and which lockfile is found first:

- pnpm: local directory packages (`file:` dependencies) are entries now, with `source: 'file'` and the `file:` path as `version`, e.g. `util@file:vendor/util`.
- yarn classic: npm aliases are entries under the real package name, like for the other package managers, e.g. `string-width@4.2.3` instead of `sw@4.2.3`.
- `findLockfile` prefers `npm-shrinkwrap.json` over `package-lock.json`, because npm ignores `package-lock.json` if both exist.
