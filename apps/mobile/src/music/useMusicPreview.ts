import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { MUSIC_CONFIG, type MusicConfig } from '../config/music';
import { PREVIEW } from './musicModel';
import { useMusicScene } from './musicScene';

/** What a games slider tells the preview (SliderRow's onChange and onDragging). */
export interface MusicPreview {
  /** The games volume changed (a drag's step, a tap, a screen reader's step): heard now, and holdMs more. */
  changed: () => void;
  /** A drag on the games slider began (true) or ended (false): heard all through it, and holdMs after. */
  dragging: (on: boolean) => void;
}

/**
 * The games slider is heard where it is moved (Moshe 28.11.2026: menus and games music apart; Settings and the
 * first-run choice show both sliders, on a screen that plays the lobby). While it is dragged, and for
 * config.preview.holdMs after its last change, the screen's route claims the preview scene (a games track,
 * config.preview.track, at the games volume), then lets its own music back (the lobby). The menus slider needs
 * none: the lobby is playing already.
 */
export function useMusicPreview(route: string, config: MusicConfig = MUSIC_CONFIG): MusicPreview {
  const [on, setOn] = useState(false);
  const held = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const endLater = useCallback(() => {
    clear();
    timer.current = setTimeout(() => {
      timer.current = null;
      if (!held.current) setOn(false);
    }, config.preview.holdMs);
  }, [clear, config.preview.holdMs]);

  const changed = useCallback(() => {
    setOn(true);
    if (!held.current) endLater();
  }, [endLater]);
  const dragging = useCallback(
    (down: boolean) => {
      held.current = down;
      if (down) {
        clear();
        setOn(true);
      } else endLater();
    },
    [clear, endLater],
  );

  useEffect(() => clear, [clear]);
  useMusicScene(route, on ? PREVIEW : null);

  return useMemo(() => ({ changed, dragging }), [changed, dragging]);
}
