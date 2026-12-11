/**
 * A week's published schedules as Publish and Unpublish change them (SchedulePublish; ADR 0008
 * part 5), with the elective seats worked against them (PublishedRuns, ELECT-2.12): found and
 * locked, the newest of them, and kept as history. Runs in user mode, the seats' move aside.
 */
public with sharing class PublishedRows {
  public final List<Schedule__c> schedules;
  public final PublishedRuns seatRuns;

  private PublishedRows(List<Schedule__c> schedules, PublishedRuns seatRuns) {
    this.schedules = schedules;
    this.seatRuns = seatRuns;
  }

  /** The week's published schedule, or null for none. */
  public Schedule__c current() {
    return newest(schedules);
  }

  /**
   * Unpublish: the published schedules kept as history (keepAsHistory), their elective seats on
   * the draft the week was published from (the one on screen with that one gone): all or nothing.
   * The elective sets whose seats stayed, the draft having its own (PublishedRuns.moveTo).
   */
  public Set<Id> unpublish(Schedule__c draft, String publishedName) {
    Savepoint beforeUnpublish = Database.setSavepoint();
    PublishedGuard.allow();
    try {
      keepAsHistory(schedules, publishedName, CampClock.zoneOfDraft(draft));
      return seatRuns.moveTo(PublishedRuns.draftOf(current(), draft));
    } catch (Exception e) {
      Database.rollback(beforeUnpublish);
      throw e;
    } finally {
      PublishedGuard.done();
    }
  }

  /**
   * Every published schedule of the week (one, unless some were made another way), locked until
   * this publish or unpublish ends, then their elective seats as they are now (PublishedRuns.hold
   * held them first). Salesforce allows no ORDER BY with a lock, so the newest is found here.
   */
  public static PublishedRows locked(Schedule__c draft) {
    List<Schedule__c> schedules = [
      SELECT
        Id,
        Name,
        PublishedAt__c,
        PublishedBy__r.Name,
        Origin__c,
        CreatedDate,
        SourceSchedule__r.Id,
        SourceSchedule__r.Status__c,
        SourceSchedule__r.Origin__c
      FROM Schedule__c
      WHERE
        Program__c = :draft.Program__c
        AND Week__c = :draft.Week__c
        AND Status__c = :SchedulePublish.PUBLISHED
      WITH USER_MODE
      LIMIT 200
      FOR UPDATE
    ];
    return new PublishedRows(schedules, PublishedRuns.of(draft, schedules));
  }

  /** The newest of them (latest made; the higher Id on a tie), or null for none. */
  public static Schedule__c newest(List<Schedule__c> schedules) {
    Schedule__c result = null;
    for (Schedule__c schedule : schedules) {
      if (
        result == null ||
        schedule.CreatedDate > result.CreatedDate ||
        (schedule.CreatedDate == result.CreatedDate &&
        String.valueOf(schedule.Id).compareTo(String.valueOf(result.Id)) > 0)
      ) {
        result = schedule;
      }
    }
    return result;
  }

  /**
   * The week's published schedules become history: versions that keep when they were published,
   * and give up the key. One still named as Publish named it (publishedName, the camp's word) is
   * named by when it was published (Greg, 2026-10-19): "Published Oct 18, 2:40 PM". One someone
   * renamed keeps their name. Within PublishedGuard.allow().
   */
  public static void keepAsHistory(
    List<Schedule__c> published,
    String publishedName,
    String zone
  ) {
    List<Schedule__c> history = new List<Schedule__c>();
    for (Schedule__c old : published) {
      // One published before publishing was built (Status only) keeps when it was made.
      Datetime publishedAt = old.PublishedAt__c == null
        ? old.CreatedDate
        : old.PublishedAt__c;
      Schedule__c kept = new Schedule__c(
        Id = old.Id,
        Status__c = ManualVersions.VERSION,
        PublishedAt__c = publishedAt,
        PublishKey__c = null
      );
      if (old.Name == publishedName) {
        kept.Name = historyName(publishedAt, zone);
      }
      history.add(kept);
    }
    Database.update(history, AccessLevel.USER_MODE);
  }

  /**
   * "Published Oct 18, 2:40 PM": when it was published, on the camp's clock (CORE-6.11; the
   * person's own where the camp has none), as the screen shows "Published Oct 18, 2:40 PM" beside
   * Publish (short month, day, hour and minutes; a 24-hour clock where the user's locale uses
   * one). The same moment always gives the same name.
   */
  public static String historyName(Datetime publishedAt, String zone) {
    // The user's locale writes 1 PM as "13" only on a 24-hour clock.
    Boolean twentyFourHour = Datetime.newInstance(2000, 1, 1, 13, 5, 0)
      .format()
      .contains('13');
    return 'Published ' +
      CampClock.say(
        publishedAt,
        twentyFourHour ? 'MMM d, H:mm' : 'MMM d, h:mm a',
        zone
      );
  }

  /**
   * Still named as it was kept (historyName, on the camp's clock, or the person's own for a name
   * written before CORE-6.11, which stays as written): the name already says it was published and
   * when, so Versions and Start from another week don't say it again. One someone renamed is not.
   * The camp's clock is read only for a name that could be one (no read for the rest).
   */
  public static Boolean namedByPublish(Schedule__c schedule, Id programId) {
    if (schedule.PublishedAt__c == null) {
      return false;
    }
    String written = historyName(schedule.PublishedAt__c, null);
    if (schedule.Name == written) {
      return true;
    }
    return schedule.Name.substringBefore(' ') == written.substringBefore(' ') &&
      schedule.Name ==
      historyName(schedule.PublishedAt__c, CampClock.zoneOfProgram(programId));
  }
}
