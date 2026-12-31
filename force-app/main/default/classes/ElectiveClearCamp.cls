/**
 * A season with "Chugim" (Archery and Drama, and "Archery double" linked across Monday and
 * Wednesday) and a final run in Week 1 and in Week 2, each camper choosing Drama then Archery
 * and seated in Drama on the week's Monday, Period 1.
 */
@IsTest
public class ElectiveClearCamp {
  public static final Date WEEK_1_MONDAY = Date.newInstance(2026, 6, 29);
  public static final Date WEEK_2_MONDAY = WEEK_1_MONDAY.addDays(7);
  public static final Integer CAMPER_COUNT = 270;
  public static final Integer WEEK_1 = 260;
  public static final Integer SHARED = 130;

  public Map<String, Id> ids;
  public Id setId;
  public List<Id> campers = new List<Id>();
  public Id week1Run;
  public Id week2Run;

  public ElectiveClearCamp() {
    Camp__c camp = TestData.camp('Camp Willow');
    TestData.fullSeason(camp.Id);
    ids = TestData.lastSeasonIds.clone();
    makeMenu();
    List<Camper__c> made = new List<Camper__c>();
    for (Integer i = 0; i < CAMPER_COUNT; i++) {
      made.add(
        new Camper__c(
          Season__c = ids.get('Season'),
          Name = 'Synthetic Camper ' + i,
          CamperNumber__c = 'SYN-' + String.valueOf(i).leftPad(4, '0')
        )
      );
    }
    Database.insert(made, AccessLevel.USER_MODE);
    for (Camper__c camper : made) {
      campers.add(camper.Id);
    }
    week1Run = makeRun('Week 1', WEEK_1_MONDAY, WEEK_1);
    week2Run = makeRun('Week 2', WEEK_2_MONDAY, SHARED);
    addToRun(
      week2Run,
      WEEK_2_MONDAY,
      new List<Integer>{ WEEK_1, CAMPER_COUNT }
    );
  }

  void makeMenu() {
    List<Activity__c> activities = new List<Activity__c>{
      TestData.activity(ids.get('Season'), 'Archery', null),
      TestData.activity(ids.get('Season'), 'Drama', null)
    };
    Database.insert(activities, AccessLevel.USER_MODE);
    ElectiveSet__c chugim = new ElectiveSet__c(
      Season__c = ids.get('Season'),
      Name = 'Chugim'
    );
    Database.insert(chugim, AccessLevel.USER_MODE);
    setId = chugim.Id;
    List<Offering__c> offerings = new List<Offering__c>{
      new Offering__c(
        ElectiveSet__c = setId,
        Activity__c = activities[0].Id,
        Seats__c = 12
      ),
      new Offering__c(
        ElectiveSet__c = setId,
        Activity__c = activities[1].Id,
        NoSeatLimit__c = true
      )
    };
    Database.insert(offerings, AccessLevel.USER_MODE);
    ids.put('Archery', activities[0].Id);
    ids.put('Drama', activities[1].Id);
    ids.put('o:Archery', offerings[0].Id);
    ids.put('o:Drama', offerings[1].Id);
    LinkedChoice__c linked = new LinkedChoice__c(
      ElectiveSet__c = setId,
      Name = 'Archery double',
      Offering__c = offerings[0].Id,
      AppliesTo__c = 'All',
      SortOrder__c = 1
    );
    Database.insert(linked, AccessLevel.USER_MODE);
    Database.insert(
      new List<LinkedChoiceTime__c>{
        new LinkedChoiceTime__c(
          LinkedChoice__c = linked.Id,
          Weekday__c = 'Monday',
          TimeBlock__c = ids.get('Period 1')
        ),
        new LinkedChoiceTime__c(
          LinkedChoice__c = linked.Id,
          Weekday__c = 'Wednesday',
          TimeBlock__c = ids.get('Period 1')
        )
      },
      AccessLevel.USER_MODE
    );
  }

  /** A final run of the week with campers [0, last), and its schedule. */
  public Id makeRun(String week, Date monday, Integer last) {
    Id runId = makeBareRun(week, monday);
    addToRun(runId, monday, new List<Integer>{ 0, last });
    return runId;
  }

  /** A final run of the week with its schedule, and nobody in it. */
  public Id makeBareRun(String week, Date monday) {
    Schedule__c schedule = new Schedule__c(
      Program__c = ids.get('Main'),
      Week__c = ids.get(week),
      Name = week,
      Status__c = 'Draft',
      Origin__c = 'Manual'
    );
    Database.insert(schedule, AccessLevel.USER_MODE);
    ElectiveRun__c run = new ElectiveRun__c(
      Season__c = ids.get('Season'),
      Name = 'Chugim · ' + week,
      ElectiveSet__c = setId,
      Week__c = ids.get(week),
      Schedule__c = schedule.Id,
      Status__c = 'Final',
      FinalizedAt__c = Datetime.newInstance(
        monday,
        Time.newInstance(9, 0, 0, 0)
      ),
      Revision__c = 3
    );
    Database.insert(run, AccessLevel.USER_MODE);
    return run.Id;
  }

  public void addToRun(Id runId, Date monday, List<Integer> range) {
    List<Preference__c> prefs = new List<Preference__c>();
    List<Assignment__c> seats = new List<Assignment__c>();
    for (Integer i = range[0]; i < range[1]; i++) {
      Id grp = Math.mod(i, 2) == 0 ? ids.get('Group A') : ids.get('Group B');
      prefs.add(
        new Preference__c(
          ElectiveRun__c = runId,
          Camper__c = campers[i],
          Group__c = grp,
          Choices__c = '[{"n":"Drama","a":"' +
            ids.get('Drama') +
            '","r":1,"k":"ranked"},{"n":"Archery","a":"' +
            ids.get('Archery') +
            '","r":2,"k":"ranked"}]'
        )
      );
      seats.add(
        new Assignment__c(
          ElectiveRun__c = runId,
          Camper__c = campers[i],
          Group__c = grp,
          Date__c = monday,
          TimeBlock__c = ids.get('Period 1'),
          Offering__c = ids.get('o:Drama')
        )
      );
    }
    Database.insert(prefs, AccessLevel.USER_MODE);
    Database.insert(seats, AccessLevel.USER_MODE);
  }

  public ElectiveClear.Result clear(Id weekId, String stamp) {
    ElectiveClear.ClearRequest request = new ElectiveClear.ClearRequest();
    request.seasonId = ids.get('Season');
    request.weekId = weekId;
    request.stamp = stamp;
    return ElectiveSeatsController.clearElectives(JSON.serialize(request));
  }

  public ElectiveClear.Picture look() {
    return ElectiveSeatsController.clearPicture(ids.get('Season'));
  }

  public String stamp() {
    return look().stamp;
  }

  /** A Clear of the week's runs that stopped at 4,500 of 9,000 and was left (ElectiveBigSave marks). */
  public void stopWeekOne() {
    Database.update(
      new ElectiveRun__c(
        Id = week1Run,
        SaveDone__c = 4500,
        SaveTotal__c = 9000,
        SaveProblem__c = 'A part of it couldn\'t be saved, so the rest wasn\'t.'
      ),
      AccessLevel.USER_MODE
    );
  }

  /** A big Clear: every part is held, for the test to run (ElectiveBigSave). */
  public static void holdBigClears() {
    ElectiveSeatSaves.rowBound = 5;
    ElectiveBigSave.part = 100;
    ElectiveBigSave.holdInTest = true;
  }
}
