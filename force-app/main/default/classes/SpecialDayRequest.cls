/**
 * What the screen asks for: a special day put on or taken off a weekday of a week
 * (SpecialDayPlacing). answer: SpecialDayPlacing.REPLACE once the director said yes to the question.
 */
public with sharing class SpecialDayRequest {
  @AuraEnabled
  public Id specialDayId { get; set; }
  @AuraEnabled
  public Id weekId { get; set; }
  // The weekday ("Friday").
  @AuraEnabled
  public String day { get; set; }
  @AuraEnabled
  public String answer { get; set; }
}
