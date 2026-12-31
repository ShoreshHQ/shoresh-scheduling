/** What Publish calls a week's published schedule, and one it no longer is (PublishedRows). */
import type { Week } from "../shared/here.ts";
import type { Listed } from "../shared/version-rows.ts";
import { labelsOf } from "../shared/words.ts";

/** The camp's own word for it. */
export const publishedName = (week: Week): string =>
  String(
    labelsOf(week).find(({ term }) => term === "PublishedSchedule")?.singular
  );

/**
 * "Published Oct 18, 2:40 PM": when it was published, on the person's own clock (a made-up camp has
 * no time zone), 24 hours where theirs is. The same moment always gives the same name.
 */
export function historyName(publishedAt: string): string {
  const { hour12 } = new Intl.DateTimeFormat(undefined, {
    hour: "numeric"
  }).resolvedOptions();
  const said = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: hour12 === false ? "h23" : "h12"
  }).format(new Date(publishedAt));
  // A plain space before AM, whatever the browser writes; and "9:05", never "09:05".
  return `Published ${said.replace(/\s/g, " ").replace(/ 0(\d:)/, " $1")}`;
}

/** Still named by when it was published, so the lists don't say it again. */
export const namedByPublish = ({
  name,
  publishedAt
}: Pick<Listed, "name" | "publishedAt">): boolean =>
  publishedAt !== null && name === historyName(publishedAt);

/** The name it keeps once it is no longer the published schedule: its own, if someone gave it one. */
export const nameInHistory = (
  { name, publishedAt }: Listed,
  week: Week
): string | null =>
  publishedAt !== null &&
  name?.toLowerCase() === publishedName(week).toLowerCase()
    ? historyName(publishedAt)
    : name;
