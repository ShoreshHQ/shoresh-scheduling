/**
 * The bunks an elective run's days hold, for Finalize's double-booked check (ElectivePlaceClashes,
 * ELECT-5.15): the run's program's, and any others on those days still in setup (a special day
 * holds the whole camp's; a bunk may be in another program now). One query when there are others.
 * In user mode.
 */
public with sharing class ElectiveGridBunks {
  private ElectiveRunState state;
  private Map<Id, Group__c> groups;

  /** bunks: the Ids on the days' grids, as their text. */
  public ElectiveGridBunks(ElectiveRunState given, List<String> bunks) {
    state = given;
    groups = state.groups.clone();
    Set<Id> unread = new Set<Id>();
    for (String bunk : bunks) {
      if (GridItems.isId(bunk) && !groups.containsKey(Id.valueOf(bunk))) {
        unread.add(Id.valueOf(bunk));
      }
    }
    if (!unread.isEmpty()) {
      groups.putAll(
        [
          SELECT
            Id,
            Division__c,
            Division__r.NoDivision__c,
            Division__r.SortOrder__c
          FROM Group__c
          WHERE Id IN :unread
          WITH USER_MODE
        ]
      );
    }
  }

  /** Is this bunk still in setup? */
  public Boolean has(String bunk) {
    return GridItems.isId(bunk) && groups.containsKey(Id.valueOf(bunk));
  }

  /** A set's elective times for all of them; the run's own, read already, when it has them all. */
  public ElectiveTimes timesOf(Id setId, ElectivePlaces places) {
    Boolean alreadyRead =
      setId == state.run.ElectiveSet__c &&
      groups.size() == state.groups.size();
    return alreadyRead ? state.live : places.timesOf(setId, state, groups);
  }
}
