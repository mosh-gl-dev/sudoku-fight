import { INTERFERENCE_KINDS } from '@sudoku-fight/engine';

import {
  createMatchmakingConnector,
  inRoomOf,
  MatchmakingClient,
  type MatchmakingConnector,
  type MatchmakingJoinChoice,
  type SdkMatchmakingRoomLike,
} from '../matchmaking';
import { FakeMatchEntry, FakeMatchmaking } from '../testing/fakeMatchmaking';
import { FakeTable, sdkError } from '../testing/fakeServer';

/**
 * Rooms spec 9.7 [M11 step 7]: one place per account, the ranked search's side. A search refused `inRoom` says
 * where the account is; the search again with the player's yes sends leaveRoom: true, and only then.
 */

/** The server's refusal text (protocol matchmaking.ts REFUSAL_IN_ROOM). */
const inRoomRefusalText = (p: { role: 'owner' | 'guest'; guests: number }) =>
  `inRoom: this account is in a room (${p.role}, ${p.guests} guests)`;

function setup() {
  const table = new FakeTable();
  const mm = new FakeMatchmaking(table.clock, table.scheduler);
  const choices: (MatchmakingJoinChoice | undefined)[] = [];
  const connector: MatchmakingConnector = {
    join: (queueKey, choice) => {
      choices.push(choice);
      return mm.join(queueKey);
    },
  };
  const client = new MatchmakingClient('fast-2p', {
    connector,
    clock: table.clock,
    scheduler: table.scheduler,
    enter: (m) => new FakeMatchEntry(() => table.clock.now(), m.reservation),
  });
  return { mm, client, choices };
}

describe('the ranked search and a permanent room (9.7)', () => {
  it('refused inRoom: the failure says where (my room with guests, or a guest)', async () => {
    const { mm, client } = setup();
    mm.refuse = sdkError(inRoomRefusalText({ role: 'owner', guests: 2 }), 4215);
    await client.start();
    expect(client.info.error!.code).toBe('inRoom');
    expect(inRoomOf(client.info.error)).toEqual({ role: 'owner', guests: 2 });
    // Any other failure is no room.
    expect(inRoomOf(null)).toBeNull();
  });

  it('a refusal whose text does not say: a guest', async () => {
    const { mm, client } = setup();
    mm.refuse = sdkError('inRoom: busy', 4215);
    await client.start();
    expect(inRoomOf(client.info.error)).toEqual({ role: 'guest', guests: 0 });
  });

  it('the search again with the player’s yes sends leaveRoom; a plain search never does', async () => {
    const { mm, client, choices } = setup();
    mm.refuse = sdkError(inRoomRefusalText({ role: 'owner', guests: 0 }), 4215);
    await client.start();
    await client.retry({ leaveRoom: true });
    expect(client.info.phase).not.toBe('failed');
    await client.retry();
    expect(choices).toEqual([undefined, { leaveRoom: true }, undefined]);
    client.close();
  });

  it('the SDK connector puts leaveRoom into the join options only when given', async () => {
    const room = {
      reconnection: { enabled: true },
      onMessage: jest.fn(),
      onLeave: jest.fn(),
      send: jest.fn(),
      leave: jest.fn(() => Promise.resolve(4000)),
    } satisfies SdkMatchmakingRoomLike;
    const sdk = {
      auth: { token: undefined as string | undefined },
      joinOrCreate: jest.fn((_name: string, _options: object) => Promise.resolve(room)),
    };
    const connector = createMatchmakingConnector({ sdk, token: async () => 't' });
    await connector.join('fast-2p');
    await connector.join('fast-2p', { leaveRoom: true });
    expect(sdk.joinOrCreate.mock.calls.map((c) => c[1])).toEqual([
      { queueKey: 'fast-2p', interferenceKinds: [...INTERFERENCE_KINDS] },
      { queueKey: 'fast-2p', interferenceKinds: [...INTERFERENCE_KINDS], leaveRoom: true },
    ]);
  });
});
