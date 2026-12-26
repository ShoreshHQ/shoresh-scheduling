/**
 * What the run's week has closed among the set's offerings (ELECT-4.13), read once with the run: the
 * confirmed offerings closed now (none on a final run, whose rosters stay as finalized), and, for a
 * final run, whether a seat of it is in something closed since, so it shows as out of date.
 */
public with sharing class ElectiveClosedWeek {
  public Set<Id> offerings = new Set<Id>();
  public Boolean sinceFinal = false;
}
