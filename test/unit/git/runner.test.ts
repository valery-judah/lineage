import { describe, expect, it } from 'vitest';
import {
  errorDetails,
  failureDetails,
  GitError,
  gitErrorText,
} from '../../../src/extension/git/runner';

describe('gitErrorText', () => {
  it('gives the first error line without "error:" or "fatal:"', () => {
    const error = new GitError(
      ['branch', '-d', 'fix'],
      1,
      "error: the branch 'fix' is not fully merged\nhint: If you are sure you want to delete it, run 'git branch -D fix'\n",
    );
    expect(gitErrorText(error)).toBe("the branch 'fix' is not fully merged");
    expect(gitErrorText(new GitError(['status'], 128, 'fatal: not a git repository: .git\n'))).toBe(
      'not a git repository: .git',
    );
  });

  it('names the files Git lists after the line', () => {
    const stderr = (files: string[]) =>
      [
        'error: Your local changes to the following files would be overwritten by checkout:',
        ...files.map((file) => `\t${file}`),
        'Please commit your changes or stash them before you switch branches.',
        'Aborting',
      ].join('\n');
    expect(gitErrorText(new GitError(['switch', 'main'], 1, stderr(['a.txt', 'b.txt'])))).toBe(
      'Your local changes to the following files would be overwritten by checkout: a.txt, b.txt',
    );
    expect(
      gitErrorText(new GitError(['switch', 'main'], 1, stderr(['a', 'b', 'c', 'd', 'e']))),
    ).toBe(
      'Your local changes to the following files would be overwritten by checkout: a, b, c, and 2 more',
    );
  });

  it('names the files of every group when Git repeats the line', () => {
    // What `git switch` prints when one blocking file is staged and another isn't.
    const block = (file: string) => [
      'error: Your local changes to the following files would be overwritten by checkout:',
      `\t${file}`,
      'Please commit your changes or stash them before you switch branches.',
    ];
    const stderr = [
      ...block('src/textkit/__init__.py'),
      ...block('src/textkit/strings.py'),
      'Aborting',
    ].join('\n');
    expect(gitErrorText(new GitError(['switch', 'old/experiment'], 1, stderr))).toBe(
      'Your local changes to the following files would be overwritten by checkout: src/textkit/__init__.py, src/textkit/strings.py',
    );
  });

  it('reads the stderr of errors from VS Code’s Git extension', () => {
    const error = Object.assign(new Error('Failed to execute git'), {
      stderr: 'fatal: invalid reference: nope\n',
    });
    expect(gitErrorText(error)).toBe('invalid reference: nope');
  });

  it('gives other errors’ messages, without the command of a Git error', () => {
    expect(gitErrorText(new Error('Open a folder with a Git repository first.'))).toBe(
      'Open a folder with a Git repository first.',
    );
    expect(gitErrorText(new GitError(['stash', 'drop'], 1, ''))).toBe(
      'git stash drop failed (exit code 1)',
    );
  });
});

describe('errorDetails', () => {
  it('keeps the command and all of Git’s output, also from a cause', () => {
    const git = new GitError(['branch', '-d', 'fix'], 1, 'error: not merged\nhint: use -D\n');
    expect(errorDetails(git)).toBe(
      'git branch -d fix (exit code 1)\nerror: not merged\nhint: use -D',
    );
    const wrapped = new Error('Couldn’t delete the branch fix: not merged', { cause: git });
    expect(errorDetails(wrapped)).toBe(
      'Couldn’t delete the branch fix: not merged\ngit branch -d fix (exit code 1)\nerror: not merged\nhint: use -D',
    );
  });
});

describe('failureDetails', () => {
  it('adds where an error of Lineage’s own code happened', () => {
    const error = new TypeError('Cannot read properties of undefined');
    error.stack =
      'TypeError: Cannot read properties of undefined\n    at listData (changes-view.ts:340:5)\n    at send (changes-view.ts:352:9)';
    expect(failureDetails(error)).toBe(
      'Cannot read properties of undefined\n    at listData (changes-view.ts:340:5)\n    at send (changes-view.ts:352:9)',
    );
  });

  it('keeps a Git error as errorDetails has it, without a stack', () => {
    const git = new GitError(['status'], 128, 'fatal: not a git repository\n');
    expect(failureDetails(git)).toBe(errorDetails(git));
    expect(failureDetails('a string')).toBe('a string');
  });
});
