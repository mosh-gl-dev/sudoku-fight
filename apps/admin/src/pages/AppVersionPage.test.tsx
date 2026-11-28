import type { AdminAppVersion, AdminAuditEntry, AdminPage } from '@sudoku-fight/protocol';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import { isolate } from '../strings';
import { appVersionFixture, auditEntry } from '../testing/fixtures';
import { fakeServer, renderSite, SIGNED_IN } from '../testing/server';
import { installCounts } from './AppVersionPage';

/**
 * "The app is too old" on the admin site (rooms spec §3.5, §16.3; work plan stage 16) [R46, R54]: the page that
 * shows and sets the minimum app version per platform, with how many installs a change would refuse, confirmed
 * and logged; and its entry in the audit log.
 */

const PLAY = 'https://play.google.com/store/apps/details?id=com.mosheg.sudokufight';

function setup(state: () => AdminAppVersion) {
  return fakeServer({
    'GET /session': SIGNED_IN,
    'GET /app-version': () => ({ body: state() }),
  });
}

const posts = (server: ReturnType<typeof setup>) =>
  server.requests.filter((r) => r.method === 'POST').map((r) => [r.path, r.body]);

/** Types a version into a platform's field and presses "Set". */
async function ask(platform: 'Android' | 'iOS', version: string) {
  const region = await screen.findByRole('region', { name: platform });
  fireEvent.change(within(region).getByLabelText(`New minimum version for ${platform}`), {
    target: { value: version },
  });
  fireEvent.click(within(region).getByRole('button', { name: 'Set' }));
  return region;
}

describe('installCounts: how many installs a minimum would refuse', () => {
  const state = appVersionFixture();

  it('counts the platform only; installs before the first gated version are never refused', () => {
    expect(installCounts(state, 'android', '1.3.0')).toEqual({
      total: 11,
      blocked: 5,
      silent: 4,
      newEnough: 2,
      effective: '1.3.0',
    });
    expect(installCounts(state, 'android', '9.0.0')).toMatchObject({ blocked: 7, silent: 4 });
    expect(installCounts(state, 'android', '1.2.0')).toMatchObject({ blocked: 0 });
    expect(installCounts(state, 'ios', '1.3.0')).toEqual({
      total: 1,
      blocked: 1,
      silent: 0,
      newEnough: 0,
      effective: '1.3.0',
    });
  });

  it('no minimum refuses nobody; the floor of the settings counts as the server counts it', () => {
    expect(installCounts(state, 'android', null)).toMatchObject({ blocked: 0, effective: null });
    const floored = appVersionFixture({ floor: { android: '1.3.0', ios: null } });
    expect(installCounts(floored, 'android', null)).toMatchObject({ blocked: 5, effective: '1.3.0' });
    expect(installCounts(floored, 'android', '1.2.5')).toMatchObject({ blocked: 5, effective: '1.3.0' });
  });

  it('a version that is none (as an old report may say) is never counted as refused', () => {
    const odd = appVersionFixture({ installs: [{ platform: 'android', version: 'dev', count: 3 }] });
    expect(installCounts(odd, 'android', '9.0.0')).toEqual({
      total: 3,
      blocked: 0,
      silent: 3,
      newEnough: 0,
      effective: '9.0.0',
    });
  });
});

describe('the minimum app version page', () => {
  it('nothing set (the default): nobody is refused, and the installs are listed', async () => {
    const server = setup(() => appVersionFixture());
    renderSite(server, { hash: '#/app-version' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Minimum app version' })).toBeTruthy();
    expect(document.title).toBe('Minimum app version · Sudoku Fight admin');
    const current = screen.getByRole('link', { current: 'page' });
    expect([current.textContent, current.getAttribute('href')]).toEqual(['Minimum version', '#/app-version']);

    const android = await screen.findByRole('region', { name: 'Android' });
    expect(within(android).getByText('Enforced now').nextElementSibling?.textContent).toBe(
      'No minimum: nobody is refused',
    );
    expect(within(android).getByText('Minimum set here').nextElementSibling?.textContent).toBe('Not set');
    expect(within(android).getByText('Floor from the server settings').nextElementSibling?.textContent).toBe(
      'No floor',
    );
    expect(within(android).getByText('Store link').nextElementSibling?.textContent).toBe(PLAY);
    // Nothing to remove.
    expect(within(android).queryByRole('button', { name: 'Remove the minimum' })).toBeNull();
    const ios = screen.getByRole('region', { name: 'iOS' });
    expect(within(ios).getByText('Store link').nextElementSibling?.textContent).toMatch(/built-in link/);

    expect(
      within(screen.getByRole('region', { name: 'Last change' })).getByText('Never changed'),
    ).toBeTruthy();
    const rows = within(screen.getByRole('region', { name: 'Active installs' }))
      .getAllByRole('row')
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      );
    expect(rows).toEqual([
      ['Android', '1.2.0', '5', 'Working'],
      ['Android', '1.1.0', '4', 'Sends no version, not refused'],
      ['Android', '1.3.0', '2', 'Working'],
      ['iOS', '1.2.0', '1', 'Working'],
    ]);
    expect(posts(server)).toEqual([]);
  });

  it('sets a minimum after a confirmation that says how many installs it refuses', async () => {
    let state = appVersionFixture();
    const server = setup(() => state);
    server.on('POST /app-version/min', () => {
      state = appVersionFixture({
        min: { android: '1.3.0', ios: null },
        effective: { android: '1.3.0', ios: null },
        changedAt: Date.now(),
        changedBy: 'moshe@example.com',
      });
      return {
        body: {
          appVersion: state,
          audit: auditEntry({
            action: 'minAppVersion',
            targetUserId: null,
            details: { platform: 'android', from: null, to: '1.3.0' },
          }),
        },
      };
    });
    renderSite(server, { hash: '#/app-version' });
    const android = await ask('Android', ' 1.3.0 ');

    const dialog = screen.getByRole('dialog', {
      name: `Set ${isolate('1.3.0')} as the minimum version for Android?`,
    });
    expect(within(dialog).getByText(/^Android installs seen in the last 7 days .*: 5 of 11\.$/)).toBeTruthy();
    expect(within(dialog).getByText(/^Installs older than .*will not be refused: 4\.$/)).toBeTruthy();
    expect(within(dialog).getByText(/goes into the audit log/)).toBeTruthy();
    // Two installs are on 1.3.0 already: no warning that nobody has it.
    expect(within(dialog).queryByText(/make sure that version is already in the store/)).toBeNull();
    // Nothing was sent before the confirmation.
    expect(posts(server)).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Set the minimum' }));

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        `The minimum for Android is now ${isolate('1.3.0')}.`,
      ),
    );
    expect(posts(server)).toEqual([['/app-version/min', { platform: 'android', version: '1.3.0' }]]);
    expect(screen.queryByRole('dialog')).toBeNull();
    // The new state: enforced, removable, and the installs it refuses are marked.
    await waitFor(() =>
      expect(within(android).getByText('Enforced now').nextElementSibling?.textContent).toBe('1.3.0'),
    );
    expect(within(android).getByRole('button', { name: 'Remove the minimum' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Last change' }).textContent).toMatch(
      /, by moshe@example\.com$/,
    );
    const refused = within(screen.getByRole('region', { name: 'Active installs' })).getAllByText(
      'Refused now',
    );
    expect(refused).toHaveLength(1);
    expect(refused[0]?.closest('tr')?.textContent).toMatch(/^Android1\.2\.05/);
    // iOS has no minimum: its install on the same version works.
    expect(screen.getAllByText('Working')).toHaveLength(2);
  });

  it.each(['', '1.3', '1.3.0-beta', 'v1.3.0', '1,3,0', 'latest'])(
    'refuses "%s" on the page: no dialog, nothing sent',
    async (bad) => {
      const server = setup(() => appVersionFixture());
      renderSite(server, { hash: '#/app-version' });
      const android = await ask('Android', bad);
      expect(within(android).getByRole('alert').textContent).toMatch(/^That is not a version/);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(posts(server)).toEqual([]);
      // Typing again takes the error away.
      fireEvent.change(within(android).getByLabelText('New minimum version for Android'), {
        target: { value: '1.3.0' },
      });
      expect(within(android).queryByRole('alert')).toBeNull();
    },
  );

  it('removes a minimum after a confirmation: POST version null', async () => {
    let state = appVersionFixture({
      min: { android: '1.3.0', ios: null },
      effective: { android: '1.3.0', ios: null },
      changedAt: Date.now(),
      changedBy: 'password',
    });
    const server = setup(() => state);
    server.on('POST /app-version/min', () => {
      state = appVersionFixture({ changedAt: Date.now(), changedBy: 'password' });
      return {
        body: {
          appVersion: state,
          audit: auditEntry({ action: 'minAppVersion', targetUserId: null, details: {} }),
        },
      };
    });
    renderSite(server, { hash: '#/app-version' });
    const android = await screen.findByRole('region', { name: 'Android' });
    expect(
      within(screen.getByRole('region', { name: 'Last change' })).getByText(/by Password sign-in/),
    ).toBeTruthy();
    // iOS has none: only Android can be removed.
    expect(screen.getAllByRole('button', { name: 'Remove the minimum' })).toHaveLength(1);
    fireEvent.click(within(android).getByRole('button', { name: 'Remove the minimum' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove the minimum for Android?' });
    expect(within(dialog).getByText(/work again on their next check/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove the minimum' }));

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('The minimum for Android was removed.'),
    );
    expect(posts(server)).toEqual([['/app-version/min', { platform: 'android', version: null }]]);
    await waitFor(() =>
      expect(within(android).queryByRole('button', { name: 'Remove the minimum' })).toBeNull(),
    );
  });

  it('a floor from the server settings: shown, counted, and said when it is the higher', async () => {
    const state = appVersionFixture({
      floor: { android: '1.5.0', ios: null },
      effective: { android: '1.5.0', ios: null },
    });
    const server = setup(() => state);
    renderSite(server, { hash: '#/app-version' });
    const android = await ask('Android', '1.3.0');
    expect(within(android).getByText('Floor from the server settings').nextElementSibling?.textContent).toBe(
      '1.5.0',
    );
    expect(within(android).getByText('Enforced now').nextElementSibling?.textContent).toBe('1.5.0');
    const dialog = screen.getByRole('dialog');
    // 1.2.0 and 1.3.0 are both below the floor.
    expect(within(dialog).getByText(/^Android installs .*: 7 of 11\.$/)).toBeTruthy();
    expect(
      within(dialog).getByText(/^The floor from the server settings, .*1\.5\.0.*, is higher/),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posts(server)).toEqual([]);
    // Above the floor: no such line.
    await ask('Android', '2.0.0');
    expect(within(screen.getByRole('dialog')).queryByText(/is higher/)).toBeNull();
  });

  it('a minimum no install seen lately meets (a typo, or not in the store yet): the dialog warns', async () => {
    const server = setup(() => appVersionFixture());
    renderSite(server, { hash: '#/app-version' });
    await ask('Android', '12.0.0');
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/^Android installs .*: 7 of 11\.$/)).toBeTruthy();
    expect(
      within(dialog).getByText(
        `No Android install seen lately is on ${isolate('12.0.0')} or newer. Before you set it, make sure that version is already in the store.`,
      ),
    ).toBeTruthy();
    // The confirm button is the red one.
    expect(within(dialog).getByRole('button', { name: 'Set the minimum' }).className).toContain('btn-danger');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(posts(server)).toEqual([]);

    // A minimum that refuses nobody and that installs already meet: no warning, a plain button.
    await ask('Android', '1.2.0');
    const calm = screen.getByRole('dialog');
    expect(within(calm).getByText(/^Android installs .*: 0 of 11\.$/)).toBeTruthy();
    expect(within(calm).queryByText(/make sure that version is already in the store/)).toBeNull();
    expect(within(calm).getByRole('button', { name: 'Set the minimum' }).className).not.toContain(
      'btn-danger',
    );
  });

  it('says so when nothing changed', async () => {
    const state = appVersionFixture({
      min: { android: '1.3.0', ios: null },
      effective: { android: '1.3.0', ios: null },
    });
    const server = setup(() => state);
    server.on('POST /app-version/min', { body: { appVersion: state, audit: null } });
    renderSite(server, { hash: '#/app-version' });
    await ask('Android', '1.3.0');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Set the minimum' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('It was like that already. Nothing changed.'),
    );
  });

  it('a refusal (a password session where Google is wanted) shows in the dialog, which can only close', async () => {
    const server = setup(() => appVersionFixture());
    server.on('POST /app-version/min', { status: 403, body: { error: 'googleRequired' } });
    renderSite(server, { hash: '#/app-version' });
    await ask('iOS', '1.2.1');
    const dialog = screen.getByRole('dialog', {
      name: `Set ${isolate('1.2.1')} as the minimum version for iOS?`,
    });
    expect(within(dialog).getByText(/^iOS installs .*: 1 of 1\.$/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Set the minimum' }));
    expect((await within(dialog).findByRole('alert')).textContent).toMatch(/Google/);
    expect(within(dialog).queryByRole('button', { name: 'Set the minimum' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('a server that does not answer shows the error, with a way to try again', async () => {
    const server = fakeServer({
      'GET /session': SIGNED_IN,
      'GET /app-version': { status: 500, body: { error: 'internal' } },
    });
    renderSite(server, { hash: '#/app-version' });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Android' })).toBeNull();
  });

  it('in Hebrew: its words, and each version kept left to right inside the sentence', async () => {
    const server = setup(() =>
      appVersionFixture({ min: { android: '1.3.0', ios: null }, effective: { android: '1.3.0', ios: null } }),
    );
    renderSite(server, { hash: '#/app-version', lang: 'he' });
    expect(await screen.findByRole('heading', { level: 1, name: 'גרסה מינימלית' })).toBeTruthy();
    expect(await screen.findByText(new RegExp(`אפליקציות מלפני ${isolate('1.2.0')} לא שולחות`))).toBeTruthy();
    const android = await screen.findByRole('region', { name: 'Android' });
    const shown = within(android).getByText('נאכף עכשיו').nextElementSibling?.querySelector('bdi');
    expect([shown?.textContent, shown?.getAttribute('dir')]).toEqual(['1.3.0', 'ltr']);
    expect(within(android).getByLabelText('גרסה מינימלית חדשה ל־Android').getAttribute('dir')).toBe('ltr');
    fireEvent.change(within(android).getByLabelText('גרסה מינימלית חדשה ל־Android'), {
      target: { value: '1.10.0' },
    });
    fireEvent.click(within(android).getByRole('button', { name: 'קביעה' }));
    const dialog = screen.getByRole('dialog', {
      name: `לקבוע את ${isolate('1.10.0')} כגרסה המינימלית ל־Android?`,
    });
    expect(within(dialog).getByRole('button', { name: 'קביעת המינימום' })).toBeTruthy();
    expect(screen.getByText('נחסמת עכשיו')).toBeTruthy();
  });
});

describe('the audit log: a change of the minimum app version', () => {
  const page = (items: AdminAuditEntry[]): AdminPage<AdminAuditEntry> => ({
    items,
    page: 1,
    pageSize: 50,
    total: items.length,
  });

  it('names the action, the platform, and from which version to which', async () => {
    const server = fakeServer({
      'GET /session': SIGNED_IN,
      'GET /audit': {
        body: page([
          auditEntry({
            id: 'a-1',
            action: 'minAppVersion',
            targetUserId: null,
            details: { platform: 'android', from: null, to: '1.3.0' },
          }),
          auditEntry({
            id: 'a-2',
            action: 'minAppVersion',
            targetUserId: null,
            details: { platform: 'ios', from: '1.3.0', to: null },
          }),
        ]),
      },
    });
    renderSite(server, { hash: '#/audit' });
    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(
      rows.map((row) =>
        within(row)
          .getAllByRole('cell')
          .slice(2)
          .map((c) => c.textContent),
      ),
    ).toEqual([
      ['Minimum app version', '—', 'Android: from no minimum to 1.3.0'],
      ['Minimum app version', '—', 'iOS: from 1.3.0 to no minimum'],
    ]);
  });
});
