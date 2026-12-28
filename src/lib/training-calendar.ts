export const TRAINING_TIME_ZONE_COOKIE = "vinesh-training-time-zone";
const weekdayIndexes: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function isSupportedTimeZone(
  value: string | undefined,
): value is string {
  if (!value) return false;

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}

export function persistTrainingTimeZone() {
  if (typeof document === "undefined") return false;

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!timeZone) return false;

  const encodedTimeZone = encodeURIComponent(timeZone);
  const current = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(TRAINING_TIME_ZONE_COOKIE + "="))
    ?.split("=")[1];

  if (current === encodedTimeZone) return false;

  document.cookie =
    TRAINING_TIME_ZONE_COOKIE +
    "=" +
    encodedTimeZone +
    "; Path=/; Max-Age=31536000; SameSite=Lax";
  return true;
}

export function localDayOfWeek(timeZone: string, now = new Date()) {
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
  }).format(now);

  return weekdayIndexes[weekday];
}

export function localWeekdayLabel(timeZone: string, now = new Date()) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
  }).format(now);
}

export function localWeekStart(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  const localDate = new Date(
    Date.UTC(value("year"), value("month") - 1, value("day")),
  );
  const mondayOffset = (localDate.getUTCDay() + 6) % 7;
  localDate.setUTCDate(localDate.getUTCDate() - mondayOffset);
  return localDate.toISOString().slice(0, 10);
}

/** Calendar date in the athlete's configured training time zone (YYYY-MM-DD). */
export function localDateKey(timeZone: string, value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function addDaysToDateKey(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Display a stored calendar date (YYYY-MM-DD) as "Dec 26" without shifting its day. */
export function shortDate(dateKey: string) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${dateKey}T12:00:00Z`));
}
