import type { CampWeek } from "../../screens/records/records.ts";

/**
 * The camp with each elective set's id made to look like a Salesforce one, which is how today's
 * JavaScript engine tells a set placed on the grid from one noted by name (lwc/engine/checks.js,
 * PLACED_ELECTIVE: 15 or 18 letters and digits). The records take any id; this is only so that a
 * replacement camp, with whatever ids it has, is not turned away by the old engine for that alone.
 */
export function withSalesforceIds(camp: CampWeek): CampWeek {
  let text = JSON.stringify(camp);
  camp.electiveSets.forEach(({ id }, at) => {
    text = text.replaceAll(
      JSON.stringify(id),
      JSON.stringify(`a0K5g00000Set${String(at).padStart(2, "0")}`)
    );
  });
  return JSON.parse(text) as CampWeek;
}
