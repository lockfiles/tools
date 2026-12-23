# @lockfiles/enrich

[![Npm package version](https://badgen.net/npm/v/@lockfiles/enrich)](https://npmjs.com/package/@lockfiles/enrich)

All package managers except `npm` leave out quite relevant package information (see [`@lockfiles/parse`](../parse/README.md#package-manager-differences-and-limitations)). This is where `@lockfiles/enrich` comes in: it tries best it can **to fill the gap** by collecting the missing pieces from either local files or the `npm` registry.

One result is a **license report** that works the same for npm, pnpm, yarn and bun.

## Quick Guide

Report the licenses of your dependencies, and fail when one is not allowed:

```sh
npx @lockfiles/enrich licenses
npx @lockfiles/enrich licenses --prod --deny 'GPL-*,AGPL-*'
npx @lockfiles/enrich licenses --prod --allow 'MIT,ISC,Apache-2.0,BSD-*'
```

### Installation

```bash
npm i @lockfiles/enrich
```

### Usage

```ts
import { parseLockfile } from '@lockfiles/parse';
import { enrich } from '@lockfiles/enrich';

const lockfile = await parseLockfile('./yarn.lock');
const report = await enrich(lockfile, { projectDir: '.' });

// Yarn does not store this, but now we know:
console.log(lockfile.getAll({ dev: false, optional: false }));
```

`enrich` changes the lockfile you give it. It never replaces a value that the lockfile already has.

## CLI

For all lockfile commands in one executable, use [`@lockfiles/kit`](../kit/README.md). `lofi licenses` uses the same implementation and options as this CLI.

```sh
lofi-enrich licenses [path] [options]
```

`path` is a lockfile or a folder. A folder is searched upwards for a lockfile, up to the repository root (the folder with `.git`). It defaults to the current folder. A lockfile can have any name. Its package manager is detected from the content.

```sh
lofi-enrich licenses
lofi-enrich licenses apps/web
lofi-enrich licenses pnpm-lock.yaml --list --prod
lofi-enrich licenses --online --format markdown > licenses.md
```

The default output is a summary and the number of packages for each license, the most common first. Packages without license information are counted as `Unknown`.

```text
32 packages, 2 licenses

MIT         31
Apache-2.0   1
```

`--list` adds the packages of each license:

```text
32 packages, 2 licenses

MIT (31)
  @esbuild/aix-ppc64@0.24.0
  @esbuild/android-arm@0.24.0
  ...

Apache-2.0 (1)
  typescript@5.6.3
```

### Where the licenses come from

| Package manager | Source                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------- |
| npm             | The lockfile                                                                                 |
| pnpm, yarn, bun | The installed packages in `node_modules`. Use `--online` for the ones that are not installed |

Packages that are not installed are common: optional packages for other platforms, or a CI job that only checks out the code. `--online` asks the npm registry for the licenses that are still missing, and nothing else. Lookups that fail are reported on stderr, and the packages stay `Unknown`.

### Check a license policy

```sh
lofi-enrich licenses --deny 'GPL-*,AGPL-*'
lofi-enrich licenses --allow 'MIT,ISC,Apache-2.0,BSD-*' --prod
```

The command exits with `1` and names the packages that break the policy:

```text
32 packages, 2 licenses

MIT         31
Apache-2.0   1

License policy violated by 1 package

! typescript@5.6.3 uses Apache-2.0
```

- `--deny` fails packages that use one of the licenses. `--allow` fails packages that use any other license, **and packages without license information**.
- Both take comma-separated lists, and can be repeated.
- Names are compared without case. `*` matches any characters, so quote the patterns: `'GPL-*'`. Everything else must match exactly, so `GPL-3.0+` is not `GPL-3.0-or-later`. `'GPL-3.0*'` covers both.
- An SPDX expression is checked as a whole. `(MIT OR GPL-3.0-only)` passes when one of the licenses is usable, and `(MIT AND GPL-3.0-only)` only when both are. `GPL-2.0-only WITH Classpath-exception-2.0` is one license.
- Text that is not an SPDX expression, like `SEE LICENSE IN LICENSE.md`, is compared as it is.

### Options

| Option                          | Description                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------- |
| `--deny <licenses>`             | Exit with `1` when a package uses one of these licenses                         |
| `--allow <licenses>`            | Exit with `1` when a package uses any other license, or has none                |
| `--list`                        | List the packages of each license                                               |
| `--prod`                        | Leave out dev dependencies                                                      |
| `--online`                      | Look up missing licenses on the npm registry                                    |
| `--registry <url>`              | Look them up on another registry. Implies `--online`                            |
| `--format text\|json\|markdown` | Output format; defaults to `text`                                               |
| `--no-color`                    | Disable terminal colours; the `NO_COLOR` environment variable is also respected |
| `-h, --help`                    | Show help and examples                                                          |
| `-V, --version`                 | Print the package version                                                       |

JSON is the [`LicenseReport`](#licensereport) with the fields `licenses`, `packages`, `violations` and `ok`. It always lists every package, and a missing license is `null`. Only text sent to a terminal is coloured, and only the packages that break the policy.

### Exit codes

| Code | Meaning                                                                   |
| ---- | ------------------------------------------------------------------------- |
| `0`  | Report printed, and `--deny` and `--allow` are not violated               |
| `1`  | `--deny` or `--allow` is violated                                         |
| `2`  | Invalid arguments, or a lockfile that is missing, unreadable or malformed |

With no arguments, the command prints brief usage and an example to stderr and exits with `2`.

## How it works

`enrich` uses three steps:

| Step           | Option        | What it does                                                                                                                                                         | Default |
| -------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `project`      | `project`     | Reads the `package.json` of the project and its workspaces to see which dependencies are dev or optional, and follows them through the lockfile. Yarn only.          | on      |
| `node_modules` | `nodeModules` | Reads license, engines, `bin`, `os`, `cpu`, `libc` and install scripts from installed packages. It finds packages in `node_modules` and in the pnpm store (`.pnpm`). | on      |
| `registry`     | `registry`    | Asks the npm registry for what is still missing, including `integrity`, `resolved` and `deprecated`, which only the registry knows.                                  | off     |

All steps only fill what the package manager doesn't store, so they do not touch properties that the lockfile already has.

| Package manager | What can be filled                                                                                    |
| --------------- | ----------------------------------------------------------------------------------------------------- |
| npm             | nothing                                                                                               |
| pnpm            | `resolved`, `license`, `bin`, `hasInstallScript`                                                      |
| yarn classic    | `dev`, `optional`, `license`, `engines`, `bin`, `os`, `cpu`, `libc`, `hasInstallScript`, `deprecated` |
| yarn berry      | `dev`, `optional`, `integrity`, `resolved`, `license`, `engines`, `hasInstallScript`, `deprecated`    |
| bun             | `resolved`, `license`, `engines`, `hasInstallScript`, `deprecated`                                    |

## API

### Command runner

`import { runCli } from '@lockfiles/enrich/cli'` runs the CLI with an explicit argument array (including `licenses`) and returns `Promise<number>` with its exit code. It writes to stdout/stderr and throws on execution errors, but importing it does not run a command or register process handlers.

Its optional second argument accepts `name` (default `lofi-enrich`) and `version` (override `--version`).

### `enrich(lockfile, options?): Promise<EnrichReport>`

#### Options

| Option        | Type                         | Default         | Description                                                                                                              |
| ------------- | ---------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `projectDir`  | `string`                     | `process.cwd()` | The folder with the `package.json` and `node_modules` of the project                                                     |
| `project`     | `boolean`                    | `true`          | Read the `package.json` files to find dev and optional packages                                                          |
| `nodeModules` | `boolean`                    | `true`          | Read installed packages                                                                                                  |
| `registry`    | `boolean \| RegistryOptions` | `false`         | Ask the npm registry. `true` uses the defaults                                                                           |
| `fields`      | `string[]`                   | all             | Only look for these fields in `node_modules` and the registry, like `['license']`. `dev` and `optional` are not affected |
| `scope`       | `GetAllOptions`              | all packages    | Only fill the packages that `lockfile.getAll(scope)` returns, like `{ dev: false }`                                      |

`fields` and `scope` save time and registry requests when you only need some of the information.

`RegistryOptions`:

| Option        | Type           | Default                      | Description                                               |
| ------------- | -------------- | ---------------------------- | --------------------------------------------------------- |
| `url`         | `string`       | `https://registry.npmjs.org` | The registry to ask                                       |
| `concurrency` | `number`       | `16`                         | How many requests run at the same time                    |
| `timeout`     | `number`       | `30000`                      | Time limit for one request in milliseconds                |
| `fetch`       | `typeof fetch` | the global `fetch`           | Use it to add headers like authentication, or for mocking |
| `signal`      | `AbortSignal`  |                              | Stops all requests                                        |

```ts
await enrich(lockfile, {
  projectDir: '.',
  registry: { url: 'https://registry.example.com', concurrency: 8 },
});
```

#### `EnrichReport`

`enrich` returns a report of what it did:

| Field        | Description                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| `filled`     | How many values were filled for each field, like `{ dev: 120, license: 118 }`                                 |
| `sources`    | Where each value came from (`project`, `node_modules` or `registry`), as a `Map` keyed by `name@version`      |
| `unresolved` | Dependencies in a `package.json` that are not in the lockfile, like `packages/app: react@^18.0.0`             |
| `failed`     | Packages the registry could not give data for, with the reason, like `{ key: 'a@1.0.0', error: 'not found' }` |

```ts
const report = await enrich(lockfile, { registry: true });

report.sources.get('react@18.3.1'); // { dev: 'project', license: 'registry', ... }
```

### `reportLicenses(lockfile, options?): LicenseReport`

Counts the licenses of a lockfile and checks them against a policy. pnpm, yarn and bun lockfiles have no licenses, so call `enrich` first.

```ts
import { parseLockfile } from '@lockfiles/parse';
import { enrich, formatLicenseReport, reportLicenses } from '@lockfiles/enrich';

const lockfile = await parseLockfile('./pnpm-lock.yaml');
await enrich(lockfile, { fields: ['license'], scope: { dev: false } });

const report = reportLicenses(lockfile, { dev: false, deny: ['GPL-*', 'AGPL-*'] });

if (!report.ok) {
  console.log(formatLicenseReport(report));
  process.exitCode = 1;
}
```

`options` is the same object as in `Lockfile.getAll` of the parser, plus `allow` and `deny`:

| Option                            | Type       | Description                                                                                |
| --------------------------------- | ---------- | ------------------------------------------------------------------------------------------ |
| `allow`                           | `string[]` | Allowed licenses. Every other license, and every package without a license, is a violation |
| `deny`                            | `string[]` | Licenses that are not allowed                                                              |
| `prod`, `dev`, `optional`, `peer` | `boolean`  | Set a type to `false` to leave out the packages of that type                               |

`allow` and `deny` follow the [rules of the CLI](#check-a-license-policy). Workspace packages are left out, because they belong to your project.

#### `LicenseReport`

| Field        | Description                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `licenses`   | The number of packages for each license, the most common first and `null` (unknown) last, like `{ license: 'MIT', count: 31 }` |
| `packages`   | Every package with its license, sorted by name and version, like `{ name: 'react', version: '18.3.1', license: 'MIT' }`        |
| `violations` | The packages that break the policy                                                                                             |
| `ok`         | `true` if there are no violations                                                                                              |

### `formatLicenseReport(report, options?): string`

Turns a report into text. Use `{ format: 'markdown' }` for Markdown, for example for a comment on a pull request, and `{ list: true }` to list the packages of each license. The default is plain text without lists.

## Good to know

- **Dev and optional need `package.json` files.** The lockfile alone is not enough for yarn. Without a `package.json` in `projectDir`, this step does nothing. Workspaces are found through the `workspaces` field or `pnpm-workspace.yaml`.
- **Importers are created for yarn.** After the first step, a yarn lockfile has importers for the project and its workspaces, so `traverse` and `why` of the parser work, also for yarn classic.
- **Only registry packages are looked up.** Packages from git, tarballs, files and workspaces have no registry data and are skipped.
- **`hasInstallScript`** is only set to `true`. It means that the package has a `preinstall`, `install` or `postinstall` script, or a `binding.gyp`.
- **Licenses are what the package declares.** This can be an SPDX id, an expression like `(MIT OR Apache-2.0)` or text like `SEE LICENSE IN LICENSE.md`. License files are not read.
- **Private registries** work through the `url` and `fetch` options. Reading `.npmrc` is not supported, and the CLI cannot send authentication. Use the library for registries that need it.
- **`--online` sends package names.** The registry receives the name and version of every registry package that still has no license, including the names of private packages. They are reported as not found. Use `--registry` to ask a registry of your own.
- **Network failures do not stop `enrich`.** Packages that could not be fetched are listed in `report.failed`. The CLI prints them to stderr and keeps going.

## License

MIT
