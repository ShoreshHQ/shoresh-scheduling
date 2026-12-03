/**
 * The season's setup as one short stamp (docs/protocol/api.md API-1.80, API-1.81, API-1.84): how
 * many there are of each kind an import writes (ImportFields, each kind's stamp), and of what a
 * review also reads (the camp's remembered answers, the season's imports), and when the last of
 * them changed. Any change, addition or deletion since gives another stamp, so a save made from a
 * review of an older setup is refused (ImportSeen, by each import's own save). Built from the description of what imports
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
    return new Tallies(seasonId, campId)
      .scope(ImportKind.StampScope.SETUP, READ_TOO)
      .digests()[0];
  }

  /**
   * Import last year's stamp (API-1.84): the setup's, and also the weeks' schedules and their
   * days (it keeps last year's schedule as a version and may replace an earlier import's cells)
   * and the days special days are on and their plans (it puts days of their own on). Both halves
   * are read together, each kind of parent once (the season and its programs hold kinds of both).
   */
  public static String withSchedules(Id seasonId, Id campId) {
    List<String> halves = new Tallies(seasonId, campId)
      .scope(ImportKind.StampScope.SETUP, READ_TOO)
      .scope(ImportKind.StampScope.SCHEDULES, SCHEDULES_READ_TOO)
      .digests();
    return halves[0] + halves[1];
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

  /** What one stamp counts: the kinds of parent in the order first named, and its links into each. */
  private class Part {
    private final List<Schema.SObjectType> parents = new List<Schema.SObjectType>();
    private final Map<Schema.SObjectType, List<Schema.SObjectField>> links = new Map<Schema.SObjectType, List<Schema.SObjectField>>();
    private Boolean seasonItself = false;

    private void hangs(Schema.SObjectField link) {
      Schema.SObjectType parent = link.getDescribe().getReferenceTo()[0];
      if (!links.containsKey(parent)) {
        parents.add(parent);
        links.put(parent, new List<Schema.SObjectField>());
      }
      links.get(parent).add(link);
    }
  }

  /** The tallies of one or more stamps, read by what each kind hangs on, each parent once. */
  private with sharing class Tallies {
    private final Id seasonId;
    private final Id campId;
    private final List<Part> parts = new List<Part>();
    // Each kind of parent's lists' tallies, in the order its links were asked for; the season's own.
    private final Map<Schema.SObjectType, List<Tally>> lists = new Map<Schema.SObjectType, List<Tally>>();
    private final Tally season = new Tally();

    private Tallies(Id seasonId, Id campId) {
      this.seasonId = seasonId;
      this.campId = campId;
    }

    /** One more stamp: the kinds of this scope, and what its review also reads. */
    private Tallies scope(
      ImportKind.StampScope scope,
      List<Schema.SObjectField> readToo
    ) {
      Part part = new Part();
      for (ImportKind kind : ImportFields.kinds()) {
        if (kind.stamp != scope) {
          continue;
        }
        if (kind.under == null) {
          part.seasonItself = true;
        } else {
          part.hangs(kind.under);
        }
      }
      for (Schema.SObjectField link : readToo) {
        part.hangs(link);
      }
      parts.add(part);
      return this;
    }

    /** Each stamp in the order asked, as 16 letters and digits. */
    private List<String> digests() {
      readEachParentOnce();
      // Each stamp's links into a parent follow the earlier stamps' there, in the order read.
      Map<Schema.SObjectType, Integer> taken = new Map<Schema.SObjectType, Integer>();
      List<String> result = new List<String>();
      for (Part part : parts) {
        result.add(digest(talliesOf(part, taken)));
      }
      return result;
    }

    /** Every kind of parent any stamp hangs on, in the order first named, read once. */
    private void readEachParentOnce() {
      List<Schema.SObjectType> parents = new List<Schema.SObjectType>();
      Map<Schema.SObjectType, List<Schema.SObjectField>> links = new Map<Schema.SObjectType, List<Schema.SObjectField>>();
      Boolean seasonItself = false;
      for (Part part : parts) {
        seasonItself = seasonItself || part.seasonItself;
        for (Schema.SObjectType parent : part.parents) {
          if (!links.containsKey(parent)) {
            parents.add(parent);
            links.put(parent, new List<Schema.SObjectField>());
          }
          links.get(parent).addAll(part.links.get(parent));
        }
      }
      for (Schema.SObjectType parent : parents) {
        tallyUnder(
          parent,
          links.get(parent),
          seasonItself && parent == Season__c.SObjectType
        );
      }
    }

    /**
     * One stamp's tallies: the season itself (first) and each list on one kind of parent, in
     * order; taken says how many of each parent's lists earlier stamps had.
     */
    private List<Tally> talliesOf(
      Part part,
      Map<Schema.SObjectType, Integer> taken
    ) {
      List<Tally> kinds = new List<Tally>();
      for (Schema.SObjectType parent : part.parents) {
        if (part.seasonItself && parent == Season__c.SObjectType) {
          kinds.add(season);
        }
        Integer first = taken.containsKey(parent) ? taken.get(parent) : 0;
        Integer count = part.links.get(parent).size();
        for (Integer i = first; i < first + count; i++) {
          kinds.add(lists.get(parent)[i]);
        }
        taken.put(parent, first + count);
      }
      return kinds;
    }

    /** Reads one kind of parent with every list on it asked for, tallying each. */
    private void tallyUnder(
      Schema.SObjectType parent,
      List<Schema.SObjectField> under,
      Boolean own
    ) {
      List<String> relationships = new List<String>();
      List<Tally> tallies = new List<Tally>();
      lists.put(parent, tallies);
      List<String> columns = new List<String>{ 'Id' };
      if (own) {
        columns.add('SystemModstamp');
      }
      for (Schema.SObjectField link : under) {
        String relationship = ShoreshSchema.childRelationship(parent, link);
        relationships.add(relationship);
        tallies.add(new Tally());
        columns.add('(SELECT SystemModstamp FROM ' + relationship + ')');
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
          season.add(record);
        }
        for (Integer i = 0; i < relationships.size(); i++) {
          // Walked in a loop, never held as a list: a list of any length reads in parts.
          for (SObject child : record.getSObjects(relationships[i])) {
            tallies[i].add(child);
          }
        }
      }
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
