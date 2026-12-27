/**
 * The camp's clock (CORE-6.11): every time a screen says (an import, a version saved) is in the
 * camp's time zone, as its dates already are (MEMO-7.2), so one list never mixes two clocks. A
 * camp with no time zone set says it on the person's own Salesforce clock, the one Apex's CampClock
 * falls back to, so a version's name and the Published menu agree (word walk W6: they were three
 * hours apart on this computer's clock). Times already written into a saved version's name stay as
 * written.
 *
 * Held here rather than passed to every line that says a time: set each time a season is read
 * (c/importEngine nameDaysFor, from the setup's campTimeZone), as c/dayNames is.
 * Apex's CampClock does the same for the server.
 */
import USER_ZONE from "@salesforce/i18n/timeZone";

let zone;

/** The camp's time zone ("America/New_York"); nothing given, the person's own Salesforce clock. */
export function setCampZone(timeZone) {
  zone = timeZone || undefined;
}

/** The zone to say a time in, for Intl and lightning-formatted-date-time's time-zone. */
export function campZone() {
  return zone || USER_ZONE || undefined;
}

/**
 * Minutes past midnight from a time block's time (Salesforce's milliseconds) or a plan's "HH:mm"
 * (seconds and the rest after it are ignored); anything else, null.
 */
export function minutesOf(value) {
  if (typeof value === "number") {
    return Math.round(value / 60000);
  }
  const match = /^(\d{1,2}):(\d{2})/.exec(value || "");
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}
