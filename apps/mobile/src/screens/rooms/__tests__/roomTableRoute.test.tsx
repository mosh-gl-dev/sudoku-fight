// First: expo-router's testing library swaps Reanimated for its old mock (no useReducedMotion), unless the real
// module is already in place as the mock (see the jest.mock below).
import 'react-native-reanimated';
import { type Href, router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Share, Text } from 'react-native';

import RoomTableRoute from '../../../../app/room/index';
import RoomBansRoute from '../../../../app/room/bans';
import RoomSettingsRoute from '../../../../app/room/settings';
import { ROOMS_UI } from '../../../config/rooms';
import { useGameStore } from '../../../game/gameStore';
import i18n from '../../../i18n';
import { friendsRoomSceneOf } from '../../../music/musicModel';
import { useMusicScenes } from '../../../music/musicScene';
import { track } from '../../../services/analytics';
import {
  DANA_ID,
  FakeRoomsServer,
  fakeRoomHost,
  flush,
  ME_ID,
  memberOf,
  reservationOf,
} from '../../../net/testing/fakeRooms';
import { setRoomStoreHost, useRoomStore } from '../../../state/roomStore';
import { useScreenAwake } from '../../../state/screenAwake';
import { useSettings } from '../../../state/settings';

jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated'));
jest.mock('../../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('../../../services/feedback', () => ({ cue: jest.fn() }));

/**
 * The table's route (app/room/index.tsx; rooms spec 17.5, 11.1, 9.7) on the room store with a fake server: "כנס
 * לחדר" enters my own room as the screen opens; an `inRoom` answer asks "לצאת מהחדר של Dana ולהיכנס לחדר שלך?"
 * first (M9); the room's music is friendsRoomSceneOf's (M15); a gameTicket takes the player to the game at GO;
 * "יציאה" leaves the room.
 */

jest.setTimeout(30_000);

let rooms: FakeRoomsServer;

const ROUTES = {
  index: () => <Text testID="stub-home">home</Text>,
  modes: () => <Text testID="stub-modes">modes</Text>,
  'room/index': RoomTableRoute,
  'room/settings': RoomSettingsRoute,
  'room/bans': RoomBansRoute,
  game: () => <Text testID="stub-game">game</Text>,
};

/**
 * A dialog's exit (reduced motion: a short fade), and what its answer does after it (components/ui/afterExit.ts).
 * renderRouter runs on Jest's fake timers.
 */
async function settle(ms = 600) {
  for (let left = ms; left > 0; left -= 50)
    await act(async () => {
      jest.advanceTimersByTime(50);
      await flush(10);
    });
}

/** In Dana's room by code, its table shown. */
async function atDanasTable() {
  rooms.answerAlways('enterMine', null);
  const app = await open('/');
  await act(async () => {
    await useRoomStore.getState().joinByCode('K7M4QX');
    await flush(5);
  });
  await act(async () => {
    rooms.last!.state({ code: 'K7M4QX' });
    await flush(5);
  });
  await act(async () => router.push('/room' as Href));
  await waitFor(() => expect(screen.getByTestId('room-title')).toHaveTextContent('החדר של ⁨Dana⁩'));
  return app;
}

async function open(url = '/room?enter=mine') {
  const app = renderRouter(ROUTES, { initialUrl: url });
  await app;
  await act(async () => flush(10));
  return { pathname: () => app.getPathname() };
}

/** The server's roomState for my own room (me the owner, Dana a guest). */
async function myRoomState(o: Parameters<FakeRoomsServer['connections'][number]['state']>[0] = {}) {
  await act(async () => {
    rooms.last!.state({
      ownerId: ME_ID,
      code: 'K7M4QX',
      members: [memberOf(ME_ID, { role: 'owner', ready: true }), memberOf(DANA_ID, { ready: true })],
      ...o,
    });
    await flush(5);
  });
}

beforeEach(async () => {
  await i18n.changeLanguage('he');
  useSettings.setState({ reduceMotion: 'on', sound: false, haptics: false });
  rooms = new FakeRoomsServer();
  setRoomStoreHost(() => fakeRoomHost(rooms, { clock: { now: Date.now() } }).host);
  useRoomStore.getState().reset();
  useMusicScenes.setState({ claims: {} });
  useScreenAwake.setState({ roomIdle: false });
  // The room's game is the game store's (its own tests); here only that it was asked for.
  useGameStore.setState({ startOnline: jest.fn() } as never);
});
afterEach(() => {
  setRoomStoreHost(null);
  useRoomStore.getState().reset();
});

describe('"כנס לחדר" (rooms spec 11.1)', () => {
  it('enters my own room as the screen opens; the table draws it', async () => {
    await open();
    expect(rooms.calls.map((c) => c.route)).toEqual(['enterMine']);
    await myRoomState();
    await waitFor(() => expect(screen.getByTestId('room-title')).toHaveTextContent('החדר של ⁨Me⁩'));
    expect(screen.getByTestId('room-settings')).toBeTruthy();
  });

  it('M9 a guest elsewhere: "לצאת מהחדר של Dana ולהיכנס לחדר שלך?"; yes goes in with leaveRoom', async () => {
    rooms.refuse('enterMine', {
      code: 'inRoom',
      place: { kind: 'room', role: 'guest', owner: { name: 'Dana', avatarId: 'av00', country: null } },
    });
    await open();
    await waitFor(() =>
      expect(screen.getByTestId('in-room-question')).toHaveTextContent(
        /לצאת מהחדר של ⁨Dana⁩ ולהיכנס לחדר שלך\?/,
      ),
    );
    await act(async () => fireEvent.press(screen.getByTestId('in-room-question-confirm')));
    await act(async () => flush(10));
    // The answer runs once the question has left the screen.
    expect(rooms.calls).toHaveLength(1);
    await settle();
    expect(rooms.calls.map((c) => [c.route, (c.body as { leaveRoom?: boolean }).leaveRoom])).toEqual([
      ['enterMine', undefined],
      ['enterMine', true],
    ]);
  });

  it('M9 "הישאר" with no room on this phone: nowhere until the question has left the screen; then back', async () => {
    rooms.refuse('enterMine', {
      code: 'inRoom',
      place: { kind: 'room', role: 'guest', owner: { name: 'Dana', avatarId: 'av00', country: null } },
    });
    const app = await open('/');
    await act(async () => router.push('/room?enter=mine' as Href));
    await waitFor(() => expect(screen.getByTestId('in-room-question')).toBeTruthy());
    // The way back runs once the question has left the screen (afterExit.ts), never as it closes.
    const questionUp: boolean[] = [];
    const back = router.back.bind(router);
    const spy = jest.spyOn(router, 'back').mockImplementation(() => {
      questionUp.push(screen.queryByTestId('in-room-question') !== null);
      back();
    });
    try {
      await act(async () => fireEvent.press(screen.getByTestId('in-room-question-cancel')));
      await settle();
      await waitFor(() => expect(app.pathname()).toBe('/'));
    } finally {
      spy.mockRestore();
    }
    expect(questionUp).toEqual([false]);
    expect(rooms.calls.map((c) => c.route)).toEqual(['enterMine']);
  });

  it('M9 "הישאר" at the table of the room this phone is in: the table stays, the question gone', async () => {
    const app = await atDanasTable();
    rooms.refuse('enterMine', {
      code: 'inRoom',
      place: { kind: 'room', role: 'guest', owner: { name: 'Dana', avatarId: 'av00', country: null } },
    });
    await act(async () => router.push('/room?enter=mine' as Href));
    await waitFor(() => expect(screen.getByTestId('in-room-question')).toBeTruthy());
    await act(async () => fireEvent.press(screen.getByTestId('in-room-question-cancel')));
    await settle();
    expect(screen.queryByTestId('in-room-question')).toBeNull();
    expect(app.pathname()).toBe('/room');
    expect(screen.getAllByTestId('room-title').at(-1)).toHaveTextContent('החדר של ⁨Dana⁩');
    expect(rooms.last!.left).toBe(false);
  });

  it('a refusal is said, with "לבית"', async () => {
    rooms.refuse('enterMine', { code: 'suspended' });
    await open();
    await waitFor(() => expect(screen.getByTestId('room-entry-state')).toHaveTextContent(/החשבון שלך מושעה/));
    expect(screen.queryByTestId('room-entry-retry')).toBeNull();
  });
});

describe('M17, M18 the settings and "חסומים" over the live table', () => {
  it('my room and "חסומים" are read once, not again on every roomState (GET bans shares a small limit with "בטל")', async () => {
    const app = await open();
    await myRoomState();
    await act(async () => router.push('/room/settings' as Href));
    await act(async () => flush(10));
    expect(app.pathname()).toBe('/room/settings');
    expect(screen.getByTestId('room-settings-lock')).toBeTruthy();
    // Ready toggles, an arrival, the lock, the keep-alive: each a roomState, each a new render.
    for (const ready of [false, true, false]) await myRoomState({ locked: !ready });
    await myRoomState({
      members: [
        memberOf(ME_ID, { role: 'owner', ready: true }),
        memberOf(DANA_ID, { ready: true }),
        memberOf('avi', { ready: false }),
      ],
    });
    await act(async () => flush(10));
    expect(rooms.calls.filter((c) => c.route === 'bans')).toHaveLength(1);
    expect(rooms.calls.filter((c) => c.route === 'mine')).toHaveLength(1);
    expect(screen.getByTestId('room-settings-bans-value')).toHaveTextContent('⁦0⁩');
  });

  it('"חסומים · N" opens the bans screen with the list just read (no read); a new guest in "היו כאן" reads it again', async () => {
    rooms.bansValue = [
      { playerId: 'troll', name: 'Troll', avatarId: 'av00', kind: 'ban', until: null, createdAt: 1 },
    ];
    const app = await open();
    await myRoomState();
    await act(async () => router.push('/room/settings' as Href));
    await act(async () => flush(10));
    expect(screen.getByTestId('room-settings-bans-value')).toHaveTextContent('⁦1⁩');
    await act(async () => fireEvent.press(screen.getByTestId('room-settings-bans')));
    await act(async () => flush(10));
    expect(app.pathname()).toBe('/room/bans');
    expect(screen.getByTestId('room-bans-ban-troll')).toBeTruthy();
    expect(rooms.calls.filter((c) => c.route === 'bans')).toHaveLength(1);
    // Someone new in "היו כאן במפגש הזה" (banned from there or at the table): read again, once.
    await myRoomState({ left: [{ id: 'kofi', name: 'Kofi', avatarId: 'av00' }] });
    await act(async () => flush(10));
    expect(rooms.calls.filter((c) => c.route === 'bans')).toHaveLength(2);
  });
});

describe('M19 the route’s idle clock (5.5 [R41], D162)', () => {
  const idle = () => useScreenAwake.getState().roomIdle;
  const pass = async (ms: number) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
      await flush(5);
    });

  it('a waiting table with nothing happening for 20 minutes lets the phone sleep; a touch on it wakes it', async () => {
    await open();
    await myRoomState();
    await waitFor(() => expect(screen.getByTestId('room-title')).toHaveTextContent('החדר של ⁨Me⁩'));
    await pass(ROOMS_UI.keepAwakeIdleMs - 1_000);
    expect(idle()).toBe(false);
    await pass(2_000);
    expect(idle()).toBe(true);
    // Any touch on the table (seen as it starts): kept on again, and the 20 minutes start again.
    await act(async () => {
      screen.getByTestId('room-table').props.onStartShouldSetResponderCapture();
      await flush(5);
    });
    expect(idle()).toBe(false);
    await pass(ROOMS_UI.keepAwakeIdleMs - 1_000);
    expect(idle()).toBe(false);
    await pass(2_000);
    expect(idle()).toBe(true);
  });
});

describe('M15 the room’s music', () => {
  it('the menus’ music while waiting, silence for the count (friendsRoomSceneOf)', async () => {
    await open();
    await myRoomState();
    await waitFor(() =>
      expect(useMusicScenes.getState().claims['/room']?.scene).toEqual(friendsRoomSceneOf('waiting')),
    );
    await myRoomState({
      phase: 'starting',
      game: { startsAt: Date.now() + 3_000, players: [ME_ID, DANA_ID] },
    });
    await waitFor(() =>
      expect(useMusicScenes.getState().claims['/room']?.scene).toEqual(friendsRoomSceneOf('countdown')),
    );
    expect(friendsRoomSceneOf('countdown')).not.toEqual(friendsRoomSceneOf('waiting'));
  });
});

describe('"שתף" (D168: friends_invite_share keeps its 1.0.4 name)', () => {
  it('opens the share sheet with the link, and sends friends_invite_share {by}, never the code', async () => {
    const shared = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    jest.mocked(track).mockClear();
    await open();
    await myRoomState();
    await waitFor(() => expect(screen.getByTestId('room-share')).toBeTruthy());
    await act(async () => fireEvent.press(screen.getByTestId('room-share')));
    expect(shared).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(shared.mock.calls[0])).toContain('/r/K7M4QX');
    const sent = jest.mocked(track).mock.calls.filter(([name]) => name === 'friends_invite_share');
    expect(sent).toEqual([['friends_invite_share', { by: 'host' }]]);
    expect(JSON.stringify(sent)).not.toContain('K7M4QX');
    shared.mockRestore();
  });
});

describe('in by code (app/friends/join.tsx, app/room/[code].tsx)', () => {
  it('the table waits for the first roomState (entering), then draws the room', async () => {
    const app = await open('/');
    await act(async () => {
      await useRoomStore.getState().joinByCode('K7M4QX');
      await flush(5);
    });
    await act(async () => router.push('/room' as Href));
    await act(async () => flush(10));
    expect(app.pathname()).toBe('/room');
    // The table is there, entering (no title, no sign, no button yet): the screen did not go away.
    expect(screen.getByTestId('room-table')).toBeTruthy();
    expect(screen.queryByTestId('room-title')).toBeNull();
    expect(screen.queryByTestId('room-plate')).toBeNull();
    await act(async () => {
      rooms.last!.state({ code: 'K7M4QX' });
      await flush(5);
    });
    await waitFor(() => expect(screen.getByTestId('room-title')).toHaveTextContent('החדר של ⁨Dana⁩'));
    expect(screen.getByTestId('room-gold-gold')).toHaveTextContent('אני מוכן');
  });
});

describe('the room’s game and leaving', () => {
  it('a gameTicket and the game running: the player goes to the game screen', async () => {
    const app = await open();
    await myRoomState();
    await act(async () => {
      rooms.last!.emit('gameTicket', { reservation: reservationOf('game-1') });
      await flush(5);
    });
    expect(useGameStore.getState().startOnline).toHaveBeenCalled();
    await myRoomState({
      phase: 'playing',
      game: { startsAt: Date.now() - 1_000, players: [ME_ID, DANA_ID] },
      members: [
        memberOf(ME_ID, { role: 'owner', presence: 'inGame' }),
        memberOf(DANA_ID, { presence: 'inGame' }),
      ],
    });
    await waitFor(() => expect(app.pathname()).toBe('/game'));
  });

  it('a guest’s "יציאה" leaves the room at once and goes back', async () => {
    rooms.answerAlways('enterMine', null);
    const app = await open('/');
    await act(async () => {
      await useRoomStore.getState().joinByCode('K7M4QX');
      await flush(5);
    });
    await act(async () => {
      rooms.last!.state({});
      await flush(5);
    });
    await act(async () => router.push('/room' as Href));
    await waitFor(() => expect(screen.getByTestId('room-leave')).toBeTruthy());
    await act(async () => fireEvent.press(screen.getByTestId('room-leave')));
    await act(async () => flush(10));
    expect(rooms.last!.left).toBe(true);
    expect(useRoomStore.getState().view).toBeNull();
    await waitFor(() => expect(app.pathname()).toBe('/'));
  });
});

describe('28.11.2026: a blank screen after "למסך הבית" (the table never changes as it goes)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('taken out, "למסך הבית": the dialog closes first; Home once it has left; the note acknowledged after the table is gone', async () => {
    const app = await atDanasTable();
    await act(async () => {
      rooms.last!.closed('ownerLeft');
      await flush(5);
    });
    await waitFor(() => expect(screen.getByTestId('room-closed-ownerLeft')).toBeTruthy());
    // The order of what happens, each with where the app was then.
    const log: string[] = [];
    const dismissTo = router.dismissTo.bind(router);
    jest.spyOn(router, 'dismissTo').mockImplementation((...args: Parameters<typeof router.dismissTo>) => {
      log.push(`home from ${app.pathname()}, note ${useRoomStore.getState().closed ? 'kept' : 'gone'}`);
      dismissTo(...args);
    });
    const off = useRoomStore.subscribe((now, was) => {
      if (was.closed && !now.closed) log.push(`note acknowledged at ${app.pathname()}`);
    });
    await act(async () => fireEvent.press(screen.getByTestId('room-closed-ownerLeft-cancel')));
    // The tap only closes the dialog: no way out yet, nothing acknowledged, the table as it was.
    expect(log).toEqual([]);
    expect(screen.getByTestId('room-title')).toHaveTextContent('החדר של ⁨Dana⁩');
    await settle();
    await waitFor(() => expect(app.pathname()).toBe('/'));
    await act(async () => flush(10));
    expect(log).toEqual(['home from /room, note kept', 'note acknowledged at /']);
    expect(useRoomStore.getState().closed).toBeNull();
    off();
  });

  it('taken out with "חסום שחקן" open: the block dialog closes with the rest, before a way out is chosen', async () => {
    await atDanasTable();
    // The table's area measured (its places are drawn once it is).
    await act(async () =>
      fireEvent(screen.getByTestId('room-table-box'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 520 } },
      }),
    );
    // Dana's place, her sheet, "חסום בכל המשחק": the app's block dialog.
    await act(async () => fireEvent.press(screen.getByTestId('room-seat-farStart')));
    await settle(400);
    await act(async () => fireEvent.press(screen.getByTestId('player-sheet-block')));
    await settle();
    expect(screen.getByTestId('block-confirm')).toBeTruthy();
    await act(async () => {
      rooms.last!.closed('kicked');
      await flush(5);
    });
    await waitFor(() => expect(screen.getByTestId('room-closed-kicked')).toBeTruthy());
    await settle();
    // Gone without a tap on it (nothing blocked); the closed note's dialog is the only one up.
    expect(screen.queryByTestId('block-confirm')).toBeNull();
    expect(screen.getByTestId('room-closed-kicked')).toBeTruthy();
  });

  it('"יציאה": the room is left at once, and the table keeps what it drew while the screen goes', async () => {
    await atDanasTable();
    // The way back held, to look at the screen as it goes.
    jest.spyOn(router, 'back').mockImplementation(() => undefined);
    await act(async () => fireEvent.press(screen.getByTestId('room-leave')));
    await act(async () => flush(10));
    expect(rooms.last!.left).toBe(true);
    expect(useRoomStore.getState().view).toBeNull();
    expect(router.back).toHaveBeenCalled();
    expect(screen.getByTestId('room-title')).toHaveTextContent('החדר של ⁨Dana⁩');
    expect(screen.getByTestId('room-plate')).toBeTruthy();
  });

  it('"לחדר שלי" from the results: a closed note from before is not drawn, and is acknowledged once in', async () => {
    useRoomStore.setState({ closed: { reason: 'kicked', roomId: 'room-dana', duringGame: false, seq: 99 } });
    await open();
    expect(screen.queryByTestId('room-closed-kicked')).toBeNull();
    expect(useRoomStore.getState().closed).toBeNull();
    expect(rooms.calls.map((c) => c.route)).toEqual(['enterMine']);
  });
});
