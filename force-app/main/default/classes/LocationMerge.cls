/**
 * "Same location?": two or more places in one season whose names differ only in capitals and
 * spacing ("Pool" and "pool") become one (ADR 0012; desktop
 * docs/adr/2026-08-15-locations-merge-and-delete-rehome.md, "merge is a delete that re-points").
 * The director picks the place to keep and how many groups fit there. Everything that points
 * at the others moves to it: activities, fixed and recurring activities, special events, the next
 * season's copies, and their "Open in" weeks (API-1.58); then the others are deleted. All or none, in user mode.
 * Salesforce's Recycle Bin can bring a deleted place back (empty).
 */
public with sharing class LocationMerge {
  // JavaScript's \s, which the screen's "Same name as another" folds: spaces of every kind.
  private static final String SPACES = '[\\s\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]+';

  /** The desktop's words, in the camp's word for locations. */
  @TestVisible
  private static String changedMessage(Id keepId) {
    String places = 'locations';
    try {
      List<Location__c> found = [
        SELECT Season__r.Camp__c
        FROM Location__c
        WHERE Id = :keepId
        WITH USER_MODE
      ];
      if (!found.isEmpty()) {
        places = CampLabels.forCamp(found[0].Season__r.Camp__c)
          .pluralInSentence('Location');
      }
    } catch (Exception e) {
      // Can't read it: the model's word will do.
      places = 'locations';
    }
    return 'That merge could not be completed — someone may have changed these ' +
      places +
      '. Try again.';
  }

  public static void mergeInto(
    Id keepId,
    List<Id> otherIds,
    Decimal groupsThatFit
  ) {
    Set<Id> others = lockedPlaces(keepId, otherIds).keySet().clone();
    others.remove(keepId);
    try {
      SetupWrite.run(
        SetupWrite.Kind.SAVE,
        new Merging(keepId, others, groupsThatFit)
      );
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }

  /** The others' uses and weeks moved to the one kept, then the others deleted. */
  private inherited sharing class Merging implements SetupWrite.Steps {
    private Id keepId;
    private Set<Id> others;
    private Decimal groupsThatFit;

    private Merging(Id keepId, Set<Id> others, Decimal groupsThatFit) {
      this.keepId = keepId;
      this.others = others;
      this.groupsThatFit = groupsThatFit;
    }

    public void write() {
      moveReferences(keepId, others);
      moveWeeks(keepId, others);
      Database.update(
        new Location__c(Id = keepId, GroupsThatFit__c = groupsThatFit),
        AccessLevel.USER_MODE
      );
      // MEMO-8.2: how many groups fit is the director's pick now, even the number guessed; the
      // others' guesses go with them (their triggers).
      SetupGuessForget.fields(
        new Map<Id, Set<String>>{
          keepId => new Set<String>{ SetupGuessValues.FITS }
        }
      );
      for (Id other : others) {
        WeekExceptions.deleteWithWeeks(other);
      }
    }
  }

  /**
   * The places, locked: all still there, in one season, with one name (capitals and spacing
   * aside). Anything else is refused before anything changes.
   */
  private static Map<Id, Location__c> lockedPlaces(
    Id keepId,
    List<Id> otherIds
  ) {
    Set<Id> ids = idsToMerge(keepId, otherIds);
    Map<Id, Location__c> places;
    try {
      places = new Map<Id, Location__c>(
        [
          SELECT Id, Name, Season__c
          FROM Location__c
          WHERE Id IN :ids
          WITH USER_MODE
          FOR UPDATE
        ]
      );
    } catch (QueryException e) {
      // Someone else is saving one of them right now, or they can't be read.
      throw ScreenErrors.of(changedMessage(keepId));
    }
    if (places.size() != ids.size() || !oneSeasonOneName(places, keepId)) {
      throw ScreenErrors.of(changedMessage(keepId));
    }
    return places;
  }

  /** The kept place and the others: locations only, at least two, the kept one once. */
  private static Set<Id> idsToMerge(Id keepId, List<Id> otherIds) {
    Set<Id> ids = new Set<Id>(otherIds == null ? new List<Id>() : otherIds);
    ids.remove(null);
    Boolean usable = keepId != null && !ids.isEmpty() && !ids.contains(keepId);
    ids.add(keepId);
    for (Id id : ids) {
      usable =
        usable &&
        id != null &&
        id.getSObjectType() == Location__c.SObjectType;
    }
    if (!usable) {
      throw ScreenErrors.of('These screens can\'t merge that.');
    }
    return ids;
  }

  private static Boolean oneSeasonOneName(
    Map<Id, Location__c> places,
    Id keepId
  ) {
    Location__c keep = places.get(keepId);
    for (Location__c place : places.values()) {
      if (
        place.Season__c != keep.Season__c ||
        sameNameKey(place.Name) != sameNameKey(keep.Name)
      ) {
        return false;
      }
    }
    return true;
  }

  /** Capitals and spacing aside, as the tables' "Same name as another" compares names. */
  public static String sameNameKey(String name) {
    // As the screen folds them: every kind of space, and capitals the same in every locale.
    return name == null
      ? ''
      : name.replaceAll(SPACES, ' ').trim().toLowerCase('en');
  }

  /**
   * Everything at the others moves to the kept place, read in one query with the lists inside it
   * (each a restrict-delete lookup that would otherwise stop the others' delete): activities,
   * fixed and recurring activities, special events, and the next season's copies.
   */
  private static void moveReferences(Id keepId, Set<Id> others) {
    // One list per kind, saved kind after kind (a save of mixed kinds takes at most ten runs).
    List<SObject> activities = new List<SObject>();
    List<SObject> fixedItems = new List<SObject>();
    List<SObject> recurringItems = new List<SObject>();
    List<SObject> events = new List<SObject>();
    List<SObject> copies = new List<SObject>();
    for (Location__c place : [
      SELECT
        Id,
        (SELECT Id FROM Activities__r),
        (SELECT Id FROM FixedActivities__r),
        (SELECT Id FROM RecurringActivities__r),
        (SELECT Id FROM SpecialEvents__r),
        (SELECT Id FROM Copies__r)
      FROM Location__c
      WHERE Id IN :others
      WITH USER_MODE
    ]) {
      // Each list walked in a loop, so one of any length is read in parts.
      for (Activity__c row : place.Activities__r) {
        activities.add(new Activity__c(Id = row.Id, Location__c = keepId));
      }
      for (FixedActivity__c row : place.FixedActivities__r) {
        fixedItems.add(new FixedActivity__c(Id = row.Id, Location__c = keepId));
      }
      for (RecurringActivity__c row : place.RecurringActivities__r) {
        recurringItems.add(
          new RecurringActivity__c(Id = row.Id, Location__c = keepId)
        );
      }
      for (SpecialEvent__c row : place.SpecialEvents__r) {
        events.add(new SpecialEvent__c(Id = row.Id, Location__c = keepId));
      }
      for (Location__c row : place.Copies__r) {
        copies.add(new Location__c(Id = row.Id, CopiedFrom__c = keepId));
      }
    }
    List<SObject> moved = new List<SObject>();
    moved.addAll(activities);
    moved.addAll(fixedItems);
    moved.addAll(recurringItems);
    moved.addAll(events);
    moved.addAll(copies);
    Database.update(moved, AccessLevel.USER_MODE);
  }

  /** A week the others are closed moves to the kept place, unless it is closed then already. */
  private static void moveWeeks(Id keepId, Set<Id> others) {
    Set<Id> closed = new Set<Id>();
    for (WeekException__c mark : [
      SELECT Week__c
      FROM WeekException__c
      WHERE Location__c = :keepId
      WITH USER_MODE
    ]) {
      closed.add(mark.Week__c);
    }
    List<WeekException__c> moved = new List<WeekException__c>();
    List<WeekException__c> twice = new List<WeekException__c>();
    for (WeekException__c mark : [
      SELECT Id, Week__c
      FROM WeekException__c
      WHERE Location__c IN :others
      WITH USER_MODE
    ]) {
      if (closed.add(mark.Week__c)) {
        moved.add(new WeekException__c(Id = mark.Id, Location__c = keepId));
      } else {
        twice.add(mark);
      }
    }
    Database.update(moved, AccessLevel.USER_MODE);
    Database.delete(twice, AccessLevel.USER_MODE);
  }
}
