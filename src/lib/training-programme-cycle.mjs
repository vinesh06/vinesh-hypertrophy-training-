/**
 * Pure, DB-free 12-week cycle resolution: weeks 1-2 calibration (record only),
 * 3-6 and 8-11 progression, 7 and 12 deload. All date math is anchored to the
 * Malaysia (Asia/Kuala_Lumpur, UTC+8, no DST) calendar day, not UTC, because a
 * JS `Date`/`now()` instant near midnight can already be the next calendar day
 * in Malaysia while still reading as the previous day in UTC.
 */

const MYT_OFFSET_MINUTES = 8 * 60;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const PHASE_BY_WEEK = {
  1: "calibration",
  2: "calibration",
  3: "progression",
  4: "progression",
  5: "progression",
  6: "progression",
  7: "deload",
  8: "progression",
  9: "progression",
  10: "progression",
  11: "progression",
  12: "deload",
};

/** Convert any instant to its Malaysia-local calendar date (YYYY-MM-DD). */
export function mytDateString(input) {
  const instant = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(instant.getTime())) throw new Error("A valid date or timestamp is required.");
  const shifted = new Date(instant.getTime() + MYT_OFFSET_MINUTES * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

/** A plain YYYY-MM-DD string has no timezone ambiguity; anything else is treated as an instant. */
function asMytDate(value) {
  if (typeof value === "string" && DATE_ONLY.test(value)) return value;
  return mytDateString(value ?? new Date());
}

function daysBetween(fromDateOnly, toDateOnly) {
  const from = Date.parse(`${fromDateOnly}T00:00:00Z`);
  const to = Date.parse(`${toDateOnly}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) throw new Error("Invalid calendar date for cycle calculation.");
  return Math.round((to - from) / 86400000);
}

/**
 * Weeks beyond 12 are not part of the defined 12-week block. Until a new
 * cycle/restart is explicitly chosen, they are treated as an ordinary
 * progression week rather than silently inventing a 13th phase.
 */
export function phaseForWeek(weekNumber) {
  if (!Number.isInteger(weekNumber) || weekNumber < 1) return "calibration";
  return PHASE_BY_WEEK[weekNumber] || "progression";
}

export function isDeloadWeek(weekNumber) {
  return phaseForWeek(weekNumber) === "deload";
}

export function isCalibrationWeek(weekNumber) {
  return phaseForWeek(weekNumber) === "calibration";
}

/**
 * @param {string} startDate Programme start date (YYYY-MM-DD), Malaysia-local.
 * @param {string|Date} [asOf] Defaults to now. A YYYY-MM-DD string is used as-is;
 *   anything else is converted from an instant to its Malaysia calendar date.
 * @param {{ restartDate: string, restartWeek: number } | null} [restart] A manual
 *   "restart from week N" override. When present, week counting restarts from
 *   `restartWeek` as of `restartDate` and ignores `startDate` entirely.
 */
export function resolveProgrammeWeek(startDate, asOf, restart = null) {
  const asOfDate = asMytDate(asOf);
  if (restart && Number.isInteger(restart.restartWeek) && restart.restartWeek >= 1 && restart.restartDate) {
    const elapsed = Math.max(0, daysBetween(restart.restartDate, asOfDate));
    const weekNumber = restart.restartWeek + Math.floor(elapsed / 7);
    return { weekNumber, phase: phaseForWeek(weekNumber) };
  }
  const elapsed = Math.max(0, daysBetween(startDate, asOfDate));
  const weekNumber = Math.floor(elapsed / 7) + 1;
  return { weekNumber, phase: phaseForWeek(weekNumber) };
}

/** Validates a "restart from week N" request before it is persisted. */
export function validateCycleRestart(weekNumber) {
  if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 12) {
    return "Choose a week between 1 and 12 to restart the cycle from.";
  }
  return null;
}
