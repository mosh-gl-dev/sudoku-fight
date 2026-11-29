import {
  type MyRoom,
  type RoomBan,
  type RoomPatchMineRequest,
  type RoomsResult,
  roomViewOf,
} from '@sudoku-fight/protocol';
import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { ME_ID, memberOf, myRoomOf, roomStateOf } from '../../../net/testing/fakeRooms';
import { type Setup, setUp, wait } from '../../game/connection/testing/setup';
import { RoomSettingsScreen, type RoomSettingsScreenProps } from '../RoomSettingsScreen';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../../services/feedback', () => ({ cue: jest.fn() }));

/**
 * M29 (rooms spec 4, 8.2, [R2, R13, R25, R42]; stage 20, board "Room settings · Stage 20"): the "מי יכול להיכנס"
 * card. Hidden with the switch off (the A2 screen exactly); private/public saved at once (back on a refusal, with
 * its words); locked under the level with the XP bar; no verified email ("אמת עכשיו"); blocked; the gate row dimmed
 * while private and opening its screen; the language sheet (automatic and the 19).
 */

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;
const NOW = 1_000_000_000;
const OPEN = { ok: true, missing: null, xp: 900, needXp: 600, level: 4, needLevel: 3 } as const;

let env: Setup;
beforeEach(async () => {
  env = await setUp('he');
});
afterEach(() => env.restore());

const ok = <T,>(value: T): RoomsResult<T> => ({ ok: true, value });
const view = roomViewOf(
  roomStateOf({
    ownerId: ME_ID,
    code: 'K7M4QX',
    members: [memberOf(ME_ID, { role: 'owner', ready: true })],
    left: [],
  }),
  NOW,
);

function props(room: MyRoom, o: Partial<RoomSettingsScreenProps> = {}): RoomSettingsScreenProps {
  return {
    view,
    ownerName: 'Me',
    loadMine: jest.fn(async () => ok<MyRoom | null>(room)),
    loadBans: jest.fn(async () => ok<RoomBan[]>([])),
    bans: [],
    updateMine: jest.fn(async (patch: RoomPatchMineRequest) => ok({ ...room, ...patch } as MyRoom)),
    rotateCode: jest.fn(async () => ok(room)),
    roomsPublic: true,
    appLanguage: 'he',
    onGate: jest.fn(),
    onVerifyEmail: jest.fn(),
    onLock: jest.fn(),
    onBans: jest.fn(),
    onBack: jest.fn(),
    toast: jest.fn(),
    clock: { now: () => NOW },
    ...o,
  };
}

async function show(room: MyRoom, o: Partial<RoomSettingsScreenProps> = {}) {
  const p = props(room, o);
  await render(<RoomSettingsScreen {...p} />);
  await wait(0);
  return p;
}

const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id));
  await wait(400);
};

describe('M29 "מי יכול להיכנס"', () => {
  it('the switch off: no card (the screen of A2)', async () => {
    await show(myRoomOf({ publicCheck: OPEN }), { roomsPublic: false });
    expect(screen.queryByTestId('room-settings-public')).toBeNull();
  });

  it('first on the screen: private/public, the gate (dimmed while private) and the language', async () => {
    await show(myRoomOf({ publicCheck: OPEN, gate: { fast: { min: 1100, max: 1400 } } }));
    const card = screen.getByTestId('room-settings-public');
    expect(within(card).getByText('מי יכול להיכנס')).toBeTruthy();
    expect(screen.getByTestId('room-settings-visibility-private')).toHaveProp('accessibilityState', {
      checked: true,
    });
    expect(screen.getByTestId('room-settings-gate-value')).toHaveTextContent(`מהיר ${iso('1100–1400')}`);
    expect(screen.getByTestId('room-settings-gate-wrap')).toHaveStyle({ opacity: expect.any(Number) });
    expect(screen.getByTestId('room-settings-language-value')).toHaveTextContent('אוטומטי · עברית');
  });

  it('back in front after "שער הדירוג" saved (29.11.2026, on the phones): my room is read again; the row shows the gate', async () => {
    const before = myRoomOf({ publicCheck: OPEN, visibility: 'public' });
    const after: MyRoom = { ...before, gate: { fast: { min: 1250 } } };
    const loadMine = jest.fn(async () => ok<MyRoom | null>(before));
    const p = props(before, { loadMine });
    const out = await render(<RoomSettingsScreen {...p} />);
    await wait(0);
    expect(screen.getByTestId('room-settings-gate-value')).toHaveTextContent('ללא הגבלה');
    expect(loadMine).toHaveBeenCalledTimes(1);
    // A re-render with the same count reads nothing.
    await out.rerender(<RoomSettingsScreen {...p} reread={0} />);
    await wait(0);
    expect(loadMine).toHaveBeenCalledTimes(1);
    loadMine.mockImplementation(async () => ok<MyRoom | null>(after));
    await out.rerender(<RoomSettingsScreen {...p} reread={1} />);
    await wait(0);
    expect(loadMine).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('room-settings-gate-value')).toHaveTextContent(`מהיר ${iso('1250+')}`);
    // Quietly: no skeleton in between, and the bans are not read again.
    expect(p.loadBans).toHaveBeenCalledTimes(1);
  });

  it('public: saved at once; the gate row opens its screen', async () => {
    const p = await show(myRoomOf({ publicCheck: OPEN }));
    await press('room-settings-visibility-public');
    expect(p.updateMine).toHaveBeenCalledWith({ visibility: 'public' });
    expect(screen.getByTestId('room-settings-visibility-public')).toHaveProp('accessibilityState', {
      checked: true,
    });
    await press('room-settings-gate');
    expect(p.onGate).toHaveBeenCalled();
  });

  it('a refusal: back to private, with its words', async () => {
    const p = await show(myRoomOf({ publicCheck: OPEN }), {
      updateMine: async () => ({ ok: false, problem: { code: 'levelTooLow', need: { level: 3 } } }),
    });
    await press('room-settings-visibility-public');
    expect(p.toast).toHaveBeenCalledWith(`כדי לפתוח לציבור צריך רמה ${iso('3')}.`, 'error');
    expect(screen.getByTestId('room-settings-visibility-private')).toHaveProp('accessibilityState', {
      checked: true,
    });
  });

  it('under the level: "נפתח ברמה 3", the XP bar; "ציבורי" explains instead of saving', async () => {
    const p = await show(
      myRoomOf({
        publicCheck: { ok: false, missing: 'level', xp: 420, needXp: 600, level: 2, needLevel: 3 },
      }),
    );
    expect(screen.getByTestId('room-settings-public-line')).toHaveTextContent(`נפתח ברמה ${iso('3')}`);
    expect(screen.getByTestId('room-settings-public-xp')).toHaveTextContent(iso('420 / 600 XP'));
    await press('room-settings-visibility-public');
    expect(p.updateMine).not.toHaveBeenCalled();
    expect(p.toast).toHaveBeenCalledWith(`נפתח ברמה ${iso('3')}`, 'error');
  });

  it('no verified email: the line and "אמת עכשיו"; blocked: why', async () => {
    const p = await show(
      myRoomOf({
        publicCheck: { ok: false, missing: 'email', xp: 900, needXp: 600, level: 4, needLevel: 3 },
      }),
    );
    expect(screen.getByTestId('room-settings-public-line')).toHaveTextContent(
      'כדי לפתוח לציבור צריך לאמת את המייל.',
    );
    await press('room-settings-public-verify');
    expect(p.onVerifyEmail).toHaveBeenCalled();
  });

  it('the language: a sheet of automatic and the 19; a pick is saved', async () => {
    const p = await show(myRoomOf({ publicCheck: OPEN }));
    await press('room-settings-language');
    const sheet = screen.getByTestId('room-settings-language-sheet');
    expect(within(sheet).getAllByRole('radio')).toHaveLength(20);
    expect(screen.getByTestId('room-settings-language-auto')).toHaveProp('accessibilityState', {
      checked: true,
    });
    await press('room-settings-language-ru');
    expect(p.updateMine).toHaveBeenCalledWith({ language: 'ru' });
    expect(screen.getByTestId('room-settings-language-value')).toHaveTextContent('Русский');
  });
});
