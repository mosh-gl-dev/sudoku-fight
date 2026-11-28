import { ROOM_RULES } from '@sudoku-fight/protocol';
import { eq } from 'drizzle-orm';

import type { Db } from '../db';
import { roomCodesRetired, rooms } from '../db/schema';
import { allocateRoomCode, isRetiredCodeFree, type RandomInt } from './codes';

/**
 * The code allocation against the database (§3.2, §16.5) [S16]: a code is free when no room has it and it is
 * not retired, or retired at least ROOM_RULES.codeRetireMs ago; such an old row is deleted here, so the code
 * can go to the new room (no sweep job). Run it in the transaction that inserts the room (the unique index on
 * rooms.code is the last word: a race loses there, and the caller draws again).
 */
export async function drawFreeRoomCode(
  db: Db,
  o: { random: RandomInt; now: number; retireMs?: number; maxDraws?: number },
): Promise<string | null> {
  const retireMs = o.retireMs ?? ROOM_RULES.codeRetireMs;
  return allocateRoomCode({
    random: o.random,
    ...(o.maxDraws === undefined ? {} : { maxDraws: o.maxDraws }),
    isFree: async (code) => {
      const taken = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.code, code)).limit(1);
      if (taken.length > 0) return false;
      const retired = await db
        .select({ retiredAt: roomCodesRetired.retiredAt })
        .from(roomCodesRetired)
        .where(eq(roomCodesRetired.code, code))
        .limit(1);
      const row = retired[0];
      if (row === undefined) return true;
      if (!isRetiredCodeFree(row.retiredAt.getTime(), o.now, retireMs)) return false;
      await db.delete(roomCodesRetired).where(eq(roomCodesRetired.code, code));
      return true;
    },
  });
}
