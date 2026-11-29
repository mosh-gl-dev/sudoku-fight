import {
  type MyRoom,
  type RoomBan,
  type RoomsResult,
  type RoomTagline,
  roomViewOf,
} from '@sudoku-fight/protocol';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { ME_ID, memberOf, myRoomOf, roomStateOf } from '../../../net/testing/fakeRooms';
import { type Setup, setUp, wait } from '../../game/connection/testing/setup';
import { RoomSettingsScreen, type RoomSettingsScreenProps } from '../RoomSettingsScreen';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../../services/feedback', () => ({ cue: jest.fn() }));

/**
 * M17 (rooms spec 19.6, 7.1, 3.2 [R3], 3.4 [R4]; board "Room settings · Public"; D159–D161): the room's settings in
 * phase A2, the owner's. Rows in order: "נעל את החדר" first, "סגנון החדר" (a sheet of seven, the current marked; a
 * pick is saved, and a refusal says so and puts the old one back), "קוד החדר" (the code left to right, "החלף קוד"
 * asked first with "ביטול" gold and the action red; the new code from the answer, a toast; at 0 left the button is
 * off and the line says when; the server's cap answer shows the same), "חסומים · N", which opens the bans screen.
 */

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;
const NOW = 1_000_000_000;
const DAY = 86_400_000;

let env: Setup;
beforeEach(async () => {
  env = await setUp('he');
});
afterEach(() => env.restore());

const ban = (id: string, kind: RoomBan['kind'] = 'ban'): RoomBan => ({
  playerId: id,
  name: id,
  avatarId: 'av00',
  kind,
  until: kind === 'kick' ? NOW + DAY : null,
  createdAt: NOW - DAY,
});

const viewOf = (o: Parameters<typeof roomStateOf>[0] = {}) =>
  roomViewOf(
    roomStateOf({
      ownerId: ME_ID,
      code: 'K7M4QX',
      members: [memberOf(ME_ID, { role: 'owner', ready: true })],
      left: [],
      ...o,
    }),
    NOW,
  );

const ok = <T,>(value: T): RoomsResult<T> => ({ ok: true, value });

function props(o: Partial<RoomSettingsScreenProps> = {}): RoomSettingsScreenProps {
  return {
    view: viewOf(),
    ownerName: 'Me',
    loadMine: jest.fn(async () => ok<MyRoom | null>(myRoomOf({ open: true, members: 1 }))),
    loadBans: jest.fn(async () => ok<RoomBan[]>([])),
    bans: [],
    // Stage 20: the tagline goes through updateMine (setTagline is gone).
    updateMine: jest.fn(async ({ tagline }: { tagline?: RoomTagline | null }) =>
      ok(tagline == null ? myRoomOf() : myRoomOf({ tagline })),
    ),
    rotateCode: jest.fn(async () =>
      ok(myRoomOf({ code: 'P3W8NT', rotations: { left: 2, max: 3, nextAt: NOW + 30 * DAY } })),
    ),
    onLock: jest.fn(),
    onBans: jest.fn(),
    onBack: jest.fn(),
    toast: jest.fn(),
    clock: { now: () => NOW },
    ...o,
  };
}

async function show(o: Partial<RoomSettingsScreenProps> = {}) {
  const p = props(o);
  const out = await render(<RoomSettingsScreen {...p} />);
  await wait(0);
  return {
    p,
    rerender: (next: Partial<RoomSettingsScreenProps>) =>
      out.rerender(<RoomSettingsScreen {...p} {...next} />),
  };
}

const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id));
  await wait(400);
};

/** The rows' order on the screen, by their testIDs. */
const ROWS = ['room-settings-lock', 'room-settings-tagline', 'room-settings-code', 'room-settings-bans'];

describe('M17 the rows', () => {
  it('in order: the lock first, then the style, the code and "חסומים"; my room and the bans read once', async () => {
    const { p } = await show();
    const ids: string[] = [];
    const walk = (node: { props?: { testID?: string }; children?: unknown[] } | string) => {
      if (typeof node === 'string') return;
      const id = node.props?.testID;
      if (id && ROWS.includes(id) && !ids.includes(id)) ids.push(id);
      for (const c of node.children ?? []) walk(c as typeof node);
    };
    walk(screen.toJSON() as never);
    expect(ids).toEqual(ROWS);
    expect(p.loadMine).toHaveBeenCalledTimes(1);
    expect(p.loadBans).toHaveBeenCalledTimes(1);
  });

  it('"נעל את החדר" is a switch with its line; a tap locks, and again unlocks', async () => {
    const { p, rerender } = await show();
    const lock = screen.getByTestId('room-settings-lock');
    expect(lock).toHaveProp('accessibilityRole', 'switch');
    expect(lock).toHaveTextContent(/נעל את החדר/);
    expect(lock).toHaveTextContent(/אף אחד חדש לא נכנס, עד שתפתח או עד שהחדר נסגר/);
    await press('room-settings-lock');
    expect(p.onLock).toHaveBeenCalledWith(true);
    await act(async () => rerender({ view: { ...viewOf(), locked: true } }));
    expect(screen.getByTestId('room-settings-lock')).toHaveProp('accessibilityState', { checked: true });
    await press('room-settings-lock');
    expect(p.onLock).toHaveBeenLastCalledWith(false);
  });

  it('my room closed: no switch, "אפשר לנעול כשהחדר פתוח"; the code still shows (from my room)', async () => {
    await show({ view: null });
    expect(screen.queryByTestId('room-settings-lock')).toBeNull();
    expect(screen.getByTestId('room-settings-lock-closed')).toHaveTextContent(/אפשר לנעול כשהחדר פתוח/);
    expect(screen.getByTestId('room-settings-code-text')).toHaveTextContent(iso('K7M 4QX'));
  });

  it('my room that could not be read: "לא הצלחנו לטעון." and "נסה שוב"; "חסומים" stays reachable', async () => {
    const loadMine = jest
      .fn<Promise<RoomsResult<MyRoom | null>>, []>()
      .mockResolvedValueOnce({ ok: false, problem: { code: 'network' } })
      .mockResolvedValue(ok(myRoomOf()));
    const { p } = await show({ loadMine, bans: [ban('troll')] });
    expect(screen.getByTestId('room-settings-mine-error')).toHaveTextContent(/לא הצלחנו לטעון\./);
    // Only the rows of my room are in error: "חסומים · N" is there, and opens its screen.
    expect(screen.queryByTestId('room-settings-tagline')).toBeNull();
    expect(screen.getByTestId('room-settings-bans-value')).toHaveTextContent(iso('1'));
    await press('room-settings-bans');
    expect(p.onBans).toHaveBeenCalledTimes(1);
    await press('room-settings-mine-retry');
    expect(screen.getByTestId('room-settings-tagline')).toBeTruthy();
    expect(loadMine).toHaveBeenCalledTimes(2);
  });
});

describe('M17 "סגנון החדר"', () => {
  it('none: "ללא"; the sheet has seven radio rows, the current one marked', async () => {
    await show();
    expect(screen.getByTestId('room-settings-tagline-value')).toHaveTextContent('ללא');
    await press('room-settings-tagline');
    const sheet = screen.getByTestId('tagline-sheet');
    const radios = within(sheet).getAllByRole('radio');
    expect(radios.map((r) => r.props.accessibilityLabel)).toEqual([
      'ללא',
      'כולם מוזמנים',
      'משחקים ברצינות',
      'בשביל הכיף',
      'מתחילים',
      'מהירים בלבד',
      'בלי דיבורים',
    ]);
    expect(screen.getByTestId('tagline-sheet-none')).toHaveProp('accessibilityState', { checked: true });
  });

  it('a pick is saved and shown ("בשביל הכיף")', async () => {
    const { p } = await show();
    await press('room-settings-tagline');
    await press('tagline-sheet-forFun');
    expect(p.updateMine).toHaveBeenCalledWith({ tagline: 'forFun' });
    expect(screen.getByTestId('room-settings-tagline-value')).toHaveTextContent('בשביל הכיף');
    // Back to none.
    await press('room-settings-tagline');
    expect(screen.getByTestId('tagline-sheet-forFun')).toHaveProp('accessibilityState', { checked: true });
    await press('tagline-sheet-none');
    expect(p.updateMine).toHaveBeenLastCalledWith({ tagline: null });
    expect(screen.getByTestId('room-settings-tagline-value')).toHaveTextContent('ללא');
  });

  it('the current one picked again: nothing is sent', async () => {
    const { p } = await show({ loadMine: async () => ok(myRoomOf({ tagline: 'quiet' })) });
    expect(screen.getByTestId('room-settings-tagline-value')).toHaveTextContent('בלי דיבורים');
    await press('room-settings-tagline');
    await press('tagline-sheet-quiet');
    expect(p.updateMine).not.toHaveBeenCalled();
  });

  it('a refusal: the toast, and the old value back', async () => {
    const { p } = await show({
      loadMine: async () => ok(myRoomOf({ tagline: 'serious' })),
      updateMine: async () => ({ ok: false, problem: { code: 'network' } }),
    });
    await press('room-settings-tagline');
    await press('tagline-sheet-beginners');
    expect(p.toast).toHaveBeenCalledWith('לא הצלחנו לשמור את הסגנון. נסה שוב.', 'error');
    expect(screen.getByTestId('room-settings-tagline-value')).toHaveTextContent('משחקים ברצינות');
  });
});

describe('M17 "קוד החדר" and "החלף קוד"', () => {
  it('the code left to right, and the rotations left in 30 days', async () => {
    await show();
    const code = screen.getByTestId('room-settings-code-text');
    expect(code).toHaveTextContent(iso('K7M 4QX'));
    expect(code).toHaveStyle({ writingDirection: 'ltr' });
    expect(screen.getByTestId('room-settings-code-line')).toHaveTextContent(
      'נשארו 3 החלפות ב־30 הימים הקרובים',
    );
    expect(screen.getByTestId('room-settings-rotate')).toBeEnabled();
  });

  it('"החלף קוד" asks first ("ביטול" gold, the action red); "ביטול" changes nothing', async () => {
    const { p } = await show();
    await press('room-settings-rotate');
    const q = screen.getByTestId('room-settings-rotate-question');
    expect(q).toHaveTextContent(/להחליף את קוד החדר\?/);
    expect(q).toHaveTextContent(/הקוד והקישור הישנים יפסיקו לעבוד מיד/);
    expect(screen.getByTestId('room-settings-rotate-question-cancel')).toHaveTextContent('ביטול');
    expect(screen.getByTestId('room-settings-rotate-question-cancel-shadow')).toBeTruthy();
    expect(screen.getByTestId('room-settings-rotate-question-confirm')).toHaveTextContent('החלף קוד');
    await press('room-settings-rotate-question-cancel');
    expect(p.rotateCode).not.toHaveBeenCalled();
  });

  it('confirmed: the new code, the line, and "הקוד הוחלף…"', async () => {
    const { p } = await show();
    await press('room-settings-rotate');
    await press('room-settings-rotate-question-confirm');
    expect(p.rotateCode).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('room-settings-code-text')).toHaveTextContent(iso('P3W 8NT'));
    expect(screen.getByTestId('room-settings-code-line')).toHaveTextContent(
      'נשארו 2 החלפות ב־30 הימים הקרובים',
    );
    expect(p.toast).toHaveBeenCalledWith('הקוד הוחלף. הקוד והקישור הישנים כבר לא עובדים.', 'success');
  });

  it('none left: the button is off, and the line says when ("בעוד 12 ימים")', async () => {
    await show({
      loadMine: async () => ok(myRoomOf({ rotations: { left: 0, max: 3, nextAt: NOW + 11.5 * DAY } })),
    });
    expect(screen.getByTestId('room-settings-rotate')).toBeDisabled();
    expect(screen.getByTestId('room-settings-code-line')).toHaveTextContent('אפשר להחליף שוב בעוד 12 ימים');
  });

  it('the server says the cap (429, cap codeRotations): the toast, the button off, the line from Retry-After', async () => {
    const { p } = await show({
      rotateCode: async () => ({
        ok: false,
        problem: { code: 'tooManyRequests', cap: 'codeRotations', retryAfterSec: 2 * 86_400 - 60 },
      }),
    });
    await press('room-settings-rotate');
    await press('room-settings-rotate-question-confirm');
    expect(p.toast).toHaveBeenCalledWith('אין עוד החלפות קוד כרגע.', 'error');
    expect(screen.getByTestId('room-settings-rotate')).toBeDisabled();
    expect(screen.getByTestId('room-settings-code-line')).toHaveTextContent('אפשר להחליף שוב בעוד יומיים');
    expect(screen.getByTestId('room-settings-code-text')).toHaveTextContent(iso('K7M 4QX'));
  });

  it('another refusal (the rate limit, no connection): "לא הצלחנו להחליף את הקוד", the code as it was', async () => {
    const { p } = await show({
      rotateCode: async () => ({ ok: false, problem: { code: 'tooManyRequests', retryAfterSec: 30 } }),
    });
    await press('room-settings-rotate');
    await press('room-settings-rotate-question-confirm');
    expect(p.toast).toHaveBeenCalledWith('לא הצלחנו להחליף את הקוד. נסה שוב.', 'error');
    expect(screen.getByTestId('room-settings-rotate')).toBeEnabled();
  });
});

describe('M17 "חסומים · N"', () => {
  it('the count of rows in force, kicks included; a tap opens the bans screen', async () => {
    const { p } = await show({ bans: [ban('troll'), ban('kofi', 'kick'), ban('zoe')] });
    const row = screen.getByTestId('room-settings-bans');
    expect(row).toHaveTextContent(/חסומים/);
    expect(row).toHaveTextContent(/וגם מי שהוצא מהחדר לזמן קצוב/);
    expect(screen.getByTestId('room-settings-bans-value')).toHaveTextContent(iso('3'));
    expect(row).toHaveProp('accessibilityLabel', `חסומים · ${iso('3')}`);
    await press('room-settings-bans');
    expect(p.onBans).toHaveBeenCalledTimes(1);
  });

  it('not read yet: no number', async () => {
    await show({ bans: null });
    expect(screen.queryByTestId('room-settings-bans-value')).toBeNull();
  });
});

describe('M17 English', () => {
  it('the rows in English', async () => {
    env.restore();
    env = await setUp('en');
    await show({ loadMine: async () => ok(myRoomOf({ tagline: 'forFun' })) });
    expect(screen.getByTestId('room-settings-tagline')).toHaveTextContent(/Room style/);
    expect(screen.getByTestId('room-settings-tagline-value')).toHaveTextContent('Just for fun');
    expect(screen.getByTestId('room-settings-code-line')).toHaveTextContent(
      '3 changes left in the next 30 days',
    );
    expect(screen.getByTestId('room-settings-rotate')).toHaveTextContent('Change code');
  });
});
