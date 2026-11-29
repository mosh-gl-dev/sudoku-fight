import { expectFits, fixedT, layoutLanguages, PHONE, widthIn } from '../../../components/ui/testing/layout';
import { ROOMS_UI } from '../../../config/rooms';
import { size, space, text } from '../../../theme';
import { isolateName } from '../../game/hit/hitModel';
import { titleFitOf } from '../tableModel';

/**
 * The room's header in every layout language (29.11.2026, after T10): Russian at display size 600 showed
 * "Комнат…а ⁨אחוותא⁩", the middle cut taking "игрока" and half of "Комната". Past its floor the title now gives
 * way to the owner's name alone (titleFitOf). Here, in each language, on the Galaxy A16 at `wm density 600`
 * (1080 px / 3.75 = 288 dp) and at its normal size (360 dp): what shows is whole, at no less than the floor, and at
 * the normal size the whole title stays.
 */

const T = ROOMS_UI.table;
/** The A16 at display size 600 (`wm density 600`): 1080 px / 3.75. */
const LARGE_DISPLAY = 288;

const font = (name: Parameters<typeof text>[0]) => ({
  fontFamily: text(name).fontFamily,
  fontWeight: text(name).fontWeight,
  fontSize: text(name).fontSize!,
});

/**
 * The title's box (RoomTableScreen): the header's width less its padding, its two gaps, "יציאה" (a ghost button:
 * its padding, icon, gap and label) and the settings place (headerEnd, as wide as the header is high).
 */
function titleBox(lang: string, width: number, leave: string): number {
  const leaveButton = 2 * space[8] + size.icon.card + space[4] + widthIn(lang, leave, font('status'));
  return width - 2 * space[4] - 2 * space[2] - leaveButton - T.headerHeight;
}

/** Names as players pick them (protocol NAME_RULES: up to 16 of A–Z, a–z, 0–9, "_", "." and Hebrew). */
const NAMES = ['Dana', 'אחוותא', 'Moshe_G', 'Shira.K8'];

describe('the room title in every language: whole words, the name never cut', () => {
  it.each(layoutLanguages())(
    'at display size 600 the title, or else the name alone, fits at no less than its floor (%s)',
    async (lang) => {
      const t = await fixedT(lang, 'rooms');
      const box = titleBox(lang, LARGE_DISPLAY, t('table.leave'));
      for (const raw of NAMES) {
        const name = isolateName(raw);
        const full = widthIn(lang, t('table.title', { name }), font('sheetTitle'));
        const alone = widthIn(lang, name, font('sheetTitle'));
        const fit = titleFitOf({ box, full, name: alone }, T.titleMinFontScale);
        const shown = fit.form === 'full' ? full : alone;
        expectFits(
          lang,
          `rooms:table.title "${t('table.title', { name })}" (${fit.form}): ${Math.ceil(shown * fit.scale)} > ${Math.floor(box)}`,
          shown * fit.scale <= box,
        );
      }
    },
  );

  it.each(layoutLanguages())('at the normal display size the whole title stays (%s)', async (lang) => {
    const t = await fixedT(lang, 'rooms');
    const box = titleBox(lang, PHONE.width, t('table.leave'));
    for (const raw of NAMES) {
      const name = isolateName(raw);
      const full = widthIn(lang, t('table.title', { name }), font('sheetTitle'));
      const fit = titleFitOf(
        { box, full, name: widthIn(lang, name, font('sheetTitle')) },
        T.titleMinFontScale,
      );
      expectFits(
        lang,
        `rooms:table.title "${t('table.title', { name })}" at 360: ${fit.form}`,
        fit.form === 'full',
      );
    }
  });

  it('Russian at display size 600 (the device’s case): "Комната игрока" goes, the name shows whole', async () => {
    const t = await fixedT('ru', 'rooms');
    const box = titleBox('ru', LARGE_DISPLAY, t('table.leave'));
    const name = isolateName('אחוותא');
    const full = widthIn('ru', t('table.title', { name }), font('sheetTitle'));
    const alone = widthIn('ru', name, font('sheetTitle'));
    expect(full * T.titleMinFontScale).toBeGreaterThan(box);
    expect(titleFitOf({ box, full, name: alone }, T.titleMinFontScale)).toEqual({ form: 'name', scale: 1 });
  });
});
