---
'@lockfiles/enrich': minor
---

Add the `lofi-enrich licenses` CLI and the `reportLicenses` and `formatLicenseReport` functions. They report the licenses of any lockfile as text, JSON or Markdown, and fail on `--deny` and `--allow` policies with SPDX expression support. Add the `fields` and `scope` options to `enrich` to look up only the needed fields and packages.
