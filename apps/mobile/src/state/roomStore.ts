import type { GameType, PlayerId } from '@sudoku-fight/engine';
import {
  awayHoldMs,
  type CurrentRoom,
  type MatchSeatReservation,
  type MyRoom,
  type PublicRoomsQuery,
  type PublicRoomsResponse,
  type RoomBan,
  type RoomClosedReason,
  type RoomCommand,
  type RoomCommandRefusal,
  type RoomCommandType,
  type RoomEntryOptions,
  type RoomHost,
  type RoomHostEvent,
  type RoomNotice,
  type RoomPatchMineRequest,
  type RoomsResult,
  type RoomTicket,
  type RoomVisibilityReset,
  type RoomView,
  type VisitedRoom,
} from '@sudoku-fight/protocol';
import { create, type StoreApi, type UseBoundStore } from 'zustand';

import type { OnlineProfiles } from '../game/onlineSession';
import type { RoomCodeEntryOptions, RoomReturn } from '../net/remoteRoomHost';

/**
 * The permanent room on the phone (rooms spec 16.9, 16.4א; phase A1): one store that lives ABOVE a single game.
 * Entering, the table's picture, the commands, the room's game and the way back all go through it, and the
 * screens read it; none of them talks to the network.
 *
 * - The room survives its game and its results: a `gameTicket` starts the room's game in the game store (an
 *   OnlineSession of kind 'room', from the ticket's reservation, exactly like a ranked game) while the room
 *   connection stays open. Out of the room only on purpose (leave()), when the server puts the phone out
 *   (`roomClosed`), or when the way back is gone.
 * - The current room is kept on the phone as { roomId, back, until, mine } (auth/pendingInvite.ts), NEVER the
 *   code (16.3): remembered on every roomState and whenever the app leaves the foreground (`until` from that
 *   moment: the server holds the place from the drop on), forgotten on leave(), on `roomClosed`, and when the
 *   way back answers notOpen or kicked.
 * - At a start, within `until`: resume() → returnTo (my own room: enterMine). notOpen or kicked: forgotten
 *   (kicked is said: "בעל החדר הוציא אותך מהחדר."). No connection: kept for the next try.
 * - A `roomClosed` that came while the room's game ran is kept (`closed.duringGame`) for the results screen,
 *   which says it in place of "חזרה לחדר" (9.6): see roomResultsOf().
 * - Back in the foreground: the host tries its way back at once (wake()).
 * - Phase B (the public rooms): "הצטרף" from the Rooms tab (joinPublic), the list's pages (publicRooms), my room's
 *   settings (updateMine), and what the server tells the owner of a public room: "עדיין כאן?" (`idleCheck`, answered
 *   by stillHere()), and the notes the table says once (`notice`: the room turned private not by me, or my own
 *   entry found it reset to private, `visibilityReset`).
 *
 * Pure: the host, the clock, the saved room and the game store come in (createRoomStore); the phone's are at
 * the bottom (useRoomStore), loaded only when a room is first used.
 */

/** How the phone came to be entering a room (for the screens' spinners and analytics). */
export type RoomEntryWay = 'mine' | 'code' | 'link' | 'visited' | 'list' | 'back';

/** "עדיין כאן?" (5.5 [R41], phase B): the server asked; `deadline` in server ms. */
export interface RoomIdleCheckNote {
  deadline: number;
  seq: number;
}

/**
 * What the table says once to the owner (phase B): the public room turned private not by me (roomNotice), or my
 * own entry found it reset to private and why (the ticket's visibilityReset).
 */
export interface RoomOwnerNote {
  kind: 'notice' | 'reset';
  notice?: RoomNotice;
  reset?: RoomVisibilityReset;
  seq: number;
}

/** Why the phone is out of its room, until a screen has said it (ackClosed). */
export interface RoomClosedNote {
  reason: RoomClosedReason;
  roomId: string;
  /** It came while the room's game ran: the results screen says it (9.6). */
  duringGame: boolean;
  seq: number;
}

/** The room's game: started by the latest gameTicket (`seq` grows with each). */
export interface RoomGameNote {
  roomId: string;
  seq: number;
}

export interface RoomRefusalNote {
  command: RoomCommandType;
  reason: RoomCommandRefusal;
  seq: number;
}

/** The host as the store uses it: RoomHost and the phone's extras (net/remoteRoomHost.ts RemoteRoomHost). */
export interface RoomStoreHost extends RoomHost {
  joinByCode(code: string, opts?: RoomCodeEntryOptions): Promise<RoomsResult<RoomTicket>>;
  returnTo(current: RoomReturn): Promise<RoomsResult<RoomTicket>>;
  /** The room as the phone keeps it (never the code); null outside one. */
  current(): CurrentRoom | null;
  /** Back in the foreground: a way back that waits is tried now. */
  wake(): void;
  /** Lets go of everything without telling the server (a sign-out). */
  close(): void;
  /** room_game_back: the results' "חזרה לחדר", `sinceMs` after the game ended. */
  gameBack(sinceMs: number): void;
  /** The list, with the tab's own reports (rooms_list, rooms_search). */
  publicRooms(
    query?: PublicRoomsQuery,
    report?: 'list' | 'search',
  ): Promise<RoomsResult<PublicRoomsResponse>>;
}

/** The room's game, for the game store (game/onlineSession.ts RoomGameRequest). */
export interface RoomGameStart {
  roomId: string;
  reservation: MatchSeatReservation;
  gameType: GameType;
  /** The players' cards as the table has them. */
  profiles: OnlineProfiles;
}

export interface RoomStoreDeps {
  host: () => RoomStoreHost;
  /** The phone's clock (epoch ms). */
  now: () => number;
  /** The signed-in account (Firebase uid); null when nobody is. */
  owner: () => string | null;
  /** The current room on disk (auth/pendingInvite.ts). */
  saved: {
    remember(room: CurrentRoom, owner: string): void;
    forget(): void;
    /** The room to go back to for `owner` at `now`, or null. */
    toResume(owner: string | null, now: number): CurrentRoom | null;
  };
  /** Starts the room's game (game/gameStore.ts startOnline with a 'room' request). */
  startGame(game: RoomGameStart): void;
  /** Whether the game store runs this room's game now (not over, not closed). */
  gameRunning(roomId: string): boolean;
}

export type RoomConnectionState = 'ok' | 'lost' | 'serverUpdating';

export interface RoomStoreState {
  /** The table's picture: the last roomState (kept while the way back is tried); null outside a room. */
  view: RoomView | null;
  /** The room as the phone keeps it (never the code). */
  current: CurrentRoom | null;
  connection: RoomConnectionState;
  /** An entry under way. */
  entering: RoomEntryWay | null;
  closed: RoomClosedNote | null;
  game: RoomGameNote | null;
  /** The room whose game this phone was in when it left that room on purpose (leave()): its results say so (9.6). */
  leftGame: string | null;
  /** The latest command the server refused. */
  refused: RoomRefusalNote | null;
  /** Grows with every `gameFailed` ("לא הצלחנו להתחיל את המשחק. נסה שוב."). */
  gameFailed: number;
  /**
   * "חסומים" as last read (A2): the settings' count and the bans screen's first picture, so opening one from the
   * other reads it once (GET bans shares the small settings limit). A lift takes its row out. Null: not read.
   */
  bansSeen: RoomBan[] | null;
  /** "עדיין כאן?" waiting for my answer (the owner of a public room, phase B); null: none. */
  idleCheck: RoomIdleCheckNote | null;
  /** A note for the owner the table says once (phase B); null: none. ackNotice() when said. */
  notice: RoomOwnerNote | null;

  /** "כנס לחדר": my own room (opens it, or joins its session). */
  enterMine(opts?: RoomEntryOptions): Promise<RoomsResult<RoomTicket>>;
  /** A code (typed, pasted) or a link's (`via: 'link'`). Not a code: badRequest with no call. */
  joinByCode(code: string, opts?: RoomCodeEntryOptions): Promise<RoomsResult<RoomTicket>>;
  /** A row of "חדרים שהייתי בהם". */
  joinVisited(roomId: string, opts?: RoomEntryOptions): Promise<RoomsResult<RoomTicket>>;
  /** "הצטרף" on a card of the Rooms tab (phase B). */
  joinPublic(roomId: string, opts?: RoomEntryOptions): Promise<RoomsResult<RoomTicket>>;
  /** A page of the Rooms tab's list (phase B); `report` as RemoteRoomHost.publicRooms. */
  publicRooms(
    query?: PublicRoomsQuery,
    report?: 'list' | 'search',
  ): Promise<RoomsResult<PublicRoomsResponse>>;
  /**
   * At a start: back to the room kept on the phone, within its `until`. Null when there is none (or the phone
   * is in a room already).
   */
  resume(): Promise<RoomsResult<RoomTicket> | null>;
  /**
   * The screen that asked for an entry is gone: an answer that comes after this enters nothing (the room the
   * server seated me in meanwhile is left at once).
   */
  cancel(): void;
  /** The table's commands (setReady, start, setGameType, setSitOut, setLocked, kick). */
  send(command: RoomCommand): void;
  /** Out of the room on purpose (a guest leaves; the owner closes it: the screen asked first). */
  leave(): Promise<void>;
  /** A screen said why the phone is out (closed: null). */
  ackClosed(): void;
  /** The app left the foreground: the place is kept from now on. */
  background(): void;
  /** The app is in front again. */
  foreground(): void;
  /** A sign-out: the connection goes, nothing is told or forgotten (the room on disk is per account). */
  reset(): void;

  visited(): Promise<RoomsResult<VisitedRoom[]>>;
  removeVisited(roomId: string): Promise<RoomsResult<void>>;
  myRoom(): Promise<RoomsResult<MyRoom | null>>;
  bans(): Promise<RoomsResult<RoomBan[]>>;
  liftBan(playerId: PlayerId): Promise<RoomsResult<void>>;
  /**
   * My room's settings: "סגנון החדר" (A2), the visibility, the gate, settled only, the language (B). The answer is
   * my room now; the room's next roomState carries it to everyone.
   */
  updateMine(patch: RoomPatchMineRequest): Promise<RoomsResult<MyRoom>>;
  /** "אני כאן": the answer to "עדיין כאן?" (the command `stillHere`). */
  stillHere(): void;
  /** The table said the note. */
  ackNotice(): void;
  /**
   * "החלף קוד" (A2): the new code is in the answer and in the next roomState (the owner's copy); the store keeps
   * nothing of it (16.3).
   */
  rotateCode(): Promise<RoomsResult<MyRoom>>;
  /** The results' "חזרה לחדר" (9.6): room_game_back, the seconds since the game ended at `endedAt`. */
  backToRoomAfterGame(endedAt: number): void;
}

export type RoomStore = UseBoundStore<StoreApi<RoomStoreState>>;

const profilesOf = (view: RoomView): OnlineProfiles =>
  Object.fromEntries(
    view.members.map((m) => [
      m.id,
      { avatarId: m.avatarId, country: m.country, name: m.name, rating: m.rating },
    ]),
  );

export function createRoomStore(deps: RoomStoreDeps): RoomStore {
  return create<RoomStoreState>()((set, get) => {
    let host: RoomStoreHost | null = null;
    /** Grows with every cancel() and leave(): an entry asked under an older one enters nothing. */
    let epoch = 0;
    let seq = 0;
    /**
     * The room last seen (its id only): the host forgets the room before it tells why it is out, and the
     * roomClosed note still needs to say which room it was.
     */
    let lastRoomId: string | null = null;

    /** The room kept on disk, as the host has it now. */
    const remember = (room: CurrentRoom | null) => {
      const owner = deps.owner();
      if (room && owner) deps.saved.remember(room, owner);
    };

    const onView = (view: RoomView | null) => {
      const current = hostOf().current();
      if (view) lastRoomId = view.roomId;
      // "עדיין כאן?" is asked only of a public room that waits (5.5): a view that is neither closes it here too
      // (the server's `idleCheck null` says so as well; this one also covers a message lost on a reconnect).
      const idleOver =
        get().idleCheck !== null && (!view || view.visibility !== 'public' || view.phase !== 'waiting');
      set(idleOver ? { view, current, idleCheck: null } : { view, current });
      remember(current);
    };

    const onEvent = (event: RoomHostEvent) => {
      switch (event.type) {
        case 'gameTicket': {
          const view = get().view;
          const roomId = view?.roomId ?? get().current?.roomId;
          if (!roomId) return;
          deps.startGame({
            roomId,
            reservation: event.reservation,
            gameType: view?.gameType ?? 'normal',
            profiles: view ? profilesOf(view) : {},
          });
          set({ game: { roomId, seq: ++seq } });
          return;
        }
        case 'commandRefused':
          set({ refused: { command: event.command, reason: event.reason, seq: ++seq } });
          return;
        case 'gameFailed':
          set({ gameFailed: get().gameFailed + 1 });
          return;
        case 'connection':
          set({ connection: event.state === 'back' ? 'ok' : event.state });
          return;
        case 'idleCheck':
          // `deadline: null`: the server closed the question without an answer (a guest, a game, private now).
          set({ idleCheck: event.deadline === null ? null : { deadline: event.deadline, seq: ++seq } });
          return;
        case 'roomNotice':
          // The room is private now: a question still up is answered by it.
          set({ idleCheck: null, notice: { kind: 'notice', notice: event.notice, seq: ++seq } });
          return;
        case 'roomClosed': {
          const roomId = get().view?.roomId ?? get().current?.roomId ?? lastRoomId ?? '';
          deps.saved.forget();
          set({
            view: null,
            current: null,
            connection: 'ok',
            idleCheck: null,
            closed: {
              reason: event.reason,
              roomId,
              duringGame: roomId !== '' && deps.gameRunning(roomId),
              seq: ++seq,
            },
          });
          return;
        }
      }
    };

    let unsubscribe: (() => void) | null = null;

    function hostOf(): RoomStoreHost {
      if (host) return host;
      const h = deps.host();
      host = h;
      const offView = h.subscribe(onView);
      const offEvent = h.onEvent(onEvent);
      unsubscribe = () => {
        offView();
        offEvent();
      };
      return h;
    }

    /** One entry: the host's call, then what it means for the phone. */
    const enter = async (
      way: RoomEntryWay,
      call: (h: RoomStoreHost) => Promise<RoomsResult<RoomTicket>>,
    ): Promise<RoomsResult<RoomTicket>> => {
      const asked = epoch;
      const h = hostOf();
      set({ entering: way });
      const result = await call(h);
      if (asked !== epoch) {
        // Called off meanwhile: whatever the server seated me in is left.
        if (result.ok) await h.leave();
        return { ok: false, problem: { code: 'network' } };
      }
      set({ entering: null });
      if (result.ok) {
        lastRoomId = result.value.room.roomId;
        const current = h.current();
        set({ current, closed: null, connection: 'ok', view: h.state() });
        remember(current);
        const reset = result.value.visibilityReset;
        if (reset) set({ notice: { kind: 'reset', reset, seq: ++seq } });
      }
      return result;
    };

    return {
      view: null,
      current: null,
      connection: 'ok',
      entering: null,
      closed: null,
      game: null,
      leftGame: null,
      refused: null,
      gameFailed: 0,
      bansSeen: null,
      idleCheck: null,
      notice: null,

      enterMine: (opts) => enter('mine', (h) => h.enterMine(opts)),

      joinByCode: (code, opts) => enter(opts?.via ?? 'code', (h) => h.joinByCode(code, opts)),

      joinVisited: (roomId, opts) => enter('visited', (h) => h.joinVisited(roomId, opts)),

      joinPublic: (roomId, opts) => enter('list', (h) => h.joinPublic(roomId, opts)),

      publicRooms: (query, report) => hostOf().publicRooms(query, report),

      async resume() {
        if (get().view !== null || get().entering !== null) return null;
        const owner = deps.owner();
        const kept = deps.saved.toResume(owner, deps.now());
        if (!kept) return null;
        const result = await enter('back', (h) =>
          h.returnTo({ roomId: kept.roomId, back: kept.back, mine: kept.mine }),
        );
        if (!result.ok) {
          const code = result.problem.code;
          if (code === 'notOpen' || code === 'kicked') {
            deps.saved.forget();
            if (code === 'kicked')
              set({ closed: { reason: 'kicked', roomId: kept.roomId, duringGame: false, seq: ++seq } });
          }
        }
        return result;
      },

      cancel() {
        epoch++;
        if (get().entering !== null) set({ entering: null });
      },

      send: (command) => hostOf().send(command),

      async leave() {
        epoch++;
        deps.saved.forget();
        // A guest who left the room with its game's results still to see: "לחדר שלי" there, no "חזרה לחדר" (9.6).
        const leftGame = get().game?.roomId ?? get().view?.roomId ?? null;
        set({
          view: null,
          current: null,
          entering: null,
          connection: 'ok',
          game: null,
          leftGame,
          idleCheck: null,
        });
        await hostOf().leave();
      },

      ackClosed() {
        if (get().closed !== null) set({ closed: null });
      },

      background() {
        const current = host?.current() ?? null;
        if (!current) return;
        const visibility = get().view?.visibility ?? 'private';
        remember({
          ...current,
          until: deps.now() + awayHoldMs(current.mine ? 'owner' : 'guest', visibility),
        });
      },

      foreground() {
        host?.wake();
      },

      reset() {
        epoch++;
        // The host goes too: the next account (or test) gets a fresh one, with nothing of this one's.
        unsubscribe?.();
        unsubscribe = null;
        host?.close();
        host = null;
        set({
          view: null,
          current: null,
          entering: null,
          connection: 'ok',
          closed: null,
          game: null,
          leftGame: null,
          refused: null,
          bansSeen: null,
          idleCheck: null,
          notice: null,
        });
      },

      visited: () => hostOf().visited(),
      removeVisited: (roomId) => hostOf().removeVisited(roomId),
      myRoom: () => hostOf().myRoom(),
      async bans() {
        // Forgotten before the read: a read that fails or has not come back leaves nothing to show as if it were
        // now (the bans screen then reads the list itself).
        set({ bansSeen: null });
        const result = await hostOf().bans();
        if (result.ok) set({ bansSeen: result.value });
        return result;
      },
      async liftBan(playerId) {
        const result = await hostOf().liftBan(playerId);
        const seen = get().bansSeen;
        if (result.ok && seen) set({ bansSeen: seen.filter((b) => b.playerId !== playerId) });
        return result;
      },
      updateMine: (patch) => hostOf().updateMine(patch),
      stillHere() {
        if (get().idleCheck === null) return;
        set({ idleCheck: null });
        hostOf().send({ type: 'stillHere' });
      },
      ackNotice() {
        if (get().notice !== null) set({ notice: null });
      },
      rotateCode: () => hostOf().rotateCode(),
      backToRoomAfterGame(endedAt) {
        hostOf().gameBack(deps.now() - endedAt);
      },
    };
  });
}

/**
 * What the results of a room's game offer in place of "משחק חדש" alone (9.6): back to the room (it is still
 * on), or why not (the room closed, I was taken out). Null for any other game.
 */
export type RoomResults =
  | { kind: 'backToRoom' }
  | { kind: 'closed'; reason: RoomClosedReason }
  /** I left the room myself (a guest who left, 9.6): "לחדר שלי" and "למסך הבית", no line. */
  | { kind: 'left' }
  | null;

export function roomResultsOf(
  state: Pick<RoomStoreState, 'view' | 'closed' | 'game'> & { leftGame?: string | null },
  gameRoomId: string | null,
): RoomResults {
  if (gameRoomId === null) return null;
  if (state.view?.roomId === gameRoomId) return { kind: 'backToRoom' };
  if (state.closed?.roomId === gameRoomId) return { kind: 'closed', reason: state.closed.reason };
  if (state.game?.roomId === gameRoomId) return { kind: 'closed', reason: 'closed' };
  if (state.leftGame === gameRoomId) return { kind: 'left' };
  return null;
}

/** The code this player may see in the room (the owner, or in by code), or null (16.4א). */
export const roomCodeOfView = (view: RoomView | null): string | null => view?.code ?? null;

// ---------------------------------------------------------------------------------------------------------
// The phone's

/* eslint-disable @typescript-eslint/no-require-imports -- lazy on purpose: the SDK loads with the first room */
type RoomsDevice = typeof import('../net/roomsDevice');
type GameDevice = typeof import('../net/device');
type GameStoreModule = typeof import('../game/gameStore');
type InviteModule = typeof import('../auth/pendingInvite');
type AuthModule = typeof import('../auth/authStore');
const lazy = {
  roomsDevice: () => require('../net/roomsDevice') as RoomsDevice,
  device: () => require('../net/device') as GameDevice,
  gameStore: () => require('../game/gameStore') as GameStoreModule,
  invite: () => require('../auth/pendingInvite') as InviteModule,
  auth: () => require('../auth/authStore') as AuthModule,
};
/* eslint-enable @typescript-eslint/no-require-imports */

let hostOverride: (() => RoomStoreHost) | null = null;

/**
 * Tests: the host the phone's room store makes from now on (a RemoteRoomHost on net/testing/fakeRooms.ts), or
 * null for the phone's own again. The store keeps the host it has until its reset().
 */
export function setRoomStoreHost(next: (() => RoomStoreHost) | null): void {
  hostOverride = next;
}

/** The phone's deps (each part loaded when first used). */
export function deviceRoomStoreDeps(): RoomStoreDeps {
  return {
    host: () => (hostOverride ? hostOverride() : lazy.roomsDevice().deviceRoomHost()),
    now: () => Date.now(),
    owner: () => lazy.auth().useAuth.getState().user?.uid ?? null,
    saved: {
      remember: (room, owner) => lazy.invite().rememberRoom(room, owner),
      forget: () => lazy.invite().forgetRoom(),
      toResume: (owner, now) => lazy.invite().roomToResume(owner, now),
    },
    startGame: ({ roomId, reservation, gameType, profiles }) =>
      lazy
        .gameStore()
        .useGameStore.getState()
        .startOnline(
          { kind: 'room', roomId, reservation, gameType },
          () => lazy.device().deviceHost(),
          profiles,
        ),
    gameRunning: (roomId) => {
      const online = lazy.gameStore().useGameStore.getState().online;
      if (!online || online.roomId !== roomId) return false;
      if (online.online.status === 'closed') return false;
      return !(online.hasGame && online.getView().status === 'over');
    },
  };
}

export const useRoomStore: RoomStore = createRoomStore(deviceRoomStoreDeps());

/** What the room lifecycle listens to (React Native's AppState and the auth store on the phone; fakes in tests). */
export interface RoomLifecycleSources {
  addAppStateListener(listener: (state: string) => void): () => void;
  /** The signed-in account now (Firebase uid), and its changes. */
  owner(): string | null;
  subscribeOwner(listener: (owner: string | null) => void): () => void;
}

/**
 * The room across the app's life (rooms spec 16.9; mounted once, in the root layout): the place is kept from the
 * moment the app leaves the foreground (background()), the way back is tried at once when it comes back
 * (foreground()), and another account (or a sign-out) lets go of the room connection (reset(): the room on disk
 * is per account, so it waits for its own account's next start). Returns the unsubscribe function.
 */
export function followRoomLifecycle(store: RoomStore, sources: RoomLifecycleSources): () => void {
  let owner = sources.owner();
  const offApp = sources.addAppStateListener((state) => {
    if (state === 'active') store.getState().foreground();
    else store.getState().background();
  });
  const offOwner = sources.subscribeOwner((next) => {
    if (next === owner) return;
    owner = next;
    store.getState().reset();
  });
  return () => {
    offApp();
    offOwner();
  };
}

/** The phone's: React Native's AppState and the auth store. */
export function deviceRoomLifecycle(): () => void {
  /* eslint-disable @typescript-eslint/no-require-imports -- React Native and the auth store, only on the phone */
  const { AppState } = require('react-native') as typeof import('react-native');
  const { useAuth } = lazy.auth();
  /* eslint-enable @typescript-eslint/no-require-imports */
  return followRoomLifecycle(useRoomStore, {
    addAppStateListener: (listener) => {
      const sub = AppState.addEventListener('change', listener);
      return () => sub.remove();
    },
    owner: () => useAuth.getState().user?.uid ?? null,
    subscribeOwner: (listener) => useAuth.subscribe((s) => listener(s.user?.uid ?? null)),
  });
}
