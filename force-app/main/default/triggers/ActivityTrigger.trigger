trigger ActivityTrigger on Activity__c(
  before insert,
  before update,
  before delete,
  after insert
) {
  ArchivedSeasons.refuseChanges();
  ActivityTriggerHandler.handle(
    Trigger.operationType,
    Trigger.new,
    Trigger.oldMap
  );
}
