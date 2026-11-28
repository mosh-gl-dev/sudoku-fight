import type { TFunction } from 'i18next';
import { Fragment, type ReactNode, useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { ltr } from '../../components/player/format';
import { MUSIC_CONFIG } from '../../config/music';
import { percent } from '../../i18n/compose';
import { volumePercent } from '../../music/musicModel';
import { useMusicPreview } from '../../music/useMusicPreview';
import { useSettings } from '../../state/settings';
import { SliderRow } from './SettingControls';

/** A music volume as its row reads it: "60%", left to right inside any text, or "כבויה" at 0. */
export function musicValueText(volume: number, t: TFunction<'home'>): string {
  const n = volumePercent(volume);
  return n === 0 ? t('settings.musicOff') : ltr(percent(n, t));
}

export interface MusicSlidersProps {
  /** The route of the screen they are on ('/settings', '/'): its music turns to the games' while that one moves. */
  route: string;
  /** Between the two rows (Settings' hairline rule). */
  separator?: ReactNode;
  /** The rows' testIDs: `${testID}-menus` and `${testID}-games`. */
  testID: string;
}

/**
 * The two music volumes (Moshe 28.11.2026: "הפרדה במוזיקת רקע בתפריטים ובמשחקים. שחקן יכול לבחור במוזיקה רק
 * בתפריטים ולא במסכים ולהיפך"), menus first, each live while dragged and off at 0 (services/music.ts). Settings
 * shows them, and so does the first-run choice (MusicChoiceSheet). The games one is heard where it moves
 * (useMusicPreview): the screen plays a games track while it is dragged and a moment after.
 */
export function MusicSliders({ route, separator, testID }: MusicSlidersProps) {
  const { t } = useTranslation('home');
  const menus = useSettings((s) => s.menuMusicVolume);
  const games = useSettings((s) => s.gameMusicVolume);
  const preview = useMusicPreview(route);
  // Stable while dragging: a new onChange makes the slider a new gesture, which would cancel the drag.
  const setGames = useCallback(
    (volume: number) => {
      useSettings.getState().setGameMusicVolume(volume);
      preview.changed();
    },
    [preview],
  );
  return (
    <Fragment>
      <SliderRow
        title={t('settings.musicMenus')}
        hint={t('settings.musicMenusHint')}
        value={menus}
        valueText={musicValueText(menus, t)}
        onChange={useSettings.getState().setMenuMusicVolume}
        step={MUSIC_CONFIG.volumeStep}
        a11yStep={MUSIC_CONFIG.volumeA11yStep}
        testID={`${testID}-menus`}
      />
      {separator}
      <SliderRow
        title={t('settings.musicGames')}
        hint={t('settings.musicGamesHint')}
        value={games}
        valueText={musicValueText(games, t)}
        onChange={setGames}
        onDragging={preview.dragging}
        step={MUSIC_CONFIG.volumeStep}
        a11yStep={MUSIC_CONFIG.volumeA11yStep}
        testID={`${testID}-games`}
      />
    </Fragment>
  );
}
