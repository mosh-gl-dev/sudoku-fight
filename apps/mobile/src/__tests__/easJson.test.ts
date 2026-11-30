import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * eas.json before the first store build (Play release plan, step 4.4): a build only from a commit, the Node
 * of the repo on EAS's machines, and the production server in the production profile. The profiles
 * themselves (build types, environments, the store guard) are checked in appConfig.test.ts.
 */

interface Profile {
  node?: string;
  env?: Record<string, string>;
}

const MOBILE = join(__dirname, '..', '..');
const eas = JSON.parse(readFileSync(join(MOBILE, 'eas.json'), 'utf8')) as {
  cli: { requireCommit?: boolean };
  build: Record<string, Profile>;
};
const nvmrc = readFileSync(join(MOBILE, '..', '..', '.nvmrc'), 'utf8').trim();

describe('eas.json: the store build', () => {
  it('builds only from a commit: what is in the store is in git', () => {
    expect(eas.cli.requireCommit).toBe(true);
  });

  it("preview and production build with the repo's Node (.nvmrc), as one exact version", () => {
    // EAS takes only a full version (eas-json checks `node` with semver.valid), so .nvmrc's "24" can't be
    // copied as it is: the profiles name one exact release of the line .nvmrc names.
    expect(nvmrc).toMatch(/^v?\d+(\.\d+){0,2}$/);
    const wanted = nvmrc.replace(/^v/, '').split('.');
    for (const name of ['preview', 'production']) {
      const node = eas.build[name]!.node;
      expect({ name, node }).toEqual({ name, node: expect.stringMatching(/^\d+\.\d+\.\d+$/) });
      expect({ name, line: node!.split('.').slice(0, wanted.length) }).toEqual({ name, line: wanted });
    }
    expect(eas.build.preview!.node).toBe(eas.build.production!.node);
    expect(eas.build.production!.node).toBe('24.21.0');
  });

  it('production talks to sudokufight.app over TLS', () => {
    const env = eas.build.production!.env!;
    expect(env.EXPO_PUBLIC_SERVER_HOST).toBe('sudokufight.app');
    expect(env.EXPO_PUBLIC_SERVER_SECURE).toBe('true');
    expect(env.EXPO_PUBLIC_SERVER_PORT).toBe('443');
  });
});
