/**
 * The Elective seats screen's reads (electives slice E7; repo ADR 0018 choices 28 to 37): the
 * season's runs, for the rail's choices, and one run as the screen shows it. What the screen gets
 * is what the director may read already (every query in user mode, through ElectiveRunState); a
 * camper's name goes to the browser only here, and never into a message.
 */
public with sharing class ElectiveSeats {
  /** The season's elective runs, oldest first. */
  public class Situation {
    @AuraEnabled
    public List<RunInfo> runs = new List<RunInfo>();

    /** Whether the season has something Clear removes: runs, or campers with no run (a Clear stopped partway is finished, ELECT-5.17). */
    @AuraEnabled
    public Boolean hasCampers = false;

    /**
     * A set's runs in a week, oldest first: those on the week's current schedules, or with none
     * there, those left on a saved version, which is never the week's schedule (ELECT-2.5).
     */
    public List<RunInfo> runsOf(Id setId, Id weekId) {
      List<RunInfo> current = new List<RunInfo>();
      List<RunInfo> onVersions = new List<RunInfo>();
      for (RunInfo run : runs) {
        if (run.setId == setId && run.weekId == weekId) {
          (run.onVersion ? onVersions : current).add(run);
        }
      }
      return current.isEmpty() ? onVersions : current;
    }
  }

  public class RunInfo {
    @AuraEnabled
    public Id id;
    @AuraEnabled
    public String name;
    @AuraEnabled
    public Id setId;
    @AuraEnabled
    public Id weekId;
    @AuraEnabled
    public Id scheduleId;
    @AuraEnabled
    public String status;
    @AuraEnabled
    public Datetime createdAt;
    @AuraEnabled
    public Datetime finalizedAt;
    @AuraEnabled
    public String finalizedBy;
    @AuraEnabled
    public Id newVersionOf;
    // Its schedule is a saved version; only the season's list (situation) says so.
    public Boolean onVersion = false;
  }

  /** One run as the seats screen shows it. */
  public class RunView {
    @AuraEnabled
    public RunInfo run;
    @AuraEnabled
    public Decimal revision;
    @AuraEnabled
    public String setName;
    @AuraEnabled
    public String sourceFile;
    // Seats were assigned (the run has a fingerprint of where the set sat then).
    @AuraEnabled
    public Boolean assigned = false;
    // Where the set sits on the run's schedule is not where it sat when seats were assigned.
    @AuraEnabled
    public Boolean scheduleChanged = false;
    @AuraEnabled
    public List<ElectivePeriod> times = new List<ElectivePeriod>();
    @AuraEnabled
    public List<OfferingInfo> offerings = new List<OfferingInfo>();
    // The offerings closed in the run's week (ELECT-4.13); none on a final run.
    @AuraEnabled
    public List<Id> closedOfferingIds = new List<Id>();
    // The set's linked choices (slice E8): placed as a set before anything else.
    @AuraEnabled
    public List<LinkedChoiceInfo> linkedChoices = new List<LinkedChoiceInfo>();
    @AuraEnabled
    public List<GroupInfo> groups = new List<GroupInfo>();
    @AuraEnabled
    public List<CamperInfo> campers = new List<CamperInfo>();
    @AuraEnabled
    public List<SeatInfo> seats = new List<SeatInfo>();
    // What did not run when seats were last assigned (ElectiveRun__c.Dropped__c), as saved.
    @AuraEnabled
    public String dropped;
    // Days of the schedule that could not be read, and why.
    @AuraEnabled
    public List<String> unreadable = new List<String>();
    // A save too big for one request, written in the background or stopped (ElectiveBigSave).
    // Blank when there is none.
    @AuraEnabled
    public ElectiveBigSave.Progress save;
  }

  public class OfferingInfo {
    @AuraEnabled
    public Id id;
    @AuraEnabled
    public Id activityId;
    @AuraEnabled
    public String name;
    @AuraEnabled
    public Decimal seats;
    @AuraEnabled
    public Boolean noLimit = false;
    @AuraEnabled
    public Decimal minimum;
    @AuraEnabled
    public Boolean proposed = false;
  }

  /** A linked choice: its offering, its periods (weekday and time block), who it applies to. */
  public class LinkedChoiceInfo {
    @AuraEnabled
    public Id id;
    @AuraEnabled
    public String name;
    @AuraEnabled
    public Id offeringId;
    @AuraEnabled
    public String appliesTo;
    @AuraEnabled
    public List<Id> divisionIds = new List<Id>();
    @AuraEnabled
    public List<PeriodInfo> periods = new List<PeriodInfo>();
  }

  public class PeriodInfo {
    @AuraEnabled
    public String weekday;
    @AuraEnabled
    public Id blockId;
  }

  public class GroupInfo {
    @AuraEnabled
    public Id id;
    @AuraEnabled
    public String name;
    @AuraEnabled
    public Id divisionId;
    @AuraEnabled
    public String divisionName;
  }

  public class CamperInfo {
    @AuraEnabled
    public Id id;
    @AuraEnabled
    public String name;
    @AuraEnabled
    public String camperNumber;
    @AuraEnabled
    public String comment;
    @AuraEnabled
    public Id groupId;
    @AuraEnabled
    public String choices;
  }

  public class SeatInfo {
    @AuraEnabled
    public Id id;
    @AuraEnabled
    public Id camperId;
    @AuraEnabled
    public Date day;
    // A time block's Id, or a special day's own time block ("b2", ELECT-4.8).
    @AuraEnabled
    public String blockId;
    @AuraEnabled
    public Id offeringId;
    @AuraEnabled
    public Id linkedChoiceId;
    @AuraEnabled
    public Boolean locked = false;
    @AuraEnabled
    public Boolean byHand = false;
    // The names copied at Finalize (blank before): a final run's downloads read these.
    @AuraEnabled
    public String activityName;
    @AuraEnabled
    public String locationName;
    @AuraEnabled
    public String groupName;
  }

  // ---------------------------------------------------------------- reads

  /** The season's runs: what the rail chooses from. One query. */
  public static Situation situation(Id seasonId) {
    Situation result = new Situation();
    for (ElectiveRun__c run : [
      SELECT
        Id,
        Name,
        ElectiveSet__c,
        Week__c,
        Schedule__c,
        Schedule__r.Status__c,
        Status__c,
        CreatedDate,
        FinalizedAt__c,
        FinalizedBy__r.Name,
        NewVersionOf__c
      FROM ElectiveRun__c
      WHERE Season__c = :seasonId
      WITH USER_MODE
      ORDER BY CreatedDate, Id
    ]) {
      RunInfo item = info(run);
      item.onVersion = run.Schedule__r?.Status__c == ManualVersions.VERSION;
      result.runs.add(item);
    }
    // Runs are something to clear already; the one query asks only when there are none.
    result.hasCampers =
      !result.runs.isEmpty() ||
      ![
          SELECT Id
          FROM Camper__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          LIMIT 1
        ]
        .isEmpty();
    return result;
  }

  public static RunInfo info(ElectiveRun__c run) {
    RunInfo result = new RunInfo();
    result.id = run.Id;
    result.name = run.Name;
    result.setId = run.ElectiveSet__c;
    result.weekId = run.Week__c;
    result.scheduleId = run.Schedule__c;
    result.status = run.Status__c;
    result.createdAt = run.CreatedDate;
    result.finalizedAt = run.FinalizedAt__c;
    result.finalizedBy = run.FinalizedBy__r?.Name;
    result.newVersionOf = run.NewVersionOf__c;
    return result;
  }

  /** One run as the screen shows it. */
  public static RunView open(Id runId) {
    return viewOf(new ElectiveRunState(runId));
  }

  /**
   * One run as Assign reads it, for the AI's read before Assign (AgentAssignElectiveSeats): the
   * screen's view, each seat with only what Assign and its count read (AssignSeat). A large camp's
   * 12,000 seats as the screen's SeatInfo, and their text, hold more than half of what one request
   * may (CORE-6.22), and so do they all held as records at once: a record holds its fields' names,
   * each 14 characters longer with the package's namespace. So the seats are read 200 at a time
   * (ElectiveRunState.SeatsGiven), each made an AssignSeat as it is read.
   * The screen's own view is unchanged.
   */
  public static Map<String, Object> openForAssign(Id runId) {
    AssignSeats forAssign = new AssignSeats();
    ElectiveRunState state = new ElectiveRunState.SeatsGiven(runId, forAssign)
      .state;
    Map<String, Object> view = (Map<String, Object>) JSON.deserializeUntyped(
      JSON.serialize(viewOf(state), true)
    );
    view.put('seats', forAssign.seats);
    // The run's view and its seats as Assign reads them, held at once.
    HeapPeak.note('the run\'s seats read for Assign');
    return view;
  }

  /** Given each of a run's seats in turn (ElectiveRunState.SeatsGiven), the record let go of after. */
  public interface SeatReader {
    void read(Assignment__c seat);
  }

  /** The run's seats as Assign reads them, each made as it is read. */
  private class AssignSeats implements SeatReader {
    List<AssignSeat> seats = new List<AssignSeat>();

    public void read(Assignment__c seat) {
      seats.add(new AssignSeat(seat));
    }
  }

  /**
   * A seat as Assign reads it (c/electiveSeats asking.js: its locks; board.js: its count): the
   * screen's SeatInfo without what only the screen shows; locked only when it is (left out, it
   * reads as not locked).
   */
  public class AssignSeat {
    public Id id;
    public Id camperId;
    public Date day;
    public String blockId;
    public Id offeringId;
    public Id linkedChoiceId;
    public Boolean locked;

    AssignSeat(Assignment__c seat) {
      id = seat.Id;
      camperId = seat.Camper__c;
      day = seat.Date__c;
      blockId = ElectiveSeatChecks.blockOf(seat);
      offeringId = seat.Offering__c;
      linkedChoiceId = seat.LinkedChoice__c;
      locked = seat.Locked__c == true ? true : null;
    }
  }

  /** The run as the screen shows it, its seats taken from state (state.seats is used up). */
  public static RunView viewOf(ElectiveRunState state) {
    RunView view = new RunView();
    ElectiveRun__c run = state.run;
    view.run = info(run);
    view.revision = run.Revision__c;
    view.setName = run.ElectiveSet__r.Name;
    view.sourceFile = run.SourceFile__c;
    view.assigned = String.isNotBlank(run.TimesFingerprint__c);
    view.scheduleChanged =
      view.assigned &&
      (state.live.fingerprint() != run.TimesFingerprint__c ||
      state.live.closed.sinceFinal);
    view.times = state.shown.periods;
    view.closedOfferingIds = new List<Id>(state.live.closed.offerings);
    view.closedOfferingIds.sort();
    view.unreadable = state.live.unreadable;
    view.dropped = run.Dropped__c;
    view.save = state.save;
    for (Offering__c offering : state.offerings) {
      view.offerings.add(offeringInfo(offering));
    }
    for (LinkedChoice__c choice : state.linkedChoices) {
      view.linkedChoices.add(linkedChoiceInfo(choice));
    }
    for (Group__c grp : state.groups.values()) {
      view.groups.add(groupInfo(grp));
    }
    for (Preference__c pref : state.preferences) {
      view.campers.add(camperInfo(pref));
    }
    // The run's seats are handed over to the view as they go in, so a large camp's 12,000 are
    // never held twice (CORE-6.22): its callers read nothing of state.seats after.
    for (Integer i = 0; i < state.seats.size(); i++) {
      view.seats.add(seatInfo(state.seats[i]));
      state.seats[i] = null;
    }
    // Every seat of the run read and in its view (after a save, with the save's own rows held).
    HeapPeak.note('a run view built');
    return view;
  }

  public static OfferingInfo offeringInfo(Offering__c offering) {
    OfferingInfo made = new OfferingInfo();
    made.id = offering.Id;
    made.activityId = offering.Activity__c;
    made.name = offering.Activity__r.Name;
    made.seats = offering.Seats__c;
    made.noLimit = offering.NoSeatLimit__c == true;
    made.minimum = offering.MinimumToRun__c;
    made.proposed = offering.Proposed__c == true;
    return made;
  }

  private static LinkedChoiceInfo linkedChoiceInfo(LinkedChoice__c choice) {
    LinkedChoiceInfo made = new LinkedChoiceInfo();
    made.id = choice.Id;
    made.name = choice.Name;
    made.offeringId = choice.Offering__c;
    made.appliesTo = choice.AppliesTo__c;
    for (Coverage__c row : choice.Coverages__r) {
      made.divisionIds.add(row.Division__c);
    }
    for (LinkedChoiceTime__c row : choice.Times__r) {
      PeriodInfo period = new PeriodInfo();
      period.weekday = row.Weekday__c;
      period.blockId = row.TimeBlock__c;
      made.periods.add(period);
    }
    return made;
  }

  private static GroupInfo groupInfo(Group__c grp) {
    GroupInfo made = new GroupInfo();
    made.id = grp.Id;
    made.name = grp.Name;
    made.divisionId = grp.Division__c;
    // DIV-1.1: a group in no division has no division name to show.
    made.divisionName = grp.Division__r?.NoDivision__c == true
      ? null
      : grp.Division__r?.Name;
    return made;
  }

  public static CamperInfo camperInfo(Preference__c pref) {
    CamperInfo made = new CamperInfo();
    made.id = pref.Camper__c;
    made.name = pref.Camper__r.Name;
    made.camperNumber = pref.Camper__r.CamperNumber__c;
    made.comment = pref.Camper__r.ParentComments__c;
    made.groupId = pref.Group__c;
    made.choices = pref.Choices__c;
    return made;
  }

  private static SeatInfo seatInfo(Assignment__c seat) {
    SeatInfo made = new SeatInfo();
    made.id = seat.Id;
    made.camperId = seat.Camper__c;
    made.day = seat.Date__c;
    made.blockId = ElectiveSeatChecks.blockOf(seat);
    made.offeringId = seat.Offering__c;
    made.linkedChoiceId = seat.LinkedChoice__c;
    made.locked = seat.Locked__c == true;
    made.byHand = ElectiveSeatChecks.kept(seat) && seat.ByHand__c == true;
    made.activityName = seat.ActivityName__c;
    made.locationName = seat.LocationName__c;
    made.groupName = seat.GroupName__c;
    return made;
  }
}
