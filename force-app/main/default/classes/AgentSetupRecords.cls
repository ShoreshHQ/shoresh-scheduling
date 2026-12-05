/**
 * The setup record a person's AI names (docs/protocol/api.md API-1.47, API-1.48): one of the
 * kinds Camp Setup edits and deletes, found in the season by its kind (the model word, like
 * "group", or the camp's own, like "bunk") and its name, as camps type names. A name two programs
 * both use is asked about (program), never picked; a kind or name that isn't there is refused
 * naming the ones there are (API-1.25). Read in user mode: the person's own access.
 */
public with sharing class AgentSetupRecords {
  // The kinds Camp Setup renames and deletes, by model term, in the screen's order.
  private static final List<String> KINDS = new List<String>{
    'Week',
    'Program',
    'Division',
    'Group',
    'TimeBlock',
    'LocationType',
    'Location',
    'StaffMember',
    'Activity',
    'FixedActivity',
    'RecurringActivity',
    'SpecialDay',
    'SpecialEvent',
    'ElectiveSet'
  };

  /**
   * The record found: its Id and name, its kind in the camp's word, and the camp's words; its
   * kind's model term, its season, and its program (null for a season-wide kind).
   */
  public class Found {
    public Id id;
    public String name;
    public String kind;
    public CampLabels labels;
    public String term;
    public Id seasonId;
    public Id programId;
  }

  /** The season and the kind asked about (season, kind), with no record yet: for an add. */
  public static Found kindIn(Map<String, Object> body) {
    AgentWeeks.requireScheduler();
    Season__c season = OutgoingRows.seasonCalled(
      AgentFields.text(body, 'season')
    );
    Found result = new Found();
    result.seasonId = season.Id;
    result.labels = CampLabels.forCamp(
      [SELECT Camp__c FROM Season__c WHERE Id = :season.Id WITH USER_MODE]
      .Camp__c
    );
    result.term = termOf(AgentFields.text(body, 'kind'), result.labels);
    result.kind = result.labels.singularInSentence(result.term);
    return result;
  }

  /** The one record of that kind and name in the season (season, kind, name, program). */
  public static Found find(Map<String, Object> body) {
    Found result = kindIn(body);
    CampLabels labels = result.labels;
    String term = result.term;
    Id seasonId = result.seasonId;
    String name = AgentFields.text(body, 'name');
    if (String.isBlank(name)) {
      throw new SchedulingException(
        'Say which ' + labels.singularInSentence(term) + ' (name).'
      );
    }
    List<SObject> rows = rowsOf(term, seasonId);
    String programName = AgentFields.text(body, 'program');
    if (String.isNotBlank(programName)) {
      // The program named, found among the season's as API-1.25 finds a name.
      rows = inProgram(
        rows,
        FoundByName.one(rowsOf('Program', seasonId), programName, 'Program').Id
      );
    }
    SObject row = onlyOne(
      rows,
      new List<String>{
        labels.singularInSentence(term),
        labels.pluralInSentence(term),
        labels.singularInSentence('Program'),
        name
      }
    );
    result.id = row.Id;
    result.name = (String) row.get('Name');
    result.programId = programIdOf(row);
    return result;
  }

  /** The Id of the program a record sits in (null for a season-wide kind). */
  private static Id programIdOf(SObject row) {
    if (row instanceof Group__c) {
      Division__c division = ((Group__c) row).Division__r;
      return division?.Program__c;
    } else if (row instanceof Division__c) {
      return ((Division__c) row).Program__c;
    } else if (row instanceof TimeBlock__c) {
      return ((TimeBlock__c) row).Program__c;
    } else if (row instanceof FixedActivity__c) {
      return ((FixedActivity__c) row).Program__c;
    } else if (row instanceof RecurringActivity__c) {
      return ((RecurringActivity__c) row).Program__c;
    }
    return null;
  }

  /** The model term the kind names, by the model's word or the camp's; refused otherwise. */
  private static String termOf(String kind, CampLabels labels) {
    String asked = IncomingBatch.fold(kind.replace('_', ' '));
    List<String> said = new List<String>();
    for (String term : KINDS) {
      String model = CampLabels.modelTermsOnly().singular(term);
      String own = labels.singular(term);
      if (
        asked == IncomingBatch.fold(model) ||
        asked == IncomingBatch.fold(own) ||
        asked == IncomingBatch.fold(term)
      ) {
        return term;
      }
      said.add(own.toLowerCase());
    }
    throw new SchedulingException(
      (String.isBlank(kind)
          ? 'Say what kind of thing it is (kind). '
          : 'Shoresh\'s setup has no kind "' + kind.left(40) + '". ') +
        'The kinds: ' +
        String.join(said, ', ') +
        '.'
    );
  }

  /** The records of that kind the season holds, each with its program when it has one. */
  private static List<SObject> rowsOf(String term, Id seasonId) {
    switch on term {
      when 'Week' {
        return [
          SELECT Id, Name
          FROM Week__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY StartDate__c, SortOrder__c, Id
        ];
      }
      when 'Program' {
        return [
          SELECT Id, Name
          FROM Program__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY SortOrder__c NULLS LAST, Name, Id
        ];
      }
      when 'Division' {
        // DIV-1.1: a holding "No division" record is never a division on any screen.
        return [
          SELECT Id, Name, Program__c, Program__r.Name
          FROM Division__c
          WHERE Program__r.Season__c = :seasonId AND NoDivision__c = FALSE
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
      when 'Group' {
        return [
          SELECT Id, Name, Division__r.Program__c, Division__r.Program__r.Name
          FROM Group__c
          WHERE Division__r.Program__r.Season__c = :seasonId
          WITH USER_MODE
          ORDER BY
            Division__r.Program__r.SortOrder__c NULLS LAST,
            Division__r.Program__r.Name,
            Division__r.Program__c,
            Division__r.SortOrder__c NULLS LAST,
            Division__r.Name,
            Division__c,
            SortOrder__c NULLS LAST,
            Name,
            Id
        ];
      }
      when 'TimeBlock' {
        return [
          SELECT Id, Name, Program__c, Program__r.Name
          FROM TimeBlock__c
          WHERE Program__r.Season__c = :seasonId
          WITH USER_MODE
          ORDER BY
            Program__r.SortOrder__c NULLS LAST,
            Program__r.Name,
            Program__c,
            StartTime__c,
            SortOrder__c,
            Id
        ];
      }
      when 'LocationType' {
        return [
          SELECT Id, Name
          FROM LocationType__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY SortOrder__c NULLS LAST, Name, Id
        ];
      }
      when 'Location' {
        return [
          SELECT Id, Name
          FROM Location__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY
            LocationType__r.SortOrder__c NULLS LAST,
            LocationType__r.Name NULLS LAST,
            SortOrder__c NULLS LAST,
            Name,
            Id
        ];
      }
      when 'StaffMember' {
        return [
          SELECT Id, Name
          FROM StaffMember__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY SortOrder__c NULLS LAST, Name, Id
        ];
      }
      when 'Activity' {
        return [
          SELECT Id, Name
          FROM Activity__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY SortOrder__c NULLS LAST, Name, Id
        ];
      }
      when 'FixedActivity' {
        return [
          SELECT Id, Name, Program__c, Program__r.Name
          FROM FixedActivity__c
          WHERE Program__r.Season__c = :seasonId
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
      when 'RecurringActivity' {
        return [
          SELECT Id, Name, Program__c, Program__r.Name
          FROM RecurringActivity__c
          WHERE Program__r.Season__c = :seasonId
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
      when 'SpecialDay' {
        return [
          SELECT Id, Name
          FROM SpecialDay__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY SortOrder__c NULLS LAST, Name, Id
        ];
      }
      when 'SpecialEvent' {
        return [
          SELECT Id, Name
          FROM SpecialEvent__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY SortOrder__c NULLS LAST, Name, Id
        ];
      }
      when else {
        return [
          SELECT Id, Name
          FROM ElectiveSet__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY Name, Id
        ];
      }
    }
  }

  /** The program a record sits in ('' for a season-wide kind). */
  private static String programOf(SObject row) {
    Schema.SObjectType kind = row.getSObjectType();
    SObject program;
    if (kind == Group__c.SObjectType) {
      SObject division = row.getSObject(Group__c.Division__c);
      program = division == null
        ? null
        : division.getSObject(Division__c.Program__c);
    } else if (kind == Division__c.SObjectType) {
      program = row.getSObject(Division__c.Program__c);
    } else if (kind == TimeBlock__c.SObjectType) {
      program = row.getSObject(TimeBlock__c.Program__c);
    } else if (kind == FixedActivity__c.SObjectType) {
      program = row.getSObject(FixedActivity__c.Program__c);
    } else if (kind == RecurringActivity__c.SObjectType) {
      program = row.getSObject(RecurringActivity__c.Program__c);
    }
    return program == null ? '' : (String) program.get('Name');
  }

  /**
   * The one row of the name asked, found as API-1.25 finds a name: spelled exactly so, else
   * reading the same. Rows of that name in different programs are asked about, naming the
   * programs; others are refused naming each row; none is refused naming the ones there are.
   * words: the kind in the camp's words, singular then plural, then the camp's Program word, then
   * the name asked.
   */
  private static SObject onlyOne(List<SObject> rows, List<String> words) {
    String name = words[3];
    List<SObject> found = FoundByName.called(rows, name);
    if (found.size() == 1) {
      return found[0];
    }
    if (found.isEmpty()) {
      throw new SchedulingException(FoundByName.noneSaid(words, name, rows));
    }
    List<String> programs = new List<String>();
    for (SObject row : found) {
      programs.add(programOf(row));
    }
    throw new SchedulingException(manySaid(found, programs, words));
  }

  /** The rows in that program. */
  private static List<SObject> inProgram(List<SObject> rows, Id programId) {
    List<SObject> result = new List<SObject>();
    for (SObject row : rows) {
      if (programIdOf(row) == programId) {
        result.add(row);
      }
    }
    return result;
  }

  /**
   * Two or more setup rows found for a name (programs: each one's program, blank for none): in
   * different programs, asked which program; otherwise each row named. words: the kind, singular
   * then plural, then the camp's Program word, then the name asked.
   */
  private static String manySaid(
    List<SObject> found,
    List<String> programs,
    List<String> words
  ) {
    Set<String> apart = new Set<String>(programs);
    if (apart.contains('') || apart.size() < found.size()) {
      return FoundByName.sameNameSaid(found, words[1]);
    }
    return 'More than one ' +
      words[0] +
      ' is called "' +
      words[3].left(80) +
      '". Say which ' +
      words[2] +
      ' (program): ' +
      String.join(programs, ', ') +
      '.';
  }
}
