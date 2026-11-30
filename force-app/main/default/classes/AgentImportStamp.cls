/**
 * The season's setup as one short stamp (docs/protocol/api.md API-1.80, API-1.81, API-1.84): how
 * many there are of each kind an import writes (ImportFields, each kind's stamp), and of what a
 * review also reads (the camp's remembered answers, the season's imports), and when the last of
 * them changed. Any change, addition or deletion since gives another stamp, so a save made from a
 * review of an older setup is refused (AgentImports). Built from the description of what imports
 * write, so a kind an import starts writing is in the stamp with it.
 * Counted, never kept: each kind is a count and a latest time, read in one query per record the
 * kinds hang on (the season, its programs, divisions, weeks, activities, elective sets, linked
 * choices, the camp), with the lists inside them (a list inside a query is not a query of its own).
 */
public with sharing class AgentImportStamp {
  // What a review reads besides what imports write: the season's imports and the camp's
  // remembered answers (every review); the weeks' days and special days' plans (Import last
  // year's).
  private static final List<Schema.SObjectField> READ_TOO = new List<Schema.SObjectField>{
    Import__c.Season__c,
    ImportAnswer__c.Camp__c
  };
  private static final List<Schema.SObjectField> SCHEDULES_READ_TOO = new List<Schema.SObjectField>{
    ScheduleDay__c.Schedule__c,
    PlanPart__c.Season__c
  };

  /** How many of one kind there are, and when the last of them changed. */
  private class Tally {
    private Integer n = 0;
    private Datetime at;

    private void add(SObject record) {
      n++;
      Datetime saved = (Datetime) record.get('SystemModstamp');
      if (at == null || saved > at) {
        at = saved;
      }
    }

    private String part() {
      return n + '@' + (at == null ? '' : String.valueOf(at.getTime()));
    }
  }

  /** The stamp: 16 letters and digits. */
  public static String of(Id seasonId, Id campId) {
    return digest(
      new Tallies(seasonId, campId).read(ImportKind.StampScope.SETUP, READ_TOO)
    );
  }

  /**
   * Import last year's stamp (API-1.84): the setup's, and also the weeks' schedules and their
   * days (it keeps last year's schedule as a version and may replace an earlier import's cells)
   * and the days special days are on and their plans (it puts days of their own on).
   */
  public static String withSchedules(Id seasonId, Id campId) {
    return of(seasonId, campId) +
      digest(
        new Tallies(seasonId, campId)
          .read(ImportKind.StampScope.SCHEDULES, SCHEDULES_READ_TOO)
      );
  }

  /** Tallies as 16 letters and digits. */
  private static String digest(List<Tally> kinds) {
    List<String> parts = new List<String>();
    for (Tally kind : kinds) {
      parts.add(kind.part());
    }
    return EncodingUtil.convertToHex(
        Crypto.generateDigest('SHA-256', Blob.valueOf(String.join(parts, '|')))
      )
      .left(16);
  }

  /** The tallies of one stamp, read by what each kind hangs on. */
  private with sharing class Tallies {
    private final Id seasonId;
    private final Id campId;
    // What the kinds hang on, in the order first named, and the links into each.
    private final List<Schema.SObjectType> parents = new List<Schema.SObjectType>();
    private final Map<Schema.SObjectType, List<Schema.SObjectField>> links = new Map<Schema.SObjectType, List<Schema.SObjectField>>();
    private Boolean seasonItself = false;

    private Tallies(Id seasonId, Id campId) {
      this.seasonId = seasonId;
      this.campId = campId;
    }

    private List<Tally> read(
      ImportKind.StampScope scope,
      List<Schema.SObjectField> readToo
    ) {
      for (ImportKind kind : ImportFields.kinds()) {
        if (kind.stamp != scope) {
          continue;
        }
        if (kind.under == null) {
          seasonItself = true;
        } else {
          hangs(kind.under);
        }
      }
      for (Schema.SObjectField link : readToo) {
        hangs(link);
      }
      List<Tally> result = new List<Tally>();
      for (Schema.SObjectType parent : parents) {
        result.addAll(tallyUnder(parent));
      }
      return result;
    }

    private void hangs(Schema.SObjectField link) {
      Schema.SObjectType parent = link.getDescribe().getReferenceTo()[0];
      if (!links.containsKey(parent)) {
        parents.add(parent);
        links.put(parent, new List<Schema.SObjectField>());
      }
      links.get(parent).add(link);
    }

    /** The season itself (first) and each list on one kind of parent, in order. */
    private List<Tally> tallyUnder(Schema.SObjectType parent) {
      Boolean own = seasonItself && parent == Season__c.SObjectType;
      List<String> relationships = new List<String>();
      List<String> columns = new List<String>{ 'Id' };
      if (own) {
        columns.add('SystemModstamp');
      }
      for (Schema.SObjectField link : links.get(parent)) {
        String relationship = ShoreshSchema.childRelationship(parent, link);
        relationships.add(relationship);
        columns.add('(SELECT SystemModstamp FROM ' + relationship + ')');
      }
      Tally itself = new Tally();
      List<Tally> lists = new List<Tally>();
      for (Integer i = 0; i < relationships.size(); i++) {
        lists.add(new Tally());
      }
      // Object, field and relationship names are the platform's own references.
      for (
        SObject record : Database.queryWithBinds(
          'SELECT ' +
            String.join(columns, ', ') +
            ' FROM ' +
            ShoreshSchema.queryName(parent) +
            ' WHERE ' +
            scopeOf(parent),
          new Map<String, Object>{ 'seasonId' => seasonId, 'campId' => campId },
          AccessLevel.USER_MODE
        )
      ) {
        if (own) {
          itself.add(record);
        }
        for (Integer i = 0; i < relationships.size(); i++) {
          // Walked in a loop, never held as a list: a list of any length reads in parts.
          for (SObject child : record.getSObjects(relationships[i])) {
            lists[i].add(child);
          }
        }
      }
      List<Tally> result = new List<Tally>();
      if (own) {
        result.add(itself);
      }
      result.addAll(lists);
      return result;
    }
  }

  /** Which of a kind of parent are this season's (the season and camp themselves by Id). */
  private static String scopeOf(Schema.SObjectType parent) {
    if (parent == Season__c.SObjectType) {
      return 'Id = :seasonId';
    }
    if (parent == Camp__c.SObjectType) {
      return 'Id = :campId';
    }
    return pathToSeason(parent) + ' = :seasonId';
  }

  /** The path from a kind to its season, by what each hangs on ("Program__r.Season__c"). */
  private static String pathToSeason(Schema.SObjectType type) {
    Schema.SObjectField under = ImportFields.kindOf(type).under;
    Schema.SObjectType parent = under.getDescribe().getReferenceTo()[0];
    return parent == Season__c.SObjectType
      ? ShoreshSchema.queryName(under)
      : under.getDescribe().getRelationshipName() + '.' + pathToSeason(parent);
  }
}
