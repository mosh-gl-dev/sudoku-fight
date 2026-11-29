import { type GameType, INITIAL_RATING, type PlayerId } from '@sudoku-fight/engine';
import type {
  RoomBanKind,
  RoomClosedReason,
  RoomCommandRefusal,
  RoomGameInfo,
  RoomGate,
  RoomLeftGuest,
  RoomMemberView,
  RoomPhase,
  RoomPresence,
  RoomRole,
  RoomTagline,
  RoomVia,
  RoomVisibility,
} from '@sudoku-fight/protocol';

import { PublicIdle } from './idle';
import {
  DEFAULT_ROOM_SESSION_RULES,
  type RoomEntryVia,
  type RoomMemberProfile,
  type RoomSessionRules,
} from './rules';

/**
 * A permanent room's live session, as rules only (§5, §6, §7.1, §9, §15, §16.4א). It takes over the waiting
 * room of the temporary friends room (friends/lobby.ts, FriendsLobby: seats in arrival order, a reservation
 * per ticket, the same account again takes its own seat, an away seat held, kicks, a block between two
 * members), with the rules of the permanent room:
 *
 * - The session opens when the owner enters, and the owner is always a member while it is open [R5]. The role
 *   never passes [D84b is gone]. The owner leaving closes it (`ownerLeft`); the owner's hold running out closes
 *   it (`ownerAway`). During a game either one makes it "closing" (no one new comes in, it closes at gameOver);
 *   the owner coming back before the end cancels that (§5.3) — unless a suspension made it (§15, [R53]).
 * - Capacity ROOM_RULES.maxMembers, the owner's seat included; an account on its way in (a ticket not used yet)
 *   holds its seat ROOM_RULES.lastSeatHoldMs, so of two on the last seat the first one the server took has it
 *   (§15). After a server update, `restartHold` keeps seats for the holders of a return ticket of an earlier
 *   session for ROOM_RULES.restartHoldMs: a newcomer can't take them (§15).
 * - Away ("לא בחדר כרגע", §5.4): an owner's place is held 6 h, a guest's 30 min (private). A player of the
 *   running game is never on that clock until gameOver: the grace of one who left the game starts there.
 * - "מוכן" [R71]: a guest's lamp is a switch; the owner's is lit unless "אני לא משחק הפעם" (sitOut, kept from
 *   game to game). Away is never lit. Whoever played is unlit at gameOver (the owner: back to !sitOut); a waiting
 *   guest's lamp is kept; going away unlights it. "התחל משחק" needs ROOM_RULES.minPlayers lit lamps, phase
 *   'waiting', and one game per session; its players are the lit members, in their order.
 * - phase: waiting → starting (the countdown) → playing (GO) → waiting at gameOver, even while everyone is still
 *   in the results; a game that failed to open goes back to waiting with the lamps kept (§9.3).
 * - Kick and ban [R67]: the owner, on a member (away included) or on one of left[]; never the owner. A player
 *   of the running game goes at gameOver (`leaving`, in the owner's copy). The room's database row is the
 *   caller's to write at once, with the visit row's deletion. A member taken out while away gets `kicked` from
 *   `back` in this session (wasKickedWhileAway).
 * - Lock [R68]: no one new comes in; resets when the session closes (a new session starts unlocked).
 * - left[] ("היו כאן במפגש הזה"): the guests who went this session, newest first, at most maxLeft, in memory.
 * - A2: "החלף קוד" makes every guest who came in by code (here, away, in the game, or on the way in) `codeStale`:
 *   from then on they get no code ("הקוד הוחלף"), until they come in again with the new code (codeKnown). The
 *   tagline [R4] and the visibility live here too, for the copies; the admin's "סגור את החדר" is adminClose().
 * - Phase B (stage 20): the visibility is the owner's choice (`storedVisibility`, rooms.visibility) AND whether
 *   public rooms are allowed now (setPublicAllowed: the server's switch, and no public-rooms block of the owner):
 *   `visibility` is the one every rule and copy uses. A change of it never takes anyone out [5.2]; an away
 *   member's place is held by the new visibility's hold from when it went away, never ending before now (DEC-23).
 *   The rating gate, "רק דירוג קבוע" and the room's language live here for the copies and the list. A public room
 *   asks its owner "עדיין כאן?" after ROOM_RULES.publicIdleMs of no activity and turns private without an answer
 *   (idle.ts, through nextDeadline/expire).
 *
 * Every change returns what it did (SessionChange): who is out and why (the caller sends them roomClosed and
 * closes their connection; a null reason means no message: they left themselves, or were not connected).
 */

export interface SessionChange {
  /** Members out of the room now, in order. `reason` null: no message (they left, or their place lapsed). */
  out: { id: PlayerId; reason: RoomClosedReason | null }[];
  /** The session closed (every member is in `out`). */
  closed: RoomClosedReason | null;
  /** The owner went during a game: the session closes at gameOver (§5.3). */
  closing?: true;
  /** Phase B: ask the owner "עדיין כאן?" (§5.5); the answer is due by this server time. */
  idleCheck?: number;
  /** Phase B: no answer in time: the room turned private (the caller writes the row, tells the owner). */
  idlePrivate?: true;
}

export type CommandResult<T> = { ok: true; value: T } | { ok: false; reason: RoomCommandRefusal };

/** A seat reserved now, or why not: the caller answers that (roomFull) or says the room is gone (notOpen). */
export type ReserveResult = { ok: true; seat: 'new' | 'held' } | { ok: false; error: 'roomFull' | 'notOpen' };

export type ConnectResult =
  /**
   * `takeover`: the account was connected already (another device): that connection gets `otherDevice`.
   * `returning`: it held its seat (away or connected), and keeps its place in the order.
   */
  { ok: true; takeover: boolean; returning: boolean } | { ok: false; error: 'notOpen' };

/** What a kick or ban did (the caller writes room_bans and deletes the visit row at once). */
export interface KickEffect {
  target: PlayerId;
  kind: RoomBanKind;
  /** How the target had come in (room_bans.via). */
  via: RoomVia;
  /** `now`: out now · `gameOver`: a player of the running game, out at gameOver · `left`: no longer here. */
  effective: 'now' | 'gameOver' | 'left';
  change: SessionChange;
}

/** A member, as the session keeps it (view.ts builds each receiver's copy from snapshot()). */
export interface SessionMember extends RoomMemberView {
  /** How this member came in (the owner: 'owner'); the code is shown by it (§7.2). */
  entry: RoomEntryVia;
  /** Taken out or banned while in the game (the owner's copy shows `leaving`). */
  leavingKind: RoomBanKind | null;
  /** When the hold of an away member runs out; null: connected, or not on the clock. */
  awayUntil: number | null;
  /** In by code before the code was rotated (A2, D158): no code in its copy, `codeRotated` instead. */
  codeStale: boolean;
}

export interface SessionLeftGuest extends RoomLeftGuest {
  via: RoomVia;
}

export interface SessionSnapshot {
  roomId: string;
  sessionId: string;
  ownerId: PlayerId;
  /** Now: the owner's choice, and public rooms allowed (phase B). */
  visibility: RoomVisibility;
  /** Phase B: the rating gate (`{}`: none), and the room's language this session (null: none). */
  gate: RoomGate;
  language: string | null;
  locked: boolean;
  gameType: GameType;
  phase: RoomPhase;
  closing: boolean;
  game: RoomGameInfo | null;
  sitOut: boolean;
  /** "סגנון החדר" (A2); null: none. */
  tagline: RoomTagline | null;
  members: SessionMember[];
  left: SessionLeftGuest[];
}

/** What decideEntry (entry.ts) needs to know about the session, for one account. */
export interface SessionEntryView {
  sessionId: string;
  locked: boolean;
  closing: boolean;
  visibility: RoomVisibility;
  ownerAway: boolean;
  phase: RoomPhase;
  /** The account holds a seat (connected, away, in the game): its entry is a return. */
  holdsSeat: boolean;
  /** How the account holding a seat came in this session (null: it holds none). */
  heldVia: RoomEntryVia | null;
  /** The owner took the account out or banned it while it was away, in this session (`back` → kicked). */
  kickedWhileAway: boolean;
  /**
   * The account plays the running game and was taken out during it (a kick, a ban, a block, a suspension): it
   * goes at gameOver (§7.1), and its seat is still its own until then.
   */
  leavingAtGameOver: boolean;
  /** Seats a newcomer may take now (the restart hold kept aside). */
  freeSeats: number;
  /** Seats a holder of an earlier session's return ticket may take now. */
  freeSeatsForTicket: number;
  /** Everyone in the room or on the way in (blocks are checked against them). */
  memberIds: PlayerId[];
}

export interface RoomSessionOptions {
  roomId: string;
  /** room_sessions.id (the caller draws it). */
  sessionId: string;
  owner: RoomMemberProfile;
  gameType: GameType;
  now: () => number;
  /** rooms.visibility (the owner's choice); default 'private'. */
  visibility?: RoomVisibility;
  /** Phase B: public rooms are allowed now (the switch on, no block of the owner); default true. */
  publicAllowed?: boolean;
  /** rooms.tagline (A2); default none. */
  tagline?: RoomTagline | null;
  /** Phase B: rooms.gate and rooms.settled_only; default none. */
  gate?: RoomGate;
  settledOnly?: boolean;
  /** Phase B: the room's language this session (rooms.language, else the owner's app language); default none. */
  language?: string | null;
  rules?: Partial<RoomSessionRules>;
  /**
   * The session opened right after a server update: `seats` seats are kept until `until` for the holders of a
   * return ticket of an earlier session (each one who comes back with one uses one) [§15].
   */
  restartHold?: { until: number; seats: number };
}

interface Member {
  profile: RoomMemberProfile;
  role: RoomRole;
  entry: RoomEntryVia;
  connected: boolean;
  awayUntil: number | null;
  /** When the away clock started (phase B: a visibility change holds the place by the new hold from then). */
  awaySince: number | null;
  /** A guest's lamp (the owner's is !sitOut). */
  ready: boolean;
  inResults: boolean;
  leavingKind: RoomBanKind | null;
  /** Out at gameOver, with this reason (a kick or ban, a block, a suspension). */
  outAtGameOver: RoomClosedReason | null;
  codeStale: boolean;
}

interface Pending {
  until: number;
  entry: RoomEntryVia;
  codeStale: boolean;
}

interface Game {
  players: PlayerId[];
  startsAt: number | null;
  /** Left the game before its end (surrendered, disqualified, gone): waits at the table again. */
  gone: Set<PlayerId>;
}

const EMPTY: SessionChange = { out: [], closed: null };

export class RoomSession {
  readonly roomId: string;
  readonly sessionId: string;
  readonly ownerId: PlayerId;
  readonly openedAt: number;
  private readonly rules: RoomSessionRules;
  private readonly now: () => number;
  private readonly memberList: Member[] = [];
  private readonly pending = new Map<PlayerId, Pending>();
  private readonly leftList: SessionLeftGuest[] = [];
  private readonly kickedAway = new Set<PlayerId>();
  private type: GameType;
  /** The owner's choice (rooms.visibility). */
  private vis: RoomVisibility;
  /** Phase B: public rooms allowed now (the switch, the owner's block). */
  private publicAllowed: boolean;
  private gateNow: RoomGate;
  private settledOnlyNow: boolean;
  private languageNow: string | null;
  private readonly idle: PublicIdle;
  private taglineNow: RoomTagline | null;
  private isLocked = false;
  private sittingOut = false;
  private currentPhase: RoomPhase = 'waiting';
  private game: Game | null = null;
  /** The owner went during a game: the reason the session closes with at gameOver. */
  private closingReason: RoomClosedReason | null = null;
  /** A suspension made it closing: the owner coming back does not cancel it. */
  private closingFinal = false;
  /** The owner left on purpose, or the owner's hold ran out, during a game. */
  private ownerGone = false;
  private closedWith: RoomClosedReason | null = null;
  private restartHold: { until: number; seats: number } | null;
  private ticketsUsed = 0;
  private gamesPlayed = 0;
  private peak = 1;
  private gameStartedTime: number | null = null;

  constructor(o: RoomSessionOptions) {
    this.roomId = o.roomId;
    this.sessionId = o.sessionId;
    this.ownerId = o.owner.id;
    this.now = o.now;
    this.rules = { ...DEFAULT_ROOM_SESSION_RULES, ...o.rules };
    this.type = o.gameType;
    this.vis = o.visibility ?? 'private';
    this.publicAllowed = o.publicAllowed ?? true;
    this.gateNow = o.gate ?? {};
    this.settledOnlyNow = o.settledOnly ?? false;
    this.languageNow = o.language ?? null;
    this.idle = new PublicIdle(this.rules, o.now);
    this.taglineNow = o.tagline ?? null;
    this.restartHold = o.restartHold ?? null;
    this.openedAt = o.now();
    // The owner is a member from the start; until the app connects, the place holds as a reservation would.
    this.memberList.push({
      profile: o.owner,
      role: 'owner',
      entry: 'owner',
      connected: false,
      awayUntil: this.openedAt + this.rules.lastSeatHoldMs,
      awaySince: null,
      ready: true,
      inResults: false,
      leavingKind: null,
      outAtGameOver: null,
      codeStale: false,
    });
  }

  // -- views ---------------------------------------------------------------------------------------------

  get gameType(): GameType {
    return this.type;
  }

  /** The visibility every rule and copy goes by: public only when the owner chose it and it is allowed now. */
  get visibility(): RoomVisibility {
    return this.vis === 'public' && this.publicAllowed ? 'public' : 'private';
  }

  /** The owner's choice, as rooms.visibility keeps it (phase B: kept while public rooms are not allowed). */
  get storedVisibility(): RoomVisibility {
    return this.vis;
  }

  /** Phase B: the rating gate (`{}`: none). */
  get gate(): RoomGate {
    return this.gateNow;
  }

  get settledOnly(): boolean {
    return this.settledOnlyNow;
  }

  /** Phase B: the room's language this session; null: none known. */
  get language(): string | null {
    return this.languageNow;
  }

  /** Phase B: the deadline of the owner's open "עדיין כאן?", or null. */
  get idleAsking(): number | null {
    return this.idle.asking;
  }

  get tagline(): RoomTagline | null {
    return this.taglineNow;
  }

  get locked(): boolean {
    return this.isLocked;
  }

  get sitOut(): boolean {
    return this.sittingOut;
  }

  get phase(): RoomPhase {
    return this.currentPhase;
  }

  get closing(): boolean {
    return this.closingReason !== null;
  }

  /** The reason the session closed with; null while open. */
  get closedReason(): RoomClosedReason | null {
    return this.closedWith;
  }

  get isClosed(): boolean {
    return this.closedWith !== null;
  }

  /** Games started in this session (room_sessions.games). */
  get games(): number {
    return this.gamesPlayed;
  }

  /** The most members at once (room_sessions.peak_members). */
  get peakMembers(): number {
    return this.peak;
  }

  /** When the running game started (null: none). */
  get gameStartedAt(): number | null {
    return this.gameStartedTime;
  }

  get gameInfo(): RoomGameInfo | null {
    return this.game === null ? null : { startsAt: this.game.startsAt, players: [...this.game.players] };
  }

  /** Seats taken: members (away and in game included) and accounts on their way in. */
  get taken(): number {
    return this.memberList.length + this.livePending().length;
  }

  /** Members now (not the ones on their way in). */
  get memberCount(): number {
    return this.memberList.length;
  }

  holds(id: PlayerId): boolean {
    return this.find(id) !== undefined;
  }

  /** Everyone in the room or on the way in. */
  memberIds(): PlayerId[] {
    return [...this.memberList.map((m) => m.profile.id), ...this.livePending()];
  }

  wasKickedWhileAway(id: PlayerId): boolean {
    return this.kickedAway.has(id);
  }

  presenceOf(id: PlayerId): RoomPresence | null {
    const m = this.find(id);
    return m === undefined ? null : this.presence(m);
  }

  get ownerAway(): boolean {
    return this.presence(this.owner()) === 'away';
  }

  /** The lit lamps, in the members' order: the players of the next game. */
  lit(): PlayerId[] {
    return this.memberList.filter((m) => this.isLit(m)).map((m) => m.profile.id);
  }

  /** Seats free now for a newcomer (`forTicket`: for a holder of an earlier session's return ticket). */
  freeSeats(forTicket = false, forId?: PlayerId): number {
    const pending = this.livePending().filter((id) => id !== forId).length;
    const kept = forTicket ? 0 : this.restartSeatsLeft();
    return this.rules.maxMembers - this.memberList.length - pending - kept;
  }

  entryView(id: PlayerId): SessionEntryView {
    return {
      sessionId: this.sessionId,
      locked: this.isLocked,
      closing: this.closing,
      visibility: this.visibility,
      ownerAway: this.ownerAway,
      phase: this.currentPhase,
      holdsSeat: this.holds(id),
      heldVia: this.find(id)?.entry ?? null,
      kickedWhileAway: this.kickedAway.has(id),
      leavingAtGameOver: (this.find(id)?.outAtGameOver ?? null) !== null,
      freeSeats: this.freeSeats(false, id),
      freeSeatsForTicket: this.freeSeats(true, id),
      memberIds: this.memberIds(),
    };
  }

  /** The session as one viewer of "חדרים שהייתי בהם" sees it (protocol roomStateOf takes it). */
  visitedFacts(viewerId: PlayerId): {
    visibility: RoomVisibility;
    locked: boolean;
    closing: boolean;
    ownerAway: boolean;
    phase: RoomPhase;
    members: number;
    maxMembers: number;
    freeSeats: number;
    holdsSeat: boolean;
  } {
    return {
      visibility: this.visibility,
      locked: this.isLocked,
      closing: this.closing,
      ownerAway: this.ownerAway,
      phase: this.currentPhase,
      members: this.taken,
      maxMembers: this.rules.maxMembers,
      // As the entry counts them (entry.ts): the seats kept after a server update are not a newcomer's.
      freeSeats: this.freeSeats(false, viewerId),
      holdsSeat: this.holds(viewerId),
    };
  }

  /** Everything a receiver's copy is built from (view.ts). */
  snapshot(): SessionSnapshot {
    return {
      roomId: this.roomId,
      sessionId: this.sessionId,
      ownerId: this.ownerId,
      visibility: this.visibility,
      gate: this.gateNow,
      language: this.languageNow,
      locked: this.isLocked,
      gameType: this.type,
      phase: this.currentPhase,
      closing: this.closing,
      game: this.gameInfo,
      sitOut: this.sittingOut,
      tagline: this.taglineNow,
      members: this.memberList.map((m) => this.memberView(m)),
      left: this.leftList.map((l) => ({ ...l })),
    };
  }

  /**
   * The next time something runs out (an away place, a reservation, phase B's idle question); null: nothing. The
   * idle clock follows the session's state here: the waiting room asks this after every change (schedule()).
   */
  nextDeadline(): number | null {
    if (this.isClosed) return null;
    this.syncIdle();
    const idle = this.idle.deadline();
    const times = [
      ...this.memberList.flatMap((m) => (m.awayUntil === null ? [] : [m.awayUntil])),
      ...[...this.pending.values()].map((p) => p.until),
      ...(idle === null ? [] : [idle]),
    ];
    return times.length === 0 ? null : Math.min(...times);
  }

  // -- seats ---------------------------------------------------------------------------------------------

  /**
   * A seat for an account on its way in, after decideEntry said yes (entry.ts): `new` for a newcomer, `ticket`
   * for the holder of an earlier session's return ticket (it may use the seats the restart hold keeps). An
   * account that holds a seat already keeps it (`held`). Checked again here: two on the last seat.
   */
  reserve(
    id: PlayerId,
    entry: RoomEntryVia,
    kind: 'new' | 'ticket' = 'new',
    opts: { codeStale?: boolean } = {},
  ): ReserveResult {
    if (this.isClosed) return { ok: false, error: 'notOpen' };
    if (this.holds(id)) return { ok: true, seat: 'held' };
    if (this.freeSeats(kind === 'ticket', id) < 1) return { ok: false, error: 'roomFull' };
    if (kind === 'ticket' && !this.pending.has(id) && this.restartSeatsLeft() > 0) this.ticketsUsed++;
    this.pending.set(id, {
      until: this.now() + this.rules.lastSeatHoldMs,
      entry,
      // Only a code entrant has a code to lose (D158).
      codeStale: entry === 'code' && opts.codeStale === true,
    });
    return { ok: true, seat: 'new' };
  }

  /** A reservation that could not be used (the ticket was not handed out): the seat is free again. */
  cancel(id: PlayerId): void {
    this.pending.delete(id);
  }

  /**
   * The account's app connected with its ticket. A member takes its own place back (another device: the old
   * connection goes with `otherDevice`); the owner coming back cancels "closing" (not a suspension's). Profiles
   * are read again on the way in (§15: a reset name shows).
   */
  connect(profile: RoomMemberProfile): ConnectResult {
    if (this.isClosed) return { ok: false, error: 'notOpen' };
    const id = profile.id;
    const m = this.find(id);
    if (m !== undefined) {
      const takeover = m.connected;
      m.profile = { ...profile };
      m.connected = true;
      m.awayUntil = null;
      m.awaySince = null;
      if (m.role === 'owner') {
        this.ownerGone = false;
        if (this.closingReason !== null && !this.closingFinal) this.closingReason = null;
      }
      this.pending.delete(id);
      this.kickedAway.delete(id);
      return { ok: true, takeover, returning: true };
    }
    const p = this.pending.get(id);
    if (p === undefined || p.until <= this.now()) {
      this.pending.delete(id);
      return { ok: false, error: 'notOpen' };
    }
    this.pending.delete(id);
    this.memberList.push({
      profile: { ...profile },
      role: 'guest',
      entry: p.entry === 'owner' ? 'code' : p.entry,
      connected: true,
      awayUntil: null,
      awaySince: null,
      ready: false,
      inResults: false,
      leavingKind: null,
      outAtGameOver: null,
      codeStale: p.codeStale,
    });
    this.removeFromLeft(id);
    this.kickedAway.delete(id);
    this.peak = Math.max(this.peak, this.memberList.length);
    // A guest came in: activity (§5.5).
    this.idle.activity();
    return { ok: true, takeover: false, returning: false };
  }

  /** The connection was lost (background, closed app): the place is held (§5.4). Returns the hold's end. */
  drop(id: PlayerId): number | null {
    const m = this.find(id);
    if (m === undefined || this.isClosed) return null;
    m.connected = false;
    m.inResults = false;
    if (m.role === 'guest') m.ready = false;
    // A player of the running game (gone from it or not) starts the clock at gameOver; so does an owner who
    // already went during the game (the session closes then).
    if (this.isRunningPlayer(id, true) || (m.role === 'owner' && this.ownerGone)) {
      m.awayUntil = null;
      m.awaySince = null;
      return null;
    }
    m.awaySince = this.now();
    m.awayUntil = m.awaySince + this.holdOf(m.role);
    return m.awayUntil;
  }

  /**
   * "החלף קוד" (A2, D158): every guest who came in by code (a member in any presence, or one on the way in with
   * a ticket handed out before) loses the code from now on: `codeStale`. The flag survives presence changes, a
   * game and a held-seat return; it goes when the account comes in again with the new code (codeKnown) or
   * leaves and enters anew. The owner and `list` entrants are untouched. Returns how many it marked.
   */
  codeRotated(): number {
    if (this.isClosed) return 0;
    let marked = 0;
    for (const m of this.memberList)
      if (m.role === 'guest' && m.entry === 'code' && !m.codeStale) {
        m.codeStale = true;
        marked++;
      }
    for (const p of this.pending.values())
      if (p.entry === 'code' && !p.codeStale) {
        p.codeStale = true;
        marked++;
      }
    return marked;
  }

  /** The account (a member, or one on the way in) lost the code to a rotation (A2). */
  isCodeStale(id: PlayerId): boolean {
    return this.find(id)?.codeStale ?? this.pending.get(id)?.codeStale ?? false;
  }

  /** The account entered with the room's current code (code/join): it sees the code again. */
  codeKnown(id: PlayerId): void {
    const m = this.find(id);
    if (m !== undefined) m.codeStale = false;
    const p = this.pending.get(id);
    if (p !== undefined) p.codeStale = false;
  }

  /** "סגנון החדר" changed (A2; PATCH /v1/rooms/mine wrote the row first). */
  setTagline(tagline: RoomTagline | null): void {
    this.taglineNow = tagline;
  }

  /**
   * The owner's choice of visibility changed (phase B's settings; the admin's "הפוך לפרטי", A2; a block or the idle
   * question): nobody goes (5.2); the away places are held by the new hold (rebaseHolds).
   */
  setVisibility(visibility: RoomVisibility): void {
    const before = this.visibility;
    this.vis = visibility;
    this.rebaseHolds(before);
  }

  /**
   * Phase B: whether public rooms are allowed now (the server's switch on, and no public-rooms block of the owner).
   * Off: the room is private in every rule and copy, and its stored choice is kept for when it is on again.
   */
  setPublicAllowed(allowed: boolean): void {
    const before = this.visibility;
    this.publicAllowed = allowed;
    this.rebaseHolds(before);
  }

  /** Phase B: the gate, "רק דירוג קבוע" and the room's language changed (the settings; PATCH wrote the row first). */
  setSettings(s: { gate?: RoomGate; settledOnly?: boolean; language?: string | null }): void {
    if (s.gate !== undefined) this.gateNow = s.gate;
    if (s.settledOnly !== undefined) this.settledOnlyNow = s.settledOnly;
    if (s.language !== undefined) this.languageNow = s.language;
  }

  /**
   * Phase B: the owner's "אני כאן" (the command stillHere) to "עדיין כאן?": the idle clock starts again. A guest's:
   * notOwner. With no clock running (a private room, a game) nothing happens, and that is no refusal.
   */
  stillHere(by: PlayerId): CommandResult<boolean> {
    const refused = this.ownerOnly(by);
    if (refused !== null) return { ok: false, reason: refused };
    return { ok: true, value: this.idle.answered() };
  }

  /**
   * The admin's "סגור את החדר" (A2, D163): with no game the session closes now (`closed` to everyone). With a game
   * running it becomes "closing" for good, as a suspended owner's does [R53]: the game plays to its end, and the
   * owner coming back (or still being here) does not cancel it. A running game is never cut.
   */
  adminClose(): SessionChange {
    if (this.isClosed) return EMPTY;
    if (this.game === null) return this.close('closed');
    this.closingReason = 'closed';
    this.closingFinal = true;
    return { out: [], closed: null, closing: true };
  }

  /** A member's name, avatar, country or ratings read again (§15: at the end of every game, too). */
  updateProfile(profile: RoomMemberProfile): void {
    const m = this.find(profile.id);
    if (m !== undefined) m.profile = { ...profile };
  }

  /** Back at the table from the results screen (presence 'inResults' → 'here'). */
  returnedToTable(id: PlayerId): void {
    const m = this.find(id);
    if (m !== undefined) m.inResults = false;
  }

  /**
   * `leave`: a guest leaves (the place is free at once, and the guest goes to left[]); the owner closes the
   * room (the app asked first), or during a game makes it "closing" (§5.3).
   */
  leave(id: PlayerId): SessionChange {
    if (this.isClosed) return EMPTY;
    this.pending.delete(id);
    const m = this.find(id);
    if (m === undefined) return EMPTY;
    if (m.role === 'owner') {
      if (this.game !== null) {
        this.ownerGone = true;
        m.connected = false;
        m.awayUntil = null;
        m.inResults = false;
        // A closing for good (a suspension, the admin) keeps its reason.
        if (!this.closingFinal) this.closingReason = 'ownerLeft';
        return { out: [], closed: null, closing: true };
      }
      return this.close('ownerLeft', id);
    }
    this.remove(m);
    return { out: [{ id, reason: null }], closed: null };
  }

  /**
   * Away places whose hold ran out and reservations that lapsed, as of now; and (phase B) the idle question of a
   * public room: asked (`idleCheck`), or unanswered in time (`idlePrivate`: the room is private now).
   */
  expire(): SessionChange {
    if (this.isClosed) return EMPTY;
    const now = this.now();
    for (const [id, p] of this.pending) if (p.until <= now) this.pending.delete(id);
    const out: SessionChange['out'] = [];
    for (const m of [...this.memberList]) {
      if (m.awayUntil === null || m.awayUntil > now || m.role === 'owner') continue;
      this.remove(m);
      out.push({ id: m.profile.id, reason: null });
    }
    const owner = this.owner();
    if (owner.awayUntil !== null && owner.awayUntil <= now) {
      if (this.game !== null) {
        owner.awayUntil = null;
        owner.awaySince = null;
        this.ownerGone = true;
        if (this.closingReason === null) this.closingReason = 'ownerAway';
        return { out, closed: null, closing: true };
      }
      const closed = this.close('ownerAway');
      return { out: [...out, ...closed.out], closed: closed.closed };
    }
    this.syncIdle();
    const idle = this.idle.expire();
    if (idle?.type === 'check') return { out, closed: null, idleCheck: idle.deadline };
    if (idle?.type === 'private') {
      this.setVisibility('private');
      return { out, closed: null, idlePrivate: true };
    }
    return { out, closed: null };
  }

  /** The session closes for everyone (an admin, a server update, the owner moved on…). */
  close(reason: RoomClosedReason, leaver?: PlayerId): SessionChange {
    if (this.isClosed) return EMPTY;
    const out = this.memberList.map((m) => ({
      id: m.profile.id,
      reason: m.profile.id === leaver ? null : reason,
    }));
    this.memberList.splice(0);
    this.pending.clear();
    this.leftList.splice(0);
    this.kickedAway.clear();
    this.game = null;
    this.currentPhase = 'waiting';
    this.closingReason = null;
    this.closedWith = reason;
    return { out, closed: reason };
  }

  /**
   * A block between two accounts in the room (§13.4) [D85c]: the blocked one goes, or the blocker when the
   * blocked one is the owner (`removed`). A player of the running game goes at gameOver. null: it touches no one
   * here.
   */
  block(blockerId: PlayerId, blockedId: PlayerId): SessionChange | null {
    if (this.isClosed || blockerId === blockedId) return null;
    const ids = this.memberIds();
    if (!ids.includes(blockerId) || !ids.includes(blockedId)) return null;
    const outId = blockedId === this.ownerId ? blockerId : blockedId;
    if (this.pending.has(outId) && !this.holds(outId)) {
      this.pending.delete(outId);
      return EMPTY;
    }
    const m = this.find(outId)!;
    if (this.isRunningPlayer(outId, false)) {
      m.outAtGameOver = 'removed';
      return EMPTY;
    }
    this.remove(m);
    return { out: [{ id: outId, reason: 'removed' }], closed: null };
  }

  /**
   * An account in the room was suspended (§15, [R53]). A guest goes now ('closed'), or at gameOver when it plays.
   * The owner: the session closes now, or during a game becomes "closing" for good (the owner's coming back
   * does not cancel it); the caller closes the owner's own connection.
   */
  suspend(id: PlayerId): SessionChange | null {
    const m = this.find(id);
    if (this.isClosed || m === undefined) return null;
    if (m.role === 'owner') {
      if (this.game === null) return this.close('closed');
      this.closingReason = 'closed';
      this.closingFinal = true;
      this.ownerGone = true;
      m.connected = false;
      m.awayUntil = null;
      return { out: [], closed: null, closing: true };
    }
    if (this.isRunningPlayer(id, false)) {
      m.outAtGameOver = 'closed';
      return EMPTY;
    }
    this.remove(m);
    return { out: [{ id, reason: 'closed' }], closed: null };
  }

  // -- commands (16.4א) ----------------------------------------------------------------------------------

  /** Everyone: the lamp. Not while playing in the game. The owner's lamp is "אני לא משחק הפעם" turned over. */
  setReady(by: PlayerId, ready: boolean): CommandResult<boolean> {
    const m = this.find(by);
    if (this.isClosed || m === undefined) return { ok: false, reason: 'badCommand' };
    if (this.isRunningPlayer(by, true)) return { ok: false, reason: 'gameRunning' };
    m.inResults = false;
    if (m.role === 'owner') this.sittingOut = !ready;
    else m.ready = ready;
    return { ok: true, value: ready };
  }

  /** The owner: the game type of the next game (saved to rooms.game_type); not while a game runs. */
  setGameType(by: PlayerId, gameType: GameType): CommandResult<GameType> {
    const refused = this.ownerOnly(by);
    if (refused !== null) return { ok: false, reason: refused };
    if (this.currentPhase !== 'waiting') return { ok: false, reason: 'gameRunning' };
    this.type = gameType;
    return { ok: true, value: gameType };
  }

  /** The owner: "אני לא משחק הפעם" [R71]; kept from game to game. */
  setSitOut(by: PlayerId, sitOut: boolean): CommandResult<boolean> {
    const refused = this.ownerOnly(by);
    if (refused !== null) return { ok: false, reason: refused };
    this.sittingOut = sitOut;
    return { ok: true, value: sitOut };
  }

  /** The owner: "נעל את החדר" [R68]. */
  setLocked(by: PlayerId, locked: boolean): CommandResult<boolean> {
    const refused = this.ownerOnly(by);
    if (refused !== null) return { ok: false, reason: refused };
    this.isLocked = locked;
    return { ok: true, value: locked };
  }

  /**
   * The owner: "הוצא מהחדר" (kick) or "חסום מהחדר" (ban) [R67], on a member (away included) or one of left[];
   * never the owner. `banListFull`: the room has ROOM_RULES.maxBans bans and the target is not one of them
   * (the caller counts them in room_bans): a ban is refused, a kick still works.
   */
  kick(
    by: PlayerId,
    target: PlayerId,
    kind: RoomBanKind,
    opts: { banListFull?: boolean } = {},
  ): CommandResult<KickEffect> {
    const refused = this.ownerOnly(by);
    if (refused !== null) return { ok: false, reason: refused };
    if (target === this.ownerId) return { ok: false, reason: 'badCommand' };
    const m = this.find(target);
    const left = this.leftList.find((l) => l.id === target);
    if (m === undefined && left === undefined) return { ok: false, reason: 'badCommand' };
    if (kind === 'ban' && opts.banListFull === true) return { ok: false, reason: 'banListFull' };

    if (m === undefined) {
      // Gone already: only the row. A ban takes the guest off the list (nothing more to do); a kick leaves it.
      if (kind === 'ban') this.removeFromLeft(target);
      return { ok: true, value: { target, kind, via: left!.via, effective: 'left', change: EMPTY } };
    }
    const via: RoomVia = m.entry === 'list' ? 'list' : 'code';
    if (this.isRunningPlayer(target, false)) {
      // A ban over a kick wins.
      m.leavingKind = m.leavingKind === 'ban' ? 'ban' : kind;
      m.outAtGameOver = 'kicked';
      return { ok: true, value: { target, kind, via, effective: 'gameOver', change: EMPTY } };
    }
    if (!m.connected) this.kickedAway.add(target);
    this.remove(m, kind === 'ban');
    return {
      ok: true,
      value: {
        target,
        kind,
        via,
        effective: 'now',
        change: { out: [{ id: target, reason: 'kicked' }], closed: null },
      },
    };
  }

  /** The owner: "התחל משחק" with the lit lamps (§9.3). The caller opens roomGame and sends the tickets. */
  start(by: PlayerId): CommandResult<{ players: PlayerId[] }> {
    const refused = this.ownerOnly(by);
    if (refused !== null) return { ok: false, reason: refused };
    if (this.currentPhase !== 'waiting' || this.game !== null) return { ok: false, reason: 'gameRunning' };
    const players = this.lit();
    if (players.length < this.rules.minPlayers) return { ok: false, reason: 'notEnoughPlayers' };
    this.currentPhase = 'starting';
    this.game = { players, startsAt: null, gone: new Set() };
    for (const id of players) this.find(id)!.inResults = false;
    return { ok: true, value: { players: [...players] } };
  }

  // -- the game (roomGame reports) -----------------------------------------------------------------------

  /** The countdown began: GO is at `startsAt` (server ms). */
  countdown(startsAt: number): void {
    if (this.game !== null) this.game.startsAt = startsAt;
  }

  /** GO: the game runs. */
  gameStarted(): void {
    if (this.game === null || this.isClosed) return;
    this.currentPhase = 'playing';
    this.gamesPlayed++;
    this.gameStartedTime = this.now();
    this.idle.activity();
  }

  /**
   * A player left the game before its end (surrendered, disqualified, gone): back at the table, waiting. A
   * guest's lamp goes off now (it played; the owner's follows sitOut, as at gameOver).
   */
  playerLeftGame(id: PlayerId): void {
    if (this.game?.players.includes(id) !== true) return;
    this.game.gone.add(id);
    const m = this.find(id);
    if (m !== undefined && m.role === 'guest') m.ready = false;
  }

  /**
   * The game room did not open, or its countdown was called off (fewer than 2 left): waiting again, the lamps
   * kept (§9.3). The caller sends gameFailed.
   */
  gameFailed(): SessionChange {
    if (this.game === null || this.isClosed) return EMPTY;
    this.game = null;
    this.currentPhase = 'waiting';
    this.gameStartedTime = null;
    return this.settleGameEnd();
  }

  /**
   * gameOver (§9.5, §9.6): waiting again, even while everyone is in the results. Whoever played is unlit (the
   * owner: back to !sitOut), shows "in the results" while connected, and starts the away clock now if not
   * connected. Kicks, bans, blocks and suspensions of players take effect; a closing session closes.
   */
  gameOver(): SessionChange {
    if (this.game === null || this.isClosed) return EMPTY;
    const now = this.now();
    for (const id of this.game.players) {
      const m = this.find(id);
      if (m === undefined) continue;
      if (m.role === 'guest') m.ready = false;
      m.inResults = m.connected;
      if (!m.connected && !(m.role === 'owner' && this.ownerGone)) {
        m.awaySince = now;
        m.awayUntil = now + this.holdOf(m.role);
      }
    }
    this.game = null;
    this.currentPhase = 'waiting';
    this.gameStartedTime = null;
    // A gameOver is activity (§5.5): the clock starts again from here once it runs (the owner back at the table).
    this.idle.sync(false);
    return this.settleGameEnd();
  }

  // -- helpers -------------------------------------------------------------------------------------------

  /** After a game: those marked go, and a closing session closes. */
  private settleGameEnd(): SessionChange {
    const out: SessionChange['out'] = [];
    for (const m of [...this.memberList]) {
      if (m.outAtGameOver === null) continue;
      const reason = m.outAtGameOver;
      if (reason === 'kicked' && !m.connected) this.kickedAway.add(m.profile.id);
      this.remove(m, m.leavingKind === 'ban');
      out.push({ id: m.profile.id, reason });
    }
    if (this.closingReason !== null) {
      const closed = this.close(this.closingReason);
      return { out: [...out, ...closed.out], closed: closed.closed };
    }
    return { out, closed: null };
  }

  private ownerOnly(by: PlayerId): RoomCommandRefusal | null {
    if (this.isClosed || !this.holds(by)) return 'badCommand';
    return by === this.ownerId ? null : 'notOwner';
  }

  private owner(): Member {
    return this.memberList.find((m) => m.role === 'owner')!;
  }

  private find(id: PlayerId): Member | undefined {
    return this.memberList.find((m) => m.profile.id === id);
  }

  /** A player of the running game; `includeGone`: also one who already left it. */
  private isRunningPlayer(id: PlayerId, includeGone: boolean): boolean {
    const g = this.game;
    if (g === null || !g.players.includes(id)) return false;
    return includeGone || !g.gone.has(id);
  }

  private presence(m: Member): RoomPresence {
    if (this.isRunningPlayer(m.profile.id, false)) return 'inGame';
    if (!m.connected) return 'away';
    return m.inResults ? 'inResults' : 'here';
  }

  private isLit(m: Member): boolean {
    const presence = this.presence(m);
    if (presence === 'away' || presence === 'inGame') return false;
    return m.role === 'owner' ? !this.sittingOut && !this.ownerGone : m.ready;
  }

  private memberView(m: Member): SessionMember {
    const p = m.profile;
    return {
      id: p.id,
      name: p.name,
      avatarId: p.avatarId,
      country: p.country,
      rating: p.ratings[this.type] ?? INITIAL_RATING,
      role: m.role,
      presence: this.presence(m),
      ready: this.isLit(m),
      entry: m.entry,
      leavingKind: m.leavingKind,
      awayUntil: m.awayUntil,
      codeStale: m.codeStale,
    };
  }

  private holdOf(role: RoomRole, visibility: RoomVisibility = this.visibility): number {
    return (role === 'owner' ? this.rules.ownerAwayHoldMs : this.rules.guestAwayHoldMs)[visibility];
  }

  /**
   * Phase B (5.4, DEC-23): the visibility now changed from `before`: each away member's place is held by the new
   * visibility's hold, counted from when it went away, and never ending before now.
   */
  private rebaseHolds(before: RoomVisibility): void {
    const after = this.visibility;
    if (after === before || this.isClosed) return;
    const now = this.now();
    for (const m of this.memberList)
      if (m.awayUntil !== null && m.awaySince !== null)
        m.awayUntil = Math.max(now, m.awaySince + this.holdOf(m.role, after));
  }

  /** Phase B: the idle clock runs while the room is public, its owner here, and no game starting or running. */
  private syncIdle(): void {
    const owner = this.memberList.find((m) => m.role === 'owner');
    const running =
      !this.isClosed &&
      this.visibility === 'public' &&
      this.currentPhase === 'waiting' &&
      owner !== undefined &&
      this.presence(owner) === 'here';
    this.idle.sync(running);
  }

  private livePending(): PlayerId[] {
    const now = this.now();
    return [...this.pending].filter(([id, p]) => p.until > now && !this.holds(id)).map(([id]) => id);
  }

  private restartSeatsLeft(): number {
    const h = this.restartHold;
    if (h === null || this.now() >= h.until) return 0;
    return Math.max(0, h.seats - this.ticketsUsed);
  }

  /** A guest's place goes; the guest joins left[] (newest first), unless banned (nothing more to do with them). */
  private remove(m: Member, banned = false): void {
    const i = this.memberList.indexOf(m);
    if (i >= 0) this.memberList.splice(i, 1);
    const id = m.profile.id;
    this.removeFromLeft(id);
    if (m.role === 'owner' || banned) return;
    // A guest went: activity (§5.5).
    this.idle.activity();
    this.leftList.unshift({
      id,
      name: m.profile.name,
      avatarId: m.profile.avatarId,
      via: m.entry === 'list' ? 'list' : 'code',
    });
    this.leftList.splice(this.rules.maxLeft);
  }

  private removeFromLeft(id: PlayerId): void {
    const i = this.leftList.findIndex((l) => l.id === id);
    if (i >= 0) this.leftList.splice(i, 1);
  }
}
