/**
 * Server side of the schedule page: a program's versions for a week, opening one to view in the
 * daily, group, and activity views (with the special days and events it shows: ADR 0014 slice 5),
 * and renaming it. Cells cannot be changed here (slice 4a).
 * Every query runs in user mode and every write uses user-mode DML.
 */
public with sharing class SchedulesController {
  public static final Integer NAME_LIMIT = 80;

  @AuraEnabled
  public static List<ScheduleViews.VersionRow> getVersions(
    Id programId,
    Id weekId
  ) {
    TermsGate.require();
    try {
      return ScheduleViews.versions(programId, weekId);
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
  }

  /** The Saved versions page's list: the week's versions and its published schedule (PUB-6.11). */
  @AuraEnabled
  public static List<ScheduleViews.VersionRow> getSavedSchedules(
    Id programId,
    Id weekId
  ) {
    TermsGate.require();
    try {
      return ScheduleViews.versionsAndPublished(programId, weekId);
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
  }

  @AuraEnabled
  public static ScheduleViews.ScheduleView openSchedule(Id scheduleId) {
    TermsGate.require();
    return openSchedules(new List<Id>{ scheduleId })[0];
  }

  /**
   * Several schedules as openSchedule opens each, in order, read together (a week's published
   * programs, AgentWeekView): the same queries however many.
   */
  public static List<ScheduleViews.ScheduleView> openSchedules(
    List<Id> scheduleIds
  ) {
    List<ScheduleViews.ScheduleView> views;
    try {
      views = ScheduleViews.openAllWithSpecials(scheduleIds);
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
    if (views.contains(null)) {
      throw ScreenErrors.of(ScreenErrorWords.SCHEDULE_NOT_FOUND);
    }
    return views;
  }

  /** Gives a schedule (a version) a new name. */
  @AuraEnabled
  public static void renameSchedule(Id scheduleId, String name) {
    TermsGate.require();
    List<Schedule__c> found = [
      SELECT Id, Program__r.Season__r.Camp__c
      FROM Schedule__c
      WHERE Id = :scheduleId
      WITH USER_MODE
    ];
    if (found.isEmpty()) {
      throw ScreenErrors.of(ScreenErrorWords.SCHEDULE_NOT_FOUND);
    }
    String trimmed = checkedName(name, found[0].Program__r.Season__r.Camp__c);
    // A published schedule, or one kept as history, can be renamed here and only here.
    PublishedGuard.allow();
    try {
      UserModeWrites.save(
        new List<SObject>{ new Schedule__c(Id = scheduleId, Name = trimmed) }
      );
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    } finally {
      PublishedGuard.done();
    }
  }

  /** The name without spaces around it; refused if blank or too long (Save version uses it too). */
  public static String checkedName(String name, Id campId) {
    String trimmed = name == null ? '' : name.trim();
    if (trimmed.length() == 0) {
      throw ScreenErrors.of(
        'Give the ' +
          CampLabels.forCamp(campId).singularInSentence('Version') +
          ' a name.'
      );
    }
    if (trimmed.length() > NAME_LIMIT) {
      throw ScreenErrors.of(
        'Keep the name to ' + NAME_LIMIT + ' characters or fewer.'
      );
    }
    return trimmed;
  }
}
