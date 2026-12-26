/**
 * Made-up Ids of one object for a rules case's short ids (rulebook/README.md, "A rules case"),
 * given in the order of those ids, so a sort by Id comes out as the case's sort by id; and back,
 * to write an answer in the case's ids. Records made with them are never saved. Test code only.
 */
@IsTest
public class RulebookIds {
  private final String prefix;
  private final Set<String> named = new Set<String>();
  private final Map<String, Id> byCase = new Map<String, Id>();
  private final Map<Id, String> back = new Map<Id, String>();

  public RulebookIds(SObjectType type) {
    prefix = type.getDescribe().getKeyPrefix();
    // A time with no division is keyed "null", and cells are sorted with it: a made-up Id must sort before it,
    // as the cases' ids ("d1") do.
    Assert.isTrue(prefix.compareTo('null') < 0, 'key prefix ' + prefix);
  }

  /** Names a case id (null names nothing). */
  public void name(Object caseId) {
    if (caseId != null) {
      named.add((String) caseId);
    }
  }

  /** Names each case id of a list (null names nothing). */
  public void nameAll(Object caseIds) {
    for (Object each : listOf(caseIds)) {
      name(each);
    }
  }

  /** The Ids of a list of case ids (null is none). */
  public Set<Id> setOf(Object caseIds) {
    Set<Id> result = new Set<Id>();
    for (Object each : listOf(caseIds)) {
      result.add(of(each));
    }
    return result;
  }

  private static List<Object> listOf(Object caseIds) {
    return caseIds == null ? new List<Object>() : (List<Object>) caseIds;
  }

  /** Gives each id named its Id, in the ids' order. */
  public RulebookIds fix() {
    List<String> sorted = new List<String>(named);
    sorted.sort();
    for (Integer i = 0; i < sorted.size(); i++) {
      Id made = Id.valueOf(prefix + String.valueOf(i + 1).leftPad(12, '0'));
      byCase.put(sorted[i], made);
      back.put(made, sorted[i]);
    }
    return this;
  }

  public Id of(Object caseId) {
    return caseId == null ? null : byCase.get((String) caseId);
  }

  /** The Id as grid text, or null. */
  public String textOf(Object caseId) {
    Id made = of(caseId);
    return made == null ? null : String.valueOf(made);
  }

  public String caseOf(Id made) {
    return made == null ? null : back.get(made);
  }

  public List<Object> casesOf(List<Id> made) {
    List<Object> result = new List<Object>();
    for (Id each : made) {
      result.add(caseOf(each));
    }
    return result;
  }

  /** The text's "|"-separated part at `at`, an Id or "null", written back in the case's ids. */
  public String inKey(String key, Integer at) {
    List<String> parts = key.split('\\|');
    if (parts[at] != 'null') {
      parts[at] = caseOf(Id.valueOf(parts[at]));
    }
    return String.join(parts, '|');
  }
}
