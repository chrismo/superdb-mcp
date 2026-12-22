# Changelog

All notable changes to this project will be documented in this file.

## [1.10.0] - 2026-12-22 (targets SuperDB v0.6.0)

SuperDB v0.6.0 renamed fusion types to super types, extended static type checking to function arguments and conditions, and changed the BSUP and database formats again.

### Changed
- Content (expert guide, upgrade guide, tutorials, recipes, grok patterns) updated to SuperDB v0.6.0 via `@chrismo/superkit` 1.6.0
- `super_db_query`: on SuperDB v0.6.0, successful `CREATE TABLE` and `DROP TABLE` statements return no status record. Failed ones, and `INSERT`, still do
- The hints for BSUP files and databases written by an older SuperDB mention v0.6.0
- CI tests against SuperDB v0.6.0
- Requires `@modelcontextprotocol/sdk` 1.32.3 or later

### Added
- Migration hints for SuperDB v0.6.0: `fusion_type()` and `fusion(T)` (→ `super_type()`, `super(T)`), a function argument that may be missing (→ `ok(x) ?? default` or `where has(this, "x")`), an optional value used as a condition (→ `x ?? false`), a non-Boolean case in a `switch` without an expression, and a user function named `median` or `quantile`, which are now built-in aggregates
- A hint for math functions such as `round()` on a duration or timestamp, which give an error value in successful output (→ `bucket()` or `::int64`)

### Security
- Updated dependencies to clear all known `npm audit` advisories, including development tools

## [1.9.0] - 2026-12-06 (targets SuperDB v0.5.0)

SuperDB v0.5.0 made comparisons non-polymorphic, tightened static type checking, removed the two-field-record form of `unnest`, and changed the BSUP and database formats again.

### Changed
- Content (expert guide, upgrade guide, tutorials, recipes, grok patterns) updated to SuperDB v0.5.0 via `@chrismo/superkit` 1.5.0
- The `has()` migration hint now covers v0.5.0, where `has(x)` fails with "too few arguments" because `has(record, "field")` is a new function. The hint names both `is_ok(x)` and the new form
- CI tests against SuperDB v0.5.0

### Added
- `super_query` `dynamic` parameter (`super -dynamic`), which turns off static type checking
- Migration hints for SuperDB v0.5.0 errors: comparing values of different types (→ cast, or `compare()`), arithmetic on a union (→ `x.(int64) ?? 0` or `where is(...)`), `LIKE` on a non-string (→ `::string`), `unnest {x, arr}` (→ `unnest arr with x`, using the query's own names), a field no input has (→ `has(this, "f") ? ok(f) ?? d : d`, or `dynamic`), and a BSUP file written by an older SuperDB (→ convert through SUP)
- All `super_db_*` tools explain a database written by an older SuperDB (`version mismatch`) and how to migrate it through SUP

## [1.8.1] - 2026-11-01 (targets SuperDB v0.4.0)

### Changed
- `@chrismo/superkit` 1.4.1: the upgrade guide covers more v0.4.0 changes. A missing field on JSON or stdin input now gives an error value and exit 0, `typeof(x) == <time>` is silently false, `exists()` doesn't test whether a field is present, and old JSUP files are read with no error. It also adds the `file format required` error text, `super db` status records, the Go module path and Go 1.27, and the `bucket()`-on-constants known issue. The debug tutorial's `seq` examples now count correctly on macOS

## [1.8.0] - 2026-10-31 (targets SuperDB v0.4.0)

SuperDB v0.4.0 renamed database pools to tables, replaced `super db auth`/`login` and `SUPER_DB` with `super db attach`, and removed or renamed many functions. Database tools and parameters were renamed to match; the old names are still accepted.

### Changed
- Content (expert guide, upgrade guide, tutorials, recipes, grok patterns) updated to SuperDB v0.4.0 via `@chrismo/superkit` 1.4.0
- **Database tools rewritten for SuperDB v0.4.0** and now covered by integration tests (they had none):
  - `super_db_create_pool` → `super_db_create_table`, with a new `type` parameter (typed tables). The old tool name still works
  - `pool` → `table` and `lake` → `database` parameters on all `super_db_*` tools. The old names are still accepted
  - `database` is passed as `super db -attach`; without it, `super` uses the database attached with `super db attach`
  - `super_db_list` returns `tables: [{name, id, sortKeys, sql}]` (from `super db ls -j`) instead of raw text lines
  - `super_db_query` supports SQL `CREATE TABLE`, `CREATE SUPER TABLE`, `INSERT INTO`, and `DROP TABLE`, returning one status record per statement. When a statement fails, `data` still holds the records of the statements before it
  - `super_db_query` quotes the `table` parameter (so `my-table` works) and accepts `table@branch`. It reads from the table unless the query has its own top-level FROM; a `from` in a string, field name, or subquery no longer counts, and an empty query returns the whole table
  - `super_db_create_table` accepts `table` as an alias for `name`. Missing required arguments are rejected instead of being passed to `super` as the string "undefined" (which created a table named `undefined`)
- Tool descriptions read the content target version from superkit's docs instead of hardcoding "v0.3.0"
- Output formats `table`, `jsup`, and `csup` (removed in SuperDB v0.4.0) are rejected with an explanation and a replacement

### Added
- `super_query` `static` parameter (`super -static`): SQL like `SELECT *` and alias-qualified joins needs statically typed input, and JSON/CSV are dynamic in v0.4.0
- Migration hints for SuperDB v0.4.0: `has()`→`is_ok()`, `missing()`→`not is_ok()`, `quiet()`→`ok()`, `fields()`→`paths()`/`keys()`, two-argument `max`/`min`→`greatest`/`least`, `blend`→`fuse`, `unblend()`→`defuse()`, `|[...]|`→`set[...]`, `|{...}|`→`map{...}`, `::time`→`::timestamp` (also flagged when it shows up as an error value in successful output), files without a recognized extension (→ `inputFormat`), and dynamic-input SQL errors (→ `static`)
- All `super_db_*` tools suggest the `database` parameter when no database is attached, and explain when the `super` binary is older than v0.4.0
- `super_schema` `inputFormat` parameter, for files without a recognized extension
- CI workflow running the typecheck and tests against the SuperDB release pinned in `.superdb-version` (`scripts/install-super.sh`); it fails if the installed `super` isn't that release, rather than skipping the tests that need it

### Fixed
- `super_db_query` ran `super db query`, a subcommand that doesn't exist (queries are `super db -c`), so it always failed
- All database tools passed `-lake`, a flag no SuperDB release accepts (v0.3.0 used `-db`; v0.4.0 uses `-attach`)
- `super_db_load` passed the pool name as a positional argument instead of `-use`
- The server crashed (EPIPE) when `super` exited before reading all of a large stdin input, e.g. a parse error on a query with several MB of inline data
- Migration hints: no more `null` hint for names like `toString()`; every unknown function in an error gets its hint, not just the first; set/map/`missing()` hints no longer fire on text inside strings or regexes; the `inputFormat` hint also covers FROM paths; successful output only gets the `::time` hint
- Debug-output tests only ran when v0.3.0 was installed through asdf; they now run against the default `super`
- Vitest no longer picks up stale compiled tests in `dist/`

## [1.7.0] - 2026-07-27 (targets SuperDB v0.3.0)

### Fixed
- Unrecognized `format` values no longer fall through to `super`'s binary bsup default and get reported as success. `super_query` and `super_db_query` now reject unknown formats with `success: false` and an error naming the valid ones ([#10](https://github.com/chrismo/superdb-mcp/issues/10))
- Migration-hint tests in `query.test.ts` were passing a thunk to `it.skipIf()`, which is always truthy — six tests had never actually run
- The LSP `super_docs` tip was appended to every failed query whenever `SUPERDB_LSP_PATH` was set, contrary to its own comment. It now fires only on name/signature errors (`no such function`, `no such user operator`, `too many`/`too few arguments`), so `suggestions` is meaningful again
- FROM-clause hints matched `/file does not exist: (\S+)/`, a shape `super` does not emit. The real shapes are `<path>: file does not exist` (missing `files` entry) and `file does not exist at line L, column C:` with the path underlined below (path inside the query) — both are now handled, and a missing `files` entry no longer draws unrelated FROM advice
- Added a hint for combining the `files` parameter with a `FROM` clause (`from operator cannot have parent`), and for unquoted paths containing `-` or `.`
- The inline-regex hint tested `/.*/ ` against the *error*, so any absolute path in the output tripped it. It now looks for a regex literal in the query
- `yield`/`over`/`func` migration hints matched as bare substrings, firing on identifiers that merely contained them (`nosuchfunc` → "func was renamed"). Now word-bounded

### Added
- `format` accepts the text formats `line`, `tsv`, `jsup`, and `zeek` in addition to `json`, `sup`, `csv`, and `table`. `-f line` is the way to get an undecorated scalar out of `super`
- Binary formats (`bsup`, `csup`, `db`, `parquet`, `arrows`) are rejected with an explanation — this server accumulates stdout as UTF-8, which corrupts binary output
- Test coverage for output format handling, which previously had none

## [1.6.4] - 2026-04-19 (targets SuperDB v0.3.0)

### Fixed
- `getDocsVersion()` now reads from superkit's docs directory instead of the removed local `docs/` path — was silently falling back to a hardcoded version since 1.6.0

### Changed
- Updated CLAUDE.md and sync command to reflect that superkit is the single source of truth for content (relationship was described backwards since 1.6.0)

## [1.6.3] - 2026-04-05 (targets SuperDB v0.3.0)

### Changed
- Bumped `@chrismo/superkit` dependency to `^1.3.0` — adds skdoc metadata for `sk_urldecode` recipe and expanded content

## [1.6.2] - 2026-04-05 (targets SuperDB v0.3.0)

### Changed
- Bumped `@chrismo/superkit` dependency to `^1.2.0` for expanded content (docs, tutorials, recipes)

## [1.6.1] - 2026-04-05 (targets SuperDB v0.3.0)

### Fixed
- Server version in MCP handshake now reports 1.6.1 (was stuck at 1.5.0 in 1.6.0)
- Added changelog for 1.6.0 changes

## [1.6.0] - 2026-04-05 (targets SuperDB v0.3.0)

### Changed
- Content (docs, grok patterns, recipes, expert guide) now consumed from `@chrismo/superkit` npm package instead of bundled locally
- Removed local `docs/` directory and `src/lib/expert-sections.ts` — superkit is the single source of truth
- Removed `.github/workflows/sync-to-superkit.yml` (no longer needed)

## [1.5.0] - 2026-03-28 (targets SuperDB v0.3.0)

### Added
- Debug operator stderr output captured in `QueryResult.debug` field — queries using the `debug` operator now surface their stderr output in results
- New `debug` operator tutorial: basic usage, expressions, filter clause, collect/unnest subqueries, fork-based streaming, SQL hybrid, fn/op usage
- `infer` section added to grok tutorial showing `grok | infer` for auto-detecting types from parsed string fields

### Fixed
- `superInfo` compatibility check now uses the version-overridden binary instead of always checking the default

### Changed
- Updated all docs and tutorials to target SuperDB v0.3.0
- Updated content version in tool descriptions from v0.2.0 to v0.3.0
- Added v0.3.0 breaking changes to upgrade guide: BSUP v2 format, collect/union quiet error handling, null in concat/f-strings
- Added v0.3.0 new features to expert guide: `debug` operator, `infer` operator, `defuse` function, `unblend` function, optional record fields, fusion types, `db vacate` command
- Clarified license distinction between MCP server (BSD-3-Clause) and SuperDB in README

## [1.4.0] - 2026-03-28 (targets SuperDB v0.2.0)

### Added
- ASDF-based multi-version support: all binary-executing tools now accept an optional `version` parameter to target a specific SuperDB version via ASDF (e.g., `"0.2.0"`, `"0.51231"`) or a direct binary path
- New `src/lib/asdf.ts` module for ASDF version resolution with path caching

### Fixed
- `super_test_compat` no longer mutates `process.env.SUPER_PATH` (race condition fix); passes binary path directly to `runSuper`

## [1.3.3] - 2026-03-02 (targets SuperDB v0.2.0)

### Changed
- Chess tiebreaks tutorial: added intro paragraph about plain text processing
- Joins tutorial: dropped stale "In 0.1.0" version reference
- Subqueries tutorial: added performance footnote about SQL subquery file re-reads

### Removed
- Deleted `moar_subqueries` tutorial (rough notes, nothing actionable)
- Deleted `super_db_update` tutorial (unfinished draft)

## [1.3.2] - 2026-03-02 (targets SuperDB v0.2.0)

### Changed
- Rewrote expert guide and upgrade guide for general audience: removed agent-directed framing, toned down emphatic warnings to standard reference-doc style

## [1.3.1] - 2026-03-02 (targets SuperDB v0.2.0)

### Fixed
- Content target version in tool descriptions and compatibility check still said v0.1.0

## [1.3.0] - 2026-03-02 (targets SuperDB v0.2.0)

### Added
- Escape recipes (`docs/recipes/escape.spq`): `sk_csv_field`, `sk_csv_row`, `sk_shell_quote`, `sk_tsv_field` for safe output formatting
- Shell recipe type: recipes can now have `type:"shell"` with a `snippet` field for documenting CLI/subprocess patterns
- 4 shell recipes for safe text ingestion via `-i line`: `safe_text_to_record`, `safe_text_to_string`, `safe_multiline_to_record`, `safe_append_to_sup_file`
- `test-doc.sh` for running mdtest against tutorials via local brimdata/super checkout

### Fixed
- `sk_urldecode` recipe was calling `decode_seg` instead of `sk_decode_seg`
- Chess-tiebreaks tutorial: replaced removed expression-context `count(this)` with the `count` operator
- Subqueries tutorial: removed piped `from` with file path (disallowed in v0.2.0)
- Fixed `SITE_BASE` URL missing `/_build` path segment

### Changed
- Updated all docs to target SuperDB v0.2.0
- This repo is now the authoritative source for all docs (previously superkit)
- Doc frontmatter `source` field replaced with `web` field linking to published GitHub Pages
- Updated `/sync` command for new ownership model and standard semver

## [1.2.0] - 2026-02-20 (targets SuperDB v0.1.0)

### Added
- Expert doc section splitting: `super_help("expert")` now returns a slim overview (~80 lines) instead of the full 850-line document. Use `expert:<section>` (e.g. `expert:sql`, `expert:aggregates`) to fetch individual sections, or `expert:all` for the full document.
- Character recipes: `sk_seq` (generate_series workaround), `sk_hex_digits`, `sk_chr`, `sk_alpha`
- `web_url` field in `super_help` responses linking to online documentation at chrismo.github.io/superkit
- GitHub Action to auto-sync docs to superkit repo for GitHub Pages deployment

## [1.1.0] - 2026-02-15 (targets SuperDB v0.1.0)

### Added
- Smart error hint when `files` param is confused with SQL FROM clause file resolution — suggests using absolute paths in FROM
- Migration hint for `+` string concatenation removal — recommends f-string interpolation, `||`, or `concat()`
- Migration docs for string concat with `+` removed (PR 6486) and dynamic `from` requiring f-strings (PR 6450)
- `super_grok_patterns` tool — search/filter 89 grok patterns by name or regex content
- `super_recipes` tool — search/list 16 SuperDB recipe functions with skdoc metadata (signatures, descriptions, examples)
- Tutorial support in `super_help` — `tutorials` topic lists all, `tutorial:<name>` reads specific tutorials
- 8 tutorials imported from superkit: grok, subqueries, unnest, joins, sup_to_bash, super_db_update, moar_subqueries, chess-tiebreaks
- 5 recipe files imported from superkit: array, format, integer, records, string
- MCP resources for tutorials (`superdb://tutorials/{name}`), recipes (`superdb://recipes/{name}`), and grok patterns (`superdb://docs/grok-patterns`)
- `version_note` field in content tool responses when runtime version differs from content target (v0.1.0)
- `scheme` field in `VersionInfo` — classifies versions as `ymmdd`, `semver`, `sha`, or `unknown`
- `super_query` error responses suggest `super_docs` for function/keyword lookup when LSP is available

### Fixed
- Version comparison: YMMDD pre-release versions (e.g., 0.51231) are now correctly treated as older than semver releases (e.g., 0.1.0) — previously string comparison made them appear newer
- Version mismatch warning for YMMDD runtimes now explains the pre-release scheme instead of just saying "older"

### Changed
- Removed `super_validate` tool; migration hints now appear in `super_query` error responses
- `super_query` errors include a `suggestions` field with zq→SuperDB migration hints when applicable
- Clarified `files` parameter description to distinguish pipeline input from SQL FROM clause usage
- Moved dynamic `from` docs out of Lake-specific section — f-strings are general-purpose
- `super_help` topic parameter is no longer restricted to an enum — now accepts tutorial names

## [1.0.0] - 2026-02-14 (targets SuperDB v0.1.0)

### Changed
- Switched to decoupled semver (independent from SuperDB version)
- Bumped to 1.0.0 to supersede old pseudo-version scheme (0.51231.x)
- Excluded test files from published build
- Added publishing workflow docs to CLAUDE.md

## [0.1.0] - 2026-01-31 (targets SuperDB v0.1.0)

### Changed
- Version aligned with official SuperDB v0.1.0 release
- Synced docs from superkit
- Updated README to reflect official release status
- Fixed `super_validate` using wrong flag case (`-C` → `-c`)

## [0.51231.1] - 2025-01-05 (targets SuperDB 0.51231 pre-release)

### Fixed
- Added missing tools to README (super_info, super_help, super_test_compat,
  super_complete, super_docs)

## [0.51231.0] - 2025-01-05 (targets SuperDB 0.51231 pre-release)

### Added
- Initial npm release
- Query tools: `super_query`, `super_validate`, `super_schema`
- Database (Lake) tools: `super_db_list`, `super_db_query`, `super_db_load`,
  `super_db_create_pool`
- Info tools: `super_info`, `super_help`, `super_test_compat`
- LSP tools: `super_complete`, `super_docs`
- Bundled documentation for SuperDB 0.51231
- Migration hints for zq→SuperDB syntax changes in `super_validate`
