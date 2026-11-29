import type { AdminRoomActionResult, AdminRooms } from '@sudoku-fight/protocol';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import type { Lang } from '../strings';
import { overviewFixture, roomsFixture, USER_A } from '../testing/fixtures';
import { fakeServer, renderSite, SIGNED_IN } from '../testing/server';

/**
 * [S30] The rooms page (A1; rooms spec §16.8): the live sessions (no codes), their counts and the budget, the
 * games in rooms and the rooms opened per day; the overview's card of open rooms; the games list's "with friends"
 * filter.
 */

function setup({
  hash = '#/rooms',
  lang = 'en',
  body = roomsFixture(),
}: { hash?: string; lang?: Lang; body?: AdminRooms } = {}) {
  const server = fakeServer({
    'GET /session': SIGNED_IN,
    'GET /rooms': { body },
    'GET /overview': { body: overviewFixture() },
  });
  renderSite(server, { hash, lang });
  return server;
}

const table = () => screen.getByRole('table', { name: 'Open now' });

describe('rooms', () => {
  it('asks for the period in the address, and sums up the open rooms and the budget', async () => {
    const server = setup({ hash: '#/rooms?days=7' });
    await screen.findByRole('table', { name: 'Open now' });
    expect(server.gets('/rooms')).toEqual(['/admin/api/rooms?days=7']);
    expect(screen.getByRole('heading', { level: 1, name: 'Rooms' })).toBeTruthy();
    expect(screen.getByText('Open rooms: 2 (1 waiting, 1 playing) · 5 players in rooms')).toBeTruthy();
    expect(
      screen.getByText('Room connections: 10 of 400 (each player in a room counts as two) · rooms made: 9'),
    ).toBeTruthy();
  });

  it('lists each session: opened, state, visibility, seats of 4 (away), the owner (a link), games, notes, gate, language, how long open, its id', async () => {
    setup();
    await screen.findByRole('table', { name: 'Open now' });
    const headers = within(table())
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(headers).toEqual([
      'Opened',
      'Room state',
      'Visibility',
      'Players',
      'Owner',
      'Games',
      'Notes',
      'Gate',
      'Language',
      'Open for',
      'Room id',
      'Actions',
    ]);
    const rows = within(table()).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    const cells = (row: HTMLElement) => [...row.querySelectorAll('td')].map((td) => td.textContent);
    const [waiting, playing] = rows as [HTMLElement, HTMLElement];
    expect(cells(waiting).slice(1, 9)).toEqual([
      'Waiting',
      'Private',
      '3 of 4 · 1 away',
      'Moshe',
      '2',
      'Locked',
      'None',
      '—',
    ]);
    expect(cells(waiting)[9]).toMatch(/^1:30:0\d$/);
    expect(cells(waiting)[10]).toBe('0f6c4bde-6a51-4c3f-9a51-6f3c7b2e1a01');
    expect(cells(playing).slice(1, 9)).toEqual([
      'Playing',
      'Private',
      '2 of 4',
      'Dana',
      '1',
      'Closes at the end of the game',
      'None',
      '—',
    ]);
    expect(within(waiting).getByRole('link', { name: 'Moshe' }).getAttribute('href')).toBe(
      `#/users/${USER_A}`,
    );
  });

  it('never shows a code, and says so', async () => {
    setup();
    await screen.findByRole('table', { name: 'Open now' });
    expect(screen.getByText(/No codes: you see the room, not the key into it\./)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\b[2-9C-X]{3} ?[2-9C-X]{3}\b/);
  });

  it('draws the games in rooms and the rooms opened per day over the period', async () => {
    setup();
    await screen.findByRole('table', { name: 'Open now' });
    const [games, sessions] = screen.getAllByRole('figure') as [HTMLElement, HTMLElement];
    expect(games.querySelector('.chart-title')?.textContent).toBe('Games in rooms');
    expect(within(games).getByText('5 in all')).toBeTruthy();
    expect(sessions.querySelector('.chart-title')?.textContent).toBe('Rooms opened');
    expect(within(sessions).getByText('5 in all')).toBeTruthy();
  });

  it('no open room: says so, and still draws the history', async () => {
    setup({
      body: {
        ...roomsFixture(),
        counts: { open: 0, waiting: 0, playing: 0, members: 0, rooms: 9 },
        sessions: [],
      },
    });
    expect(await screen.findByText('No room is open right now.')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Open now' })).toBeNull();
    expect(screen.getByText('Open rooms: 0 (0 waiting, 0 playing) · 0 players in rooms')).toBeTruthy();
    expect(screen.getAllByRole('figure')).toHaveLength(2);
  });

  it('in Hebrew', async () => {
    setup({ lang: 'he' });
    await screen.findByRole('table', { name: 'פתוחים עכשיו' });
    expect(screen.getByRole('heading', { level: 1, name: 'חדרים' })).toBeTruthy();
    expect(screen.getByText('חדרים פתוחים: 2 (1 ממתינים, 1 במשחק) · 5 שחקנים בחדרים')).toBeTruthy();
    expect(screen.getByText('נעול')).toBeTruthy();
    expect(screen.getByText('ממתינים')).toBeTruthy();
    expect(document.title).toBe('חדרים · ניהול סודוקו פייט');
  });

  it('changing the period asks again', async () => {
    const server = setup();
    await screen.findByRole('table', { name: 'Open now' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Period' }), { target: { value: '90' } });
    await waitFor(() => expect(server.gets('/rooms')).toContain('/admin/api/rooms?days=90'));
  });
});

describe('the overview’s card of open rooms', () => {
  it('shows the open rooms, with a link to the page', async () => {
    const server = setup({ hash: '#/overview' });
    const link = await screen.findByRole('link', { name: 'Open rooms' });
    expect(link.getAttribute('href')).toBe('#/rooms');
    const card = link.closest('.stat') as HTMLElement;
    expect(card.querySelector('.stat-value')?.textContent).toBe('2');
    expect(card.querySelector('.stat-hint')?.textContent).toBe('1 waiting · 1 playing');
    expect(server.gets('/rooms')).toEqual(['/admin/api/rooms?days=30']);
  });

  it('is left out when the server can’t say (an older server: 404)', async () => {
    const server = fakeServer({ 'GET /session': SIGNED_IN, 'GET /overview': { body: overviewFixture() } });
    renderSite(server, { hash: '#/overview' });
    await screen.findByText('Active today');
    await waitFor(() => expect(server.gets('/rooms')).toHaveLength(1));
    expect(screen.queryByRole('link', { name: 'Open rooms' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the games list', () => {
  it('filters the games with friends', async () => {
    const server = fakeServer({
      'GET /session': SIGNED_IN,
      'GET /games': { body: { items: [], page: 1, pageSize: 50, total: 0 } },
    });
    renderSite(server, { hash: '#/games?mode=friends' });
    const select = await screen.findByRole('combobox', { name: 'Mode' });
    expect((select as HTMLSelectElement).value).toBe('friends');
    expect(within(select).getByRole('option', { name: 'With friends' })).toBeTruthy();
    await waitFor(() =>
      expect(server.gets('/games')).toEqual(['/admin/api/games?mode=friends&page=1&pageSize=50']),
    );
  });
});

describe('rooms: "Close the room" (A2; rooms spec §16.8)', () => {
  const WAITING = '0f6c4bde-6a51-4c3f-9a51-6f3c7b2e1a01';
  const result = (o: Partial<AdminRoomActionResult> = {}): AdminRoomActionResult => ({
    live: null,
    visibility: 'private',
    audit: null,
    ...o,
  });

  it('a live room has the button (not one that already closes at the end of its game); asked first, then closed', async () => {
    const server = setup();
    await screen.findByRole('table', { name: 'Open now' });
    const [waiting, playing] = within(table()).getAllByRole('row').slice(1) as [HTMLElement, HTMLElement];
    expect(within(playing).queryByRole('button')).toBeNull();
    server.on(`POST /rooms/${WAITING}/close`, () => ({ body: result() }));
    fireEvent.click(within(waiting).getByRole('button', { name: 'Close the room (Moshe)' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain("Close Moshe's room?");
    expect(dialog.textContent).toContain('Everyone inside leaves; a game that is running ends first.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close the room' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe("Moshe's room is closed."));
    expect(server.requests.filter((r) => r.method === 'POST').map((r) => [r.path, r.body])).toEqual([
      [`/rooms/${WAITING}/close`, {}],
    ]);
    // Reloaded.
    await waitFor(() => expect(server.gets('/rooms')).toHaveLength(2));
  });

  it('a game running: "closes at the end of its game"', async () => {
    const server = setup();
    await screen.findByRole('table', { name: 'Open now' });
    const live = roomsFixture().sessions[0]!;
    server.on(`POST /rooms/${WAITING}/close`, () => ({
      body: result({ live: { ...live, phase: 'playing', closing: true } }),
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Close the room (Moshe)' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close the room' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe("Moshe's room closes at the end of its game."),
    );
  });

  it('cancel sends nothing', async () => {
    const server = setup();
    await screen.findByRole('table', { name: 'Open now' });
    fireEvent.click(screen.getByRole('button', { name: 'Close the room (Moshe)' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.requests.filter((r) => r.method === 'POST')).toEqual([]);
  });

  it.each([
    ['googleRequired', 403],
    ['notFound', 404],
  ] as const)('a refusal (%s) is said in the dialog, with only "close"', async (error, status) => {
    const server = setup();
    await screen.findByRole('table', { name: 'Open now' });
    server.on(`POST /rooms/${WAITING}/close`, () => ({ status, body: { error } }));
    fireEvent.click(screen.getByRole('button', { name: 'Close the room (Moshe)' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close the room' }));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Close the room' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('in Hebrew', async () => {
    setup({ lang: 'he' });
    await screen.findByRole('table', { name: 'פתוחים עכשיו' });
    fireEvent.click(screen.getByRole('button', { name: 'סגור את החדר (Moshe)' }));
    expect(screen.getByRole('dialog').textContent).toContain('לסגור את החדר של Moshe?');
  });
});
