# Contributing to stockpot

Thank you for helping. This guide covers setting up the repository, the checks a change must
pass, and how branches, commits and pull requests are written and reviewed. The rules for the code
itself are in the [engineering principles](docs/principles.md), the
[architecture](docs/architecture.md) and the [guidelines](docs/guidelines/README.md).

## Setup

Use the Bun version pinned in `packageManager` in the root [package.json](package.json). From the
repository root:

```sh
bun install       # every workspace, plus the Git hooks
bun run dev       # the app at http://localhost:4321
bun run build     # a production build
bun run start     # serve the production build
```

The repository is a Bun workspace with one lockfile, `bun.lock`, at the root:

- `packages/app` (`@stockpot/app`): the Astro server with Svelte components and Tailwind;
- `packages/ui` (`@stockpot/ui`): shared UI primitives and theme tokens, exported as source with
  no build step (see its [README](packages/ui/README.md));
- `packages/website` (`@stockpot/website`): the static documentation site, built from `docs/`;
- `tools` (`@stockpot/tools`): lint settings and repository checks.

## Before you open a pull request

Run the full check list from the repository root, in this order:

```sh
bun install --frozen-lockfile
bun run audit
bun run check
bun run test
bun run fmt:check
bun run lint
bun run check:license
bun run check:links
bun run check:skills
bun run check:migrations
bun run build
bun run -F @stockpot/website build
bun run e2e
```

- `audit` checks production dependencies for known high and critical vulnerabilities.
- `check` type-checks every workspace. Run it before `lint`: `astro check` generates the Astro
  types that the app's `tsconfig.json` includes.
- `test` runs the unit specs of every workspace. `e2e` builds the app and the UI kit book and runs
  their Playwright suites. Install Chromium before the first run with `bunx playwright install chromium`.
- `fmt:check` and `lint` fail on any formatting difference or lint diagnostic. `bun run fmt`
  formats everything; `bun run lint:fix` applies automatic lint fixes, so review its diff.
- `check:license` fails on a source file without its SPDX header, and `check:links` on a broken
  relative link or anchor in the Markdown files.
- `check:skills` validates the operator skills' format, guide links and shared safety instructions.
- `check:migrations` fails when your branch changed a database migration that is on `origin/main`,
  or added one that sorts before the last migration there; run `git fetch origin main` first. See the
  [migrations README](packages/app/src/server/db/migrations/README.md).
- After changing dependencies, also run `bun run notices -- --check`.

CI runs the same commands. `ci.yml` runs the whole list on every pull request and every push to
`main`, plus a gitleaks scan of the history; on `main` it also runs `bun run notices -- --check`.
It also builds the Docker image and runs `deploy/docker/smoke.sh` on amd64 and arm64, and
`Check, test and build` fails unless both runs pass. `notices.yml` regenerates the third-party
notices on pull requests that change dependencies. A pull request cannot be merged until the
`ci.yml` jobs pass ([Review](#review) lists the rest). Run the full list locally before you ask for
review: it is faster than waiting for CI to find the same failure.

For a user-facing change, also try the flow in a browser at phone and desktop widths, and say in
the pull request what you checked.

## Documentation site

Edit the Markdown in `docs/` and start the local dev server with `bun run -F @stockpot/website dev`.
`bun run -F @stockpot/website build` generates the site and checks the built links, Markdown
copies and page lists in `llms.txt` and `llms-full.txt`.

The [website workflow](.github/workflows/website.yml) deploys from `main` on GitHub Pages. For
the first deploy, the repository owner sets **Source** to **GitHub Actions** in **Settings → Pages**
and runs the **Documentation site** workflow manually from `main`.

## Git hooks

`bun install` installs [Lefthook](https://lefthook.dev) and the hooks defined in
[lefthook.yml](lefthook.yml):

- **pre-commit** formats the staged files with each workspace's Prettier config and stages the
  result, runs `bun run check:license` when source files are staged, regenerates and stages
  `THIRD_PARTY_NOTICES.md` when dependencies change, and scans the staged changes for secrets
  (with gitleaks when it is installed, otherwise with secretlint);
- **pre-push** runs `bun run check` and `bun run lint`.

The hooks are a fast subset of the check list above, not a replacement for it. To run one by
hand: `bunx --no-install lefthook run pre-commit`.

## Branches, commits and pull requests

Every change starts from an issue. Most issues are stories from the roadmap; their format is in
[the principles](docs/principles.md#story-format). If there is no issue for your change yet, open
one with the [issue forms](https://github.com/MrStnr21/stockpot/issues/new/choose) first.

Every title starts with an ID in brackets. A roadmap story uses its own, such as `[CAP-1]`.
Work outside the roadmap takes `[BUG-<n>]` for a bug fix or `[FEATURE-<n>]` for a new feature,
with running numbers: the first bug fix is `BUG-1`, the next `BUG-2`. A dependency update, by hand
or from Dependabot, takes `[DEPS]` without a number.

- **One story, one branch, one pull request.** Branch from `main` and name the branch after the
  story in lower case, such as `fnd-6-docs`.
- **Commit titles** follow `[ID] Imperative summary`. The body is one paragraph on why the change
  is needed, then a list of what changed, then a reference to the issue:

  ```text
  [CAP-1] Add the notes API

  Capture needs a single place that stores notes, so every entry point saves them the same way.

  - Add POST /api/notes with Valibot validation
  - Store the note and queue its research job

  Refs: #28
  ```

- **Pull request titles** are the story's title. Fill in the pull request template: **Problem**
  says why the change is needed, **Behaviour** what changes for a user or a contributor, **Issue**
  holds `Closes #n` so that merging closes the story, and **Checks run** ticks the checks you ran.
- Keep a pull request to its story. Unrelated fixes get their own issue.
- Pull requests are **squash-merged** once they meet the conditions under [Review](#review), so the
  branch's history can be as granular as is useful. The squashed commit's subject is
  `[ID] Summary (#<PR>)`, and its body has the commit shape above, ending with `Closes #<n>` instead
  of `Refs`.

## Review

Every change is reviewed against the [engineering principles](docs/principles.md) in their order
(performance, simplicity, modularity, readability) and against the story's acceptance criteria.
Expect questions about measurements for anything on a budgeted path.

Answer every review comment: fix what is valid, and explain what you decline. After each update,
rerun the checks the change affects. A pull request is merged only when an independent review has
covered its exact head commit, the three required `ci.yml` checks (`Check, test and build`,
`End-to-end tests` and `Secret scan / gitleaks`) are green on that commit, every review thread is
resolved, and every comment has an answer. A new push needs a new review. The `main` ruleset
enforces the three checks, the resolved threads and the squash merge; the independent review and the
answers are project rules that it does not check. Do not bypass the ruleset or the project rules.

## Releasing

For a prerelease, keep the notes under `## [Unreleased]`. For a stable release, move them into
`## [X.Y.Z] - YYYY-MM-DD` before merging the release preparation into `main`.

In the same pull request, set `version` in `packages/app/package.json` to the tag without its `v`,
including any prerelease suffix: `0.1.0-rc.1` for `v0.1.0-rc.1`. Then run `bun install` and commit
the updated `bun.lock`; `bun install --frozen-lockfile` does not report a stale version there. The
About section shows this version, and the release workflow refuses a tag that differs from it.

An annotated tag on `main` starts the release workflow. Use `vX.Y.Z` for stable releases or
`vX.Y.Z-rc.N` for a release candidate (`alpha.N` and `beta.N` are also supported).
Push one tag at a time. The workflow runs CI on the tagged commit, pushes the amd64 and arm64
images to GHCR by digest, and tests both images before publishing the version tag. It then creates
the GitHub release with the changelog notes and the index digest. The
[Docker guide](docs/install/docker.md#use-a-published-image) lists the tags and shows how to
install or update.

Pull requests that change release inputs run the planner, then build and smoke-test the image on
both architectures without pushing it. This dry run uses a placeholder version or the newest dated
changelog section, so it does not need the version bump. Publishing runs only on tag pushes.
GHCR starts the package as private.
After the first release is verified, the repository owner can make the package public so
operators can pull it anonymously.

## Guidelines

- [Runtime](docs/guidelines/runtime.md): Bun APIs over Node, imported from `bun`.
- [Code](docs/guidelines/code.md): naming, comments, license headers, lint suppressions and
  secrets.
- [Tests](docs/guidelines/tests.md): specs next to the code, factories, the test database and
  end-to-end tests.
- [Styling](docs/guidelines/styling.md): the design canvas first, Tailwind and theme tokens.
- [Components](docs/guidelines/components.md): Astro or Svelte, primitives from `@stockpot/ui`.
- [Architecture decision records](docs/adr/README.md): when a decision needs more than a row in
  the decisions table.

## License of contributions

stockpot is licensed under the GNU Affero General Public License, version 3 or any later version
(AGPL-3.0-or-later); see [LICENSE](LICENSE). By contributing, you agree that your contribution is
licensed the same way.
