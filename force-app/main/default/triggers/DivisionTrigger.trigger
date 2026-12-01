trigger DivisionTrigger on Division__c(
  before insert,
  before update,
  before delete
) {
  ArchivedSeasons.refuseChanges();
  FormerNames.noteRenames(Division__c.FormerNames__c);
  // CLOSE-1.2: refused in plain words outside the screens while its groups have weeks off.
  WeekExceptions.refuseDivisionDeletes();
}
