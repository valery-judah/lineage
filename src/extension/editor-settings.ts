// The settings in Lineage Settings…, in the editor title's Lineage menu (the gear): the ones that
// change what a file's editor shows. Each is a checkbox. A setting with a choice of two values is
// checked for one value and clear for the other. No VS Code imports, so it can be tested on its
// own.

export interface EditorSetting {
  /** Full setting name, such as "lineage.blame.currentLine.enabled". */
  setting: string;
  label: string;
  detail: string;
  /** The setting's value when the box is checked. */
  checked: boolean | string;
  /** The setting's value when the box is clear. */
  cleared: boolean | string;
}

export interface EditorSettingGroup {
  label: string;
  settings: readonly EditorSetting[];
}

function onOff(setting: string, label: string, detail: string): EditorSetting {
  return { setting, label, detail, checked: true, cleared: false };
}

export const EDITOR_SETTING_GROUPS: readonly EditorSettingGroup[] = [
  {
    label: 'Blame',
    settings: [
      onOff(
        'lineage.blame.currentLine.enabled',
        'Current line blame',
        'Who last changed the line with the cursor, at the end of the line',
      ),
      onOff('lineage.blame.statusBar.enabled', 'Status bar blame', 'The same, in the status bar'),
      onOff(
        'lineage.blame.hover.enabled',
        'Blame hover',
        'The commit’s details when hovering the line blame or the status bar',
      ),
      onOff(
        'lineage.codeLens.authors.enabled',
        'Authors above functions',
        'Who wrote most of each function and class, above it',
      ),
      onOff(
        'lineage.blame.useIgnoreRevsFile',
        'Skip commits in .git-blame-ignore-revs',
        'Show the commit before the bulk changes that file lists, such as reformatting',
      ),
    ],
  },
  {
    label: 'File blame',
    settings: [
      {
        setting: 'lineage.blame.gutter.style',
        label: 'Initials only',
        detail:
          'Just the author’s initials, three characters wide. When off, the author and the date',
        checked: 'compact',
        cleared: 'full',
      },
      onOff(
        'lineage.blame.gutter.ageColors',
        'Age colors',
        'A colored bar by each line’s age: orange for today, dim blue for old lines',
      ),
      onOff(
        'lineage.blame.gutter.openCommitOnClick',
        'Open the commit on click',
        'Clicking a file blame label opens that commit’s page',
      ),
    ],
  },
  {
    label: 'Editor title buttons',
    settings: [
      onOff(
        'lineage.blame.gutter.showButton',
        'File blame button',
        'Show file blame as a person button next to the gear too',
      ),
      onOff(
        'lineage.revisions.showButton',
        'Previous revision button',
        'Show Open Previous Revision as a ← button next to the gear too',
      ),
    ],
  },
  {
    label: 'Dates',
    settings: [
      {
        setting: 'lineage.dates.source',
        label: 'Commit dates',
        detail: 'When each commit was made. When off, when the change was written',
        checked: 'committed',
        cleared: 'authored',
      },
    ],
  },
];

/** Whether the box for this setting is checked, given the setting's value. */
export function isChecked(entry: EditorSetting, value: unknown): boolean {
  return value === entry.checked;
}
