trigger DivisionTrigger on Division__c(
  before insert,
  before update,
  before delete
) {
  ArchivedSeasons.refuseChanges();
  FormerNames.noteRenames(Division__c.FormerNames__c);
  // CLOSE-1.2: its groups' week-off marks go with it, however it is deleted.
  WeekExceptions.divisionsDeleting();
}
