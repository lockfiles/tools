<div align="center">
  <h1>@lockfiles/diff</h1>
  <p>
    <a href="https://www.npmjs.com/package/@lockfiles/diff"><img alt="npm" src="https://img.shields.io/npm/v/@lockfiles/diff?style=flat-square" /></a>
  </p>
  <p>
    <b>· Diff lockfile revisions independent from the underlying package manager ·</b>
  </p>
  <p>
    <img style="border-radius: 16px;" src="docs/assets/lofi-diff.gif" alt="lofi-diff compares two lockfiles and highlights dependency changes" />
  </p>
</div>

Compare two lockfile revisions and see what was **added, removed or updated**. The lockfiles can even come from different package managers (see [supported package managers](../parse/README.md#supported-lock-files)).

## Moving to another package manager?

pnpm and bun can create their lockfile from the one you have. Compare both lockfiles to see what the move changed:

```sh
pnpm import
npx @lockfiles/diff package-lock.json pnpm-lock.yaml
```

```sh
bun install
npx @lockfiles/diff package-lock.json bun.lock
```

`No changes.` means that both lockfiles install the same packages in the same versions.

## Quick Guide

### Installation

```bash
npm i @lockfiles/diff
```

## CLI

For all lockfile commands in one executable, use [`@lockfiles/kit`](../kit/README.md). `lofi diff` uses the same implementation and options as this CLI.

Run without installing globally:

```sh
npx @lockfiles/diff old/package-lock.json package-lock.json
npx @lockfiles/diff --from HEAD
```

### Compare files

Pass the old file first and the new file second. Their package-manager formats are detected automatically.

```sh
lofi-diff old new                            # Assuming old and new are folders
lofi-diff package-lock.json pnpm-lock.yaml
```

The default output is a summary followed by added (`+`), removed (`-`), updated (`~`) packages and integrity warnings (`!`). If nothing changed, it prints `No changes.`.

### Compare with Git

```sh
lofi-diff --from HEAD
lofi-diff --from main
lofi-diff --from v1.0.0 --exit-code
```

### Options

| Option                          | Description                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------- |
| `--from <ref>`                  | Compare a Git revision with the working tree                                    |
| `--format text\|json\|markdown` | Output format; defaults to `text`                                               |
| `--exit-code`                   | Return exit code `1` when differences exist, including integrity changes        |
| `--no-color`                    | Disable terminal colours; the `NO_COLOR` environment variable is also respected |
| `-h, --help`                    | Show help and examples                                                          |
| `-V, --version`                 | Print the package version                                                       |

Save the report to a file:

```sh
lofi-diff --from main --format markdown > changes.md
lofi-diff old.lock new.lock --format json > changes.json
lofi-diff --from HEAD --exit-code
```

Results go to stdout and errors go to stderr, without stack traces for routine failures. Only text sent to a terminal is coloured; redirected output, JSON, and Markdown are always uncoloured. Use `--` before file paths starting with `-`.

JSON uses the [`LockfileDiff`](#lockfilediff) fields: `added`, `removed`, `changed`, `integrityChanged`, and `isEmpty`. Package entries retain their parser metadata, with dependency sets serialized as sorted arrays of `name@version` strings. Optional fields are omitted when unavailable. For an unchanged comparison:

```json
{
  "added": [],
  "removed": [],
  "changed": [],
  "integrityChanged": [],
  "isEmpty": true
}
```

### Exit codes

| Code | Meaning                                                          |
| ---- | ---------------------------------------------------------------- |
| `0`  | Successful comparison, or help/version output                    |
| `1`  | Differences found **and** `--exit-code` was supplied             |
| `2`  | Invalid arguments, unreadable or malformed files, or a Git error |

Differences do not cause a nonzero exit code by default. With no arguments, the command prints brief usage and an example to stderr and exits with `2`.

### API Usage

```ts
import { diffLockfileFiles, formatDiff } from '@lockfiles/diff';

const diff = await diffLockfileFiles('./old/package-lock.json', './package-lock.json');

console.log(formatDiff(diff));
// 1 added, 1 removed, 2 updated
//
// + semver@7.6.3
// - lodash@4.17.20
// ~ react 18.2.0 -> 18.3.1 (minor upgrade)
// ~ typescript 5.5.4 -> 5.6.3 (minor upgrade)
```

## GitHub Action

[`lockfiles/diff-action`](https://github.com/lockfiles/diff-action) comments the dependency changes on every pull request that touches a lockfile:

```yaml
on: pull_request

permissions:
  contents: read
  pull-requests: write

jobs:
  lockfile:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: lockfiles/diff-action@v1
```

## API

### Command runner

`import { runCli } from '@lockfiles/diff/cli'` runs the CLI with an explicit argument array and returns `Promise<number>` with its exit code. It writes to stdout/stderr and throws on execution errors, but importing it does not run a command or register process handlers.

Its optional second argument accepts `name` (default `lofi-diff`) and `version` (override `--version`).

### `diffLockfileFiles(before, after, options?): Promise<LockfileDiff>`

Parses two lockfiles and compares them. `before` and `after` are each the path to a lockfile or the content of one, like in `parseLockfile` from the parser.

### `diffLockfiles(before, after, options?): LockfileDiff`

Compares two lockfiles that are already parsed with `@lockfiles/parse`. It is synchronous.

```ts
import { parseLockfile } from '@lockfiles/parse';
import { diffLockfiles } from '@lockfiles/diff';

const diff = diffLockfiles(await parseLockfile('./old.lock'), await parseLockfile('./new.lock'));
```

### `formatDiff(diff, options?): string`

Turns a diff into text. Use `{ format: 'markdown' }` for Markdown, for example for a comment on a pull request. The default is plain text.

### Options

`options` is the same object as in `Lockfile.getAll` of the parser. Set a type to `false` to ignore the packages of that type.

```ts
// Ignore dev dependencies
await diffLockfileFiles(before, after, { dev: false });
```

### `LockfileDiff`

| Field              | Description                                                                  |
| ------------------ | ---------------------------------------------------------------------------- |
| `added`            | Packages that are only in the new lockfile. One entry for each version       |
| `removed`          | Packages that are only in the old lockfile. One entry for each version       |
| `changed`          | Packages that are in both lockfiles, but with different versions (see below) |
| `integrityChanged` | Packages with the same version, but a different integrity hash               |
| `isEmpty`          | `true` if nothing changed                                                    |

Each entry of `changed` has:

| Field       | Description                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------- |
| `name`      | The package name                                                                            |
| `before`    | The versions that are only in the old lockfile                                              |
| `after`     | The versions that are only in the new lockfile                                              |
| `direction` | `upgrade` or `downgrade`. Only set if there is one version on each side and both are semver |
| `bump`      | `major`, `minor`, `patch` or `prerelease`. Set together with `direction`                    |

## Notes

- Packages are matched by **name**. A package that exists in several versions can be listed in `added`, `removed` and `changed` at the same time.
- **Workspace packages are ignored.** They belong to your project and are not dependencies.
- A different **integrity hash** for the same version should never happen. It can mean that a package was changed after it was published, so it is reported on its own. Yarn berry lockfiles have no integrity hash, so nothing is compared for them.
- Lockfiles of different package managers may look different even if they install the same packages. For example, yarn doesn't store which packages are dev dependencies.

## License

MIT
