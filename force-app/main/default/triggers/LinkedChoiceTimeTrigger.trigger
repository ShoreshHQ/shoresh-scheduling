trigger LinkedChoiceTimeTrigger on LinkedChoiceTime__c(
  before insert,
  before update,
  before delete
) {
  ArchivedSeasons.refuseChanges();
  LinkedChoiceTriggers.linkedChoiceTimesSaving(Trigger.new);
  // MEMO-8.2: a linked choice's periods changed are no longer a guess, whoever changed them.
  SetupGuessForget.linkedChoiceTimesSaved(Trigger.new, Trigger.old);
}
