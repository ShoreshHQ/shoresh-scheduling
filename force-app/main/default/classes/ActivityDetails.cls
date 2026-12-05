/**
 * Saves an activity's "more rules" and who can do it, all or none, and only while each is still as
 * the person saw it (SeenSaves, ADR 0011 choice 5): someone else's change since is answered, not
 * overwritten, and nothing is saved. Who can do it is a list of divisions and groups; an empty
 * list means every group (decision: none means everyone). The saved list replaces the old one;
 * left out (null), who can do it stays as it is.
 */
public with sharing class ActivityDetails {
  // A rule sent without what was seen in it (word walk W4: the refusal names the field); the
  // screen's fix is never said to an AI, which has no page (API-1.105).
  private static final String NOT_SAVED_HERE = ' wasn\'t saved: reload the page and change it again.';
  private static final String NOT_SAVED = ' wasn\'t saved.';
  private static final String EARLY = 'Early in the week';
  // The only activity fields this save may change.
  private static final Set<Schema.SObjectField> RULE_FIELDS = new Set<Schema.SObjectField>{
    Activity__c.SameDivisionOnly__c,
    Activity__c.EarlyWeekCount__c,
    Activity__c.EarlyWeekByDay__c,
    Activity__c.Notes__c
  };

  /**
   * Saves the rules sent and who can do it (null: unchanged). The ticket holds what each rule
   * sent held when the person saw it, and who could do it (needed when whoCanDoIt is sent).
   */
  public static RowSaves.Result save(
    Activity__c rules,
    List<Id> whoCanDoIt,
    SeenSaves.Ticket ticket
  ) {
    if (rules == null || rules.Id == null) {
      throw new SchedulingException('Save the new row in the table first.');
    }
    CampLabels labels = labelsFor(rules.Id);
    Activity__c changes = ruleChanges(rules);
    refuseUnseen(changes, whoCanDoIt, ticket);
    List<ActivityEligibility__c> adds = whoCanDoIt == null
      ? null
      : eligibilityRows(rules.Id, whoCanDoIt, labels);
    RowSaves.Result result = SeenSaves.row(changes, ticket, whoCanDoIt);
    if (!result.saved()) {
      return result;
    }
    Savepoint beforeSave = Database.setSavepoint();
    try {
      Database.update(changes, AccessLevel.USER_MODE);
      if (adds != null) {
        Database.delete(
          [
            SELECT Id
            FROM ActivityEligibility__c
            WHERE Activity__c = :rules.Id
            WITH USER_MODE
          ],
          true,
          AccessLevel.USER_MODE
        );
        Database.insert(adds, AccessLevel.USER_MODE);
      }
    } catch (DmlException e) {
      Database.rollback(beforeSave);
      throw e;
    }
    result.id = rules.Id;
    return result;
  }

  /**
   * Each rule sent, and who when sent, needs what was seen in it: never read in its place. The
   * refusal names the field, in the panel's words (word walk W4).
   */
  private static void refuseUnseen(
    Activity__c changes,
    List<Id> whoCanDoIt,
    SeenSaves.Ticket ticket
  ) {
    Set<String> seenFields = ticket?.seen == null
      ? new Set<String>()
      : ticket.seen.getPopulatedFieldsAsMap().keySet();
    for (String name : changes.getPopulatedFieldsAsMap().keySet()) {
      if (name != 'Id' && !seenFields.contains(name)) {
        throw new SchedulingException(
          fieldWords(changes, name) +
          AgentRefusal.say(NOT_SAVED_HERE, NOT_SAVED)
        );
      }
    }
    if (whoCanDoIt != null && ticket?.seenWho == null) {
      throw new SchedulingException(
        'Who can do it' + AgentRefusal.say(NOT_SAVED_HERE, NOT_SAVED)
      );
    }
  }

  /** A rule field as the details panel names it ("Bunks together", "Early in the week"). */
  private static String fieldWords(Activity__c changes, String name) {
    Map<Schema.SObjectField, String> words = new Map<Schema.SObjectField, String>{
      Activity__c.SameDivisionOnly__c => labelsFor(changes.Id).plural('Group') +
      ' together',
      Activity__c.Notes__c => 'Notes',
      Activity__c.EarlyWeekCount__c => EARLY,
      Activity__c.EarlyWeekByDay__c => EARLY
    };
    return words.get(PackageSchema.field(Activity__c.SObjectType, name));
  }

  /**
   * Why these screen saves would make an activity its own rain plan, or null. Salesforce refuses
   * that with a "hierarchy" message before any Shoresh check runs, so the screens ask first.
   */
  public static String ownRainPlanProblem(List<SObject> records) {
    for (SObject record : records) {
      if (
        record instanceof Activity__c &&
        record.Id != null &&
        record.get(Activity__c.RainPlan__c) == record.Id
      ) {
        CampLabels labels = labelsFor(record.Id);
        return 'Choose a different ' +
          labels.singularInSentence('RainPlan') +
          ': an ' +
          labels.singularInSentence('Activity') +
          ' cannot be its own.';
      }
    }
    return null;
  }

  private static CampLabels labelsFor(Id activityId) {
    List<Activity__c> found = [
      SELECT Season__r.Camp__c
      FROM Activity__c
      WHERE Id = :activityId
      WITH USER_MODE
    ];
    if (found.isEmpty()) {
      throw new SchedulingException(
        'That was not found, or you do not have access to it.'
      );
    }
    return CampLabels.forCamp(found[0].Season__r.Camp__c);
  }

  private static Activity__c ruleChanges(Activity__c rules) {
    Activity__c changes = new Activity__c(Id = rules.Id);
    // Only the rule fields the screen sent (a field left out stays as it is).
    for (Schema.SObjectField field : PackageSchema.populatedFields(rules)) {
      if (RULE_FIELDS.contains(field)) {
        changes.put(field, rules.get(field));
      }
    }
    return changes;
  }

  /** One row per division or group named (each once). */
  private static List<ActivityEligibility__c> eligibilityRows(
    Id activityId,
    List<Id> whoCanDoIt,
    CampLabels labels
  ) {
    List<ActivityEligibility__c> rows = new List<ActivityEligibility__c>();
    Set<Id> seen = new Set<Id>();
    for (Id target : whoCanDoIt == null ? new List<Id>() : whoCanDoIt) {
      if (target == null || !seen.add(target)) {
        continue;
      }
      Schema.SObjectType kind = target.getSObjectType();
      if (kind != Division__c.SObjectType && kind != Group__c.SObjectType) {
        throw new SchedulingException(
          'Who can do it can only name ' +
            labels.pluralInSentence('Division') +
            ' and ' +
            labels.pluralInSentence('Group') +
            '.'
        );
      }
      ActivityEligibility__c row = new ActivityEligibility__c(
        Activity__c = activityId
      );
      row.put(
        kind == Division__c.SObjectType
          ? ActivityEligibility__c.Division__c
          : ActivityEligibility__c.Group__c,
        target
      );
      rows.add(row);
    }
    return rows;
  }
}
