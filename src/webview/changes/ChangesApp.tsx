import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChangesViewData,
  CommitInfo,
  ContainingRef,
  DiffViewSettings,
  FileDiffState,
  MergeInfo,
  OutlineChange,
  StagedCount,
  SyntaxTheme,
} from '../../protocol/messages';
import { fileListWidth } from '../../protocol/pane-sizes';
import { changesTitle, plural, versionName } from '../../protocol/text';
import { runCodeCommand } from '../diff/code-features';
import { OutlineList } from '../diff/OutlineList';
import { visibleOutline } from '../diff/outline-items';
import {
  CollapseToggle,
  DiffSettingsMenu,
  isLayoutKey,
  isWrapKey,
  LayoutToggle,
  otherLayout,
  otherWrap,
  useDiffSettings,
} from '../diff/settings';
import { ChangeSteps, FileSteps } from '../diff/step-buttons';
import { wrapsLines } from '../diff/wrap';
import { Link } from '../shared/buttons';
import { LineCounts } from '../shared/files';
import { Hash, Person, RefPill, VersionLabel, When } from '../shared/names';
import { Sash, usePaneSizes } from '../shared/Sash';
import { IconButton, ToolGroup, ToolSeparator } from '../shared/toolbar';
import { onMessage, postMessage } from '../shared/vscode-api';
import { CommitLists } from './CommitLists';
import { FileBlock, type FileBlockHandle } from './FileBlock';
import { FileLabel, fileKey } from './FileLabel';
import { MergeChooser } from './MergeChooser';
import { linkedPieces, messageRanges, type TextRange } from './message';

/** Every changed file of a commit or comparison on one scrolling page, with a file list. */
export function ChangesApp() {
  const [page, setPage] = useState<ChangesViewData>();
  const [diffs, setDiffs] = useState<FileDiffState[]>([]);
  /** Comparisons with the working tree: how much of each file is staged. */
  const [staged, setStaged] = useState<(StagedCount | null)[]>();
  const [theme, setTheme] = useState<SyntaxTheme | null>();
  const [settings, changeSettings] = useDiffSettings();
  usePaneSizes();
  /** The file marked in the file list: the one at the top of the page. */
  const [activeFile, setActiveFile] = useState(0);
  /**
   * A file picked in the list or with the file buttons. It stays marked when the page can't
   * scroll it to the top (it's near the end).
   */
  const picked = useRef<number | undefined>(undefined);
  /**
   * A file whose function, class, or method was picked in the list. Its change may be in the
   * middle of the page with the file before it at the top, so it stays marked until the page is
   * scrolled by hand.
   */
  const shownItemFile = useRef<number | undefined>(undefined);
  const scroller = useRef<HTMLDivElement>(null);
  const blocks = useRef<(FileBlockHandle | null)[]>([]);
  /** The change navigation last went to, and where it was on the screen then. */
  const lastStop = useRef<{ stop: ChangeStop; y: number } | undefined>(undefined);
  const state = useRef({ diffs, settings, activeFile, fileCount: 0 });
  state.current = { diffs, settings, activeFile, fileCount: page?.files.length ?? 0 };

  useEffect(() => {
    const stop = onMessage((message) => {
      if (message.type === 'showChanges') {
        setPage(message.data);
        setStaged(message.data.staged);
        setDiffs(message.data.files.map(() => ({ status: 'loading' })));
        setActiveFile(0);
        picked.current = undefined;
        shownItemFile.current = undefined;
        lastStop.current = undefined;
        scroller.current?.scrollTo({ top: 0 });
      } else if (message.type === 'fileDiff') {
        setDiffs((previous) => {
          const next = previous.slice();
          next[message.index] = message.diff;
          return next;
        });
      } else if (message.type === 'stagedCounts') {
        setStaged(message.counts);
      } else if (message.type === 'theme') {
        setTheme(message.theme);
      } else if (message.type === 'requestCodeCommand') {
        // F12 and the other code commands, from their keybindings or the right-click menu.
        runCodeCommand(message.command, message.place);
      }
    });
    postMessage({ type: 'ready' });
    return stop;
  }, []);

  /** Tops of the file blocks, in page coordinates. */
  const fileTops = useCallback(
    () => blocks.current.map((block) => block?.element?.offsetTop ?? 0),
    [],
  );

  /** The file at the top of the page, or the picked file when the page is scrolled to the end. */
  const fileAtTop = useCallback(
    (root: HTMLElement) => {
      if (shownItemFile.current !== undefined) return shownItemFile.current;
      const atEnd = root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
      if (atEnd && picked.current !== undefined) return picked.current;
      picked.current = undefined;
      return Math.max(
        0,
        fileTops().findLastIndex((top) => top <= root.scrollTop + 4),
      );
    },
    [fileTops],
  );

  const scrollToFile = useCallback((index: number) => {
    const top = blocks.current[index]?.element?.offsetTop;
    if (top === undefined) return;
    shownItemFile.current = undefined;
    picked.current = index;
    setActiveFile(index);
    scroller.current?.scrollTo({ top });
  }, []);

  /** Shows a function, class, or method of a file's outline. */
  const showOutlineItem = useCallback((index: number, item: OutlineChange) => {
    shownItemFile.current = index;
    setActiveFile(index);
    lastStop.current = undefined;
    const block = blocks.current[index];
    block?.showLine(item.target.side, item.target.line, () => {
      if (scroller.current) showBox(scroller.current, block);
    });
  }, []);

  const goToFile = useCallback(
    (direction: 1 | -1) => {
      const root = scroller.current;
      if (!root) return;
      const { activeFile: active, fileCount } = state.current;
      const activeTop = blocks.current[active]?.element?.offsetTop ?? 0;
      // Going back from inside a file goes to its start first.
      const index =
        direction === 1 ? active + 1 : root.scrollTop > activeTop + 2 ? active : active - 1;
      if (index >= 0 && index < fileCount) scrollToFile(index);
    },
    [scrollToFile],
  );

  const goToChange = useCallback((direction: 1 | -1) => {
    const root = scroller.current;
    if (!root) return;
    const stops = changeStops(blocks.current, state.current);
    const last = lastStop.current;
    // Not scrolled since the last jump: step from that change (near the end of the page, or of a
    // diff's box, it can't be scrolled to the middle). Otherwise step from where the user looks.
    const lastIndex = last
      ? stops.findIndex(
          (stop) =>
            stop.file === last.stop.file &&
            stop.stop === last.stop.stop &&
            Math.abs(stop.y - last.y) < 2,
        )
      : -1;
    let target: ChangeStop | undefined;
    if (lastIndex >= 0) {
      target = stops[lastIndex + direction];
    } else {
      const reference = lookingAt(root, blocks.current);
      target =
        direction === 1
          ? stops.find((stop) => placeOf(stop, reference, blocks.current) > 0)
          : stops.findLast((stop) => placeOf(stop, reference, blocks.current) < 0);
    }
    if (!target) return;
    const y = reveal(root, blocks.current, target);
    lastStop.current = { stop: target, y };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'F7') {
        event.preventDefault();
        goToChange(event.shiftKey ? -1 : 1);
      } else if (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        goToFile(event.key === 'ArrowDown' ? 1 : -1);
      } else if (isLayoutKey(event)) {
        event.preventDefault();
        changeSettings({ layout: otherLayout(state.current.settings) });
      } else if (isWrapKey(event)) {
        event.preventDefault();
        const { settings: current, diffs: files, activeFile: active } = state.current;
        changeSettings(otherWrap(wrapsLines(current, languageOf(files[active]))));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goToChange, goToFile, changeSettings]);

  // The file list marks the file at the top of the page. The scrolling element exists once the
  // page has arrived.
  const hasPage = page !== undefined;
  useEffect(() => {
    const root = scroller.current;
    if (!hasPage || !root) return;
    const onScroll = () => setActiveFile(fileAtTop(root));
    // Scrolling by hand (not a jump to a picked item).
    const onUserScroll = () => {
      shownItemFile.current = undefined;
    };
    root.addEventListener('scroll', onScroll, { passive: true });
    root.addEventListener('wheel', onUserScroll, { passive: true });
    root.addEventListener('pointerdown', onUserScroll);
    window.addEventListener('keydown', onUserScroll);
    return () => {
      root.removeEventListener('scroll', onScroll);
      root.removeEventListener('wheel', onUserScroll);
      root.removeEventListener('pointerdown', onUserScroll);
      window.removeEventListener('keydown', onUserScroll);
    };
  }, [fileAtTop, hasPage]);

  if (!page) return <p className="status">Loading…</p>;
  const added = page.files.reduce((sum, file) => sum + (file.added ?? 0), 0);
  const deleted = page.files.reduce((sum, file) => sum + (file.deleted ?? 0), 0);
  // A merge's resolved files are listed once per parent: count each file once, and leave out
  // line totals, which would add up changes against different parents.
  const perParent = page.files.some((file) => file.parentIndex !== undefined);
  const fileCount = perParent
    ? new Set(page.files.map((file) => file.path)).size
    : page.files.length;
  const ready = diffs.filter((diff) => diff.status !== 'loading').length;

  return (
    <div className={`changes-app${settings.showFormatting ? '' : ' hide-formatting'}`}>
      <aside className="file-list">
        <div className="file-list-heading toolbar">
          <span>
            {plural(fileCount, 'file')}
            {!perParent && (
              <>
                {' '}
                <LineCounts added={added} deleted={deleted} />
              </>
            )}
          </span>
          <span className="grow" />
          <IconButton
            icon="symbol-method"
            title="List the functions, classes, and methods with changes under each file"
            pressed={settings.showOutline}
            onClick={() => changeSettings({ showOutline: !settings.showOutline })}
          />
        </div>
        <ul>
          {page.files.map((file, index) => {
            const diff = diffs[index];
            const outline =
              settings.showOutline && diff?.status === 'ready' && diff.data.result.outline
                ? visibleOutline(diff.data.result.outline, settings.showFormatting)
                : [];
            return (
              <li key={fileKey(file)}>
                <button
                  type="button"
                  className={`file-row${index === activeFile ? ' active' : ''}`}
                  onClick={() => scrollToFile(index)}
                  title={file.path}
                >
                  <FileLabel file={file} staged={staged?.[index]} />
                </button>
                {outline.length > 0 && (
                  <OutlineList items={outline} onPick={(item) => showOutlineItem(index, item)} />
                )}
              </li>
            );
          })}
        </ul>
      </aside>
      <Sash
        className="file-list-sash"
        size="fileListWidth"
        label="File list width"
        measure={(x, sash) => {
          const page = sash.parentElement?.getBoundingClientRect();
          return page ? fileListWidth(x - page.left, page.width) : x;
        }}
      />
      <div className="changes-main">
        <header className="toolbar">
          <ToolGroup>
            <ChangeSteps onStep={goToChange} />
            {page.files.length > 0 && (
              <>
                <ToolSeparator />
                <FileSteps
                  index={Math.min(activeFile, page.files.length - 1) + 1}
                  count={page.files.length}
                  previous={{ title: 'Previous file (Alt+↑)', enabled: true }}
                  next={{
                    title: 'Next file (Alt+↓)',
                    enabled: activeFile < page.files.length - 1,
                  }}
                  onStep={goToFile}
                />
              </>
            )}
            <ToolSeparator />
            <CollapseToggle settings={settings} onChange={changeSettings} />
          </ToolGroup>
          <PageTitle page={page} />
          {ready < page.files.length && (
            <span className="muted">
              Comparing {ready + 1} of {page.files.length}…
            </span>
          )}
          <span className="grow" />
          <span className="view-controls">
            <LayoutToggle settings={settings} onChange={changeSettings} />
            <DiffSettingsMenu
              settings={settings}
              onChange={changeSettings}
              wraps={wrapsLines(settings, languageOf(diffs[activeFile]))}
            />
          </span>
        </header>
        <div className="changes-scroller" ref={scroller}>
          {page.commit && (
            <CommitHeader
              commit={page.commit}
              openOnRemote={page.openOnRemote ?? false}
              merge={page.merge}
            />
          )}
          {page.commitLists && <CommitLists lists={page.commitLists} />}
          {page.files.length === 0 && (
            <p className="status">
              No files differ between <VersionLabel version={page.versions.before} brief /> and{' '}
              <VersionLabel version={page.versions.after} brief />.
            </p>
          )}
          {page.files.map((file, index) => (
            <FileBlock
              key={fileKey(file)}
              ref={(block) => {
                blocks.current[index] = block;
              }}
              file={file}
              index={index}
              diff={diffs[index] ?? { status: 'loading' }}
              settings={settings}
              theme={theme}
              scrollRoot={scroller}
              onOpen={() => postMessage({ type: 'openFile', index })}
              staged={staged?.[index]}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * A place F7 / Shift+F7 stops at: change `stop` of file `file`, or the top of a file whose diff
 * isn't shown yet (`stop` undefined; the diff is created when navigation gets there).
 */
interface ChangeStop {
  file: number;
  stop: number | undefined;
  /** Screen position. In a diff that scrolls in a box, it can be outside the box. */
  y: number;
}

/** A file's language, once its diff has arrived. */
function languageOf(diff: FileDiffState | undefined): string | undefined {
  return diff?.status === 'ready' ? diff.data.languageId : undefined;
}

/** Where F7 / Shift+F7 stop, top to bottom. */
function changeStops(
  blocks: readonly (FileBlockHandle | null)[],
  { diffs, settings }: { diffs: FileDiffState[]; settings: DiffViewSettings },
): ChangeStop[] {
  const stops: ChangeStop[] = [];
  for (const [file, block] of blocks.entries()) {
    const diff = diffs[file];
    if (!block?.element || diff?.status !== 'ready') continue;
    if (block.isShown()) {
      for (const [stop, y] of block.changePositions().entries()) stops.push({ file, stop, y });
    } else if (
      diff.data.result.changes.some((change) => settings.showFormatting || !change.formatting)
    ) {
      stops.push({ file, stop: undefined, y: block.element.getBoundingClientRect().top });
    }
  }
  return stops;
}

/**
 * The place the user looks at, which F7 steps from: the middle of the screen, or, when that's in
 * a diff that scrolls in a box, the middle of the box's part on the screen (where F7 puts a
 * change in a box).
 */
function lookingAt(
  root: HTMLElement,
  blocks: readonly (FileBlockHandle | null)[],
): { file: number | undefined; y: number } {
  const page = root.getBoundingClientRect();
  const middle = page.top + root.clientHeight / 2;
  for (const [file, block] of blocks.entries()) {
    const box = block?.scroller();
    const element = block?.element;
    if (!box || !element) continue;
    const top = box.getBoundingClientRect().top;
    const bottom = top + box.clientHeight;
    if (middle < top || middle > bottom) continue;
    // The file's header stays at the top of the page while the file scrolls by.
    const header = top - element.getBoundingClientRect().top;
    const shownTop = Math.max(top, page.top + header);
    const shownBottom = Math.min(bottom, page.top + root.clientHeight);
    return { file, y: (shownTop + shownBottom) / 2 };
  }
  return { file: undefined, y: middle };
}

/** 1 when `stop` comes after the place the user looks at, -1 when before, 0 when it's there. */
function placeOf(
  stop: ChangeStop,
  reference: { file: number | undefined; y: number },
  blocks: readonly (FileBlockHandle | null)[],
): number {
  // A change in a box can be scrolled out of it: files above or below come before or after.
  if (reference.file !== undefined && stop.file !== reference.file) {
    return stop.file > reference.file ? 1 : -1;
  }
  if (reference.file === undefined && stop.stop !== undefined) {
    const block = blocks[stop.file]?.element?.getBoundingClientRect();
    if (block && block.bottom < reference.y) return -1;
    if (block && block.top > reference.y) return 1;
  }
  return stop.y > reference.y + 4 ? 1 : stop.y < reference.y - 4 ? -1 : 0;
}

/**
 * Scrolls to `stop`: a change in a box goes to the middle of the box, and the page shows the
 * whole box; anything else goes to the middle of the screen. Returns where the stop ends up.
 */
function reveal(
  root: HTMLElement,
  blocks: readonly (FileBlockHandle | null)[],
  stop: ChangeStop,
): number {
  const block = blocks[stop.file];
  const box = stop.stop === undefined ? null : (block?.scroller() ?? null);
  const position = () =>
    stop.stop === undefined
      ? (block?.element?.getBoundingClientRect().top ?? stop.y)
      : (block?.changePositions()[stop.stop] ?? stop.y);
  if (box && stop.stop !== undefined) block?.centerChange(stop.stop);

  const page = root.getBoundingClientRect();
  const toPage = (y: number) => root.scrollTop + y - page.top;
  let top = toPage(position()) - root.clientHeight / 2;
  const element = block?.element;
  if (box && element) {
    // The whole box on the screen, below the file's header (at the top of the page at most).
    const boxBottom = toPage(box.getBoundingClientRect().bottom);
    top = Math.min(
      Math.max(top, boxBottom - root.clientHeight),
      toPage(element.getBoundingClientRect().top),
    );
  }
  root.scrollTo({ top });
  return position();
}

/**
 * When a file's diff scrolls in a box, scrolls the page as little as it takes to show the whole
 * box, below the file's header (at the top of the page at most), as `reveal` does.
 */
function showBox(root: HTMLElement, block: FileBlockHandle): void {
  const box = block.scroller();
  const element = block.element;
  if (!box || !element) return;
  const page = root.getBoundingClientRect();
  const toPage = (y: number) => root.scrollTop + y - page.top;
  const boxBottom = toPage(box.getBoundingClientRect().bottom);
  const fileTop = toPage(element.getBoundingClientRect().top);
  root.scrollTo({
    top: Math.min(Math.max(root.scrollTop, boxBottom - root.clientHeight), fileTop),
  });
}

/**
 * The toolbar's title: "Commit 142711e" with its parent → itself, a stash's pill, or the two
 * versions compared.
 */
function PageTitle({ page }: { page: ChangesViewData }) {
  const { before, after } = page.versions;
  if (!page.commit) {
    return (
      <span className="page-title">
        <VersionLabel version={before} brief /> → <VersionLabel version={after} brief />
      </span>
    );
  }
  if (after.kind === 'stash') return <VersionLabel version={after} />;
  return (
    <>
      <span className="page-title">{changesTitle(page)}</span>
      <span className="muted">
        {versionName(before)} → {versionName(after)}
      </span>
    </>
  );
}

/** How many of the branches and tags that contain a commit its page shows. */
const SHOWN_REFS = 10;

/** The branches and tags that contain the commit, as pills; past ten, how many more. */
function CommitRefs({ refs }: { refs: readonly ContainingRef[] }) {
  const others = refs.slice(SHOWN_REFS);
  return (
    <div className="commit-meta commit-refs">
      {refs.slice(0, SHOWN_REFS).map((ref) => (
        <RefPill
          key={`${ref.kind}:${ref.name}`}
          kind={ref.kind}
          name={ref.name}
          current={ref.current === true}
        />
      ))}
      {others.length > 0 && (
        <span className="muted" title={others.map((ref) => ref.name).join('\n')}>
          and {others.length} more
        </span>
      )}
    </div>
  );
}

/** Part of the commit message, with issue IDs as links to their web pages. */
function LinkedMessage({ commit, range }: { commit: CommitInfo; range: TextRange }) {
  let at = range.start;
  return linkedPieces(commit.message, range, commit.messageLinks).map((piece) => {
    const key = at;
    at += piece.text.length;
    return piece.url ? (
      <Link key={key} href={piece.url} title={piece.url}>
        {piece.text}
      </Link>
    ) : (
      <span key={key}>{piece.text}</span>
    );
  });
}

function CommitHeader({
  commit,
  openOnRemote,
  merge,
}: {
  commit: CommitInfo;
  openOnRemote: boolean;
  merge: MergeInfo | undefined;
}) {
  const { summary, body } = messageRanges(commit.message);
  return (
    <div className="commit-header">
      <h1 className="commit-summary">
        <LinkedMessage commit={commit} range={summary} />
      </h1>
      <div className="commit-meta">
        <Person name={commit.author} email={commit.authorEmail} />
        <span className="muted"> · </span>
        <When ago={commit.ago} date={commit.date} exact />
      </div>
      {commit.separateCommit && <div className="commit-meta muted">{commit.separateCommit}</div>}
      <div className="commit-meta">
        <Hash sha={commit.sha} full onCopy={() => postMessage({ type: 'copySha' })} />
        {openOnRemote && (
          <IconButton
            icon="globe"
            title="Open on Remote"
            onClick={() => postMessage({ type: 'openOnRemote' })}
          />
        )}
        {commit.parents.length > 0 && (
          <>
            <span className="muted"> · {commit.parents.length > 1 ? 'Parents' : 'Parent'} </span>
            {commit.parents.map((parent, index) => (
              <Fragment key={parent}>
                {index > 0 && <span className="muted">, </span>}
                <Hash
                  sha={parent}
                  onOpen={() => postMessage({ type: 'openCommit', sha: parent })}
                />
              </Fragment>
            ))}
          </>
        )}
      </div>
      {commit.refs && <CommitRefs refs={commit.refs} />}
      {merge && <MergeChooser merge={merge} />}
      {body.end > body.start && (
        <pre className="commit-body">
          <LinkedMessage commit={commit} range={body} />
        </pre>
      )}
    </div>
  );
}
