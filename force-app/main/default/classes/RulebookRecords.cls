/**
 * Records a rules case names, made in memory for the case helpers (LinkedChoiceEditCases,
 * ElectiveClearEarlierCases): a linked choice with its periods and divisions, and the JSON a
 * parent record or a typed record is read from. Never saved. Test code only.
 */
@IsTest
public class RulebookRecords {
  /** The linked choice held, with its periods (Times__r) and divisions (Coverages__r). */
  public static LinkedChoice__c choiceOf(
    Map<String, Object> c,
    RulebookIds blockIds,
    RulebookIds divisionIds
  ) {
    if (c == null) {
      return null;
    }
    List<Object> coverages = new List<Object>();
    for (Object d : ElectiveSeatReadCases.listOf(c.get('divisions'))) {
      coverages.add(
        new Map<String, Object>{
          'attributes' => typed(Coverage__c.SObjectType),
          PackageSchema.queryName(Coverage__c.Division__c) => divisionIds.of(d)
        }
      );
    }
    List<Object> times = new List<Object>();
    for (Map<String, Object> t : ElectiveSeatReadCases.rows(c.get('periods'))) {
      times.add(
        new Map<String, Object>{
          'attributes' => typed(LinkedChoiceTime__c.SObjectType),
          PackageSchema.queryName(LinkedChoiceTime__c.Weekday__c) => t.get(
            'weekday'
          ),
          PackageSchema.queryName(
            LinkedChoiceTime__c.TimeBlock__c
          ) => blockIds.of(t.get('block'))
        }
      );
    }
    Map<String, Object> choice = new Map<String, Object>{
      'Name' => c.get('name'),
      PackageSchema.queryName(LinkedChoice__c.AppliesTo__c) => c.get(
        'appliesTo'
      ),
      PackageSchema.childRelationship(
        LinkedChoice__c.SObjectType,
        Coverage__c.LinkedChoice__c
      ) => children(coverages),
      PackageSchema.childRelationship(
        LinkedChoice__c.SObjectType,
        LinkedChoiceTime__c.LinkedChoice__c
      ) => children(times)
    };
    return (LinkedChoice__c) JSON.deserialize(
      JSON.serialize(choice),
      LinkedChoice__c.class
    );
  }

  public static Map<String, Object> typed(SObjectType kind) {
    return new Map<String, Object>{ 'type' => PackageSchema.queryName(kind) };
  }

  /** A lookup's relationship name, as JSON holds its parent. */
  public static String parentOf(SObjectField field) {
    return field.getDescribe().getRelationshipName();
  }

  private static Map<String, Object> children(List<Object> records) {
    return new Map<String, Object>{
      'totalSize' => records.size(),
      'done' => true,
      'records' => records
    };
  }
}
