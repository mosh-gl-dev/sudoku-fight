/**
 * The app's languages in the native projects (localization plan §1 and 0יא; D103, D118): the list the system
 * settings offer for this app, from the one list the app, scripts/i18n-check.mjs and this plugin share,
 * src/i18n/enabled-languages.json (each language stage adds its code there).
 *
 * - Android 13+: res/xml/locales_config.xml and `android:localeConfig` on the application, so Settings > Apps >
 *   Sudoku Fight > Language lists them (the per-app language the app reads and writes through
 *   modules/app-locale, src/services/appLocale.ts).
 * - iOS: CFBundleLocalizations in Info.plist, so Settings > Sudoku Fight > Language lists them.
 *
 * Why not expo-localization's own `supportedLocales`: besides the same two things, it adds
 * `resourceConfigurations += ["b+he", "b+zh+Hans", "b+pt+BR", …]` to android/app/build.gradle
 * (withExpoLocalization.js), which keeps only those resource folders of every library. The libraries' folders
 * are values-iw, values-in, values-zh-rCN, values-zh-rTW, values-pt…, and whether AAPT matches them to those
 * qualifiers is unverified: their Hebrew, Indonesian, Chinese and Portuguese strings (TalkBack's role names,
 * for one) could go. This plugin filters nothing. The first APK of the project checks the values-* folders
 * with `aapt2 dump` against the 19 languages (plan 0יא).
 *
 * The tags are the app's own codes, written as they are (BCP-47): `he` and `id`, `zh-Hans` and `zh-Hant` by
 * script, `pt-BR`. Android's LocaleConfig reads the names with LocaleList.forLanguageTags (AOSP
 * LocaleConfig.parseLocaleConfig, through a HashSet, so the order here doesn't matter), and Locale maps he and
 * iw, id and in, to the same locale: the old codes that Android's own sample file uses (developer.android.com,
 * "Per-app language preferences") and that the libraries' folders carry (values-iw, values-in) are the same
 * language, and Locale.toLanguageTag gives he and id back to the app. Which system languages Settings offers
 * under zh-Hans and zh-Hant is up to the phone: unverified until the first APK. iOS's localization names are
 * the same codes. The pseudo-languages (en-XA, ar-XB) live in JS only and are never listed.
 *
 * app.json passes the list's path (`languagesFile`): `npm run apk` hashes every file app.json names
 * (scripts/lib/build-apk.mjs appJsonFiles), so adding a language regenerates the android folder.
 *
 * The App Bundle keeps every language (Play release plan, step 4.3): android/app/build.gradle gets
 * `bundle { language { enableSplit = false } }` inside its `android { }` block. Without it Play splits the
 * values-* folders by the phone's system languages, so a player who picks, in the app, a language the phone
 * doesn't have would get an install without that language's native strings, and the install would differ from
 * the APK that was tested (an APK is never split). Nothing is filtered: this only turns the split off.
 */
const fs = require('fs');
const path = require('path');
const {
  AndroidConfig,
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withInfoPlist,
} = require('expo/config-plugins');

/** The shared list of the app's languages (relative to the project root, apps/mobile). */
const DEFAULT_LANGUAGES_FILE = './src/i18n/enabled-languages.json';

/** res/xml/locales_config.xml, by its resource name. */
const LOCALES_CONFIG_RESOURCE = '@xml/locales_config';

/** Where the file goes in the android folder. */
const LOCALES_CONFIG_PATH = ['app', 'src', 'main', 'res', 'xml', 'locales_config.xml'];

/** The comment over the setting in build.gradle. */
const LANGUAGE_SPLIT_COMMENT = '// plugins/withAppLocales.js: every language stays in the App Bundle.';

/** The JS-only pseudo-languages' regions (en-XA, ar-XB): never a native language. */
const PSEUDO_REGION = /-(?:XA|XB)$/i;

/**
 * The languages of the list's JSON: a non-empty array of distinct BCP-47 tags in canonical form ("zh-Hans",
 * not "zh-hans"; "he" and "id", not the old "iw" and "in"), none of them a pseudo-language. Throws, naming
 * the file and the tag, on anything else: a wrong list must never reach a build.
 */
function parseLanguages(json, source = DEFAULT_LANGUAGES_FILE) {
  const fail = (why) => {
    throw new Error(`withAppLocales: ${source} ${why}`);
  };
  if (!Array.isArray(json) || json.length === 0) fail('must be a non-empty JSON array of language codes');
  const seen = new Set();
  for (const tag of json) {
    if (typeof tag !== 'string') fail(`holds ${JSON.stringify(tag)}, which is not a language code`);
    let canonical;
    try {
      [canonical] = Intl.getCanonicalLocales(tag);
    } catch {
      fail(`holds "${tag}", which is not a BCP-47 language tag`);
    }
    if (canonical !== tag) fail(`holds "${tag}": write it as "${canonical}"`);
    if (PSEUDO_REGION.test(tag)) fail(`holds the pseudo-language "${tag}", which exists in JS only`);
    if (seen.has(tag)) fail(`holds "${tag}" twice`);
    seen.add(tag);
  }
  return [...json];
}

/** The languages from the list's file (`file` relative to `projectRoot`). */
function readLanguages(projectRoot, file = DEFAULT_LANGUAGES_FILE) {
  const full = path.resolve(projectRoot, file);
  let json;
  try {
    json = JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (error) {
    throw new Error(`withAppLocales: cannot read ${file} (${full}): ${error.message}`);
  }
  return parseLanguages(json, file);
}

/** res/xml/locales_config.xml for the languages. */
function localesConfigXml(languages) {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<!-- Generated by plugins/withAppLocales.js from src/i18n/enabled-languages.json. -->',
    '<locale-config xmlns:android="http://schemas.android.com/apk/res/android">',
    ...languages.map((tag) => `  <locale android:name="${tag}"/>`),
    '</locale-config>',
    '',
  ].join('\n');
}

/** The manifest with `android:localeConfig` on its application. */
function setLocaleConfig(manifest) {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  application.$ = { ...application.$, 'android:localeConfig': LOCALES_CONFIG_RESOURCE };
  return manifest;
}

/** Info.plist with the languages as the app's localizations. */
function setBundleLocalizations(infoPlist, languages) {
  return { ...infoPlist, CFBundleLocalizations: [...languages] };
}

/**
 * The index of the last character of the comment or string literal that starts at `at`, or -1 when nothing
 * of the kind starts there: a `//` comment (up to its line end), a block comment, or a quoted string (a
 * triple-quoted one may span lines; a one-line string that never closes ends with its line).
 */
function skipTo(text, at) {
  const c = text[at];
  if (c === '/' && text[at + 1] === '/') {
    const end = text.indexOf('\n', at);
    return end === -1 ? text.length - 1 : end - 1;
  }
  if (c === '/' && text[at + 1] === '*') {
    const end = text.indexOf('*/', at + 2);
    return end === -1 ? text.length - 1 : end + 1;
  }
  if (c !== '"' && c !== "'") return -1;
  const triple = c.repeat(3);
  if (text.startsWith(triple, at)) {
    const end = text.indexOf(triple, at + 3);
    return end === -1 ? text.length - 1 : end + 2;
  }
  for (let i = at + 1; i < text.length; i += 1) {
    if (text[i] === '\\') i += 1;
    else if (text[i] === c) return i;
    else if (text[i] === '\n') return i - 1;
  }
  return text.length - 1;
}

/**
 * The index of the brace that closes the block opened at `open` (-1 when it never closes). Braces in
 * comments and in string literals don't count: an unbalanced one there must not move the block's end.
 */
function closingBrace(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    const skipped = skipTo(text, i);
    if (skipped !== -1) i = skipped;
    else if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * The block `name { … }` that starts a line of `text` between `from` and `to`: where its brace opens and
 * closes and the indentation of its line, or null. A line start only, so `bundleCommand = …`, `bundleConfig`
 * and a commented-out block are never taken for it.
 */
function findBlock(text, name, from, to) {
  const match = new RegExp(`^([ \\t]*)${name}[ \\t]*\\{`, 'm').exec(text.slice(from, to));
  if (!match) return null;
  const open = from + match.index + match[0].length - 1;
  const close = closingBrace(text, open);
  if (close === -1 || close > to) return null;
  return { open, close, indent: match[1] };
}

/**
 * android/app/build.gradle (Groovy) with `bundle { language { enableSplit = false } }` inside `android { }`:
 * the App Bundle is not split by language. Idempotent: a file that already says so comes back as it is, an
 * existing `bundle` or `language` block is completed rather than doubled, and `enableSplit = true` is turned
 * off. Throws when there is no `android { }` block: a store build must not go on without it.
 */
function disableLanguageSplit(gradle) {
  const eol = gradle.includes('\r\n') ? '\r\n' : '\n';
  const insert = (at, lines) => gradle.slice(0, at) + lines.map((l) => eol + l).join('') + gradle.slice(at);
  const android = findBlock(gradle, 'android', 0, gradle.length);
  if (!android) throw new Error('withAppLocales: android/app/build.gradle has no android { } block');
  const step = '    ';
  const bundle = findBlock(gradle, 'bundle', android.open, android.close);
  if (!bundle) {
    const i = android.indent + step;
    return insert(android.open + 1, [
      `${i}bundle {`,
      `${i}${step}language {`,
      `${i}${step}${step}${LANGUAGE_SPLIT_COMMENT}`,
      `${i}${step}${step}enableSplit = false`,
      `${i}${step}}`,
      `${i}}`,
    ]);
  }
  const language = findBlock(gradle, 'language', bundle.open, bundle.close);
  if (!language) {
    const i = bundle.indent + step;
    return insert(bundle.open + 1, [
      `${i}language {`,
      `${i}${step}${LANGUAGE_SPLIT_COMMENT}`,
      `${i}${step}enableSplit = false`,
      `${i}}`,
    ]);
  }
  const body = gradle.slice(language.open, language.close);
  const setting = /\benableSplit\b[ \t]*=?[ \t]*(\w+)/.exec(body);
  if (!setting) return insert(language.open + 1, [`${language.indent}${step}enableSplit = false`]);
  if (setting[1] === 'false') return gradle;
  const at = language.open + setting.index;
  return `${gradle.slice(0, at)}enableSplit = false${gradle.slice(at + setting[0].length)}`;
}

/** @type {import('expo/config-plugins').ConfigPlugin<{ languagesFile?: string } | void>} */
const withAppLocales = (config, options) => {
  const file = (options && options.languagesFile) || DEFAULT_LANGUAGES_FILE;
  let result = withDangerousMod(config, [
    'android',
    (mod) => {
      const languages = readLanguages(mod.modRequest.projectRoot, file);
      const target = path.join(mod.modRequest.platformProjectRoot, ...LOCALES_CONFIG_PATH);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, localesConfigXml(languages));
      return mod;
    },
  ]);
  result = withAndroidManifest(result, (mod) => {
    mod.modResults = setLocaleConfig(mod.modResults);
    return mod;
  });
  result = withAppBuildGradle(result, (mod) => {
    if (mod.modResults.language !== 'groovy')
      throw new Error(
        'withAppLocales: android/app/build.gradle is not Groovy, the language split is not set',
      );
    mod.modResults.contents = disableLanguageSplit(mod.modResults.contents);
    return mod;
  });
  result = withInfoPlist(result, (mod) => {
    mod.modResults = setBundleLocalizations(mod.modResults, readLanguages(mod.modRequest.projectRoot, file));
    return mod;
  });
  return result;
};

module.exports = withAppLocales;
module.exports.DEFAULT_LANGUAGES_FILE = DEFAULT_LANGUAGES_FILE;
module.exports.LOCALES_CONFIG_RESOURCE = LOCALES_CONFIG_RESOURCE;
module.exports.LOCALES_CONFIG_PATH = LOCALES_CONFIG_PATH;
module.exports.parseLanguages = parseLanguages;
module.exports.readLanguages = readLanguages;
module.exports.localesConfigXml = localesConfigXml;
module.exports.setLocaleConfig = setLocaleConfig;
module.exports.setBundleLocalizations = setBundleLocalizations;
module.exports.disableLanguageSplit = disableLanguageSplit;
