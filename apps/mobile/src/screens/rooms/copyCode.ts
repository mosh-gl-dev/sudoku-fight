import { AccessibilityInfo, Platform } from 'react-native';

/** The Android API level from which the system confirms a copy itself ("הועתק", Android 13). */
export const SYSTEM_COPY_CONFIRM_API = 33;

/**
 * The phone says "copied" on its own: Android 13 and up shows its clipboard confirmation for every copy, and asks
 * apps not to add theirs (T1: "הקוד הועתק" over the header and "הועתק." from the system, both at once).
 */
export function systemConfirmsCopy(
  os: string = Platform.OS,
  version: string | number = Platform.Version,
): boolean {
  return os === 'android' && Number(version) >= SYSTEM_COPY_CONFIRM_API;
}

export interface CopyCodeDeps {
  setString: (text: string) => Promise<unknown>;
  /** The app's own confirmation (a toast), where the system shows none. */
  toast: (message: string) => void;
  /** Said to a screen reader where the system's confirmation is the only one shown. */
  announce?: (message: string) => void;
  systemConfirms?: boolean;
}

/**
 * The room's code to the clipboard, and one "הקוד הועתק": the app's toast, or, where the system already shows
 * its own, only the screen reader's line.
 */
export async function copyRoomCode(code: string, copied: string, deps: CopyCodeDeps): Promise<void> {
  const {
    setString,
    toast,
    announce = (m: string) => AccessibilityInfo.announceForAccessibility(m),
    systemConfirms = systemConfirmsCopy(),
  } = deps;
  await setString(code);
  if (systemConfirms) announce(copied);
  else toast(copied);
}
