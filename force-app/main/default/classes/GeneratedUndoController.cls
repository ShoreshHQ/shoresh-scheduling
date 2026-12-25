/**
 * Start over's or Rebuild's Undo on Generated Schedule: the version the build kept becomes the
 * week again, as Restore does it (GeneratedScheduleController.restoreVersion), the week kept first
 * named after what was pressed, "Before Undo", not "Before Restore" (word walk W6).
 */
public with sharing class GeneratedUndoController {
  /** As restoreVersion: what had no room, or null when someone saved the week since. */
  @AuraEnabled
  public static List<String> undoBuild(
    Id scheduleId,
    Id versionId,
    String seenRevisions
  ) {
    TermsGate.require();
    try {
      return ManualVersions.undoInto(
        GeneratedDrafts.lockedToEdit(scheduleId),
        versionId,
        seenRevisions
      );
    } catch (ManualVersions.ChangedSinceException e) {
      return null;
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }
}
