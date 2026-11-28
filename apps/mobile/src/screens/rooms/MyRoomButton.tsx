import { type MyRoom, ROOM_RULES, type RoomsResult } from '@sudoku-fight/protocol';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { StyleProp, ViewStyle } from 'react-native';

import { useScreenFocused } from '../../avatars/useScreenFocused';
import { ltr } from '../../components/player/format';
import { RowButton } from '../../components/ui/RowButton';
import { signedInRoomsHttp } from '../../net/roomsHttpDevice';
import { useRoomStore } from '../../state/roomStore';
import type { RoomsT } from './roomsModel';

/** What "החדר שלי" says under its title (11.2): closed, open with how many inside, or unknown yet. */
export function myRoomLineOf(t: RoomsT, room: MyRoom | null | undefined): string {
  if (room === undefined) return t('entry.myRoomTap');
  if (room === null || !room.open) return t('entry.myRoomClosed');
  return t('entry.myRoomOpen', { n: ltr(String(room.members)) });
}

/** GET /v1/rooms/mine through the routes alone (no SDK: Home stays light at the start). */
const readMyRoom = (): Promise<RoomsResult<MyRoom | null>> =>
  signedInRoomsHttp()?.mine() ?? Promise.resolve({ ok: false, problem: { code: 'unauthorized' } });

export interface MyRoomButtonProps {
  onPress: () => void;
  disabled?: boolean;
  /** GET /v1/rooms/mine (the room store's by default). */
  load?: () => Promise<RoomsResult<MyRoom | null>>;
  /** Beside "עוד סיבוב", half of the row: RowButton's compact layout (T10). Alone it takes the row. */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Home's "החדר שלי" (rooms spec 11.2 [R20], 20.3): half of the row it shares with "עוד סיבוב", a door, the title,
 * and its state ("סגור · הקש כדי לפתוח", or "פתוח · ⁦2⁩ בפנים"). Read again each time Home is shown; while I am in
 * my own room, the room's own count. A tap goes in, as "כנס לחדר".
 */
export function MyRoomButton({
  onPress,
  disabled = false,
  load = readMyRoom,
  compact = false,
  style,
  testID = 'home-my-room',
}: MyRoomButtonProps) {
  const { t } = useTranslation('rooms');
  const focused = useScreenFocused();
  const inMine = useRoomStore((s) => (s.view?.isOwner ? s.view.members.length : null));
  const [room, setRoom] = useState<MyRoom | null | undefined>(undefined);
  const [loader] = useState(() => load);
  useEffect(() => {
    if (!focused || disabled) return;
    let live = true;
    void loader().then((out) => {
      if (live && out.ok) setRoom(out.value);
    });
    return () => {
      live = false;
    };
  }, [focused, disabled, loader]);
  const shown: MyRoom | null | undefined =
    inMine !== null
      ? {
          code: room?.code ?? '',
          gameType: room?.gameType ?? 'normal',
          open: true,
          members: inMine,
          maxMembers: ROOM_RULES.maxMembers,
        }
      : room;
  return (
    <RowButton
      icon="door"
      title={t('entry.myRoom')}
      subtitle={myRoomLineOf(t, shown)}
      onPress={onPress}
      disabled={disabled}
      accessibilityHint={t('entry.enterHint')}
      compact={compact}
      style={style}
      testID={testID}
    />
  );
}
