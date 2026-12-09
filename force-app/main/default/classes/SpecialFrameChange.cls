/**
 * One change to a special schedule's frame (its time blocks or stations), as the screen sends it
 * (SpecialScheduleFrame).
 */
public with sharing class SpecialFrameChange {
  /**
   * addBlock, changeBlock, moveBlock, removeBlock; addStation, renameStation, moveStation,
   * removeStation; clear.
   */
  @AuraEnabled
  public String action { get; set; }
  /** The time block or station changed (its id in the plan). */
  @AuraEnabled
  public String targetId { get; set; }
  @AuraEnabled
  public String name { get; set; }
  /** "HH:mm". */
  @AuraEnabled
  public String startTime { get; set; }
  @AuraEnabled
  public String endTime { get; set; }
  /** -1 (earlier, or left) or 1 (later, or right). */
  @AuraEnabled
  public Integer direction { get; set; }
  /**
   * A Clear the person said yes to after the question that the plan can't be read: why, as the
   * question showed it (SpecialPlanState.saidYes). It replaces that plan with an empty one
   * (SPECIAL-6.4).
   */
  @AuraEnabled
  public String unreadableSeen { get; set; }
}
