/**
 * What a special day's or event's plan is, and whether it may be saved over (SPECIAL-6.4,
 * SPECIAL-6.5): the one answer every save of a plan (SpecialPlans.write and the page's own saves)
 * and Roots' brief (SpecialItems) go by.
 */
public with sharing class SpecialPlanState {
  // The plans whose person said yes, this request, to replacing what can't be read (saidYes).
  private static final Set<Id> YES = new Set<Id>();

  /**
   * The person's yes to the question that said why the plan can't be read (seen: that why, as the
   * question showed it): true, and kept for the save, only when it is for the plan as it is now.
   * Only their Clear or import asks it (clearingSaid, importingSaid).
   */
  public static Boolean saidYes(SpecialPlans.Plan plan, String seen) {
    if (plan?.problem == null || !plan.problem.equals(seen)) {
      return false;
    }
    YES.add(plan.itemId);
    return true;
  }

  /** The save is over, done or not: no yes is kept past it (each save's own finally). */
  public static void forget(Id itemId) {
    YES.remove(itemId);
  }

  /**
   * Refused when the plan saved can't be read (SPECIAL-6.4): nothing is saved over it unasked, by
   * a cell, a time block or station, a clear or an import, from a screen or an AI, so what is
   * there is never lost unseen; only after the person's yes (saidYes).
   */
  public static void refuseUnreadable(SpecialPlans.Plan plan) {
    if (plan?.problem != null && !YES.contains(plan.itemId)) {
      throw new SchedulingException(unreadable(plan.problem));
    }
  }

  /**
   * The plan's parts as saved now, checked under the item's lock before a save (none: never saved,
   * nothing to lose): one that can't be read is refused unless the person said yes to replacing it;
   * a yes for one that can be read now is refused too (it changed since they were asked).
   */
  public static void require(List<ScheduleDay__c> saved, Id itemId) {
    String problem = saved.isEmpty()
      ? null
      : ScheduleDays.readDay(null, saved).problem;
    if (YES.remove(itemId)) {
      if (problem == null) {
        throw new ChangedSinceException(
          'This schedule was changed since you were asked about it. Nothing was saved.'
        );
      }
    } else if (problem != null) {
      throw new SchedulingException(unreadable(problem));
    }
  }

  /** The refusal's words. */
  public static String unreadable(String problem) {
    return 'This schedule could not be read: ' + problem + '.';
  }

  /**
   * The question before a Clear replaces a plan that can't be read, in the screen's own words
   * (shoreshSpecialSchedule handleClearUnreadable: its heading, then its lines).
   */
  public static String clearingSaid(String name, String problem) {
    return 'Clear ' +
      name +
      '? Its schedule can\'t be read: ' +
      problem +
      '. Clearing removes it and starts it over empty. This can\'t be undone.';
  }

  /**
   * The question before an import replaces a plan that can't be read, in the screen's own words
   * (shoreshSpecialSchedule sendImport: its heading, then its lines).
   */
  public static String importingSaid(String name, String problem) {
    return 'Replace ' +
      name +
      '\'s schedule? It can\'t be read: ' +
      problem +
      '. Importing replaces it with the file\'s. This can\'t be undone.';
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
