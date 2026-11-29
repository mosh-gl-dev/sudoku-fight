/**
 * Permanent rooms on the phone (docs/05-ROOMS-SPEC.md v0.4, phases A1 and A2): the app's settings. Each is a number or
 * a choice of the spec built as a setting (CLAUDE.md), read by the code it names. The room's own rules (seats,
 * holds, the code's alphabet) are shared with the server: protocol rooms.ts ROOM_RULES.
 */
export interface RoomsUiSettings {
  /**
   * 3.2: how the code is typed on "הצטרף עם קוד". 'app' (the default): our own 5 × 5 keypad of the code's 24
   * symbols, always left to right, and the phone's keyboard never opens. 'system': the phone's keyboard
   * (capitals, no autocorrect), kept in case ours proves a problem (an external keyboard).
   */
  codeKeypad: 'app' | 'system';
  /** 3.2: the code keypad's key height (dp; the board left 48 or 56 open: 48 fits 360 × 780). */
  keypadKeyHeight: number;
  /** 3.2: the gap between the keypad's keys (dp). */
  keypadGap: number;
  /** 3.2: the message line above the boxes, a fixed height (two lines), so a refusal moves nothing (dp). */
  messageLineHeight: number;
  /** 3.2: the entry starts by itself once the sixth character is in. Off: a "כנס לחדר" button only. */
  autoJoin: boolean;
  /** 8.8: rows the visited block shows at most ("הצג הכל" opens the rest). */
  visitedMaxRows: number;
  /** 8.8: a visited row's height (dp). */
  visitedRowHeight: number;
  /** 8.8: the visited block's title row (dp). */
  visitedTitleHeight: number;
  /** 8.8: the list is read again this often while the screen shows and the app is in the foreground. */
  listRefreshMs: number;
  /** 8.8: how far a row slides to show "הסר" (dp). */
  visitedSwipeReveal: number;
  /** 8.8 [R64], the Rooms tab: the one line when no visited room is open ("סגורים כרגע · הצג הכל", dp). */
  visitedClosedLineHeight: number;
  /** 10.3 [R57]: a card of the public list, three lines (dp). */
  cardHeight: number;
  /** 10.4: the search by the owner's name waits this long after the last key (ms). */
  searchDebounceMs: number;
  /** 4 [R42], DEC-21: "החדר שלך פתוח לציבור" stays on the table this long, unless closed first (ms). */
  publicNoticeMs: number;
  /**
   * 10.1, DEC-31: a dot on the Rooms tab when a room of someone I played with is open. Off: no extra call. On:
   * Home asks the list (`together=1&limit=1`) once a minute while it shows.
   */
  tabDot: boolean;
  /**
   * 15: the room connection dropped, or the server is updating: the way back (POST /v1/rooms/back, or
   * mine/enter for my own room) is tried after these waits, the last one repeating, until the place is gone.
   */
  returnRetryMs: readonly number[];
  /** 15: "השרת מתעדכן. מחזיר אותך לחדר…": tries go on this long after the update closed the room. */
  serverUpdateWindowMs: number;
  /**
   * 5.5 [R41] (A2): in a room with no game (and no voice), the screen stops being kept on after this long
   * without activity on the table; the phone then sleeps as usual, and the place is held for its grace.
   */
  keepAwakeIdleMs: number;
  /**
   * 17.5 "שולחן המשחק", every number of the table (dp unless named): the table's height on a tall screen and the
   * least it shrinks to on a low one, its width and corner; a place (two by the far side, two by mine) and how
   * far its avatar rises onto the table's edge; the lamp; the card in the middle; the count's digit; the header,
   * the sign's row and the line over the gold button; how long "לא הצלחנו להתחיל" shows (ms).
   */
  table: {
    height: number;
    minHeight: number;
    width: number;
    corner: number;
    seatWidth: number;
    seatHeight: number;
    /** The places' rating line: the first thing a low screen drops (17.5). */
    ratingLineHeight: number;
    /** A row of the player sheet and of the game sheet. */
    sheetRowHeight: number;
    avatarOverlap: number;
    lamp: { width: number; height: number; inset: number };
    /**
     * The card's least width; it grows with its words up to the table's inside, less `edge` on each side
     * (T10: a fixed 208 cut "Standa…" and "Обычн…"). `minFontScale`: the least its words shrink to after that.
     */
    card: { width: number; height: number; edge: number; minFontScale: number };
    countdownSize: number;
    /**
     * The header's "החדר של Dana" shrinks this far; past it the name alone shows (shrinking as far), and only a name
     * wider than that is cut, in the middle (T10; tableModel titleFitOf).
     */
    titleMinFontScale: number;
    /** The sign's code shrinks this far before it could reach copy (T10, a very large display size). */
    codeMinFontScale: number;
    headerHeight: number;
    plateHeight: number;
    hintHeight: number;
    gameFailedMs: number;
  };
}

export const ROOMS_UI: RoomsUiSettings = {
  codeKeypad: 'app',
  keypadKeyHeight: 48,
  keypadGap: 6,
  messageLineHeight: 36,
  autoJoin: true,
  visitedMaxRows: 3,
  visitedRowHeight: 60,
  visitedTitleHeight: 28,
  listRefreshMs: 10_000,
  visitedSwipeReveal: 88,
  visitedClosedLineHeight: 48,
  cardHeight: 120,
  searchDebounceMs: 400,
  publicNoticeMs: 15_000,
  tabDot: false,
  returnRetryMs: [0, 1_000, 2_000, 4_000, 8_000],
  serverUpdateWindowMs: 90_000,
  keepAwakeIdleMs: 20 * 60_000,
  table: {
    height: 264,
    minHeight: 200,
    width: 304,
    corner: 76,
    seatWidth: 156,
    seatHeight: 120,
    ratingLineHeight: 18,
    sheetRowHeight: 52,
    avatarOverlap: 22,
    lamp: { width: 44, height: 22, inset: 14 },
    card: { width: 208, height: 72, edge: 16, minFontScale: 0.7 },
    countdownSize: 96,
    titleMinFontScale: 0.65,
    codeMinFontScale: 0.7,
    headerHeight: 52,
    plateHeight: 48,
    hintHeight: 18,
    gameFailedMs: 4_000,
  },
};

/** The table, the room's own screen (app/room/index.tsx, phase A1 step 9). */
export const ROOM_TABLE_ROUTE = '/room';
/** "כנס לחדר" and Home's "החדר שלי": the table, entering my own room as it opens (11.1, 11.2). */
export const MY_ROOM_ROUTE = { pathname: '/room', params: { enter: 'mine' } } as const;
/** The room's settings: the lock, the tagline, the code and "חסומים" (7.1; the owner's only). */
export const ROOM_SETTINGS_ROUTE = '/room/settings';
/** "חסומים" and "היו כאן במפגש הזה", a screen of their own since A2 (7.1; the owner's only). */
export const ROOM_BANS_ROUTE = '/room/bans';
/** The rooms' "שער הדירוג" (8.2; the owner's only, from the settings; stage 20). */
export const ROOM_GATE_ROUTE = '/room/gate';
/** The Rooms tab (10.1; only with the public rooms on, stage 20). */
export const ROOMS_TAB_ROUTE = '/rooms';
/** "הצטרף עם קוד" (app/friends/join.tsx). */
export const JOIN_CODE_ROUTE = '/friends/join';
