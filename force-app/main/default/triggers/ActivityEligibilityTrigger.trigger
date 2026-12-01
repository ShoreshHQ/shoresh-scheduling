trigger ActivityEligibilityTrigger on ActivityEligibility__c(
  before insert,
  before update,
  before delete
) {
  ArchivedSeasons.refuseChanges();
  ActivityEligibilityTriggerHandler.handle(Trigger.new, Trigger.old);
}
