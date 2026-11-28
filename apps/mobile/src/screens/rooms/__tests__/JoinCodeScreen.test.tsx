import {
  ROOM_CODE_ALPHABET,
  type RoomEntryOptions,
  type RoomsResult,
  type RoomTicket,
  type VisitedRoom,
} from '@sudoku-fight/protocol';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { I18nManager } from 'react-native';

import { ROOMS_UI } from '../../../config/rooms';
import i18n from '../../../i18n';
import { ticketOf } from '../../../net/testing/fakeRooms';
import { type Setup, setUp, styleOf, wait } from '../../game/connection/testing/setup';
import { JoinCodeScreen, type JoinCodeScreenProps } from '../JoinCodeScreen';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../../services/feedback', () => ({ cue: jest.fn() }));

/**
 * M7, M8 (rooms spec 19.5, 3.2, 8.8): "הצטרף עם קוד" with the code keypad and "חדרים שהייתי בהם".
 */

const LRI = '⁦';
const PDI = '⁩';
const ok: RoomsResult<RoomTicket> = { ok: true, value: ticketOf() };

let env: Setup;
afterEach(() => env.restore());

const dana = { name: 'Dana', avatarId: 'av00' as const, country: null };
const room = (id: string, state: VisitedRoom['state'], name = 'Dana'): VisitedRoom => ({
  roomId: id,
  owner: { ...dana, name },
  state,
  members: state === 'closed' ? null : state === 'full' ? 4 : 2,
  maxMembers: 4,
  via: 'code',
  lastVisitAt: 1,
});

function props(o: Partial<JoinCodeScreenProps> = {}) {
  return {
    onJoin: jest.fn(async (_code: string, _opts: RoomEntryOptions) => ok),
    onJoinVisited: jest.fn(async (_id: string, _opts: RoomEntryOptions) => ok),
    loadVisited: jest.fn(async (): Promise<RoomsResult<VisitedRoom[]>> => ({ ok: true, value: [] })),
    removeVisited: jest.fn(async (): Promise<RoomsResult<void>> => ({ ok: true, value: undefined })),
    onEntered: jest.fn(),
    toast: jest.fn(),
    readClipboard: jest.fn(async (): Promise<string | null> => null),
    onBack: jest.fn(),
    ...o,
  } satisfies JoinCodeScreenProps;
}

async function show(o: Partial<JoinCodeScreenProps> = {}) {
  const p = props(o);
  await render(<JoinCodeScreen {...p} />);
  await wait(0);
  return p;
}

const press = async (key: string) => {
  await fireEvent.press(screen.getByTestId(`code-keypad-${key}`));
  await wait(0);
};
const typeCode = async (code: string) => {
  for (const k of code) await press(k);
};
const boxText = (i: number) =>
  within(screen.getByTestId(`room-code-${i}`)).queryByText(/./)?.props.children ?? '';
const message = () => screen.queryByTestId('join-message-text');

describe('M7 "הצטרף עם קוד": the code keypad', () => {
  beforeEach(async () => {
    env = await setUp('he');
  });

  it('shows exactly ROOM_CODE_ALPHABET in its order, five by five, the delete key last; left to right in Hebrew', async () => {
    await show();
    const pad = screen.getByTestId('code-keypad');
    const keys = within(pad)
      .getAllByRole('button')
      .map((b) => b.props.accessibilityLabel as string);
    expect(keys).toEqual([...ROOM_CODE_ALPHABET, 'מחק תו']);
    expect(styleOf(pad).direction).toBe('ltr');
    for (const row of pad.children as unknown as { props: { style?: unknown } }[])
      if (row?.props) expect(styleOf(row).direction).toBe('ltr');
    expect(styleOf(screen.getByTestId('room-code-boxes')).direction).toBe('ltr');
  });

  it('every key is at least 44 dp each way', async () => {
    await show();
    expect(ROOMS_UI.keypadKeyHeight).toBeGreaterThanOrEqual(44);
    const key = screen.getByTestId('code-keypad-K');
    expect(styleOf(key).minWidth).toBeGreaterThanOrEqual(44);
  });

  it('asks for the 6 characters; the sixth goes in by itself with the canonical code; then the table', async () => {
    const p = await show();
    expect(screen.getByText('מקלידים את 6 התווים שקיבלת')).toBeOnTheScreen();
    await typeCode('K7M4Q');
    expect(p.onJoin).not.toHaveBeenCalled();
    expect(boxText(4)).toBe('Q');
    await press('X');
    expect(p.onJoin).toHaveBeenCalledWith('K7M4QX', {});
    expect(p.onEntered).toHaveBeenCalledTimes(1);
  });

  it('delete empties the last box', async () => {
    const p = await show();
    await typeCode('K7');
    await press('delete');
    expect(boxText(1)).toBe('');
    expect(boxText(0)).toBe('K');
    await typeCode('7M4QX');
    expect(p.onJoin).toHaveBeenCalledWith('K7M4QX', {});
  });

  it('the boxes are read one by one: "תו 3 מתוך 6, M"', async () => {
    await show();
    await typeCode('K7M');
    expect(screen.getByTestId('room-code-2')).toHaveProp(
      'accessibilityLabel',
      `תו ${LRI}3${PDI} מתוך ${LRI}6${PDI}, M`,
    );
    expect(screen.getByTestId('room-code-3')).toHaveProp(
      'accessibilityLabel',
      `תו ${LRI}4${PDI} מתוך ${LRI}6${PDI}, ריק`,
    );
  });

  it('an old code (six digits) typed: its own line, the boxes red, no call', async () => {
    const p = await show();
    await typeCode('234567');
    expect(message()).toHaveTextContent('זה קוד מגרסה קודמת. בקש מבעל החדר קישור חדש.');
    expect(p.onJoin).not.toHaveBeenCalled();
    expect(styleOf(screen.getByTestId('room-code-0')).borderColor).toBeDefined();
  });

  it('all letters: not a code, no call', async () => {
    const p = await show();
    await typeCode('CDFGHJ');
    expect(message()).toHaveTextContent('זה לא קוד של חדר. בדוק את התווים.');
    expect(p.onJoin).not.toHaveBeenCalled();
  });

  it('an old link: "הקישור הזה כבר לא פעיל. בקש קישור חדש.", no call', async () => {
    const p = await show({ oldLink: true });
    expect(message()).toHaveTextContent('הקישור הזה כבר לא פעיל. בקש קישור חדש.');
    expect(p.onJoin).not.toHaveBeenCalled();
  });

  it('"הדבק": a whole message goes in; nothing in it: "לא מצאנו קוד במה שהודבק."; an old code: its line', async () => {
    const readClipboard = jest
      .fn<Promise<string | null>, []>()
      .mockResolvedValueOnce('שלום')
      .mockResolvedValueOnce(' 123 456 ')
      .mockResolvedValueOnce(`בוא לחדר שלי בסודוקו פייט! קוד החדר: ${LRI}C5D8G2${PDI}\nhttps://x/r/C5D8G2`);
    const p = await show({ readClipboard });
    await fireEvent.press(screen.getByRole('button', { name: 'הדבק' }));
    await wait(0);
    expect(message()).toHaveTextContent('לא מצאנו קוד במה שהודבק.');
    await fireEvent.press(screen.getByRole('button', { name: 'הדבק' }));
    await wait(0);
    expect(message()).toHaveTextContent('זה קוד מגרסה קודמת. בקש מבעל החדר קישור חדש.');
    await fireEvent.press(screen.getByRole('button', { name: 'הדבק' }));
    await wait(0);
    expect(p.onJoin).toHaveBeenCalledTimes(1);
    expect(p.onJoin).toHaveBeenCalledWith('C5D8G2', {});
  });

  it('a link’s code: in at once', async () => {
    const p = await show({ initialCode: 'K7M4QX' });
    expect(p.onJoin).toHaveBeenCalledWith('K7M4QX', {});
  });

  it('a refusal in the message line above the boxes (a fixed 36 dp: nothing below moves)', async () => {
    const onJoin = jest
      .fn<Promise<RoomsResult<RoomTicket>>, [string, RoomEntryOptions]>()
      .mockResolvedValueOnce({ ok: false, problem: { code: 'notOpen' } })
      .mockResolvedValueOnce({ ok: false, problem: { code: 'roomFull' } });
    const p = await show({ onJoin });
    expect(styleOf(screen.getByTestId('join-message')).height).toBe(ROOMS_UI.messageLineHeight);
    await typeCode('K7M4QX');
    expect(message()).toHaveTextContent('החדר הזה לא פתוח כרגע. נסה שוב כשבעל החדר בפנים.');
    expect(p.onEntered).not.toHaveBeenCalled();
    await press('delete');
    expect(message()).toBeNull();
    await press('X');
    expect(message()).toHaveTextContent(`החדר מלא (${LRI}4${PDI} מתוך ${LRI}4${PDI}).`);
  });

  it('inRoom: "לעבור לחדר של Dana?" first; "עבור לחדר" goes in again with leaveRoom', async () => {
    const onJoin = jest
      .fn<Promise<RoomsResult<RoomTicket>>, [string, RoomEntryOptions]>()
      .mockResolvedValueOnce({
        ok: false,
        problem: { code: 'inRoom', place: { kind: 'room', role: 'guest', owner: dana }, target: dana },
      })
      .mockResolvedValueOnce(ok);
    const p = await show({ onJoin });
    await typeCode('K7M4QX');
    expect(screen.getByText(/לעבור לחדר של .*Dana.*\?/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('in-room-question-confirm'));
    await wait(500);
    expect(onJoin).toHaveBeenLastCalledWith('K7M4QX', { leaveRoom: true });
    expect(p.onEntered).toHaveBeenCalled();
  });

  it('inRoom: "עבור לחדר" goes in again only once the question has left the screen; a second tap does nothing', async () => {
    // Whether the question was still on the screen as each entry started (its success replaces the screen).
    const questionUp: boolean[] = [];
    const onJoin = jest.fn(async (_code: string, _opts: RoomEntryOptions): Promise<RoomsResult<RoomTicket>> => {
      questionUp.push(screen.queryByTestId('in-room-question') !== null);
      return onJoin.mock.calls.length === 1
        ? {
            ok: false,
            problem: { code: 'inRoom', place: { kind: 'room', role: 'guest', owner: dana }, target: dana },
          }
        : ok;
    });
    const p = await show({ onJoin });
    await typeCode('K7M4QX');
    const confirm = screen.getByTestId('in-room-question-confirm');
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    await wait(500);
    expect(screen.queryByTestId('in-room-question')).toBeNull();
    expect(onJoin.mock.calls.map(([, opts]) => opts)).toEqual([{}, { leaveRoom: true }]);
    expect(questionUp).toEqual([false, false]);
    expect(p.onEntered).toHaveBeenCalledTimes(1);
  });

  it("codeKeypad 'system': no keypad; the phone's keyboard types (look-alikes read, a refused character named)", async () => {
    const p = await show({ settings: { ...ROOMS_UI, codeKeypad: 'system' } });
    expect(screen.queryByTestId('code-keypad')).toBeNull();
    const field = screen.getByTestId('room-code-field');
    expect(field).toHaveProp('autoCapitalize', 'characters');
    expect(field).toHaveProp('autoCorrect', false);
    await fireEvent.changeText(field, 'k7');
    await fireEvent.changeText(field, 'K7O');
    expect(message()).toHaveTextContent(
      `בקוד אין ${LRI}0${PDI}, ${LRI}O${PDI}, ${LRI}1${PDI}, ${LRI}I${PDI}, ${LRI}L${PDI}`,
    );
    expect(boxText(2)).toBe('');
    await fireEvent.changeText(field, 'K7m4qs');
    await wait(0);
    expect(p.onJoin).toHaveBeenCalledWith('K7M4Q5', {});
  });
});

describe('M8 "חדרים שהייתי בהם"', () => {
  beforeEach(async () => {
    env = await setUp('he');
  });

  const list = (rooms: VisitedRoom[]) =>
    jest.fn(async (): Promise<RoomsResult<VisitedRoom[]>> => ({ ok: true, value: rooms }));

  it('empty: nothing at all (not even the title); the hint under the boxes instead', async () => {
    await show();
    expect(screen.queryByText('חדרים שהייתי בהם')).toBeNull();
    expect(screen.getByText('בקוד יש אותיות וספרות · אחרי התו השישי נכנסים לבד')).toBeOnTheScreen();
  });

  it('loading: two skeleton rows inside the block; an error: "לא הצלחנו לטעון." and "נסה שוב"; typing works', async () => {
    let fail!: () => void;
    const loadVisited = jest
      .fn<Promise<RoomsResult<VisitedRoom[]>>, []>()
      .mockImplementationOnce(
        () => new Promise((resolve) => (fail = () => resolve({ ok: false, problem: { code: 'network' } }))),
      )
      .mockResolvedValueOnce({ ok: true, value: [room('a', 'open')] });
    const p = await show({ loadVisited });
    expect(screen.getByTestId('visited-loading')).toBeOnTheScreen();
    await act(async () => fail());
    expect(screen.getByText('לא הצלחנו לטעון.')).toBeOnTheScreen();
    await typeCode('K7');
    expect(boxText(1)).toBe('7');
    await fireEvent.press(screen.getByTestId('visited-retry'));
    await wait(0);
    expect(screen.getByTestId('visited-row-a')).toBeOnTheScreen();
    void p;
  });

  it('rows: a word and a mark for each state, "2/4" isolated, "כנס" only where a tap enters', async () => {
    await show({
      loadVisited: list([room('a', 'open'), room('b', 'playing', 'Lior'), room('c', 'full', 'Nina')]),
    });
    expect(screen.getByText('חדרים שהייתי בהם')).toBeOnTheScreen();
    const a = within(screen.getByTestId('visited-row-a'));
    expect(a.getByText('פתוח')).toBeOnTheScreen();
    expect(a.getByText(`· ${LRI}2/4${PDI}`)).toBeOnTheScreen();
    expect(a.getByText('כנס', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(within(screen.getByTestId('visited-row-b')).getByText('במשחק')).toBeOnTheScreen();
    const c = within(screen.getByTestId('visited-row-c'));
    expect(c.getByText('מלא')).toBeOnTheScreen();
    expect(c.queryByText('כנס', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId('visited-row-a-tap')).toHaveProp(
      'accessibilityLabel',
      expect.stringMatching(/^החדר של .*Dana.*, פתוח, ⁦2⁩ מתוך ⁦4⁩$/),
    );
  });

  it('three rows at most, and "הצג הכל (5)" opens all of them in a sheet', async () => {
    const rooms = ['a', 'b', 'c', 'd', 'e'].map((id) => room(id, id === 'e' ? 'closed' : 'open'));
    await show({ loadVisited: list(rooms) });
    expect(screen.queryByTestId('visited-row-d')).toBeNull();
    await fireEvent.press(screen.getByText(`הצג הכל (${LRI}5${PDI})`));
    await wait(500);
    const sheet = within(screen.getByTestId('visited-sheet'));
    expect(sheet.getByText('חדרים שהייתי בהם')).toBeOnTheScreen();
    expect(sheet.getByTestId('visited-row-e')).toBeOnTheScreen();
    expect(within(sheet.getByTestId('visited-row-e')).getByText('סגור')).toBeOnTheScreen();
  });

  it('a tap on an open row enters (no code typed); on a full or a closed one: a Toast, no entry', async () => {
    const p = await show({ loadVisited: list([room('a', 'open'), room('b', 'full'), room('c', 'closed')]) });
    await fireEvent.press(screen.getByTestId('visited-row-b-tap'));
    await fireEvent.press(screen.getByTestId('visited-row-c-tap'));
    expect(jest.mocked(p.toast).mock.calls).toEqual([['החדר מלא כרגע.'], ['החדר הזה לא פתוח כרגע.']]);
    expect(p.onJoinVisited).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('visited-row-a-tap'));
    await wait(0);
    expect(p.onJoinVisited).toHaveBeenCalledWith('a', {});
    expect(p.onEntered).toHaveBeenCalled();
  });

  it('a row that closed since the list was read: the usual words, and the list again', async () => {
    const loadVisited = list([room('a', 'open')]);
    const onJoinVisited = jest.fn(async (): Promise<RoomsResult<RoomTicket>> => ({
      ok: false,
      problem: { code: 'notOpen' },
    }));
    await show({ loadVisited, onJoinVisited });
    await fireEvent.press(screen.getByTestId('visited-row-a-tap'));
    await wait(0);
    expect(message()).toHaveTextContent('החדר הזה לא פתוח כרגע. נסה שוב כשבעל החדר בפנים.');
    expect(loadVisited).toHaveBeenCalledTimes(2);
  });

  it('"הסר מהרשימה" from the three dots: gone at once, the server told, "החדר הוסר מהרשימה"', async () => {
    const p = await show({ loadVisited: list([room('a', 'open'), room('b', 'closed', 'Avi')]) });
    await fireEvent.press(screen.getByTestId('visited-row-b-more'));
    await wait(500);
    expect(screen.getByText('אחר כך חוזרים רק עם הקוד או הקישור')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('visited-menu-remove'));
    await wait(500);
    expect(p.removeVisited).toHaveBeenCalledWith('b');
    expect(screen.queryByTestId('visited-row-b')).toBeNull();
    expect(p.toast).toHaveBeenCalledWith('החדר הוסר מהרשימה');
  });

  it('a screen reader removes with the row’s own action', async () => {
    const p = await show({ loadVisited: list([room('a', 'open')]) });
    const tap = screen.getByTestId('visited-row-a-tap');
    expect(tap.props.accessibilityActions).toEqual([{ name: 'remove', label: 'הסר מהרשימה' }]);
    await act(async () => tap.props.onAccessibilityAction({ nativeEvent: { actionName: 'remove' } }));
    expect(p.removeVisited).toHaveBeenCalledWith('a');
  });

  /** A finger across a row: PanResponder's own handlers, fed the touch history React Native gives them. */
  const swipe = async (id: string, dx: number) => {
    const face = screen.getByTestId(`visited-row-${id}-face`);
    const at = (x: number, prev: number, time: number) => ({
      nativeEvent: {},
      touchHistory: {
        numberActiveTouches: 1,
        indexOfSingleActiveTouch: 0,
        mostRecentTimeStamp: time,
        touchBank: [
          {
            touchActive: true,
            startPageX: 0,
            startPageY: 0,
            startTimeStamp: 0,
            currentPageX: x,
            currentPageY: 0,
            currentTimeStamp: time,
            previousPageX: prev,
            previousPageY: 0,
            previousTimeStamp: time - 1,
          },
        ],
      },
    });
    await act(async () => {
      face.props.onResponderMove(at(dx, 0, 10));
      face.props.onResponderRelease(at(dx, dx, 11));
    });
  };

  it.each([
    ['he', true],
    ['en', false],
  ] as const)(
    'a swipe toward the end side shows "הסר" at the start (%s); a press removes the row',
    async (lang, rtl) => {
      if (lang !== 'he') {
        await env.restore();
        env = await setUp(lang);
      }
      const direction = jest.replaceProperty(I18nManager, 'isRTL', rtl);
      try {
        const p = await show({ loadVisited: list([room('a', 'open'), room('b', 'open', 'Avi')]) });
        const reveal = ROOMS_UI.visitedSwipeReveal;
        // The wrong way: nothing shows.
        await swipe('a', rtl ? reveal : -reveal);
        expect(screen.queryByTestId('visited-row-a-swiped-remove')).toBeNull();
        // Toward the end side (left in Hebrew, right in English): the row moves, the remove button behind it.
        await swipe('a', rtl ? -reveal : reveal);
        expect(styleOf(screen.getByTestId('visited-row-a-face')).transform).toEqual([
          { translateX: rtl ? -reveal : reveal },
        ]);
        expect(screen.getByTestId('visited-row-a-swiped-remove')).toHaveTextContent(
          lang === 'he' ? 'הסר' : 'Remove',
        );
        await fireEvent.press(screen.getByTestId('visited-row-a-swiped-remove'));
        await wait(500);
        expect(p.removeVisited).toHaveBeenCalledWith('a');
        expect(screen.queryByTestId('visited-row-a')).toBeNull();
        expect(screen.getByTestId('visited-row-b')).toBeOnTheScreen();
      } finally {
        direction.restore();
      }
    },
  );

  it('as many rows as the room under the keypad holds: the block gives way, the keypad stays (360 × 780)', async () => {
    await show({ loadVisited: list(['a', 'b', 'c'].map((id) => room(id, 'open'))) });
    const block = screen.getByTestId('visited');
    // It takes what is left under the boxes and the keypad, and can shrink to nothing (never pushes them).
    expect(styleOf(block)).toMatchObject({ flex: 1, minHeight: 0, overflow: 'hidden' });
    const { visitedTitleHeight: title, visitedRowHeight: row } = ROOMS_UI;
    const layout = (height: number) =>
      act(async () => {
        fireEvent(block, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } });
      });
    await layout(title + row * 1.5);
    expect(screen.getByTestId('visited-row-a')).toBeOnTheScreen();
    expect(screen.queryByTestId('visited-row-b')).toBeNull();
    expect(screen.getByText(`הצג הכל (${LRI}3${PDI})`)).toBeOnTheScreen();
    await layout(title + row * 3);
    expect(screen.getByTestId('visited-row-c')).toBeOnTheScreen();
    expect(screen.queryByText(`הצג הכל (${LRI}3${PDI})`)).toBeNull();
  });

  it('read again every listRefreshMs while the screen is active; not when it is not', async () => {
    const loadVisited = list([]);
    const p = props({ loadVisited });
    const view = await render(<JoinCodeScreen {...p} />);
    await wait(ROOMS_UI.listRefreshMs * 2);
    expect(loadVisited).toHaveBeenCalledTimes(3);
    await view.rerender(<JoinCodeScreen {...p} active={false} />);
    await wait(ROOMS_UI.listRefreshMs * 3);
    expect(loadVisited).toHaveBeenCalledTimes(3);
  });

  it('M13 Arabic: a row\'s "⁦2/4⁩" isolated, joined the Arabic way; the code boxes read "⁦3⁩ … ⁦6⁩" isolated', async () => {
    await env.restore();
    env = await setUp('he');
    await i18n.changeLanguage('ar');
    await show({ loadVisited: list([room('a', 'open')]) });
    const a = within(screen.getByTestId('visited-row-a'));
    expect(a.getByText(`· ${LRI}2/4${PDI}`)).toBeOnTheScreen();
    expect(screen.getByTestId('visited-row-a-tap').props.accessibilityLabel).toContain(`${LRI}2${PDI}`);
    const box = screen.getByTestId('room-code-2').props.accessibilityLabel as string;
    expect(box).toContain(`${LRI}3${PDI}`);
    expect(box).toContain(`${LRI}6${PDI}`);
    // The empty box's word follows the Arabic comma, not a Latin one.
    expect(box).toContain('، ');
    expect(box).not.toContain(', ');
  });

  it('English: the same screen in English', async () => {
    await env.restore();
    env = await setUp('en');
    await show({ loadVisited: list([room('a', 'open')]) });
    expect(screen.getByText('Rooms I’ve been in'.replace('’', "'"))).toBeOnTheScreen();
    expect(screen.getByText('Join with a code')).toBeOnTheScreen();
  });
});
