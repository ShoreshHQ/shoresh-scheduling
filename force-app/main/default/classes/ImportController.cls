/** Server side of Import last year (slice 4b): saving the setup the director reviewed. */
public with sharing class ImportController {
  /**
   * Adds the reviewed setup, all or none, only while the setup is as the review read it
   * (CORE-6.33). plan: the JSON the import screen builds (c/importEngine planFor), with
   * the stamp getLastYearToReview gave (seen). Returns how many of each thing were added and
   * changed.
   */
  @AuraEnabled
  public static ImportSetupSaves.Result saveSetup(String plan) {
    TermsGate.require();
    try {
      return ImportSetupSaves.save(plan, null);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }

  /**
   * Adds and changes the setup list a director imported on one screen (slice 4c), all or none.
   * plan: the JSON the screen builds (c/lists listPlan).
   */
  @AuraEnabled
  public static ImportSetupSaves.Result saveList(String plan) {
    TermsGate.require();
    try {
      return ImportListSaves.save(plan, null);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }

  /**
   * Imports a camp workbook on Roots (slice 4c part D): every list, the weeks, the weeks items
   * run, and the camp's words, all or none, undone together. plan: c/lists workbookPlan.
   */
  @AuraEnabled
  public static ImportSetupSaves.Result saveWorkbook(String plan) {
    TermsGate.require();
    try {
      return ImportListSaves.saveWorkbook(plan, null);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }

  /**
   * The season setup a list or worksheet review starts from, with its stamp (seen), read together
   * so the save can say the setup is still as reviewed (CORE-6.29).
   */
  @AuraEnabled
  public static SeasonSetupReader.SeasonSetup getSetupToReview(
    Id seasonId,
    Id campId
  ) {
    TermsGate.require();
    try {
      return toReview(seasonId, campId, false);
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
  }

  /**
   * The season setup Import last year's review starts from, with its stamp (seen), which also
   * covers the weeks' schedules and special days' plans the review reads (CORE-6.33, API-1.84).
   */
  @AuraEnabled
  public static SeasonSetupReader.SeasonSetup getLastYearToReview(
    Id seasonId,
    Id campId
  ) {
    TermsGate.require();
    try {
      return toReview(seasonId, campId, true);
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
  }

  private static SeasonSetupReader.SeasonSetup toReview(
    Id seasonId,
    Id campId,
    Boolean lastYear
  ) {
    // The stamp first, then the setup: a change between the two is refused needlessly, never
    // missed (the setup read would show it, the stamp would not).
    Id camp = campOf(seasonId, campId);
    String seen = lastYear
      ? AgentImportStamp.withSchedules(seasonId, camp)
      : AgentImportStamp.of(seasonId, camp);
    SeasonSetupReader.SeasonSetup setup = SeasonSetupReader.readForScreen(
      seasonId,
      campId
    );
    setup.seen = seen;
    return setup;
  }

  /** The camp the screen shows, or (none said) the season's own. */
  private static Id campOf(Id seasonId, Id campId) {
    if (campId != null) {
      return campId;
    }
    for (Season__c season : [
      SELECT Camp__c
      FROM Season__c
      WHERE Id = :seasonId
      WITH USER_MODE
    ]) {
      return season.Camp__c;
    }
    return null;
  }

  /** The answers this camp gave before, so a similar file does not ask again. */
  @AuraEnabled
  public static List<ImportAnswers.Answer> getAnswers(Id campId) {
    TermsGate.require();
    try {
      return ImportAnswers.forCamp(campId);
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
  }

  /**
   * The items an earlier import brought in that no one has changed since (INGEST-5.7, 5.8): a
   * second import updates them without asking and lists them when its file lacks them.
   */
  @AuraEnabled
  public static ImportProvenance.Standing getImported(Id seasonId) {
    TermsGate.require();
    try {
      return ImportProvenance.standing(seasonId);
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
  }

  /** The files of the last import, while it has questions open, to answer them now (INGEST-5.5). */
  @AuraEnabled
  public static String getOpenFiles(Id importId) {
    TermsGate.require();
    try {
      return ImportLog.openFiles(importId);
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
  }

  /** Undo last import: removes what it created and puts back what it changed, keeping edits. */
  @AuraEnabled
  public static ImportUndo.Result undoImport(Id importId) {
    TermsGate.require();
    try {
      return ImportUndo.undo(importId);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }
}
