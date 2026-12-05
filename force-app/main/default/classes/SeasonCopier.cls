/**
 * "Copy last season": makes a new season with new dates and new records for everything set up
 * in it (structure, locations, activities, who can do them, fixed and recurring activities and
 * who they cover, week exceptions, elective sets with their offerings and linked choices), each
 * linked to its original by CopiedFrom__c (decision: setup belongs to a season). Campers and
 * elective runs are not copied.
 * The original season and everything in it is only read, never written.
 *
 * The copy is the new season's import (Greg, 2026-11-02): everything it makes is kept in the
 * import log, so Undo last import takes it all away again, the new season with it
 * (docs/import/review.md INGEST-5.10).
 *
 * Dates move by the number of days between the old and new start dates, so each week keeps its
 * length and position. If that shift is not a whole number of weeks, weeks land on different
 * weekdays; the preview says so rather than adjusting anything silently.
 */
public with sharing class SeasonCopier implements SetupWrite.Steps {
  private final Season__c source;
  private final Integer shiftDays;
  private final CampLabels labels;
  // Everything the copy makes, kept for Undo last import.
  private final ImportWriter log = new ImportWriter(null);
  private String newName;
  private Id copied;

  public SeasonCopier(Id sourceSeasonId, Date newStartDate) {
    List<Season__c> found = new List<Season__c>();
    if (Schema.sObjectType.Season__c.isAccessible()) {
      found = [
        SELECT
          Id,
          Name,
          Camp__c,
          StartDate__c,
          EndDate__c,
          ShrinkShortWeek__c,
          NumberedDays__c,
          // Its location types, locations and staff (ADR 0031 piece B), read with it: Copy season
          // stays under its query bound.
          (SELECT Id, Name, SortOrder__c FROM LocationTypes__r),
          (
            SELECT
              Id,
              Name,
              GroupsThatFit__c,
              LocationType__c,
              Area__c,
              Notes__c,
              SortOrder__c
            FROM Locations__r
          ),
          (
            SELECT
              Id,
              Name,
              Notes__c,
              SortOrder__c,
              SourceSystem__c,
              OutsideId__c
            FROM StaffMembers__r
          )
        FROM Season__c
        WHERE Id = :sourceSeasonId
        WITH USER_MODE
      ];
    }
    if (found.isEmpty()) {
      throw new CopyException(
        AgentRefusal.withFix(
          'That was not found, or you don\'t have access to it.',
          'Reload the page.'
        )
      );
    }
    source = found[0];
    labels = CampLabels.forCamp(source.Camp__c);
    if (newStartDate == null) {
      throw new CopyException(
        'Choose a start date for the new ' +
          labels.singularInSentence('Season') +
          '.'
      );
    }
    shiftDays = source.StartDate__c.daysBetween(newStartDate);
  }

  public Preview preview() {
    Preview result = new Preview();
    result.startDate = source.StartDate__c.addDays(shiftDays);
    result.endDate = source.EndDate__c.addDays(shiftDays);
    DayWords.use(source.Id);
    result.oldWeekday = DayWords.say(source.StartDate__c);
    result.newWeekday = DayWords.say(result.startDate);
    result.weekdaysChange = Math.mod(shiftDays, 7) != 0;
    result.weeks = new List<PreviewWeek>();
    for (Week__c week : sourceWeeks()) {
      PreviewWeek row = new PreviewWeek();
      row.name = week.Name;
      row.oldStartDate = week.StartDate__c;
      row.oldEndDate = week.EndDate__c;
      row.startDate = week.StartDate__c.addDays(shiftDays);
      row.endDate = week.EndDate__c.addDays(shiftDays);
      result.weeks.add(row);
    }
    return result;
  }

  /** Creates the copy and returns the new season's Id. All of it is saved, or none of it. */
  public Id copy(String newName) {
    if (String.isBlank(newName)) {
      throw new CopyException(
        'Give the new ' + labels.singularInSentence('Season') + ' a name.'
      );
    }
    SeasonNames.refuseTaken(newName, source.Camp__c, null);
    this.newName = newName;
    // Copied a piece at a time; fixed and recurring activities are checked once all is in.
    SetupWrite.run(SetupWrite.Kind.COPY, this);
    return copied;
  }

  /** The copy itself (SetupWrite runs it): all of it is saved, or none of it. */
  public void write() {
    Season__c season = new Season__c(
      Name = newName.trim(),
      Camp__c = source.Camp__c,
      StartDate__c = source.StartDate__c.addDays(shiftDays),
      EndDate__c = source.EndDate__c.addDays(shiftDays),
      Status__c = 'Planning',
      ShrinkShortWeek__c = source.ShrinkShortWeek__c,
      NumberedDays__c = source.NumberedDays__c,
      CopiedFrom__c = source.Id
    );
    log.saveTracked('Season', new List<SObject>{ season });

    Map<Id, Week__c> weekCopies = copyWeeks(season.Id);
    Map<Id, Program__c> programCopies = copyPrograms(season.Id);
    Map<Id, TimeBlock__c> blockCopies = copyTimeBlocks(programCopies);
    Map<Id, Division__c> divisionCopies = copyDivisions(programCopies);
    Map<Id, Group__c> groupCopies = copyGroups(divisionCopies);
    // Ids are unique across objects, so one map holds every original => copy.
    Map<Id, Id> copies = copyIds(groupCopies);
    copies.putAll(copyIds(divisionCopies));
    copies.putAll(copyIds(programCopies));
    copies.putAll(copyIds(blockCopies));
    Copying made = new Copying(source.Id, season.Id, log);
    // Walked in a loop, never held as a list: a long Staff list can't be assigned directly.
    for (LocationType__c type : source.LocationTypes__r) {
      made.locationTypes.add(type);
    }
    for (Location__c location : source.Locations__r) {
      made.locations.add(location);
    }
    for (StaffMember__c person : source.StaffMembers__r) {
      made.staff.add(person);
    }
    copies.putAll(new SetupCopier(made).copy(copies));
    copies.putAll(new SetTimeCopier(made, copies).copy());
    new ElectiveCopier(made, copies).copy();
    copyWeekExceptions(weekCopies, copies);
    ImportLog.recordCopy(
      season.Id,
      'the copy of "' + source.Name + '"',
      log.logged(
        'This ' +
          labels.singularInSentence('Season') +
          ' has too much in it to copy and still undo later, so nothing was copied. Add the new ' +
          labels.singularInSentence('Season') +
          ' in Camp Setup and import its lists there instead.'
      )
    );
    copied = season.Id;
  }

  private List<Week__c> sourceWeeks() {
    return [
      SELECT Id, Name, StartDate__c, EndDate__c, SortOrder__c
      FROM Week__c
      WHERE Season__c = :source.Id
      WITH USER_MODE
      ORDER BY StartDate__c, SortOrder__c
    ];
  }

  private Map<Id, Week__c> copyWeeks(Id seasonId) {
    Map<Id, Week__c> copies = new Map<Id, Week__c>();
    for (Week__c week : sourceWeeks()) {
      copies.put(
        week.Id,
        new Week__c(
          Season__c = seasonId,
          Name = week.Name,
          StartDate__c = week.StartDate__c.addDays(shiftDays),
          EndDate__c = week.EndDate__c.addDays(shiftDays),
          SortOrder__c = week.SortOrder__c
        )
      );
    }
    log.saveTracked('Week', copies.values());
    return copies;
  }

  private Map<Id, Program__c> copyPrograms(Id seasonId) {
    Map<Id, Program__c> copies = new Map<Id, Program__c>();
    for (Program__c program : [
      SELECT
        Id,
        Name,
        Monday__c,
        Tuesday__c,
        Wednesday__c,
        Thursday__c,
        Friday__c,
        Saturday__c,
        Sunday__c,
        SortOrder__c
      FROM Program__c
      WHERE Season__c = :source.Id
      WITH USER_MODE
    ]) {
      Program__c copy = program.clone(false, true, false, false);
      copy.Season__c = seasonId;
      copy.CopiedFrom__c = program.Id;
      copies.put(program.Id, copy);
    }
    log.saveTracked('Program', copies.values());
    return copies;
  }

  private Map<Id, TimeBlock__c> copyTimeBlocks(
    Map<Id, Program__c> programCopies
  ) {
    Map<Id, TimeBlock__c> copies = new Map<Id, TimeBlock__c>();
    for (TimeBlock__c block : [
      SELECT
        Id,
        Name,
        Program__c,
        StartTime__c,
        EndTime__c,
        PartOfDay__c,
        SortOrder__c
      FROM TimeBlock__c
      WHERE Program__c IN :programCopies.keySet()
      WITH USER_MODE
    ]) {
      TimeBlock__c copy = block.clone(false, true, false, false);
      copy.Program__c = programCopies.get(block.Program__c).Id;
      copy.CopiedFrom__c = block.Id;
      copies.put(block.Id, copy);
    }
    log.saveTracked('TimeBlock', copies.values());
    return copies;
  }

  private Map<Id, Division__c> copyDivisions(
    Map<Id, Program__c> programCopies
  ) {
    Map<Id, Division__c> copies = new Map<Id, Division__c>();
    for (Division__c division : [
      SELECT Id, Name, Program__c, SortOrder__c, NoDivision__c, FormerNames__c
      FROM Division__c
      WHERE Program__c IN :programCopies.keySet()
      WITH USER_MODE
    ]) {
      Division__c copy = division.clone(false, true, false, false);
      copy.Program__c = programCopies.get(division.Program__c).Id;
      copy.CopiedFrom__c = division.Id;
      copies.put(division.Id, copy);
    }
    log.saveTracked('Division', copies.values());
    return copies;
  }

  private Map<Id, Group__c> copyGroups(Map<Id, Division__c> divisionCopies) {
    Map<Id, Group__c> copies = new Map<Id, Group__c>();
    for (Group__c grp : [
      SELECT
        Id,
        Name,
        Division__c,
        Availability__c,
        SortOrder__c,
        FormerNames__c
      FROM Group__c
      WHERE Division__c IN :divisionCopies.keySet()
      WITH USER_MODE
    ]) {
      Group__c copy = grp.clone(false, true, false, false);
      copy.Division__c = divisionCopies.get(grp.Division__c).Id;
      copy.CopiedFrom__c = grp.Id;
      copies.put(grp.Id, copy);
    }
    log.saveTracked('Group', copies.values());
    return copies;
  }

  /** Each exception moves to the copied week with the same position and the copied target. */
  private void copyWeekExceptions(
    Map<Id, Week__c> weekCopies,
    Map<Id, Id> targetCopies
  ) {
    List<WeekException__c> copies = new List<WeekException__c>();
    for (WeekException__c row : [
      SELECT
        Id,
        Week__c,
        Group__c,
        Activity__c,
        Location__c,
        FixedActivity__c,
        RecurringActivity__c
      FROM WeekException__c
      WHERE Week__c IN :weekCopies.keySet()
      WITH USER_MODE
    ]) {
      copies.add(
        new WeekException__c(
          Week__c = weekCopies.get(row.Week__c).Id,
          Group__c = copyOf(targetCopies, row.Group__c),
          Activity__c = copyOf(targetCopies, row.Activity__c),
          Location__c = copyOf(targetCopies, row.Location__c),
          FixedActivity__c = copyOf(targetCopies, row.FixedActivity__c),
          RecurringActivity__c = copyOf(targetCopies, row.RecurringActivity__c)
        )
      );
    }
    log.saveTracked('WeekException', copies);
  }

  private static Id copyOf(Map<Id, Id> copies, Id sourceId) {
    return sourceId == null ? null : copies.get(sourceId);
  }

  /** Original Id => its copy's Id. */
  private static Map<Id, Id> copyIds(Map<Id, SObject> copies) {
    Map<Id, Id> result = new Map<Id, Id>();
    for (Id sourceId : copies.keySet()) {
      result.put(sourceId, copies.get(sourceId).Id);
    }
    return result;
  }

  /** The copy being made: the season copied, the new one, and the import log keeping it. */
  public class Copying {
    public final Id sourceSeasonId;
    public final Id newSeasonId;
    public final ImportWriter log;
    // The source season's location types, locations and staff, read with it (ADR 0031 piece B).
    public List<LocationType__c> locationTypes = new List<LocationType__c>();
    public List<Location__c> locations = new List<Location__c>();
    public List<StaffMember__c> staff = new List<StaffMember__c>();

    public Copying(Id sourceSeasonId, Id newSeasonId, ImportWriter log) {
      this.sourceSeasonId = sourceSeasonId;
      this.newSeasonId = newSeasonId;
      this.log = log;
    }
  }

  public class Preview {
    @AuraEnabled
    public Date startDate;
    @AuraEnabled
    public Date endDate;
    @AuraEnabled
    public String oldWeekday;
    @AuraEnabled
    public String newWeekday;
    @AuraEnabled
    public Boolean weekdaysChange;
    @AuraEnabled
    public List<PreviewWeek> weeks;
  }

  public class PreviewWeek {
    @AuraEnabled
    public String name;
    @AuraEnabled
    public Date oldStartDate;
    @AuraEnabled
    public Date oldEndDate;
    @AuraEnabled
    public Date startDate;
    @AuraEnabled
    public Date endDate;
  }

  public class CopyException extends SchedulingException {
  }
}
