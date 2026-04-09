// How pages show a state. In a list row, it's one mark after the name, such as A for an added
// function or ● for a staged file, with its word on hover, as VS Code's Explorer shows a file's
// letter (StateMark). A state of the whole page, such as the diff's mode, is a few words in a small
// square box, where a name's pill is round (StateTag).
import type { ReactNode } from 'react';

/** The color of a mark: the diff's colors for what happened to a definition, green for staged. */
export type StateMarkTone = 'added' | 'removed' | 'changed' | 'moved' | 'staged';

/**
 * A state in a list row as one character in its color: A, D, M, R, or ⇅ for what happened to a
 * definition; ● for a staged file, ◐ for a partly staged one. Letters are in the editor's font, as
 * a file's status letter. Its word or sentence is on hover.
 */
export function StateMark({
  mark,
  tone,
  title,
}: {
  mark: string;
  tone: StateMarkTone;
  title: string;
}) {
  const letter = /^[A-Z]$/.test(mark) ? ' letter' : '';
  return (
    <span className={`state-mark ${tone}${letter}`} role="img" aria-label={title} title={title}>
      {mark}
    </span>
  );
}

/** A state of the whole page in a few words, such as "Structure diff", in a small gray box. */
export function StateTag({ title, children }: { title?: string | undefined; children: ReactNode }) {
  return (
    <span className="state-tag" title={title}>
      {children}
    </span>
  );
}
