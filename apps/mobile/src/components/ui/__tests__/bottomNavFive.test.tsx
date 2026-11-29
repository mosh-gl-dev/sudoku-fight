import { fireEvent, render, screen, within } from '@testing-library/react-native';

import i18n from '../../../i18n';
import { TAB_PATHS } from '../../../screens/home/navigation';
import {
  resetServerFeatures,
  setServerFeaturesDeps,
  setServerFeaturesForTest,
} from '../../../state/serverFeatures';
import { BottomNav, NAV_TABS, NAV_TABS_5, navTabsOf } from '../BottomNav';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);

/**
 * M25 (rooms spec 10.1 [R19], DEC-13; stage 20): the bottom bar with the public rooms. Off (the default, and the
 * production server): four tabs exactly as before. On: five, "חדרים" second (the door), the labels from
 * `nav.tabs5` ("מובילים" in Hebrew). The dot of ROOMS_UI.tabDot on the Rooms tab only when asked.
 */

const labels = () =>
  within(screen.getByLabelText(i18n.t('ui:nav.label')))
    .getAllByRole('tab')
    .map((tab) => tab.props.accessibilityLabel as string);

beforeEach(async () => {
  resetServerFeatures({ server: () => 'https://staging.example' });
  await i18n.changeLanguage('he');
});
afterAll(() => resetServerFeatures());

describe('M25 the bottom bar with and without the public rooms', () => {
  it('off: the four tabs of phase A, their labels unchanged', async () => {
    await render(<BottomNav active="home" onSelect={jest.fn()} />);
    expect(labels()).toEqual(['בית', 'טבלת מובילים', 'היסטוריה', 'הישגים']);
    expect(navTabsOf(false)).toEqual({ tabs: NAV_TABS, labels: 'nav.tabs' });
  });

  it('on: five, "חדרים" second with the door; "מובילים"', async () => {
    setServerFeaturesForTest({ roomsPublic: true });
    const onSelect = jest.fn();
    await render(<BottomNav active="rooms" onSelect={onSelect} testID="nav" />);
    expect(labels()).toEqual(['בית', 'חדרים', 'מובילים', 'היסטוריה', 'הישגים']);
    expect(NAV_TABS_5.map((t) => [t.key, t.icon])[1]).toEqual(['rooms', 'door']);
    expect(screen.getByTestId('nav-rooms')).toBeSelected();
    await fireEvent.press(screen.getByTestId('nav-leaderboard'));
    expect(onSelect).toHaveBeenCalledWith('leaderboard');
  });

  it('a switch heard from another server says nothing here: four tabs', async () => {
    setServerFeaturesForTest({ roomsPublic: true });
    setServerFeaturesDeps({ server: () => 'https://production.example' });
    await render(<BottomNav active="home" onSelect={jest.fn()} />);
    expect(labels()).toHaveLength(4);
  });

  it('English and Russian: Rooms / Комнаты; the dot only where asked', async () => {
    setServerFeaturesForTest({ roomsPublic: true });
    await i18n.changeLanguage('en');
    await render(<BottomNav active="home" onSelect={jest.fn()} dot="rooms" testID="nav" />);
    expect(labels()[1]).toBe('Rooms');
    expect(screen.getByTestId('nav-rooms-dot')).toBeTruthy();
    expect(screen.queryByTestId('nav-home-dot')).toBeNull();
    await i18n.changeLanguage('ru');
    await render(<BottomNav active="home" onSelect={jest.fn()} />);
    expect(labels()[1]).toBe('Комнаты');
  });

  it('the route of the tab', () => {
    expect(TAB_PATHS.rooms).toBe('/rooms');
  });
});
