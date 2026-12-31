/**
 * What end-of-season Clear says of seats still being worked on that were left on a schedule their
 * week had published before (ELECT-2.12; repo ADR 0018 choice 64): no screen opens those, so it
 * gives the steps that reach them, as the week stands now. Publish alone does nothing while the
 * draft is as it was published, so a week with something published is unpublished first; one with
 * nothing published has no Unpublish, so none is named. In a season of several programs the week is
 * named with the seats' program, "Week 1 (Teens)": each publishes its own; so is what an AI reads of
 * the seats (workingEarlierRead). For ElectiveClearReading, in user mode: two queries, and only
 * when there are such seats.
 */
public with sharing class ElectiveClearEarlier {
  /** Fills each week's workingEarlierWhy, from the season's runs and its weeks by Id. */
  public static void explain(
    List<ElectiveRun__c> runs,
    Map<Id, ElectiveClear.WeekCounts> weeks,
    Id seasonId
  ) {
    Set<Id> weekIds = new Set<Id>();
    for (ElectiveRun__c run : runs) {
      if (isEarlier(run)) {
        weekIds.add(run.Week__c);
      }
    }
    if (weekIds.isEmpty()) {
      return;
    }
    List<Earlier> found = earlierOf(
      runs,
      statusesIn(weekIds),
      programsNamed(seasonId)
    );
    for (Earlier each : found) {
      ElectiveClear.WeekCounts week = weeks.get(each.runs[0].Week__c);
      String named =
        week.name + (each.program == null ? '' : ' (' + each.program + ')');
      week.workingEarlierWhy.add(why(each, named));
      week.workingEarlierRead.addAll(read(each.runs, each.program));
    }
  }

  /** Seats still being worked on, left on a schedule their week had published before. */
  private static Boolean isEarlier(ElectiveRun__c run) {
    return run.Status__c == ElectiveClear.COMMITTED &&
      PublishedRuns.onEarlier(run.Schedule__r);
  }

  /**
   * One week and program's runs on an earlier published schedule, with its program's name (null:
   * a season of one program), and whether its week is built first and unpublished first.
   */
  @TestVisible
  private class Earlier {
    @TestVisible
    private List<ElectiveRun__c> runs = new List<ElectiveRun__c>();
    @TestVisible
    private String program;
    @TestVisible
    private Boolean build;
    @TestVisible
    private Boolean unpublish;
  }

  /**
   * The runs on an earlier published schedule by week and program, each place where its first
   * run is in the runs given (never a map's order): a pure rule, from what explain read. has:
   * statusesOf the weeks' schedules; ofProgram: namedOf the season's programs.
   */
  @TestVisible
  private static List<Earlier> earlierOf(
    List<ElectiveRun__c> runs,
    Set<String> has,
    Map<Id, String> ofProgram
  ) {
    Map<String, Earlier> byPlace = new Map<String, Earlier>();
    List<Earlier> result = new List<Earlier>();
    for (ElectiveRun__c run : runs) {
      if (!isEarlier(run)) {
        continue;
      }
      String place = placeOf(run.Week__c, run.Schedule__r.Program__c);
      Earlier each = byPlace.get(place);
      if (each == null) {
        each = new Earlier();
        each.program = ofProgram.get(run.Schedule__r.Program__c);
        // Neither screen publishes or unpublishes a week that isn't built on it.
        each.build = !has.contains(place + ManualDrafts.DRAFT);
        each.unpublish = has.contains(place + SchedulePublish.PUBLISHED);
        byPlace.put(place, each);
        result.add(each);
      }
      each.runs.add(run);
    }
    return result;
  }

  /** The runs as an AI reads them, with their program (null: a season of one program). */
  private static List<String> read(List<ElectiveRun__c> runs, String program) {
    String said =
      ' (' +
      (program == null ? '' : program + ', ') +
      'on an earlier published schedule)';
    List<String> result = new List<String>();
    for (ElectiveRun__c run : runs) {
      result.add(run.Name + said);
    }
    return result;
  }

  /** Each program's name by Id, to say after a week's: none in a season of one program. */
  private static Map<Id, String> programsNamed(Id seasonId) {
    return namedOf(
      [
        SELECT Id, Name
        FROM Program__c
        WHERE Season__c = :seasonId
        WITH USER_MODE
      ]
    );
  }

  /** The season's programs' names by Id; none when it has only one. */
  @TestVisible
  private static Map<Id, String> namedOf(List<Program__c> programs) {
    Map<Id, String> result = new Map<Id, String>();
    for (Program__c program : programs) {
      result.put(program.Id, program.Name);
    }
    return result.size() > 1 ? result : new Map<Id, String>();
  }

  /** The weeks' drafts and published schedules: each one's place and status. */
  private static Set<String> statusesIn(Set<Id> weekIds) {
    return statusesOf(
      [
        SELECT Week__c, Program__c, Status__c
        FROM Schedule__c
        WHERE
          Week__c IN :weekIds
          AND Status__c IN (:ManualDrafts.DRAFT, :SchedulePublish.PUBLISHED)
        WITH USER_MODE
      ]
    );
  }

  /** Each schedule's place and status, as earlierOf looks them up. */
  @TestVisible
  private static Set<String> statusesOf(List<Schedule__c> schedules) {
    Set<String> result = new Set<String>();
    for (Schedule__c schedule : schedules) {
      result.add(
        placeOf(schedule.Week__c, schedule.Program__c) + schedule.Status__c
      );
    }
    return result;
  }

  private static String why(Earlier each, String week) {
    List<String> names = new List<String>();
    for (ElectiveRun__c run : each.runs) {
      names.add(run.Name);
    }
    List<String> steps = new List<String>();
    String named = week;
    if (each.build) {
      steps.add('build ' + week);
      named = 'it';
    }
    steps.add(
      each.unpublish
        ? 'unpublish ' + named + ' and publish it again'
        : 'publish ' + named
    );
    steps.add('finalize');
    steps.add('clear.');
    String fix = String.join(steps, ', then ');
    return ElectiveClearRefusals.stillWorkedOn(
      names,
      ', on an earlier published schedule.',
      fix.left(1).toUpperCase() + fix.substring(1)
    );
  }

  private static String placeOf(Id weekId, Id programId) {
    return weekId + ':' + programId + ':';
  }
}
