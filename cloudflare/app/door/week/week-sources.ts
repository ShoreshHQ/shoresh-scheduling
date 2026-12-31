/** What a week can start or copy from, by week, the newest first (ScheduleSourceList). */
import type { Sent } from "../shared/calls.ts";
import type { Here, Row } from "../shared/here.ts";
import { namedByPublish } from "../published/published-names.ts";
import { listed } from "../shared/version-rows.ts";

const IN_ORDER = ["Draft", "Published", "Version"];

/**
 * The program's other weeks' drafts of one screen, and every published schedule and version: Manual
 * Build's own week's too, but not Generated Schedule's, where bringing one back is Restore.
 */
export async function weekSources(
  { camp, setup, schedules }: Here,
  { programId, weekId }: Sent,
  screen: "Generated" | "Manual"
): Promise<Row[]> {
  const saved = new Map(listed(camp).map((one) => [one.id, one]));
  const newestFirst = [...saved.keys()];
  const all = (await schedules()).filter(
    (one) =>
      one.program === programId &&
      (one.status === "Draft"
        ? one.origin === screen && one.week !== weekId
        : screen === "Manual" || one.week !== weekId)
  );
  return (await setup(programId)).weeks.flatMap((week) =>
    all
      .filter((one) => one.week === week.id)
      .sort(
        (a, b) =>
          IN_ORDER.indexOf(a.status) - IN_ORDER.indexOf(b.status) ||
          newestFirst.indexOf(a.id) - newestFirst.indexOf(b.id)
      )
      .map((one) => {
        const facts = saved.get(one.id);
        return {
          id: one.id,
          weekName: week.name,
          name: one.name ?? "Generated Schedule",
          isVersion: one.status === "Version",
          isPublished: one.status === "Published",
          savedAt: facts?.savedAt ?? null,
          namedByPublish: facts !== undefined && namedByPublish(facts)
        };
      })
  );
}
