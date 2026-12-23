#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const help = `lofi - the lockfile toolkit

Inspect dependencies, compare lockfiles and report licenses across npm, pnpm, yarn and bun.

Usage:
  lofi <command> [options]

Commands:
  diff <before> <after>        Compare two lockfiles, even across package managers
  diff --from <ref>            Compare a Git revision with the working tree
  licenses [path]              Report licenses and optionally check a policy
  why <package> [path]         Explain why a package is installed
  duplicates [path]            List packages with more than one version
  stats [path]                 Count packages, direct dependencies and duplicates

Options:
  -h, --help                   Show help
  -V, --version                Show the toolkit version

Examples:
  lofi diff --from main
  lofi licenses --prod --allow 'MIT,ISC,Apache-2.0,BSD-*'
  lofi why lodash
  lofi duplicates --prod
  lofi stats --full

Paths default to the current folder for licenses, why, duplicates and stats. These commands accept a lockfile or search
a folder and its parents up to the repository root. They do not change your files. Registry lookups are opt-in with licenses --online.

Run lofi <command> --help or lofi help <command> for options and examples.
`;

async function run(command: string | undefined, args: string[], version: string): Promise<number> {
  if (command === undefined || command === '--help' || command === '-h') {
    if (args.length > 0) throw new Error('Use lofi <command> --help for command help.');
    process.stdout.write(help);
    return 0;
  }
  if (command === '--version' || command === '-V') {
    if (args.length > 0) throw new Error('Use lofi --version without other arguments.');
    process.stdout.write(`${version}\n`);
    return 0;
  }
  switch (command) {
    case 'diff': {
      const { runCli } = await import('@lockfiles/diff/cli');
      return runCli(args, { name: 'lofi diff', version });
    }
    case 'licenses': {
      const { runCli } = await import('@lockfiles/enrich/cli');
      return runCli(['licenses', ...args], { name: 'lofi', version });
    }
    case 'why': {
      const { runCli } = await import('@lockfiles/parse/cli');
      return runCli(args, { name: 'lofi', version, command });
    }
    case 'stats':
    case 'duplicates': {
      const [{ runCli }, { enrich }] = await Promise.all([
        import('@lockfiles/parse/cli'),
        import('@lockfiles/enrich'),
      ]);
      return runCli(args, {
        name: 'lofi',
        version,
        command,
        prepare: (lockfile, file) =>
          enrich(lockfile, { projectDir: dirname(file), fields: [], nodeModules: false }),
      });
    }
    default:
      throw new Error(`Unknown command "${command}". Run lofi --help for available commands.`);
  }
}

async function main(): Promise<number> {
  const [command, ...args] = process.argv.slice(2);
  const { version }: { version: string } = JSON.parse(
    await readFile(new URL('../package.json', import.meta.url), 'utf8'),
  );
  if (command === 'help') {
    if (args.length > 1) throw new Error('Use lofi help [command].');
    return run(args[0], args.length === 0 ? [] : ['--help'], version);
  }
  return run(command, args, version);
}

process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(process.exitCode ?? 0);
  process.stderr.write(`lofi: ${error.message}\n`);
  process.exitCode = 2;
});

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`lofi: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  },
);
