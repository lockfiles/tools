<div align="center">

<p align="center">
  <img src="assets/header.png" alt="lofi">
</p>

### · The universal dependency management kit ·

[![Npm package version](https://badgen.net/npm/v/@lockfiles/kit)](https://npmjs.com/package/@lockfiles/kit)
[![Minimum node.js version](https://badgen.net/npm/node/@lockfiles/kit)](https://npmjs.com/package/@lockfiles/kit)
[![MIT license](https://img.shields.io/badge/License-MIT-blue.svg)](https://lbesson.mit-license.org/)

<p>
  <b>A hassle-free CLI for managing your dependencies. Don't run into dependency hell again.</b>
</p>
</div>

## Features

- Works with all common [package managers](packages/parse/README.md#supported-lock-files).
- Minimal, single dependency package.
- Convenient dependency diffing across lockfiles and versions.
- Licenses reporting and policy enforcement.
- Duplicate dependency detection.
- Formatted output in JSON or Markdown.
- Fully typed API support for TypeScript.

## Installation

Use `npx @lockfiles/kit` without installing globally, or install the toolkit once:

```sh
npm install -g @lockfiles/kit
lofi --help
```

## Commands

| Command                      | What it does                                        |
| ---------------------------- | --------------------------------------------------- |
| `lofi diff <before> <after>` | Compare two lockfiles, even across package managers |
| `lofi diff --from <ref>`     | Compare a Git revision with the working tree        |
| `lofi licenses [path]`       | Report licenses and optionally check a policy       |
| `lofi why <package> [path]`  | Explain why a package is installed                  |
| `lofi duplicates [path]`     | Find packages installed in more than one version    |
| `lofi stats [path]`          | Count packages, direct dependencies and duplicates  |

Run `lofi <command> --help` or `lofi help <command>` for detailed options and examples.

For commands with an optional `path`, it defaults to the current folder. See [supported lockfiles](packages/parse/README.md#supported-lock-files).

### Compare dependencies

<p align="center">
  <img style="border-radius: 16px;" src="./docs/assets/lofi-diff.gif" alt="lofi-diff compares two lockfiles and highlights dependency changes" />
</p>

Git comparisons include staged and unstaged changes. The reference must be available locally, and the lockfile must exist at the _same path_ in both versions.

### Report licenses

<p align="center">
  <img style="border-radius: 16px;" src="./docs/assets/lofi-enrich.gif" alt="lofi-licenses reports licenses of dependencies" />
</p>

Licenses are read from the lockfile and installed packages. Registry lookups are off by default and can be enabled with `--online` or by setting `--registry <url>`.

| Option               | Description                                                     |
| -------------------- | --------------------------------------------------------------- |
| `--allow <licenses>` | Allows only the specified licenses, exits with `1` on violation |
| `--deny <licenses>`  | Denies the specified licenses, exits with `1` on violation      |
| `--online`           | Enables registry lookups for missing licenses                   |
| `--registry <url>`   | Set the registry URL for lookups and enables registry lookups   |

### Analyze the dependency tree

<p align="center">
  <img style="border-radius: 16px;" src="./docs/assets/lofi-parse.gif" alt="lofi analyzes the dependency tree" />
</p>

| Command         | Description                                                                     |
| --------------- | ------------------------------------------------------------------------------- |
| `stats`         | Prints lockfile statistics; `--full` adds additional data                       |
| `duplicates`    | Finds duplicate packages in the lockfile. `--prod` leaves out dev dependencies. |
| `why <package>` | Shows chains from project dependencies to the requested package.                |

### Save structured output

```sh
lofi stats --format json
lofi why lodash --format json
lofi duplicates --format json
lofi diff --from main --format markdown > changes.md
lofi licenses --format json > licenses.json
```

Every command supports `--format json`; `diff` and `licenses` also support `--format markdown`. To export the whole normalized lockfile, use `lofi-parse --format json` from [`@lockfiles/parse`](packages/parse/README.md#cli).

Results go to stdout and diagnostics to stderr. These commands do not modify your project files. Use `--` before paths starting with `-`.

### Exit codes

| Code | Meaning                                                                                         |
| ---- | ----------------------------------------------------------------------------------------------- |
| `0`  | Success                                                                                         |
| `1`  | Differences with `diff --exit-code`, a violated license policy, or a package not found by `why` |
| `2`  | Invalid arguments, a file or Git error, or another execution error                              |

Finding duplicates does not fail the command. `lofi --version` and each command's `--version` print the toolkit version.

## Use the libraries

`lofi` depends on the following packages which can be used standalone as well:

| Package                                | npm                                                                                                               | Description                                |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| [`@lockfiles/parse`](packages/parse)   | [![Npm package version](https://badgen.net/npm/v/@lockfiles/parse)](https://npmjs.com/package/@lockfiles/parse)   | Lockfile parser with dependency resolution |
| [`@lockfiles/diff`](packages/diff)     | [![Npm package version](https://badgen.net/npm/v/@lockfiles/diff)](https://npmjs.com/package/@lockfiles/diff)     | PM independent lockfile diffing            |
| [`@lockfiles/enrich`](packages/enrich) | [![Npm package version](https://badgen.net/npm/v/@lockfiles/enrich)](https://npmjs.com/package/@lockfiles/enrich) | Fills the lockfile data gaps               |

The [`lockfiles/diff-action`](https://github.com/lockfiles/diff-action) GitHub Action comments the dependency changes on your pull requests.

## Development

You need Node.js 22 or newer and [pnpm](https://pnpm.io). The pnpm version is set in `package.json`, so with Corepack (`corepack enable`) the right one is used automatically.

```sh
pnpm install
pnpm build       # build all packages, the parser first
pnpm typecheck
pnpm test
pnpm lint
pnpm format
```

The packages depend on each other through their built files, so run `pnpm build` before `typecheck` and `test` after changing a package. Try the local toolkit with `node packages/kit/dist/cli.js --help`.

Tests use real lockfiles that were created with each package manager. They are in `packages/*/test/fixtures`.

## Releases

This repository uses [Changesets](https://github.com/changesets/changesets) to version and release the packages.

1. Change a package. Run `pnpm changeset`, choose the packages and the size of the change (`patch`, `minor` or `major`) and write a short note for the release notes.
2. Commit the new file in `.changeset/` with your pull request.
3. When the pull request is merged into `main`, a bot opens a "chore: version packages" pull request. It bumps the versions and writes the changelogs.
4. Merging that pull request publishes the new versions to npm and creates the GitHub releases.

Pull requests that change a package without a changeset fail the `changeset` check.

## License

MIT
