/**
 * "Same location?" merges only the places as the person saw them (CORE-6.26, CORE-6.32): the
 * places the question showed, each with its exact name, type and groups that fit. With the places
 * locked until the request ends, a place someone else changed since is refused, nothing merged,
 * naming it as it is now (a place deleted since, or not a place, is LocationMerge's to refuse). The
 * screen's question and the AI's merge_locations both hand it what they saw
 * (SetupTablesController.mergeLocations).
 */
public with sharing class LocationMergeSeen {
  /** The places merged into the one kept (every place seen but it); refused unless as seen. */
  public static List<Id> othersAsSeen(Id keepId, List<Location__c> seen) {
    Map<Id, Location__c> asSeen = seenById(seen);
    if (!asSeen.containsKey(keepId)) {
      throw new SchedulingException('These screens can\'t save that.');
    }
    List<String> changed = new List<String>();
    Id campId;
    for (Location__c place : [
      SELECT Id, Name, LocationType__c, GroupsThatFit__c, Season__r.Camp__c
      FROM Location__c
      WHERE Id IN :asSeen.keySet()
      WITH USER_MODE
      FOR UPDATE
    ]) {
      campId = place.Season__r.Camp__c;
      if (!same(asSeen.get(place.Id), place)) {
        changed.add('"' + place.Name + '"');
      }
    }
    if (!changed.isEmpty()) {
      throw new ChangedSinceException(
        'Changed by someone else since you opened it: ' +
          String.join(changed, ', ') +
          '. These ' +
          CampLabels.forCamp(campId).pluralInSentence('Location') +
          ' show as they are now.'
      );
    }
    Set<Id> others = new Set<Id>(asSeen.keySet());
    others.remove(keepId);
    return new List<Id>(others);
  }

  /** The places seen, by Id: none is refused, as these screens never send that. */
  private static Map<Id, Location__c> seenById(List<Location__c> seen) {
    Map<Id, Location__c> result = new Map<Id, Location__c>();
    for (Location__c place : seen == null ? new List<Location__c>() : seen) {
      if (place != null && place.Id != null) {
        result.put(place.Id, place);
      }
    }
    if (result.isEmpty()) {
      throw new SchedulingException('These screens can\'t save that.');
    }
    return result;
  }

  /** The name exactly (capitals count; Apex's == ignores case), the type and groups that fit. */
  private static Boolean same(Location__c was, Location__c place) {
    return RowSeen.same(was.Name, place.Name) &&
      RowSeen.same(was.LocationType__c, place.LocationType__c) &&
      RowSeen.same(was.GroupsThatFit__c, place.GroupsThatFit__c);
  }
}
