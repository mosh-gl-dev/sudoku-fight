import type { AdminRoomDetail, AdminUserDetail } from '@sudoku-fight/protocol';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import { moderationResult, USER_A, userDetail, userRow } from '../testing/fixtures';
import { fakeServer, renderSite, SIGNED_IN } from '../testing/server';

/** The user page of USER_A; `user` answers GET /users/USER_A (it may change between calls). */
function setup(user: () => AdminUserDetail) {
  const server = fakeServer({
    'GET /session': SIGNED_IN,
    [`GET /users/${USER_A}`]: () => ({ body: user() }),
  });
  renderSite(server, { hash: `#/users/${USER_A}` });
  return server;
}

const section = () => screen.findByRole('region', { name: 'Moderation' });
const fact = (region: HTMLElement, label: string) => within(region).getByText(label).nextElementSibling;

describe('a user: moderation (spec §3.5)', () => {
  it('shows the state, open reports with the way to them, and suspends after a confirmation', async () => {
    let suspendedAt: number | null = null;
    const server = setup(() => ({ ...userDetail(), suspendedAt }));
    server.on(`POST /users/${USER_A}/suspend`, () => {
      suspendedAt = Date.now();
      return { body: moderationResult({ suspendedAt }, { action: 'suspend' }) };
    });

    const region = await section();
    expect(fact(region, 'Suspension')?.textContent).toBe('Not suspended');
    expect(fact(region, 'Display name')?.textContent).toBe("MosheThe player's own choice");
    const reports = fact(region, 'Open reports about them') as HTMLElement;
    expect(reports.textContent).toContain('3');
    expect(within(reports).getByRole('link', { name: 'Go to the reports' }).getAttribute('href')).toBe(
      '#/reports',
    );
    expect(within(reports).getByRole('link', { name: 'Go to the audit log' }).getAttribute('href')).toBe(
      '#/audit',
    );

    fireEvent.click(within(region).getByRole('button', { name: 'Suspend account (Moshe)' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend account' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe("Moshe's account is suspended."));
    expect(server.requests.filter((r) => r.method === 'POST').map((r) => [r.path, r.body])).toEqual([
      [`/users/${USER_A}/suspend`, {}],
    ]);

    // Reloaded: suspended since now, a badge by the name, and the button lifts it.
    expect(await within(region).findByRole('button', { name: 'Lift suspension (Moshe)' })).toBeTruthy();
    expect(fact(region, 'Suspension')?.textContent).toMatch(/^Suspended since .*\d/);
    const header = screen.getByRole('heading', { level: 1, name: 'Moshe' }).parentElement as HTMLElement;
    expect(within(header).getByText('Suspended')).toBeTruthy();
  });

  it('a name reset: the new temporary name at the top, and the player is waiting to choose one', async () => {
    let reset = false;
    const server = setup(() =>
      reset ? { ...userDetail(), displayName: 'שחקן48213', nameResetRequired: true } : userDetail(),
    );
    server.on(`POST /users/${USER_A}/reset-name`, () => {
      reset = true;
      return {
        body: moderationResult(
          { displayName: 'שחקן48213', nameResetRequired: true },
          { action: 'resetName', details: { fromName: 'Moshe', toName: 'שחקן48213' } },
        ),
      };
    });
    const region = await section();
    fireEvent.click(within(region).getByRole('button', { name: 'Reset name (Moshe)' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset name' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'שחקן48213' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe("Moshe's name is reset to שחקן48213.");
    expect(screen.getAllByText('Waiting for a new name').length).toBeGreaterThan(0);
    expect(fact(region, 'Display name')?.textContent).toBe(
      'שחקן48213Reset by an admin. The player will be asked to choose a new name.',
    );
  });

  it('a deleted account: no actions, and says why', async () => {
    setup(() => ({ ...userDetail(), deletedAt: Date.now() - 1000 }));
    const region = await section();
    expect(within(region).getByText('The account is deleted, so there are no actions for it.')).toBeTruthy();
    expect(within(region).queryByRole('button')).toBeNull();
  });

  it('an older server without the moderation fields: not suspended, no open reports', async () => {
    const { suspendedAt: _s, nameResetRequired: _n, openReports: _o, ...older } = userDetail();
    setup(() => older);
    const region = await section();
    expect(fact(region, 'Suspension')?.textContent).toBe('Not suspended');
    expect(fact(region, 'Open reports about them')?.textContent).toMatch(/^0/);
  });
});

describe('users list: moderation state', () => {
  it('marks suspended players and names waiting to be chosen, and counts open reports', async () => {
    const server = fakeServer({
      'GET /session': SIGNED_IN,
      'GET /users': {
        body: {
          items: [
            userRow({ openReports: 0 }),
            userRow({
              id: 'u2',
              displayName: 'Rude',
              suspendedAt: 1,
              nameResetRequired: true,
              openReports: 4,
            }),
          ],
          page: 1,
          pageSize: 50,
          total: 2,
        },
      },
    });
    renderSite(server, { hash: '#/users' });
    const table = await screen.findByRole('table', { name: 'Users' });
    const [, moshe, rude] = within(table).getAllByRole('row');
    expect(within(table).getByRole('columnheader', { name: 'Open reports' })).toBeTruthy();
    expect(within(moshe!).queryByText('Suspended')).toBeNull();
    expect(within(rude!).getByText('Suspended')).toBeTruthy();
    expect(within(rude!).getByText('Waiting for a new name')).toBeTruthy();
    const cells = [...rude!.querySelectorAll('td')];
    expect(cells[cells.length - 1]?.textContent).toBe('4');
  });
});

describe('a user: the room (A2; rooms spec §16.8)', () => {
  const ROOM = '0f6c4bde-6a51-4c3f-9a51-6f3c7b2e1a01';
  const detail = (o: Partial<AdminRoomDetail> = {}): AdminRoomDetail => ({
    roomId: ROOM,
    ownerId: USER_A,
    ownerName: 'Moshe',
    gameType: 'normal',
    visibility: 'private',
    tagline: 'forFun',
    codeRotations30d: 2,
    createdAt: Date.now() - 86_400_000,
    lastOpenedAt: Date.now() - 3_600_000,
    bans: 4,
    kicks: 1,
    visits: 7,
    sessions: [],
    live: {
      roomId: ROOM,
      sessionId: 's-1',
      ownerId: USER_A,
      ownerName: 'Moshe',
      visibility: 'private',
      phase: 'waiting',
      locked: false,
      closing: false,
      members: 3,
      away: 0,
      maxMembers: 4,
      inVoice: null,
      games: 0,
      openedAt: Date.now() - 600_000,
      gameStartedAt: null,
    },
    ...o,
  });

  function withRoom(room: () => AdminRoomDetail | null) {
    const server = setup(() => userDetail());
    server.on(`GET /rooms/owner/${USER_A}`, () => {
      const r = room();
      return r === null ? { status: 404, body: { error: 'notFound' } } : { body: r };
    });
    return server;
  }

  const roomRegion = () => screen.findByRole('region', { name: 'Room' });

  it('shows the room without its code: now, visibility, style, code changes, bans, who keeps it', async () => {
    withRoom(() => detail());
    const region = await roomRegion();
    await waitFor(() => expect(fact(region, 'Now')?.textContent).toBe('Waiting · 3 of 4'));
    expect(fact(region, 'Visibility')?.textContent).toBe('Private');
    expect(fact(region, 'Style')?.textContent).toBe('Just for fun');
    expect(fact(region, 'Code changes in the last 30 days')?.textContent).toBe('2');
    expect(fact(region, 'Room bans')?.textContent).toBe('banned: 4 · removed for a while: 1');
    expect(fact(region, 'Keep it in "Rooms I\'ve been in"')?.textContent).toBe('7');
    // A private room: no "Make private".
    expect(within(region).queryByRole('button', { name: /Make private/ })).toBeNull();
    expect(within(region).getByRole('button', { name: 'Close the room (Moshe)' })).toBeTruthy();
  });

  it('no room yet: says so, no actions', async () => {
    withRoom(() => null);
    const region = await roomRegion();
    expect(await within(region).findByText('This player has no room yet.')).toBeTruthy();
    expect(within(region).queryByRole('button')).toBeNull();
  });

  it('a public room: "Make private", asked first; then private, and the page reads it again', async () => {
    let visibility: 'private' | 'public' = 'public';
    const server = withRoom(() => detail({ visibility, live: null }));
    server.on(`POST /rooms/${ROOM}/private`, () => {
      visibility = 'private';
      return { body: { live: null, visibility: 'private', audit: { id: 'a-9' } } };
    });
    const region = await roomRegion();
    await waitFor(() => expect(fact(region, 'Now')?.textContent).toBe('Closed'));
    // Not live: no "Close the room".
    expect(within(region).queryByRole('button', { name: /Close the room/ })).toBeNull();
    fireEvent.click(within(region).getByRole('button', { name: 'Make private (Moshe)' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain("Make Moshe's room private?");
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make private' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe("Moshe's room is private now."));
    await waitFor(() => expect(fact(region, 'Visibility')?.textContent).toBe('Private'));
    expect(within(region).queryByRole('button', { name: /Make private/ })).toBeNull();
  });

  it('already private on the server: "nothing changed"', async () => {
    const server = withRoom(() => detail({ visibility: 'public', live: null }));
    server.on(`POST /rooms/${ROOM}/private`, () => ({
      body: { live: null, visibility: 'private', audit: null },
    }));
    const region = await roomRegion();
    fireEvent.click(await within(region).findByRole('button', { name: 'Make private (Moshe)' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Make private' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        "Moshe's room was already private. Nothing changed.",
      ),
    );
  });
});
