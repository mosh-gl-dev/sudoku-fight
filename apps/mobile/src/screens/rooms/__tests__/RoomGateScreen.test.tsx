import type { MyRoom, RatingEntry, RoomPatchMineRequest, RoomsResult } from '@sudoku-fight/protocol';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { myRoomOf } from '../../../net/testing/fakeRooms';
import { type Setup, setUp, wait } from '../../game/connection/testing/setup';
import { myGateRating, RoomGateScreen, type RoomGateScreenProps } from '../RoomGateScreen';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../../services/feedback', () => ({ cue: jest.fn() }));

/**
 * M30 (rooms spec 8.2, 8.3 [R10, R11, R58]; stage 20, board "Rating gate", DEC-10): the gate screen. Three rows,
 * one open; four options; steppers with the minimum on the left and the maximum on the right in Hebrew too (the
 * row is left to right); league shortcuts; "קרוב אליי"; settled only; a range error turns "שמור" off; "שמור"
 * sends one PATCH; leaving with a change asks ("המשך לערוך" gold).
 */

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;

let env: Setup;
beforeEach(async () => {
  env = await setUp('he');
});
afterEach(() => env.restore());

const ok = <T,>(value: T): RoomsResult<T> => ({ ok: true, value });
const RATINGS: RatingEntry[] = [{ key: 'fast', rating: 1342, games: 30, provisional: false, peak: 1400 }];

function props(o: Partial<RoomGateScreenProps> = {}): RoomGateScreenProps {
  return {
    ownerName: 'Me',
    loadMine: jest.fn(async () => ok<MyRoom | null>(myRoomOf())),
    updateMine: jest.fn(async (patch: RoomPatchMineRequest) => ok({ ...myRoomOf(), ...patch } as MyRoom)),
    myRatings: RATINGS,
    onBack: jest.fn(),
    toast: jest.fn(),
    ...o,
  };
}

async function show(o: Partial<RoomGateScreenProps> = {}) {
  const p = props(o);
  await render(<RoomGateScreen {...p} />);
  await wait(0);
  return p;
}
// The steppers' buttons are one adjustable element for a screen reader, so they are hidden from it.
const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id, { includeHiddenElements: true }));
  await wait(0);
};

describe('M30 the gate screen', () => {
  it('three rows, "מהיר" open, every one "ללא הגבלה"; mine in each; "שמור" off with no change', async () => {
    await show();
    for (const type of ['fast', 'normal', 'hard']) {
      expect(screen.getByTestId(`room-gate-row-${type}-value`)).toHaveTextContent('ללא הגבלה');
    }
    expect(screen.getByTestId('room-gate-fast-option-none')).toHaveProp('accessibilityState', {
      checked: true,
    });
    expect(screen.queryByTestId('room-gate-normal-option-none')).toBeNull();
    expect(screen.getByText(`שלך ${iso('1342')}`)).toBeTruthy();
    expect(screen.getByTestId('room-gate-save')).toBeDisabled();
  });

  it('"טווח": the minimum left and the maximum right, in a left-to-right row, in Hebrew too [R58]', async () => {
    await show();
    await press('room-gate-fast-option-range');
    const row = screen.getByTestId('room-gate-fast-steppers');
    expect(StyleSheet.flatten(row.props.style)).toMatchObject({ direction: 'ltr', flexDirection: 'row' });
    const kids = row.props.children as { props: { which: string } }[];
    expect(kids.filter(Boolean).map((k) => k.props.which)).toEqual(['min', 'max']);
    expect(screen.getByTestId('room-gate-fast-min-value')).toHaveTextContent('1100');
    expect(screen.getByTestId('room-gate-fast-max-value')).toHaveTextContent('1400');
    expect(screen.getByTestId('room-gate-row-fast-value')).toHaveTextContent(iso('1100–1400'));
  });

  it('steps of 50; an upside-down range: the error, "שמור" off', async () => {
    await show({ loadMine: async () => ok(myRoomOf({ gate: { fast: { min: 1350, max: 1400 } } })) });
    await press('room-gate-fast-min-up');
    expect(screen.getByTestId('room-gate-fast-min-value')).toHaveTextContent('1400');
    expect(screen.queryByTestId('room-gate-fast-error')).toBeNull();
    await press('room-gate-fast-min-up');
    expect(screen.getByTestId('room-gate-fast-error')).toHaveTextContent('המינימום גבוה מהמקסימום.');
    expect(screen.getByTestId('room-gate-save')).toBeDisabled();
  });

  it('a league shortcut and "קרוב אליי"; "שמור" sends the gate and settled only once', async () => {
    const p = await show();
    await press('room-gate-fast-league-gold');
    expect(screen.getByTestId('room-gate-row-fast-value')).toHaveTextContent(iso('1250+'));
    await press('room-gate-row-normal-head');
    await press('room-gate-normal-near');
    expect(screen.getByTestId('room-gate-row-normal-value')).toHaveTextContent(iso('1050–1350'));
    await press('room-gate-settled');
    await press('room-gate-save');
    await wait(0);
    expect(p.updateMine).toHaveBeenCalledTimes(1);
    expect(p.updateMine).toHaveBeenCalledWith({
      gate: { fast: { min: 1250 }, normal: { min: 1050, max: 1350 } },
      settledOnly: true,
    });
    expect(p.toast).toHaveBeenCalledWith('השער נשמר', 'success');
    expect(p.onBack).toHaveBeenCalled();
  });

  it('back with a change asks first ("המשך לערוך" keeps me); without one it just goes', async () => {
    const p = await show();
    await press('room-gate-fast-option-min');
    await fireEvent.press(screen.getByTestId('back'));
    await wait(400);
    expect(screen.getByText('לצאת בלי לשמור?')).toBeTruthy();
    expect(p.onBack).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('צא בלי לשמור'));
    await wait(400);
    expect(p.onBack).toHaveBeenCalled();
  });

  it('my rating by the keys I have (option A: most games, then fewer players)', () => {
    expect(
      myGateRating(
        [
          { key: 'fast-2p', rating: 1300, games: 5, provisional: true, peak: 1300 },
          { key: 'fast-3p', rating: 1500, games: 9, provisional: true, peak: 1500 },
        ],
        'fast',
      ),
    ).toBe(1500);
    expect(myGateRating([], 'hard')).toBe(1200);
  });
});
