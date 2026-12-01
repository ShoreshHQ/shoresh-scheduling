/**
 * A list or worksheet import saves only while the season's setup is as its review read it
 * (CORE-6.26, CORE-6.29): the setup read gives its stamp (AgentImportStamp, SeasonSetupReader),
 * the save hands it back, and with the season locked a different stamp, or none, is refused,
 * nothing saved.
 */
public with sharing class ImportSeen {
  /** What a list or worksheet save changed since its review says. */
  public static final String CHANGED = 'Changed by someone else since you opened the file: the review now shows the setup as it is. Look it over and save again.';
  /** The setup changed since the review was read: nothing was saved (a conflict, API-1.177). */
  public class ChangedException extends ChangedSinceException {
  }

  /** Refused unless the season's setup still has the stamp seen (the season already locked). */
  public static void refuseChanged(Id seasonId, Id campId, String seen) {
    if (!SeenSaves.stamp(AgentImportStamp.of(seasonId, campId), seen)) {
      throw new ChangedException(CHANGED);
    }
  }
}
