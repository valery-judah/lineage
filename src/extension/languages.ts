// VS Code's language for a file path, without opening the file. Opening a document for every
// file of a large commit is slow, and language extensions may start analyzing each one.
import * as path from 'node:path';
import * as vscode from 'vscode';

interface LanguageIndex {
  byExtension: Map<string, string>;
  byFilename: Map<string, string>;
}

let index: LanguageIndex | undefined;

/** File extensions and file names from the languages that installed extensions contribute. */
function buildIndex(): LanguageIndex {
  const byExtension = new Map<string, string>();
  const byFilename = new Map<string, string>();
  for (const extension of vscode.extensions.all) {
    const languages: unknown = extension.packageJSON?.contributes?.languages;
    if (!Array.isArray(languages)) continue;
    for (const language of languages) {
      const id: unknown = language?.id;
      if (typeof id !== 'string') continue;
      for (const ext of asStrings(language.extensions)) byExtension.set(ext.toLowerCase(), id);
      for (const name of asStrings(language.filenames)) byFilename.set(name.toLowerCase(), id);
    }
  }
  return { byExtension, byFilename };
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

/** Forgets the index when extensions are installed or removed. */
export function watchLanguages(): vscode.Disposable {
  return vscode.extensions.onDidChange(() => {
    index = undefined;
  });
}

/**
 * The language ID for a file (path relative to the repository, with forward slashes): from the
 * `files.associations` setting, then from the file name, then from the longest matching file
 * extension (".d.ts" before ".ts"). "plaintext" when nothing matches.
 */
export function languageIdForPath(filePath: string): string {
  const name = path.posix.basename(filePath);
  const associations = vscode.workspace
    .getConfiguration('files')
    .get<Record<string, string>>('associations', {});
  for (const [pattern, id] of Object.entries(associations)) {
    if (globToRegExp(pattern).test(pattern.includes('/') ? filePath : name)) return id;
  }

  index ??= buildIndex();
  const lower = name.toLowerCase();
  const byName = index.byFilename.get(lower);
  if (byName) return byName;
  for (let dot = lower.indexOf('.'); dot >= 0; dot = lower.indexOf('.', dot + 1)) {
    const id = index.byExtension.get(lower.slice(dot));
    if (id) return id;
  }
  return 'plaintext';
}

/** A simple glob, such as "*.foo" or "docs/**", as a regular expression. */
export function globToRegExp(glob: string): RegExp {
  let source = '';
  for (let i = 0; i < glob.length; i++) {
    const char = glob.charAt(i);
    if (glob.startsWith('**/', i)) {
      source += '(?:.*/)?';
      i += 2;
    } else if (glob.startsWith('**', i)) {
      source += '.*';
      i += 1;
    } else if (char === '*') {
      source += '[^/]*';
    } else if (char === '?') {
      source += '[^/]';
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${source}$`, 'i');
}
