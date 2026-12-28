/**
 * Schedulers an admin has narrowed: a copy of Shoresh Scheduler without the camp's remembered
 * answers and their history, or read only throughout (the guess-mark tests,
 * SetupGuessesFollowTest), or without elective runs (SeatsFollowPublishTest). Made in the test only.
 */
@IsTest
public class NarrowedScheduler {
  /**
   * A scheduler without access to the camp's remembered answers or their history: Shoresh
   * Scheduler's permissions but those two objects' (as an admin might narrow them).
   */
  public static User schedulerWithoutAnswers() {
    return copyOfScheduler(
      'answers',
      new List<SObjectType>{
        ImportAnswer__c.SObjectType,
        LearnedEvent__c.SObjectType
      },
      false
    );
  }

  /** A scheduler who may read everyone else may, and change nothing. */
  public static User readOnlyScheduler() {
    return copyOfScheduler('nothing', new List<SObjectType>(), true);
  }

  /** A scheduler who may change a saved week's days but add none: a version's row saves, its days don't. */
  public static User schedulerWhoCantAddDays() {
    User user = copyOfScheduler('added_days', new List<SObjectType>(), false);
    String days = ScheduleDay__c.SObjectType.getDescribe(
        SObjectDescribeOptions.DEFERRED
      )
      .getName();
    System.runAs(new User(Id = UserInfo.getUserId())) {
      ObjectPermissions narrowed = [
        SELECT Id
        FROM ObjectPermissions
        WHERE
          Parent.Name = 'Scheduler_without_added_days'
          AND SobjectType = :days
        WITH SYSTEM_MODE
      ];
      narrowed.PermissionsCreate = false;
      Database.update(narrowed, AccessLevel.SYSTEM_MODE);
    }
    return user;
  }

  /** A scheduler who can't see elective runs, or the choices and seats in them. */
  public static User schedulerWithoutElectiveRuns() {
    return copyOfScheduler(
      'elective_runs',
      new List<SObjectType>{
        ElectiveRun__c.SObjectType,
        Preference__c.SObjectType,
        Assignment__c.SObjectType
      },
      false
    );
  }

  /**
   * A copy of Shoresh Scheduler, narrowed: without some objects (without names them in the copy's
   * name), or read only throughout.
   */
  private static User copyOfScheduler(
    String without,
    List<SObjectType> leftOut,
    Boolean readOnly
  ) {
    User user = TestData.userWith(null);
    Set<String> left = new Set<String>();
    for (SObjectType kind : leftOut) {
      left.add(kind.getDescribe(SObjectDescribeOptions.DEFERRED).getName());
    }
    System.runAs(new User(Id = UserInfo.getUserId())) {
      PermissionSet narrowed = new PermissionSet(
        Name = readOnly
          ? 'Scheduler_read_only'
          : 'Scheduler_without_' + without,
        Label = readOnly
          ? 'Scheduler read only'
          : 'Scheduler without ' + without
      );
      Database.insert(narrowed, AccessLevel.SYSTEM_MODE);
      List<SObject> grants = new List<SObject>();
      for (ObjectPermissions row : [
        SELECT
          SobjectType,
          PermissionsCreate,
          PermissionsRead,
          PermissionsEdit,
          PermissionsDelete,
          PermissionsViewAllRecords,
          PermissionsModifyAllRecords
        FROM ObjectPermissions
        WHERE Parent.Name = 'Scheduler'
        WITH SYSTEM_MODE
      ]) {
        if (!left.contains(row.SobjectType)) {
          ObjectPermissions copy = row.clone(false, true);
          copy.ParentId = narrowed.Id;
          if (readOnly) {
            copy.PermissionsCreate = false;
            copy.PermissionsEdit = false;
            copy.PermissionsDelete = false;
            copy.PermissionsModifyAllRecords = false;
          }
          grants.add(copy);
        }
      }
      Database.insert(grants, AccessLevel.SYSTEM_MODE);
      List<FieldPermissions> fields = new List<FieldPermissions>();
      for (FieldPermissions row : [
        SELECT SobjectType, Field, PermissionsRead, PermissionsEdit
        FROM FieldPermissions
        WHERE Parent.Name = 'Scheduler'
        WITH SYSTEM_MODE
      ]) {
        if (!left.contains(row.SobjectType)) {
          FieldPermissions copy = row.clone(false, true);
          copy.ParentId = narrowed.Id;
          copy.PermissionsEdit = copy.PermissionsEdit && !readOnly;
          fields.add(copy);
        }
      }
      Database.insert(fields, AccessLevel.SYSTEM_MODE);
      Database.insert(
        new PermissionSetAssignment(
          AssigneeId = user.Id,
          PermissionSetId = narrowed.Id
        ),
        AccessLevel.SYSTEM_MODE
      );
    }
    return user;
  }
}
