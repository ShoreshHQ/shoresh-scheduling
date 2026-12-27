/**
 * merge_locations: Camp Setup's "Same location?" Merge through an agent or the command line
 * (docs/protocol/api.md API-1.58): places whose names match, capitals and spacing aside, become
 * one. Web address /v1/merge_locations, POST {season, name, keep, groups_that_fit, seen}. keep and
 * groups_that_fit start where the question starts them; seen is each place's exact name (capitals
 * count) with its groups that fit, as read_same_locations said them. With the places locked, a
 * place added, gone, renamed or changed since is refused (409) with nothing merged; otherwise it is
 * the question's own Merge (SetupTablesController.mergeLocations): everything at the others moves
 * to the one kept, and the others are deleted.
 */
@RestResource(urlMapping='/v1/merge_locations')
global with sharing class AgentMergeLocations implements AgentRequest.Change, AgentAskFirst.Preview {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'name',
    'keep',
    'groups_that_fit',
    'seen'
  };

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentMergeLocations());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  /** What a merge would do, worked out as the merge works it out. */
  private class Plan {
    Season__c season;
    AgentSameLocations.Place keep;
    Decimal fits;
    List<Id> others = new List<Id>();
    // The places as compared with what the AI saw, handed to the merge's own compare.
    List<Location__c> seen = new List<Location__c>();
    List<String> gone = new List<String>();
    Integer moved = 0;
  }

  /** The question's own words for the merge (API-1.106). */
  public String preview(Map<String, Object> body) {
    Plan plan = plan(body);
    return 'This merges into "' +
      plan.keep.row.Name +
      '" (' +
      fitSaid(plan) +
      ': ' +
      plan.fits.intValue() +
      '): ' +
      String.join(plan.gone, ', ') +
      ' will be deleted, and everything there' +
      movedSaid(plan) +
      ' moves to it. It can\'t be undone here.';
  }

  public String run(Map<String, Object> body) {
    AgentAskFirst.requireAsked(this);
    Plan plan = plan(body);
    try {
      // The question's own Merge.
      SetupTablesController.mergeLocations(
        plan.keep.row.Id,
        plan.fits,
        plan.seen
      );
    } catch (Exception e) {
      throw AgentRefusal.wrapped(
        'Nothing was merged into "' + plan.keep.row.Name + '". ',
        e
      );
    }
    return 'Merged into "' +
      plan.keep.row.Name +
      '" (' +
      fitSaid(plan) +
      ': ' +
      plan.fits.intValue() +
      '): ' +
      String.join(plan.gone, ', ') +
      ' deleted, and everything there' +
      movedSaid(plan) +
      ' moved to it.';
  }

  /** The places locked and compared with what was seen, and what the merge would do. */
  private static Plan plan(Map<String, Object> body) {
    Plan result = new Plan();
    result.season = AgentChangeCampWords.seasonOf(
      AgentFields.text(body, 'season')
    );
    String places = CampLabels.forCamp(result.season.Camp__c)
      .pluralInSentence('Location');
    Map<String, Object> seen = AgentSetupFields.given(body.get('seen'));
    if (seen.isEmpty()) {
      throw new SchedulingException(
        'Nothing was merged. Say each location as read_same_locations said it (seen: {exact name: groups_that_fit}).'
      );
    }
    // Locked: no one's save can come between the compare and the merge.
    AgentSameLocations.lock(result.season.Id);
    CampLabels labels = CampLabels.forCamp(result.season.Camp__c);
    List<AgentSameLocations.Place> now = AgentSameLocations.matching(
      result.season.Id,
      AgentFields.text(body, 'name'),
      labels
    );
    refuseChanged(now, seen, places);
    result.keep = kept(now, body.get('keep'));
    result.fits = fitsAsked(body.get('groups_that_fit'), now, labels);
    for (AgentSameLocations.Place place : now) {
      result.seen.add(place.row);
      if (place !== result.keep) {
        result.others.add(place.row.Id);
        result.gone.add('"' + place.row.Name + '"');
        result.moved += place.activities;
      }
    }
    return result;
  }

  /** "groups that fit", or the camp's "Edot that fit" (CORE-1.34). */
  private static String fitSaid(Plan plan) {
    return CampLabels.forCamp(plan.season.Camp__c)
      .singularInSentence('GroupsThatFit');
  }

  /** " (3 activities)" in the camp's words, or "" when nothing is there. */
  private static String movedSaid(Plan plan) {
    if (plan.moved == 0) {
      return '';
    }
    CampLabels labels = CampLabels.forCamp(plan.season.Camp__c);
    return ' (' +
      plan.moved +
      ' ' +
      (plan.moved == 1
        ? labels.singularInSentence('Activity')
        : labels.pluralInSentence('Activity')) +
      ')';
  }

  /**
   * The places now must be the ones seen, by exact name (capitals count; Apex's == ignores
   * case), each with the groups that fit seen.
   */
  private static void refuseChanged(
    List<AgentSameLocations.Place> now,
    Map<String, Object> seen,
    String places
  ) {
    refuseTwins(now, places);
    Boolean same = now.size() == seen.size();
    for (AgentSameLocations.Place place : now) {
      same = same && seenAsItIs(place, seen);
    }
    if (!same) {
      throw new AgentWeeks.ConflictException(
        'Someone else changed these ' +
          places +
          ' since, so nothing was merged. Read them again with read_same_locations.'
      );
    }
  }

  /** Seen under its exact name (a map's keys compare capitals), with its groups that fit. */
  private static Boolean seenAsItIs(
    AgentSameLocations.Place place,
    Map<String, Object> seen
  ) {
    Object fits = seen.get(place.row.Name);
    return fits != null &&
      SeenSaves.value(
        AgentSameLocations.fits(place),
        String.valueOf(fits).normalizeSpace()
      );
  }

  /** Two places named exactly alike can't be told apart by name: left to Camp Setup. */
  private static void refuseTwins(
    List<AgentSameLocations.Place> now,
    String places
  ) {
    Set<String> exact = new Set<String>();
    for (AgentSameLocations.Place place : now) {
      // A Set of text compares capitals: "Pool" and "pool" are two names.
      if (!exact.add(place.row.Name)) {
        throw new SchedulingException(
          'Nothing was merged. Two ' +
            places +
            ' are called exactly "' +
            place.row.Name.left(80) +
            '"; merge them on Camp Setup, where each is its own row.'
        );
      }
    }
  }

  /** The place to keep, by its exact name; left out, the one the question would keep. */
  private static AgentSameLocations.Place kept(
    List<AgentSameLocations.Place> now,
    Object asked
  ) {
    if (asked == null || String.isBlank(String.valueOf(asked))) {
      return AgentSameLocations.keptByDefault(now);
    }
    String name = String.valueOf(asked);
    List<AgentSameLocations.Place> found = new List<AgentSameLocations.Place>();
    List<String> names = new List<String>();
    for (AgentSameLocations.Place place : now) {
      names.add('"' + place.row.Name + '"');
      if (name.equals(place.row.Name)) {
        found.add(place);
      }
    }
    if (found.size() == 1) {
      return found[0];
    }
    throw new SchedulingException(
      'Nothing was merged. ' +
      (found.isEmpty()
        ? 'Say which to keep by its exact name: ' +
          String.join(names, ', ') +
          '.'
        : 'Two of them are called exactly "' +
          name.left(80) +
          '"; choose which to keep on Camp Setup.')
    );
  }

  /** Groups that fit: a whole number, 1 or more, as the question's box takes it. */
  private static Decimal fitsAsked(
    Object asked,
    List<AgentSameLocations.Place> now,
    CampLabels labels
  ) {
    String text = asked == null ? '' : String.valueOf(asked).trim();
    if (String.isBlank(text)) {
      return AgentSameLocations.fitsByDefault(now);
    }
    if (!text.isNumeric() || text.length() > 6 || Integer.valueOf(text) < 1) {
      throw new SchedulingException(
        'Nothing was merged. Give the ' +
          labels.singularInSentence('GroupsThatFit') +
          ' (groups_that_fit) as a whole number, 1 or more.'
      );
    }
    return Decimal.valueOf(text);
  }
}
