/**
 * The divisions a person's AI names on a linked choice (docs/protocol/api.md API-1.132, API-1.133),
 * as the linked choices editor's chips offer them: where the set sits, else every one of the
 * season, and any it names already. A name two programs share is asked about, never picked. Read
 * in user mode: the person's own access.
 */
public with sharing class AgentLinkedDivisions {
  private AgentLinkedChoiceRefs refs;
  // The ones it names: one of them settles a name two programs share.
  public Set<Id> held = new Set<Id>();

  public AgentLinkedDivisions(AgentLinkedChoiceRefs refs) {
    this.refs = refs;
  }

  /** The divisions the editor's chips offer: where the set sits, else every one of the season. */
  public List<Division__c> offered() {
    Set<Id> there = new Set<Id>();
    for (LinkedChoicePlaces.Cell cell : refs.places().cells) {
      there.addAll(cell.divisionIds);
    }
    List<Division__c> result = new List<Division__c>();
    for (Division__c each : divisions()) {
      if (there.isEmpty() || there.contains(each.Id)) {
        result.add(each);
      }
    }
    return result;
  }

  /** The divisions a linked choice names now. */
  public List<Division__c> namedBy(LinkedChoice__c choice) {
    Set<Id> named = new Set<Id>();
    if (choice != null) {
      for (Coverage__c row : choice.Coverages__r) {
        named.add(row.Division__c);
      }
    }
    List<Division__c> result = new List<Division__c>();
    for (Division__c each : divisions()) {
      if (named.contains(each.Id)) {
        result.add(each);
      }
    }
    return result;
  }

  /** The season's divisions; a holding record is no division (DIV-1.1). */
  private List<Division__c> divisions() {
    return [
      SELECT Id, Name, Program__r.Name
      FROM Division__c
      WHERE Program__r.Season__c = :refs.season.Id AND NoDivision__c = FALSE
      WITH USER_MODE
      ORDER BY
        Program__r.SortOrder__c NULLS LAST,
        Program__r.Name,
        Program__c,
        SortOrder__c NULLS LAST,
        Name,
        Id
    ];
  }

  /** The divisions named (text, or {name, program}), each one of those offered. */
  public List<Id> idsOf(List<Object> asked, List<Division__c> offered) {
    List<Id> result = new List<Id>();
    for (Object each : asked) {
      result.add(idOf(each, offered));
    }
    return result;
  }

  private Id idOf(Object asked, List<Division__c> offered) {
    Map<String, Object> said = asked instanceof Map<String, Object>
      ? (Map<String, Object>) asked
      : new Map<String, Object>{
          'name' => asked instanceof String ? asked : ''
        };
    String name = AgentFields.text(said, 'name');
    String program = AgentFields.text(said, 'program');
    List<Division__c> inProgram = new List<Division__c>();
    List<String> names = new List<String>();
    for (Division__c each : offered) {
      if (inProgram(each.Program__r.Name, program, offered)) {
        inProgram.add(each);
        names.add(each.Name);
      }
    }
    // As every name is found (FoundByName): spelled exactly so wins over a look-alike.
    List<Division__c> found = new List<Division__c>();
    List<String> programs = new List<String>();
    for (Integer i : FoundByName.called(names, name)) {
      found.add(inProgram[i]);
      programs.add(inProgram[i].Program__r.Name);
    }
    settle(found);
    if (found.size() == 1) {
      return found[0].Id;
    }
    programs.sort();
    throw new SchedulingException(
      found.isEmpty()
        ? refs.electiveSet.Name +
          ' has no ' +
          refs.labels.singularInSentence('Division') +
          ' "' +
          name.left(80) +
          '" to choose here.' +
          ' Nothing was changed.'
        : String.join(programs, ' and ') +
          ' both have a ' +
          refs.labels.singularInSentence('Division') +
          ' called "' +
          name.left(80) +
          '", so Shoresh can\'t tell which you mean ({"name", "program"} says whose).' +
          ' Nothing was changed.'
    );
  }

  /** A name two programs share, where only one of them is held: that one. */
  private void settle(List<Division__c> found) {
    List<Division__c> own = new List<Division__c>();
    for (Division__c each : found) {
      if (held.contains(each.Id)) {
        own.add(each);
      }
    }
    if (found.size() > 1 && own.size() == 1) {
      found.clear();
      found.addAll(own);
    }
  }

  /** Whether a division's program is the one asked (any, when none is), found as names are. */
  private static Boolean inProgram(
    String its,
    String program,
    List<Division__c> offered
  ) {
    if (String.isBlank(program)) {
      return true;
    }
    List<String> programs = new List<String>();
    for (Division__c each : offered) {
      programs.add(each.Program__r.Name);
    }
    for (Integer i : FoundByName.called(programs, program)) {
      if (programs[i].equals(its)) {
        return true;
      }
    }
    return false;
  }
}
