/**
 * SeasonRecords is the org's schema: every kind of record inside a season is in it, with its
 * link up, so a new child of the season (or of anything in it) can't be left out of archive,
 * Undo's "in use" check or the camp snapshot. Reads only the schema; no records.
 */
@IsTest
private class SeasonRecordsTest {
  // Master-detail children of a season that are logs of what came and went, not its contents
  // (ADR 0029 choice 3).
  private static final Set<Schema.SObjectType> LOGS = new Set<Schema.SObjectType>{
    Import__c.SObjectType,
    Delivery__c.SObjectType
  };

  // Each kind holding records (the season, and every kind inside it) lists exactly its
  // master-detail children of this package's own objects, logs left out.
  @IsTest
  static void everyKindInsideASeasonIsListedWithItsLinkUp() {
    List<Schema.SObjectType> holders = new List<Schema.SObjectType>{
      Season__c.SObjectType
    };
    holders.addAll(SeasonRecords.kinds());
    for (Schema.SObjectType holder : holders) {
      Assert.areEqual(
        inSchema(holder),
        named(SeasonRecords.inside(holder)),
        'What is inside ' + holder + ' differs from the schema'
      );
    }
  }

  @IsTest
  static void aKindNamesItsSeasonOrItsParentNeverBoth() {
    Assert.areEqual(
      Week__c.Season__c,
      SeasonRecords.seasonField(Week__c.SObjectType)
    );
    Assert.isNull(SeasonRecords.parentField(Week__c.SObjectType));
    Assert.areEqual(
      Group__c.Division__c,
      SeasonRecords.parentField(Group__c.SObjectType)
    );
    Assert.isNull(SeasonRecords.seasonField(Group__c.SObjectType));
    Assert.isNull(SeasonRecords.seasonField(Import__c.SObjectType));
    Assert.isNull(SeasonRecords.parentField(Import__c.SObjectType));
    Assert.isFalse(SeasonRecords.kinds().contains(Season__c.SObjectType));
    Assert.isTrue(SeasonRecords.inside(Location__c.SObjectType).isEmpty());
  }

  // ImportFields stays its own written allow-list (the security review's rule for Undo); it may
  // only name records inside a season, the season itself, and the camp's words.
  @IsTest
  static void importsWriteOnlyASeasonsRecordsTheSeasonAndCampWords() {
    Set<Schema.SObjectType> allowed = SeasonRecords.kinds();
    allowed.add(Season__c.SObjectType);
    allowed.add(CampLabel__c.SObjectType);
    for (ImportKind kind : ImportFields.kinds()) {
      Schema.SObjectType written = kind.type;
      Assert.isTrue(
        allowed.contains(written),
        written + ' is written by imports but is not in a season'
      );
    }
  }

  /** The holder's master-detail children of our own objects, logs left out, as names. */
  private static List<String> inSchema(Schema.SObjectType holder) {
    Map<Schema.SObjectType, Schema.SObjectField> found = new Map<Schema.SObjectType, Schema.SObjectField>();
    for (
      Schema.ChildRelationship child : holder.getDescribe()
        .getChildRelationships()
    ) {
      Schema.SObjectType kind = child.getChildSObject();
      Schema.SObjectField link = child.getField();
      if (
        !LOGS.contains(kind) &&
        isOwn(kind) &&
        link.getDescribe().getRelationshipOrder() != null
      ) {
        found.put(kind, link);
      }
    }
    return named(found);
  }

  private static Boolean isOwn(Schema.SObjectType kind) {
    Schema.DescribeSObjectResult described = kind.getDescribe(
      SObjectDescribeOptions.DEFERRED
    );
    return described.isCustom() &&
      described.getName() == ownPrefix() + described.getLocalName();
  }

  /** The org's own prefix, never the test-only simulated one (ShoreshSchema.prefix() follows that). */
  private static String ownPrefix() {
    Schema.DescribeSObjectResult camp = Camp__c.SObjectType.getDescribe(
      SObjectDescribeOptions.DEFERRED
    );
    return camp.getName().removeEnd(camp.getLocalName());
  }

  /** "Group__c.Division__c" for each kind and link, sorted. */
  private static List<String> named(
    Map<Schema.SObjectType, Schema.SObjectField> links
  ) {
    List<String> names = new List<String>();
    for (Schema.SObjectType kind : links.keySet()) {
      names.add(
        ShoreshSchema.localName(kind) +
          '.' +
          ShoreshSchema.localName(links.get(kind))
      );
    }
    names.sort();
    return names;
  }
}
