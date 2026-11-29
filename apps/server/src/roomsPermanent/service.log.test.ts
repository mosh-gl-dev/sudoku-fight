import type { Db } from '../db';
import { errorText, RoomsService } from './service';

/**
 * No room code in the log (rooms spec §16.7): a failed query (drizzle's DrizzleQueryError) quotes its
 * parameters, and for a code join that is the code. The service logs errors without those values.
 */

const CODE = 'K7M4QX';

const failedQuery = () =>
  Object.assign(new Error(`Failed query: select * from "rooms" where "rooms"."code" = $1\nparams: ${CODE}`), {
    query: 'select * from "rooms" where "rooms"."code" = $1',
    params: [CODE],
  });

describe('the rooms service logs a failed query without its values', () => {
  it('a code join whose query fails: unavailable, and neither log line nor error quotes the code', async () => {
    const lines: string[] = [];
    const errors: unknown[] = [];
    const service = new RoomsService({
      db: {
        select: () => {
          throw failedQuery();
        },
      } as unknown as Db,
      now: () => 0,
      random: () => 0,
      newId: () => 'id',
      log: {
        info: (m) => lines.push(m),
        warn: (m) => lines.push(m),
        error: (m, e) => {
          lines.push(m);
          errors.push(e);
        },
      },
      ratingOption: 'A',
      colyseus: {
        openLobby: () => Promise.reject(new Error('unused')),
        openGame: () => Promise.reject(new Error('unused')),
        reserve: () => Promise.reject(new Error('unused')),
      },
      backSecret: 'a-secret-for-the-test-only-0123456789',
      countdownMs: 0,
    });
    const r = await service.enter(
      { userId: 'u1', name: 'Una', suspended: false, emailVerified: false },
      { route: 'code', code: CODE, leaveRoom: false },
    );
    expect(r).toMatchObject({ ok: false, error: 'unavailable' });
    expect(errors).toHaveLength(1);
    const logged = JSON.stringify(errors) + lines.join('\n');
    expect(logged).toContain('Failed query');
    expect(logged).not.toContain(CODE);
  });

  it('errorText: one line without the values; any other error as it is', () => {
    expect(errorText(failedQuery())).toBe('Failed query: select * from "rooms" where "rooms"."code" = $1');
    expect(errorText(new Error('the seat was not reserved'))).toBe('Error: the seat was not reserved');
    expect(errorText('timeout')).toBe('timeout');
  });
});
