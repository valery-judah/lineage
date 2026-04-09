# Packaging and publishing

Lineage is published as one `.vsix` file that works on every platform: the code is bundled, and the tree-sitter grammars are WebAssembly. The same file goes to the VS Code Marketplace and to Open VSX, which serves Cursor, Windsurf, and VSCodium.

## Before the first release

These are open, and each one blocks publishing:

| Item       | Now                                             | What to do                                                                                                                                                                                                                                                                                                                                          |
| ---------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name       | `Lineage (working name)`                        | Pick the name and set `displayName`. "GitLens" is another company's trademark, so it can't be part of it. The Marketplace has no extension named "Lineage"; "Git Lineage" and "Code Lineage" are Git history tools with close names. If the ID changes too, update `name`, the `lineage.*` IDs, and the ID in `test/integration/extension.test.ts`. |
| Publisher  | `lineage-dev` (not registered)                  | Create a publisher at https://marketplace.visualstudio.com/manage and put its ID in `publisher`. The extension's ID is `<publisher>.<name>`; update it in `test/integration/extension.test.ts`.                                                                                                                                                     |
| Repository | https://github.com/valery-judah/lineage, public | Turn on private vulnerability reporting (Settings → Security), which `SECURITY.md` asks people to use.                                                                                                                                                                                                                                              |
| `private`  | `true`                                          | Remove it. It only keeps the package off npm, but it reads as "not for release".                                                                                                                                                                                                                                                                    |

## Each release

1. Set `version` in `package.json`. Use SemVer; while the version starts with `0.`, a new minor version can change settings and behavior.
2. In `CHANGELOG.md`, give the Unreleased section the version and date, such as `## 0.2.0 (2026-12-20)`. The GitHub release notes come from this section.
3. Run the checks:

   ```bash
   pnpm run lint && pnpm run typecheck && pnpm test && pnpm run test:integration
   ```

4. Commit, tag the commit `v<version>`, and push both:

   ```bash
   git tag v0.2.0
   ```

   ```bash
   git push origin main v0.2.0
   ```

5. The tag starts the **Release** workflow. It checks that the tag matches `package.json`, runs CI, and publishes a GitHub release with the `.vsix`, an archive of the test repos (`lineage-test-repos-<version>.tar.gz`, see [CONTRIBUTING](../CONTRIBUTING.md#test-repos)), and the changelog section. While `package.json` has `"preview": true`, the release is marked as a prerelease. Follow it under the repository's **Actions** tab.
6. Download the `.vsix` from the release, install it in VS Code, and try it on a real repository (see below).
7. Publish that file to both registries (see below).

## Building a package

```bash
pnpm run package
```

This runs `vscode:prepublish` (`build:prod`): it empties `dist/`, builds minified code without source maps, writes the licenses of the bundled npm packages to `dist/ThirdPartyNotices.txt`, and writes `lineage-<version>.vsix`. `.vscodeignore` keeps everything but `dist/`, `media/`, the README, the changelog, and the license out of the package. To see what goes in:

```bash
npx vsce ls --no-dependencies
```

CI builds the package in Docker, from the `Dockerfile`. The same build works on any computer with Docker, without Node.js or pnpm. It runs every check, then writes `lineage-<version>.vsix` into the current folder:

```bash
docker build --output type=local,dest=. .
```

## Installing a build locally

To build the current checkout and install it in one step:

```bash
pnpm run install-local
```

It runs `pnpm run package` and then `code --install-extension` on the new `.vsix`. Uncommitted changes go into the build. Set `CODE_CLI` to install into another editor, such as `CODE_CLI=cursor`. In Claude Code, `/install-local` does the same; `/install-local check` runs lint, the type check, and the unit tests first.

To install a `.vsix` you already have, such as one from a GitHub release:

```bash
code --install-extension lineage-0.1.0.vsix --force
```

Then run **Developer: Reload Window** in open windows. `--force` replaces an installed copy with the same version. To remove it:

```bash
code --uninstall-extension lineage-dev.lineage
```

## Publishing to the VS Code Marketplace

Sign in once with a personal access token from Azure DevOps (organization **All accessible organizations**, scope **Marketplace → Manage**). `vsce login` asks for the token and keeps it:

```bash
npx vsce login <publisher>
```

Then publish the file you tested:

```bash
pnpm run publish:marketplace lineage-0.1.0.vsix
```

Instead of `vsce login`, the token can be in the `VSCE_PAT` environment variable, or `--azure-credential` signs in with Microsoft Entra ID through your Azure CLI sign-in. Add `--pre-release` to publish to the pre-release channel; the Marketplace offers it to users who choose pre-release versions.

## Publishing to Open VSX

Once: sign in at https://open-vsx.org with GitHub, sign the publisher agreement, create an access token in your settings, and create the namespace:

```bash
npx ovsx create-namespace <publisher> -p <token>
```

Then:

```bash
OVSX_PAT=<token> pnpm run publish:openvsx lineage-0.1.0.vsix
```

`package.json` requires VS Code 1.107 or later (`engines.vscode`). Editors built on an older VS Code, such as some Cursor or VSCodium versions, won't install it.
