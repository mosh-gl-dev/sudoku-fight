import { type RoomBan, type RoomsResult, roomViewOf } from '@sudoku-fight/protocol';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { DANA_ID, ME_ID, memberOf, roomStateOf } from '../../../net/testing/fakeRooms';
import { type Setup, setUp, wait } from '../../game/connection/testing/setup';
import { RoomSettingsScreen, type RoomSettingsScreenProps } from '../RoomSettingsScreen';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../../services/feedback', () => ({ cue: jest.fn() }));

/**
 * M6 (rooms spec 19.5, 7.1 [R68], 5.1; boards 16–18): the room's settings in phase A1: "נעל את החדר" at the top;
 * "חסומים" (empty, a list with "חסום" and "הוצא · עוד ⁦23⁩ שעות", "בטל" asked first for a ban and for a kick, the
 * cap); "היו כאן במפגש הזה" (empty, a list with "חסום מהחדר").
 */

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;
const NOW = 1_000_000_000;
const HOUR = 3_600_000;

let env: Setup;
beforeEach(async () => {
  env = await setUp('he');
});
afterEach(() => env.restore());

const ban = (id: string, o: Partial<RoomBan> = {}): RoomBan => ({
  playerId: id,
  name: id[0]!.toUpperCase() + id.slice(1),
  avatarId: 'av00',
  kind: 'ban',
  until: null,
  createdAt: NOW - HOUR,
  ...o,
});
const viewOf = (o: Parameters<typeof roomStateOf>[0] = {}) =>
  roomViewOf(
    roomStateOf({
      ownerId: ME_ID,
      members: [memberOf(ME_ID, { role: 'owner', ready: true })],
      left: [],
      ...o,
    }),
    NOW,
  );

function props(o: Partial<RoomSettingsScreenProps> = {}): RoomSettingsScreenProps {
  return {
    view: viewOf(),
    ownerName: 'Me',
    loadBans: jest.fn(async (): Promise<RoomsResult<RoomBan[]>> => ({ ok: true, value: [] })),
    liftBan: jest.fn(async (): Promise<RoomsResult<void>> => ({ ok: true, value: undefined })),
    onLock: jest.fn(),
    onBanLeft: jest.fn(),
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

describe('M6 the lock', () => {
  it('"נעל את החדר" at the top, a switch with its line; a tap locks', async () => {
    const { p, rerender } = await show();
    const lock = screen.getByTestId('room-settings-lock');
    expect(lock).toHaveProp('accessibilityRole', 'switch');
    expect(lock).toHaveProp('accessibilityState', { checked: false });
    expect(lock).toHaveTextContent(/נעל את החדר/);
    expect(lock).toHaveTextContent(/אף אחד חדש לא נכנס, עד שתפתח או עד שהחדר נסגר/);
    await press('room-settings-lock');
    expect(p.onLock).toHaveBeenCalledWith(true);
    await act(async () => rerender({ view: { ...viewOf(), locked: true } }));
    expect(screen.getByTestId('room-settings-lock')).toHaveProp('accessibilityState', { checked: true });
    await press('room-settings-lock');
    expect(p.onLock).toHaveBeenLastCalledWith(false);
  });

  it('my room closed: no switch, "אפשר לנעול כשהחדר פתוח"', async () => {
    await show({ view: null });
    expect(screen.queryByTestId('room-settings-lock')).toBeNull();
    expect(screen.getByTestId('room-settings-lock-closed')).toHaveTextContent(/אפשר לנעול כשהחדר פתוח/);
  });
});

describe('M6 "חסומים"', () => {
  it('empty: "לא חסמת אף אחד מהחדר", with the line on the one-tap return above it', async () => {
    await show();
    expect(screen.getByTestId('room-settings-bans-empty')).toHaveTextContent('לא חסמת אף אחד מהחדר');
    expect(screen.getByTestId('room-settings-explain')).toHaveTextContent(
      'מי שנכנס לחדר שלך בקוד חוזר אליו בהקשה אחת, כשהחדר פתוח. חסימה מהחדר מונעת את זה.',
    );
    expect(screen.getByTestId('room-settings-ban-count')).toHaveTextContent(`${iso('0')} מתוך ${iso('100')}`);
  });

  it('a list: "חסום", and a 24 h kick "הוצא · עוד ⁦23⁩ שעות"; only bans count toward the cap', async () => {
    await show({
      loadBans: async () => ({
        ok: true,
        value: [ban('troll'), ban('kofi', { kind: 'kick', until: NOW + 22.5 * HOUR })],
      }),
    });
    expect(within(screen.getByTestId('room-settings-ban-troll')).getByText('חסום')).toBeTruthy();
    expect(within(screen.getByTestId('room-settings-ban-kofi')).getByText('הוצא · עוד 23 שעות')).toBeTruthy();
    expect(screen.getByTestId('room-settings-ban-count')).toHaveTextContent(`${iso('1')} מתוך ${iso('100')}`);
    expect(screen.queryByTestId('room-settings-full')).toBeNull();
  });

  it('"בטל" on a ban asks first ("השאר חסום" gold); "בטל חסימה" lifts it and the row goes', async () => {
    const { p } = await show({ loadBans: async () => ({ ok: true, value: [ban('troll')] }) });
    await press('room-settings-lift-troll');
    const q = screen.getByTestId('room-settings-lift-question');
    expect(q).toHaveTextContent(/לבטל את החסימה של ⁨Troll⁩\?/);
    expect(q).toHaveTextContent(/אפשר יהיה להיכנס שוב לחדר שלך, עם הקוד או הקישור\./);
    expect(screen.getByTestId('room-settings-lift-question-cancel')).toHaveTextContent('השאר חסום');
    expect(screen.getByTestId('room-settings-lift-question-cancel-shadow')).toBeTruthy();
    await press('room-settings-lift-question-cancel');
    expect(p.liftBan).not.toHaveBeenCalled();
    await press('room-settings-lift-troll');
    await press('room-settings-lift-question-confirm');
    expect(p.liftBan).toHaveBeenCalledWith('troll');
    expect(screen.queryByTestId('room-settings-ban-troll')).toBeNull();
    expect(screen.getByTestId('room-settings-bans-empty')).toBeTruthy();
  });

  it('"בטל" on a kick: "לבטל את ההוצאה של Kofi?" with "השאר" and "בטל הוצאה"', async () => {
    await show({
      loadBans: async () => ({ ok: true, value: [ban('kofi', { kind: 'kick', until: NOW + HOUR })] }),
    });
    await press('room-settings-lift-kofi');
    expect(screen.getByTestId('room-settings-lift-question')).toHaveTextContent(/לבטל את ההוצאה של ⁨Kofi⁩\?/);
    expect(screen.getByTestId('room-settings-lift-question-cancel')).toHaveTextContent('השאר');
    expect(screen.getByTestId('room-settings-lift-question-confirm')).toHaveTextContent('בטל הוצאה');
  });

  it('a lift that fails says so, and the row stays', async () => {
    const toast = jest.fn();
    await show({
      toast,
      loadBans: async () => ({ ok: true, value: [ban('troll')] }),
      liftBan: async () => ({ ok: false, problem: { code: 'network' } }),
    });
    await press('room-settings-lift-troll');
    await press('room-settings-lift-question-confirm');
    expect(toast).toHaveBeenCalledWith('לא הצלחנו לבטל. נסה שוב.');
    expect(screen.getByTestId('room-settings-ban-troll')).toBeTruthy();
  });

  it('the cap full: "הגעת ל־100 חסומים…", and "חסום מהחדר" on who left is off', async () => {
    const bans = Array.from({ length: 100 }, (_, i) => ban(`p${i}`));
    await show({
      loadBans: async () => ({ ok: true, value: bans }),
      view: viewOf({ left: [{ id: DANA_ID, name: 'Dana', avatarId: 'av00' }] }),
    });
    expect(screen.getByTestId('room-settings-full')).toHaveTextContent(
      'הגעת ל־100 חסומים. בטל חסימה כדי לחסום שחקן נוסף.',
    );
    expect(screen.getByTestId(`room-settings-ban-left-${DANA_ID}`)).toBeDisabled();
  });

  it('a list that could not be read: "לא הצלחנו לטעון." and "נסה שוב"', async () => {
    const loadBans = jest
      .fn<Promise<RoomsResult<RoomBan[]>>, []>()
      .mockResolvedValueOnce({ ok: false, problem: { code: 'network' } })
      .mockResolvedValue({ ok: true, value: [] });
    await show({ loadBans });
    expect(screen.getByTestId('room-settings-bans-error')).toHaveTextContent(/לא הצלחנו לטעון\./);
    await press('room-settings-bans-retry');
    expect(screen.getByTestId('room-settings-bans-empty')).toBeTruthy();
  });
});

describe('M6 "חסומים" is read on mount and on a real change, not on every render', () => {
  it('a parent that passes a new loader on each render (each roomState) does not read the list again', async () => {
    const first = jest.fn(async (): Promise<RoomsResult<RoomBan[]>> => ({ ok: true, value: [] }));
    const { rerender } = await show({ loadBans: first });
    const later = jest.fn(async (): Promise<RoomsResult<RoomBan[]>> => ({ ok: true, value: [ban('troll')] }));
    for (const locked of [true, false, true])
      await act(async () => rerender({ loadBans: () => later(), view: { ...viewOf(), locked } }));
    await wait(0);
    expect(first).toHaveBeenCalledTimes(1);
    expect(later).not.toHaveBeenCalled();
    // A guest newly in "היו כאן": read again, with the latest loader.
    await act(async () =>
      rerender({
        loadBans: () => later(),
        view: viewOf({ left: [{ id: DANA_ID, name: 'Dana', avatarId: 'av00' }] }),
      }),
    );
    await wait(0);
    expect(later).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('room-settings-ban-troll')).toBeTruthy();
  });
});

describe('M6 "היו כאן במפגש הזה"', () => {
  it('empty: "אף אחד לא יצא מהחדר מאז שנפתח"', async () => {
    await show();
    expect(screen.getByTestId('room-settings-left-empty')).toHaveTextContent('אף אחד לא יצא מהחדר מאז שנפתח');
  });

  it('a guest who left: "חסום מהחדר", asked first ("ביטול" gold), then the ban goes', async () => {
    const { p } = await show({ view: viewOf({ left: [{ id: DANA_ID, name: 'Dana', avatarId: 'av00' }] }) });
    expect(screen.getByTestId(`room-settings-left-${DANA_ID}`)).toHaveTextContent(/Dana/);
    await press(`room-settings-ban-left-${DANA_ID}`);
    expect(screen.getByTestId('room-settings-ban-question')).toHaveTextContent(/לחסום את ⁨Dana⁩ מהחדר\?/);
    expect(screen.getByTestId('room-settings-ban-question-cancel-shadow')).toBeTruthy();
    await press('room-settings-ban-question-confirm');
    expect(p.onBanLeft).toHaveBeenCalledWith(DANA_ID);
  });

  it('English too', async () => {
    env.restore();
    env = await setUp('en');
    await show();
    expect(screen.getByTestId('room-settings-lock')).toHaveTextContent(/Lock the room/);
    expect(screen.getByTestId('room-settings-left-empty')).toHaveTextContent(
      'No one has left the room since it opened',
    );
  });
});
