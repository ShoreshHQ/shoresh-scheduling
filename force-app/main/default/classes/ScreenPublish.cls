/**
 * A screen's Publish, Manual Build's and Generated Schedule's (their controllers' publish), and an
 * AI's, which is the same Publish handed the preview it made first in its request (AgentSchedules,
 * API-1.43): the week's elective seats held first (PublishedRuns), then the draft locked by its own
 * drafts class, then published (SchedulePublish). A refusal is said as the screen says it.
 */
public with sharing class ScreenPublish {
  /** Manual Build's. */
  public static SchedulePublish.Result manual(
    Id scheduleId,
    SchedulePublish.Preview seen
  ) {
    try {
      PublishedRuns.hold(scheduleId);
      return SchedulePublish.publish(ManualDrafts.locked(scheduleId), seen);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }

  /** Generated Schedule's. */
  public static SchedulePublish.Result generated(
    Id scheduleId,
    SchedulePublish.Preview seen
  ) {
    try {
      PublishedRuns.hold(scheduleId);
      return SchedulePublish.publish(
        GeneratedDrafts.lockedToEdit(scheduleId),
        seen
      );
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }
}
