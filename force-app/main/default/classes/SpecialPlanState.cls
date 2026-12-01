/**
 * What a special day's or event's plan is, and whether it may be saved over (SPECIAL-6.4,
 * SPECIAL-6.5): the one answer every save of a plan (SpecialPlans.write and the page's own saves)
 * and Roots' brief (SpecialItems) go by.
 */
public with sharing class SpecialPlanState {
  /**
   * Refused when the plan saved can't be read (SPECIAL-6.4): nothing is saved over it, by a cell,
   * a time block or station, a clear or an import, from a screen or an AI, so what is there is
   * never lost unseen. Every save of a plan goes through it (write), and each save says it first.
   */
  public static void refuseUnreadable(SpecialPlans.Plan plan) {
    if (plan?.problem != null) {
      throw new ShoreshException(unreadable(plan.problem));
    }
  }

  /** The same, for a plan's parts as saved now (none: never saved, nothing to lose). */
  public static void refuseUnreadable(List<ScheduleDay__c> saved) {
    if (saved.isEmpty()) {
      return;
    }
    SpecialPlans.Plan plan = new SpecialPlans.Plan();
    plan.problem = ScheduleDays.readDay(null, saved).problem;
    refuseUnreadable(plan);
  }

  /** The refusal's words. */
  public static String unreadable(String problem) {
    return 'This schedule could not be read: ' + problem + '.';
  }

  /**
   * What a plan is, as Roots and Special events show it (SPECIAL-6.5): "none" (nothing saved),
   * "unreadable", "empty" (saved, with nothing the director put in it: the fixed and recurring
   * activities it started with aren't, SpecialPlanEntries) or "planned".
   */
  public static String stateOf(SpecialPlans.Plan plan) {
    if (plan?.problem != null) {
      return 'unreadable';
    }
    if (plan?.grid == null) {
      return 'none';
    }
    return SpecialPlanEntries.hasEntries(plan.grid) ? 'planned' : 'empty';
  }
}
