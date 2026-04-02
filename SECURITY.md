# Security Policy

## Supported versions

Security fixes go into the latest release. Older versions don't get fixes.

## Reporting a vulnerability

Don't open a public issue or post exploit details in public. Use the repository host's private vulnerability reporting when it's available. Otherwise, contact the maintainer through a private channel before sending details.

Include:

- What the problem is and what an attacker could do with it
- Steps to reproduce it, such as a repository or commit message that triggers it
- The Lineage and VS Code versions you used
- Any workaround you know of

## What Lineage does with your data

Lineage runs `git` on your computer and reads your repositories. It sends nothing over the network, runs no `git fetch`, `pull`, or `push`, and collects no usage data. Links to remote services open in your browser only when you click them.

Commit messages, file contents, and branch names come from repositories that other people write, so Lineage treats them as untrusted text:

- The webviews show them as text, never as HTML, and run under a content security policy that allows only the extension's own scripts.
- Hovers and tooltips escape them, and their links can run only Lineage's own commands.
