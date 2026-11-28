import { act, fireEvent, render, screen } from '@testing-library/react-native';

import i18n from '../../../i18n';
import { useSettings } from '../../../state/settings';
import { loadPracticeResults, type ResultsLoad } from '../resultsModel';
import { type ResultsRoom, ResultsScreen } from '../ResultsScreen';
import { type SavedDuel, wonDuel } from '../testing/duelGames';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../../services/feedback', () => ({ cue: jest.fn() }));
jest.mock('../../../components/ui/Confetti', () => ({ Confetti: () => null }));

/**
 * M10 (rooms spec 19.5, 9.6 [R17]): the results of a room's game. "חזרה לחדר" is the gold one and "משחק חדש" a
 * secondary beside "צפייה חוזרת"; the room closed: "החדר נסגר" over "לחדר שלי"; taken out at gameOver: "בעל החדר
 * הוציא אותך מהחדר." over the buttons of a guest who left. Any other game: as before.
 */

let game: SavedDuel;
const fromDisk = (g: SavedDuel) => (id: string) =>
  loadPracticeResults(id, { repo: async () => g.repo, session: () => null });

beforeEach(async () => {
  await i18n.changeLanguage('he');
  useSettings.setState({ reduceMotion: 'on' });
  game = await wonDuel();
});

async function show(room: ResultsRoom | null) {
  const onRoom = jest.fn();
  const onNewGame = jest.fn();
  const load: (id: string) => Promise<ResultsLoad> = fromDisk(game);
  await render(
    <ResultsScreen
      gameId={game.id}
      load={load}
      onNewGame={onNewGame}
      onHome={jest.fn()}
      room={room}
      onRoom={onRoom}
    />,
  );
  await act(async () => {
    await new Promise((r) => setImmediate(r));
  });
  return { onRoom, onNewGame };
}

describe('M10 the results of a room’s game', () => {
  it('"חזרה לחדר" the gold one; "משחק חדש" a secondary beside "צפייה חוזרת"', async () => {
    const { onRoom } = await show({ kind: 'backToRoom' });
    const back = await screen.findByTestId('results-back-to-room');
    expect(back).toHaveTextContent('חזרה לחדר');
    expect(screen.getByTestId('results-back-to-room-shadow')).toBeTruthy();
    expect(screen.queryByTestId('results-new-game-shadow')).toBeNull();
    expect(screen.getByTestId('results-new-game')).toHaveTextContent('משחק חדש');
    expect(screen.getByTestId('results-replay')).toBeTruthy();
    expect(screen.queryByTestId('results-room-line')).toBeNull();
    await act(async () => fireEvent.press(back));
    expect(onRoom).toHaveBeenCalled();
  });

  it('the room closed: "החדר נסגר", then "לחדר שלי" (gold); "משחק חדש" and the replay stay', async () => {
    const { onRoom } = await show({ kind: 'closed', kicked: false });
    expect(await screen.findByTestId('results-room-line')).toHaveTextContent('החדר נסגר');
    const mine = screen.getByTestId('results-my-room');
    expect(mine).toHaveTextContent('לחדר שלי');
    expect(screen.queryByTestId('results-back-to-room')).toBeNull();
    expect(screen.getByTestId('results-new-game')).toBeTruthy();
    expect(screen.getByTestId('results-replay')).toBeTruthy();
    await act(async () => fireEvent.press(mine));
    expect(onRoom).toHaveBeenCalled();
  });

  it('taken out at gameOver: "בעל החדר הוציא אותך מהחדר." in place of "חזרה לחדר"', async () => {
    await show({ kind: 'closed', kicked: true });
    expect(await screen.findByTestId('results-room-line')).toHaveTextContent('בעל החדר הוציא אותך מהחדר.');
    expect(screen.queryByTestId('results-back-to-room')).toBeNull();
    expect(screen.getByTestId('results-my-room')).toBeTruthy();
  });

  it('a guest who left the room: "לחדר שלי" with no line; "משחק חדש", the replay and home stay', async () => {
    const { onRoom } = await show({ kind: 'left' });
    const mine = await screen.findByTestId('results-my-room');
    expect(mine).toHaveTextContent('לחדר שלי');
    expect(screen.queryByTestId('results-room-line')).toBeNull();
    expect(screen.queryByTestId('results-back-to-room')).toBeNull();
    expect(screen.getByTestId('results-new-game')).toBeTruthy();
    expect(screen.getByTestId('results-replay')).toBeTruthy();
    await act(async () => fireEvent.press(mine));
    expect(onRoom).toHaveBeenCalled();
  });

  it('any other game: "משחק חדש" is the gold one, no room line', async () => {
    await show(null);
    expect(await screen.findByTestId('results-new-game-shadow')).toBeTruthy();
    expect(screen.queryByTestId('results-room')).toBeNull();
  });

  it('English: "Back to the room"', async () => {
    await i18n.changeLanguage('en');
    await show({ kind: 'backToRoom' });
    expect(await screen.findByTestId('results-back-to-room')).toHaveTextContent('Back to the room');
  });
});
