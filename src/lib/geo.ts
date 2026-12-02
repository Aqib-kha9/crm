/**
 * Calculates great-circle distance in meters between two GPS coordinates
 * using the Haversine formula.
 */
export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000; // Earth radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Formats YYYY-MM-DD in IST (+05:30) or configured timezone offset so daily
 * attendance keys stay consistent across Vercel UTC serverless instances.
 */
export function getLocalDateKey(date = new Date(), tzOffsetMinutes = 330): string {
  const shifted = new Date(date.getTime() + tzOffsetMinutes * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

/**
 * Returns minutes since midnight in the target timezone (default IST +05:30).
 */
export function getMinutesSinceMidnight(
  date = new Date(),
  tzOffsetMinutes = 330
): number {
  const shifted = new Date(date.getTime() + tzOffsetMinutes * 60 * 1000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

export function parseTimeHHMM(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 9 * 60 + 30;
  return h * 60 + m;
}
