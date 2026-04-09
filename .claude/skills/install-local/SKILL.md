---
name: install-local
description: Build a production .vsix from this checkout and install it into the user's VS Code, so they can reload VS Code and try the current code. Use when the user asks to build and install the extension locally, or to put this version into their VS Code.
---

# Build and install Lineage into VS Code

1. Run the build and install. If `pnpm` isn't on the PATH, use `npx -y pnpm@12.25.1 run -s install-local`.

   ```bash
   pnpm run -s install-local
   ```

   It runs `vsce package`, which runs `build:prod`, writes `lineage-<version>.vsix` in the repository folder, and installs it with `code --install-extension --force`. It builds the files as they are now, uncommitted changes included. If the user names another editor, set `CODE_CLI` (such as `CODE_CLI=code-insiders` or `CODE_CLI=cursor`).

2. If the user's arguments include `check`, run `pnpm run lint`, `pnpm run typecheck`, and `pnpm test` first, and stop if one fails.

3. Tell the user, in one or two lines: the version and build that the script printed (such as `v0.7.0-2-g61d0993`: 2 commits after the v0.7.0 tag, at commit 61d0993; `-dirty` means uncommitted changes went in), what the uncommitted changes touch if there are any (`git status --short`), and that they need to run **Developer: Reload Window** in open VS Code windows. Don't reload VS Code for them.

If the build or install fails, show the error lines and stop. Don't uninstall the extension.
