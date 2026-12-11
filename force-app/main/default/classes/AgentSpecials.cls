/**
 * What the doors to a special day's or event's own schedule share (docs/protocol/api.md API-1.76
 * to API-1.78): the item found by name in the season, as the Special events screen lists it, its
 * plan as saved, a cell named as the screen names it, and the plan's revision as the `seen` the
 * changes carry ("none" for a plan never saved).
 */
public with sharing class AgentSpecials {
  public static final String NEVER_SAVED = 'none';
  public static final String OPEN_WORD = 'Open';
  private static final String NOTHING = ' Nothing was changed.';

  /** The special day or event a request names, with its plan as saved now. */
  public class Found {
    public SpecialSchedule.Owner owner;
    public SpecialPlans.Plan plan;
    public ScheduleGrid grid;
    public CampLabels labels;
  }

  /** The item named (special, kind) in the season named; refused naming what there is. */
  public static Found find(Map<String, Object> body) {
    Season__c season = AgentChangeCampWords.seasonOf(
      AgentFields.text(body, 'season')
    );
    CampLabels labels = CampLabels.forCamp(season.Camp__c);
    String asked = AgentFields.text(body, 'special');
    String kind = AgentFields.text(body, 'kind').toLowerCase();
    List<SObject> rows = rowsOf(season.Id, kind);
    List<String> names = new List<String>();
    for (SObject row : rows) {
      names.add((String) row.get('Name'));
    }
    String dayOrEvent =
      labels.singularInSentence('SpecialDay') +
      ' or ' +
      labels.singularInSentence('SpecialEvent');
    // As every name is found (FoundByName): spelled exactly so wins; two found are asked about,
    // by kind when one is a special day and one an event (their names are unique per kind only).
    List<Integer> called = FoundByName.called(names, asked);
    if (called.size() > 1) {
      throw new SchedulingException(twoSaid(rows, called, labels));
    }
    if (called.isEmpty()) {
      throw new SchedulingException(
        (String.isBlank(asked)
            ? 'Say which ' + dayOrEvent + ' (special).'
            : 'There is no ' +
              dayOrEvent +
              ' called "' +
              asked.left(80) +
              '" in ' +
              season.Name +
              '.') +
          ' ' +
          AgentWeeks.namesSaid(
            labels.pluralInSentence('SpecialDay') +
              ' and ' +
              labels.pluralInSentence('SpecialEvent'),
            names
          )
      );
    }
    Integer at = called[0];
    Found found = new Found();
    found.labels = labels;
    found.owner = SpecialSchedule.ownerOf(rows[at].Id);
    found.plan = SpecialPlans.read(rows[at].Id);
    if (found.plan.grid != null) {
      // As its screen names them (SPECIAL-1.8).
      ManualBuildSetupNow.nameSpecials(
        new List<ScheduleGrid>{ found.plan.grid },
        new List<Group__c>()
      );
    }
    found.grid = found.plan.grid == null
      ? SpecialSchedule.emptyGrid(found.owner, null)
      : found.plan.grid;
    return found;
  }

  /** The season's special days, then its events, as the Special events screen lists them (kind). */
  private static List<SObject> rowsOf(Id seasonId, String kind) {
    List<SObject> rows = new List<SObject>();
    if (kind != 'special event') {
      rows.addAll(
        [
          SELECT Id, Name
          FROM SpecialDay__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY SortOrder__c NULLS LAST, Name, Id
        ]
      );
    }
    if (kind != 'special day') {
      rows.addAll(
        [
          SELECT Id, Name
          FROM SpecialEvent__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY SortOrder__c NULLS LAST, Name, Id
        ]
      );
    }
    return rows;
  }

  /**
   * Two or more found for one name, named; when they are of both kinds, how to say which (kind).
   */
  private static String twoSaid(
    List<SObject> rows,
    List<Integer> called,
    CampLabels labels
  ) {
    List<String> named = new List<String>();
    Set<Schema.SObjectType> kinds = new Set<Schema.SObjectType>();
    for (Integer i : called) {
      named.add((String) rows[i].get('Name'));
      kinds.add(rows[i].getSObjectType());
    }
    if (kinds.size() == 1) {
      return FoundByName.sameNameSaid(
        named,
        labels.pluralInSentence(
          kinds.contains(SpecialDay__c.SObjectType)
            ? 'SpecialDay'
            : 'SpecialEvent'
        )
      );
    }
    return FoundByName.sameNameSaid(
          named,
          labels.pluralInSentence('SpecialDay') +
            ' or ' +
            labels.pluralInSentence('SpecialEvent')
        )
        .removeEnd(NOTHING) +
      ' Say which with kind ("special day" or "special event").' +
      NOTHING;
  }

  /**
   * A change to the plan its page has no Undo for (a frame change, an import): the page's Undo
   * starts over, as the connector's does (API-1.14).
   */
  public static void undoNone(Found found, String change) {
    AgentUndoHeld.hold(AgentUndoRecord.none(found.owner.itemId, change));
  }

  /** The plan's revision as the agent reads it and sends it back as seen. */
  public static String revisionOf(SpecialPlans.Plan plan) {
    return plan.revision == null ? NEVER_SAVED : String.valueOf(plan.revision);
  }

  /**
   * The plan's revision from the seen sent (read_special_schedule's; null for "none", never
   * saved), handed to the page's own save, which holds the plan and compares (SpecialPlans).
   * Refused, with "Nothing was <done>.", when left out or unreadable.
   */
  public static Integer seenOf(Map<String, Object> body, String done) {
    String sayIt =
      'Nothing was ' +
      done +
      '. Send seen as read_special_schedule said it.';
    String seen = AgentSeen.ticket(body, sayIt);
    if (seen == NEVER_SAVED) {
      return null;
    }
    if (!seen.isNumeric()) {
      throw new SchedulingException(sayIt);
    }
    return Integer.valueOf(seen);
  }

  /** What a slot holds, by the name the grid shows ("Open" when nothing). */
  public static String nameOf(ScheduleGrid grid, String slot) {
    String owner = SlotIds.owner(slot);
    if (owner == SlotIds.OPEN) {
      return OPEN_WORD;
    }
    for (ScheduleGrid.Item item : grid.items) {
      if (SlotIds.of(item) == owner) {
        return item.name;
      }
    }
    return owner;
  }

  /**
   * The time block by its name ("Relays") or its start ("09:50"); refused in the camp's words
   * (words) when none reads so.
   */
  public static Integer blockIn(
    ScheduleGrid grid,
    String asked,
    CampLabels words
  ) {
    List<String> names = new List<String>();
    List<String> starts = new List<String>();
    for (ScheduleGrid.Block block : grid.blocks) {
      names.add(block.name);
      starts.add(block.startTime == null ? '' : block.startTime.left(5));
    }
    String blocks = words.pluralInSentence('TimeBlock');
    Integer found = FoundByName.at(names, asked, blocks);
    if (found < 0) {
      found = FoundByName.at(starts, asked, blocks);
    }
    if (found < 0) {
      throw new SchedulingException(
        'There is no ' +
          words.singularInSentence('TimeBlock') +
          ' called "' +
          asked.left(80) +
          '" in this schedule. ' +
          AgentWeeks.namesSaid(words.pluralInSentence('TimeBlock'), names)
      );
    }
    return found;
  }

  /** An event's station (one of its columns) by its name, refused in the camp's words. */
  public static Integer stationIn(
    ScheduleGrid grid,
    String asked,
    CampLabels words
  ) {
    List<String> names = new List<String>();
    for (ScheduleGrid.GroupRef each : grid.groups) {
      names.add(each.name);
    }
    Integer found = FoundByName.at(
      names,
      asked,
      words.pluralInSentence('Station')
    );
    if (found < 0) {
      throw new SchedulingException(
        'There is no ' +
          words.singularInSentence('Station') +
          ' called "' +
          asked.left(80) +
          '" in this schedule. ' +
          AgentWeeks.namesSaid(words.pluralInSentence('Station'), names)
      );
    }
    return found;
  }
}
