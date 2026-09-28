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

export function isSupportedTimeZone(value: string | undefined): value is string {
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

  document.cookie = TRAINING_TIME_ZONE_COOKIE + "=" + encodedTimeZone + "; Path=/; Max-Age=31536000; SameSite=Lax";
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
