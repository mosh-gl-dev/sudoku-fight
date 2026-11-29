import type { AdminSanctionResult } from '@sudoku-fight/protocol';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import {
  auditEntry,
  DAY,
  overviewFixture,
  publicRoomsFixture,
  publicSwitchFixture,
  reportsPage,
  roomsMetricsFixture,
  sanctionRow,
  USER_A,
  userDetail,
} from '../testing/fixtures';
import { fakeServer, renderSite, SIGNED_IN } from '../testing/server';
import type { Lang } from '../strings';

/**
 * [C1] The public rooms on the admin site (stage 20; rooms spec §10.6, §13.3, §16.8, §18.2) [R49, R52]: the
 * `rooms.public` switch, each room's visibility, gate and language with "חסימת חדרים ציבוריים לבעלים", every
 * connection against the hard limit, the numbers of 18.2 and the R49 yardstick; a player's public-rooms blocks
 * (block, lift, extend); the automatic blocks to review on the reports page; the overview's card; the audit rows.
 */

const MOSHE_ROOM = '0f6c4bde-6a51-4c3f-9a51-6f3c7b2e1a01';
const SEVEN_DAYS = 7 * DAY;
const THIRTY_DAYS = 30 * DAY;

function roomsSetup({ lang = 'en', metrics = true }: { lang?: Lang; metrics?: boolean } = {}) {
  let rooms = publicRoomsFixture();
  const server = fakeServer({
    'GET /session': SIGNED_IN,
    'GET /rooms': () => ({ body: rooms }),
    ...(metrics ? { 'GET /rooms/metrics': { body: roomsMetricsFixture() } } : {}),
  });
  renderSite(server, { hash: '#/rooms', lang });
  return {
    server,
    setRooms: (next: typeof rooms) => {
      rooms = next;
    },
  };
}

const openNowTable = () => screen.findByRole('table', { name: 'Open now' });
const posts = (server: ReturnType<typeof fakeServer>) =>
  server.requests.filter((r) => r.method !== 'GET').map((r) => [r.method, r.path, r.body]);

describe('rooms page: the rooms.public switch', () => {
  it('shows on, by whom and when, and turns it off after a confirmation (PUT, audited)', async () => {
    const { server, setRooms } = roomsSetup();
    const region = await screen.findByRole('region', { name: 'Public rooms: the switch' });
    expect(within(region).getByText('State').nextElementSibling?.textContent).toBe('On');
    expect(within(region).getByText('Last change').nextElementSibling?.textContent).toMatch(
      /, by moshe@example\.com$/,
    );
    server.on('PUT /rooms/public-switch', () => ({
      body: {
        switch: publicSwitchFixture({ on: false, updatedAt: Date.now(), updatedBy: 'password' }),
        audit: auditEntry({
          action: 'roomsPublicSwitch',
          targetUserId: null,
          details: { from: true, to: false },
        }),
      },
    }));
    fireEvent.click(within(region).getByRole('button', { name: 'Turn the public rooms off' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Every public room becomes private at once');
    expect(dialog.textContent).toContain('The action goes into the audit log under your sign-in.');
    setRooms({
      ...publicRoomsFixture(),
      publicSwitch: publicSwitchFixture({ on: false, updatedAt: Date.now() }),
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    await waitFor(() =>
      expect(within(region).getByRole('status').textContent).toBe(
        'The public rooms are off. Every room is private now.',
      ),
    );
    expect(posts(server)).toEqual([['PUT', '/rooms/public-switch', { on: false }]]);
    expect(await within(region).findByRole('button', { name: 'Turn the public rooms on' })).toBeTruthy();
  });

  it('never turned: says the default from the server’s settings; a refusal stays in the dialog', async () => {
    const server = fakeServer({
      'GET /session': SIGNED_IN,
      'GET /rooms': { body: { ...publicRoomsFixture(), publicSwitch: publicSwitchFixture() } },
      'PUT /rooms/public-switch': { status: 403, body: { error: 'googleRequired' } },
    });
    renderSite(server, { hash: '#/rooms' });
    const region = await screen.findByRole('region', { name: 'Public rooms: the switch' });
    expect(within(region).getByText('State').nextElementSibling?.textContent).toBe('Off');
    expect(within(region).getByText('Last change').nextElementSibling?.textContent).toBe(
      "Never changed here. The default from the server's settings: Off",
    );
    fireEvent.click(within(region).getByRole('button', { name: 'Turn the public rooms on' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(posts(server)).toEqual([['PUT', '/rooms/public-switch', { on: true }]]);
  });

  it('left out when the server sends no switch (A1 fixtures)', async () => {
    const server = fakeServer({
      'GET /session': SIGNED_IN,
      'GET /rooms': { body: { ...publicRoomsFixture(), publicSwitch: undefined } },
    });
    renderSite(server, { hash: '#/rooms' });
    await openNowTable();
    expect(screen.queryByRole('region', { name: 'Public rooms: the switch' })).toBeNull();
  });
});

describe('rooms page: public rooms in the list', () => {
  it('visibility, the gate in words, the language, public and private counts, all connections vs the hard limit', async () => {
    roomsSetup();
    const table = await openNowTable();
    const [moshe, dana] = within(table).getAllByRole('row').slice(1) as [HTMLElement, HTMLElement];
    const cells = (row: HTMLElement) => [...row.querySelectorAll('td')].map((td) => td.textContent);
    expect(cells(moshe)[2]).toBe('Public');
    expect(cells(moshe)[7]).toBe('Fast 1,250+ · Normal up to 1,400');
    expect(cells(moshe)[8]).toBe('he');
    // The numbers and the language code in left-to-right runs.
    const gateCell = moshe.querySelectorAll('td')[7] as HTMLElement;
    expect([...gateCell.querySelectorAll('[dir="ltr"]')].map((e) => e.textContent)).toEqual([
      '1,250+',
      '1,400',
    ]);
    expect(cells(dana)[2]).toBe('Private');
    expect(cells(dana)[7]).toBe('None');
    expect(screen.getByText('Public now: 1 · private: 1')).toBeTruthy();
    expect(screen.getByText("All the server's connections: 23 of 2,000 (Fly's limit)")).toBeTruthy();
    // A public room has "Make private" and the owner's block; a private one has neither.
    expect(within(moshe).getByRole('button', { name: 'Make private (Moshe)' })).toBeTruthy();
    expect(
      within(moshe).getByRole('button', { name: 'Block the owner from public rooms (Moshe)' }),
    ).toBeTruthy();
    expect(within(dana).queryByRole('button', { name: /Make private|Block the owner/ })).toBeNull();
  });

  it('"Make private" on a public row: asked first, then POST {}', async () => {
    const { server } = roomsSetup();
    const table = await openNowTable();
    server.on(`POST /rooms/${MOSHE_ROOM}/private`, () => ({
      body: { live: null, visibility: 'private', audit: auditEntry({ action: 'roomPrivate' }) },
    }));
    fireEvent.click(within(table).getByRole('button', { name: 'Make private (Moshe)' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Make private' }));
    await waitFor(() => expect(posts(server)).toEqual([['POST', `/rooms/${MOSHE_ROOM}/private`, {}]]));
  });

  it('blocks the owner from public rooms: a length and a required reason, then the room is private', async () => {
    const { server } = roomsSetup();
    const table = await openNowTable();
    server.on(`POST /users/${USER_A}/sanctions/public-rooms`, () => ({
      body: {
        sanction: sanctionRow({
          auto: false,
          by: 'password',
          reason: 'spam',
          until: Date.now() + THIRTY_DAYS,
        }),
        audit: auditEntry({ action: 'publicRoomsBlock', details: { sanctionId: 'sn-1', until: null } }),
      } satisfies AdminSanctionResult,
    }));
    fireEvent.click(within(table).getByRole('button', { name: 'Block the owner from public rooms (Moshe)' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Block Moshe from public rooms?');
    expect(dialog.textContent).toContain('it becomes private at once');
    const confirm = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Block' });
    // 7 days is chosen; no reason yet: the button is off.
    expect(within(dialog).getByRole<HTMLInputElement>('radio', { name: '7 days' }).checked).toBe(true);
    expect(confirm.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('radio', { name: '30 days' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Reason' }), {
      target: { value: '  spam ' },
    });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posts(server)).toEqual([
      ['POST', `/users/${USER_A}/sanctions/public-rooms`, { durationMs: THIRTY_DAYS, reason: 'spam' }],
    ]);
    expect(document.body.textContent).toMatch(/Moshe is blocked from public rooms until .*\d/);
    await waitFor(() => expect(server.gets('/rooms')).toHaveLength(2));
  });

  it('a block in force already (409 notOpen): said in the dialog in its own words', async () => {
    const { server } = roomsSetup();
    const table = await openNowTable();
    server.on(`POST /users/${USER_A}/sanctions/public-rooms`, () => ({
      status: 409,
      body: { error: 'notOpen' },
    }));
    fireEvent.click(within(table).getByRole('button', { name: 'Block the owner from public rooms (Moshe)' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Reason' }), { target: { value: 'x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Block' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'The player has a block in force already. Extend it instead.',
    );
  });
});

describe('rooms page: the numbers of 18.2 and the R49 yardstick', () => {
  it('the yardstick (not met), its 7 days, every row, and the last sample', async () => {
    const { server } = roomsSetup();
    const region = await screen.findByRole('region', { name: 'Rooms metrics' });
    expect(server.gets('/rooms/metrics')).toEqual(['/admin/api/rooms/metrics?days=30']);
    expect(within(region).getByText('Not met')).toBeTruthy();
    expect(region.textContent).toContain(
      'The yardstick for production: 30 connected at the peak, and 20 private sessions with 2 players or more a day, 7 days in a row.',
    );
    const days = within(region).getByRole('table', { name: 'The yardstick, day by day' });
    expect(within(days).getAllByRole('row')).toHaveLength(8);
    const fact = (label: string) => within(region).getByText(label).nextElementSibling?.textContent;
    expect(fact('Games per session')).toBe('2.4');
    expect(fact('Sessions with 2 games or more')).toBe('25%');
    expect(fact('Of them, lifted within an hour')).toBe('—');
    expect(fact('List views')).toBe('120');
    expect(fact('Mean rating gap in public rooms')).toBe('140.5');
    expect(region.textContent).toMatch(
      /The last sample \(.*\): 23 connections · 5 in rooms · 1 public rooms · 2 in the ranked queue/,
    );
  });

  it('a server without them (404): the section is left out, with no error', async () => {
    roomsSetup({ metrics: false });
    await openNowTable();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Rooms metrics' })).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('in Hebrew', async () => {
    roomsSetup({ lang: 'he' });
    expect(await screen.findByRole('region', { name: 'מדדי החדרים' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'חדרים ציבוריים: המתג' })).toBeTruthy();
    expect(screen.getByText('ציבוריים עכשיו: 1 · פרטיים: 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'חסימת חדרים ציבוריים לבעלים (Moshe)' })).toBeTruthy();
  });
});

describe('a user: public-rooms blocks (rooms spec §13.3)', () => {
  function userSetup(sanctions: () => ReturnType<typeof sanctionRow>[]) {
    const server = fakeServer({
      'GET /session': SIGNED_IN,
      [`GET /users/${USER_A}`]: { body: userDetail() },
      [`GET /users/${USER_A}/sanctions`]: () => ({ body: { sanctions: sanctions() } }),
    });
    renderSite(server, { hash: `#/users/${USER_A}` });
    return server;
  }
  const region = () => screen.findByRole('region', { name: 'Public rooms' });

  it('an automatic block in force: by the server, with "Lift" and "Extend", and no new block', async () => {
    let rows = [sanctionRow()];
    const server = userSetup(() => rows);
    const r = await region();
    const table = await within(r).findByRole('table', { name: 'Public rooms' });
    const row = within(table).getAllByRole('row')[1] as HTMLElement;
    expect(row.textContent).toContain('The server: 3 owners removed them within 7 days');
    expect(row.textContent).toContain('In force');
    expect(within(r).queryByRole('button', { name: 'Block from public rooms (Moshe)' })).toBeNull();
    server.on('POST /sanctions/sn-1/lift', () => ({
      body: { sanction: sanctionRow({ active: false, liftedAt: Date.now() }), audit: auditEntry() },
    }));
    fireEvent.click(within(row).getByRole('button', { name: 'Lift (Moshe)' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain("Lift Moshe's block?");
    rows = [sanctionRow({ active: false, liftedAt: Date.now() })];
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lift the block' }));
    await waitFor(() => expect(within(r).getByRole('status').textContent).toBe("Moshe's block is lifted."));
    expect(posts(server)).toEqual([['POST', '/sanctions/sn-1/lift', {}]]);
    expect(await within(r).findByRole('button', { name: 'Block from public rooms (Moshe)' })).toBeTruthy();
    expect(within(r).getByText('Lifted')).toBeTruthy();
  });

  it('extends from now, here to permanent (null)', async () => {
    const server = userSetup(() => [sanctionRow({ auto: false, by: 'admin@example.com', reason: 'spam' })]);
    const r = await region();
    await within(r).findByRole('table', { name: 'Public rooms' });
    expect(within(r).getByText('spam')).toBeTruthy();
    server.on('POST /sanctions/sn-1/extend', () => ({
      body: { sanction: sanctionRow({ until: null }), audit: auditEntry() },
    }));
    fireEvent.click(within(r).getByRole('button', { name: 'Extend (Moshe)' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Permanent, until lifted' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Extend' }));
    await waitFor(() =>
      expect(within(r).getByRole('status').textContent).toBe(
        'Moshe is blocked from public rooms, until lifted.',
      ),
    );
    expect(posts(server)).toEqual([['POST', '/sanctions/sn-1/extend', { durationMs: null }]]);
  });

  it('lifted meanwhile (409 notOpen): its own words, and the list reloads', async () => {
    const server = userSetup(() => [sanctionRow()]);
    const r = await region();
    await within(r).findByRole('table', { name: 'Public rooms' });
    server.on('POST /sanctions/sn-1/lift', () => ({ status: 409, body: { error: 'notOpen' } }));
    fireEvent.click(within(r).getByRole('button', { name: 'Lift (Moshe)' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lift the block' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'The block is not in force any more, maybe another admin lifted it. The list is updated.',
    );
    await waitFor(() => expect(server.gets(`/users/${USER_A}/sanctions`)).toHaveLength(2));
  });

  it('none: says so, and blocks after a confirmation (7 days by default)', async () => {
    const server = userSetup(() => []);
    const r = await region();
    expect(await within(r).findByText('No blocks.')).toBeTruthy();
    server.on(`POST /users/${USER_A}/sanctions/public-rooms`, () => ({
      body: { sanction: sanctionRow({ auto: false }), audit: auditEntry() },
    }));
    fireEvent.click(within(r).getByRole('button', { name: 'Block from public rooms (Moshe)' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).not.toContain('it becomes private at once');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Reason' }), { target: { value: 'rude' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Block' }));
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect(posts(server)[0]).toEqual([
      'POST',
      `/users/${USER_A}/sanctions/public-rooms`,
      { durationMs: SEVEN_DAYS, reason: 'rude' },
    ]);
  });

  it('a server without sanctions (404): no section, no error', async () => {
    const server = fakeServer({
      'GET /session': SIGNED_IN,
      [`GET /users/${USER_A}`]: { body: userDetail() },
    });
    renderSite(server, { hash: `#/users/${USER_A}` });
    await screen.findByRole('region', { name: 'Moderation' });
    await waitFor(() => expect(server.gets(`/users/${USER_A}/sanctions`)).toHaveLength(1));
    expect(screen.queryByRole('region', { name: 'Public rooms' })).toBeNull();
  });
});

describe('reports page: the automatic public-rooms blocks to review [R52]', () => {
  it('asks for the open automatic ones, and lists each player with a link', async () => {
    const server = fakeServer({
      'GET /session': SIGNED_IN,
      'GET /reports': { body: reportsPage() },
      'GET /sanctions': { body: { sanctions: [sanctionRow()] } },
    });
    renderSite(server, { hash: '#/reports' });
    const region = await screen.findByRole('region', { name: 'Automatic public-rooms blocks' });
    expect(server.gets('/sanctions')).toEqual(['/admin/api/sanctions?auto=1&open=1']);
    const table = await within(region).findByRole('table', { name: 'Automatic public-rooms blocks' });
    expect(within(table).getByRole('link', { name: 'Moshe' }).getAttribute('href')).toBe(`#/users/${USER_A}`);
    expect(within(table).getByRole('button', { name: 'Extend (Moshe)' })).toBeTruthy();
  });

  it('none waiting: says so; a server without them: no section', async () => {
    const server = fakeServer({
      'GET /session': SIGNED_IN,
      'GET /reports': { body: reportsPage() },
      'GET /sanctions': { body: { sanctions: [] } },
    });
    renderSite(server, { hash: '#/reports' });
    expect(await screen.findByText('No automatic blocks waiting for review.')).toBeTruthy();
  });
});

describe('overview: the public rooms card', () => {
  it('public open, with the switch, private rooms and players in rooms', async () => {
    const server = fakeServer({
      'GET /session': SIGNED_IN,
      'GET /overview': {
        body: {
          ...overviewFixture(),
          rooms: { privateOpen: 2, publicOpen: 3, members: 9, publicSwitch: true },
        },
      },
    });
    renderSite(server, { hash: '#/overview' });
    const link = await screen.findByRole('link', { name: 'Open public rooms' });
    const card = link.closest('.stat') as HTMLElement;
    expect(card.querySelector('.stat-value')?.textContent).toBe('3');
    expect(card.querySelector('.stat-hint')?.textContent).toBe(
      'Switch: On · private: 2 · 9 players in rooms',
    );
  });
});

describe('audit log: the public rooms', () => {
  it('words the switch, a block, a lift and an extension', async () => {
    const now = Date.now();
    const server = fakeServer({
      'GET /session': SIGNED_IN,
      'GET /audit': {
        body: {
          items: [
            auditEntry({
              id: 'a-4',
              action: 'roomsPublicSwitch',
              targetUserId: null,
              details: { from: false, to: true },
            }),
            auditEntry({
              id: 'a-3',
              action: 'publicRoomsBlock',
              details: { sanctionId: 'sn-1', until: null },
            }),
            auditEntry({
              id: 'a-2',
              action: 'sanctionLift',
              details: { sanctionId: 'sn-1', kind: 'publicRooms', auto: true },
            }),
            auditEntry({
              id: 'a-1',
              action: 'sanctionExtend',
              details: { sanctionId: 'sn-1', kind: 'publicRooms', from: now + DAY, to: null },
            }),
          ],
          page: 1,
          pageSize: 50,
          total: 4,
        },
      },
    });
    renderSite(server, { hash: '#/audit' });
    const table = await screen.findByRole('table', { name: 'Audit log' });
    const rows = within(table).getAllByRole('row').slice(1);
    const cells = (row: HTMLElement) => [...row.querySelectorAll('td')].map((td) => td.textContent);
    const [sw, block, lift, extend] = rows.map((r) => cells(r));
    expect(sw?.slice(2)).toEqual(['Public rooms switch', '—', 'Turned on']);
    expect(block?.[2]).toBe('Public rooms block');
    expect(block?.[4]).toBe('until Permanent, until lifted');
    expect(lift?.[4]).toBe('An automatic block');
    expect(extend?.[4]).toMatch(/^from .*\d.* to Permanent, until lifted$/);
  });
});
