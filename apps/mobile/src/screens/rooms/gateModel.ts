import { GAME_TYPES, type GameType } from '@sudoku-fight/engine';
import {
  gateOptionOf,
  nearMeRange,
  readRoomGate,
  ROOM_RULES,
  type RoomGate,
  type RoomGateOption,
  type RoomGateRange,
} from '@sudoku-fight/protocol';

/**
 * "שער הדירוג" as the gate screen edits it, pure (rooms spec 8.2, 8.3 [R10, R11, R58]; board "Rating gate";
 * stage 20). One row per game type, each with four options ("ללא הגבלה", "מינימום", "מקסימום", "טווח") and its
 * two numbers, in steps of ROOM_RULES.gate.step between its bounds. The numbers are kept while an option hides them
 * (back to "טווח" shows them as they were). The rules are the protocol's (readRoomGate, nearMeRange): this only
 * edits a draft and says whether it can be saved.
 */

export interface GateRowDraft {
  option: RoomGateOption;
  min: number;
  max: number;
}

export interface GateDraft {
  rows: Readonly<Record<GameType, GateRowDraft>>;
  settledOnly: boolean;
}

/** The numbers a row starts with when the gate has none: silver's line and diamond's. */
export const GATE_DEFAULT_RANGE = { min: 1100, max: 1400 } as const;

const clamp = (n: number): number => {
  const { step, min, max } = ROOM_RULES.gate;
  return Math.min(max, Math.max(min, Math.round(n / step) * step));
};

/** The draft of a stored gate (MyRoom.gate, settledOnly). */
export function draftOf(gate: RoomGate, settledOnly: boolean): GateDraft {
  const rows = {} as Record<GameType, GateRowDraft>;
  for (const type of GAME_TYPES) {
    const range: RoomGateRange | undefined = gate[type];
    rows[type] = {
      option: gateOptionOf(range),
      min: range?.min ?? GATE_DEFAULT_RANGE.min,
      max: range?.max ?? GATE_DEFAULT_RANGE.max,
    };
  }
  return { rows, settledOnly };
}

const withRow = (draft: GateDraft, type: GameType, row: Partial<GateRowDraft>): GateDraft => ({
  ...draft,
  rows: { ...draft.rows, [type]: { ...draft.rows[type], ...row } },
});

export const setOption = (draft: GateDraft, type: GameType, option: RoomGateOption): GateDraft =>
  withRow(draft, type, { option });

/** A stepper: one step up (+1) or down (−1), within the control's bounds. The other bound is not pushed. */
export function stepBound(draft: GateDraft, type: GameType, which: 'min' | 'max', dir: 1 | -1): GateDraft {
  const value = draft.rows[type][which] + dir * ROOM_RULES.gate.step;
  return withRow(draft, type, { [which]: clamp(value) });
}

/** Whether a stepper can move that way. */
export function canStep(draft: GateDraft, type: GameType, which: 'min' | 'max', dir: 1 | -1): boolean {
  const value = draft.rows[type][which];
  return dir > 0 ? value < ROOM_RULES.gate.max : value > ROOM_RULES.gate.min;
}

/** A league shortcut ("זהב ומעלה"): a minimum at the league's line; a range keeps its maximum. */
export function applyMinimum(draft: GateDraft, type: GameType, min: number): GateDraft {
  const row = draft.rows[type];
  return withRow(draft, type, { option: row.option === 'range' ? 'range' : 'min', min: clamp(min) });
}

/** "קרוב אליי": a range around my rating now, once (it does not follow my rating later). */
export const applyNearMe = (draft: GateDraft, type: GameType, rating: number): GateDraft =>
  withRow(draft, type, { option: 'range', ...nearMeRange(rating) });

export const setSettledOnly = (draft: GateDraft, settledOnly: boolean): GateDraft => ({
  ...draft,
  settledOnly,
});

/** A row whose range is upside down ("המינימום גבוה מהמקסימום."): the gate can't be saved. */
export const rowError = (draft: GateDraft, type: GameType): boolean => {
  const row = draft.rows[type];
  return row.option === 'range' && row.min > row.max;
};

export const draftError = (draft: GateDraft): boolean => GAME_TYPES.some((type) => rowError(draft, type));

/** The gate a draft stands for (only the limited types), or null when it can't be saved. */
export function gateOfDraft(draft: GateDraft): RoomGate | null {
  if (draftError(draft)) return null;
  const gate: Record<string, RoomGateRange> = {};
  for (const type of GAME_TYPES) {
    const { option, min, max } = draft.rows[type];
    if (option === 'min') gate[type] = { min };
    else if (option === 'max') gate[type] = { max };
    else if (option === 'range') gate[type] = { min, max };
  }
  return readRoomGate(gate);
}

/** The draft differs from what is stored (what the gate and the switch would save, not the hidden numbers). */
export function draftChanged(draft: GateDraft, gate: RoomGate, settledOnly: boolean): boolean {
  if (draft.settledOnly !== settledOnly) return true;
  const next = gateOfDraft(draft);
  if (next === null) return true;
  const stored = readRoomGate(gate) ?? {};
  return JSON.stringify(next) !== JSON.stringify(stored);
}

/** "שמור"'s PATCH body; null while the draft has an error. */
export function gatePatchOf(draft: GateDraft): { gate: RoomGate; settledOnly: boolean } | null {
  const gate = gateOfDraft(draft);
  return gate === null ? null : { gate, settledOnly: draft.settledOnly };
}
