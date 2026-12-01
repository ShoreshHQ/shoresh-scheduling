trigger ActivityTrigger on Activity__c(
  before insert,
  before update,
  before delete,
  after insert
) {
  if (Trigger.isAfter) {
    // Nothing is guessed about it yet: who can do it or its periods, added next, look for none
    // (SetupGuessForget).
    SetupGuessForget.made(Trigger.newMap.keySet());
    return;
  }
  ArchivedSeasons.refuseChanges();
  ActivityTriggerHandler.handle(
    Trigger.operationType,
    Trigger.new,
    Trigger.oldMap
  );
}
