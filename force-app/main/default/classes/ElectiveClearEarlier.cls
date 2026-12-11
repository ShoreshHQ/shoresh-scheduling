/**
 * What end-of-season Clear says of seats still being worked on that were left on a schedule their
 * week had published before (ELECT-2.12; repo ADR 0018 choice 64): no screen opens those, so it
 * gives the steps that reach them, as the week stands now. Publish alone does nothing while the
 * draft is as it was published, so a week with something published is unpublished first; one with
 * nothing published has no Unpublish, so none is named. For ElectiveClearReading, in user mode:
 * one query, and only when there are such seats.
 */
public with sharing class ElectiveClearEarlier {
  /** Fills each week's workingEarlierWhy, from the season's runs and its weeks by Id. */
  public static void explain(
    List<ElectiveRun__c> runs,
    Map<Id, ElectiveClear.WeekCounts> weeks
  ) {
    Map<String, List<ElectiveRun__c>> byPlace = new Map<String, List<ElectiveRun__c>>();
    Set<Id> weekIds = new Set<Id>();
    for (ElectiveRun__c run : runs) {
      if (
        run.Status__c == ElectiveClear.COMMITTED &&
        PublishedRuns.onEarlier(run.Schedule__r)
      ) {
        String place = placeOf(run.Week__c, run.Schedule__r.Program__c);
        if (!byPlace.containsKey(place)) {
          byPlace.put(place, new List<ElectiveRun__c>());
        }
        byPlace.get(place).add(run);
        weekIds.add(run.Week__c);
      }
    }
    if (byPlace.isEmpty()) {
      return;
    }
    Set<String> has = statusesIn(weekIds);
    for (String place : byPlace.keySet()) {
      ElectiveClear.WeekCounts week = weeks.get(byPlace.get(place)[0].Week__c);
      week.workingEarlierWhy.add(why(byPlace.get(place), week.name, has));
    }
  }

  /** The weeks' drafts and published schedules: each one's place and status. */
  private static Set<String> statusesIn(Set<Id> weekIds) {
    Set<String> result = new Set<String>();
    for (Schedule__c schedule : [
      SELECT Week__c, Program__c, Status__c
      FROM Schedule__c
      WHERE
        Week__c IN :weekIds
        AND Status__c IN (:ManualDrafts.DRAFT, :SchedulePublish.PUBLISHED)
      WITH USER_MODE
    ]) {
      result.add(
        placeOf(schedule.Week__c, schedule.Program__c) + schedule.Status__c
      );
    }
    return result;
  }

  private static String why(
    List<ElectiveRun__c> runs,
    String week,
    Set<String> has
  ) {
    String place = placeOf(runs[0].Week__c, runs[0].Schedule__r.Program__c);
    List<String> names = new List<String>();
    for (ElectiveRun__c run : runs) {
      names.add(run.Name);
    }
    List<String> steps = new List<String>();
    // Neither screen publishes or unpublishes a week that isn't built on it.
    String named = week;
    if (!has.contains(place + ManualDrafts.DRAFT)) {
      steps.add('build ' + week);
      named = 'it';
    }
    steps.add(
      has.contains(place + SchedulePublish.PUBLISHED)
        ? 'unpublish ' + named + ' and publish it again'
        : 'publish ' + named
    );
    steps.add('finalize');
    steps.add('clear.');
    String fix = String.join(steps, ', then ');
    return ElectiveClear.stillWorkedOn(
      names,
      ', on an earlier published schedule.',
      fix.left(1).toUpperCase() + fix.substring(1)
    );
  }

  private static String placeOf(Id weekId, Id programId) {
    return weekId + ':' + programId + ':';
  }
}
