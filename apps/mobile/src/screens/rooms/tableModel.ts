import type { Expression } from '@sudoku-fight/avatars';
import type { PlayerId } from '@sudoku-fight/engine';
import {
  formatRoomCode,
  ROOM_RULES,
  type RoomClosedReason,
  type RoomCommandRefusal,
  type RoomMemberView,
  type RoomView,
} from '@sudoku-fight/protocol';

import { ltr } from '../../components/player/format';
import type { IconName } from '../../components/Icon';
import { countdownStep } from '../match/matchModel';
import type { CountdownStep } from '../match/matchModel';
import { isolateName } from '../game/hit/hitModel';
import type { RoomsT } from './roomsModel';

/**
 * The room's own screen, "שולחן המשחק" (rooms spec 17.5 [R70–R75]; phase A1 step 9), as pure data: the four
 * places around the table, the lamps and the rim, the card in the middle, the room's sign or the one bar that
 * takes its row, the one gold button with its line, the player's and the game's sheets, the owner's question
 * before leaving, and the dialog when the phone is out of the room. No React, no network: the room store's view
 * in, words and flags out. Every rule is the server's (protocol rooms.ts); this only draws it.
 */

/** How the phone's room connection is (state/roomStore.ts RoomConnectionState). */
export type TableConnection = 'ok' | 'lost' | 'serverUpdating';

/** What the table draws from: the store's view (null while entering) and a few things around it. */
export interface TableInput {
  view: RoomView | null;
  connection: TableConnection;
  /** The server's clock now (the phone's clock + view.clockOffsetMs), for the count and the running clock. */
  serverNow: number;
  /** "לא הצלחנו להתחיל את המשחק. נסה שוב." is shown (4 s after a gameFailed: the screen's timer). */
  gameFailed?: boolean;
  /**
   * "החדר שלך פתוח לציבור" is shown (phase B, DEC-21 [R42]): the owner's entry into a public room, until closed or
   * ROOMS_UI.publicNoticeMs on the table (the screen's timer, publicNoticeTimerOf). The bar of the lowest priority.
   */
  publicNotice?: boolean;
}

/**
 * The public notice's timer (D203): its whole `ms` runs only while the notice is up AND the table is the screen in
 * front. Behind the settings (opened from the Rooms tab's "פתח את החדר שלך לציבור", or right after going public)
 * nothing counts, and each return to the table starts the whole `ms` again, so the owner sees it there. Closing it
 * or "הפוך לפרטי" still ends it at once. Null: no timer now.
 */
export const publicNoticeTimerOf = (o: { shown: boolean; focused: boolean; ms: number }): number | null =>
  o.shown && o.focused ? o.ms : null;

// ---------------------------------------------------------------------------------------------------------
// The places (17.5 "המקומות")

/**
 * The four places, in the order they fill: me on the near side at the start edge, the second player across the
 * table from me, the third across at the end edge, the fourth beside me. "Start" and "end" follow the language
 * (right and left in Hebrew), so the table mirrors like the rest of the app.
 */
export const SEAT_SLOTS = ['nearStart', 'farStart', 'farEnd', 'nearEnd'] as const;
export type SeatSlot = (typeof SEAT_SLOTS)[number];

export const isFarSlot = (slot: SeatSlot): boolean => slot === 'farStart' || slot === 'farEnd';
export const isStartSlot = (slot: SeatSlot): boolean => slot === 'nearStart' || slot === 'farStart';

/** The one word under a name: "בעל החדר", "מוכן", "לא מוכן", "במשחק", "בתוצאות", "לא בחדר כרגע". */
export type SeatStatus = 'owner' | 'ready' | 'notReady' | 'inGame' | 'inResults' | 'away';

export interface MemberSeat {
  kind: 'member';
  slot: SeatSlot;
  member: RoomMemberView;
  isMe: boolean;
  /** The palette index on this phone: me 0 (P1, ●), the others 1–3 in members order. */
  colorIndex: number;
  status: SeatStatus;
  /** The lamp in front of the place: plays in the next game [R71]. */
  lampLit: boolean;
  /** Half see-through: away, or playing the game that runs. */
  dim: boolean;
  crown: boolean;
  /** In from the list: a small globe by the name, the owner's copy only [R74]. */
  fromList: boolean;
  /** The whole place opens the player's sheet [R63] (never mine; not during the count or while reconnecting). */
  tappable: boolean;
  expression: Expression;
}

/**
 * An empty chair: `invite` ("+" and "הזמן", opens sharing), `open` (a public room: "פתוח לכולם", no action),
 * `still` (nothing to share: in from the list, the room closing, the count), `locked` (a small shut door), and
 * `entering` (the four chairs before the first roomState, with no "+").
 */
export type EmptySeatMode = 'invite' | 'open' | 'still' | 'locked' | 'entering';

export interface EmptySeat {
  kind: 'empty';
  slot: SeatSlot;
  mode: EmptySeatMode;
}

export type SeatModel = MemberSeat | EmptySeat;

/** A member's one status word (17.5: one at a time; where they are first, then their role, then the lamp). */
export function seatStatusOf(m: RoomMemberView): SeatStatus {
  if (m.presence === 'away') return 'away';
  if (m.presence === 'inGame') return 'inGame';
  if (m.presence === 'inResults') return 'inResults';
  if (m.role === 'owner') return 'owner';
  return m.ready ? 'ready' : 'notReady';
}

/** The lamp: lit for whoever plays next. During the count, the players of the game that is starting. */
export function lampLitOf(view: RoomView, m: RoomMemberView): boolean {
  if (view.phase === 'starting') return view.game?.players.includes(m.id) ?? false;
  return m.ready && m.presence === 'here';
}

/**
 * The rim lights green when every lamp of those at the table is lit, and there are at least two (17.5 [R71]):
 * gold is kept for the one action. During the count it is lit too.
 */
export function rimLitOf(view: RoomView | null): boolean {
  if (!view) return false;
  if (view.phase === 'starting') return true;
  const here = view.members.filter((m) => m.presence === 'here');
  return here.length >= view.minPlayers && here.every((m) => lampLitOf(view, m));
}

export function seatsOf({ view, connection }: Pick<TableInput, 'view' | 'connection'>): SeatModel[] {
  if (!view) return SEAT_SLOTS.map((slot) => ({ kind: 'empty', slot, mode: 'entering' }));
  const calm = connection === 'ok' && view.phase !== 'starting';
  const seats: SeatModel[] = view.seats.slice(0, SEAT_SLOTS.length).map((member, i) => {
    const slot = SEAT_SLOTS[i]!;
    const isMe = member.id === view.me;
    const status = seatStatusOf(member);
    const lampLit = lampLitOf(view, member);
    return {
      kind: 'member',
      slot,
      member,
      isMe,
      colorIndex: i,
      status,
      lampLit,
      dim: status === 'away' || status === 'inGame',
      crown: member.role === 'owner',
      fromList: view.isOwner && member.via === 'list',
      tappable: !isMe && calm,
      expression: status === 'away' ? 'sleepy' : lampLit ? 'smile' : 'neutral',
    };
  });
  const emptyMode: EmptySeatMode = view.locked
    ? 'locked'
    : view.visibility === 'public'
      ? 'open'
      : view.code === undefined || view.closing || !calm
        ? 'still'
        : 'invite';
  for (let i = seats.length; i < SEAT_SLOTS.length; i++)
    seats.push({ kind: 'empty', slot: SEAT_SLOTS[i]!, mode: emptyMode });
  return seats;
}

/**
 * A place as one sentence for a screen reader (17.1): "Dana, דירוג 1240, מוכן למשחק הבא". The owner's says the
 * role and the lamp both ("בעל החדר, לא מוכן" after "אני לא משחק הפעם"; T9: every place says ready or not),
 * where the place itself shows the role only.
 */
export function seatLabelOf(t: RoomsT, seat: SeatModel): string {
  // A locked room's free seat says so: its shut door is not only a picture (28.11.2026, T7).
  if (seat.kind === 'empty')
    return t(seat.mode === 'locked' ? 'table.seat.emptyLockedLabel' : 'table.seat.emptyLabel');
  const readyWord = (ready: boolean) => (ready ? t('table.seat.readyNext') : t('table.seat.status.notReady'));
  const status =
    seat.status === 'ready'
      ? readyWord(true)
      : seat.status === 'owner'
        ? [t('table.seat.status.owner'), readyWord(seat.member.ready)].join(t('player:listSep'))
        : t(`table.seat.status.${seat.status}`);
  const parts = {
    name: isolateName(seat.member.name),
    rating: ltr(String(seat.member.rating)),
    status,
  };
  const label = seat.isMe ? t('table.seat.meLabel', parts) : t('table.seat.label', parts);
  // Joined the language's way (player:listSep: "، " in Arabic, "、" in Japanese).
  return seat.fromList ? [label, t('table.seat.fromList')].join(t('player:listSep')) : label;
}

// ---------------------------------------------------------------------------------------------------------
// The header and the sign (17.5 "המסך מלמעלה למטה")

/** The owner's member (always among the members, protocol readRoomState). */
export const ownerOf = (view: RoomView): RoomMemberView =>
  view.members.find((m) => m.id === view.ownerId) ?? view.self;

export interface TableHeader {
  /** "החדר של Dana"; while entering, null (the screen shows the room store's entry words). */
  title: string | null;
  /**
   * The owner's name alone, isolated ("⁨Dana⁩"): what the header shows when the whole title would not fit even at
   * its floor (titleFitOf), so the name stays whole and the words around it go. Null while entering.
   */
  name: string | null;
  /** "⁦3⁩ מתוך ⁦4⁩ בחדר", isolated left to right. */
  subtitle: string | null;
  /**
   * "סגנון החדר" (A2, R4) before the count on the second line ("בשביל הכיף · ⁦3⁩ מתוך ⁦4⁩ בחדר"): on a narrow line
   * it is the part that is cut. Null: none set.
   */
  tagline: string | null;
  /** The whole second line, as a screen reader says it. */
  subtitleLabel: string | null;
  /** The settings icon: the owner's only. */
  settings: boolean;
}

export function headerOf(t: RoomsT, view: RoomView | null): TableHeader {
  if (!view)
    return { title: null, name: null, subtitle: null, tagline: null, subtitleLabel: null, settings: false };
  const subtitle = t('table.members', {
    n: ltr(String(view.members.length)),
    max: ltr(String(view.maxMembers)),
  });
  const tagline = view.tagline ? t(`tagline.${view.tagline}`) : null;
  const name = isolateName(ownerOf(view).name);
  return {
    title: t('table.title', { name }),
    name,
    subtitle,
    tagline,
    subtitleLabel: tagline ? t('table.subtitleTagline', { tagline, members: subtitle }) : subtitle,
    settings: view.isOwner,
  };
}

/** The room's sign: the visibility tag, and the code with copy and share, or "הקוד מוצג רק למוזמנים" [R43]. */
export interface PlateModel {
  badge: 'private' | 'public' | 'locked';
  badgeIcon: IconName;
  /** "K7M 4QX" isolated left to right; null when this player wasn't given it. */
  code: string | null;
  /** The canonical code, for copying and the link. */
  rawCode: string | null;
  /** Copy and share: off in a locked room [R68]. */
  canShare: boolean;
  /** The owner's tap on the tag opens the room's settings (7.1 "חסומים", the lock). */
  badgeOpensSettings: boolean;
  /**
   * In by the code before the owner changed it (A2, 3.2): "הקוד הוחלף" in the code's place, no copy, no share
   * (the server sends no code then).
   */
  codeRotated: boolean;
}

export function plateOf(view: RoomView): PlateModel {
  const badge = view.locked ? 'locked' : view.visibility === 'public' ? 'public' : 'private';
  const code = view.code ?? null;
  return {
    badge,
    badgeIcon: badge === 'locked' ? 'doorClosed' : badge === 'public' ? 'globe' : 'lock',
    code: code === null ? null : formatRoomCode(code, { isolate: true }),
    rawCode: code,
    canShare: code !== null && !view.locked,
    badgeOpensSettings: view.isOwner,
    codeRotated: code === null && view.codeRotated === true,
  };
}

/**
 * How the sign makes room for the code (T10, a very large display size): the code keeps at least
 * ROOMS_UI.table.codeMinFontScale of its size, on Android too (whose Text has no minimumFontScale). When the row is
 * too narrow for that, the "קוד" label goes first, then the tag's word (its icon and its read-out stay). It only
 * steps on (never back) until the screen's width, the text size, the language or the code changes.
 */
export type PlateFit = 'full' | 'noLabel' | 'iconOnly';

const PLATE_FIT_RANK: Record<PlateFit, number> = { full: 0, noLabel: 1, iconOnly: 2 };

export interface PlateRoom {
  /** The code's box: the row's room between the tag and copy (dp; the label in it while it shows). */
  box: number;
  /** The "קוד" label and the gap after it (dp). */
  label: number;
  /** The code's own width at full size (dp). */
  code: number;
  minScale: number;
}

/** The least width the code may get (dp): its full width times the floor. */
export const codeFloorOf = (code: number, minScale: number): number => Math.ceil(code * minScale);

/**
 * The header's title size, as a share of its full size (T10: Russian "Комната игрока …" at a very large display
 * size went far below its floor on Android, whose Text has no minimumFontScale): shrunk just enough to fit its box,
 * never below `minScale`; what still doesn't fit is cut in the middle (ellipsizeMode), so the owner's name stays.
 * Rounded down to 0.01, so the shrunk title fits. 1 until both widths are known.
 */
export function titleScaleOf(room: { box: number; title: number }, minScale: number): number {
  if (!(room.box > 0) || !(room.title > 0) || room.title <= room.box) return 1;
  return Math.max(minScale, Math.floor((room.box / room.title) * 100) / 100);
}

/**
 * What the header's title shows: the whole title ("Комната игрока Dana"), or the owner's name alone ("Dana").
 * The second line already says it is a room ("В комнате 1 из 4"), and a screen reader still hears the whole title.
 */
export type TitleForm = 'full' | 'name';

export interface TitleFit {
  form: TitleForm;
  /** The size of what shows, as a share of its full size (titleScaleOf). */
  scale: number;
}

/**
 * The header's title in its box (29.11.2026; Russian at display size 600 showed "Комнат…а ⁨Dana⁩": the middle cut
 * took the word "игрока" and half of "Комната"). The whole title while it fits at its floor (shrunk just enough);
 * else the words around the name go first and the name alone shows, as large as it fits, down to the same floor;
 * only a name wider than that is cut, in the middle. `full` and `name` are their widths at full size (dp, as laid
 * out); 0 while unknown (then the whole title, as before).
 */
export function titleFitOf(room: { box: number; full: number; name: number }, minScale: number): TitleFit {
  const full = (): TitleFit => ({
    form: 'full',
    scale: titleScaleOf({ box: room.box, title: room.full }, minScale),
  });
  if (!(room.box > 0) || !(room.full > 0)) return full();
  // At its floor the whole title still fits: it stays whole.
  if (room.full * minScale <= room.box || !(room.name > 0)) return full();
  return { form: 'name', scale: titleScaleOf({ box: room.box, title: room.name }, minScale) };
}

export function plateFitOf(current: PlateFit, room: PlateRoom): PlateFit {
  const floor = codeFloorOf(room.code, room.minScale);
  const labelShows = current === 'full';
  const free = room.box - (labelShows ? room.label : 0);
  if (free >= floor) return current;
  // Without the label the box keeps its width (it takes the row's rest), so the next step is known now.
  const next: PlateFit = labelShows && room.box >= floor ? 'noLabel' : 'iconOnly';
  return PLATE_FIT_RANK[next] > PLATE_FIT_RANK[current] ? next : current;
}

/**
 * The bar that takes the sign's row while it shows (17.5 "המצבים"): one at a time, by priority: the connection,
 * "החדר ייסגר בסוף המשחק", an error, and last (phase B) "החדר שלך פתוח לציבור" with "הפוך לפרטי".
 */
export type BannerKind = 'lost' | 'serverUpdating' | 'closing' | 'gameFailed' | 'public';

export interface BannerModel {
  kind: BannerKind;
  text: string;
  tone: 'info' | 'warning' | 'error';
  /** A spinner (reduced motion: three still dots) while the phone works its way back. */
  working: boolean;
  /** The bar's own action ("הפוך לפרטי") and its close button: the public notice's. */
  action?: string;
}

export function bannerOf(t: RoomsT, input: TableInput): BannerModel | null {
  const { view, connection } = input;
  if (connection !== 'ok')
    return { kind: connection, text: t(`table.banner.${connection}`), tone: 'info', working: true };
  if (view?.closing)
    return { kind: 'closing', text: t('table.banner.closing'), tone: 'warning', working: false };
  if (input.gameFailed)
    return { kind: 'gameFailed', text: t('table.banner.gameFailed'), tone: 'error', working: false };
  if (input.publicNotice && view?.isOwner && view.visibility === 'public')
    return {
      kind: 'public',
      text: t('table.banner.public'),
      tone: 'info',
      working: false,
      action: t('table.banner.makePrivate'),
    };
  return null;
}

/** "עדיין כאן?" (5.5 [R41], DEC-22): the seconds left to answer, counted on the server's clock (never below 0). */
export const idleSecondsLeft = (deadline: number, serverNow: number): number =>
  Math.max(0, Math.ceil((deadline - serverNow) / 1000));

/** The owner's notes (phase B), as one dialog: the room turned private, and why. */
export function ownerNoteOf(
  t: RoomsT,
  note: { kind: 'notice' | 'reset'; notice?: string; reset?: string; level?: number },
): { title: string; body: string } {
  if (note.kind === 'reset')
    return {
      title: t('table.reset.title'),
      body: t(`table.reset.${note.reset ?? 'blocked'}`, {
        level: ltr(String(note.level ?? ROOM_RULES.publicLevel)),
      }),
    };
  return { title: t('table.notice.title'), body: t(`table.notice.${note.notice ?? 'privateAdmin'}`) };
}

// ---------------------------------------------------------------------------------------------------------
// The card in the middle

export type CenterModel =
  | { kind: 'entering' }
  /** "המשחק הבא · מהיר"; a guest's adds "בעל החדר בוחר"; the owner's opens the game sheet. */
  | { kind: 'next'; gameType: RoomView['gameType']; ownerChooses: boolean; tappable: boolean }
  /** 3, 2, 1, GO in the card's place. */
  | { kind: 'countdown'; step: CountdownStep }
  /** "משחק רץ · ⁦3⁩ שחקנים" and the game's clock (no board, no score: 9.5). */
  | { kind: 'running'; players: number; elapsedMs: number };

export function centerOf(input: TableInput): CenterModel {
  const { view, connection, serverNow } = input;
  if (!view) return { kind: 'entering' };
  const startsAt = view.game?.startsAt ?? null;
  if (view.phase === 'starting' && startsAt !== null)
    return { kind: 'countdown', step: countdownStep(startsAt - serverNow) };
  if (view.phase === 'playing')
    return {
      kind: 'running',
      players: view.game?.players.length ?? 0,
      elapsedMs: startsAt === null ? 0 : Math.max(0, serverNow - startsAt),
    };
  return {
    kind: 'next',
    gameType: view.gameType,
    ownerChooses: !view.isOwner,
    tappable: view.isOwner && view.phase === 'waiting' && connection === 'ok',
  };
}

// ---------------------------------------------------------------------------------------------------------
// The one gold button, always in the same place (17.5 table)

export type GoldAction = 'share' | 'unlock' | 'start' | 'ready' | 'unready';

export interface GoldButtonModel {
  label: string;
  /** The line above it; null: none. */
  hint: string | null;
  /** gold: the action; readyOn: green with ✓ and a border ("מוכן · הקש לביטול"); off: not gold, not pressable. */
  look: 'gold' | 'readyOn' | 'off';
  action: GoldAction | null;
  enabled: boolean;
}

/** Everyone at the table is lit ("כולם מוכנים"). */
const allHereLit = (view: RoomView): boolean =>
  view.members.filter((m) => m.presence === 'here').every((m) => lampLitOf(view, m));

function plainGoldOf(t: RoomsT, view: RoomView): GoldButtonModel | null {
  if (view.phase === 'starting')
    return {
      label: t('table.button.starting'),
      hint: t('table.hint.starting'),
      look: 'off',
      action: null,
      enabled: false,
    };
  if (view.closing) return null;
  if (view.isOwner) {
    if (view.alone)
      return view.locked
        ? {
            label: t('table.button.unlock'),
            hint: t('table.hint.locked'),
            look: 'gold',
            action: 'unlock',
            enabled: true,
          }
        : { label: t('table.button.invite'), hint: null, look: 'gold', action: 'share', enabled: true };
    if (view.phase === 'playing')
      return {
        label: t('table.button.start'),
        hint: t('table.hint.afterGame'),
        look: 'off',
        action: null,
        enabled: false,
      };
    if (view.lit < view.minPlayers)
      return {
        label: t('table.button.start'),
        hint: t('table.hint.needPlayers', { count: view.minPlayers }),
        look: 'off',
        action: null,
        enabled: false,
      };
    return {
      label: t('table.button.startCount', { count: view.lit }),
      hint: allHereLit(view) ? t('table.hint.allReady') : t('table.hint.othersWait'),
      look: 'gold',
      action: 'start',
      enabled: true,
    };
  }
  const ready = view.self.ready;
  const running = view.phase === 'playing';
  const ownerAway = ownerOf(view).presence === 'away';
  const hint = running
    ? t('table.hint.afterGame')
    : ownerAway
      ? t('table.hint.ownerAway')
      : t('table.hint.waitOwner');
  if (ready)
    return { label: t('table.button.readyOn'), hint, look: 'readyOn', action: 'unready', enabled: true };
  return {
    label: running ? t('table.button.readyNext') : t('table.button.ready'),
    hint,
    look: 'gold',
    action: 'ready',
    enabled: true,
  };
}

/**
 * The gold button and its line for every row of 17.5's table. While entering there is none; while the room
 * closes at the end of its game there is none ("אפשר לחכות לסוף המשחק, או לצאת"); while the phone reconnects it
 * keeps its word, switched off, over "המקום שלך נשמר".
 */
export function goldButtonOf(
  t: RoomsT,
  input: TableInput,
): { button: GoldButtonModel | null; hint: string | null } {
  const { view, connection } = input;
  if (!view) return { button: null, hint: null };
  const plain = plainGoldOf(t, view);
  if (connection !== 'ok') {
    return {
      button: plain && { ...plain, enabled: false, action: null },
      hint: t('table.hint.seatKept'),
    };
  }
  if (!plain) return { button: null, hint: view.closing ? t('table.hint.closing') : null };
  return { button: plain, hint: plain.hint };
}

// ---------------------------------------------------------------------------------------------------------
// The player's sheet [R63, R73], and its two questions (7.1)

export type PlayerAction = 'kick' | 'ban' | 'block' | 'report';

export interface PlayerRow {
  action: PlayerAction;
  group: 'owner' | 'safety';
  label: string;
  hint: string;
  icon: IconName;
  /** The two red rows, one under the other: "חסום מהחדר" and "חסום בכל המשחק". */
  danger: boolean;
}

export interface PlayerSheetModel {
  title: string;
  /** "נכנס בקישור" / "נכנס מהרשימה" (the owner's copy, [R62]). */
  via: string | null;
  /** "ייכנס לתוקף בסוף המשחק": the player is in the running game, or already taken out at its end. */
  afterGame: string | null;
  rows: PlayerRow[];
}

export function playerSheetOf(t: RoomsT, view: RoomView, target: RoomMemberView): PlayerSheetModel {
  const owner = view.isOwner && target.id !== view.me;
  const hours = Math.round(ROOM_RULES.kickHoldMs / 3_600_000);
  const rows: PlayerRow[] = [];
  if (owner)
    rows.push(
      {
        action: 'kick',
        group: 'owner',
        label: t('table.player.kick'),
        hint: t('table.player.kickHint', { count: hours }),
        icon: 'logout',
        danger: false,
      },
      {
        action: 'ban',
        group: 'owner',
        label: t('table.player.ban'),
        hint: t('table.player.banHint'),
        icon: 'block',
        danger: true,
      },
    );
  rows.push(
    {
      action: 'block',
      group: 'safety',
      label: t('table.player.block'),
      hint: t('table.player.blockHint'),
      icon: 'block',
      danger: true,
    },
    {
      action: 'report',
      group: 'safety',
      label: t('table.player.report'),
      hint: t('table.player.reportHint'),
      icon: 'flag',
      danger: false,
    },
  );
  const via =
    owner && target.via ? t(target.via === 'list' ? 'table.player.viaList' : 'table.player.viaCode') : null;
  return {
    title: target.name,
    via,
    afterGame: owner && (target.presence === 'inGame' || target.leaving) ? t('table.player.afterGame') : null,
    rows,
  };
}

/** "להוציא את Dana מהחדר?" / "לחסום את Dana מהחדר?": the safe "ביטול" in gold, the action in red (7.1). */
export interface KickQuestion {
  title: string;
  body: string;
  confirm: string;
  cancel: string;
}

export function kickQuestionOf(t: RoomsT, kind: 'kick' | 'ban', name: string): KickQuestion {
  const n = isolateName(name);
  const hours = Math.round(ROOM_RULES.kickHoldMs / 3_600_000);
  return kind === 'kick'
    ? {
        title: t('table.player.kickTitle', { name: n }),
        body: t('table.player.kickBody', { count: hours }),
        confirm: t('table.player.kick'),
        cancel: t('table.player.cancel'),
      }
    : {
        title: t('table.player.banTitle', { name: n }),
        body: t('table.player.banBody', { name: n }),
        confirm: t('table.player.ban'),
        cancel: t('table.player.cancel'),
      };
}

/** A command the server refused, as a toast (null: nothing to say). */
export function refusalText(t: RoomsT, reason: RoomCommandRefusal): string | null {
  switch (reason) {
    case 'banListFull':
      return t('table.refused.banListFull', { count: ROOM_RULES.maxBans });
    case 'tooManyRequests':
      return t('table.refused.tooManyRequests');
    case 'notOwner':
      return null;
    default:
      return t('table.refused.other');
  }
}

// ---------------------------------------------------------------------------------------------------------
// Leaving, and being out

/**
 * "יציאה": a guest leaves at once, with no question, and so does the owner alone. The owner with guests is asked
 * "לסגור את החדר? ⁦2⁩ שחקנים בפנים." ("הישאר" in gold, 5.3). Null: no question.
 */
export function leaveQuestionOf(t: RoomsT, view: RoomView | null): KickQuestion | null {
  if (!view?.isOwner) return null;
  const guests = view.members.length - 1;
  if (guests < 1) return null;
  return {
    title: t('table.leaveQuestion.title', { count: guests }),
    body: '',
    confirm: t('table.leaveQuestion.confirm'),
    cancel: t('table.leaveQuestion.stay'),
  };
}

/** The dialog over the dimmed table when the phone is out of the room (17.5 "נסגר, או הוצאתי"). */
export interface ClosedDialogModel {
  title: string;
  /** "אפשר לחזור אליו מ'חדרים שהייתי בהם', כשהוא ייפתח שוב." for who came in by code or link. */
  line: string | null;
  /** The gold one; then "למסך הבית" as the second when there is a second. */
  primary: 'myRoom' | 'home';
  secondary: 'home' | null;
}

export function closedDialogOf(
  t: RoomsT,
  reason: RoomClosedReason,
  o: { wasOwner: boolean; hadCode: boolean },
): ClosedDialogModel {
  const title = t(`table.closed.${reason === 'serverRestart' ? 'closed' : reason}`);
  if (reason === 'kicked' || o.wasOwner) return { title, line: null, primary: 'home', secondary: null };
  const line =
    o.hadCode && (reason === 'ownerLeft' || reason === 'ownerAway') ? t('table.closed.visitedLine') : null;
  return { title, line, primary: 'myRoom', secondary: 'home' };
}

// ---------------------------------------------------------------------------------------------------------
// What a screen reader hears as the table changes (17.1; A1 leftovers built in A2)

/**
 * The lines a screen reader is told when the room changes under it: another member's "מוכן" turned on or off
 * ("Dana: מוכן"), and the lock ("החדר ננעל" / "החדר נפתח"). Words of state, never of blame (R60). Only while the
 * room waits in both pictures (a game's end clears every lamp at once: not a change anyone made), never my own
 * (my button already says it), never someone who just came or went (their seat says so), and never the lock to the
 * owner (who changed it on the settings, whose switch says so).
 */
export function announcementsOf(t: RoomsT, prev: RoomView | null, next: RoomView | null): string[] {
  if (!prev || !next || prev.roomId !== next.roomId) return [];
  const lines: string[] = [];
  if (prev.phase === 'waiting' && next.phase === 'waiting') {
    const before = new Map(prev.members.map((m) => [m.id, m]));
    for (const m of next.members) {
      const was = before.get(m.id);
      if (!was || m.id === next.me || was.ready === m.ready) continue;
      lines.push(t(m.ready ? 'a11y.ready' : 'a11y.notReady', { name: isolateName(m.name) }));
    }
  }
  // The owner locks on the settings, whose switch says it already.
  if (prev.locked !== next.locked && !next.isOwner)
    lines.push(t(next.locked ? 'a11y.locked' : 'a11y.unlocked'));
  return lines;
}

/** The players of the game that starts, as the room's GO! frame draws them (goHandoff.ts FriendsGo). */
export const gamePlayersOf = (view: RoomView): RoomMemberView[] => {
  const ids = new Set<PlayerId>(view.game?.players ?? []);
  return view.seats.filter((m) => ids.has(m.id));
};
