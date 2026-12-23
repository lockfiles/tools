# lofi - the lockfile toolkit

[![Npm package version](https://badgen.net/npm/v/@lockfiles/kit)](https://npmjs.com/package/@lockfiles/kit)

Inspect dependencies, compare lockfiles and report licenses across **npm, pnpm, yarn and bun**.

```sh
npx @lockfiles/kit diff --from main
npx @lockfiles/kit licenses --prod
npx @lockfiles/kit why lodash
```

## Installation

Requires Node.js 20 or newer. Run with `npx @lockfiles/kit`, or install once:

```sh
npm install -g @lockfiles/kit
lofi --help
```

For a project-local installation, use `npm install --save-dev @lockfiles/kit`, then `npx lofi` or `lofi` in your npm scripts.

## Commands

| Command                      | What it does                                        |
| ---------------------------- | --------------------------------------------------- |
| `lofi diff <before> <after>` | Compare two lockfiles, even across package managers |
| `lofi diff --from <ref>`     | Compare a Git revision with the working tree        |
| `lofi licenses [path]`       | Report licenses and optionally check a policy       |
| `lofi why <package> [path]`  | Explain why a package is installed                  |
| `lofi duplicates [path]`     | Find packages installed in more than one version    |
| `lofi stats [path]`          | Count packages, direct dependencies and duplicates  |

Use `lofi <command> --help` or `lofi help <command>` for options and examples. Running `lofi` without arguments shows the overview.

Optional paths default to the current folder. Pass a lockfile or a folder to search; the search stops at the repository root. If a folder contains several lockfiles, pass one explicitly.

```sh
lofi diff package-lock.json pnpm-lock.yaml
lofi diff --from HEAD --exit-code
lofi licenses --prod --allow 'MIT,ISC,Apache-2.0,BSD-*'
lofi licenses --online --format markdown > licenses.md
lofi why react@18.3.1 --limit 5
lofi duplicates --prod --format json
lofi stats --full
```

Every command supports JSON output; `diff` and `licenses` also support Markdown. `stats --full` adds optional and unreachable packages, extra versions, deprecated packages, install scripts, package sources and the direct dependencies that pull in the most packages. Commands do not modify your project files.

`stats --prod` and `duplicates --prod` leave out dev dependencies. For yarn, which does not record them in its lockfile, they are read from the `package.json` files next to it.

License lookups are offline by default. `licenses --online` sends package names and versions to the npm registry; `--registry <url>` uses another registry and enables lookups. Unknown licenses fail `--allow` but not `--deny`. Failed lookups produce diagnostics but do not fail the command by themselves.

Git comparisons use a local reference and require the lockfile at the same path in both versions. Compare two explicit files when switching package managers. With yarn classic, `why` approximates the dependency roots and prints a warning.

## Exit codes

| Code | Meaning                                                                                         |
| ---- | ----------------------------------------------------------------------------------------------- |
| `0`  | Success                                                                                         |
| `1`  | Differences with `diff --exit-code`, a violated license policy, or a package not found by `why` |
| `2`  | Invalid arguments, a file or Git error, or another execution error                              |

Results go to stdout; diagnostics go to stderr. Finding duplicates does not fail the command. `--version` prints the toolkit version, including when used with a command.

## Libraries

Built on [`@lockfiles/parse`](https://www.npmjs.com/package/@lockfiles/parse), [`@lockfiles/diff`](https://www.npmjs.com/package/@lockfiles/diff), and [`@lockfiles/enrich`](https://www.npmjs.com/package/@lockfiles/enrich). Their APIs and standalone CLIs remain available independently.

See the [main documentation](https://github.com/lockfiles/tools#readme) for more examples and supported lockfiles.

## License

MIT
