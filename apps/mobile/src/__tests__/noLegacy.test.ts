import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import * as protocol from '@sudoku-fight/protocol';

/**
 * "אין שחקנים ישנים. בלי להתחשב בעבר" (Moshe, 28.11.2026; 01-SPEC D167, D168): the 1.0.4 friends room and every
 * answer kept for apps before 1.2.0 are deleted, not hidden. This reads the sources as a reviewer would, so that
 * a later change can't bring a piece of them back by accident. What stays under its 1.0.4 name on purpose
 * (games.mode 'friends', the `friends` namespace, /friends/join, friends/links.ts, FRIENDS_UI, the two link
 * events, friendsRoomSceneOf, the `friendsGo` kind) is not matched here.
 */

const ROOT = join(__dirname, '..', '..', '..', '..');

/** Every .ts / .tsx file under `dir`, tests included, as [path from the root, text]. */
function sources(dir: string): [string, string][] {
  const out: [string, string][] = [];
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      if (name === 'node_modules' || name.startsWith('.')) continue;
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name))
        out.push([relative(ROOT, path).replace(/\\/g, '/'), readFileSync(path, 'utf8')]);
    }
  };
  walk(join(ROOT, dir));
  return out;
}

const FILES = [
  ...sources('packages/protocol/src'),
  ...sources('apps/server/src'),
  ...sources('apps/server/test'),
  ...sources('apps/mobile/src'),
  ...sources('apps/mobile/app'),
].filter(([path]) => path !== 'apps/mobile/src/__tests__/noLegacy.test.ts');

const using = (pattern: RegExp): string[] =>
  FILES.filter(([, text]) => pattern.test(text)).map(([path]) => path);

describe('D167: no 1.0.4 friends room and no old-version answer is left in the code', () => {
  it('the protocol exports no friends-room name (FRIENDS_SHARE_BY, the link events’ list, stays: D168)', () => {
    const names = Object.keys(protocol);
    expect(
      names.filter((n) => /^Friend\w*Room|^FRIEND_|^FRIENDS_(?!SHARE_BY$)|FriendsLobby|friendsLobby/.test(n)),
    ).toEqual([]);
    expect(names.filter((n) => /oldCode|OLD_ROOM|RETIRED_PATHS|ROOM_CLOSED_TELEMETRY/i.test(n))).toEqual([]);
    expect(protocol.SERVER_MESSAGE_TYPES as readonly string[]).not.toContain('lobbyRefused');
    expect(protocol.SERVER_MESSAGE_TYPES as readonly string[]).not.toContain('roomClosed');
  });

  it('no file imports the deleted modules', () => {
    expect(
      using(
        /from '[^']*(screens\/friends|net\/friends|net\/friendsDevice|testing\/fakeFriends|api\/roomsApi)['/]/,
      ),
    ).toEqual([]);
    expect(using(/from '[^']*rooms\/FriendsRoom'/)).toEqual([]);
    // protocol friends.ts is gone: its live constants are in rooms.ts (APP_LINK_FILES), D168.
    expect(using(/from '\.\/friends'/).filter((p) => p.startsWith('packages/protocol'))).toEqual([]);
  });

  it('no `oldCode`, no 410 page, no retired paths and no --friends flag', () => {
    // Sources only: a test may name `oldCode` to say it is gone; the rotation's own `oldCode` field is a property.
    const code = (p: string) => !/\.test\.tsx?$/.test(p) && !/roomsPermanent\/store\.ts$/.test(p);
    expect(using(/\boldCode\b(?!:)/).filter(code)).toEqual([]);
    expect(
      using(/isOldRoomCode|OLD_ROOM_CODE_PATTERN|ROOMS_RETIRED_PATHS|OLD_LINK_PATH|oldLinkPathNow/),
    ).toEqual([]);
    expect(using(/'--friends'|"--friends"|\.has\('friends'\)/).filter(code)).toEqual([]);
    expect(
      using(/enterFriends|sendLobbyCommand|friendsLobbyReturnMs|startFriends|onlineErrorOfFriends/),
    ).toEqual([]);
    // The lobby's warm-up is the room table's now (warmRoomGameSteps, ROOM_COUNT_CUES).
    expect(using(/warmFriendsGameSteps|FRIENDS_COUNT_CUES/)).toEqual([]);
  });
});
