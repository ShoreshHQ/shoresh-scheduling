/**
 * An import saves only while the season's setup is as its review read it (CORE-6.26, CORE-6.29,
 * CORE-6.33): the setup read gives its stamp (AgentImportStamp, SeasonSetupReader), the save hands
 * it back, and with the season locked a different stamp, or none, is refused, nothing saved.
 */
public with sharing class ImportSeen {
  /** What an import's save changed since its review says. */
  public static final String CHANGED = 'Changed by someone else since you opened the file: the review now shows the setup as it is. Look it over and save again.';
  /** The setup changed since the review was read: nothing was saved (a conflict, API-1.177). */
  public class ChangedException extends ChangedSinceException {
  }

  /** Refused unless the season's setup still has the stamp seen (the season already locked). */
  public static void refuseChanged(Id seasonId, Id campId, String seen) {
    refuseUnless(AgentImportStamp.of(seasonId, campId), seen);
  }

  /**
   * Import last year's (CORE-6.33): refused unless the setup, the weeks' schedules and special
   * days' plans still have the stamp seen (AgentImportStamp.withSchedules; the season already
   * locked).
   */
  public static void refuseChangedLastYear(
    Id seasonId,
    Id campId,
    String seen
  ) {
    refuseUnless(AgentImportStamp.withSchedules(seasonId, campId), seen);
  }

  private static void refuseUnless(String now, String seen) {
    if (!SeenSaves.stamp(now, seen)) {
      throw new ChangedException(CHANGED);
    }
  }
}
