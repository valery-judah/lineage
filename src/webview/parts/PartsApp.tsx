// Every shared part (src/webview/shared) in each of its states on one page, to check them in each
// theme. Only the preview opens it (pnpm run preview, then "Shared parts"); VS Code never does,
// so main.tsx loads it on its own.
import type { CSSProperties, ReactNode } from 'react';
import type { Version } from '../../protocol/messages';
import { Button, Link, LinkButton, SplitButton } from '../shared/buttons';
import { LineCounts, PathLabel, StatusLetter } from '../shared/files';
import { Notice } from '../shared/Notice';
import { Hash, Person, RefPill, VersionLabel, When } from '../shared/names';
import { StateMark, type StateMarkTone, StateTag } from '../shared/states';
import { IconButton } from '../shared/toolbar';

const SHA = '142711ea11308508b9497f4a48b1b9c5c52b5823';
const PARENT = 'b25af39d0c6a8f2e4b1d3c5a7e9f0b2d4c6e8a01';
const nothing = () => {};
const nothingObject = () => ({});

const page: CSSProperties = {
  maxWidth: 760,
  padding: 'var(--space-6) var(--space-7)',
  lineHeight: 1.5,
};
const row: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 'var(--space-4) var(--space-6)',
  alignItems: 'center',
};
const column: CSSProperties = { display: 'grid', gap: 'var(--space-3)' };
const fileRow: CSSProperties = { display: 'flex', gap: 'var(--space-4)', alignItems: 'baseline' };
const narrow: CSSProperties = {
  display: 'flex',
  width: 220,
  padding: 'var(--space-1) var(--space-3)',
  border: '1px dashed var(--diff-border)',
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ marginTop: 'var(--space-7)' }}>
      <h2 style={{ margin: '0 0 var(--space-4)', fontSize: 'var(--text-l)', fontWeight: 600 }}>
        {title}
      </h2>
      {children}
    </section>
  );
}

const VERSIONS: Version[] = [
  { kind: 'commit', sha: SHA, subject: 'Add docstrings', author: 'Alice Ng', ago: '4 days ago' },
  { kind: 'commit', sha: PARENT, subject: 'Handle empty input in truncate()' },
  { kind: 'commit', sha: SHA },
  { kind: 'branch', name: 'feature/search' },
  { kind: 'remote', name: 'origin/main' },
  { kind: 'tag', name: 'v1.1.0' },
  { kind: 'head' },
  { kind: 'head', branch: 'main' },
  { kind: 'head', sha: SHA },
  { kind: 'staged' },
  { kind: 'workingTree' },
  { kind: 'workingTree', unsaved: true },
  { kind: 'stash', name: 'stash@{0}' },
  { kind: 'parents' },
  { kind: 'none', reason: 'firstCommit' },
];

const MARKS: [string, StateMarkTone, string][] = [
  ['A', 'added', 'Added'],
  ['D', 'removed', 'Removed'],
  ['M', 'changed', 'Modified'],
  ['R', 'changed', 'Renamed'],
  ['⇅', 'moved', 'Moved'],
  ['●', 'staged', 'Staged'],
  ['◐', 'staged', 'Partly staged'],
];

const FILES: { status: string; path: string; previousPath?: string; counts?: [number, number] }[] =
  [
    { status: 'M', path: 'src/textkit/strings.py', counts: [12, 3] },
    { status: 'A', path: 'docs/usage.md', counts: [40, 0] },
    { status: 'D', path: 'notes/old.txt', counts: [0, 8] },
    {
      status: 'R',
      path: 'src/textkit/strings.py',
      previousPath: 'src/textkit/utils.py',
      counts: [2, 2],
    },
    { status: 'R', path: 'src/textkit/strings.py', previousPath: 'lib/utils.py', counts: [0, 0] },
    { status: 'C', path: 'src/textkit/copy.py', counts: [5, 0] },
    { status: 'T', path: 'bin/run', counts: [1, 1] },
    { status: 'U', path: 'notes.txt', counts: [3, 0] },
    { status: '!', path: 'src/textkit/pricing.py', counts: [7, 4] },
    { status: 'M', path: 'assets/logo.png' },
  ];

export function PartsApp() {
  return (
    <main style={page}>
      <h1 style={{ margin: 0, fontSize: 'var(--text-xl)', fontWeight: 600 }}>Shared parts</h1>
      <p className="muted">
        Each part in src/webview/shared in its states, to check them in each theme.
      </p>

      <Section title="Pills">
        <div style={row}>
          <RefPill kind="branch" name="main" current />
          <RefPill kind="branch" name="feature/search" />
          <RefPill kind="remote" name="origin/main" />
          <RefPill kind="tag" name="v1.1.0" />
          <RefPill kind="tag" name="v1.1.0" nameHidden />
          <RefPill kind="head" name="HEAD" />
          <RefPill kind="staged" name="Staged" />
          <RefPill kind="workingTree" name="Working Tree" />
          <RefPill kind="stash" name="stash@{0}" />
          <RefPill kind="worktree" name="history-worktree" />
        </div>
        <div style={{ ...row, marginTop: 'var(--space-4)' }}>
          <span style={narrow}>
            <RefPill kind="branch" name="feature/a-branch-name-longer-than-its-room" />
          </span>
          <span>
            Rebasing <RefPill kind="branch" name="feature/priority" /> onto{' '}
            <RefPill kind="branch" name="main" current />
          </span>
        </div>
      </Section>

      <Section title="States">
        <div style={column}>
          <div style={row}>
            {MARKS.map(([mark, tone, word]) => (
              <span key={word}>
                <StateMark mark={mark} tone={tone} title={word} />{' '}
                <span className="muted">{word}</span>
              </span>
            ))}
          </div>
          <div style={fileRow}>
            <StatusLetter status="M" />
            <PathLabel path="src/textkit/strings.py" />
            <StateMark mark="●" tone="staged" title="All 3 changed blocks are staged." />
            <LineCounts added={12} deleted={3} />
          </div>
          <div style={fileRow}>
            <StatusLetter status="M" />
            <PathLabel path="src/textkit/cache.py" />
            <StateMark mark="◐" tone="staged" title="2 of 5 changed blocks are staged." />
            <LineCounts added={7} deleted={4} />
          </div>
          <div style={row}>
            <StateTag title="Compared the code’s syntax trees.">Structure diff</StateTag>
            <StateTag title="Compared lines, then words.">Line diff</StateTag>
          </div>
        </div>
      </Section>

      <Section title="Versions">
        <div style={column}>
          {VERSIONS.map((version) => (
            <div key={JSON.stringify(version)}>
              <VersionLabel version={version} />
            </div>
          ))}
        </div>
      </Section>

      <Section title="Hashes, people, and dates">
        <div style={column}>
          <div style={row}>
            <Hash sha={SHA} />
            <Hash sha={SHA} onOpen={nothing} />
            <Hash sha={SHA} onCopy={nothing} />
          </div>
          <div>
            <Hash sha={SHA} full onCopy={nothing} />
          </div>
          <div style={row}>
            <Person name="Alice Ng" />
            <Person name="Alice Ng" email="alice@example.com" />
          </div>
          <div style={row}>
            <When ago="4 days ago" date="Nov 28, 2026, 3:20 PM" />
            <When ago="4 days ago" date="Nov 28, 2026, 3:20 PM" exact />
          </div>
        </div>
      </Section>

      <Section title="Files">
        <div style={column}>
          {FILES.map((file) => (
            <div key={`${file.status}:${file.previousPath}:${file.path}`} style={fileRow}>
              <StatusLetter status={file.status} />
              <PathLabel path={file.path} previousPath={file.previousPath} />
              <LineCounts added={file.counts?.[0]} deleted={file.counts?.[1]} />
            </div>
          ))}
          <div style={{ ...narrow, ...fileRow }}>
            <StatusLetter status="R" />
            <PathLabel path="src/textkit/strings.py" previousPath="lib/old/utils.py" />
            <LineCounts added={120} deleted={45} />
          </div>
          <div style={{ ...narrow, ...fileRow, width: 140 }}>
            <StatusLetter status="A" />
            <PathLabel path="src/textkit/normalize_whitespace.py" />
            <LineCounts added={8} deleted={0} />
          </div>
        </div>
      </Section>

      <Section title="Links and counts">
        <div style={column}>
          <span>
            Fix the total for empty input (
            <Link href="https://example.com/issues/42" title="https://example.com/issues/42">
              #42
            </Link>
            )
          </span>
          <div style={row}>
            <LinkButton onClick={nothing}>Show all</LinkButton>
            <Hash sha={SHA} onOpen={nothing} />
          </div>
          <div style={row}>
            <span className="count">2/5 files</span>
            <span className="count">12/40 commits</span>
            <span className="count">128</span>
          </div>
        </div>
      </Section>

      <Section title="Notices">
        <div style={column}>
          <Notice kind="info">
            Line diff: the new version has a syntax error on line 12, so Lineage compares lines.
          </Notice>
          <Notice
            kind="warning"
            actions={
              <Button primary onClick={nothing}>
                Show Conflicts
              </Button>
            }
          >
            The stash didn’t apply cleanly. 2 files have conflicts.
          </Notice>
          <Notice kind="error" actions={<Button onClick={nothing}>Show Output</Button>}>
            Couldn’t read the commits: unknown revision main..feature
          </Notice>
        </div>
      </Section>

      <Section title="Buttons">
        <div style={row}>
          <Button primary onClick={nothing}>
            Commit Merge
          </Button>
          <Button onClick={nothing}>Abort Merge</Button>
          <Button primary disabled title="Resolve every file first" onClick={nothing}>
            Continue Rebase
          </Button>
          <IconButton icon="refresh" title="Reload" onClick={nothing} />
          <div style={{ width: 220 }}>
            <SplitButton
              icon="check"
              menuTitle="More"
              menuContext={nothingObject}
              onClick={nothing}
            >
              Commit
            </SplitButton>
          </div>
          <div style={{ width: 220 }}>
            <SplitButton
              icon="loading"
              spinning
              disabled
              menuTitle="More"
              menuContext={nothingObject}
              onClick={nothing}
            >
              Committing…
            </SplitButton>
          </div>
        </div>
      </Section>
    </main>
  );
}
