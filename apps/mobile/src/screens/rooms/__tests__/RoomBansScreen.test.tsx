import { type RoomBan, type RoomsResult, roomViewOf } from '@sudoku-fight/protocol';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { DANA_ID, ME_ID, memberOf, roomStateOf } from '../../../net/testing/fakeRooms';
import { type Setup, setUp, wait } from '../../game/connection/testing/setup';
import { RoomBansScreen, type RoomBansScreenProps } from '../RoomBansScreen';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../../services/feedback', () => ({ cue: jest.fn() }));

/**
 * M18 (rooms spec 19.6, 7.1 [R68], 5.1; boards 16–18; D161): "חסומים", a screen of its own since A2, with the A1
 * cases of M6 moved as they were: "חסומים" (empty, a list with "חסום" and "הוצא · עוד ⁦23⁩ שעות", "בטל" asked first
 * for a ban and for a kick, the cap); "היו כאן במפגש הזה" (empty, a list with "חסום מהחדר"). New in A2: the list
 * the settings read a moment ago is drawn at once, not read again.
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

function props(o: Partial<RoomBansScreenProps> = {}): RoomBansScreenProps {
  return {
    view: viewOf(),
    ownerName: 'Me',
    loadBans: jest.fn(async (): Promise<RoomsResult<RoomBan[]>> => ({ ok: true, value: [] })),
    liftBan: jest.fn(async (): Promise<RoomsResult<void>> => ({ ok: true, value: undefined })),
    onBanLeft: jest.fn(),
    onBack: jest.fn(),
    toast: jest.fn(),
    clock: { now: () => NOW },
    ...o,
  };
}

async function show(o: Partial<RoomBansScreenProps> = {}) {
  const p = props(o);
  const out = await render(<RoomBansScreen {...p} />);
  await wait(0);
  return {
    p,
    rerender: (next: Partial<RoomBansScreenProps>) => out.rerender(<RoomBansScreen {...p} {...next} />),
  };
}

const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id));
  await wait(400);
};

describe('M18 "חסומים"', () => {
  it('empty: "לא חסמת אף אחד מהחדר", with the line on the one-tap return above it', async () => {
    await show();
    expect(screen.getByTestId('room-bans-bans-empty')).toHaveTextContent('לא חסמת אף אחד מהחדר');
    expect(screen.getByTestId('room-bans-explain')).toHaveTextContent(
      'מי שנכנס לחדר שלך בקוד חוזר אליו בהקשה אחת, כשהחדר פתוח. חסימה מהחדר מונעת את זה.',
    );
    expect(screen.getByTestId('room-bans-ban-count')).toHaveTextContent(`${iso('0')} מתוך ${iso('100')}`);
  });

  it('a list: "חסום", and a 24 h kick "הוצא · עוד ⁦23⁩ שעות"; only bans count toward the cap', async () => {
    await show({
      loadBans: async () => ({
        ok: true,
        value: [ban('troll'), ban('kofi', { kind: 'kick', until: NOW + 22.5 * HOUR })],
      }),
    });
    expect(within(screen.getByTestId('room-bans-ban-troll')).getByText('חסום')).toBeTruthy();
    expect(within(screen.getByTestId('room-bans-ban-kofi')).getByText('הוצא · עוד 23 שעות')).toBeTruthy();
    expect(screen.getByTestId('room-bans-ban-count')).toHaveTextContent(`${iso('1')} מתוך ${iso('100')}`);
    expect(screen.queryByTestId('room-bans-full')).toBeNull();
  });

  it('"בטל" on a ban asks first ("השאר חסום" gold); "בטל חסימה" lifts it and the row goes', async () => {
    const { p } = await show({ loadBans: async () => ({ ok: true, value: [ban('troll')] }) });
    await press('room-bans-lift-troll');
    const q = screen.getByTestId('room-bans-lift-question');
    expect(q).toHaveTextContent(/לבטל את החסימה של ⁨Troll⁩\?/);
    expect(q).toHaveTextContent(/אפשר יהיה להיכנס שוב לחדר שלך, עם הקוד או הקישור\./);
    expect(screen.getByTestId('room-bans-lift-question-cancel')).toHaveTextContent('השאר חסום');
    expect(screen.getByTestId('room-bans-lift-question-cancel-shadow')).toBeTruthy();
    await press('room-bans-lift-question-cancel');
    expect(p.liftBan).not.toHaveBeenCalled();
    await press('room-bans-lift-troll');
    await press('room-bans-lift-question-confirm');
    expect(p.liftBan).toHaveBeenCalledWith('troll');
    expect(screen.queryByTestId('room-bans-ban-troll')).toBeNull();
    expect(screen.getByTestId('room-bans-bans-empty')).toBeTruthy();
  });

  it('"בטל" on a kick: "לבטל את ההוצאה של Kofi?" with "השאר" and "בטל הוצאה"', async () => {
    await show({
      loadBans: async () => ({ ok: true, value: [ban('kofi', { kind: 'kick', until: NOW + HOUR })] }),
    });
    await press('room-bans-lift-kofi');
    expect(screen.getByTestId('room-bans-lift-question')).toHaveTextContent(/לבטל את ההוצאה של ⁨Kofi⁩\?/);
    expect(screen.getByTestId('room-bans-lift-question-cancel')).toHaveTextContent('השאר');
    expect(screen.getByTestId('room-bans-lift-question-confirm')).toHaveTextContent('בטל הוצאה');
  });

  it('a lift that fails says so, and the row stays', async () => {
    const toast = jest.fn();
    await show({
      toast,
      loadBans: async () => ({ ok: true, value: [ban('troll')] }),
      liftBan: async () => ({ ok: false, problem: { code: 'network' } }),
    });
    await press('room-bans-lift-troll');
    await press('room-bans-lift-question-confirm');
    expect(toast).toHaveBeenCalledWith('לא הצלחנו לבטל. נסה שוב.');
    expect(screen.getByTestId('room-bans-ban-troll')).toBeTruthy();
  });

  it('the cap full: "הגעת ל־100 חסומים…", and "חסום מהחדר" on who left is off', async () => {
    const bans = Array.from({ length: 100 }, (_, i) => ban(`p${i}`));
    await show({
      loadBans: async () => ({ ok: true, value: bans }),
      view: viewOf({ left: [{ id: DANA_ID, name: 'Dana', avatarId: 'av00' }] }),
    });
    expect(screen.getByTestId('room-bans-full')).toHaveTextContent(
      'הגעת ל־100 חסומים. בטל חסימה כדי לחסום שחקן נוסף.',
    );
    expect(screen.getByTestId(`room-bans-ban-left-${DANA_ID}`)).toBeDisabled();
  });

  it('a list that could not be read: "לא הצלחנו לטעון." and "נסה שוב"', async () => {
    const loadBans = jest
      .fn<Promise<RoomsResult<RoomBan[]>>, []>()
      .mockResolvedValueOnce({ ok: false, problem: { code: 'network' } })
      .mockResolvedValue({ ok: true, value: [] });
    await show({ loadBans });
    expect(screen.getByTestId('room-bans-bans-error')).toHaveTextContent(/לא הצלחנו לטעון\./);
    await press('room-bans-bans-retry');
    expect(screen.getByTestId('room-bans-bans-empty')).toBeTruthy();
  });
});

describe('M18 "חסומים" is read on mount and on a real change, not on every render', () => {
  it('the list the settings read a moment ago is drawn at once, with no read', async () => {
    const loadBans = jest.fn(async (): Promise<RoomsResult<RoomBan[]>> => ({ ok: true, value: [] }));
    await show({ loadBans, initial: [ban('troll')] });
    expect(loadBans).not.toHaveBeenCalled();
    expect(screen.getByTestId('room-bans-ban-troll')).toBeTruthy();
    expect(screen.getByTestId('room-bans-ban-count')).toHaveTextContent(`${iso('1')} מתוך ${iso('100')}`);
  });

  it('the header says "חסומים" and whose room it is', async () => {
    await show({ ownerName: 'Dana' });
    expect(screen.getByTestId('room-bans-screen')).toHaveTextContent(/חסומים/);
    expect(screen.getByTestId('room-bans-screen')).toHaveTextContent(/החדר של ⁨Dana⁩/);
  });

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
    expect(screen.getByTestId('room-bans-ban-troll')).toBeTruthy();
  });
});

describe('M18 "היו כאן במפגש הזה"', () => {
  it('empty: "אף אחד לא יצא מהחדר מאז שנפתח"', async () => {
    await show();
    expect(screen.getByTestId('room-bans-left-empty')).toHaveTextContent('אף אחד לא יצא מהחדר מאז שנפתח');
  });

  it('a guest who left: "חסום מהחדר", asked first ("ביטול" gold), then the ban goes', async () => {
    const { p } = await show({ view: viewOf({ left: [{ id: DANA_ID, name: 'Dana', avatarId: 'av00' }] }) });
    expect(screen.getByTestId(`room-bans-left-${DANA_ID}`)).toHaveTextContent(/Dana/);
    await press(`room-bans-ban-left-${DANA_ID}`);
    expect(screen.getByTestId('room-bans-ban-question')).toHaveTextContent(/לחסום את ⁨Dana⁩ מהחדר\?/);
    expect(screen.getByTestId('room-bans-ban-question-cancel-shadow')).toBeTruthy();
    await press('room-bans-ban-question-confirm');
    expect(p.onBanLeft).toHaveBeenCalledWith(DANA_ID);
  });

  it('English too', async () => {
    env.restore();
    env = await setUp('en');
    await show();
    expect(screen.getByTestId('room-bans-screen')).toHaveTextContent(/Banned/);
    expect(screen.getByTestId('room-bans-left-empty')).toHaveTextContent(
      'No one has left the room since it opened',
    );
  });
});
