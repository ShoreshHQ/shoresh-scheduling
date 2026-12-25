/**
 * Versions on Manual Build (desktop useSnapshots.js, VersionsDropdown.jsx; ADR 0008 §25): Save
 * version keeps the draft as it is now under a name; Restore copies a version of the same week
 * (from Manual Build or Generated Schedule, Greg's decision 9) into the draft, after keeping the
 * draft as it was as an automatic version ("Before Restore"), the desktop's way back; Delete
 * takes a version away. The draft is locked while any of these runs. Runs in user mode.
 * Generated Schedule's Versions use the same path (ADR 0010 "Choices (Versions)"): its screen
 * hands in its own locked draft (GeneratedDrafts.lockedToEdit), and a version keeps the option
 * the week was built with, so Restore brings it back.
 */
public with sharing class ManualVersions {
  public static final String VERSION = 'Version';
  public static final String SAVED_BY_HAND = 'SavedByHand';
  public static final String AUTO_SAVED = 'AutoSaved';
  public static final String BEFORE_RESTORE = 'Before Restore';
  // The week kept first when Undo brings back what a build kept (GeneratedUndoController).
  public static final String BEFORE_UNDO = 'Before Undo';
  // An imported week's version: its reason and its origin (Origin__c, read by the import guards).
  public static final String IMPORTED = 'Imported';

  /** Save version: the draft as it is now, kept under a name. Returns the version's Id. */
  public static Id save(Id draftId, String name) {
    return saveOf(ManualDrafts.locked(draftId), name);
  }

  /** The same, for a draft its screen has locked (Generated: GeneratedDrafts.lockedToEdit). */
  public static Id saveOf(Schedule__c draft, String name) {
    Id draftId = draft.Id;
    String named = SchedulesController.checkedName(
      name,
      draft.Program__r.Season__r.Camp__c
    );
    List<ScheduleDays.DayGrid> days = readable(ScheduleDays.read(draftId));
    Id versionId = newVersion(draft, named, SAVED_BY_HAND);
    writeDays(versionId, days);
    return versionId;
  }

  /** Restore refused: someone saved a day of the week since the screen read it. */
  public class ChangedSinceException extends Exception {
  }

  /**
   * Restore: the version's days become the draft's, after the draft as it was is kept as an
   * automatic version. seenRevisions: the week's revisions as the screen showed them
   * (ScheduleView.revisions); if anyone has saved a day since, nothing is changed
   * (ChangedSinceException), so a newer week is never replaced unseen. Returns a line for each
   * thing of the version's that had no room (ScheduleDays.notPlaced); almost always none.
   */
  public static List<String> restore(
    Id draftId,
    Id versionId,
    String seenRevisions
  ) {
    return restoreInto(ManualDrafts.locked(draftId), versionId, seenRevisions);
  }

  /**
   * The same, into a draft its screen has locked (Generated: GeneratedDrafts.lockedToEdit). The
   * version's days come as they are, locks included (ADR 0010 §32, §43); a Generated draft also
   * takes the version's option when it has one. A version Generated Schedule didn't build (Manual
   * Build's or an imported one) restored into a Generated draft comes in with its placed cells
   * locked: each was a hand choice, and a hand choice is a lock (Greg, 2026-10-19; ADR 0010 §50).
   */
  public static List<String> restoreInto(
    Schedule__c draft,
    Id versionId,
    String seenRevisions
  ) {
    return new Restoring(BEFORE_RESTORE).into(draft, versionId, seenRevisions);
  }

  /**
   * Undo of a build (GeneratedUndoController): restoreInto, the week kept first named after what
   * was pressed, "Before Undo" (word walk W6).
   */
  public static List<String> undoInto(
    Schedule__c draft,
    Id versionId,
    String seenRevisions
  ) {
    return new Restoring(BEFORE_UNDO).into(draft, versionId, seenRevisions);
  }

  /** Restore or Undo: the version brought back, the week as it was kept first as keptAs. */
  private with sharing class Restoring {
    // BEFORE_RESTORE, or BEFORE_UNDO.
    private String keptAs;

    Restoring(String keptAs) {
      this.keptAs = keptAs;
    }

    List<String> into(Schedule__c draft, Id versionId, String seenRevisions) {
      Id draftId = draft.Id;
      Schedule__c version = ManualVersions.versionOf(versionId, draft);
      List<ScheduleDays.DayGrid> current = ScheduleDays.read(draftId);
      if (
        !WeekTickets.stillAsSeen(
          WeekTickets.Change.WHOLE_WEEK,
          WeekTickets.stamp(current),
          seenRevisions
        )
      ) {
        throw new ManualVersions.ChangedSinceException();
      }
      List<ScheduleDays.DayGrid> restored = ManualVersions.readable(
        ScheduleDays.read(version.Id)
      );
      ManualVersions.lockHandChoices(draft, version, restored);
      Savepoint beforeRestore = Database.setSavepoint();
      try {
        if (!current.isEmpty()) {
          Id kept = ManualVersions.newVersion(
            draft,
            keptAs,
            ManualVersions.AUTO_SAVED
          );
          ManualVersions.writeDays(kept, ManualVersions.readable(current));
        }
        Map<Date, Integer> revisions = new Map<Date, Integer>();
        for (ScheduleDays.DayGrid day : current) {
          revisions.put(day.day, day.revision);
          NotPlacedUnsaid.isGone(draftId, day.day);
        }
        List<ScheduleDaySaves.DaySave> saves = new List<ScheduleDaySaves.DaySave>();
        Set<Date> restoredDays = new Set<Date>();
        for (ScheduleDays.DayGrid day : restored) {
          ScheduleDaySaves.DaySave save = new ScheduleDaySaves.DaySave(
            day.day,
            day.grid,
            revisions.get(day.day)
          );
          // The version's rainy-day marks come back with its cells, as the desktop's flags do
          // (toSnapshotSlot); "Before rainy Monday" has none from that Monday, so it is still the
          // way back from a rainy day (repo docs/adr/0019 choice 9).
          save.rain = day.rain;
          saves.add(save);
          restoredDays.add(day.day);
        }
        // The version's days come back as they were, a day its week has since lost included
        // (a "Before update" of a shortened week, WEEK-6.6): it shows as no longer a day of the
        // week, and Update to match setup takes it off again, never dropped unseen.
        ScheduleDaySaves.writeAsItWas(draftId, saves);
        // A day the version doesn't have goes from the draft too: the draft is the version now.
        Database.delete(
          [
            SELECT Id
            FROM ScheduleDay__c
            WHERE Schedule__c = :draftId AND Date__c NOT IN :restoredDays
            WITH USER_MODE
          ],
          true,
          AccessLevel.USER_MODE
        );
        ManualVersions.takeOption(draft, version);
        return ScheduleDays.notPlaced(restored);
      } catch (Exception e) {
        Database.rollback(beforeRestore);
        throw e;
      }
    }
  }

  /**
   * Delete: a version of the draft's week goes for good (its days with it). One that was the
   * week's published schedule once is kept as history (wiki decision 0002), and refused.
   */
  public static void remove(Id draftId, Id versionId) {
    removeFrom(ManualDrafts.locked(draftId), versionId);
  }

  /** The same, from a draft its screen has locked (Generated: GeneratedDrafts.lockedToEdit). */
  public static void removeFrom(Schedule__c draft, Id versionId) {
    Schedule__c version = versionOf(versionId, draft);
    if (version.PublishedAt__c != null) {
      CampLabels labels = CampLabels.forCamp(
        draft.Program__r.Season__r.Camp__c
      );
      throw new SchedulingException(
        '"' +
          version.Name +
          '" was the ' +
          labels.singularInSentence('PublishedSchedule') +
          ', which is kept as history, so it can\'t be deleted.'
      );
    }
    Database.delete(version, true, AccessLevel.USER_MODE);
  }

  /** A version of the draft's program and week, or refused. */
  private static Schedule__c versionOf(Id versionId, Schedule__c draft) {
    List<Schedule__c> found = [
      SELECT
        Id,
        Name,
        Status__c,
        Program__c,
        Week__c,
        PublishedAt__c,
        EngineOption__c,
        Origin__c
      FROM Schedule__c
      WHERE Id = :versionId
      WITH USER_MODE
      FOR UPDATE
    ];
    CampLabels labels = CampLabels.forCamp(draft.Program__r.Season__r.Camp__c);
    if (
      found.isEmpty() ||
      found[0].Status__c != VERSION ||
      found[0].Program__c != draft.Program__c ||
      found[0].Week__c != draft.Week__c
    ) {
      throw new SchedulingException(
        'That ' +
          labels.singularInSentence('Version') +
          ' was not found. It may have been deleted.'
      );
    }
    return found[0];
  }

  /**
   * An automatic version of the draft's days as they are, their rainy-day marks too (Update to
   * match setup keeps one before it takes away a director's placement; Rebuild, Try another and
   * Start over before they replace the week). Refused if a day can't be read.
   */
  public static Id keepAutomatically(
    Schedule__c draft,
    String name,
    List<ScheduleDays.DayGrid> days
  ) {
    Id kept = newVersion(draft, name, AUTO_SAVED);
    writeDays(kept, readable(days));
    return kept;
  }

  /** Every day, refused if any can't be read (it couldn't be copied as it is). */
  private static List<ScheduleDays.DayGrid> readable(
    List<ScheduleDays.DayGrid> days
  ) {
    for (ScheduleDays.DayGrid day : days) {
      if (day.grid == null) {
        throw new SchedulingException(
          'A day could not be read (' +
            day.problem +
            '), so nothing was changed.'
        );
      }
    }
    return days;
  }

  /**
   * The days written into a version, as they are, their rainy-day marks too (the desktop's
   * versions keep each cell's flags, toSnapshotSlot; repo docs/adr/0019 choice 9). Also how a
   * change through an agent keeps the week first (AgentWeeks).
   */
  public static void writeDays(Id versionId, List<ScheduleDays.DayGrid> days) {
    List<ScheduleDaySaves.DaySave> saves = new List<ScheduleDaySaves.DaySave>();
    for (ScheduleDays.DayGrid day : days) {
      ScheduleDaySaves.DaySave save = new ScheduleDaySaves.DaySave(
        day.day,
        day.grid,
        null
      );
      save.rain = day.rain;
      saves.add(save);
    }
    ScheduleDaySaves.writeAsItWas(versionId, saves);
  }

  /** A new version of the draft's week (no days yet), for a reason (AgentWeeks too). */
  public static Id newVersion(Schedule__c draft, String name, String reason) {
    Schedule__c version = new Schedule__c(
      Program__c = draft.Program__c,
      Week__c = draft.Week__c,
      Name = name,
      Status__c = VERSION,
      Origin__c = draft.Origin__c,
      VersionReason__c = reason,
      SourceSchedule__c = draft.Id
    );
    // A Generated week's version keeps the option it was built with, as Rebuild's does (§16).
    if (isGenerated(draft)) {
      version.EngineOption__c = draft.EngineOption__c;
    }
    Database.insert(version, AccessLevel.USER_MODE);
    return version.Id;
  }

  /**
   * A version not built by Generated Schedule (Manual Build's, an imported one, or one from before
   * Origin) restored on Generated Schedule: its placed cells come in locked, since none was
   * generated and a hand choice is a lock (Greg, 2026-10-19; ADR 0010 §32, §50).
   */
  private static void lockHandChoices(
    Schedule__c draft,
    Schedule__c version,
    List<ScheduleDays.DayGrid> days
  ) {
    if (isGenerated(draft) && version.Origin__c != GeneratedDrafts.GENERATED) {
      GeneratedLockCells.lockPlaced(days);
    }
  }

  /**
   * A Generated week goes on from the version's option, when it has one (ADR 0010 §17), and keeps
   * no engine notes: they were about the week the restore replaced (versions don't keep them).
   */
  private static void takeOption(Schedule__c draft, Schedule__c version) {
    if (!isGenerated(draft)) {
      return;
    }
    Boolean newOption =
      version.EngineOption__c != null &&
      version.EngineOption__c != draft.EngineOption__c;
    if (newOption || draft.EngineNotes__c != null) {
      Database.update(
        new Schedule__c(
          Id = draft.Id,
          EngineOption__c = newOption
            ? version.EngineOption__c
            : draft.EngineOption__c,
          EngineNotes__c = null
        ),
        AccessLevel.USER_MODE
      );
    }
  }

  /** A Generated Schedule draft (its lock read EngineOption__c; Manual Build's doesn't). */
  private static Boolean isGenerated(Schedule__c draft) {
    return draft.Origin__c == GeneratedDrafts.GENERATED;
  }
}
