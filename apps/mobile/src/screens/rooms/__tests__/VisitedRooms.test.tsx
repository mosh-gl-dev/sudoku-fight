import type { VisitedRoom } from '@sudoku-fight/protocol';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { EXIT_CEILING_MS } from '../../../components/ui/afterExit';
import { tokens } from '../../../theme';
import { type Setup, setUp, wait } from '../../game/connection/testing/setup';
import { VisitedRooms, type VisitedRoomsProps } from '../VisitedRooms';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);

/**
 * "חדרים שהייתי בהם" in the Rooms tab (rooms spec 8.8, 10.4 [R64]; D202): a row tapped in "הצג הכל" that can't be
 * entered waits for that sheet to leave the screen, and only that once: never after "הצג הכל" opened again, never
 * lost when the 10 s refresh switches the block between the folded line and the rows. A gated row's requirement
 * is drawn at full strength; only the rest of the row dims.
 */

let env: Setup;
beforeEach(async () => {
  env = await setUp('he');
});
afterEach(() => {
  jest.useRealTimers();
  env.restore();
});

const LRI = '⁦';
const PDI = '⁩';
const dana = { name: 'Dana', avatarId: 'av00' as const, country: null };
const vrow = (id: string, state: VisitedRoom['state'], o: Partial<VisitedRoom> = {}): VisitedRoom => ({
  roomId: id,
  owner: dana,
  state,
  members: state === 'closed' ? null : 2,
  maxMembers: 4,
  via: 'code',
  lastVisitAt: 1,
  ...o,
});
const gate = { gameType: 'fast' as const, min: 1250, max: null, rating: 1180, more: 0 };

function block(rooms: VisitedRoom[], o: Partial<VisitedRoomsProps> = {}) {
  const p: VisitedRoomsProps = {
    state: { kind: 'rooms', rooms },
    onPick: jest.fn(),
    onRemove: jest.fn(),
    onRetry: jest.fn(),
    mode: 'tab',
    ...o,
  };
  return p;
}

const press = async (id: string) => {
  // The scrim is hidden from a screen reader (the sheet's close button is its way out), but takes a tap.
  await fireEvent.press(screen.getByTestId(id, { includeHiddenElements: true }));
  await wait(0);
};

/** The opacity a node is drawn at: its own and its ancestors' up to `top`. */
function opacityOf(node: { props: { style?: unknown }; parent: unknown }, top: string): number {
  let o = 1;
  let n: { props: { style?: unknown; testID?: string }; parent: unknown } | null = node;
  while (n !== null && n.props.testID !== top) {
    const s = StyleSheet.flatten(n.props.style as never) as { opacity?: number } | undefined;
    if (s?.opacity !== undefined) o *= s.opacity;
    n = n.parent as typeof n;
  }
  return o;
}

describe('D202 a pick from "הצג הכל"', () => {
  it('waits for the sheet to leave the screen, then picks the row once', async () => {
    const p = block([vrow('x', 'closed'), vrow('y', 'closed')]);
    await render(<VisitedRooms {...p} />);
    await press('visited-closed-line');
    await wait(400);
    await press('visited-row-x-tap');
    expect(p.onPick).not.toHaveBeenCalled();
    await wait(600);
    expect(p.onPick).toHaveBeenCalledTimes(1);
    expect(p.onPick).toHaveBeenCalledWith(expect.objectContaining({ roomId: 'x' }));
    await wait(EXIT_CEILING_MS * 2);
    expect(p.onPick).toHaveBeenCalledTimes(1);
  });

  it('"הצג הכל" opened again on the way out drops it: closing that sheet later picks nothing', async () => {
    const p = block([vrow('x', 'closed'), vrow('y', 'closed')]);
    await render(<VisitedRooms {...p} />);
    await press('visited-closed-line');
    await wait(400);
    await press('visited-row-x-tap');
    await wait(50);
    await press('visited-closed-line');
    await wait(400);
    expect(screen.getByTestId('visited-sheet')).toBeTruthy();
    await wait(EXIT_CEILING_MS * 2);
    await press('visited-sheet-scrim');
    await wait(EXIT_CEILING_MS * 2);
    expect(p.onPick).not.toHaveBeenCalled();
  });

  it('the 10 s refresh switching the folded line for rows on the way out: the pick still comes, once', async () => {
    const p = block([vrow('x', 'closed'), vrow('y', 'closed')]);
    const out = await render(<VisitedRooms {...p} />);
    await press('visited-closed-line');
    await wait(400);
    await press('visited-row-x-tap');
    await wait(50);
    // A room opened meanwhile: the block is rows now (the folded line is gone).
    await out.rerender(
      <VisitedRooms {...p} state={{ kind: 'rooms', rooms: [vrow('o', 'open'), vrow('x', 'closed')] }} />,
    );
    await wait(0);
    expect(screen.queryByTestId('visited-closed-line')).toBeNull();
    await wait(EXIT_CEILING_MS);
    expect(p.onPick).toHaveBeenCalledTimes(1);
    expect(p.onPick).toHaveBeenCalledWith(expect.objectContaining({ roomId: 'x' }));
    // Opening and closing "הצג הכל" again picks nothing more.
    await press('visited-all');
    await wait(400);
    await press('visited-sheet-scrim');
    await wait(EXIT_CEILING_MS * 2);
    expect(p.onPick).toHaveBeenCalledTimes(1);
  });
});

describe('D202 a gated row', () => {
  it('its requirement is at full strength; the title and the count dim', async () => {
    const p = block([vrow('g', 'gated', { via: 'list', gate })]);
    await render(<VisitedRooms {...p} />);
    const reason = screen.getByTestId('visited-row-g-reason');
    expect(reason).toHaveTextContent(`דרוש מהיר ${LRI}1250+${PDI}`);
    expect(opacityOf(reason, 'visited-row-g-tap')).toBe(1);
    expect(opacityOf(screen.getByText('החדר של ⁨Dana⁩'), 'visited-row-g-tap')).toBe(tokens.opacity.disabled);
    expect(opacityOf(screen.getByText(/2\/4/), 'visited-row-g-tap')).toBe(tokens.opacity.disabled);
  });

  it('a full row (no requirement) dims as a whole', async () => {
    const p = block([vrow('f', 'full')]);
    await render(<VisitedRooms {...p} />);
    expect(opacityOf(screen.getByText('החדר של ⁨Dana⁩'), 'visited-row-f-tap')).toBe(tokens.opacity.disabled);
  });
});
