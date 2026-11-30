/**
 * A season's electives for incoming batches (IncomingCamperGroup, IncomingCamperElectiveChoice):
 * each elective set's run in each week, found by the names the camp uses (the set's and the
 * week's, as every name is found: FoundByName), the season's groups, and campers' choices in
 * them. All in user mode.
 */
public with sharing class IncomingRuns {
  private List<ElectiveRun__c> runs;
  // The season's groups' names and Ids, in the same order (a name two share is not guessed).
  private List<String> groupNames = new List<String>();
  private List<Id> groupIds = new List<Id>();
  private FoldedNames groupsFolded;
  // The season's elective set and week names, folded; read once, only to say a refusal.
  private Set<String> setNames;
  private Set<String> weekNames;
  // The runs' week or set names each name sent finds (link|name sent), found once.
  private Map<String, Set<String>> foundNames = new Map<String, Set<String>>();
  // ELECT-2.5: the runs on a saved version, read once when first asked.
  private Set<Id> versionRuns;

  private IncomingRuns(List<ElectiveRun__c> runs) {
    this.runs = runs;
  }

  /** The season's runs with their elective sets' names (a key that sends choices reads sets). */
  public static IncomingRuns forChoices(Id seasonId) {
    return new IncomingRuns(
      [
        SELECT
          Id,
          Name,
          Status__c,
          ElectiveSet__c,
          ElectiveSet__r.Name,
          Week__r.Name
        FROM ElectiveRun__c
        WHERE Season__c = :seasonId
        WITH USER_MODE
        ORDER BY Name
      ]
    );
  }

  /** The season's runs and groups (a key that sends bunks reads no sets). */
  public static IncomingRuns forBunks(Id seasonId) {
    return new IncomingRuns(
        [
          SELECT Id, Name, Status__c, Week__r.Name
          FROM ElectiveRun__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY Name
        ]
      )
      .withGroups(seasonId);
  }

  /** Reads the season's groups (only capabilities that set a bunk can). */
  private IncomingRuns withGroups(Id seasonId) {
    for (Group__c item : [
      SELECT Id, Name
      FROM Group__c
      WHERE Division__r.Program__r.Season__c = :seasonId
      WITH USER_MODE
    ]) {
      groupNames.add(item.Name);
      groupIds.add(item.Id);
    }
    groupsFolded = new FoldedNames(groupNames);
    return this;
  }

  /**
   * ELECT-2.5: whether a run's schedule is a saved version, which never takes choices. Read in
   * system mode: a key that sends choices can't read schedules, and only this yes or no comes
   * back, to refuse with; nothing of the schedule is returned or written.
   */
  public Boolean onVersion(ElectiveRun__c run) {
    if (versionRuns == null) {
      // Only runs this user can already see (read in user mode, above).
      Set<Id> runIds = new Map<Id, ElectiveRun__c>(runs).keySet();
      versionRuns = new Map<Id, ElectiveRun__c>(
          [
            SELECT Id
            FROM ElectiveRun__c
            WHERE Id IN :runIds AND Schedule__r.Status__c = 'Version'
            WITH SYSTEM_MODE
          ]
        )
        .keySet();
    }
    return versionRuns.contains(run.Id);
  }

  /** The runs in the named week (every run with none named). */
  public List<ElectiveRun__c> inWeek(String week) {
    List<ElectiveRun__c> result = new List<ElectiveRun__c>();
    for (ElectiveRun__c run : runs) {
      if (
        String.isBlank(week) ||
        isNamed(run.Week__r.Name, week, ElectiveRun__c.Week__c)
      ) {
        result.add(run);
      }
    }
    return result;
  }

  /**
   * The named set's run in the named week, or null. A run on a current schedule first (ELECT-2.5):
   * one left on a saved version from before the rule is the answer only when there is no other.
   */
  public ElectiveRun__c run(String electiveSet, String week) {
    ElectiveRun__c first = null;
    for (ElectiveRun__c run : inWeek(week)) {
      if (
        String.isBlank(week) ||
        !isNamed(
          run.ElectiveSet__r.Name,
          electiveSet,
          ElectiveRun__c.ElectiveSet__c
        )
      ) {
        continue;
      }
      if (!onVersion(run)) {
        return run;
      }
      first = first == null ? run : first;
    }
    return first;
  }

  /** The season's group found by that name (FoundByName), or null (none, or two found). */
  public Id groupNamed(String name) {
    List<Integer> found = groupsFolded.called(name);
    return found.size() == 1 ? groupIds[found[0]] : null;
  }

  /** The campers' bunks in this season's runs, by run Id + '|' + camper Id. */
  public Map<String, Preference__c> bunksOf(Set<Id> camperIds) {
    Map<String, Preference__c> result = new Map<String, Preference__c>();
    Set<Id> runIds = new Map<Id, ElectiveRun__c>(runs).keySet();
    for (Preference__c row : [
      SELECT Id, ElectiveRun__c, Camper__c, Group__c
      FROM Preference__c
      WHERE ElectiveRun__c IN :runIds AND Camper__c IN :camperIds
      WITH USER_MODE
    ]) {
      result.put(row.ElectiveRun__c + '|' + row.Camper__c, row);
    }
    return result;
  }

  /** The campers' choices in this season's runs, by run Id + '|' + camper Id. */
  public Map<String, Preference__c> choicesOf(Set<Id> camperIds) {
    Map<String, Preference__c> result = new Map<String, Preference__c>();
    Set<Id> runIds = new Map<Id, ElectiveRun__c>(runs).keySet();
    for (Preference__c row : [
      SELECT
        Id,
        ElectiveRun__c,
        Camper__c,
        Choices__c,
        ImportedChoices__c,
        ManualChange__c,
        ChoicesChangedAt__c
      FROM Preference__c
      WHERE ElectiveRun__c IN :runIds AND Camper__c IN :camperIds
      WITH USER_MODE
    ]) {
      result.put(row.ElectiveRun__c + '|' + row.Camper__c, row);
    }
    return result;
  }

  /**
   * API-6.4: whether the season has a week of this name (and an elective set of that name, when
   * one is given), though no run: nothing was brought in there yet.
   */
  public Boolean notStarted(Id seasonId, String electiveSet, String week) {
    if (String.isBlank(week)) {
      return false;
    }
    if (weekNames == null) {
      weekNames = new Set<String>();
      for (Week__c item : [
        SELECT Name
        FROM Week__c
        WHERE Season__c = :seasonId
        WITH USER_MODE
      ]) {
        weekNames.add(IncomingBatch.fold(item.Name));
      }
    }
    if (!weekNames.contains(IncomingBatch.fold(week))) {
      return false;
    }
    if (electiveSet == null) {
      return true;
    }
    // Read only when a set is named: a key that sends bunks reads no sets.
    if (setNames == null) {
      setNames = new Set<String>();
      for (ElectiveSet__c item : [
        SELECT Name
        FROM ElectiveSet__c
        WHERE Season__c = :seasonId
        WITH USER_MODE
      ]) {
        setNames.add(IncomingBatch.fold(item.Name));
      }
    }
    return setNames.contains(IncomingBatch.fold(electiveSet));
  }

  /**
   * Why choices sent to this elective set and week can't be kept: none of that name, or (API-6.4)
   * the season has both but nothing was brought in there yet, so the step a person takes first
   * (the first run is the Elective seats screen's own Import choices).
   */
  public String noRun(IncomingBatch batch, String electiveSet, String week) {
    String setName = electiveSet.left(80);
    String weekName = week.left(80);
    if (!notStarted(batch.season.Id, electiveSet, week)) {
      return 'There is no elective set "' +
        setName +
        '" in "' +
        weekName +
        '" in this season.';
    }
    // A key keeps the next step (API-6.4); a person's AI hears the problem (API-1.105).
    return AgentRefusal.withFix(
      'No choices imported for ' +
        setName +
        ' in ' +
        weekName +
        ' yet, so Shoresh has nowhere to keep these.',
      'A person imports them once on the ' +
        batch.labels.electiveSeatsTitle() +
        ' screen (choose ' +
        setName +
        ' and ' +
        weekName +
        ', then Import choices); after that, send these again.'
    );
  }

  /**
   * Whether a run's week or set name (link: the run's week or elective set) is the one sent, found among the
   * runs' names as every name is found (FoundByName): never a look-alike of the one spelled so.
   */
  private Boolean isNamed(String saved, String sent, Schema.SObjectField link) {
    if (String.isBlank(sent)) {
      return false;
    }
    String key = link + '|' + sent;
    if (!foundNames.containsKey(key)) {
      List<String> names = new List<String>();
      for (ElectiveRun__c run : runs) {
        names.add((String) run.getSObject(link).get('Name'));
      }
      foundNames.put(key, FoldedNames.namesFound(names, sent.normalizeSpace()));
    }
    // A Set compares with capitals, as the exact spelling does.
    return foundNames.get(key).contains(saved);
  }
}
