import {
  ADMIN_AUDIT_ACTIONS,
  APP_LINK_FILES,
  ADMIN_ROOM_CLOSE_PATH,
  ADMIN_ROOM_PRIVATE_PATH,
  ADMIN_ROOM_SESSIONS_MAX,
  ADMIN_ROOMS_PATH,
  adminRoomClosePath,
  adminRoomOfOwnerPath,
  adminRoomPrivatePath,
  awayHoldMs,
  compareVisitedRooms,
  currentRoomOf,
  extractRoomCode,
  formatRoomCode,
  isCurrentRoom,
  isEnterableVisitedState,
  isRoomCode,
  inRoomRefusalText,
  isRoomOwnerCommand,
  isRoomTagline,
  MATCHMAKING_ERRORS,
  matchmakingErrorOf,
  matchmakingInRoomOf,
  NO_AVATAR_ID,
  normalizeRoomCode,
  readMyRoom,
  readRoomBans,
  readRoomCodeChar,
  readRoomServerMessage,
  readRoomsProblem,
  readRoomState,
  readRoomTicket,
  readVisitedRooms,
  ROOM_BAN_KINDS,
  ROOM_CLOSE_REASONS,
  ROOM_CLOSED_REASONS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_BACKSPACE,
  ROOM_CODE_CONFUSABLES,
  ROOM_CODE_DIGITS,
  ROOM_CODE_LENGTH,
  ROOM_CODE_LETTERS,
  ROOM_CODE_SPACE,
  ROOM_COMMAND_REFUSALS,
  ROOM_COMMAND_TYPES,
  ROOM_ENTER_RESULTS,
  ROOM_EVENT_NAMES,
  ROOM_EVENTS_GENERATION,
  ROOM_GAME_NAME,
  ROOM_LOBBY_NAME,
  ROOM_OWNER_COMMANDS,
  ROOM_RULES,
  ROOM_SERVER_MESSAGE_TYPES,
  ROOM_TAGLINES,
  roomBanPath,
  roomCodeAppLink,
  roomCodeDenied,
  roomCodeFromLink,
  roomCodeKeypadRows,
  roomCodeLink,
  roomCodeLinkPath,
  roomCodeOf,
  roomCommandOf,
  roomEnterResultOf,
  ROOMS_APP_SCHEME,
  ROOMS_CAPS,
  ROOMS_ERROR_CODES,
  ROOMS_ERROR_STATUS,
  ROOMS_LATER_ERROR_CODES,
  ROOMS_PATHS,
  roomsErrorOf,
  roomStateOf,
  type RoomStateMessage,
  roomViewOf,
  TELEMETRY_EVENT_GENERATION,
  TELEMETRY_EVENT_NAMES,
  type VisitedRoomFacts,
  visitedRoomPath,
} from './index';

const ROOM_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const LRI = '⁦';
const PDI = '⁩';
const HOUR = 3_600_000;

describe('P1. the alphabet: 24 symbols, in the keypad order, without look-alikes or vowels', () => {
  it('is the 8 digits ascending, then the 16 letters A–Z', () => {
    expect(ROOM_CODE_ALPHABET).toBe('23456789CDFGHJKMNPQRTVWX');
    expect(ROOM_CODE_ALPHABET).toHaveLength(24);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(24);
    expect(ROOM_CODE_ALPHABET).toBe(ROOM_CODE_DIGITS + ROOM_CODE_LETTERS);
    expect([...ROOM_CODE_DIGITS].sort().join('')).toBe(ROOM_CODE_DIGITS);
    expect([...ROOM_CODE_LETTERS].sort().join('')).toBe(ROOM_CODE_LETTERS);
    expect(ROOM_CODE_LENGTH).toBe(6);
  });

  it('has none of 0 O 1 I L S B Z A E U Y', () => {
    for (const ch of '0O1ILSBZAEUY') expect(ROOM_CODE_ALPHABET).not.toContain(ch);
    expect(ROOM_CODE_CONFUSABLES).toEqual(['0', 'O', '1', 'I', 'L']);
  });

  it('the code keypad is 5 × 5: the alphabet in its order, delete last', () => {
    expect(roomCodeKeypadRows()).toEqual([
      ['2', '3', '4', '5', '6'],
      ['7', '8', '9', 'C', 'D'],
      ['F', 'G', 'H', 'J', 'K'],
      ['M', 'N', 'P', 'Q', 'R'],
      ['T', 'V', 'W', 'X', ROOM_CODE_BACKSPACE],
    ]);
  });
});

describe('P2. a valid code: 6 symbols, at least one letter AND at least one digit', () => {
  it('takes a code with both, in canonical form only', () => {
    expect(isRoomCode('K7M4QX')).toBe(true);
    expect(isRoomCode('7KM4Q9')).toBe(true);
    expect(isRoomCode('k7m4qx')).toBe(false); // not canonical: normalizeRoomCode first
    expect(isRoomCode('K7M 4QX')).toBe(false);
    expect(isRoomCode('K7M4Q')).toBe(false);
    expect(isRoomCode(123456)).toBe(false);
  });

  it('all digits (234567) or all letters (CDFGHJ) is not a code', () => {
    expect(isRoomCode('234567')).toBe(false);
    expect(isRoomCode('CDFGHJ')).toBe(false);
    expect(roomCodeOf('234567')).toBeNull();
    expect(roomCodeOf('CDFGHJ')).toBeNull();
  });

  it('the space is 24⁶ − 8⁶ − 16⁶ = 174,063,616 codes', () => {
    expect(ROOM_CODE_SPACE).toBe(174_063_616);
  });

  it('a drawn code with a run of the deny list is drawn again (roomCodeDenied)', () => {
    expect(roomCodeDenied('XFCK7M')).toBe(true);
    expect(roomCodeDenied('K7M4QX')).toBe(false);
    for (const run of ROOM_RULES.codeDenyList) for (const ch of run) expect(ROOM_CODE_ALPHABET).toContain(ch);
  });
});

describe('P3. the normaliser (3.2 steps 1–7)', () => {
  const code = (input: unknown) => normalizeRoomCode(input);

  it('lower case, spaces, dashes, dots and bidi controls', () => {
    expect(code('k7m4qx')).toEqual({ kind: 'code', code: 'K7M4QX' });
    expect(code(' k7m-4qx ')).toEqual({ kind: 'code', code: 'K7M4QX' });
    expect(code('K7M.4QX')).toEqual({ kind: 'code', code: 'K7M4QX' });
    expect(code('K 7 M 4 Q X')).toEqual({ kind: 'code', code: 'K7M4QX' });
    expect(code(`${LRI}K7M 4QX${PDI}`)).toEqual({ kind: 'code', code: 'K7M4QX' });
    expect(code('‏K7M4QX‎')).toEqual({ kind: 'code', code: 'K7M4QX' });
  });

  it('Arabic-Indic and full-width digits', () => {
    expect(code('K٧M٤QX')).toEqual({ kind: 'code', code: 'K7M4QX' });
    expect(code('K۷M۴QX')).toEqual({ kind: 'code', code: 'K7M4QX' });
    expect(code('K７M４QX')).toEqual({ kind: 'code', code: 'K7M4QX' });
  });

  it('S, B and Z read as 5, 8 and 2', () => {
    expect(code('KSM4QX')).toEqual({ kind: 'code', code: 'K5M4QX' });
    expect(code('b7m4qz')).toEqual({ kind: 'code', code: '87M4Q2' });
  });

  it('0, O, 1, I, L and the vowels are rejected, never mapped', () => {
    for (const ch of ['0', 'O', '1', 'I', 'L', 'A', 'E', 'U', 'Y'])
      expect(code(`K7M4Q${ch}`)).toEqual({ kind: 'rejected', chars: [ch] });
    expect(code('o0o0K7')).toEqual({ kind: 'rejected', chars: ['O', '0'] });
  });

  it('another length, or all digits or all letters after the mapping, is invalid', () => {
    expect(code('K7M4Q')).toEqual({ kind: 'invalid' });
    expect(code('K7M4QXX')).toEqual({ kind: 'invalid' });
    expect(code('CDFGHJ')).toEqual({ kind: 'invalid' });
    expect(code('S23456')).toEqual({ kind: 'invalid' }); // 523456: all digits, but not as typed: not old
    expect(code('K7M4Q#')).toEqual({ kind: 'invalid' });
    expect(code('')).toEqual({ kind: 'invalid' });
    expect(code(null)).toEqual({ kind: 'invalid' });
    expect(code('K7M4QX'.repeat(11))).toEqual({ kind: 'invalid' }); // over 64 characters
  });

  it('one typed character (the phone keyboard): mapped, rejected with the line, or ignored', () => {
    expect(readRoomCodeChar('k')).toEqual({ kind: 'char', char: 'K' });
    expect(readRoomCodeChar('s')).toEqual({ kind: 'char', char: '5' });
    expect(readRoomCodeChar('٣')).toEqual({ kind: 'char', char: '3' });
    expect(readRoomCodeChar('0')).toEqual({ kind: 'rejected', char: '0' });
    expect(readRoomCodeChar('o')).toEqual({ kind: 'rejected', char: 'O' });
    expect(readRoomCodeChar('a')).toEqual({ kind: 'rejected', char: 'A' });
    expect(readRoomCodeChar('-')).toEqual({ kind: 'other' });
    expect(readRoomCodeChar('א')).toEqual({ kind: 'other' });
    expect(readRoomCodeChar('ab')).toEqual({ kind: 'other' });
  });
});

describe("P4′. six digits are not a code, anywhere (D167: 'אין שחקנים ישנים', no 1.0.4 codes)", () => {
  it('typed or pasted: not a code (no letter; 0 and 1 are never in a code)', () => {
    expect(normalizeRoomCode('234567')).toEqual({ kind: 'invalid' });
    expect(normalizeRoomCode('234 567')).toEqual({ kind: 'invalid' });
    expect(normalizeRoomCode('٢٣٤٥٦٧')).toEqual({ kind: 'invalid' });
    expect(normalizeRoomCode('123456')).toEqual({ kind: 'rejected', chars: ['1'] });
    expect(roomCodeOf('234567')).toBeNull();
    expect(isRoomCode('234567')).toBe(false);
    expect(extractRoomCode('234-567')).toBeNull();
  });

  it('a 1.0.4 share message and link carry no code', () => {
    expect(
      extractRoomCode('בוא לשחק איתי סודוקו פייט! קוד החדר: 123456\nhttps://sudokufight.app/r/123456'),
    ).toBeNull();
    expect(roomCodeFromLink('https://sudokufight.app/r/123456', 'sudokufight.app')).toEqual({
      kind: 'badCode',
    });
    expect(roomCodeFromLink('sudokufight://room/234567')).toEqual({ kind: 'badCode' });
  });

  it('no oldCode error, no 410: a six-digit body is a plain badRequest on the server', () => {
    expect(ROOMS_ERROR_CODES as readonly string[]).not.toContain('oldCode');
    expect(Object.values(ROOMS_ERROR_STATUS)).not.toContain(410);
    expect(roomsErrorOf(410, { error: 'oldCode', rooms: true })).toBe('internal');
  });
});

describe('P5. the code in a whole message', () => {
  it('a link comes before a word', () => {
    expect(extractRoomCode('קוד: K7M4QX https://sudokufight.app/r/D9F3HX')).toEqual({
      kind: 'code',
      code: 'D9F3HX',
    });
    expect(extractRoomCode('Join my room! sudokufight://room/d9f3hx')).toEqual({
      kind: 'code',
      code: 'D9F3HX',
    });
  });

  it('a link with a bad segment is skipped for the next one', () => {
    expect(extractRoomCode('https://a.app/r/XYZ https://a.app/r/K7M4QX')).toEqual({
      kind: 'code',
      code: 'K7M4QX',
    });
  });

  it('"K7M4QX" and "K7M 4QX" in a message are codes (isolated, dashed, lower case too)', () => {
    expect(extractRoomCode(`בוא לחדר שלי בסודוקו פייט! קוד החדר: ${LRI}K7M4QX${PDI}`)).toEqual({
      kind: 'code',
      code: 'K7M4QX',
    });
    expect(extractRoomCode('the code is K7M 4QX, come')).toEqual({ kind: 'code', code: 'K7M4QX' });
    expect(extractRoomCode('the code is K7M-4QX!')).toEqual({ kind: 'code', code: 'K7M4QX' });
    expect(extractRoomCode('join k7m4qx now')).toEqual({ kind: 'code', code: 'K7M4QX' });
  });

  it('"shhhhh", "brrrrr", "psssst", "kkkkkk", "hmmmmm" in a message are not codes (no mapping there)', () => {
    for (const word of ['shhhhh', 'brrrrr', 'psssst', 'kkkkkk', 'hmmmmm'])
      expect(extractRoomCode(`${word}, the kids are asleep`)).toBeNull();
  });

  it('a phone number, a glued word and a longer spaced run are not codes', () => {
    expect(extractRoomCode('call me 054-123-4567')).toBeNull();
    expect(extractRoomCode('+972 52 345 6789')).toBeNull();
    expect(extractRoomCode('see site.com/K7M4QX')).toBeNull();
    expect(extractRoomCode('K7M 4QX 9CD')).toBeNull();
    expect(extractRoomCode('nothing here')).toBeNull();
    expect(extractRoomCode(42)).toBeNull();
  });

  it('a text that is a code and nothing else is read with the mapping (as typed)', () => {
    expect(extractRoomCode('  shhhhh ')).toEqual({ kind: 'code', code: '5HHHHH' });
  });
});

describe('P6. how a code shows', () => {
  it('3 and 3, upper case', () => {
    expect(formatRoomCode('K7M4QX')).toBe('K7M 4QX');
    expect(formatRoomCode('k7m4qx')).toBe('K7M 4QX');
  });

  it('isolated in Hebrew and Arabic text, also when it starts with a digit', () => {
    expect(formatRoomCode('K7M4QX', { isolate: true })).toBe(`${LRI}K7M 4QX${PDI}`);
    expect(formatRoomCode('7KM4Q9', { isolate: true })).toBe(`${LRI}7KM 4Q9${PDI}`);
    expect(`קוד החדר: ${formatRoomCode('7KM4Q9', { isolate: true })}`).toContain(`${LRI}7KM 4Q9${PDI}`);
  });

  it('something that is not a code comes back as it is', () => {
    expect(formatRoomCode('hello')).toBe('hello');
  });
});

describe('P7. links', () => {
  it('builds https://<server>/r/CODE and sudokufight://room/CODE, upper case', () => {
    expect(roomCodeLink('sudokufight.app', 'k7m4qx')).toBe('https://sudokufight.app/r/K7M4QX');
    expect(roomCodeLink('https://sudokufight.app:443/', 'K7M4QX')).toBe('https://sudokufight.app/r/K7M4QX');
    expect(roomCodeLink('http://192.168.1.20:2567', 'K7M4QX')).toBe('http://192.168.1.20:2567/r/K7M4QX');
    expect(roomCodeAppLink('K7M4QX')).toBe('sudokufight://room/K7M4QX');
    expect(roomCodeLinkPath('K7M4QX')).toBe('/r/K7M4QX');
    expect(() => roomCodeLink('sudokufight.app', '123456')).toThrow(RangeError);
    expect(() => roomCodeAppLink('nope')).toThrow(RangeError);
    expect(ROOMS_APP_SCHEME).toBe('sudokufight'); // app.json's scheme: no native change
  });

  it('/r/K7M4QX, /r/k7m4qx and sudokufight://room/K7M4QX give the same code', () => {
    const same = { kind: 'code', code: 'K7M4QX' };
    expect(roomCodeFromLink('https://sudokufight.app/r/K7M4QX', 'sudokufight.app')).toEqual(same);
    expect(roomCodeFromLink('https://sudokufight.app/r/k7m4qx?lang=he', 'SUDOKUFIGHT.APP')).toEqual(same);
    expect(roomCodeFromLink('sudokufight://room/K7M4QX')).toEqual(same);
    expect(roomCodeFromLink('sudokufight:///room/K7M4QX')).toEqual(same);
    expect(roomCodeFromLink('/r/K7M4QX')).toEqual(same);
    expect(roomCodeFromLink('/room/k7m4qx')).toEqual(same);
    expect(roomCodeFromLink('https://sudokufight.app:8443/r/K7M4QX', 'sudokufight.app')).toEqual(same);
  });

  it('six digits and a bad segment are badCode; a link to another server is not ours', () => {
    expect(roomCodeFromLink('/r/123456')).toEqual({ kind: 'badCode' });
    expect(roomCodeFromLink('/r/K7M4Q0')).toEqual({ kind: 'badCode' });
    expect(roomCodeFromLink('/r/')).toEqual({ kind: 'badCode' });
    expect(roomCodeFromLink('/r/%E0%A4%A')).toEqual({ kind: 'badCode' });
    expect(roomCodeFromLink('https://evil.example/r/K7M4QX', 'sudokufight.app')).toBeNull();
    expect(roomCodeFromLink('https://sudokufight.app/x/K7M4QX')).toBeNull();
    expect(roomCodeFromLink('https://sudokufight.app/r/K7M4QXY')).toEqual({ kind: 'badCode' });
  });
});

const member = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  avatarId: 'fox',
  country: 'IL',
  rating: 1200,
  role: 'guest',
  presence: 'here',
  ready: false,
  ...extra,
});

/** An owner's copy: the code, via, left[] and sitOut are there. */
const ownerCopy = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: 'roomState',
  roomId: ROOM_ID,
  ownerId: 'ana',
  me: 'ana',
  code: 'K7M4QX',
  visibility: 'private',
  locked: false,
  gameType: 'normal',
  phase: 'waiting',
  closing: false,
  minPlayers: 2,
  maxMembers: 4,
  members: [
    member('ana', { role: 'owner', ready: true }),
    member('ben', { via: 'code', ready: true }),
    member('dan', { via: 'code' }),
  ],
  left: [{ id: 'eve', name: 'eve', avatarId: 'owl' }],
  sitOut: false,
  back: 'signed.ticket',
  serverTime: 1_000_000,
  ...extra,
});

describe('P8. the room messages are checked on read; every command has its checker', () => {
  it('a well-formed roomState reads as it is', () => {
    const state = readRoomState(ownerCopy());
    expect(state).toEqual(ownerCopy());
  });

  it('a guest copy without the code is fine ("הקוד מוצג רק למוזמנים")', () => {
    const guest = ownerCopy({ me: 'ben' });
    delete guest.code;
    delete guest.left;
    delete guest.sitOut;
    const state = readRoomState(guest);
    expect(state?.code).toBeUndefined();
    expect(state?.me).toBe('ben');
  });

  it('a missing field, or one of the wrong type, refuses the whole message', () => {
    for (const key of [
      'roomId',
      'ownerId',
      'me',
      'locked',
      'gameType',
      'phase',
      'members',
      'back',
      'serverTime',
    ]) {
      const broken = ownerCopy();
      delete broken[key];
      expect(readRoomState(broken)).toBeNull();
    }
    expect(readRoomState(ownerCopy({ locked: 'yes' }))).toBeNull();
    expect(readRoomState(ownerCopy({ code: '123456' }))).toBeNull();
    expect(readRoomState(ownerCopy({ phase: 'paused' }))).toBeNull();
    expect(readRoomState(ownerCopy({ me: 'zed' }))).toBeNull(); // the receiver is not a member
    expect(readRoomState(ownerCopy({ ownerId: 'ben' }))).toBeNull(); // the owner role is ana's
    expect(
      readRoomState(ownerCopy({ members: [member('ana', { role: 'owner' }), member('ana')] })),
    ).toBeNull();
    expect(
      readRoomState(ownerCopy({ members: [member('ana', { role: 'owner', presence: 'gone' })] })),
    ).toBeNull();
    expect(readRoomState(ownerCopy({ phase: 'playing' }))).toBeNull(); // a running game needs `game`
    expect(
      readRoomState(ownerCopy({ left: new Array(11).fill({ id: 'x', name: 'x', avatarId: 'owl' }) })),
    ).toBeNull();
    expect(readRoomState('roomState')).toBeNull();
  });

  it('a game while starting or playing; an avatar or a country this app does not know shows none', () => {
    const state = readRoomState(
      ownerCopy({
        phase: 'starting',
        game: { startsAt: null, players: ['ana', 'ben'] },
        members: [member('ana', { role: 'owner', avatarId: 'zz-future', country: 'QQ' }), member('ben')],
      }),
    );
    expect(state?.game).toEqual({ startsAt: null, players: ['ana', 'ben'] });
    expect(state?.members[0]).toMatchObject({ avatarId: NO_AVATAR_ID, country: null });
  });

  it('each server message is read by its type; an unknown or malformed one is refused', () => {
    expect(ROOM_SERVER_MESSAGE_TYPES).toEqual([
      'roomState',
      'gameTicket',
      'commandRefused',
      'gameFailed',
      'roomClosed',
      // Phase B (stage 20): to the owner only.
      'idleCheck',
      'roomNotice',
    ]);
    const reservation = { name: ROOM_GAME_NAME, sessionId: 's1', roomId: 'r1' };
    expect(readRoomServerMessage('gameTicket', { reservation })).toEqual({ type: 'gameTicket', reservation });
    expect(readRoomServerMessage('gameTicket', {})).toBeNull();
    expect(readRoomServerMessage('commandRefused', { command: 'start', reason: 'notEnoughPlayers' })).toEqual(
      {
        type: 'commandRefused',
        command: 'start',
        reason: 'notEnoughPlayers',
      },
    );
    expect(readRoomServerMessage('commandRefused', { command: 'start', reason: 'nope' })).toBeNull();
    expect(readRoomServerMessage('gameFailed', undefined)).toEqual({ type: 'gameFailed' });
    for (const reason of ROOM_CLOSED_REASONS)
      expect(readRoomServerMessage('roomClosed', { reason })).toEqual({ type: 'roomClosed', reason });
    expect(readRoomServerMessage('roomClosed', { reason: 'bored' })).toBeNull();
    expect(readRoomServerMessage('roomState', ownerCopy())).toEqual(ownerCopy());
    expect(readRoomServerMessage('lobby', {})).toBeNull();
  });

  it('every command of 16.4א passes its checker, and a malformed one does not', () => {
    expect(ROOM_COMMAND_TYPES).toEqual([
      'setReady',
      'leave',
      'start',
      'setGameType',
      'setSitOut',
      'setLocked',
      'kick',
      'stillHere',
    ]);
    expect(ROOM_OWNER_COMMANDS).toEqual([
      'start',
      'setGameType',
      'setSitOut',
      'setLocked',
      'kick',
      'stillHere',
    ]);
    expect(isRoomOwnerCommand('setReady')).toBe(false);
    expect(isRoomOwnerCommand('kick')).toBe(true);
    const good = [
      { type: 'setReady', ready: true },
      { type: 'leave' },
      { type: 'start' },
      { type: 'setGameType', gameType: 'hard' },
      { type: 'setSitOut', sitOut: true },
      { type: 'setLocked', locked: false },
      { type: 'kick', playerId: 'ben', kind: 'kick' },
      { type: 'kick', playerId: 'ben', kind: 'ban' },
      { type: 'stillHere' },
    ];
    for (const c of good) expect(roomCommandOf(c.type, c)).toEqual(c);
    expect(roomCommandOf('start', { withoutAway: ['x'] })).toEqual({ type: 'start' }); // D83 is gone
    const bad: [unknown, unknown][] = [
      ['setReady', { ready: 'yes' }],
      ['setReady', undefined],
      ['setGameType', { gameType: 'insane' }],
      ['setSitOut', {}],
      ['setLocked', { locked: 1 }],
      ['kick', { playerId: 'bad id!', kind: 'kick' }],
      ['kick', { playerId: 'ben', kind: 'mute' }],
      ['kick', { playerId: 'ben' }],
      ['lobbyCommand', {}],
      [42, {}],
    ];
    for (const [type, message] of bad) expect(roomCommandOf(type, message)).toBeNull();
    expect(ROOM_COMMAND_REFUSALS).toEqual([
      'notOwner',
      'notEnoughPlayers',
      'gameRunning',
      'banListFull',
      'badCommand',
      'tooManyRequests',
    ]);
    expect(ROOM_BAN_KINDS).toEqual(['kick', 'ban']);
  });

  const ticket = {
    reservation: { name: ROOM_LOBBY_NAME, sessionId: 's1', roomId: 'colyseus1' },
    room: {
      roomId: ROOM_ID,
      owner: { name: 'ana', avatarId: 'fox', country: 'IL' },
      gameType: 'normal',
      members: 2,
      maxMembers: 4,
      phase: 'waiting',
      visibility: 'private',
    },
    back: 'signed.ticket',
  };

  it('a ticket reads without any code, even when a server put one in', () => {
    expect(readRoomTicket(ticket)).toEqual(ticket);
    const withCode = { ...ticket, code: 'K7M4QX', room: { ...ticket.room, code: 'K7M4QX' } };
    expect(JSON.stringify(readRoomTicket(withCode))).not.toContain('K7M4QX');
    expect(readRoomTicket({ ...ticket, back: '' })).toBeNull();
    expect(readRoomTicket({ ...ticket, room: { ...ticket.room, roomId: 'K7M4QX' } })).toBeNull();
    expect(readRoomTicket({ ...ticket, room: { ...ticket.room, members: 5 } })).toBeNull();
    // Phase B: the room's visibility is part of it, and mine/enter may say why it opened private.
    expect(readRoomTicket({ ...ticket, room: { ...ticket.room, visibility: undefined } })).toBeNull();
    expect(readRoomTicket({ ...ticket, visibilityReset: 'level' })).toEqual({
      ...ticket,
      visibilityReset: 'level',
    });
    expect(readRoomTicket({ ...ticket, visibilityReset: 'bored' })).toBeNull();
  });

  it('my room, "חסומים" and "חדרים שהייתי בהם" read checked', () => {
    expect(readMyRoom({ room: null })).toEqual({ room: null });
    const mine = {
      code: 'K7M4QX',
      gameType: 'fast',
      open: true,
      members: 2,
      maxMembers: 4,
      rotations: { left: 3, max: 3, nextAt: null },
      visibility: 'private',
      gate: {},
      settledOnly: false,
      language: null,
      publicCheck: { ok: false, missing: 'switchOff', xp: 0, needXp: 600, level: 1, needLevel: 3 },
    };
    expect(readMyRoom({ room: mine })).toEqual({ room: mine });
    expect(readMyRoom({ room: { ...mine, code: '123456' } })).toBeNull();
    expect(readMyRoom({})).toBeNull();

    const kick = { playerId: 'ben', name: 'ben', avatarId: 'fox', kind: 'kick', until: 5, createdAt: 1 };
    const ban = { playerId: 'dan', name: 'dan', avatarId: 'owl', kind: 'ban', until: null, createdAt: 2 };
    expect(readRoomBans({ bans: [ban, kick], banCount: 1, maxBans: 100 })?.bans).toEqual([ban, kick]);
    expect(readRoomBans({ bans: [{ ...kick, until: null }], banCount: 0, maxBans: 100 })).toBeNull();
    expect(readRoomBans({ bans: [{ ...ban, until: 5 }], banCount: 1, maxBans: 100 })).toBeNull();

    const row = {
      roomId: ROOM_ID,
      owner: { name: 'dana', avatarId: 'cat', country: null },
      state: 'open',
      members: 2,
      maxMembers: 4,
      via: 'code',
      lastVisitAt: 10,
    };
    expect(readVisitedRooms({ rooms: [row], max: 20 })).toEqual({ rooms: [row], max: 20 });
    // Phase B: 'gated' comes with the reason (else the answer is refused); a state of a later phase reads closed.
    const gate = { gameType: 'fast', min: 1250, max: null, rating: 1180, more: 0 };
    expect(readVisitedRooms({ rooms: [{ ...row, state: 'gated', gate }], max: 20 })?.rooms[0]).toEqual({
      ...row,
      state: 'gated',
      gate,
    });
    expect(readVisitedRooms({ rooms: [{ ...row, state: 'gated' }], max: 20 })).toBeNull();
    // D202: with the room's limits, as its card has them (in GAME_TYPES order); a malformed list is refused,
    // and a row that is not gated never carries them.
    const limits = [
      { gameType: 'fast', min: 1250, max: null },
      { gameType: 'hard', min: null, max: 1500 },
    ];
    expect(
      readVisitedRooms({ rooms: [{ ...row, state: 'gated', gate, limits: [...limits].reverse() }], max: 20 })
        ?.rooms[0],
    ).toEqual({ ...row, state: 'gated', gate, limits });
    expect(
      readVisitedRooms({ rooms: [{ ...row, state: 'gated', gate, limits: [] }], max: 20 })?.rooms[0],
    ).toEqual({ ...row, state: 'gated', gate, limits: [] });
    for (const bad of [{}, [{ gameType: 'fast', min: null, max: null }], [{ gameType: 'chess', min: 1 }]])
      expect(
        readVisitedRooms({ rooms: [{ ...row, state: 'gated', gate, limits: bad }], max: 20 }),
      ).toBeNull();
    expect(readVisitedRooms({ rooms: [{ ...row, limits }], max: 20 })?.rooms[0]).not.toHaveProperty('limits');
    expect(readVisitedRooms({ rooms: [{ ...row, state: 'voice' }], max: 20 })?.rooms[0]).toMatchObject({
      state: 'closed',
      members: null,
    });
    expect(readVisitedRooms({ rooms: [{ ...row, via: 'link' }], max: 20 })).toBeNull();
    expect(readVisitedRooms({ rooms: [{ ...row, members: 9 }], max: 20 })).toBeNull();
  });
});

describe('P9. errors: each code of 8.6 has its HTTP status; an old server reads notAvailable', () => {
  it('maps every code to its status', () => {
    expect(Object.keys(ROOMS_ERROR_STATUS).sort()).toEqual([...ROOMS_ERROR_CODES].sort());
    expect(ROOMS_ERROR_STATUS).toMatchObject({
      notOpen: 404,
      roomFull: 409,
      cantJoin: 403,
      kicked: 403,
      inRoom: 409,
      suspended: 403,
      roomsBusy: 503,
      tooManyRequests: 429,
      badRequest: 400,
    });
    for (const code of ROOMS_ERROR_CODES)
      expect(roomsErrorOf(ROOMS_ERROR_STATUS[code], { error: code, rooms: true })).toBe(code);
  });

  it('the phase-B codes (defined in A1, sent since stage 20)', () => {
    expect(ROOMS_LATER_ERROR_CODES).toEqual([
      'gateRefused',
      'emailNotVerified',
      'levelTooLow',
      'accountTooNew',
      'publicRoomsBlocked',
      'notAvailable',
    ]);
    for (const code of ROOMS_LATER_ERROR_CODES) expect(ROOMS_ERROR_CODES).toContain(code);
  });

  it('a 404 without rooms: true is a server without the route: notAvailable', () => {
    expect(roomsErrorOf(404, { error: 'notOpen' })).toBe('notAvailable');
    expect(roomsErrorOf(404, { error: 'notFound' })).toBe('notAvailable');
    expect(roomsErrorOf(404, '<html>')).toBe('notAvailable');
    expect(roomsErrorOf(404, { error: 'notOpen', rooms: true })).toBe('notOpen');
  });

  it("426 is phase 0's appTooOld; an unreadable body goes by its status", () => {
    expect(roomsErrorOf(426, { error: 'appTooOld', minVersion: '1.3.0' })).toBe('appTooOld');
    expect(roomsErrorOf(429, null)).toBe('tooManyRequests');
    expect(roomsErrorOf(502, null)).toBe('unavailable');
    expect(roomsErrorOf(401, null)).toBe('unauthorized');
    expect(roomsErrorOf(500, { error: 'weird' })).toBe('internal');
  });

  it('an inRoom answer brings where I am and whose room I asked for', () => {
    const owner = { name: 'dana', avatarId: 'cat', country: 'IL' };
    expect(
      readRoomsProblem(409, {
        error: 'inRoom',
        rooms: true,
        place: { kind: 'room', role: 'owner', guests: 2 },
        target: owner,
      }),
    ).toEqual({ code: 'inRoom', place: { kind: 'room', role: 'owner', guests: 2 }, target: owner });
    expect(readRoomsProblem(409, { error: 'inRoom', rooms: true, place: { kind: 'queue' } })).toEqual({
      code: 'inRoom',
      place: { kind: 'queue' },
    });
    expect(readRoomsProblem(429, { error: 'tooManyRequests', rooms: true, retryAfterSec: 3600 })).toEqual({
      code: 'tooManyRequests',
      retryAfterSec: 3600,
    });
    expect(
      readRoomsProblem(409, { error: 'inRoom', rooms: true, place: { kind: 'room', role: 'x' } }).place,
    ).toBe(undefined);
  });
});

describe('the contract around the code: names, paths and rules', () => {
  it('names its two Colyseus rooms, and the A1 routes of 16.3', () => {
    expect(ROOM_LOBBY_NAME).toBe('room');
    expect(ROOM_GAME_NAME).toBe('roomGame');
    expect(ROOMS_PATHS).toEqual({
      mineEnter: '/v1/rooms/mine/enter',
      mine: '/v1/rooms/mine',
      mineCode: '/v1/rooms/mine/code',
      mineBans: '/v1/rooms/mine/bans',
      mineBan: '/v1/rooms/mine/bans/:playerId',
      codeJoin: '/v1/rooms/code/join',
      back: '/v1/rooms/back',
      visited: '/v1/rooms/visited',
      visitedJoin: '/v1/rooms/visited/join',
      visitedRoom: '/v1/rooms/visited/:roomId',
      link: '/r/:code',
      publicList: '/v1/rooms/public',
      publicJoin: '/v1/rooms/public/join',
    });
    expect(APP_LINK_FILES).toEqual({
      assetLinks: '/.well-known/assetlinks.json',
      appleAppSiteAssociation: '/.well-known/apple-app-site-association',
    });
    expect(roomBanPath('ben')).toBe('/v1/rooms/mine/bans/ben');
    expect(visitedRoomPath(ROOM_ID)).toBe(`/v1/rooms/visited/${ROOM_ID}`);
  });

  it('the rules of the spec', () => {
    expect(ROOM_RULES).toMatchObject({
      maxMembers: 4,
      minPlayers: 2,
      lastSeatHoldMs: 30_000,
      restartHoldMs: 90_000,
      backTicketMs: 10 * 60_000,
      kickHoldMs: 24 * HOUR,
      maxBans: 100,
      maxVisited: 20,
      maxLeft: 10,
      codeRetireMs: 180 * 24 * HOUR,
      maxRoomConnections: 400,
      connectionsPerMember: 2,
      defaultGameType: 'normal',
    });
    expect(ROOM_RULES.backRefreshMs).toBeLessThan(ROOM_RULES.backTicketMs);
    expect(awayHoldMs('owner')).toBe(6 * HOUR);
    expect(awayHoldMs('guest')).toBe(30 * 60_000);
    expect(awayHoldMs('owner', 'public')).toBe(5 * 60_000);
    expect(awayHoldMs('guest', 'public')).toBe(2 * 60_000);
  });

  it('the phone keeps the current room as { roomId, back, until }, never the code (16.3, 16.9)', () => {
    const current = currentRoomOf(ROOM_ID, 'signed.ticket', 'guest', 1_000);
    expect(current).toEqual({
      roomId: ROOM_ID,
      back: 'signed.ticket',
      until: 1_000 + 30 * 60_000,
      mine: false,
    });
    expect(currentRoomOf(ROOM_ID, 'b', 'owner', 0).until).toBe(6 * HOUR);
    expect(isCurrentRoom(current)).toBe(true);
    expect(isCurrentRoom({ ...current, code: 'K7M4QX', roomId: 'K7M4QX' })).toBe(false);
    expect(JSON.stringify(current)).not.toMatch(/code/i);
  });
});

describe('the visited row, per viewer (8.8): closed if and only if the entry would be notOpen', () => {
  const live = (extra: Partial<NonNullable<VisitedRoomFacts['session']>> = {}): VisitedRoomFacts => ({
    via: 'code',
    session: {
      visibility: 'private',
      locked: false,
      closing: false,
      ownerAway: false,
      phase: 'waiting',
      members: 2,
      maxMembers: 4,
      holdsSeat: false,
      ...extra,
    },
    ownerSuspended: false,
    blockedByMemberInside: false,
    kickedOrBanned: false,
  });

  it('open, playing, full; a countdown is open', () => {
    expect(roomStateOf(live())).toEqual({ state: 'open', members: 2 });
    expect(roomStateOf(live({ phase: 'starting' }))).toEqual({ state: 'open', members: 2 });
    expect(roomStateOf(live({ phase: 'playing', members: 3 }))).toEqual({ state: 'playing', members: 3 });
    expect(roomStateOf(live({ members: 4 }))).toEqual({ state: 'full', members: 4 });
  });

  it('closed: no session, locked, closing, owner suspended, a guest inside blocked me, a kick or ban', () => {
    const closed = { state: 'closed', members: null };
    expect(roomStateOf({ ...live(), session: null })).toEqual(closed);
    expect(roomStateOf(live({ locked: true }))).toEqual(closed);
    expect(roomStateOf(live({ closing: true }))).toEqual(closed);
    expect(roomStateOf({ ...live(), ownerSuspended: true })).toEqual(closed);
    expect(roomStateOf({ ...live(), blockedByMemberInside: true })).toEqual(closed);
    expect(roomStateOf({ ...live(), kickedOrBanned: true })).toEqual(closed);
  });

  it('a list row: closed while the room is private or its owner away (B)', () => {
    expect(roomStateOf({ ...live(), via: 'list' }).state).toBe('closed');
    expect(roomStateOf({ ...live({ visibility: 'public', ownerAway: true }), via: 'list' }).state).toBe(
      'closed',
    );
    expect(roomStateOf({ ...live({ visibility: 'public' }), via: 'list' }).state).toBe('open');
    expect(roomStateOf(live({ ownerAway: true })).state).toBe('open'); // a code row: the owner's grace holds it
  });

  it('a seat I hold (another device) is a return: lock and full do not apply', () => {
    expect(roomStateOf(live({ locked: true, holdsSeat: true }))).toEqual({ state: 'open', members: 2 });
    expect(roomStateOf(live({ members: 4, holdsSeat: true }))).toEqual({ state: 'open', members: 4 });
  });

  it('S32 after a server update the seats kept for return tickets count: full as the entry would answer roomFull', () => {
    // The owner back (1 of 4), 3 seats kept for 90 s: a newcomer's entry is roomFull, so the row says full.
    expect(roomStateOf(live({ members: 1, freeSeats: 0 }))).toEqual({ state: 'full', members: 1 });
    expect(roomStateOf(live({ members: 1, freeSeats: 1 }))).toEqual({ state: 'open', members: 1 });
    expect(roomStateOf(live({ members: 1, freeSeats: 0, holdsSeat: true }))).toEqual({
      state: 'open',
      members: 1,
    });
  });

  it('the order: open, playing, full, closed; the latest visit first within each', () => {
    const rows = [
      { state: 'closed', lastVisitAt: 9 },
      { state: 'full', lastVisitAt: 8 },
      { state: 'open', lastVisitAt: 1 },
      { state: 'playing', lastVisitAt: 7 },
      { state: 'open', lastVisitAt: 5 },
    ] as const;
    expect([...rows].sort(compareVisitedRooms)).toEqual([
      { state: 'open', lastVisitAt: 5 },
      { state: 'open', lastVisitAt: 1 },
      { state: 'playing', lastVisitAt: 7 },
      { state: 'full', lastVisitAt: 8 },
      { state: 'closed', lastVisitAt: 9 },
    ]);
    expect(isEnterableVisitedState('open')).toBe(true);
    expect(isEnterableVisitedState('playing')).toBe(true);
    expect(isEnterableVisitedState('full')).toBe(false);
    expect(isEnterableVisitedState('closed')).toBe(false);
  });
});

describe('RoomView: the roomState as the table draws it', () => {
  const view = (extra: Record<string, unknown> = {}, receivedAt = 999_000) =>
    roomViewOf(readRoomState(ownerCopy(extra)) as RoomStateMessage, receivedAt);

  it('me first, then the others in the order they came; the lamps lit', () => {
    const v = view({ me: 'dan', code: undefined, left: undefined, sitOut: undefined });
    expect(v.seats.map((m) => m.id)).toEqual(['dan', 'ana', 'ben']);
    expect(v.self.id).toBe('dan');
    expect(v.isOwner).toBe(false);
    expect(v.lit).toBe(2);
    expect(v.startBlock).toBe('notOwner');
    expect(v.clockOffsetMs).toBe(1_000);
  });

  it('the owner can start with 2 lit lamps in waiting, not while a game runs, not with fewer', () => {
    expect(view().startBlock).toBeNull();
    expect(view({ phase: 'playing', game: { startsAt: 5, players: ['ana', 'ben'] } }).startBlock).toBe(
      'gameRunning',
    );
    expect(
      view({
        members: [
          member('ana', { role: 'owner', ready: true }),
          member('ben', { ready: true, presence: 'away' }),
        ],
      }).startBlock,
    ).toBe('notEnoughPlayers');
    expect(view({ members: [member('ana', { role: 'owner', ready: true })] }).alone).toBe(true);
  });
});

describe('usage data and the admin page (A1 step 6, protocol side)', () => {
  it('sixteen room events of generation 4 (A1, A2 its two, B its three), in the sent list; no friends_room_* event', () => {
    expect(ROOM_EVENT_NAMES).toEqual([
      'room_enter',
      'room_open',
      'room_close',
      'room_game_start',
      'room_game_back',
      'room_kick',
      'room_ban_lift',
      'room_lock',
      'room_ready',
      'rooms_visited',
      'rooms_visited_remove',
      'room_settings',
      'room_code_rotate',
      'rooms_list',
      'rooms_search',
      'rooms_join_refused',
    ]);
    expect(ROOM_EVENTS_GENERATION).toBe(4);
    for (const name of ROOM_EVENT_NAMES) {
      expect(TELEMETRY_EVENT_NAMES as readonly string[]).toContain(name);
      expect(TELEMETRY_EVENT_GENERATION[name]).toBe(ROOM_EVENTS_GENERATION);
    }
    // The 1.0.4 room's own four are gone with it (D167): not in the sent list, and no constant names them.
    expect(TELEMETRY_EVENT_NAMES.filter((n) => n.startsWith('friends_room_'))).toEqual([]);
    // Generation 3 keeps the two link events (D168); 36 events in all since A2, 39 since B (stage 20).
    expect(TELEMETRY_EVENT_NAMES.filter((n) => TELEMETRY_EVENT_GENERATION[n] === 3)).toEqual([
      'friends_invite_share',
      'friends_link_open',
    ]);
    expect(TELEMETRY_EVENT_NAMES.filter((n) => TELEMETRY_EVENT_GENERATION[n] === 2)).toHaveLength(6);
    expect(TELEMETRY_EVENT_NAMES).toHaveLength(39);
  });

  it("an entry result is a known code or other; the close reasons are the server's plus left", () => {
    expect(roomEnterResultOf('notOpen')).toBe('notOpen');
    expect(roomEnterResultOf('ok')).toBe('ok');
    expect(roomEnterResultOf('internal')).toBe('other');
    for (const code of ROOMS_ERROR_CODES.filter(
      (c) => ROOMS_ERROR_STATUS[c] !== 401 && ROOMS_ERROR_STATUS[c] < 500,
    ))
      if (code !== 'notRegistered' && code !== 'tooLarge') expect(ROOM_ENTER_RESULTS).toContain(code);
    expect(ROOM_CLOSE_REASONS).toEqual(['left', ...ROOM_CLOSED_REASONS]);
  });

  it('the admin "חדרים" page: the same path, and a room by its owner', () => {
    expect(ADMIN_ROOMS_PATH).toBe('/rooms');
    expect(adminRoomOfOwnerPath('a b')).toBe('/rooms/owner/a%20b');
    expect(ADMIN_ROOM_SESSIONS_MAX).toBe(20);
  });
});

describe('A2: the settings, the code rotation and the admin actions (protocol side)', () => {
  it('six taglines and none; one checker', () => {
    expect(ROOM_TAGLINES).toEqual(['everyoneWelcome', 'serious', 'forFun', 'beginners', 'fastOnly', 'quiet']);
    for (const t of ROOM_TAGLINES) expect(isRoomTagline(t)).toBe(true);
    for (const t of ['none', 'ForFun', '', null, 3, undefined]) expect(isRoomTagline(t)).toBe(false);
  });

  it('my room reads its tagline and rotations, checked; an answer without rotations is refused', () => {
    const mine = {
      code: 'K7M4QX',
      gameType: 'fast',
      open: true,
      members: 2,
      maxMembers: 4,
      visibility: 'private',
      gate: {},
      settledOnly: false,
      language: null,
      publicCheck: { ok: true, missing: null, xp: 700, needXp: 600, level: 3, needLevel: 3 },
    };
    const rotations = { left: 2, max: 3, nextAt: 1_000 };
    expect(readMyRoom({ room: { ...mine, tagline: 'quiet', rotations } })).toEqual({
      room: { ...mine, tagline: 'quiet', rotations },
    });
    expect(readMyRoom({ room: { ...mine, rotations: { left: 3, max: 3, nextAt: null } } })?.room).toEqual({
      ...mine,
      rotations: { left: 3, max: 3, nextAt: null },
    });
    expect(readMyRoom({ room: mine })).toBeNull();
    for (const bad of [
      { tagline: 'party' },
      { tagline: null },
      { rotations: { left: 4, max: 3, nextAt: 5 } },
      { rotations: { left: 3, max: 3, nextAt: 5 } },
      { rotations: { left: 1, max: 3, nextAt: null } },
      { rotations: { left: -1, max: 3, nextAt: 5 } },
      { rotations: 'x' },
    ])
      expect([bad, readMyRoom({ room: { ...mine, rotations, ...bad } })]).toEqual([bad, null]);
  });

  it('roomState carries the tagline to everyone; codeRotated and a code never together', () => {
    const base = ownerCopy();
    expect(readRoomState({ ...base, tagline: 'forFun' })?.tagline).toBe('forFun');
    expect(readRoomState(base)?.tagline).toBeUndefined();
    expect(readRoomState({ ...base, tagline: 'party' })).toBeNull();
    const { code, ...noCode } = base;
    void code;
    expect(readRoomState({ ...noCode, codeRotated: true })?.codeRotated).toBe(true);
    expect(readRoomState({ ...base, codeRotated: true })).toBeNull();
  });

  it('the cap of a 429 is kept apart from the rate limit', () => {
    expect(ROOMS_CAPS).toEqual(['codeRotations']);
    expect(
      readRoomsProblem(429, {
        error: 'tooManyRequests',
        rooms: true,
        retryAfterSec: 60,
        cap: 'codeRotations',
      }),
    ).toEqual({ code: 'tooManyRequests', retryAfterSec: 60, cap: 'codeRotations' });
    expect(readRoomsProblem(429, { error: 'tooManyRequests', rooms: true, retryAfterSec: 60 }).cap).toBe(
      undefined,
    );
    expect(readRoomsProblem(429, { error: 'tooManyRequests', rooms: true, cap: 'other' }).cap).toBe(
      undefined,
    );
    expect(readRoomsProblem(404, { error: 'notOpen', rooms: true, cap: 'codeRotations' }).cap).toBe(
      undefined,
    );
  });

  it('the admin actions: their paths, their audit actions', () => {
    expect(ADMIN_ROOM_CLOSE_PATH).toBe('/rooms/:roomId/close');
    expect(ADMIN_ROOM_PRIVATE_PATH).toBe('/rooms/:roomId/private');
    expect(adminRoomClosePath(ROOM_ID)).toBe(`/rooms/${ROOM_ID}/close`);
    expect(adminRoomPrivatePath('a b')).toBe('/rooms/a%20b/private');
    expect(ADMIN_AUDIT_ACTIONS).toEqual(expect.arrayContaining(['roomClose', 'roomPrivate']));
  });

  it('two telemetry events of generation 4, never a code', () => {
    expect(TELEMETRY_EVENT_GENERATION.room_settings).toBe(4);
    expect(TELEMETRY_EVENT_GENERATION.room_code_rotate).toBe(4);
    expect(TELEMETRY_EVENT_NAMES).toHaveLength(39);
  });
});

describe('one place per account (9.7): the ranked queue refuses an account in a room without leaveRoom', () => {
  it('inRoom names my role and the guests, for the question', () => {
    expect(MATCHMAKING_ERRORS).toContain('inRoom');
    const message = `inRoom: ${inRoomRefusalText({ role: 'owner', guests: 2 })}`;
    expect(matchmakingErrorOf(message)).toBe('inRoom');
    expect(matchmakingInRoomOf(message)).toEqual({ role: 'owner', guests: 2 });
    expect(matchmakingInRoomOf(`inRoom: ${inRoomRefusalText({ role: 'guest', guests: 0 })}`)).toEqual({
      role: 'guest',
      guests: 0,
    });
    expect(matchmakingInRoomOf('inRoom: somewhere')).toBeNull();
    expect(matchmakingInRoomOf('alreadyQueued: (owner, 2 guests)')).toBeNull();
  });
});
