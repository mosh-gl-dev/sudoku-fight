/**
 * The first-run music choice (Moshe 28.11.2026: "למשתמש חדש יש להציג את ההגדרות האלו כהחלטה ראשונית"): a new
 * player is shown the two music volumes once, on Home (MusicChoiceSheet.tsx). Whether it may show now, pure, so
 * the start's other turns are each a test: it never comes over another screen or under the Splash, and never
 * races what the start still does on its own (the way back to a room or a game, a room link's question, the
 * "update required" screen).
 */
export interface MusicChoiceMoment {
  /** The settings say the choice was made (or closed): never again. */
  done: boolean;
  /** Signed in, with a name (a name reset sends the player to choose one first). */
  signedIn: boolean;
  /** Home is the screen shown (not one pushed over it). */
  homeShown: boolean;
  /** Neither the app's Splash nor the system splash's handoff covers Home. */
  splashGone: boolean;
  /** The auth gate settled the start (auth/pendingInvite.ts `started`: the way back to a room was decided). */
  startSettled: boolean;
  /** A room link is on its way, asked about, or being followed into its room (auth/InviteLinkPrompt.tsx). */
  linkBusy: boolean;
  /** The phone is entering a room (the start's way back to the room it was closed in). */
  roomEntering: boolean;
  /** The game store holds a game, a search or a practice (the start's way back to a ranked game, a flow). */
  gameUnderWay: boolean;
  /** "צריך לעדכן את האפליקציה" takes the app's place. */
  updateRequired: boolean;
}

/** Whether the first-run choice may show now (MusicChoiceSheet waits config.choiceDelayMs of it first). */
export function musicChoiceWanted(m: MusicChoiceMoment): boolean {
  return (
    !m.done &&
    m.signedIn &&
    m.homeShown &&
    m.splashGone &&
    m.startSettled &&
    !m.linkBusy &&
    !m.roomEntering &&
    !m.gameUnderWay &&
    !m.updateRequired
  );
}
