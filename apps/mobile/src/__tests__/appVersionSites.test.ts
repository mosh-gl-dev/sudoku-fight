import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * "The app is too old" (rooms spec §16.3; phase-0 plan test 53 and the verifier's correction 2): the server can
 * judge an app only by the version it sends, so every way the app reaches the game server must send it. This
 * reads the source the way a grep would:
 *
 * - `fetch(` is called in one file only, net/appFetch.ts, which adds the two headers and hears a 426. A new API
 *   client that called fetch itself would be silently outside the gate;
 * - a Colyseus client is made in one file only, net/sdkClient.ts, for the same reason;
 * - the app's version has one source, config/appVersion.ts: the header, the usage reports' `appVersion` and the
 *   "update required" screen can never disagree about the same phone;
 * - the root layout asks (useAppUpdateGate), which is also what loads the wiring of the two files above.
 */

const MOBILE = join(__dirname, '..', '..');
const ROOTS = [join(MOBILE, 'src'), join(MOBILE, 'app')];
const SKIPPED = ['__tests__', '__fixtures__', 'testing'];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return SKIPPED.includes(name) ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** The code of a file, without its comments (a comment may well say "fetch(url)"). */
function codeOf(path: string): string {
  return readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

const FILES = ROOTS.flatMap(sourceFiles).map((path) => ({
  file: relative(MOBILE, path).replace(/\\/g, '/'),
  code: codeOf(path),
}));

const filesWith = (pattern: RegExp): string[] =>
  FILES.filter(({ code }) => pattern.test(code)).map((f) => f.file);

describe('every way to the game server says which app this is', () => {
  it('reads the app’s source', () => {
    expect(FILES.length).toBeGreaterThan(300);
    expect(FILES.map((f) => f.file)).toEqual(
      expect.arrayContaining(['src/net/appFetch.ts', 'src/net/sdkClient.ts', 'app/_layout.tsx']),
    );
  });

  it('fetch is called in net/appFetch.ts only', () => {
    // `fetch(` as a call of the global: not a method (`deps.fetch(`), not a longer name (`appFetch(`).
    expect(filesWith(/(^|[^.\w$])fetch\s*\(/)).toEqual(['src/net/appFetch.ts']);
    expect(filesWith(/\bglobalThis\.fetch\b|\bglobal\.fetch\b|\bXMLHttpRequest\b/)).toEqual([]);
  });

  it('a Colyseus client is made in net/sdkClient.ts only', () => {
    expect(filesWith(/\bnew\s+Client\s*\(/)).toEqual(['src/net/sdkClient.ts']);
    expect(filesWith(/\bClient\.selectByLatency\b/)).toEqual([]);
    // Nothing but the SDK's types is imported from it elsewhere on the app's way to a room.
    const importsClient = filesWith(/import\s*\{[^}]*(?<!type\s)\bClient\b[^}]*\}\s*from\s*'@colyseus\/sdk'/);
    expect(importsClient).toEqual(['src/net/sdkClient.ts']);
  });

  it('the wiring sites use the app’s fetch', () => {
    for (const file of [
      'src/auth/index.ts',
      'src/moderation/moderation.ts',
      'src/net/roomsHttpDevice.ts',
      'src/progress/appProgress.ts',
      'src/screens/history/appWiring.ts',
      'src/services/telemetry/index.ts',
      'src/net/connectivity.ts',
    ]) {
      const code = FILES.find((f) => f.file === file)?.code ?? '';
      expect({ file, usesAppFetch: /\bappFetch\b/.test(code) }).toEqual({ file, usesAppFetch: true });
    }
  });

  it('the app’s version has one source: config/appVersion.ts', () => {
    expect(filesWith(/expoConfig\??\.version|nativeApplicationVersion/)).toEqual([
      'src/config/appVersion.ts',
    ]);
    const telemetry = FILES.find((f) => f.file === 'src/services/telemetry/index.ts')!.code;
    expect(telemetry).toMatch(/cleanAppVersion\(ownAppVersion\(\)\)/);
    const store = FILES.find((f) => f.file === 'src/state/appUpdate.ts')!.code;
    expect(store).toMatch(/identity: appIdentity\b/);
  });

  it('the root layout asks, and shows the screen in place of everything else', () => {
    const layout = FILES.find((f) => f.file === 'app/_layout.tsx')!.code;
    expect(layout).toMatch(/const updateRequired = useAppUpdateGate\(\);/);
    // The screen's return comes before the app's: no prompt, toasts, music or Splash in it, and the app's
    // navigator only as UpdateRequiredRoot keeps it, hidden (below).
    const at = layout.indexOf('if (updateRequired)');
    const app = layout.indexOf('<GestureHandlerRootView');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(app);
    const branch = layout.slice(at, app);
    expect(branch).toContain('<UpdateRequiredRoot verdict={updateRequired} />');
    for (const part of ['<Stack', '<InviteLinkPrompt', '<ToastViewport', '<MusicDirector', '<SplashOverlay'])
      expect({ part, inBranch: branch.includes(part) }).toEqual({ part, inBranch: false });
    // Under the screen the navigator stays mounted, out of sight and reach: a navigation while the screen is up
    // (a room link, a sign-out) never makes expo-router show its "+not-found" in the screen's place.
    const root = FILES.find((f) => f.file === 'src/screens/update/UpdateRequiredScreen.tsx')!.code;
    const rootFn = root.slice(root.indexOf('export function UpdateRequiredRoot'));
    expect(rootFn).toMatch(/style=\{styles\.away\}\s+pointerEvents="none"\s+accessibilityElementsHidden/);
    expect(rootFn).toMatch(/<Stack screenOptions=\{\{ headerShown: false \}\} \/>/);
    expect(root).toMatch(/away: \{ display: 'none' \}/);
  });
});
