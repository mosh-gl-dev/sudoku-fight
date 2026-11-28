// First: expo-router's testing library swaps Reanimated for its old mock (no useReducedMotion), unless the real
// module is already in place as the mock (see the jest.mock below).
import 'react-native-reanimated';
import { type Href, router, useLocalSearchParams } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Text } from 'react-native';

import RootLayout from '../../app/_layout';
import { redirectSystemPath } from '../../app/+native-intent';
import NotFoundRoute from '../../app/+not-found';
import RoomJoinRoute from '../../app/friends/join';
import RoomByCodeRoute from '../../app/room/[code]';
import { registerProfile, signIn, useAuth } from '../auth/authStore';
import {
  pendingInviteCode,
  rememberInvite,
  rememberRoom,
  roomToResume,
  usePendingInvite,
} from '../auth/pendingInvite';
import { installSignedInPlayer, installTestAuth, TEST_PLAYER } from '../auth/testing/testAuth';
import { useToast } from '../components/ui/toastStore';
import { localGamesHeld } from '../game/backgroundPause';
import { useGameStore } from '../game/gameStore';
import i18n from '../i18n';
import { FakeRoomsServer, fakeRoomHost, ROOM_ID } from '../net/testing/fakeRooms';
import { setRoomStoreHost, useRoomStore } from '../state/roomStore';
import { useSettings } from '../state/settings';

/**
 * Room links end to end (rooms spec 3.3, 3.5, 9.7, 16.9; 1.0.4's §6.5, §6.6, D88) [M11, M2], through the real
 * root layout (its auth gate and InviteLinkPrompt) with stand-in screens: a link before the sign-in goes into
 * the room right after it (and after a registration); the app closed in a room goes back to it (the room store's
 * resume, never by code); a link while the app runs goes in, or asks first over a practice (frozen), a search,
 * another room or a game; a waiting invite asks at the game's end; an unknown link leads home.
 */

jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated'));
jest.mock('../services/analytics', () => ({ track: jest.fn() }));
jest.mock('../services/telemetry', () => ({
  startTelemetry: jest.fn(),
  telemetry: () => ({ track: jest.fn() }),
}));
// The layout opens the practice database: here it never opens (and is not needed).
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: () => new Promise(() => undefined) }));
// The real room screen's sounds and haptics.
type Mocks = typeof import('../screens/home/testing/nativeMocks');
jest.mock('expo-audio', () => jest.requireActual<Mocks>('../screens/home/testing/nativeMocks').expoAudio);
jest.mock('expo-haptics', () => jest.requireActual<Mocks>('../screens/home/testing/nativeMocks').expoHaptics);

jest.setTimeout(60_000);

function stand(name: string) {
  return function StandIn() {
    return <Text testID={`screen-${name}`}>{name}</Text>;
  };
}

/** The room's route as app/room/[code].tsx gets it: its code, and `leave`. */
function RoomStandIn() {
  const { code, leave } = useLocalSearchParams<{ code: string; leave?: string }>();
  return <Text testID="screen-room">{`${code}${leave === '1' ? ' leave' : ''}`}</Text>;
}

const ROUTES = {
  _layout: RootLayout,
  index: stand('home'),
  modes: stand('modes'),
  login: stand('login'),
  'register/fighter': stand('fighter'),
  'choose-name': stand('choose-name'),
  game: stand('game'),
  match: stand('match'),
  'results/[id]': stand('results'),
  'friends/room': stand('friends-room'),
  'room/[code]': RoomStandIn,
  'room/index': stand('table'),
  '+not-found': NotFoundRoute,
};

const STAGING_LINK = 'sudokufight://room/K7M4QX';

/** The permanent rooms' server, behind the room store. */
let rooms: FakeRoomsServer;
const savedRoom = (o: { until?: number; mine?: boolean } = {}) => ({
  roomId: ROOM_ID,
  back: 'kept-ticket',
  until: o.until ?? Date.now() + 60 * 60_000,
  mine: o.mine ?? false,
});

const toasts = () => {
  const { current, queue } = useToast.getState();
  return [current, ...queue].filter((t) => t !== null).map((t) => t.message);
};

async function wait(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

/** A link while the app runs (app/+native-intent.tsx, as expo-router calls it). */
async function linkArrives(url = STAGING_LINK) {
  await act(async () => {
    expect(redirectSystemPath({ path: url, initial: false })).toBeNull();
  });
}

const question = () => screen.queryByTestId('room-link-question');
const answer = async (which: 'confirm' | 'cancel') => {
  await act(async () => fireEvent.press(screen.getByTestId(`room-link-question-${which}`)));
  await wait(1000);
};

/** What the game store holds, as far as the links read it (game/gameStore.ts; game/onlineSession.ts). */
function fakePractice(status = 'running') {
  return { getView: () => ({ status }), close: jest.fn() };
}
function fakeOnline(o: { kind?: string; code?: string | null; hasGame?: boolean; status?: string }) {
  const listeners = new Set<() => void>();
  const state = { over: false, status: o.status ?? 'live' };
  return {
    request: { kind: o.kind ?? 'match' },
    friendsCode: o.code ?? null,
    hasGame: o.hasGame ?? true,
    get online() {
      return { status: state.status, closeReason: null };
    },
    getView: () => ({ status: state.over ? 'over' : 'running' }),
    subscribeOnline: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    close: jest.fn(),
    end() {
      state.over = true;
      listeners.forEach((l) => l());
    },
  };
}
const hold = (part: Record<string, unknown>) => useGameStore.setState(part as never);

/** The app at `url` (renderRouter's render settles first). */
async function open(url: string, routes: Record<string, unknown> = ROUTES) {
  const app = renderRouter(routes as typeof ROUTES, { initialUrl: url });
  await app;
  return { pathname: () => app.getPathname() };
}

beforeEach(async () => {
  await i18n.changeLanguage('he');
  useSettings.setState({ language: 'he', reduceMotion: 'on', sound: false, haptics: false });
  usePendingInvite.setState({
    invite: null,
    room: null,
    arrival: null,
    started: false,
    prompt: null,
    going: null,
  });
  useGameStore.setState({ session: null, online: null, match: null, view: null, lastUpdate: null });
  useToast.getState().clear();
  rooms = new FakeRoomsServer();
  setRoomStoreHost(() => fakeRoomHost(rooms, { clock: { now: Date.now() } }).host);
  useRoomStore.getState().reset();
});

afterEach(() => {
  jest.useRealTimers();
  setRoomStoreHost(null);
});

describe('a link before the sign-in goes into the room right after it [D88]', () => {
  it('signed out: the login first ("אחרי הכניסה נמשיך ישר לחדר"), then straight into the room', async () => {
    const auth = await installSignedInPlayer();
    await auth.provider.signOut();
    rememberInvite('K7M4QX');
    const app = await open('/room/K7M4QX');
    await screen.findByTestId('screen-login');
    expect(toasts()).toContain('אחרי הכניסה נמשיך ישר לחדר ⁦K7M 4QX⁩');

    await act(async () => signIn(TEST_PLAYER.email, TEST_PLAYER.password));
    await screen.findByTestId('screen-room');
    expect(app.pathname()).toBe('/room/K7M4QX');
    // Used up: the next sign-in goes home.
    expect(pendingInviteCode()).toBeNull();
  });

  it('a new player: the registration first, then the room', async () => {
    const auth = installTestAuth();
    await auth.provider.signUp('new@example.com', 'Arena1234');
    rememberInvite('C5D8G2');
    const app = await open('/room/C5D8G2');
    await screen.findByTestId('screen-fighter');

    await act(async () =>
      registerProfile({ displayName: 'Newbie', avatarId: TEST_PLAYER.avatarId, country: 'IL' }),
    );
    await screen.findByTestId('screen-room');
    expect(app.pathname()).toBe('/room/C5D8G2');
  });

  it('an invite past its 60 minutes: Home after the sign-in, and "ההזמנה … פגה"', async () => {
    const auth = await installSignedInPlayer();
    await auth.provider.signOut();
    rememberInvite('K7M4QX', Date.now() - 61 * 60_000);
    const app = await open('/');
    await screen.findByTestId('screen-login');
    await act(async () => signIn(TEST_PLAYER.email, TEST_PLAYER.password));
    await screen.findByTestId('screen-home');
    expect(app.pathname()).toBe('/');
    await waitFor(() => expect(toasts()).toContain('ההזמנה לחדר ⁦K7M 4QX⁩ פגה'));
    expect(usePendingInvite.getState().invite).toBeNull();
  });

  it('signed in, the link opening the app: its room at once', async () => {
    await installSignedInPlayer();
    rememberInvite('K7M4QX');
    const app = await open('/room/K7M4QX');
    await screen.findByTestId('screen-room');
    expect(app.pathname()).toBe('/room/K7M4QX');
    await waitFor(() => expect(pendingInviteCode()).toBeNull());
  });
});

describe('the app closed in a room goes back to it (rooms spec 16.9) [M2]', () => {
  it('the same account, within `until`: POST back with the kept ticket, then the table, once', async () => {
    const auth = await installSignedInPlayer();
    const uid = auth.provider.currentUser()!.uid;
    rememberRoom(savedRoom(), uid);
    const app = await open('/');
    await screen.findByTestId('screen-table');
    expect(app.pathname()).toBe('/room');
    expect(rooms.calls).toEqual([
      { route: 'back', body: { roomId: ROOM_ID, back: 'kept-ticket', interferenceKinds: expect.any(Array) } },
    ]);
    await act(async () => router.back());
    await screen.findByTestId('screen-home');
    await wait(1000);
    expect(app.pathname()).toBe('/');
    expect(rooms.calls).toHaveLength(1);
  });

  it('my own room: mine/enter', async () => {
    const auth = await installSignedInPlayer();
    rememberRoom(savedRoom({ mine: true }), auth.provider.currentUser()!.uid);
    await open('/');
    await screen.findByTestId('screen-table');
    expect(rooms.calls.map((c) => c.route)).toEqual(['enterMine']);
  });

  it('another account on this phone: Home, nothing asked', async () => {
    await installSignedInPlayer();
    rememberRoom(savedRoom(), 'someone-else');
    const app = await open('/');
    await screen.findByTestId('screen-home');
    await wait(1000);
    expect(app.pathname()).toBe('/');
    expect(rooms.calls).toEqual([]);
  });

  it('the room closed meanwhile (notOpen): "החדר נסגר.", Home, and forgotten for the next start', async () => {
    const auth = await installSignedInPlayer();
    const uid = auth.provider.currentUser()!.uid;
    rememberRoom(savedRoom(), uid);
    rooms.refuse('back', { code: 'notOpen' });
    const app = await open('/');
    await waitFor(() => expect(toasts()).toContain('החדר נסגר.'));
    expect(app.pathname()).toBe('/');
    expect(roomToResume(uid)).toBeNull();
  });

  it('taken out meanwhile (kicked): "בעל החדר הוציא אותך מהחדר.", and forgotten', async () => {
    const auth = await installSignedInPlayer();
    const uid = auth.provider.currentUser()!.uid;
    rememberRoom(savedRoom(), uid);
    rooms.refuse('back', { code: 'kicked' });
    await open('/');
    await waitFor(() => expect(toasts()).toContain('בעל החדר הוציא אותך מהחדר.'));
    expect(roomToResume(uid)).toBeNull();
  });

  it('no connection at the start: Home, the room kept for the next start', async () => {
    const auth = await installSignedInPlayer();
    const uid = auth.provider.currentUser()!.uid;
    rememberRoom(savedRoom(), uid);
    rooms.refuse('back', { code: 'network' });
    await open('/');
    await screen.findByTestId('screen-home');
    await wait(1000);
    expect(roomToResume(uid)).toMatchObject({ roomId: ROOM_ID, back: 'kept-ticket' });
  });

  it('kept on the phone while in the room (by id, never the code), forgotten once out of it on purpose', async () => {
    const auth = await installSignedInPlayer();
    await open('/');
    await screen.findByTestId('screen-home');
    await act(async () => void (await useRoomStore.getState().joinByCode('K7M4QX')));
    await act(async () => rooms.last!.state({ code: 'K7M4QX' }));
    const kept = usePendingInvite.getState().room;
    expect(kept).toMatchObject({ roomId: ROOM_ID, back: 'back-2', owner: auth.provider.currentUser()!.uid });
    expect(JSON.stringify(kept)).not.toContain('K7M4QX');
    await act(async () => useRoomStore.getState().leave());
    expect(usePendingInvite.getState().room).toBeNull();
  });
});

describe('a link while the app runs (§6.6)', () => {
  it('free (Home): straight into the room', async () => {
    await installSignedInPlayer();
    const app = await open('/');
    await screen.findByTestId('screen-home');
    await linkArrives();
    await screen.findByTestId('screen-room');
    expect(app.pathname()).toBe('/room/K7M4QX');
    expect(question()).toBeNull();
  });

  it('a practice: asks over the frozen board; "הישאר" keeps it (the countdown only then)', async () => {
    await installSignedInPlayer();
    const app = await open('/');
    await screen.findByTestId('screen-home');
    const practice = fakePractice();
    await act(async () => {
      hold({ session: practice });
      router.push('/game');
    });
    await screen.findByTestId('screen-game');

    await linkArrives();
    expect(await screen.findByText('לעזוב את האימון ולהצטרף לחדר?')).toBeOnTheScreen();
    expect(screen.getByText('האימון יישמר, כמו ביציאה רגילה.')).toBeOnTheScreen();
    expect(localGamesHeld()).toBe(true);

    await answer('cancel');
    expect(localGamesHeld()).toBe(false);
    expect(app.pathname()).toBe('/game');
    expect(practice.close).not.toHaveBeenCalled();
    expect(pendingInviteCode()).toBeNull();
  });

  it('a practice: "הצטרף לחדר" leaves it (saved as on any leaving) and goes in', async () => {
    await installSignedInPlayer();
    const app = await open('/');
    await screen.findByTestId('screen-home');
    const practice = fakePractice();
    await act(async () => {
      hold({ session: practice });
      router.push('/game');
    });
    await screen.findByTestId('screen-game');
    await linkArrives();
    await screen.findByText('לעזוב את האימון ולהצטרף לחדר?');

    await answer('confirm');
    await screen.findByTestId('screen-room');
    expect(app.pathname()).toBe('/room/K7M4QX');
    expect(practice.close).toHaveBeenCalled();
    expect(useGameStore.getState().session).toBeNull();
    expect(localGamesHeld()).toBe(false);
    // Home is under the room.
    await act(async () => router.back());
    await screen.findByTestId('screen-home');
  });

  it('a stage: the same question (its screen closes it as it leaves)', async () => {
    await installSignedInPlayer();
    await open('/', { ...ROUTES, 'levels/play': stand('stage') });
    await screen.findByTestId('screen-home');
    await act(async () => router.push('/levels/play'));
    await screen.findByTestId('screen-stage');
    await linkArrives();
    expect(await screen.findByText('לעזוב את האימון ולהצטרף לחדר?')).toBeOnTheScreen();
    await answer('confirm');
    await screen.findByTestId('screen-room');
  });

  it('a ranked search: "לבטל את החיפוש ולהצטרף?"; yes stops it', async () => {
    await installSignedInPlayer();
    await open('/');
    await screen.findByTestId('screen-home');
    const search = { close: jest.fn() };
    await act(async () => {
      hold({ match: search });
      router.push('/match');
    });
    await screen.findByTestId('screen-match');
    await linkArrives();
    expect(await screen.findByText('לבטל את החיפוש ולהצטרף?')).toBeOnTheScreen();
    await answer('confirm');
    await screen.findByTestId('screen-room');
    expect(search.close).toHaveBeenCalled();
    expect(useGameStore.getState().match).toBeNull();
  });

  it('at a room’s table: a link to it does nothing; to another asks "לעבור לחדר ⁦C5D 8G2⁩?", and goes in with leaveRoom', async () => {
    await installSignedInPlayer();
    const app = await open('/');
    await screen.findByTestId('screen-home');
    await act(async () => void (await useRoomStore.getState().joinByCode('K7M4QX')));
    await act(async () => {
      rooms.last!.state({ code: 'K7M4QX' });
      router.push('/room' as Href);
    });
    await screen.findByTestId('screen-table');

    await linkArrives('sudokufight://room/K7M4QX');
    await wait(500);
    expect(question()).toBeNull();
    expect(app.pathname()).toBe('/room');

    await linkArrives('sudokufight://room/C5D8G2');
    expect(await screen.findByText('לעבור לחדר ⁦C5D 8G2⁩?')).toBeOnTheScreen();
    await answer('cancel');
    expect(app.pathname()).toBe('/room');
    expect(useRoomStore.getState().view?.roomId).toBe(ROOM_ID);

    await linkArrives('sudokufight://room/C5D8G2');
    await screen.findByText('לעבור לחדר ⁦C5D 8G2⁩?');
    await answer('confirm');
    await screen.findByTestId('screen-room');
    expect(screen.getByTestId('screen-room')).toHaveTextContent('C5D8G2 leave');
  });

  it('an online game: "אתה באמצע משחק"; the invite waits, and asks once the game is over', async () => {
    await installSignedInPlayer();
    const app = await open('/');
    await screen.findByTestId('screen-home');
    const game = fakeOnline({ kind: 'match', hasGame: true });
    await act(async () => {
      hold({ online: game });
      router.push('/game');
    });
    await screen.findByTestId('screen-game');

    await linkArrives();
    expect(await screen.findByText('אתה באמצע משחק')).toBeOnTheScreen();
    expect(screen.getByText('אפשר להצטרף אחריו. ההזמנה לחדר ⁦K7M 4QX⁩ תחכה לך.')).toBeOnTheScreen();
    await answer('confirm'); // "חזרה למשחק"
    expect(app.pathname()).toBe('/game');
    expect(game.close).not.toHaveBeenCalled();
    expect(pendingInviteCode()).toBe('K7M4QX');

    // The game ends: its results, then "יש לך הזמנה לחדר ⁦K7M 4QX⁩ · הצטרף".
    await act(async () => {
      game.end();
      hold({ view: null });
      router.replace('/results/g1');
    });
    expect(await screen.findByText('יש לך הזמנה לחדר ⁦K7M 4QX⁩')).toBeOnTheScreen();
    await answer('confirm');
    await screen.findByTestId('screen-room');
    expect(app.pathname()).toBe('/room/K7M4QX');
  });

  it('an online game: "לא עכשיו" (or Android back) on "אתה באמצע משחק" keeps the invite too, as the dialog says', async () => {
    await installSignedInPlayer();
    await open('/');
    await screen.findByTestId('screen-home');
    const game = fakeOnline({ kind: 'match', hasGame: true });
    await act(async () => {
      hold({ online: game });
      router.push('/game');
    });
    await screen.findByTestId('screen-game');
    await linkArrives();
    await screen.findByText('אתה באמצע משחק');
    await answer('cancel'); // "לא עכשיו"
    expect(game.close).not.toHaveBeenCalled();
    expect(pendingInviteCode()).toBe('K7M4QX');
    await act(async () => {
      game.end();
      hold({ view: null });
      router.replace('/results/g1');
    });
    expect(await screen.findByText('יש לך הזמנה לחדר ⁦K7M 4QX⁩')).toBeOnTheScreen();
  });

  it('a waiting invite turned down ("לא עכשיו") is forgotten', async () => {
    await installSignedInPlayer();
    await open('/');
    await screen.findByTestId('screen-home');
    await act(async () => {
      rememberInvite('K7M4QX');
    });
    expect(await screen.findByText('יש לך הזמנה לחדר ⁦K7M 4QX⁩')).toBeOnTheScreen();
    await answer('cancel');
    expect(pendingInviteCode()).toBeNull();
    expect(question()).toBeNull();
  });

  it('signed out: nothing is asked; the sign-in comes first, then the room', async () => {
    const auth = await installSignedInPlayer();
    await auth.provider.signOut();
    const app = await open('/');
    await screen.findByTestId('screen-login');
    await linkArrives();
    expect(question()).toBeNull();
    expect(app.pathname()).toBe('/login');
    await act(async () => signIn(TEST_PLAYER.email, TEST_PLAYER.password));
    await screen.findByTestId('screen-room');
  });
});

describe('the room screen itself (app/room/[code].tsx) [D88, M11]', () => {
  const REAL = { ...ROUTES, 'room/[code]': RoomByCodeRoute };

  it('a link that starts the app, the sign-in still being restored: the entry waits for it, then the table', async () => {
    const auth = await installSignedInPlayer();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const restore = auth.provider.restore.bind(auth.provider);
    auth.provider.restore = () => gate.then(restore);
    rememberInvite('K7M4QX');
    const app = await open('/room/K7M4QX', REAL);
    await wait(500);
    expect(rooms.calls).toEqual([]);
    expect(useAuth.getState().status).toBe('loading');

    await act(async () => release());
    await screen.findByTestId('screen-table');
    expect(app.pathname()).toBe('/room');
    expect(rooms.calls).toEqual([{ route: 'codeJoin', body: expect.objectContaining({ code: 'K7M4QX' }) }]);
    expect(pendingInviteCode()).toBeNull();
  });

  it('a room that is not open: said in the words of 8.6, with the ways on; no second call', async () => {
    await installSignedInPlayer();
    rooms.refuse('codeJoin', { code: 'notOpen' });
    const app = await open('/room/K7M4QX', REAL);
    expect(await screen.findByText('החדר הזה לא פתוח כרגע. נסה שוב כשבעל החדר בפנים.')).toBeOnTheScreen();
    expect(screen.queryByTestId('room-entry-retry')).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('room-entry-home')));
    await screen.findByTestId('screen-home');
    expect(app.pathname()).toBe('/');
    expect(rooms.calls).toHaveLength(1);
  });

  it('in another room on another device (inRoom): asks first; "עבור לחדר" goes in with leaveRoom', async () => {
    await installSignedInPlayer();
    rooms.refuse('codeJoin', {
      code: 'inRoom',
      place: { kind: 'room', role: 'guest', owner: { name: 'Avi', avatarId: 'av00', country: null } },
      target: { name: 'Dana', avatarId: 'av00', country: null },
    });
    await open('/room/K7M4QX', REAL);
    expect(await screen.findByText(/לעבור לחדר של .*Dana.*\?/)).toBeOnTheScreen();
    // The answer waits for the question to leave the screen (components/ui/afterExit.ts): its success replaces
    // this screen, never under the closing dialog.
    const questionUp: boolean[] = [];
    const joinByCode = useRoomStore.getState().joinByCode;
    useRoomStore.setState({
      joinByCode: (...args: Parameters<typeof joinByCode>) => {
        questionUp.push(screen.queryByTestId('in-room-question') !== null);
        return joinByCode(...args);
      },
    });
    try {
      await act(async () => fireEvent.press(screen.getByTestId('in-room-question-confirm')));
      // A second tap while it closes does nothing.
      const again = screen.queryByTestId('in-room-question-confirm');
      if (again) await act(async () => fireEvent.press(again));
      await wait(600);
      await screen.findByTestId('screen-table');
    } finally {
      useRoomStore.setState({ joinByCode });
    }
    expect(rooms.calls.map((c) => (c.body as { leaveRoom?: boolean }).leaveRoom)).toEqual([undefined, true]);
    expect(questionUp).toEqual([false]);
  });

  it('inRoom, "הישאר": nowhere until the question has left the screen; then Home (no room on this phone)', async () => {
    await installSignedInPlayer();
    rooms.refuse('codeJoin', {
      code: 'inRoom',
      place: { kind: 'room', role: 'guest', owner: { name: 'Avi', avatarId: 'av00', country: null } },
      target: { name: 'Dana', avatarId: 'av00', country: null },
    });
    const app = await open('/room/K7M4QX', REAL);
    expect(await screen.findByText(/לעבור לחדר של .*Dana.*\?/)).toBeOnTheScreen();
    // Whether the question was still on the screen as the way out ran.
    const questionUp: boolean[] = [];
    const dismissTo = router.dismissTo.bind(router);
    const spy = jest.spyOn(router, 'dismissTo').mockImplementation((...args: Parameters<typeof dismissTo>) => {
      questionUp.push(screen.queryByTestId('in-room-question') !== null);
      dismissTo(...args);
    });
    try {
      await act(async () => fireEvent.press(screen.getByTestId('in-room-question-cancel')));
      await wait(600);
      await waitFor(() => expect(app.pathname()).toBe('/'));
      await screen.findByTestId('screen-home');
    } finally {
      spy.mockRestore();
    }
    expect(questionUp).toEqual([false]);
    expect(rooms.calls).toHaveLength(1);
  });

  it('a 6-digit code in the route: "הצטרף עם קוד" with its own line, no call', async () => {
    await installSignedInPlayer();
    const app = await open('/room/123456', { ...REAL, 'friends/join': stand('join') });
    await screen.findByTestId('screen-join');
    expect(app.pathname()).toBe('/friends/join');
    expect(rooms.calls).toEqual([]);
  });
});

describe('M11 an old link while "הצטרף עם קוד" shows (rooms spec 3.5)', () => {
  const JOIN = { ...ROUTES, 'friends/join': RoomJoinRoute };
  const OLD_LINE = 'הקישור הזה כבר לא פעיל. בקש קישור חדש.';
  const line = () => screen.queryByTestId('join-message-text');
  const box = (i: number) => screen.getByTestId(`room-code-${i}`);

  /** A link while the app runs, as expo-router follows the path the native intent gives. */
  async function oldLinkArrives(url: string) {
    const path = redirectSystemPath({ path: url, initial: false });
    expect(path).toMatch(/^\/friends\/join\?old=1/);
    await act(async () => router.navigate(path as Href));
    await wait(500);
  }

  it('starts the screen over with its own line: not the last refusal, not the old boxes; each time', async () => {
    await installSignedInPlayer();
    rooms.refuse('codeJoin', { code: 'notOpen' });
    await open('/friends/join?code=X9W8V7', JOIN);
    await waitFor(() => expect(line()).toHaveTextContent('החדר הזה לא פתוח כרגע. נסה שוב כשבעל החדר בפנים.'));
    expect(box(0)).toHaveTextContent('X');

    await oldLinkArrives('sudokufight://room/123456');
    expect(line()).toHaveTextContent(OLD_LINE);
    expect(box(0)).toHaveTextContent('');

    // Typed over, then the same old link again: the line comes back.
    await act(async () => fireEvent.press(screen.getByTestId('code-keypad-K')));
    expect(line()).toBeNull();
    await oldLinkArrives('sudokufight://room/654321');
    expect(line()).toHaveTextContent(OLD_LINE);
    expect(box(0)).toHaveTextContent('');
    // No call for an old link: the one entry is the first code's.
    expect(rooms.calls.filter((c) => c.route === 'codeJoin')).toHaveLength(1);
  });
});

describe('a link the app does not know (+not-found)', () => {
  it('says so, and leads home', async () => {
    await installSignedInPlayer();
    const app = await open('/no/such/screen');
    expect(await screen.findByText('הקישור הזה לא מוכר')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByTestId('not-found-home')));
    await screen.findByTestId('screen-home');
    expect(app.pathname()).toBe('/');
    expect(useAuth.getState().status).toBe('ready');
  });
});
