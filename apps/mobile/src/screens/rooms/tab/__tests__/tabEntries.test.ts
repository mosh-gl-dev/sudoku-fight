import { tabEntries } from '../tabEntries';

/**
 * Leaving the Rooms tab calls off only the entries the tab itself started (app/rooms.tsx; 29.11.2026, on the phones:
 * "כנס לחדר" from the tab left my room a second after it opened, because the tab's blur called off the table's own
 * entry, and the table said "אין חיבור לשרת").
 */

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('tabEntries (the Rooms tab, 29.11.2026)', () => {
  it('"כנס לחדר": the table’s own entry (entering mine) is never called off by the tab', () => {
    const entries = tabEntries();
    expect(entries.callOffOnLeave('mine')).toBe(false);
    expect(entries.callOffOnLeave('back')).toBe(false);
    expect(entries.callOffOnLeave(null)).toBe(false);
  });

  it('"הצטרף" on a card, a visited row, a typed code: called off while out, not once answered', async () => {
    const entries = tabEntries();
    const join = deferred<string>();
    const tracked = entries.track(join.promise);
    expect(entries.callOffOnLeave('list')).toBe(true);
    // Nothing in the store any more (called off already, or answered): nothing to call off.
    expect(entries.callOffOnLeave(null)).toBe(false);
    join.resolve('in');
    await expect(tracked).resolves.toBe('in');
    expect(entries.callOffOnLeave('mine')).toBe(false);
  });

  it('a refused or failed entry is no longer counted; two at once count until both settle', async () => {
    const entries = tabEntries();
    const a = deferred<string>();
    const b = deferred<string>();
    const ta = entries.track(a.promise);
    const tb = entries.track(b.promise);
    a.reject(new Error('network'));
    await expect(ta).rejects.toThrow('network');
    expect(entries.callOffOnLeave('visited')).toBe(true);
    b.resolve('refused');
    await tb;
    expect(entries.callOffOnLeave('code')).toBe(false);
  });
});
