/**
 * A seat rules case's ask for one gesture on a linked choice (rulebook/cases/seatRules/
 * cases.json: linkedChoiceEdit) answered by today's Apex, for ElectiveSeatReadCasesTest:
 * LinkedChoiceChecks.refuseLongName and refuse, given in memory where the set sits and the
 * divisions ticked as read, with made-up Ids (RulebookIds); a refusal reads only its words and is
 * thrown as Apex throws it. Test code only.
 */
@IsTest
public class LinkedChoiceEditCases {
  private final Map<String, Object> ask;
  private final RulebookIds blockIds = new RulebookIds(
    TimeBlock__c.SObjectType
  );
  private final RulebookIds divisionIds = new RulebookIds(
    Division__c.SObjectType
  );
  private final RulebookIds seasonIds = new RulebookIds(Season__c.SObjectType);

  public LinkedChoiceEditCases(Map<String, Object> given) {
    ask = given;
  }

  /** The answer today's Apex gives the ask; a refusal is thrown as Apex throws it. */
  public Object reply() {
    nameIds();
    return linkedChoiceEdit();
  }

  private List<Map<String, Object>> rowsOf(String field) {
    return ElectiveSeatReadCases.rows(ask.get(field));
  }

  private static List<Map<String, Object>> rows(Object raw) {
    return ElectiveSeatReadCases.rows(raw);
  }

  private static List<Object> listOf(Object raw) {
    return ElectiveSeatReadCases.listOf(raw);
  }

  private void nameIds() {
    Map<String, Object> electiveSet = (Map<String, Object>) ask.get('set');
    if (electiveSet != null) {
      seasonIds.name(electiveSet.get('season'));
    }
    Map<String, Object> choice = (Map<String, Object>) ask.get('choice');
    List<Map<String, Object>> periods = new List<Map<String, Object>>();
    periods.addAll(rowsOf('periodsOn'));
    periods.addAll(rowsOf('periodsOff'));
    periods.addAll(rowsOf('seenPeriods'));
    if (choice != null) {
      periods.addAll(rows(choice.get('periods')));
      divisionIds.nameAll(listOf(choice.get('divisions')));
    }
    Map<String, Object> placed = (Map<String, Object>) ask.get('placed');
    if (placed != null) {
      for (Map<String, Object> cell : rows(placed.get('cells'))) {
        periods.add(cell);
        divisionIds.nameAll(listOf(cell.get('divisions')));
      }
    }
    for (Map<String, Object> p : periods) {
      blockIds.name(p.get('block'));
    }
    divisionIds.nameAll(listOf(ask.get('divisionsOn')));
    divisionIds.nameAll(listOf(ask.get('divisionsOff')));
    for (Map<String, Object> d : rowsOf('divisions')) {
      divisionIds.name(d.get('id'));
      seasonIds.name(d.get('season'));
    }
    blockIds.fix();
    divisionIds.fix();
    seasonIds.fix();
  }

  // ELECT-4.12: LinkedChoiceChecks.refuseLongName and refuse, given where the set sits and the
  // divisions ticked as read.
  private Object linkedChoiceEdit() {
    Map<String, Object> given = (Map<String, Object>) ask.get('set');
    ElectiveSet__c electiveSet = new ElectiveSet__c(
      Name = (String) given.get('name'),
      Season__c = seasonIds.of(given.get('season')),
      Season__r = new Season__c()
    );
    LinkedChoiceSaves.Edit edit = new LinkedChoiceSaves.Edit();
    edit.name = (String) ask.get('name');
    edit.appliesTo = (String) ask.get('appliesTo');
    edit.periodsOn = periodsOf(ask.get('periodsOn'));
    edit.periodsOff = periodsOf(ask.get('periodsOff'));
    edit.seenPeriods = periodsOf(ask.get('seenPeriods'));
    edit.divisionsOn = divisionsOf(ask.get('divisionsOn'));
    edit.divisionsOff = divisionsOf(ask.get('divisionsOff'));
    Map<String, Object> placed = (Map<String, Object>) ask.get('placed');
    LinkedChoicePlaces.Places places = new LinkedChoicePlaces.Places();
    places.complete = placed.get('complete') == true;
    for (Map<String, Object> c : rows(placed.get('cells'))) {
      LinkedChoicePlaces.Cell cell = new LinkedChoicePlaces.Cell();
      cell.weekday = (String) c.get('weekday');
      cell.blockId = blockIds.of(c.get('block'));
      cell.divisionIds = divisionsOf(c.get('divisions'));
      places.cells.add(cell);
    }
    LinkedChoiceChecks checks = new LinkedChoiceChecks(
      electiveSet,
      choiceOf((Map<String, Object>) ask.get('choice')),
      places
    );
    checks.divisionsFound = new Map<Id, Division__c>();
    for (Map<String, Object> d : rowsOf('divisions')) {
      Map<String, Object> division = new Map<String, Object>{
        'Id' => divisionIds.of(d.get('id')),
        'Name' => d.get('name'),
        PackageSchema.queryName(Division__c.NoDivision__c) => d.get(
          'noDivision'
        ),
        parentOf(Division__c.Program__c) => new Map<String, Object>{
          'attributes' => typed(Program__c.SObjectType),
          PackageSchema.queryName(Program__c.Season__c) => seasonIds.of(
            d.get('season')
          )
        }
      };
      Division__c read = (Division__c) JSON.deserialize(
        JSON.serialize(division),
        Division__c.class
      );
      checks.divisionsFound.put(read.Id, read);
    }
    LinkedChoiceChecks.refuseLongName(edit.name);
    checks.refuse(edit);
    return new Map<String, Object>{ 'ok' => true };
  }

  private List<LinkedChoiceSaves.Period> periodsOf(Object raw) {
    List<LinkedChoiceSaves.Period> result = new List<LinkedChoiceSaves.Period>();
    for (Map<String, Object> p : rows(raw)) {
      LinkedChoiceSaves.Period period = new LinkedChoiceSaves.Period();
      period.weekday = (String) p.get('weekday');
      period.blockId = blockIds.of(p.get('block'));
      result.add(period);
    }
    return result;
  }

  private List<Id> divisionsOf(Object raw) {
    List<Id> result = new List<Id>();
    for (Object d : listOf(raw)) {
      result.add(divisionIds.of(d));
    }
    return result;
  }

  /** The linked choice held, with its periods (Times__r) and divisions (Coverages__r). */
  private LinkedChoice__c choiceOf(Map<String, Object> c) {
    if (c == null) {
      return null;
    }
    List<Object> coverages = new List<Object>();
    for (Object d : listOf(c.get('divisions'))) {
      coverages.add(
        new Map<String, Object>{
          'attributes' => typed(Coverage__c.SObjectType),
          PackageSchema.queryName(Coverage__c.Division__c) => divisionIds.of(d)
        }
      );
    }
    List<Object> times = new List<Object>();
    for (Map<String, Object> t : rows(c.get('periods'))) {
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

  private static Map<String, Object> typed(SObjectType kind) {
    return new Map<String, Object>{ 'type' => PackageSchema.queryName(kind) };
  }

  /** A lookup's relationship name, as JSON holds its parent. */
  private static String parentOf(SObjectField field) {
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
