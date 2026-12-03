/**
 * Import last year plans for tests as the screen sends them once their review is read
 * (CORE-6.33): with the stamp of the setup as it is now. Made-up camps only.
 */
@IsTest
public class ImportTestStamps {
  /**
   * An Import last year plan as the screen sends it once its review is read (CORE-6.33): with the
   * stamp of the setup, weeks' schedules and special days' plans as they are now (seen), unless
   * the test said otherwise. Text that isn't a plan, or a season not found, is sent as it is.
   */
  public static String lastYearSeen(String planText) {
    Map<String, Object> plan;
    try {
      plan = (Map<String, Object>) JSON.deserializeUntyped(planText);
    } catch (Exception e) {
      return planText;
    }
    Object season = plan.get('seasonId');
    if (plan.containsKey('seen') || !(season instanceof String)) {
      return planText;
    }
    Id seasonId = (Id) (String) season;
    for (Season__c row : [
      SELECT Camp__c
      FROM Season__c
      WHERE Id = :seasonId
      WITH SYSTEM_MODE
    ]) {
      plan.put('seen', AgentImportStamp.withSchedules(seasonId, row.Camp__c));
    }
    return JSON.serialize(plan);
  }
}
