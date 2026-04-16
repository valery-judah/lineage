import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  errorMessage,
  errorReport,
  failPage,
  showFailuresWith,
} from '../../../src/webview/shared/page-failure';

describe('failPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the error with the handler, until it stops', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const shown: unknown[] = [];
    const stop = showFailuresWith((error) => shown.push(error));
    const error = new Error('no data');
    failPage(error);
    expect(shown).toEqual([error]);
    stop();
    failPage(new Error('later'));
    expect(shown).toEqual([error]);
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it('keeps a newer handler when an older one stops', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const shown: string[] = [];
    const stopOld = showFailuresWith(() => shown.push('old'));
    const stopNew = showFailuresWith(() => shown.push('new'));
    stopOld();
    failPage(new Error('x'));
    expect(shown).toEqual(['new']);
    stopNew();
  });
});

describe('errorMessage', () => {
  it('is the message, or the name of an error without one', () => {
    expect(errorMessage(new TypeError('x is undefined'))).toBe('x is undefined');
    expect(errorMessage(new RangeError())).toBe('RangeError');
    expect(errorMessage('plain')).toBe('plain');
  });
});

describe('errorReport', () => {
  it('has the stack and the components', () => {
    const error = new Error('no rows');
    error.stack = 'Error: no rows\n    at listRows (rows.ts:10:3)';
    expect(errorReport(error, '\n    at FileList\n    at ChangesListApp')).toBe(
      'Error: no rows\n    at listRows (rows.ts:10:3)\nIn the components:\n    at FileList\n    at ChangesListApp',
    );
    expect(errorReport(error, null)).toBe('Error: no rows\n    at listRows (rows.ts:10:3)');
    expect(errorReport(42)).toBe('42');
  });
});
