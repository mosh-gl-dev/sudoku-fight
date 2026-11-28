import { act, renderHook } from '@testing-library/react-native';

import { MUSIC_CONFIG } from '../../config/music';
import { PREVIEW } from '../musicModel';
import { claimOf, useMusicScenes } from '../musicScene';
import { useMusicPreview } from '../useMusicPreview';

/**
 * The games slider is heard where it is moved (Moshe 28.11.2026; music/useMusicPreview.ts): its screen claims the
 * preview scene while it is dragged and config.preview.holdMs after its last change, then lets its own music back.
 */

const ROUTE = '/settings';
const claim = () => claimOf(useMusicScenes.getState().claims, ROUTE);
const HOLD = MUSIC_CONFIG.preview.holdMs;

beforeEach(() => {
  jest.useFakeTimers();
  useMusicScenes.setState({ claims: {} });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useMusicPreview', () => {
  it('claims nothing until the games volume moves', async () => {
    await renderHook(() => useMusicPreview(ROUTE));
    expect(claim()).toBeNull();
  });

  it('a change is heard now and holdMs more; each change starts the hold again', async () => {
    const { result } = await renderHook(() => useMusicPreview(ROUTE));
    await act(async () => result.current.changed());
    expect(claim()).toEqual(PREVIEW);
    await act(async () => jest.advanceTimersByTime(HOLD - 100));
    await act(async () => result.current.changed());
    await act(async () => jest.advanceTimersByTime(HOLD - 100));
    expect(claim()).toEqual(PREVIEW);
    await act(async () => jest.advanceTimersByTime(100));
    expect(claim()).toBeNull();
  });

  it('a drag is heard all through, however long, and holdMs after it ends', async () => {
    const { result } = await renderHook(() => useMusicPreview(ROUTE));
    await act(async () => result.current.dragging(true));
    await act(async () => result.current.changed());
    await act(async () => jest.advanceTimersByTime(HOLD * 4));
    expect(claim()).toEqual(PREVIEW);
    await act(async () => result.current.dragging(false));
    await act(async () => jest.advanceTimersByTime(HOLD - 1));
    expect(claim()).toEqual(PREVIEW);
    await act(async () => jest.advanceTimersByTime(1));
    expect(claim()).toBeNull();
  });

  it('keeps its callbacks across renders (a new one would cancel the slider’s drag)', async () => {
    const { result, rerender } = await renderHook(() => useMusicPreview(ROUTE));
    const first = result.current;
    await act(async () => first.changed());
    await rerender({});
    expect(result.current).toBe(first);
  });

  it('lets the claim go when its screen leaves', async () => {
    const { result, unmount } = await renderHook(() => useMusicPreview(ROUTE));
    await act(async () => result.current.changed());
    await unmount();
    expect(claim()).toBeNull();
    // Its timer, left behind, changes nothing.
    await act(async () => jest.advanceTimersByTime(HOLD));
    expect(claim()).toBeNull();
  });
});
