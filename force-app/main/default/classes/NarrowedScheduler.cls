/**
 * Schedulers an admin has narrowed, for the guess-mark tests (SetupGuessesFollowTest): a copy of
 * Shoresh Scheduler without the camp's remembered answers and their history, or read only
 * throughout. Made in the test only.
 */
@IsTest
public class NarrowedScheduler {
  /**
   * A scheduler without access to the camp's remembered answers or their history: Shoresh
   * Scheduler's permissions but those two objects' (as an admin might narrow them).
   */
  public static User schedulerWithoutAnswers() {
    return copyOfScheduler(false);
  }

  /** A scheduler who may read everyone else may, and change nothing. */
  public static User readOnlyScheduler() {
    return copyOfScheduler(true);
  }

  /**
   * A copy of Shoresh Scheduler, narrowed: without the remembered answers and their history, or
   * read only throughout.
   */
  private static User copyOfScheduler(Boolean readOnly) {
    User user = ShoreshTestData.userWith(null);
    Set<String> left = new Set<String>{
      ImportAnswer__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
        .getName(),
      LearnedEvent__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
        .getName()
    };
    if (readOnly) {
      left.clear();
    }
    System.runAs(new User(Id = UserInfo.getUserId())) {
      PermissionSet narrowed = new PermissionSet(
        Name = readOnly ? 'Scheduler_read_only' : 'Scheduler_without_answers',
        Label = readOnly ? 'Scheduler read only' : 'Scheduler without answers'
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
        WHERE Parent.Name = 'Shoresh_Scheduler'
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
        WHERE Parent.Name = 'Shoresh_Scheduler'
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
