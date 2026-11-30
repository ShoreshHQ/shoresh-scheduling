/**
 * A camp for incoming-batch tests (IncomingCamperTest and the others): Camp Willow's Summer 2026
 * (ShoreshTestData.fullSeason) with Chugim (Archery, Swim) in Week 1, and a sending user holding
 * one permission set only, shown the season as a camp's sharing rule would. Synthetic data only.
 */
@IsTest
public class IncomingTestData {
  public static final String SYSTEM_NAME = 'Sign-up Form';
  // Each web address's handler, by its plain name.
  private static final Map<String, Door> DOORS = new Map<String, Door>{
    'camper' => new CamperDoor(),
    'camper_group' => new CamperGroupDoor(),
    'camper_elective_choice' => new ChoiceDoor(),
    'division' => new DivisionDoor(),
    'group' => new GroupDoor(),
    'activity' => new ActivityDoor(),
    'staff' => new StaffDoor()
  };
  // How the season is shared with a sender (docs/try-camp-setup.md): Read Only for a Read set,
  // Read/Write for any other. A lookup, not an if: one more branch puts this class over Code
  // Analyzer's cognitive complexity limit, which fails CI.
  private static final Map<Boolean, String> SHARED = new Map<Boolean, String>{
    true => 'Read',
    false => 'Edit'
  };
  public Season__c season;
  public Map<String, Id> ids;
  public ElectiveRun__c run;

  public IncomingTestData() {
    ids = new TestCamp().build();
    season = new Season__c(Id = ids.get('Season'), Camp__c = ids.get('Camp'));
  }

  /** Chugim in Week 1, offering Archery and Swim. */
  public IncomingTestData withElectives() {
    List<Activity__c> activities = new List<Activity__c>{
      ShoreshTestData.activity(season.Id, 'Archery', null),
      ShoreshTestData.activity(season.Id, 'Swim', null)
    };
    Database.insert(activities, AccessLevel.SYSTEM_MODE);
    ids.put('Archery', activities[0].Id);
    ids.put('Swim', activities[1].Id);
    ElectiveSet__c chugim = new ElectiveSet__c(
      Season__c = season.Id,
      Name = 'Chugim'
    );
    Database.insert(chugim, AccessLevel.SYSTEM_MODE);
    Database.insert(
      new List<Offering__c>{
        new Offering__c(
          ElectiveSet__c = chugim.Id,
          Activity__c = activities[0].Id,
          Seats__c = 10
        ),
        new Offering__c(
          ElectiveSet__c = chugim.Id,
          Activity__c = activities[1].Id,
          Seats__c = 10
        )
      },
      AccessLevel.SYSTEM_MODE
    );
    run = new ElectiveRun__c(
      Season__c = season.Id,
      Name = 'Chugim · Week 1',
      ElectiveSet__c = chugim.Id,
      Week__c = ids.get('Week 1'),
      Schedule__c = draft().Id
    );
    Database.insert(run, AccessLevel.SYSTEM_MODE);
    return this;
  }

  /** Week 1's Generated Schedule draft: choices go only against a current schedule (ELECT-2.5). */
  private Schedule__c draft() {
    Schedule__c schedule = new Schedule__c(
      Program__c = ids.get('Main'),
      Week__c = ids.get('Week 1'),
      Name = 'Generated Schedule',
      Status__c = 'Draft',
      Origin__c = 'Generated'
    );
    Database.insert(schedule, AccessLevel.SYSTEM_MODE);
    return schedule;
  }

  /** A camper already in the season, from the sending system. */
  public Camper__c camper(String name, String outsideId) {
    Camper__c camper = new Camper__c(
      Season__c = season.Id,
      Name = name,
      OutsideId__c = outsideId,
      SourceSystem__c = outsideId == null ? null : SYSTEM_NAME
    );
    Database.insert(camper, AccessLevel.SYSTEM_MODE);
    return camper;
  }

  /**
   * A user holding only this permission set, shown the season as docs/try-camp-setup.md tells a
   * camp to share it: Read Only for a connection that only reads (a Read set, which a camp's Flow
   * also sends as), Read/Write for any other.
   */
  public User sender(String permissionSet) {
    User user = ShoreshTestData.userWith(permissionSet);
    System.runAs(new User(Id = UserInfo.getUserId())) {
      Database.insert(
        new Season__Share(
          ParentId = season.Id,
          UserOrGroupId = user.Id,
          AccessLevel = SHARED.get(permissionSet.startsWith('Read_'))
        ),
        AccessLevel.SYSTEM_MODE
      );
    }
    return user;
  }

  /** The web address's answer to this body, as parsed JSON. */
  public static Map<String, Object> post(String address, String body) {
    RestRequest request = new RestRequest();
    request.requestURI = '/services/apexrest/v1/' + address;
    request.httpMethod = 'POST';
    request.requestBody = Blob.valueOf(body);
    RestContext.request = request;
    RestContext.response = new RestResponse();
    DOORS.get(address).post();
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    answer.put('status', RestContext.response.statusCode);
    return answer;
  }

  /** Row n's result and message from a web answer: "saved: Added this camper." */
  public static String said(Map<String, Object> answer, Integer row) {
    Assert.isNotNull(answer.get('records'), String.valueOf(answer));
    Map<String, Object> item = (Map<String, Object>) ((List<Object>) answer.get(
      'records'
    ))[row - 1];
    return item.get('result') + ': ' + item.get('message');
  }

  /** The same from a Flow action's answer. */
  public static String said(List<IncomingResult> answer, Integer row) {
    return answer[row - 1].result + ': ' + answer[row - 1].message;
  }

  /**
   * The season's imports, newest first; Created__c and Changed__c each hold the whole of their
   * half, read back from all its fields (ImportLogged).
   */
  public List<Import__c> imports() {
    List<Import__c> found = [
      SELECT
        Id,
        Files__c,
        Open__c,
        Created__c,
        Created2__c,
        Created3__c,
        Changed__c,
        Changed2__c,
        Changed3__c
      FROM Import__c
      WHERE Season__c = :season.Id
      WITH SYSTEM_MODE
      ORDER BY CreatedDate DESC, Name DESC
    ];
    return ImportTestPlans.wholeLogs(found);
  }

  private interface Door {
    void post();
  }
  private class CamperDoor implements Door {
    public void post() {
      IncomingCamper.post();
    }
  }
  private class CamperGroupDoor implements Door {
    public void post() {
      IncomingCamperGroup.post();
    }
  }
  private class ChoiceDoor implements Door {
    public void post() {
      IncomingCamperElectiveChoice.post();
    }
  }
  private class DivisionDoor implements Door {
    public void post() {
      IncomingDivision.post();
    }
  }
  private class GroupDoor implements Door {
    public void post() {
      IncomingGroup.post();
    }
  }
  private class ActivityDoor implements Door {
    public void post() {
      IncomingActivity.post();
    }
  }
  private class StaffDoor implements Door {
    public void post() {
      IncomingStaff.post();
    }
  }
}
