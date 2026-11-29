import { act, renderHook } from '@testing-library/react-native';

import { EXIT_CEILING_MS, useAfterExit } from '../afterExit';

/**
 * useAfterExit (components/ui/afterExit.ts; 28.11.2026, a blank screen after "למסך הבית"): a dialog's way out runs
 * once the dialog has left the screen (its onExited), or EXIT_CEILING_MS later at most; once; never after the
 * component is gone.
 */

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function hook() {
  return renderHook(() => useAfterExit());
}

it('the exit never reported: the step runs once, at EXIT_CEILING_MS and not before', async () => {
  const { result } = await hook();
  const next = jest.fn();
  await act(async () => result.current.after(next));
  expect(result.current.waiting()).toBe(true);
  await act(async () => jest.advanceTimersByTime(EXIT_CEILING_MS - 1));
  expect(next).not.toHaveBeenCalled();
  await act(async () => jest.advanceTimersByTime(1));
  expect(next).toHaveBeenCalledTimes(1);
  expect(result.current.waiting()).toBe(false);
  await act(async () => jest.advanceTimersByTime(EXIT_CEILING_MS * 2));
  expect(next).toHaveBeenCalledTimes(1);
});

it('onExited runs it at once; the ceiling then does nothing, nor does a second onExited', async () => {
  const { result } = await hook();
  const next = jest.fn();
  await act(async () => result.current.after(next));
  await act(async () => jest.advanceTimersByTime(200));
  await act(async () => result.current.onExited());
  expect(next).toHaveBeenCalledTimes(1);
  expect(result.current.waiting()).toBe(false);
  await act(async () => result.current.onExited());
  await act(async () => jest.advanceTimersByTime(EXIT_CEILING_MS));
  expect(next).toHaveBeenCalledTimes(1);
});

it('onExited with nothing waiting (the dialog just closed) does nothing', async () => {
  const { result } = await hook();
  await act(async () => result.current.onExited());
  expect(result.current.waiting()).toBe(false);
});

it('a second after() replaces the waiting one, with a ceiling of its own', async () => {
  const { result } = await hook();
  const first = jest.fn();
  const second = jest.fn();
  await act(async () => result.current.after(first));
  await act(async () => jest.advanceTimersByTime(EXIT_CEILING_MS - 100));
  await act(async () => result.current.after(second));
  await act(async () => jest.advanceTimersByTime(100));
  expect(first).not.toHaveBeenCalled();
  expect(second).not.toHaveBeenCalled();
  await act(async () => jest.advanceTimersByTime(EXIT_CEILING_MS - 100));
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});

it('cancel() drops the waiting step: not at onExited, not at the ceiling', async () => {
  const { result } = await hook();
  const next = jest.fn();
  await act(async () => result.current.after(next));
  await act(async () => result.current.cancel());
  expect(result.current.waiting()).toBe(false);
  await act(async () => result.current.onExited());
  await act(async () => jest.advanceTimersByTime(EXIT_CEILING_MS * 2));
  expect(next).not.toHaveBeenCalled();
});

it('gone before the exit: nothing runs, not at the ceiling either', async () => {
  const { result, unmount } = await hook();
  const next = jest.fn();
  const { onExited } = result.current;
  await act(async () => result.current.after(next));
  await act(async () => unmount());
  await act(async () => jest.advanceTimersByTime(EXIT_CEILING_MS * 2));
  // A late onExited (the dialog's, after the screen) runs nothing either.
  onExited();
  expect(next).not.toHaveBeenCalled();
});
