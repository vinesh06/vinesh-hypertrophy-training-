import { cookies } from "next/headers";
import { isSupportedTimeZone, TRAINING_TIME_ZONE_COOKIE } from "./training-calendar";

export async function userTrainingTimeZone() {
  const cookieStore = await cookies();
  const storedValue = cookieStore.get(TRAINING_TIME_ZONE_COOKIE)?.value;
  let value: string | undefined;

  try {
    value = storedValue ? decodeURIComponent(storedValue) : undefined;
  } catch {
    value = undefined;
  }

  return isSupportedTimeZone(value) ? value : "UTC";
}
