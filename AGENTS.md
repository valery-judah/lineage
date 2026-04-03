# Agent Contract

Lineage is a VS Code extension for Git blame, history, a commit graph, a merge tool, and a diff that compares code by its structure. The working name is Lineage; the folder is named `gitlens`, but GitLens is another product's trademark and must not appear in the extension's name, IDs, or Marketplace listing.

## Canonical sources

- `README.md` - the Marketplace page: features in short, requirements, settings
- `docs/README.md` - docs index
- `docs/user-guide.md` - how each feature works, in full
- `docs/architecture.md` - tech stack, how the parts connect, project layout
- `docs/ui-conventions.md` - how the UI shows hashes, branches, people, dates, paths, and messages, and the helpers and shared parts that do it
- `docs/features.md` - the feature list and the work queue; mark items done there
- `docs/pycharm-review.md` - what was compared with PyCharm, and what was left different on purpose
- `docs/publishing.md` - packaging, installing locally, and publishing
- `CONTRIBUTING.md` - setup, commands, preview, test repos
- `agent-docs/` - conventions shared across projects, when present. Git ignores it, so search it by path, such as `rg <pattern> agent-docs/`.

## Commands

- Use pnpm through the scripts in `package.json`. If `pnpm` isn't on the PATH, run `npx -y pnpm@12.25.1 run -s <script>`.
- Don't run `npm install` or `yarn`; the lockfile is `pnpm-lock.yaml`.
- Format with `pnpm run format` (Biome) before checking.

## Validation

- Code change: `pnpm run lint`, `pnpm run typecheck`, `pnpm test`, and `pnpm run build`.
- Webview change: also check it in the preview (`pnpm run preview`, port 5180) and in a VS Code window started with `code --new-window --disable-extensions --extensionDevelopmentPath=<this folder> <test repo>`. Webview code loads when a panel opens, so restart that window after rebuilding.
- Docs-only change: check the links you changed.
- Packaging change: `pnpm run package`, then `npx vsce ls --no-dependencies` to see what goes into the `.vsix`.
- Dockerfile or workflow change: `docker build --output type=local,dest=<folder> .`, which runs the same build as CI.

## Test repos

- `pnpm run test-repos` builds them in `test/repos/`. Restore any test repo you change, or rebuild it.
- Don't add `lineage.*` entries to the user's VS Code settings while testing; use the test repos' workspace settings or the preview.

## Docs

- When a feature changes, update `docs/user-guide.md`, the README if the feature is listed there, and the Unreleased section of `CHANGELOG.md`.
- Write plain, short sentences.
- New UI text and screens follow `docs/ui-conventions.md`. `test/unit/text/typography.test.ts` fails on straight apostrophes and "..." in UI strings.
- The README is the Marketplace page. vsce turns its relative links into links to the repository, so they need `repository` in `package.json`. Images in it can't be SVG.

## Commits

- Use Conventional Commits. When `agent-docs` is present, follow `agent-docs/conventions/commit-message-conventions.md`.
- Commit only when asked.
