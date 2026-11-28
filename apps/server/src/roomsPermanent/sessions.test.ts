import { ROOM_RULES } from '@sudoku-fight/protocol';

import { fakeClock, type FakeClock } from '../testing';
import type { RoomMemberProfile } from './rules';
import { RoomSession } from './session';
import { restartHoldOf, RoomSessions } from './sessions';

/** One session per room [S2], the connection budget (§16.7) [S14], and the seats kept after an update [S25]. */

const profile = (id: string): RoomMemberProfile => ({
  id,
  name: id,
  avatarId: 'noam',
  country: null,
  ratings: {},
});

let clock: FakeClock;
beforeEach(() => {
  clock = fakeClock();
});

const sessionOf = (roomId: string, owner = `${roomId}-owner`, sessionId = `${roomId}-s`) => {
  const s = new RoomSession({ roomId, sessionId, owner: profile(owner), gameType: 'normal', now: clock.now });
  s.connect(profile(owner));
  return s;
};

describe('S2 one session per room', () => {
  it('a second entry joins the live session, never opens another', () => {
    const sessions = new RoomSessions();
    const first = sessions.getOrOpen('r1', () => sessionOf('r1'));
    expect(first.opened).toBe(true);
    const second = sessions.getOrOpen('r1', () => {
      throw new Error('must not open a second session');
    });
    expect(second).toEqual({ session: first.session, opened: false });
    expect(sessions.get('r1')).toBe(first.session);
  });

  it('a closed session is forgotten: the next entry opens a new one', () => {
    const sessions = new RoomSessions();
    const { session } = sessions.getOrOpen('r1', () => sessionOf('r1'));
    session.close('ownerLeft');
    expect(sessions.get('r1')).toBeNull();
    const next = sessions.getOrOpen('r1', () => sessionOf('r1', 'r1-owner', 's2'));
    expect(next.opened).toBe(true);
    expect(next.session.sessionId).toBe('s2');
    // Removing the old one does not touch the new.
    sessions.remove(session);
    expect(sessions.get('r1')).toBe(next.session);
    expect(sessions.live()).toEqual([next.session]);
  });

  it('refuses a session opened for another room', () => {
    expect(() => new RoomSessions().getOrOpen('r1', () => sessionOf('r2'))).toThrow();
  });
});

describe('S14 the connection budget', () => {
  it('every member, and every account on its way in, counts as 2', () => {
    expect(ROOM_RULES.maxRoomConnections).toBe(400);
    expect(ROOM_RULES.connectionsPerMember).toBe(2);
    const sessions = new RoomSessions();
    const { session } = sessions.getOrOpen('r1', () => sessionOf('r1'));
    expect(sessions.connectionsUsed()).toBe(2);
    session.reserve('ben', 'code');
    expect(sessions.connectionsUsed()).toBe(4);
    session.connect(profile('ben'));
    sessions.getOrOpen('r2', () => sessionOf('r2'));
    expect(sessions.connectionsUsed()).toBe(6);
  });

  it('refuses one more member when the budget is full', () => {
    const sessions = new RoomSessions({ budget: 6 });
    const { session } = sessions.getOrOpen('r1', () => sessionOf('r1'));
    session.reserve('ben', 'code');
    expect(sessions.budgetFull()).toBe(false);
    session.reserve('cy', 'code');
    expect(sessions.connectionsUsed()).toBe(6);
    expect(sessions.budgetFull()).toBe(true);
  });

  it("a game's start never waits on the budget (its connections were counted at entry)", () => {
    const sessions = new RoomSessions({ budget: 4 });
    const { session } = sessions.getOrOpen('r1', () => sessionOf('r1', 'ana'));
    session.reserve('ben', 'code');
    session.connect(profile('ben'));
    expect(sessions.budgetFull()).toBe(true);
    session.setReady('ben', true);
    expect(session.start('ana').ok).toBe(true);
    session.gameStarted();
    expect(sessions.connectionsUsed()).toBe(4);
  });
});

describe('the seats kept after a server update (§15) [S25]', () => {
  it('a previous session closed by the update less than 90 s ago keeps every guest seat until then', () => {
    const closedAt = clock.now();
    const previous = { closeReason: 'serverRestart', closedAt };
    expect(restartHoldOf(previous, closedAt + 1000)).toEqual({
      until: closedAt + ROOM_RULES.restartHoldMs,
      seats: ROOM_RULES.maxMembers - 1,
    });
    expect(restartHoldOf(previous, closedAt + ROOM_RULES.restartHoldMs)).toBeUndefined();
  });

  it('none after any other close, a session still open, or no session before', () => {
    expect(restartHoldOf({ closeReason: 'ownerLeft', closedAt: clock.now() }, clock.now())).toBeUndefined();
    expect(restartHoldOf({ closeReason: null, closedAt: null }, clock.now())).toBeUndefined();
    expect(restartHoldOf(null, clock.now())).toBeUndefined();
  });
});
