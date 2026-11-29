import {
  type GameType,
  isGameType,
  type League,
  type PlayerId,
  type RatingOption,
} from '@sudoku-fight/engine';
import {
  type AdminRoomConnections,
  type AdminRoomCounts,
  type AdminRoomSessionRow,
  type GameRoomRuleOverrides,
  type GateRatingEntry,
  gateSummary,
  type MatchmakingInRoom,
  type MatchSeatReservation,
  type MyRoomResponse,
  NO_AVATAR_ID,
  passesGate,
  type PublicRoomsResponse,
  ROOM_RULES,
  type RoomBansResponse,
  type RoomClosedReason,
  type RoomGateRefusal,
  type RoomNotice,
  type RoomOwner,
  type RoomPlace,
  type RoomPublicCheck,
  type RoomPublicMissing,
  type RoomsCap,
  type RoomsErrorCode,
  type RoomTicket,
  type RoomVisibility,
  type RoomVisibilityReset,
  type VisitedRoomsResponse,
  xpOfLevel,
} from '@sudoku-fight/protocol';

import type { Db } from '../db';
import type { RoomRow } from '../db/schema';
import { blocksAmong } from '../moderation/store';
import { errorForLog } from '../monitoring/redact';
import { BackTicketSigner } from './backTicket';
import type { RandomInt } from './codes';
import { decideEntry, type EntryRoute, type ListEntryFacts } from './entry';
import { createRoomsLimiters, type RoomsLimiters } from './limits';
import {
  banKindOf,
  bannedIn,
  latestSessionOf,
  ownerCardOf,
  readMemberProfile,
  saveRoomGameType,
  suspendedAmong,
  writeSessionClosed,
  writeSessionOpened,
} from './liveStore';
import { AccountPlaces, roomPlaceOf } from './places';
import { type ListedRoom, type ListQuery, pageOf } from './publicList';
import {
  accountFactsOf,
  blockedWith,
  gateOfRow,
  gateRatingsOf,
  personasAmong,
  playedTogetherAmong,
  publicBlocksAmong,
  recordStrike,
  removeStrike,
  type RoomSettingsPatch,
  type ServerSample,
  setRoomSettings,
  visitedRoomIdsOf,
} from './publicStore';
import {
  type AccountPlace,
  DEFAULT_PUBLIC_ROOMS_RULES,
  DEFAULT_ROOM_SESSION_RULES,
  type PublicRoomsRules,
  type RoomEntryVia,
  type RoomMemberProfile,
  type RoomSessionRules,
  type RoomsLimits,
} from './rules';
import { type CommandResult, type KickEffect, RoomSession } from './session';
import { restartHoldOf, RoomSessions } from './sessions';
import {
  activeBanOf,
  banCountOf,
  codeGenOf,
  ensureRoom,
  liftBan,
  listBans,
  recordVisitRow,
  removeVisit,
  roomByCode,
  roomById,
  roomOfOwner,
  rotateRoomCode,
  rotationsOf,
  setRoomVisibility,
  visitOf,
  visitRowsOf,
  writeBan,
} from './store';
import { roomTicketRoomOf } from './view';
import { type VisitedRoomInput, visitedRoomsView, visitToRecord } from './visits';

/**
 * The permanent rooms of one server process (phase A1; docs/05-ROOMS-SPEC.md §5–§9, §15, §16.3, §16.4): the live
 * sessions (one per room, RoomSession), who is where (AccountPlaces), the return tickets (BackTicketSigner), the
 * rate limits, and the database rows. Shared by the HTTP routes (./router.ts), the waiting rooms
 * (rooms/RoomLobby.ts, Colyseus `room`), the game rooms (rooms/RoomGame.ts, `roomGame`), matchmaking (one place
 * per account), the account deletion, the admin suspension and the admin page.
 *
 * - Every entry (mine, code, visited, back) gathers its facts (the room row, the live session, a kick or ban, a
 *   block either way with anyone inside, the owner's suspension, the ticket, the place, the budget) and lets
 *   entry.ts decide, then reserves a seat in the session and in the Colyseus room, records the visit row, and
 *   answers a RoomTicket (never the code).
 * - "כנס לחדר" with no live session opens one: a room_sessions row, rooms.last_opened_at, and a RoomLobby that
 *   claims it by a single-use id. A server update closes them all (`serverRestart`); the next one keeps the
 *   guests' seats for the holders of a return ticket for 90 s.
 * - "התחל משחק": a RoomGame per game, claimed the same way; it reports GO, a player out of the game, gameOver.
 * - The owner's settings (A2, B): "סגנון החדר", the visibility, the gate, "רק דירוג קבוע" and the language
 *   (updateMine), and "החלף קוד" (rotateCode): the row first, then the live session, whose members get a new
 *   roomState at once (the owner the new code; a guest by the old code none). The admin's "סגור את החדר" and
 *   "הפוך לפרטי" (adminClose, roomVisibilityChanged).
 * - Phase B (stage 20), the public rooms, behind the switch `rooms.public` (publicSwitch): the list (publicList:
 *   the live sessions in memory, and one query each per page for the viewer's facts, §16.7), the entry from it
 *   (route `list`), the strikes of [R52] on a kick of a list guest, a public-rooms block of an owner (the room
 *   private at once), the switch turned (publicSwitchChanged), "עדיין כאן?" (idleWentPrivate), the owner who fell
 *   below the conditions (visibilityReset on any entry of the owner's), and the server's samples (sample()).
 * Nothing is persisted but the rows of §16.5: a server update forgets the sessions and the places (§16.5).
 */

/** Who is asking: the router verified the token and found the live account. */
export interface RoomsCaller {
  userId: PlayerId;
  name: string;
  suspended: boolean;
  /** Phase B: the token says the email is verified (dev tokens with an email are). */
  emailVerified: boolean;
}

export type EntryRequest = { interferenceKinds?: string[] } & (
  | { route: 'mine'; leaveRoom: boolean; appLanguage?: string }
  | { route: 'code'; code: string; leaveRoom: boolean }
  | { route: 'visited'; roomId: string; leaveRoom: boolean }
  | { route: 'back'; roomId: string; back?: string }
  | { route: 'list'; roomId: string; leaveRoom: boolean }
);

export interface RoomsRefusal {
  ok: false;
  error: RoomsErrorCode;
  message: string;
  place?: RoomPlace;
  target?: RoomOwner;
  /** A code or link that did not open: the router counts it against the IP (limits.ts). */
  countsAsMiss: boolean;
  /** tooManyRequests of a cap (A2 "החלף קוד"): how long until it frees. */
  cap?: RoomsCap;
  retryAfterMs?: number;
  /** Phase B: levelTooLow's level, gateRefused's category. */
  need?: { level: number };
  gate?: RoomGateRefusal;
}

export type MyRoomResult = { ok: true; room: MyRoomResponse } | RoomsRefusal;

export type PublicListResult = { ok: true; list: PublicRoomsResponse } | RoomsRefusal;

export type EntryResult = { ok: true; ticket: RoomTicket } | RoomsRefusal;

/** The auth of a RoomLobby seat reservation: who the player is, and the card the table shows. */
export interface RoomSeatAuth {
  userId: PlayerId;
  name: string;
  profile: RoomMemberProfile;
}

export function isRoomSeatAuth(v: unknown): v is RoomSeatAuth {
  if (typeof v !== 'object' || v === null) return false;
  const { userId, name, profile } = v as Record<string, unknown>;
  return (
    typeof userId === 'string' &&
    userId !== '' &&
    typeof name === 'string' &&
    typeof profile === 'object' &&
    profile !== null &&
    (profile as RoomMemberProfile).id === userId
  );
}

/** Colyseus's side: open the rooms on the server, and reserve their seats (rooms/RoomLobby.ts colyseusRooms). */
export interface RoomsColyseus {
  openLobby(claimId: string): Promise<string>;
  openGame(claimId: string): Promise<string>;
  reserve(
    roomId: string,
    auth: object,
    options: { interferenceKinds?: string[] },
  ): Promise<MatchSeatReservation>;
}

/** What a game room tells the waiting room (§16.4). */
export type RoomGameEvent =
  | { type: 'countdown'; startsAt: number }
  | { type: 'started' }
  | { type: 'playerLeft'; playerId: PlayerId }
  | { type: 'over' }
  | { type: 'failed' }
  | { type: 'returnedToTable'; playerId: PlayerId }
  | { type: 'closed' };

/** What the waiting room lets the service do to it. */
export interface LobbyControl {
  /** Something changed outside the room's own messages (a seat reserved): everyone gets roomState. */
  changed(): void;
  /** The account goes to another place (`leaveRoom`): a guest leaves, the owner's room closes (`closed`). */
  leave(userId: PlayerId): void;
  /** The account is out for good (its deletion): told `reason`; the owner's room closes. */
  remove(userId: PlayerId, reason: RoomClosedReason): void;
  /** The account was suspended (§15, [R53]). */
  suspend(userId: PlayerId): void;
  /** Everyone out with this reason, then the room closes. */
  close(reason: RoomClosedReason): void;
  /** The admin's "סגור את החדר" (A2): now, or at the end of a running game (RoomSession.adminClose). */
  adminClose(): void;
  /** Phase B: tell the owner the room turned private, not by them (roomNotice). */
  notice(notice: RoomNotice): void;
  /** The session's game room reports. */
  game(event: RoomGameEvent): void;
}

/** A game being played in a room: the RoomGame's claim and its seats. */
interface LiveGame {
  claimId: string;
  colyseusId: string | null;
  players: PlayerId[];
  kinds: Map<PlayerId, string[] | undefined>;
}

/** A room with a live session. */
export interface LiveRoom {
  readonly roomId: string;
  /** The room's code now: a rotation (A2) changes it, and the next roomState shows the new one. */
  code: string;
  /** The code's generation (rooms.code_set_at ms; 0: never rotated), signed into the return tickets (D158). */
  codeGen: number;
  readonly ownerId: PlayerId;
  readonly owner: RoomOwner;
  readonly session: RoomSession;
  readonly claimId: string;
  /** The RoomLobby's Colyseus id, once it opened. */
  lobbyId: string | null;
  /** Resolves when the RoomLobby has opened (or failed to). */
  ready: Promise<void>;
  control: LobbyControl | null;
  game: LiveGame | null;
  /**
   * The session this one replaced after a server update (closed `serverRestart` within ROOM_RULES.restartHoldMs
   * of this one's opening), or null: only its return tickets bring a guest back (§15, entry.ts back).
   */
  readonly restartedFrom: string | null;
  /** Phase B: the owner's app language this session (mine/enter's appLanguage), for "שפת החדר" on automatic. */
  appLanguage: string | null;
  /** Phase B: the owner's league tag and ratings, as read on the owner's entry (the list's card). */
  ownerLeague: League | null;
  ownerRatings: Partial<Record<GameType, number>>;
}

/** What a RoomGame plays (its claim). */
export interface RoomGameSetup {
  roomId: string;
  gameType: GameType;
  players: { id: PlayerId; name: string }[];
  gameRules: GameRoomRuleOverrides;
  countdownMs: number;
  /** The players' apps take their seats within this; then the game starts with those who came (2+), or fails. */
  joinMs: number;
  /** Phase B: the session was public when the game started (games.room_public). */
  roomPublic: boolean;
  /** Phase B [R47]: the players who came into the session from the list (no opponent_history pairs with them). */
  listPlayers: PlayerId[];
}

export interface RoomGameLink {
  setup: RoomGameSetup;
  report(event: RoomGameEvent): void;
}

/** Matchmaking's side of one place per account (MatchmakingService.placeOf, leaveQueue). */
export interface RoomsQueue {
  placeOf(userId: string): 'queue' | 'rankedGame' | null;
  leaveQueue(userId: string): void;
}

export interface RoomsLog {
  info(message: string): void;
  warn(message: string): void;
  error(message: string, error?: unknown): void;
}

export interface RoomsServiceDeps {
  db: Db | (() => Db);
  now: () => number;
  /** An integer in [0, n): the codes (crypto.randomInt). */
  random: RandomInt;
  /** Session ids and claim ids: unguessable (crypto.randomUUID). */
  newId: () => string;
  log: RoomsLog;
  ratingOption: RatingOption;
  colyseus: RoomsColyseus;
  /** ROOMS_BACK_SECRET, or a random one per boot (a restart then forgets every ticket). */
  backSecret: string | Buffer;
  queue?: RoomsQueue;
  /** ROOM_RULES.maxRoomConnections (ROOMS_MAX_CONNECTIONS). */
  budget?: number;
  rules?: Partial<RoomSessionRules>;
  limits?: RoomsLimits;
  /** Rule overrides for the games (tests: a short grace); none in production. */
  gameRules?: GameRoomRuleOverrides;
  /** 3… 2… 1… (default COUNTDOWN_MS of the ranked match). */
  countdownMs: number;
  /** How long a game's players have to take their seats (default 15 s). */
  gameJoinMs?: number;
  /** Phase B: the switch `rooms.public` (publicSwitch.ts); absent: off. */
  publicSwitch?: { isOn(): boolean; onChange(listener: (on: boolean) => void): () => void };
  /** Phase B: the account conditions (ROOMS_PUBLIC_RULES may lower them; never in production). */
  publicRules?: PublicRoomsRules;
  /** Every WebSocket connection of the server now (Colyseus's ccu), for the metrics (16.7). */
  connections?: () => number;
  /** Fly's hard_limit (CONNECTIONS_HARD_LIMIT), for the metrics. */
  hardLimit?: number;
}

/** CONNECTIONS_HARD_LIMIT's default: fly.toml's hard_limit. */
export const DEFAULT_CONNECTIONS_HARD_LIMIT = 1000;

const DEFAULT_GAME_JOIN_MS = 15_000;

const TEXT: Partial<Record<RoomsErrorCode, string>> = {
  suspended: 'this account is suspended',
  notOpen: 'this room is not open',
  kicked: 'the owner took you out of this room',
  cantJoin: 'you blocked a player in this room',
  roomFull: 'the room is full',
  roomsBusy: 'too many rooms are open right now; try again in a few minutes',
  inRoom: 'this account is in another place',
  unavailable: 'try again in a moment',
  notAvailable: 'public rooms are off on this server',
  publicRoomsBlocked: 'this account is blocked from public rooms',
  emailNotVerified: 'public rooms need a verified email',
  levelTooLow: 'public rooms need a higher level',
  accountTooNew: 'this account is too new for the public list',
  gateRefused: "the room's rating gate",
  tooManyRequests: 'too many rooms joined from the list: wait',
};

/** What "פתח לציבור" lacks, as the refusal of PATCH (DEC-19). */
const MISSING_ERROR: Readonly<Record<RoomPublicMissing, RoomsErrorCode>> = {
  switchOff: 'notAvailable',
  blocked: 'publicRoomsBlocked',
  email: 'emailNotVerified',
  level: 'levelTooLow',
};

export class RoomsService {
  readonly limiters: RoomsLimiters;
  private readonly sessions: RoomSessions;
  private readonly places = new AccountPlaces();
  private readonly signer: BackTicketSigner;
  private readonly rules: RoomSessionRules;
  private readonly lives = new Map<string, LiveRoom>();
  private readonly lobbyClaims = new Map<string, LiveRoom>();
  private readonly gameClaims = new Map<string, { live: LiveRoom; setup: RoomGameSetup }>();
  private readonly opening = new Map<string, Promise<LiveRoom | null>>();
  private readonly writes = new Set<Promise<unknown>>();
  private shuttingDown = false;
  private readonly stats = {
    opened: 0,
    entries: 0,
    games: 0,
    refused: {} as Partial<Record<string, number>>,
    listReads: 0,
    listJoins: 0,
  };
  private readonly publicRules: PublicRoomsRules;
  private readonly stopSwitch: () => void;

  constructor(private readonly deps: RoomsServiceDeps) {
    this.rules = { ...DEFAULT_ROOM_SESSION_RULES, ...deps.rules };
    this.sessions = new RoomSessions({ budget: deps.budget });
    this.signer = new BackTicketSigner({ secret: deps.backSecret, now: deps.now });
    this.limiters = createRoomsLimiters(deps.now, deps.limits);
    this.publicRules = deps.publicRules ?? DEFAULT_PUBLIC_ROOMS_RULES;
    this.stopSwitch = deps.publicSwitch?.onChange((on) => this.publicSwitchChanged(on)) ?? (() => undefined);
  }

  /** Phase B: the switch `rooms.public` is on now. */
  publicOn(): boolean {
    return this.deps.publicSwitch?.isOn() ?? false;
  }

  private db(): Db {
    return typeof this.deps.db === 'function' ? this.deps.db() : this.deps.db;
  }

  // -- the routes ------------------------------------------------------------------------------------------

  async enter(caller: RoomsCaller, req: EntryRequest): Promise<EntryResult> {
    if (this.shuttingDown) return this.refuse('unavailable', false, 'the server is restarting');
    if (caller.suspended) return this.refuse('suspended');
    const db = this.db();
    const now = this.deps.now();
    const publicOn = this.publicOn();
    // The list with the switch off: nothing about any room (DEC-24).
    if (req.route === 'list' && !publicOn) return this.refuse('notAvailable');
    let row: RoomRow | null;
    try {
      row = await this.rowFor(caller, req);
    } catch (error) {
      this.logError('[rooms] the room could not be read or made', error);
      return this.refuse('unavailable');
    }
    const isOwner = row !== null && row.ownerId === caller.userId;
    // Phase B (4, DEC-20): an owner who fell below the conditions of a public room opens it private, told why. On
    // every route the owner enters by ("כנס לחדר", the own code or link, a visited row, a card, `back`). Only read
    // here: the row turns private once the entry is in (below), so a refused entry (inRoom, roomsBusy…) leaves it
    // for the retry, which reads it again and still says why. Conditions that can't be read: the session that
    // opens now opens private (the row is kept; the next entry reads them again).
    let visibilityReset: RoomVisibilityReset | null = null;
    let openPrivate = false;
    if (isOwner && row!.visibility === 'public') {
      try {
        visibilityReset = await this.visibilityResetOf(caller, now);
        openPrivate = visibilityReset !== null;
      } catch (error) {
        this.logError("[rooms] the owner's public conditions could not be read", error);
        openPrivate = true;
      }
    }
    let facts: Awaited<ReturnType<RoomsService['factsOf']>>;
    try {
      facts = await this.factsOf(db, caller, row, isOwner, req, now);
    } catch (error) {
      this.logError('[rooms] the facts of an entry could not be read', error);
      return this.refuse('unavailable');
    }
    const live = row === null ? undefined : this.lives.get(row.id);
    const route: EntryRoute = req.route;
    const decision = decideEntry({
      route,
      roomId: row?.id ?? null,
      suspended: caller.suspended,
      isOwner,
      ownerSuspended: facts.ownerSuspended,
      session: live === undefined ? null : live.session.entryView(caller.userId),
      activeBan: facts.activeBan,
      blockedByInside: facts.blockedByInside,
      blockedInside: facts.blockedInside,
      visit: facts.visit,
      ticket: facts.ticket,
      codeGen: live?.codeGen ?? (row === null ? 0 : codeGenOf(row)),
      restartedFrom: live?.restartedFrom ?? null,
      budgetFull: this.sessions.budgetFull(1),
      place: this.placeOf(caller.userId),
      leaveRoom: req.route === 'back' ? false : req.leaveRoom,
      publicOn,
      ...(facts.list === null ? null : { list: facts.list }),
    });
    if (!decision.ok) {
      if (decision.error !== 'inRoom') {
        const refusal = this.refuse(decision.error, decision.countsAsMiss);
        if (decision.need !== undefined) refusal.need = decision.need;
        if (decision.gate !== undefined) refusal.gate = decision.gate;
        if (decision.error === 'tooManyRequests')
          refusal.retryAfterMs = this.limiters.listJoins.retryAfterMs(caller.userId);
        return refusal;
      }
      const place = decision.place!;
      const refusal = this.refuse('inRoom');
      refusal.place = roomPlaceOf(place, this.placeRoomInfo(place));
      if (!isOwner && row !== null) refusal.target = live?.owner ?? (await this.ownerCard(db, row));
      return refusal;
    }
    // "החלף קוד" (A2) that committed while this entry read its facts: the row was found by the old code (or by a
    // `code` visit row the rotation deleted). The old code is a code that does not exist (D157), so the answer is
    // the one it now gets. Checked in the same synchronous step as the seat below, against the live generation.
    if (
      !isOwner &&
      row !== null &&
      live !== undefined &&
      live.codeGen !== codeGenOf(row) &&
      (route === 'code' || (route === 'visited' && facts.visit === 'code'))
    )
      return this.refuse('notOpen', route === 'code');
    if (decision.leave !== null) this.leavePlace(caller.userId, decision.leave);

    let target: LiveRoom | null;
    const appLanguage = req.route === 'mine' ? (req.appLanguage ?? null) : null;
    if (decision.seat === 'open') {
      target = await this.openSession(row!, caller, appLanguage, openPrivate);
      if (target === null) return this.refuse('unavailable', false, 'the room could not open');
    } else {
      target = this.lives.get(row!.id) ?? null;
      if (target === null || target.session.isClosed) return this.refuse('notOpen');
      if (decision.seat !== 'held') {
        const r = target.session.reserve(
          caller.userId,
          decision.via,
          decision.seat === 'ticket' ? 'ticket' : 'new',
          { codeStale: decision.codeStale === true },
        );
        if (!r.ok) return this.refuse(r.error);
      }
    }
    // In with the room's code as it is now (A2): a guest who lost an older one to a rotation sees it again.
    if (req.route === 'code') target.session.codeKnown(caller.userId);
    // The owner's app language, for "שפת החדר" on automatic [R25] (DEC-17): each entry of the owner says it.
    if (isOwner && appLanguage !== null) {
      target.appLanguage = appLanguage;
      if (row!.language === null) target.session.setSettings({ language: appLanguage });
    }
    if (decision.via === 'list' && decision.seat === 'new') {
      this.limiters.listJoins.record(caller.userId, target.roomId);
      this.stats.listJoins++;
    }

    let reservation: MatchSeatReservation;
    let profile: RoomMemberProfile;
    try {
      profile = await this.profileOf(caller);
      await target.ready;
      if (target.lobbyId === null || target.session.isClosed) throw new Error('the room closed');
      const auth: RoomSeatAuth = { userId: caller.userId, name: caller.name, profile };
      reservation = await this.deps.colyseus.reserve(
        target.lobbyId,
        auth,
        req.interferenceKinds === undefined ? {} : { interferenceKinds: req.interferenceKinds },
      );
    } catch (error) {
      if (decision.seat === 'new' || decision.seat === 'ticket') target.session.cancel(caller.userId);
      if (target.session.isClosed) return this.refuse('notOpen');
      this.deps.log.warn(`[rooms ${target.roomId}] no seat for ${caller.userId}: ${errorText(error)}`);
      return this.refuse('unavailable');
    }

    // Written before the answer: the member can't be in the room (and taken out of it, which deletes the row)
    // before its row exists. A failure is logged; the entry stands. A guest who lost the code to a rotation (A2,
    // D157/D158) gets no `code` row back: that row would be a way in with the new code.
    const visitVia = visitToRecord(decision, isOwner);
    if (visitVia !== null && !(visitVia === 'code' && target.session.isCodeStale(caller.userId)))
      await recordVisitRow(db, { userId: caller.userId, roomId: target.roomId, via: visitVia, now }).catch(
        (error: unknown) => this.logError('[rooms] the visit row could not be written', error),
      );
    // DEC-20: the entry is in, so the reset is written now (the row, and the live session with it) and said once.
    if (visibilityReset !== null) {
      await this.makePrivate(target.roomId, 'reset').catch((error: unknown) => {
        this.logError('[rooms] the reset to private could not be written', error);
        if (!target.session.isClosed) target.session.setVisibility('private');
      });
    }
    const held = target.session.entryView(caller.userId).heldVia;
    const via: RoomEntryVia = isOwner ? 'owner' : (held ?? decision.via);
    this.stats.entries++;
    target.control?.changed();
    const ticket: RoomTicket = {
      reservation,
      room: roomTicketRoomOf(target.session, target.owner, this.rules.maxMembers),
      back: this.backFor(target, caller.userId, via, target.session.isCodeStale(caller.userId)),
    };
    if (visibilityReset !== null) ticket.visibilityReset = visibilityReset;
    return { ok: true, ticket };
  }

  /** GET /v1/rooms/mine. */
  async myRoom(caller: RoomsCaller): Promise<MyRoomResponse> {
    const row = await roomOfOwner(this.db(), caller.userId);
    return { room: row === null ? null : await this.myRoomOf(row, caller) };
  }

  /**
   * PATCH /v1/rooms/mine (A2, B; DEC-19): any of the tagline [R4], the visibility, the gate, "רק דירוג קבוע" and
   * the language. Opening to the public is checked first (the switch, a block, the email, the level: publicCheck).
   * The row first; then the live session, whose members all see it at once (a change of visibility takes nobody
   * out, 5.2). No row yet (the owner never entered): notOpen.
   */
  async updateMine(caller: RoomsCaller, patch: RoomSettingsPatch): Promise<MyRoomResult> {
    const now = this.deps.now();
    if (patch.visibility === 'public') {
      const check = await this.publicCheckOf(caller, now);
      if (check.missing !== null) {
        const refusal = this.refuse(MISSING_ERROR[check.missing]);
        if (check.missing === 'level') refusal.need = { level: check.needLevel };
        return refusal;
      }
    }
    const done = await setRoomSettings(this.db(), caller.userId, patch, now);
    if (done === null) return this.refuse('notOpen');
    const row = done.room;
    const live = this.lives.get(row.id);
    if (live !== undefined && !live.session.isClosed) {
      live.session.setTagline(row.tagline);
      live.session.setSettings({
        gate: gateOfRow(row),
        settledOnly: row.settledOnly,
        language: row.language ?? live.appLanguage,
      });
      live.session.setVisibility(row.visibility);
      live.control?.changed();
    }
    return { ok: true, room: { room: await this.myRoomOf(row, caller) } };
  }

  /**
   * "פתח לציבור" (4, DEC-18): what is missing now, first in this order: the switch, a public-rooms block, a verified
   * email, the level (ROOM_RULES.publicLevel, 600 XP).
   */
  async publicCheckOf(caller: RoomsCaller, now: number): Promise<RoomPublicCheck> {
    const db = this.db();
    const [account, blocks] = await Promise.all([
      accountFactsOf(db, caller.userId),
      publicBlocksAmong(db, [caller.userId], now),
    ]);
    const rules = this.publicRules;
    const level = account?.level ?? 1;
    const missing: RoomPublicMissing | null = !this.publicOn()
      ? 'switchOff'
      : blocks.has(caller.userId)
        ? 'blocked'
        : rules.publicNeedsVerifiedEmail && !caller.emailVerified
          ? 'email'
          : level < rules.publicLevel
            ? 'level'
            : null;
    const check: RoomPublicCheck = {
      ok: missing === null,
      missing,
      xp: account?.xp ?? 0,
      needXp: xpOfLevel(rules.publicLevel),
      level,
      needLevel: rules.publicLevel,
    };
    if (missing === 'blocked') check.blockedUntil = blocks.get(caller.userId) ?? null;
    return check;
  }

  /** DEC-20: why a public room must open private now (a block, the email, the level), or null. Not the switch. */
  private async visibilityResetOf(caller: RoomsCaller, now: number): Promise<RoomVisibilityReset | null> {
    const db = this.db();
    const [account, blocks] = await Promise.all([
      accountFactsOf(db, caller.userId),
      publicBlocksAmong(db, [caller.userId], now),
    ]);
    if (blocks.has(caller.userId)) return 'blocked';
    if (this.publicRules.publicNeedsVerifiedEmail && !caller.emailVerified) return 'email';
    if ((account?.level ?? 1) < this.publicRules.publicLevel) return 'level';
    return null;
  }

  /**
   * The room's row turned private (a reset of 4, the owner's public-rooms block, "עדיין כאן?" unanswered), and its
   * live session with it; the owner is told why (`notice`; none for a reset: the ticket says it). The row, or null
   * when there is none.
   */
  private async makePrivate(roomId: string, why: 'reset' | RoomNotice): Promise<RoomRow | null> {
    await setRoomVisibility(this.db(), roomId, 'private', this.deps.now());
    const live = this.lives.get(roomId);
    if (live !== undefined && !live.session.isClosed) {
      const before = live.session.visibility;
      live.session.setVisibility('private');
      live.control?.changed();
      if (why !== 'reset' && before === 'public') live.control?.notice(why);
    }
    return roomById(this.db(), roomId);
  }

  /**
   * GET /v1/rooms/public (§10; DEC-14–16, DEC-26): the live sessions that may be listed, then one query each for
   * the viewer's facts over them (blocks either way, kicks and bans, visit rows, ratings, "שיחקתם יחד"), and for
   * the owners' (blocks from public rooms, suspensions, personas); publicList.ts decides the rest. Switch off: 503.
   */
  async publicList(caller: RoomsCaller, query: ListQuery): Promise<PublicListResult> {
    if (!this.publicOn()) return this.refuse('notAvailable');
    if (caller.suspended) return this.refuse('suspended');
    const db = this.db();
    const now = this.deps.now();
    this.stats.listReads++;
    const candidates = [...this.lives.values()].filter(
      (l) =>
        !l.session.isClosed &&
        l.session.visibility === 'public' &&
        !l.session.locked &&
        !l.session.closing &&
        !l.session.ownerAway &&
        l.ownerId !== caller.userId,
    );
    const ownerIds = candidates.map((l) => l.ownerId);
    const memberIds = candidates.flatMap((l) => l.session.memberIds());
    const [blocked, banned, visited, ratings, together, ownerBlocks, suspended, personas] = await Promise.all(
      [
        blockedWith(db, caller.userId, memberIds),
        bannedIn(
          db,
          caller.userId,
          candidates.map((l) => l.roomId),
          now,
        ),
        visitedRoomIdsOf(db, caller.userId),
        gateRatingsOf(db, caller.userId, this.deps.ratingOption),
        playedTogetherAmong(db, caller.userId, ownerIds),
        publicBlocksAmong(db, ownerIds, now),
        suspendedAmong(db, ownerIds),
        personasAmong(db, ownerIds),
      ],
    );
    const rooms = candidates.map((l): ListedRoom => {
      const s = l.session;
      const owner = s.snapshot().members.find((m) => m.id === l.ownerId);
      return {
        roomId: l.roomId,
        ownerId: l.ownerId,
        owner:
          owner === undefined
            ? l.owner
            : { name: owner.name, avatarId: owner.avatarId, country: owner.country },
        ownerLeague: l.ownerLeague,
        // The owner's rating in the room's game type as the table shows it now (read again on every entry).
        ownerRatings: owner === undefined ? l.ownerRatings : { [s.gameType]: owner.rating },
        tagline: s.tagline,
        gameType: s.gameType,
        visibility: s.visibility,
        locked: s.locked,
        closing: s.closing,
        ownerAway: s.ownerAway,
        phase: s.phase,
        taken: s.taken,
        maxMembers: this.rules.maxMembers,
        freeSeats: s.freeSeats(),
        memberIds: s.memberIds(),
        gate: s.gate,
        settledOnly: s.settledOnly,
        language: s.language,
        ownerSuspended: suspended.has(l.ownerId),
        ownerPublicBlocked: ownerBlocks.has(l.ownerId),
        ownerIsPersona: personas.has(l.ownerId),
      };
    });
    const list = pageOf(
      rooms,
      {
        id: caller.userId,
        ratings,
        option: this.deps.ratingOption,
        blocked,
        bannedIn: banned,
        visited,
        together,
      },
      query,
    );
    return { ok: true, list };
  }

  /**
   * POST /v1/rooms/mine/code (A2): "החלף קוד" [R3] (store.ts rotateRoomCode: the cap, the new code, the old one
   * retired, the `code` visit rows gone). On the live session: the new code is the room's at once (the owner's
   * next roomState has it), and every guest who came in by code loses it (`codeRotated`, D158). No codes in the
   * log. The session's open or closed state does not matter; no row: notOpen; the cap: 429 with `cap`. `caller`:
   * the owner as the route knows them (the answer's publicCheck reads the token's email).
   */
  async rotateCode(userId: PlayerId, caller?: RoomsCaller): Promise<MyRoomResult> {
    const now = this.deps.now();
    const r = await rotateRoomCode(this.db(), { ownerId: userId, random: this.deps.random, now });
    if (!r.ok) {
      if (r.error === 'noRoom') return this.refuse('notOpen');
      const refusal = this.refuse('tooManyRequests', false, 'the code was changed too often: wait');
      refusal.cap = 'codeRotations';
      refusal.retryAfterMs = r.retryAfterMs;
      return refusal;
    }
    const live = this.lives.get(r.room.id);
    let stale = 0;
    if (live !== undefined && !live.session.isClosed) {
      live.code = r.room.code;
      live.codeGen = codeGenOf(r.room);
      stale = live.session.codeRotated();
      live.control?.changed();
    }
    this.deps.log.info(
      `[rooms ${r.room.id}] code rotated (${r.rotations.left} left; ${stale} guests lose it; ` +
        `${r.visitsDeleted} visit rows gone)`,
    );
    return { ok: true, room: { room: await this.myRoomOf(r.room, caller) } };
  }

  /** GET /v1/rooms/mine/bans. */
  async bans(userId: PlayerId): Promise<RoomBansResponse> {
    const row = await roomOfOwner(this.db(), userId);
    if (row === null) return { bans: [], banCount: 0, maxBans: ROOM_RULES.maxBans };
    const { bans, banCount } = await listBans(this.db(), row.id, this.deps.now());
    return { bans, banCount, maxBans: ROOM_RULES.maxBans };
  }

  /**
   * DELETE /v1/rooms/mine/bans/:playerId: nothing to say when there is none. Phase B [R52]: the owner's strike of
   * that player goes with it (a mistake does not count).
   */
  async liftBan(userId: PlayerId, playerId: PlayerId): Promise<void> {
    const row = await roomOfOwner(this.db(), userId);
    if (row === null) return;
    await liftBan(this.db(), row.id, playerId);
    await removeStrike(this.db(), playerId, userId);
  }

  /** GET /v1/rooms/visited: per viewer (8.8), never a code. */
  async visited(userId: PlayerId): Promise<VisitedRoomsResponse> {
    const db = this.db();
    const now = this.deps.now();
    const rows = await visitRowsOf(db, userId);
    const lives = rows.map((r) => this.lives.get(r.roomId));
    const ids = [
      userId,
      ...rows.map((r) => r.ownerId),
      ...lives.flatMap((l) => l?.session.memberIds() ?? []),
    ];
    // Phase B: a `list` row needs its owner's public-rooms block, and (a public room with a gate) my ratings.
    const listRows = rows.filter((r) => r.via === 'list');
    const gated = listRows.some((r) => {
      const s = this.lives.get(r.roomId)?.session;
      return s !== undefined && (gateSummary(s.gate).length > 0 || s.settledOnly);
    });
    const [pairs, suspended, banned, ownerBlocks, ratings] = await Promise.all([
      blocksAmong(db, [...new Set(ids)]),
      suspendedAmong(
        db,
        rows.map((r) => r.ownerId),
      ),
      bannedIn(
        db,
        userId,
        rows.map((r) => r.roomId),
        now,
      ),
      publicBlocksAmong(
        db,
        listRows.map((r) => r.ownerId),
        now,
      ),
      gated ? gateRatingsOf(db, userId, this.deps.ratingOption) : Promise.resolve<GateRatingEntry[]>([]),
    ]);
    const inputs = rows.map((r, i): VisitedRoomInput => {
      const live = lives[i];
      const members = live?.session.memberIds() ?? [];
      return {
        roomId: r.roomId,
        via: r.via,
        lastVisitAt: r.lastVisitAt,
        owner: r.owner,
        ownerBlock: pairs.some(
          (p) =>
            (p.blockerId === userId && p.blockedId === r.ownerId) ||
            (p.blockedId === userId && p.blockerId === r.ownerId),
        ),
        facts: {
          session: live === undefined ? null : live.session.visitedFacts(userId),
          ownerSuspended: suspended.has(r.ownerId),
          blockedByMemberInside: pairs.some((p) => p.blockedId === userId && members.includes(p.blockerId)),
          kickedOrBanned: banned.has(r.roomId),
          ownerPublicBlocked: r.via === 'list' && ownerBlocks.has(r.ownerId),
          gate: r.via === 'list' && live !== undefined ? this.gateRefusalOf(live, ratings) : null,
        },
        // D202: the room's limits, as its card has them; visitedRoomsView sends them only on a gated row.
        ...(r.via === 'list' && live !== undefined ? { limits: gateSummary(live.session.gate) } : {}),
      };
    });
    return {
      rooms: visitedRoomsView(inputs, { maxMembers: this.rules.maxMembers }),
      max: ROOM_RULES.maxVisited,
    };
  }

  /** The viewer against a live room's gate: the refusal, or null (passes). */
  private gateRefusalOf(live: LiveRoom, ratings: readonly GateRatingEntry[]): RoomGateRefusal | null {
    const s = live.session;
    const v = passesGate({
      ratings,
      option: this.deps.ratingOption,
      gate: s.gate,
      settledOnly: s.settledOnly,
      roomGameType: s.gameType,
    });
    return v.ok ? null : v.refusal;
  }

  /** DELETE /v1/rooms/visited/:roomId. */
  async removeVisited(userId: PlayerId, roomId: string): Promise<void> {
    await removeVisit(this.db(), userId, roomId);
  }

  /**
   * Is this account a player of the running game of this room's live session (not out of it)? The way back
   * into a running game stays open to an app below the minimum version [R77] (./router.ts).
   */
  playsInGame(userId: PlayerId, roomId: string | null): boolean {
    if (roomId === null) return false;
    return this.lives.get(roomId)?.session.presenceOf(userId) === 'inGame';
  }

  /** The live room of a code (canonical), or null. */
  liveRoomIdOfCode(code: string): string | null {
    for (const live of this.lives.values()) if (live.code === code) return live.roomId;
    return null;
  }

  /** The live room this account owns, or null. */
  liveRoomIdOfOwner(userId: PlayerId): string | null {
    for (const live of this.lives.values()) if (live.ownerId === userId) return live.roomId;
    return null;
  }

  // -- the rest of the server ------------------------------------------------------------------------------

  /** Matchmaking (9.7): the account's room, as an `inRoom` refusal names it; null when in none. */
  roomOf(userId: PlayerId): MatchmakingInRoom | null {
    const place = this.places.get(userId);
    if (place?.kind !== 'room') return null;
    const live = this.lives.get(place.roomId);
    if (live === undefined) return null;
    const others = Math.max(0, live.session.memberCount - 1);
    return { role: place.role, guests: place.role === 'owner' ? others : Math.max(0, others - 1) };
  }

  /** Matchmaking (9.7): the account searches with `leaveRoom`: out of its room first. */
  leaveForQueue(userId: PlayerId): void {
    const place = this.places.get(userId);
    if (place?.kind === 'room') this.leavePlace(userId, place);
  }

  /** An admin suspended the account (§15, [R53]): out of its rooms (at gameOver when it plays). */
  suspended(userId: PlayerId): void {
    for (const live of [...this.lives.values()])
      if (live.session.holds(userId) || live.ownerId === userId) live.control?.suspend(userId);
  }

  /**
   * The account is being deleted (§16.5): its own live session closes (`closed` to everyone), and it leaves any
   * other room it sits in. The rows go in the deletion's transaction (store.ts forgetRooms).
   */
  accountDeleted(userId: PlayerId): void {
    for (const live of [...this.lives.values()]) {
      if (live.ownerId === userId) this.closeLive(live, 'closed');
      else if (live.session.holds(userId)) live.control?.remove(userId, 'closed');
    }
    this.places.clear(userId);
  }

  /** The server is going down (an update): every session closes with `serverRestart` (§15). */
  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    this.stopSwitch();
    for (const live of [...this.lives.values()]) this.closeLive(live, 'serverRestart');
    await Promise.allSettled([...this.writes]);
  }

  /** The admin page (§16.8): the live sessions, the oldest first. No codes. */
  adminSessions(): AdminRoomSessionRow[] {
    return [...this.lives.values()]
      .filter((l) => !l.session.isClosed)
      .map((l): AdminRoomSessionRow => {
        const snap = l.session.snapshot();
        return {
          roomId: l.roomId,
          sessionId: l.session.sessionId,
          ownerId: l.ownerId,
          ownerName: snap.members.find((m) => m.id === l.ownerId)?.name ?? l.owner.name,
          visibility: l.session.visibility,
          gate: gateSummary(l.session.gate),
          language: l.session.language,
          phase: l.session.phase,
          locked: l.session.locked,
          closing: l.session.closing,
          members: l.session.taken,
          away: snap.members.filter((m) => m.presence === 'away').length,
          maxMembers: this.rules.maxMembers,
          inVoice: null,
          games: l.session.games,
          openedAt: l.session.openedAt,
          gameStartedAt: l.session.gameStartedAt,
        };
      })
      .sort((a, b) => a.openedAt - b.openedAt || (a.roomId < b.roomId ? -1 : 1));
  }

  adminCounts(): Omit<AdminRoomCounts, 'rooms'> {
    const rows = this.adminSessions();
    return {
      open: rows.length,
      publicOpen: rows.filter((r) => r.visibility === 'public').length,
      waiting: rows.filter((r) => r.phase === 'waiting').length,
      playing: rows.filter((r) => r.phase !== 'waiting').length,
      members: rows.reduce((n, r) => n + r.members, 0),
    };
  }

  connections(): AdminRoomConnections {
    return {
      used: this.sessions.connectionsUsed(),
      budget: this.sessions.budget,
      total: this.deps.connections?.() ?? 0,
      hardLimit: this.deps.hardLimit ?? DEFAULT_CONNECTIONS_HARD_LIMIT,
    };
  }

  /** The server's counts now, for server_samples (18.2; sampler.ts). The queue: the caller's. */
  sample(): Omit<ServerSample, 'at' | 'queue'> {
    const live = [...this.lives.values()].filter((l) => !l.session.isClosed);
    return {
      connections: this.deps.connections?.() ?? 0,
      roomMembers: live.reduce((n, l) => n + l.session.taken, 0),
      publicRooms: live.filter((l) => l.session.visibility === 'public').length,
      privateSessions2plus: live.filter((l) => l.session.visibility === 'private' && l.session.taken >= 2)
        .length,
    };
  }

  /** The live session of a room, as the admin page shows it, or null. */
  adminSessionOf(roomId: string): AdminRoomSessionRow | null {
    return this.adminSessions().find((r) => r.roomId === roomId) ?? null;
  }

  /**
   * The admin's "סגור את החדר" (A2, D163): no game, the session closes now (`closed` to everyone); a game running,
   * "נסגר בסוף המשחק" for good. Null: no live session (nothing done). Returns the session as it was (for the
   * audit log) and as it is now (null when it closed).
   */
  adminClose(roomId: string): { before: AdminRoomSessionRow; after: AdminRoomSessionRow | null } | null {
    const live = this.lives.get(roomId);
    const before = this.adminSessionOf(roomId);
    if (live === undefined || before === null) return null;
    if (live.control !== null) live.control.adminClose();
    else {
      const change = live.session.adminClose();
      if (change.closed !== null) this.sessionClosed(live, change.closed);
    }
    this.deps.log.info(`[rooms ${roomId}] closed by an admin (${before.phase})`);
    return { before, after: this.adminSessionOf(roomId) };
  }

  /**
   * The room's visibility was changed in the database (the admin's "הפוך לפרטי", A2): the live session follows, and
   * (phase B) an owner whose room was public is told (`privateAdmin`).
   */
  roomVisibilityChanged(roomId: string, visibility: RoomVisibility): void {
    const live = this.lives.get(roomId);
    if (live === undefined || live.session.isClosed) return;
    const before = live.session.visibility;
    live.session.setVisibility(visibility);
    live.control?.changed();
    if (before === 'public' && live.session.visibility === 'private') live.control?.notice('privateAdmin');
  }

  /**
   * Phase B (DEC-5): the switch turned. Off: every live public session is private at once (its row keeps the
   * choice; the owner told `privateSwitchOff`), and nobody goes. On: the stored choice is back.
   */
  publicSwitchChanged(on: boolean): void {
    for (const live of this.lives.values()) {
      if (live.session.isClosed) continue;
      const before = live.session.visibility;
      live.session.setPublicAllowed(on);
      if (live.session.visibility === before) continue;
      live.control?.changed();
      if (before === 'public') live.control?.notice('privateSwitchOff');
    }
    this.deps.log.info(`[rooms] public rooms switched ${on ? 'on' : 'off'}`);
  }

  /**
   * Phase B (DEC-28): a public-rooms block of this account began (an admin's, or [R52]'s): its room, if public,
   * turns private at once (the row too: it opens private next time), and its owner is told (`privateBlocked`).
   */
  async publicBlockBegan(userId: PlayerId): Promise<void> {
    const row = await roomOfOwner(this.db(), userId);
    if (row === null || row.visibility !== 'public') return;
    await this.makePrivate(row.id, 'privateBlocked');
    this.deps.log.info(`[rooms ${row.id}] private: its owner was blocked from public rooms`);
  }

  /** Phase B: "עדיין כאן?" got no answer: the session turned private (session.ts); its row follows. */
  idleWentPrivate(live: LiveRoom): void {
    this.track(setRoomVisibility(this.db(), live.roomId, 'private', this.deps.now()), 'the idle visibility');
    this.deps.log.info(`[rooms ${live.roomId}] private: no answer to the idle question`);
  }

  /** GET /dev/metrics. */
  report(): Record<string, unknown> {
    return {
      ...this.adminCounts(),
      connections: this.connections(),
      opened: this.stats.opened,
      entries: this.stats.entries,
      games: this.stats.games,
      refused: { ...this.stats.refused },
      publicOn: this.publicOn(),
      listReads: this.stats.listReads,
      listJoins: this.stats.listJoins,
    };
  }

  // -- the waiting room's side (rooms/RoomLobby.ts) --------------------------------------------------------

  /** The session a RoomLobby opens for, once; undefined for an unknown or claimed id. */
  claimLobby(claimId: string, control: LobbyControl): LiveRoom | undefined {
    const live = this.lobbyClaims.get(claimId);
    if (live === undefined || live.control !== null || live.session.isClosed) return undefined;
    this.lobbyClaims.delete(claimId);
    live.control = control;
    return live;
  }

  /** A member's connection is in: the account is in this room now (one place, 9.7). */
  memberIn(live: LiveRoom, userId: PlayerId): void {
    this.places.set(userId, {
      kind: 'room',
      roomId: live.roomId,
      role: userId === live.ownerId ? 'owner' : 'guest',
    });
  }

  /**
   * Where the account is, when that is not this room (another room, the ranked queue or a ranked game); null:
   * nowhere, or here. The lobby asks it as the connection comes in (one place per account, §9.7).
   */
  placeElsewhere(live: LiveRoom, userId: PlayerId): AccountPlace | null {
    const place = this.placeOf(userId);
    if (place === null || (place.kind === 'room' && place.roomId === live.roomId)) return null;
    return place;
  }

  /** A member is out of the room. */
  memberOut(live: LiveRoom, userId: PlayerId): void {
    this.places.clear(userId, { kind: 'room', roomId: live.roomId });
  }

  /**
   * The receiver's fresh return ticket (roomState.back). A guest who lost the code to a rotation (`codeStale`)
   * gets generation 0, which is never the room's now after a rotation: back after a server update, it is still
   * without the code (D158).
   */
  backFor(live: LiveRoom, userId: PlayerId, entry: RoomEntryVia, codeStale = false): string {
    return this.signer.sign({
      roomId: live.roomId,
      sessionId: live.session.sessionId,
      playerId: userId,
      via: entry,
      codeGen: codeStale ? 0 : live.codeGen,
    });
  }

  /** The session closed (the RoomLobby applied it): its row, and nobody is in it any more. */
  sessionClosed(live: LiveRoom, reason: RoomClosedReason): void {
    if (this.lives.get(live.roomId) !== live) return;
    this.lives.delete(live.roomId);
    this.lobbyClaims.delete(live.claimId);
    this.sessions.remove(live.session);
    this.forgetPlacesOf(live);
    this.track(
      writeSessionClosed(this.db(), {
        sessionId: live.session.sessionId,
        now: this.deps.now(),
        reason,
        peakMembers: live.session.peakMembers,
        games: live.session.games,
      }),
      'the session row',
    );
    this.deps.log.info(`[rooms ${live.roomId}] session closed (${reason})`);
  }

  /** The RoomLobby went away: a session still open closes with it. */
  lobbyGone(live: LiveRoom): void {
    if (!live.session.isClosed) live.session.close('closed');
    this.sessionClosed(live, live.session.closedReason ?? 'closed');
  }

  /** setGameType: the owner's choice, kept for the next session [D82]. */
  saveGameType(live: LiveRoom, gameType: GameType): void {
    this.track(saveRoomGameType(this.db(), live.roomId, gameType, this.deps.now()), 'the game type');
  }

  /**
   * `kick` (7.1): the ban list's cap read first (a ban over the cap is refused, a kick never is), then the
   * session decides, and the row (with the visit row's deletion) is written before the answer.
   */
  async kick(
    live: LiveRoom,
    by: PlayerId,
    target: PlayerId,
    kind: 'kick' | 'ban',
  ): Promise<CommandResult<KickEffect>> {
    const db = this.db();
    let full = false;
    if (kind === 'ban' && by === live.ownerId) {
      const [count, existing] = await Promise.all([
        banCountOf(db, live.roomId),
        banKindOf(db, live.roomId, target),
      ]);
      full = existing !== 'ban' && count >= ROOM_RULES.maxBans;
    }
    const r = live.session.kick(by, target, kind, { banListFull: full });
    if (!r.ok) return r;
    try {
      await writeBan(db, {
        roomId: live.roomId,
        userId: target,
        kind,
        via: r.value.via,
        now: this.deps.now(),
      });
    } catch (error) {
      this.logError(`[rooms ${live.roomId}] the ${kind} could not be written`, error);
    }
    // Phase B [R52]: a guest who came from the list, taken out by the owner: a strike; 3 owners in 7 days block.
    if (r.value.via === 'list' && by === live.ownerId) {
      try {
        const block = await recordStrike(db, { userId: target, ownerId: live.ownerId, now: this.deps.now() });
        if (block !== null) {
          this.deps.log.info(`[rooms] ${target} blocked from public rooms by the server (3 owners)`);
          await this.publicBlockBegan(target);
        }
      } catch (error) {
        this.logError(`[rooms ${live.roomId}] the strike could not be written`, error);
      }
    }
    return r;
  }

  /**
   * "התחל משחק": a RoomGame for these players, and a seat in it for each one; null when it could not open (the
   * room goes back to waiting, §9.3).
   */
  async startGame(
    live: LiveRoom,
    players: { id: PlayerId; name: string; kinds: string[] | undefined }[],
  ): Promise<Map<PlayerId, MatchSeatReservation> | null> {
    const claimId = this.deps.newId();
    const game: LiveGame = {
      claimId,
      colyseusId: null,
      players: players.map((p) => p.id),
      kinds: new Map(players.map((p) => [p.id, p.kinds])),
    };
    live.game = game;
    const setup: RoomGameSetup = {
      roomId: live.roomId,
      gameType: live.session.gameType,
      players: players.map((p) => ({ id: p.id, name: p.name })),
      gameRules: this.deps.gameRules ?? {},
      countdownMs: this.deps.countdownMs,
      joinMs: this.deps.gameJoinMs ?? DEFAULT_GAME_JOIN_MS,
      roomPublic: live.session.visibility === 'public',
      listPlayers: live.session
        .snapshot()
        .members.filter((m) => m.entry === 'list' && players.some((p) => p.id === m.id))
        .map((m) => m.id),
    };
    this.gameClaims.set(claimId, { live, setup });
    try {
      game.colyseusId = await this.deps.colyseus.openGame(claimId);
      const tickets = new Map<PlayerId, MatchSeatReservation>();
      for (const p of players) tickets.set(p.id, await this.reserveGame(game, p.id, p.name));
      this.stats.games++;
      return tickets;
    } catch (error) {
      this.logError(`[rooms ${live.roomId}] the game room did not open`, error);
      this.gameClaims.delete(claimId);
      if (live.game === game) live.game = null;
      return null;
    }
  }

  /** A player of the running game came back to the table on a new connection: a new seat in its game. */
  async gameTicketFor(live: LiveRoom, userId: PlayerId, name: string): Promise<MatchSeatReservation | null> {
    const game = live.game;
    if (game === null || game.colyseusId === null || !game.players.includes(userId)) return null;
    try {
      return await this.reserveGame(game, userId, name);
    } catch (error) {
      this.deps.log.warn(`[rooms ${live.roomId}] no game seat for ${userId}: ${errorText(error)}`);
      return null;
    }
  }

  // -- the game room's side (rooms/RoomGame.ts) ------------------------------------------------------------

  /** The game a RoomGame opens for, once. Its reports reach the session's RoomLobby while it is that game. */
  claimGame(claimId: string): RoomGameLink | undefined {
    const claim = this.gameClaims.get(claimId);
    if (claim === undefined) return undefined;
    this.gameClaims.delete(claimId);
    const { live, setup } = claim;
    return {
      setup,
      report: (event) => {
        if (live.game?.claimId !== claimId) return;
        if (event.type === 'closed') live.game = null;
        live.control?.game(event);
      },
    };
  }

  // -- helpers ---------------------------------------------------------------------------------------------

  /**
   * "החדר שלי" of a row, with the live session's state, the tagline and the rotations left (A2), and (B) the
   * visibility as stored, the gate, "רק דירוג קבוע", the language (null: automatic) and what "פתח לציבור" lacks.
   * Without a caller (a test of the service) publicCheck reads the row's owner as unverified.
   */
  private async myRoomOf(row: RoomRow, caller?: RoomsCaller): Promise<NonNullable<MyRoomResponse['room']>> {
    const live = this.lives.get(row.id);
    const now = this.deps.now();
    const who: RoomsCaller = caller ?? {
      userId: row.ownerId,
      name: '',
      suspended: false,
      emailVerified: false,
    };
    const [rotations, publicCheck] = await Promise.all([
      rotationsOf(this.db(), row.id, now),
      this.publicCheckOf(who, now),
    ]);
    const room: NonNullable<MyRoomResponse['room']> = {
      code: row.code,
      gameType: live?.session.gameType ?? gameTypeOf(row.gameType),
      open: live !== undefined,
      members: live?.session.taken ?? 0,
      maxMembers: this.rules.maxMembers,
      rotations,
      visibility: row.visibility,
      gate: gateOfRow(row),
      settledOnly: row.settledOnly,
      language: row.language,
      publicCheck,
    };
    if (row.tagline !== null) room.tagline = row.tagline;
    return room;
  }

  private async reserveGame(game: LiveGame, userId: PlayerId, name: string): Promise<MatchSeatReservation> {
    const kinds = game.kinds.get(userId);
    return this.deps.colyseus.reserve(
      game.colyseusId!,
      { userId, name },
      kinds === undefined ? {} : { interferenceKinds: kinds },
    );
  }

  private async rowFor(caller: RoomsCaller, req: EntryRequest): Promise<RoomRow | null> {
    const db = this.db();
    switch (req.route) {
      case 'mine':
        return (await ensureRoom(db, caller.userId, { random: this.deps.random, now: this.deps.now() })).room;
      case 'code':
        return roomByCode(db, req.code);
      case 'visited':
      case 'back':
      case 'list':
        return roomById(db, req.roomId);
    }
  }

  private async factsOf(
    db: Db,
    caller: RoomsCaller,
    row: RoomRow | null,
    isOwner: boolean,
    req: EntryRequest,
    now: number,
  ) {
    const none = {
      activeBan: false,
      visit: null as 'code' | 'list' | null,
      ownerSuspended: false,
      blockedByInside: false,
      blockedInside: false,
      ticket: null as { sessionId: string; via: RoomEntryVia; codeGen: number } | null,
      list: null as ListEntryFacts | null,
    };
    if (row === null) return none;
    if (req.route === 'back' && req.back !== undefined) {
      const t = this.signer.verify(req.back, { playerId: caller.userId, roomId: row.id });
      if (t !== null) none.ticket = { sessionId: t.sessionId, via: t.via, codeGen: t.codeGen };
    }
    if (req.route === 'visited') none.visit = await visitOf(db, caller.userId, row.id);
    if (isOwner) return none;
    if (req.route === 'list' || (req.route === 'visited' && none.visit === 'list'))
      none.list = await this.listFactsOf(db, caller, row, now);
    const [ban, suspended] = await Promise.all([
      activeBanOf(db, row.id, caller.userId, now),
      suspendedAmong(db, [row.ownerId]),
    ]);
    none.activeBan = ban !== null;
    none.ownerSuspended = suspended.has(row.ownerId);
    // [D85c] Blocks either way with everyone inside or on the way in. A member who came in while the blocks
    // were read is checked too, until nobody new is there.
    const checked = new Set<PlayerId>([caller.userId]);
    for (let round = 0; round < 4; round++) {
      const fresh = (this.lives.get(row.id)?.session.memberIds() ?? []).filter((id) => !checked.has(id));
      if (fresh.length === 0) break;
      const pairs = await blocksAmong(db, [caller.userId, ...fresh]);
      if (pairs.some((p) => p.blockedId === caller.userId && fresh.includes(p.blockerId)))
        none.blockedByInside = true;
      if (pairs.some((p) => p.blockerId === caller.userId && fresh.includes(p.blockedId)))
        none.blockedInside = true;
      for (const id of fresh) checked.add(id);
    }
    return none;
  }

  /** Phase B: the list's facts of an entry (entry.ts ListEntryFacts): the account, the owner's block, the gate. */
  private async listFactsOf(db: Db, caller: RoomsCaller, row: RoomRow, now: number): Promise<ListEntryFacts> {
    const live = this.lives.get(row.id);
    const [account, blocks, ratings] = await Promise.all([
      accountFactsOf(db, caller.userId),
      publicBlocksAmong(db, [caller.userId, row.ownerId], now),
      gateRatingsOf(db, caller.userId, this.deps.ratingOption),
    ]);
    const gate = passesGate({
      ratings,
      option: this.deps.ratingOption,
      gate: live?.session.gate ?? gateOfRow(row),
      settledOnly: live?.session.settledOnly ?? row.settledOnly,
      roomGameType: live?.session.gameType ?? gameTypeOf(row.gameType),
    });
    return {
      publicBlocked: blocks.has(caller.userId),
      ownerPublicBlocked: blocks.has(row.ownerId),
      emailVerified: caller.emailVerified,
      level: account?.level ?? 1,
      accountAgeMs: account === null ? 0 : Math.max(0, now - account.createdAt),
      gate,
      listJoinAllowed: this.limiters.listJoins.allows(caller.userId, row.id),
      rules: this.publicRules,
    };
  }

  private placeOf(userId: PlayerId): AccountPlace | null {
    const place = this.places.get(userId);
    if (place !== null) return place;
    const queued = this.deps.queue?.placeOf(userId) ?? null;
    return queued === null ? null : { kind: queued };
  }

  private placeRoomInfo(place: AccountPlace): { guests: number; owner: RoomOwner } | null {
    if (place.kind !== 'room') return null;
    const live = this.lives.get(place.roomId);
    if (live === undefined) return null;
    return { guests: Math.max(0, live.session.memberCount - 1), owner: live.owner };
  }

  /** `leaveRoom`: the place the account is in goes first (a running ranked game never does). */
  private leavePlace(userId: PlayerId, place: AccountPlace): void {
    if (place.kind === 'queue') {
      this.deps.queue?.leaveQueue(userId);
      return;
    }
    if (place.kind !== 'room') return;
    const live = this.lives.get(place.roomId);
    live?.control?.leave(userId);
    // Gone from there whatever that room did (its lobby clears the place as the member goes).
    this.places.clear(userId, { kind: 'room', roomId: place.roomId });
  }

  private async ownerCard(db: Db, row: RoomRow): Promise<RoomOwner> {
    try {
      return await ownerCardOf(db, row.ownerId);
    } catch {
      return { name: '', avatarId: NO_AVATAR_ID, country: null };
    }
  }

  private async profileOf(caller: RoomsCaller): Promise<RoomMemberProfile> {
    try {
      return await readMemberProfile(this.db(), caller.userId, caller.name, this.deps.ratingOption);
    } catch (error) {
      // The card is decoration: the room still works with the name alone.
      this.deps.log.warn(`[rooms] the card of ${caller.userId} could not be read: ${errorText(error)}`);
      return { id: caller.userId, name: caller.name, avatarId: NO_AVATAR_ID, country: null, ratings: {} };
    }
  }

  /**
   * "כנס לחדר" with no live session: a new one (never two for one room, §5.3). `asPrivate`: it opens private
   * whatever the row says (DEC-20: the owner fell below the conditions of a public room, or they could not be read).
   */
  private async openSession(
    row: RoomRow,
    caller: RoomsCaller,
    appLanguage: string | null,
    asPrivate = false,
  ): Promise<LiveRoom | null> {
    const pending = this.opening.get(row.id);
    if (pending !== undefined) return pending;
    const opening = this.open(row, caller, appLanguage, asPrivate);
    this.opening.set(row.id, opening);
    try {
      return await opening;
    } finally {
      this.opening.delete(row.id);
    }
  }

  private async open(
    entered: RoomRow,
    caller: RoomsCaller,
    appLanguage: string | null,
    asPrivate: boolean,
  ): Promise<LiveRoom | null> {
    const db = this.db();
    const profile = await this.profileOf(caller);
    const previous = await latestSessionOf(db, entered.id).catch(() => null);
    // The row again, after the last await before the session is set: a rotation, a tagline or "הפוך לפרטי" that
    // committed while the room opened found no live session to update, so the session starts from the row as it
    // is now. No await from here to `lives.set`: anything later finds the live room.
    let row: RoomRow | null;
    try {
      row = await roomById(db, entered.id);
    } catch (error) {
      this.logError(`[rooms ${entered.id}] the room could not be read again`, error);
      return null;
    }
    if (row === null) return null;
    const already = this.lives.get(row.id);
    if (already !== undefined && !already.session.isClosed) return already;
    const now = this.deps.now();
    const restartHold = restartHoldOf(previous, now, {
      maxMembers: this.rules.maxMembers,
      restartHoldMs: ROOM_RULES.restartHoldMs,
    });
    const session = new RoomSession({
      roomId: row.id,
      sessionId: this.deps.newId(),
      owner: profile,
      gameType: gameTypeOf(row.gameType),
      visibility: asPrivate ? 'private' : row.visibility,
      publicAllowed: this.publicOn(),
      tagline: row.tagline,
      gate: gateOfRow(row),
      settledOnly: row.settledOnly,
      language: row.language ?? appLanguage,
      now: this.deps.now,
      rules: this.rules,
      restartHold,
    });
    let markReady!: () => void;
    const live: LiveRoom = {
      roomId: row.id,
      code: row.code,
      codeGen: codeGenOf(row),
      ownerId: row.ownerId,
      owner: { name: profile.name, avatarId: profile.avatarId, country: profile.country },
      session,
      claimId: this.deps.newId(),
      lobbyId: null,
      ready: new Promise<void>((resolve) => {
        markReady = resolve;
      }),
      control: null,
      game: null,
      restartedFrom: restartHold !== undefined && previous !== null ? previous.id : null,
      appLanguage,
      ownerLeague: profile.league ?? null,
      ownerRatings: profile.ratings,
    };
    this.sessions.getOrOpen(row.id, () => session);
    this.lives.set(row.id, live);
    this.lobbyClaims.set(live.claimId, live);
    try {
      await writeSessionOpened(db, {
        sessionId: session.sessionId,
        roomId: row.id,
        now,
        wasPublic: session.visibility === 'public',
      });
      live.lobbyId = await this.deps.colyseus.openLobby(live.claimId);
    } catch (error) {
      this.logError(`[rooms ${row.id}] the room did not open`, error);
      session.close('closed');
      this.sessionClosed(live, 'closed');
      return null;
    } finally {
      markReady();
    }
    this.stats.opened++;
    this.deps.log.info(`[rooms ${row.id}] session ${session.sessionId} opened by ${caller.userId}`);
    return live;
  }

  /** Close a live session from outside (an update, a deletion): its RoomLobby tells everyone. */
  private closeLive(live: LiveRoom, reason: RoomClosedReason): void {
    if (live.control !== null) live.control.close(reason);
    else {
      live.session.close(reason);
      this.sessionClosed(live, reason);
    }
  }

  private forgetPlacesOf(live: LiveRoom): void {
    for (const id of live.session.memberIds()) this.places.clear(id, { kind: 'room', roomId: live.roomId });
  }

  private track(write: Promise<unknown>, what: string): void {
    const p = write.catch((error: unknown) => this.logError(`[rooms] ${what} could not be written`, error));
    this.writes.add(p);
    void p.finally(() => this.writes.delete(p));
  }

  private refuse(error: RoomsErrorCode, countsAsMiss = false, message?: string): RoomsRefusal {
    this.stats.refused[error] = (this.stats.refused[error] ?? 0) + 1;
    return { ok: false, error, message: message ?? TEXT[error] ?? error, countsAsMiss };
  }

  /** An error to the log without the values a failed query quotes (a room code, an id): §16.7, no codes in logs. */
  private logError(message: string, error: unknown): void {
    this.deps.log.error(message, errorForLog(error));
  }
}

/** An error as one line of the log, without the values a failed query quotes (errorForLog). */
export function errorText(error: unknown): string {
  const safe = errorForLog(error);
  if (safe instanceof Error) return String(safe);
  if (typeof safe === 'object' && safe !== null && 'message' in safe) return String(safe.message);
  return String(safe);
}

/** rooms.game_type as a GameType (the column's check keeps it one; anything else reads as the default). */
const gameTypeOf = (v: string): GameType => (isGameType(v) ? v : ROOM_RULES.defaultGameType);
