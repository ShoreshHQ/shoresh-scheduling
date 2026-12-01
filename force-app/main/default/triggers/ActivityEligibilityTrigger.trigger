trigger ActivityEligibilityTrigger on ActivityEligibility__c(
  before insert,
  before update,
  before delete
) {
  ArchivedSeasons.refuseChanges();
  ActivityEligibilityTriggerHandler.beforeSave(Trigger.new);
  // MEMO-8.2: who can do an activity changed is no longer a guess, whoever changed it.
  SetupGuessForget.eligibilitiesSaved(Trigger.new, Trigger.old);
}
