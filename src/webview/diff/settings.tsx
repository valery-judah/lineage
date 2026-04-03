// The diff viewer's settings and the toolbar that changes them. The extension keeps them in
// lineage.diff.* so every diff uses the same ones.
import { useCallback, useEffect, useState } from 'react';
import type { DiffSettingsChange, DiffViewSettings } from '../../protocol/messages';
import { MenuCheck, MenuRadio, MenuTitle, PopupMenu } from '../shared/PopupMenu';
import { Icon, IconButton, ToolGroup } from '../shared/toolbar';
import { onMessage, postMessage } from '../shared/vscode-api';

/** Used until the extension sends the user's settings (the defaults in package.json). */
export const DEFAULT_DIFF_SETTINGS: DiffViewSettings = {
  layout: 'sideBySide',
  collapseUnchanged: true,
  contextLines: 3,
  showFormatting: false,
  ignoreWhitespace: 'none',
  ignoreBlankLines: false,
  ignoreCase: false,
  ignoreLineEndings: true,
  continueToNextFile: true,
  alignChanges: false,
  wordWrap: 'inherit',
  // VS Code's defaults.
  editorWordWrap: { on: false, languages: { markdown: true } },
  showOutline: true,
};

/** The current settings, and a function that changes them (here at once, and in VS Code). */
export function useDiffSettings(): [DiffViewSettings, (changes: DiffSettingsChange) => void] {
  const [settings, setSettings] = useState(DEFAULT_DIFF_SETTINGS);
  useEffect(
    () =>
      onMessage((message) => {
        if (message.type === 'settings') setSettings(message.settings);
      }),
    [],
  );
  const change = useCallback((changes: DiffSettingsChange) => {
    setSettings((previous) => ({ ...previous, ...changes }));
    postMessage({ type: 'changeSettings', settings: changes });
  }, []);
  return [settings, change];
}

/** True for the key that switches between side by side and inline: Alt+I. */
export function isLayoutKey(event: KeyboardEvent): boolean {
  // The code, not the key: on macOS, Option+I types a character.
  return event.code === 'KeyI' && event.altKey && !event.ctrlKey && !event.metaKey;
}

/** True for the key that turns word wrap on and off: Alt+Z, as in VS Code. */
export function isWrapKey(event: KeyboardEvent): boolean {
  return event.code === 'KeyZ' && event.altKey && !event.ctrlKey && !event.metaKey;
}

/** For Alt+Z: wrap if the lines on screen don't wrap, and stop if they do. */
export function otherWrap(wraps: boolean): DiffSettingsChange {
  return { wordWrap: wraps ? 'off' : 'on' };
}

export function otherLayout(settings: DiffViewSettings): DiffViewSettings['layout'] {
  return settings.layout === 'inline' ? 'sideBySide' : 'inline';
}

interface ControlProps {
  settings: DiffViewSettings;
  onChange: (changes: DiffSettingsChange) => void;
}

/** Side by side or inline, at the right of the toolbar (Alt+I switches). */
export function LayoutToggle({ settings, onChange }: ControlProps) {
  return (
    <ToolGroup>
      <IconButton
        icon="split-horizontal"
        title="Side by side (Alt+I switches)"
        pressed={settings.layout === 'sideBySide'}
        onClick={() => onChange({ layout: 'sideBySide' })}
      />
      <IconButton
        icon="window"
        title="Inline (Alt+I switches)"
        pressed={settings.layout === 'inline'}
        onClick={() => onChange({ layout: 'inline' })}
      />
    </ToolGroup>
  );
}

/** Hides unchanged code, as PyCharm's "Collapse unchanged fragments" does. */
export function CollapseToggle({ settings, onChange }: ControlProps) {
  return (
    <IconButton
      icon="fold"
      title={`Collapse unchanged code, keeping ${settings.contextLines} lines around each change`}
      pressed={settings.collapseUnchanged}
      onClick={() => onChange({ collapseUnchanged: !settings.collapseUnchanged })}
    />
  );
}

const WHITESPACE_CHOICES: {
  value: DiffViewSettings['ignoreWhitespace'];
  label: string;
  title: string;
}[] = [
  { value: 'none', label: 'Compare whitespace', title: 'Changes in spaces and tabs count' },
  {
    value: 'trailing',
    label: 'Trim whitespace at line ends',
    title: 'Spaces and tabs at the end of a line don’t count',
  },
  {
    value: 'all',
    label: 'Ignore all whitespace',
    title: 'No changes in spaces and tabs count, such as indentation or a+b → a + b',
  },
];

const WRAP_CHOICES: { value: DiffViewSettings['wordWrap']; label: string; title: string }[] = [
  { value: 'off', label: 'Off', title: 'Long lines go past the edge of the pane (Alt+Z switches)' },
  { value: 'on', label: 'On', title: 'Wrap long lines to the width of the pane (Alt+Z switches)' },
  {
    value: 'inherit',
    label: 'Same as the editor',
    title:
      'Follow VS Code’s diffEditor.wordWrap, then editor.wordWrap, including their settings for one language: VS Code wraps Markdown files',
  },
];

/**
 * The gear menu: what the comparison ignores, and what the viewer shows. `wraps` says whether
 * lines wrap in the diff shown (on a page, the file at the top).
 */
export function DiffSettingsMenu({ settings, onChange, wraps }: ControlProps & { wraps: boolean }) {
  return (
    <PopupMenu
      label={<Icon name="settings-gear" />}
      title="Diff settings: what to ignore and what to show"
      className="tool-button"
    >
      <MenuTitle>Ignore Differences</MenuTitle>
      {WHITESPACE_CHOICES.map((choice) => (
        <MenuRadio
          key={choice.value}
          name="whitespace"
          label={choice.label}
          title={choice.title}
          checked={settings.ignoreWhitespace === choice.value}
          onSelect={() => onChange({ ignoreWhitespace: choice.value })}
        />
      ))}
      <MenuCheck
        label="Ignore blank lines"
        title="Blank lines added or removed don’t count"
        checked={settings.ignoreBlankLines}
        onChange={(checked) => onChange({ ignoreBlankLines: checked })}
      />
      <MenuCheck
        label="Ignore case"
        title="Uppercase and lowercase letters compare equal"
        checked={settings.ignoreCase}
        onChange={(checked) => onChange({ ignoreCase: checked })}
      />
      <MenuCheck
        label="Ignore line endings"
        title="Changes between LF and CRLF, or a missing final newline, don’t count"
        checked={settings.ignoreLineEndings}
        onChange={(checked) => onChange({ ignoreLineEndings: checked })}
      />
      <MenuTitle>Show</MenuTitle>
      <MenuCheck
        label="Formatting changes"
        title="Highlight changes that don’t affect the code: quote style, trailing commas, optional semicolons, the order of imports"
        checked={settings.showFormatting}
        onChange={(checked) => onChange({ showFormatting: checked })}
      />
      <MenuCheck
        label="Align changes"
        title={
          wraps
            ? 'Off while lines wrap: wrapped lines would put the two sides out of step'
            : 'Pad the two sides with blank lines so changed blocks sit side by side, instead of joining them with shapes'
        }
        checked={settings.alignChanges && !wraps}
        disabled={wraps}
        onChange={(checked) => onChange({ alignChanges: checked })}
      />
      <MenuTitle>Word Wrap</MenuTitle>
      {WRAP_CHOICES.map((choice) => (
        <MenuRadio
          key={choice.value}
          name="wordWrap"
          label={choice.label}
          title={choice.title}
          checked={settings.wordWrap === choice.value}
          onSelect={() => onChange({ wordWrap: choice.value })}
        />
      ))}
      <MenuTitle>Navigation</MenuTitle>
      <MenuCheck
        label="F7 goes on to the next file"
        title="In a diff opened from a list of files, F7 at the last change moves on to the next file"
        checked={settings.continueToNextFile}
        onChange={(checked) => onChange({ continueToNextFile: checked })}
      />
    </PopupMenu>
  );
}
