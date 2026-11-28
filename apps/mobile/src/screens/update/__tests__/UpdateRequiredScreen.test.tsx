import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { BackHandler, StyleSheet, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { APP_UPDATE, builtInStoreLinks, iosStoreIdOf, storeLinksOf } from '../../../config/appUpdate';
import i18n, { LANGUAGES, localeBundle } from '../../../i18n';
import type { AppIdentity } from '../../../net/appFetch';
import { openStore } from '../../../services/storeLink';
import { hideSystemSplash } from '../../../services/systemSplash';
import { startTelemetry } from '../../../services/telemetry';
import { reportAppTooOld, resetAppUpdate, shownVerdict, useAppUpdate } from '../../../state/appUpdate';
import { useSettings } from '../../../state/settings';
import { auditA11y, MIN_TARGET } from '../../../testing/a11yAudit';
import { color, size } from '../../../theme';
import { UpdateRequiredScreen, type UpdateRequiredScreenProps } from '../UpdateRequiredScreen';

/**
 * "צריך לעדכן את האפליקציה" (rooms spec §16.9, the mockup's board "App · Update required"; phase-0 plan tests 50,
 * 55–58 and 61): what the screen says in every language, the two versions kept left to right in Hebrew and
 * Arabic, its one gold button and where it leads on each platform, and that there is no way around it.
 */

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('../../../services/systemSplash', () => ({ hideSystemSplash: jest.fn() }));
jest.mock('../../../services/telemetry', () => ({ startTelemetry: jest.fn() }));

const LRI = '⁦';
const PDI = '⁩';
const PLAY_WEB = 'https://play.google.com/store/apps/details?id=com.mosheg.sudokufight';
const PLAY_APP = 'market://details?id=com.mosheg.sudokufight';
const ANDROID: AppIdentity = { version: '1.2.0', platform: 'android' };
const IOS: AppIdentity = { version: '1.2.0', platform: 'ios' };
const VERDICT = { minVersion: '1.3.0', storeUrl: null, server: 'https://game.example:443' };
const METRICS = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, bottom: 16, left: 0, right: 0 },
};

const styleOf = (el: { props: { style?: unknown } }) =>
  (StyleSheet.flatten(el.props.style as ViewStyle) ?? {}) as ViewStyle & TextStyle;

let track: jest.Mock;

async function show(props: Partial<UpdateRequiredScreenProps> = {}) {
  return render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <UpdateRequiredScreen verdict={VERDICT} identity={ANDROID} {...props} />
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  track = jest.fn();
  resetAppUpdate({ track });
  (hideSystemSplash as jest.Mock).mockClear();
  (startTelemetry as jest.Mock).mockClear();
  useSettings.setState({ reduceMotion: 'on' });
  await i18n.changeLanguage('he');
});

afterEach(() => {
  jest.restoreAllMocks();
  resetAppUpdate();
});

describe('what it says', () => {
  it('Hebrew: the mockup’s words, the two versions, one button', async () => {
    await show();
    expect(screen.getByRole('header', { name: 'צריך לעדכן את האפליקציה' })).toBeOnTheScreen();
    expect(screen.getByTestId('update-required-body')).toHaveTextContent(
      'הגרסה שמותקנת אצלך ישנה מדי, ולא מתחברת יותר לשרת המשחק. העדכון קצר.',
    );
    expect(screen.getByTestId('update-required-versions')).toHaveTextContent(
      `הגרסה שלך ${LRI}1.2.0${PDI} · נדרשת ${LRI}1.3.0${PDI}`,
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'עדכן בחנות' })).toBeOnTheScreen();
    expect(screen.queryByTestId('update-required-store-failed')).toBeNull();
    expect(screen.queryByTestId('update-required-no-store')).toBeNull();
  });

  it('English', async () => {
    await i18n.changeLanguage('en');
    await show();
    expect(screen.getByRole('header', { name: 'The app needs an update' })).toBeOnTheScreen();
    expect(screen.getByTestId('update-required-body')).toHaveTextContent(
      'The version on your phone is too old and no longer connects to the game server. The update is quick.',
    );
    expect(screen.getByTestId('update-required-versions')).toHaveTextContent(
      `Your version ${LRI}1.2.0${PDI} · Required ${LRI}1.3.0${PDI}`,
    );
    expect(screen.getByRole('button', { name: 'Update in the store' })).toBeOnTheScreen();
  });

  it('Arabic: both versions are left-to-right isolates, as in Hebrew (1.2.0 never reads 0.2.1)', async () => {
    await i18n.changeLanguage('ar');
    await show();
    const versions = screen.getByTestId('update-required-versions').props.children as string;
    expect(versions).toBe(`إصدارك ${LRI}1.2.0${PDI} · المطلوب ${LRI}1.3.0${PDI}`);
    expect(versions.split(LRI)).toHaveLength(3);
    expect(versions.split(PDI)).toHaveLength(3);
  });

  it('every language has the screen’s nine strings, its own words, and both versions in the line', () => {
    const keys = [
      'title',
      'body',
      'versions',
      'button',
      'buttonHint',
      'storeFailed',
      'noStore',
      'practice',
      'practiceHint',
    ];
    const english = localeBundle('en')!.update as Record<string, string>;
    expect(Object.keys(english).sort()).toEqual([...keys].sort());
    expect(LANGUAGES).toHaveLength(19);
    for (const lang of LANGUAGES) {
      const strings = localeBundle(lang)!.update as Record<string, string>;
      expect({ lang, keys: Object.keys(strings).sort() }).toEqual({ lang, keys: [...keys].sort() });
      for (const key of keys) {
        expect({ lang, key, empty: strings[key]!.trim() === '' }).toEqual({ lang, key, empty: false });
        // A real translation, not English copied over.
        if (lang !== 'en')
          expect({ lang, key, english: strings[key] === english[key] }).toEqual({
            lang,
            key,
            english: false,
          });
      }
      expect(strings.versions).toContain('{{yours}}');
      expect(strings.versions).toContain('{{required}}');
      // The isolates come from the code, for every language: none typed into a file.
      expect(strings.versions).not.toMatch(/[⁦-⁩‎‏‪-‮]/);
    }
  });
});

describe('how it looks and reads', () => {
  it('the button is the gold primary, 60 high, a button with a name and a hint; nothing else can be pressed', async () => {
    await show();
    const button = screen.getByTestId('update-required-store');
    expect(button).toHaveProp('accessibilityRole', 'button');
    expect(button).toHaveProp('accessibilityLabel', 'עדכן בחנות');
    expect(button).toHaveProp('accessibilityHint', 'פותח את עמוד האפליקציה בחנות');
    expect(size.buttonLg).toBe(60);
    const heights = screen
      .getByTestId('update-required')
      .queryAll((node) => typeof node.type === 'string' && styleOf(node).height === size.buttonLg);
    expect(heights.length).toBeGreaterThan(0);
    expect(size.buttonLg).toBeGreaterThanOrEqual(MIN_TARGET);
    expect(auditA11y(screen.getByTestId('update-required'))).toEqual([]);
  });

  it('no bottom navigation, no back, no way to practice: one header, one button', async () => {
    await show();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getAllByRole('header')).toHaveLength(1);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('it paints its own ground (nothing of the app is under it), and the title is announced', async () => {
    await show();
    expect(styleOf(screen.getByTestId('update-required')).backgroundColor).toBe(color.bg);
    expect(screen.getByTestId('update-required-title')).toHaveProp('accessibilityLiveRegion', 'polite');
  });

  it('Reduced Motion: it is simply there, with nothing animated mounted', async () => {
    useSettings.setState({ reduceMotion: 'on' });
    await show();
    const title = screen.getByTestId('update-required-title');
    for (let node = title.parent; node; node = node.parent) {
      const style = styleOf(node);
      expect(style.opacity ?? 1).toBe(1);
      expect(style.transform ?? []).toEqual([]);
    }
  });

  it('with motion on, it still ends whole (the app’s one entrance)', async () => {
    jest.useFakeTimers();
    useSettings.setState({ reduceMotion: 'off' });
    await show();
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(screen.getByRole('header', { name: 'צריך לעדכן את האפליקציה' })).toBeOnTheScreen();
    jest.useRealTimers();
  });
});

describe('what it does', () => {
  it('leaves the system splash, reports once per run, and starts the usage reports', async () => {
    const first = await show();
    expect(hideSystemSplash).toHaveBeenCalledWith({ handOver: false });
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('app_update_required', { shown: true, min: '1.3.0' });
    expect(startTelemetry).toHaveBeenCalled();
    await first.unmount();
    // Up again in the same run (the minimum was lowered, then raised): no second report.
    await show({ verdict: { ...VERDICT, minVersion: '1.4.0' } });
    expect(track).toHaveBeenCalledTimes(1);
  });

  it('Android’s back leaves the app; the handler goes with the screen', async () => {
    const exit = jest.spyOn(BackHandler, 'exitApp').mockImplementation(() => undefined);
    const remove = jest.fn();
    const handlers: (() => unknown)[] = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
      handlers.push(handler as () => unknown);
      return { remove };
    });
    const view = await show();
    expect(handlers).toHaveLength(1);
    expect(handlers[0]!()).toBe(true);
    expect(exit).toHaveBeenCalledTimes(1);
    await view.unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('Android, no link from the server: the Play app', async () => {
    const open = jest.fn(async () => undefined);
    await show({ open });
    await fireEvent.press(screen.getByRole('button', { name: 'עדכן בחנות' }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(PLAY_APP);
    expect(screen.queryByTestId('update-required-store-failed')).toBeNull();
  });

  it('Android without the Play app: Play’s web page', async () => {
    const open = jest.fn(async (url: string) => {
      if (url.startsWith('market:')) throw new Error('No Activity found to handle Intent');
    });
    await show({ open });
    await fireEvent.press(screen.getByRole('button', { name: 'עדכן בחנות' }));
    expect(open.mock.calls.map(([url]) => url)).toEqual([PLAY_APP, PLAY_WEB]);
    expect(screen.queryByTestId('update-required-store-failed')).toBeNull();
  });

  it('the server’s link wins, and the built-in ones are the fallback', async () => {
    const custom = 'https://sudokufight.app/get';
    const open = jest.fn(async (url: string) => {
      if (url === custom) throw new Error('nothing opens it');
    });
    await show({ open, verdict: { ...VERDICT, storeUrl: custom } });
    await fireEvent.press(screen.getByRole('button', { name: 'עדכן בחנות' }));
    expect(open.mock.calls.map(([url]) => url)).toEqual([custom, PLAY_APP]);
  });

  it('nothing opens: a line on the screen says so (there are no toasts here), and another press tries again', async () => {
    const open = jest.fn<Promise<unknown>, [string]>(async () => {
      throw new Error('no store');
    });
    await show({ open });
    await fireEvent.press(screen.getByRole('button', { name: 'עדכן בחנות' }));
    const line = screen.getByTestId('update-required-store-failed');
    expect(line).toHaveTextContent('החנות לא נפתחה. פתח אותה בטלפון ועדכן את האפליקציה.');
    expect(line).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(open).toHaveBeenCalledTimes(2);

    open.mockImplementation(async () => undefined);
    await fireEvent.press(screen.getByRole('button', { name: 'עדכן בחנות' }));
    expect(open).toHaveBeenCalledTimes(3);
    expect(screen.queryByTestId('update-required-store-failed')).toBeNull();
  });

  it('iOS that knows its App Store id: the App Store app', async () => {
    const open = jest.fn(async () => undefined);
    await show({ open, identity: IOS, iosStoreId: '1234567890' });
    await fireEvent.press(screen.getByRole('button', { name: 'עדכן בחנות' }));
    expect(open).toHaveBeenCalledWith('itms-apps://apps.apple.com/app/id1234567890');
  });

  it('iOS with no id and no link: no button, and a line says to update from the store', async () => {
    await show({ identity: IOS, iosStoreId: null });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByTestId('update-required-no-store')).toHaveTextContent(
      'פתח את החנות בטלפון ועדכן את האפליקציה.',
    );
    // The title, the body and the versions are all still there.
    expect(screen.getByRole('header', { name: 'צריך לעדכן את האפליקציה' })).toBeOnTheScreen();
    expect(screen.getByTestId('update-required-versions')).toBeOnTheScreen();
  });

  it('iOS with the server’s link: the button opens it', async () => {
    const link = 'https://apps.apple.com/app/id1234567890';
    const open = jest.fn(async () => undefined);
    await show({ open, identity: IOS, iosStoreId: null, verdict: { ...VERDICT, storeUrl: link } });
    await fireEvent.press(screen.getByRole('button', { name: 'עדכן בחנות' }));
    expect(open).toHaveBeenCalledWith(link);
  });
});

describe('"המשך לאימון" (APP_UPDATE.allowPracticeWhenBlocked; rooms spec §20.9)', () => {
  it('off (the default): not there', async () => {
    await show();
    expect(screen.queryByTestId('update-required-practice')).toBeNull();
  });

  it('on: a quiet second line under the store button; it puts the screen away for this run', async () => {
    resetAppUpdate({
      track,
      identity: () => ANDROID,
      server: () => VERDICT.server,
      settings: { ...APP_UPDATE, allowPracticeWhenBlocked: true },
    });
    reportAppTooOld({ minVersion: VERDICT.minVersion, storeUrl: null });
    await show();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    const practice = screen.getByRole('button', { name: 'המשך לאימון' });
    expect(practice.props.accessibilityHint).toBe('אימון עובד בגרסה הזאת; משחק אונליין צריך את העדכון');
    fireEvent.press(practice);
    expect(shownVerdict(useAppUpdate.getState())).toBeNull();
    expect(useAppUpdate.getState().verdict).not.toBeNull();
  });

  it('on, with no store to send the player to: the practice line alone', async () => {
    await show({ identity: IOS, iosStoreId: null, allowPractice: true });
    expect(screen.queryByTestId('update-required-store')).toBeNull();
    expect(screen.getByTestId('update-required-practice')).toBeOnTheScreen();
  });
});

describe('the store links (config/appUpdate.ts, services/storeLink.ts)', () => {
  it('built in: Android’s two, iOS’s one when the build knows its id, none elsewhere', () => {
    expect(builtInStoreLinks('android', null)).toEqual([PLAY_APP, PLAY_WEB]);
    expect(builtInStoreLinks('ios', '1234567890')).toEqual(['itms-apps://apps.apple.com/app/id1234567890']);
    expect(builtInStoreLinks('ios', null)).toEqual([]);
    expect(builtInStoreLinks(null, '1234567890')).toEqual([]);
  });

  it('an App Store id is digits only', () => {
    expect(iosStoreIdOf('1234567890')).toBe('1234567890');
    expect(iosStoreIdOf(' 1234567890 ')).toBe('1234567890');
    for (const junk of [undefined, '', 'id1234567890', '12', '1234567890/../x', '12345 67890'])
      expect(iosStoreIdOf(junk)).toBeNull();
  });

  it('the server’s link first, once', () => {
    expect(storeLinksOf(null, 'android', null)).toEqual([PLAY_APP, PLAY_WEB]);
    expect(storeLinksOf(PLAY_WEB, 'android', null)).toEqual([PLAY_WEB, PLAY_APP]);
    expect(storeLinksOf('https://x.example/app', 'ios', null)).toEqual(['https://x.example/app']);
    expect(storeLinksOf(null, null, null)).toEqual([]);
  });

  it('openStore opens the first link that opens, and says when none did', async () => {
    const open = jest.fn(async (url: string) => {
      if (url !== 'c') throw new Error('no');
    });
    await expect(openStore(['a', 'b', 'c', 'd'], open)).resolves.toBe(true);
    expect(open.mock.calls.map(([url]) => url)).toEqual(['a', 'b', 'c']);
    await expect(openStore(['a', 'b'], open)).resolves.toBe(false);
    await expect(openStore([], open)).resolves.toBe(false);
  });
});
