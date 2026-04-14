// Switches that turn Lineage's features on and off, and a picker for all of them. Menus, views,
// and the Command Palette follow the switches through `config.lineage.*` conditions in
// package.json; the code checks them where it shows something itself. Also the checklist of the
// settings for what the editor shows, in the editor title's Lineage menu (the gear).
import * as vscode from 'vscode';
import { EDITOR_SETTING_GROUPS, type EditorSetting, isChecked } from './editor-settings';

export interface FeatureSwitch {
  /** Full setting name, such as "lineage.remotes.enabled". */
  setting: string;
  label: string;
  detail: string;
}

export const FEATURE_SWITCHES: readonly FeatureSwitch[] = [
  {
    setting: 'lineage.blame.currentLine.enabled',
    label: 'Current line blame',
    detail: 'Who last changed the line with the cursor, at the end of the line',
  },
  {
    setting: 'lineage.blame.statusBar.enabled',
    label: 'Status bar blame',
    detail: 'The same, in the status bar',
  },
  {
    setting: 'lineage.blame.hover.enabled',
    label: 'Blame hover',
    detail: 'The commit’s details when hovering the line blame or the status bar',
  },
  {
    setting: 'lineage.blame.gutter.enabled',
    label: 'File blame',
    detail: 'Who changed every line, from the gear menu in the editor title',
  },
  {
    setting: 'lineage.codeLens.authors.enabled',
    label: 'Authors above functions',
    detail: 'Who wrote most of each function and class, above it (CodeLens)',
  },
  {
    setting: 'lineage.revisions.enabled',
    label: 'Revisions',
    detail: 'Open Previous Revision in the gear menu, and ← and → to step through a file’s history',
  },
  {
    setting: 'lineage.views.changes.enabled',
    label: 'Changes view',
    detail:
      'Staged and unstaged files in the Lineage sidebar, to open their diffs, stage them, and discard changes',
  },
  {
    setting: 'lineage.views.commits.enabled',
    label: 'Commits view',
    detail: 'The commits of the current branch, or of a worktree you click, in the Lineage sidebar',
  },
  {
    setting: 'lineage.views.branches.enabled',
    label: 'Branches view',
    detail:
      'The local branches in the Lineage sidebar, to check out, merge, compare, and delete them',
  },
  {
    setting: 'lineage.views.worktrees.enabled',
    label: 'Worktrees view',
    detail:
      'The worktrees in the Lineage sidebar, with their changes and the windows that have them open',
  },
  {
    setting: 'lineage.views.stashes.enabled',
    label: 'Stashes view',
    detail: 'The repository’s stashes in the Lineage sidebar, to see, apply, pop, and drop them',
  },
  {
    setting: 'lineage.views.fileHistory.enabled',
    label: 'File History view',
    detail: 'The commits that changed the active file, in the Lineage sidebar',
  },
  {
    setting: 'lineage.views.lineHistory.enabled',
    label: 'Line History view',
    detail: 'The commits that changed the selected lines, in the Lineage sidebar',
  },
  {
    setting: 'lineage.views.functionHistory.enabled',
    label: 'Function History view',
    detail: 'The commits that changed the function at the cursor, in the Lineage sidebar',
  },
  {
    setting: 'lineage.remotes.enabled',
    label: 'Remote links',
    detail: 'Open or copy links to GitHub, GitLab, Bitbucket, Azure DevOps, and Gitea',
  },
  {
    setting: 'lineage.autolinks.enabled',
    label: 'Issue links',
    detail: 'Issue IDs in commit messages, such as #123 or PROJ-45, as links',
  },
  {
    setting: 'lineage.staging.enabled',
    label: 'Staging diffs',
    detail:
      'Open Unstaged / Staged Changes, to stage, unstage, and discard lines; also the Changes view and the commit commands',
  },
  {
    setting: 'lineage.commitBox.enabled',
    label: 'Commit box',
    detail: 'The message box and the commit button at the top of the Changes view',
  },
  {
    setting: 'lineage.graph.enabled',
    label: 'Commit graph',
    detail: 'Every branch’s commits with the lines between them, in the panel',
  },
  {
    setting: 'lineage.fileHistoryChart.enabled',
    label: 'File History Chart',
    detail: 'The active file’s commits on a time axis, by author, in the panel',
  },
  {
    setting: 'lineage.merge.enabled',
    label: 'Merge tool',
    detail: 'The conflicts page and the three-pane merge tool for conflicted files',
  },
];

/** True when the feature behind this setting is on. */
export function isOn(setting: string): boolean {
  return vscode.workspace.getConfiguration().get<boolean>(setting, true);
}

/**
 * Changes a setting where it takes effect: in the workspace settings when the workspace sets
 * it, otherwise in the user settings. A user setting changed back to its default is removed, so
 * settings.json only lists what differs.
 */
export async function updateSetting(setting: string, value: unknown): Promise<void> {
  const config = vscode.workspace.getConfiguration();
  const inspected = config.inspect(setting);
  if (inspected?.workspaceValue !== undefined) {
    await config.update(setting, value, vscode.ConfigurationTarget.Workspace);
    return;
  }
  const isDefault = inspected?.defaultValue === value;
  await config.update(setting, isDefault ? undefined : value, vscode.ConfigurationTarget.Global);
}

/** A checklist of the switches; the picked features are on, the others off. */
export async function chooseFeatures(): Promise<void> {
  const items = FEATURE_SWITCHES.map((feature) => ({
    label: feature.label,
    detail: feature.detail,
    description: feature.setting,
    picked: isOn(feature.setting),
    feature,
  }));
  const picked = await vscode.window.showQuickPick(items, {
    title: 'Lineage Features',
    placeHolder: 'Checked features are on; press Enter to apply',
    canPickMany: true,
    matchOnDetail: true,
  });
  if (!picked) return;
  const on = new Set(picked.map((item) => item.feature.setting));
  for (const { setting } of FEATURE_SWITCHES) {
    if (isOn(setting) !== on.has(setting)) await updateSetting(setting, on.has(setting));
  }
}

type EditorSettingItem = vscode.QuickPickItem & { entry?: EditorSetting };

/**
 * Lineage Settings, in the editor title's Lineage menu (the gear): a checklist of the settings
 * that change what the editor shows. Its buttons open all of Lineage's settings in the Settings
 * editor, and the features checklist. Both keep the boxes changed before them.
 */
export async function showEditorSettings(extensionId: string): Promise<void> {
  const config = vscode.workspace.getConfiguration();
  const items: EditorSettingItem[] = EDITOR_SETTING_GROUPS.flatMap((group) => [
    { label: group.label, kind: vscode.QuickPickItemKind.Separator },
    ...group.settings.map((entry) => ({
      label: entry.label,
      detail: entry.detail,
      description: entry.setting,
      entry,
    })),
  ]);
  const allSettings: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon('settings-gear'),
    tooltip: 'Open All Lineage Settings',
  };
  const features: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon('checklist'),
    tooltip: 'Turn Features On or Off…',
  };

  const picker = vscode.window.createQuickPick<EditorSettingItem>();
  picker.title = 'Lineage Settings';
  picker.placeholder = 'Checked settings are on; press Enter to apply';
  picker.canSelectMany = true;
  picker.matchOnDetail = true;
  picker.items = items;
  picker.selectedItems = items.filter(
    ({ entry }) => entry && isChecked(entry, config.get(entry.setting)),
  );
  picker.buttons = [allSettings, features];
  const choice = await new Promise<'apply' | 'allSettings' | 'features' | undefined>((resolve) => {
    picker.onDidAccept(() => resolve('apply'));
    picker.onDidTriggerButton((button) =>
      resolve(button === allSettings ? 'allSettings' : 'features'),
    );
    picker.onDidHide(() => resolve(undefined));
    picker.show();
  });
  const checked = new Set(picker.selectedItems.map((item) => item.entry));
  picker.dispose();
  if (!choice) return;

  for (const entry of EDITOR_SETTING_GROUPS.flatMap((group) => group.settings)) {
    const want = checked.has(entry);
    if (isChecked(entry, config.get(entry.setting)) === want) continue;
    await updateSetting(entry.setting, want ? entry.checked : entry.cleared);
  }
  if (choice === 'allSettings') {
    await vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${extensionId}`);
  } else if (choice === 'features') {
    await chooseFeatures();
  }
}
