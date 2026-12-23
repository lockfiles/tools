# @lockfiles/diff

## 0.3.0

### Minor Changes

- [#18](https://github.com/lockfiles/tools/pull/18) [`7ad7df6`](https://github.com/lockfiles/tools/commit/7ad7df6c2262f8791136c6c54689bfa0fa860cce) Thanks [@philSixZero](https://github.com/philSixZero)! - Add @lockfiles/kit with the lofi CLI for diff, licenses, why, duplicates and stats. Expose reusable command runners through the existing packages' /cli exports, keeping their standalone commands compatible. lofi-parse gets a stats command with --full, and --prod for stats and duplicates.

### Patch Changes

- Updated dependencies [[`7ad7df6`](https://github.com/lockfiles/tools/commit/7ad7df6c2262f8791136c6c54689bfa0fa860cce)]:
  - @lockfiles/parse@0.4.0

## 0.2.1

### Patch Changes

- [#13](https://github.com/lockfiles/tools/pull/13) [`18908be`](https://github.com/lockfiles/tools/commit/18908beb048d870fe9a8086111ffdea66668214e) Thanks [@philSixZero](https://github.com/philSixZero)! - Describe the use case of moving to another package manager and the GitHub Action in the README, and improve the package description and keywords.
- Updated dependencies [[`01ab433`](https://github.com/lockfiles/tools/commit/01ab4333f060baf58a0649a6f7dd0dc95a6fd3d2)]:
  - @lockfiles/parse@0.3.0

## 0.2.0

### Minor Changes

- [`71f3224`](https://github.com/lockfiles/tools/commit/71f32245834a07151ec3aae72923258845841f44) Thanks [@philSixZero](https://github.com/philSixZero)! - Add the `lofi-diff` CLI for comparing two lockfiles or a Git revision against the working tree with `--from`. Support text, JSON and Markdown reports, CI exit codes, terminal colours and actionable errors while preserving the library API.

## 0.1.2

### Patch Changes

- Updated dependencies [[`11a03c3`](https://github.com/lockfiles/tools/commit/11a03c3dbab4fff2ca0c564b0bfc38bf154eb390), [`11a03c3`](https://github.com/lockfiles/tools/commit/11a03c3dbab4fff2ca0c564b0bfc38bf154eb390)]:
  - @lockfiles/parse@0.2.0

## 0.1.1

### Patch Changes

- [`4612a90`](https://github.com/lockfiles/tools/commit/4612a90128609c460881910ce5d594daf5872eac) Thanks [@philSixZero](https://github.com/philSixZero)! - Minor chores and changes in the release action.
- Updated dependencies [[`4612a90`](https://github.com/lockfiles/tools/commit/4612a90128609c460881910ce5d594daf5872eac)]:
  - @lockfiles/parse@0.1.1

## 0.1.0

### Minor Changes

- [`212d160`](https://github.com/lockfiles/tools/commit/212d16081a4799bb64777ed9fadc6f81b8ca9e78) Thanks [@philSixZero](https://github.com/philSixZero)! - First release. Compare two lockfiles of any package manager with `diffLockfiles` or `diffLockfileFiles`, and turn the result into text or Markdown with `formatDiff`.

### Patch Changes

- Updated dependencies [[`212d160`](https://github.com/lockfiles/tools/commit/212d16081a4799bb64777ed9fadc6f81b8ca9e78), [`212d160`](https://github.com/lockfiles/tools/commit/212d16081a4799bb64777ed9fadc6f81b8ca9e78)]:
  - @lockfiles/parse@0.1.0
