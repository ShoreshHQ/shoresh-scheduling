/**
 * A seat rules case's ask for the rules Apex reads records for (rulebook/cases/seatRules/
 * cases.json: seatChange, othersAt, placeClashes, clearEarlier, linkedChoiceEdit) answered by
 * today's Apex, for ElectiveSeatReadCasesTest: each rule's pure part given, in memory, what its
 * reads would give (AssignSeatsChange.hold and counted, ElectivePlaceOthers.addAt,
 * ElectivePlaceClashes.overOf, ElectiveClearEarlier.earlierOf, LinkedChoiceChecks with the
 * divisions as read), with made-up Ids (RulebookIds); the answer written back in the case's ids.
 * Nothing is saved; a linked choice's refusal reads only its words. Test code only.
 */
@IsTest
public class ElectiveSeatReadCases {
  private final Map<String, Object> ask;
  private final RulebookIds camperIds = new RulebookIds(Camper__c.SObjectType);
  private final RulebookIds blockIds = new RulebookIds(
    TimeBlock__c.SObjectType
  );
  private final RulebookIds offeringIds = new RulebookIds(
    Offering__c.SObjectType
  );
  private final RulebookIds placeIds = new RulebookIds(Location__c.SObjectType);
  private final RulebookIds weekIds = new RulebookIds(Week__c.SObjectType);
  private final RulebookIds programIds = new RulebookIds(
    Program__c.SObjectType
  );
  private final RulebookIds divisionIds = new RulebookIds(
    Division__c.SObjectType
  );
  private final RulebookIds seasonIds = new RulebookIds(Season__c.SObjectType);

  public ElectiveSeatReadCases(Map<String, Object> given) {
    ask = given;
  }

  /** The answer today's Apex gives the ask; a refusal is thrown as Apex throws it. */
  public Object answer() {
    nameIds();
    String call = (String) ask.get('call');
    if (call == 'seatChange') {
      return seatChange();
    }
    if (call == 'othersAt') {
      return othersAt();
    }
    if (call == 'placeClashes') {
      return placeClashes();
    }
    return call == 'clearEarlier' ? clearEarlier() : linkedChoiceEdit();
  }

  private static List<Map<String, Object>> rows(Object raw) {
    List<Map<String, Object>> result = new List<Map<String, Object>>();
    for (Object each : raw == null ? new List<Object>() : (List<Object>) raw) {
      result.add((Map<String, Object>) each);
    }
    return result;
  }

  private List<Map<String, Object>> rowsOf(String field) {
    return rows(ask.get(field));
  }

  private static List<Object> listOf(Object raw) {
    return raw == null ? new List<Object>() : (List<Object>) raw;
  }

  private void nameIds() {
    List<Map<String, Object>> seats = new List<Map<String, Object>>();
    seats.addAll(rowsOf('there'));
    seats.addAll(rowsOf('sent'));
    for (Map<String, Object> s : seats) {
      camperIds.name(s.get('camper'));
      blockIds.name(s.get('timeBlock'));
      offeringIds.name(s.get('offering'));
    }
    List<Map<String, Object>> places = new List<Map<String, Object>>();
    places.addAll(rowsOf('here'));
    places.addAll(rowsOf('entries'));
    places.addAll(rowsOf('groups'));
    for (Map<String, Object> p : places) {
      placeIds.name(p.get('place'));
      blockIds.name(p.get('block'));
    }
    for (Map<String, Object> p : rowsOf('places')) {
      placeIds.name(p.get('id'));
    }
    for (Map<String, Object> p : rowsOf('periods')) {
      blockIds.name(p.get('block'));
    }
    List<Map<String, Object>> weekly = new List<Map<String, Object>>();
    weekly.addAll(rowsOf('runs'));
    weekly.addAll(rowsOf('schedules'));
    for (Map<String, Object> r : weekly) {
      weekIds.name(r.get('week'));
      programIds.name(r.get('program'));
    }
    for (Map<String, Object> p : rowsOf('programs')) {
      programIds.name(p.get('id'));
    }
    nameEditIds();
    for (
      RulebookIds each : new List<RulebookIds>{
        camperIds,
        blockIds,
        offeringIds,
        placeIds,
        weekIds,
        programIds,
        divisionIds,
        seasonIds
      }
    ) {
      each.fix();
    }
  }

  private void nameEditIds() {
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
  }

  private static Date dayOf(Object day) {
    return day == null ? null : Date.valueOf((String) day);
  }

  // API-1.106: AssignSeatsChange.hold and counted.
  private Object seatChange() {
    Map<String, Id> unlocked = new Map<String, Id>();
    Set<String> locked = new Set<String>();
    for (Map<String, Object> t : rowsOf('there')) {
      AssignSeatsChange.hold(
        new Assignment__c(
          Camper__c = camperIds.of(t.get('camper')),
          Date__c = dayOf(t.get('day')),
          TimeBlock__c = blockIds.of(t.get('timeBlock')),
          SpecialBlock__c = (String) t.get('specialBlock'),
          Offering__c = offeringIds.of(t.get('offering')),
          Locked__c = t.get('locked') == true
        ),
        unlocked,
        locked
      );
    }
    List<ElectiveSeatSaves.SeatIn> sent = new List<ElectiveSeatSaves.SeatIn>();
    for (Map<String, Object> s : rowsOf('sent')) {
      ElectiveSeatSaves.SeatIn seat = new ElectiveSeatSaves.SeatIn();
      seat.camperId = camperIds.of(s.get('camper'));
      seat.day = dayOf(s.get('day'));
      seat.blockId = s.get('timeBlock') != null
        ? blockIds.textOf(s.get('timeBlock'))
        : (String) s.get('specialBlock');
      seat.offeringId = offeringIds.of(s.get('offering'));
      sent.add(seat);
    }
    return AssignSeatsChange.counted(unlocked, locked, sent).counts();
  }

  // ELECT-5.13: ElectivePlaceOthers.addAt.
  private Object othersAt() {
    Map<String, Object> clock = (Map<String, Object>) ask.get('block');
    ScheduleGrid.Block block = new ScheduleGrid.Block('b', 'Period 1');
    block.startTime = (String) clock.get('start');
    block.endTime = (String) clock.get('end');
    String slot = '2027-07-06|b';
    ElectivePlaceOthers others = new ElectivePlaceOthers();
    others.slotAt(slot, Date.newInstance(2027, 7, 6), block);
    Map<Id, Integer> here = new Map<Id, Integer>();
    for (Map<String, Object> h : rowsOf('here')) {
      here.put(placeIds.of(h.get('place')), (Integer) h.get('groups'));
    }
    List<OtherProgramUse.Entry> entries = new List<OtherProgramUse.Entry>();
    for (Map<String, Object> e : rowsOf('entries')) {
      OtherProgramUse.Entry entry = new OtherProgramUse.Entry();
      entry.startTime = (String) e.get('start');
      entry.endTime = (String) e.get('end');
      entry.groups = (Integer) e.get('groups');
      entry.locationId = placeIds.of(e.get('place'));
      for (Object n : listOf(e.get('names'))) {
        entry.names.add((String) n);
      }
      entries.add(entry);
    }
    others.addAt(slot, here, entries);
    // By place: a map's order is no answer's.
    List<Id> places = new List<Id>(here.keySet());
    places.sort();
    Map<Id, List<String>> inUse = others.othersBySlot.get(slot);
    List<Object> result = new List<Object>();
    for (Id place : places) {
      List<String> names = inUse == null ? null : inUse.get(place);
      result.add(
        new Map<String, Object>{
          'place' => placeIds.caseOf(place),
          'groups' => here.get(place),
          'inUseBy' => names == null ? new List<String>() : names
        }
      );
    }
    return new Map<String, Object>{ 'places' => result };
  }

  // ELECT-5.15: ElectivePlaceClashes.overOf, with addOne and fitOf.
  private Object placeClashes() {
    Map<String, Map<Id, Integer>> counts = new Map<String, Map<Id, Integer>>();
    for (Map<String, Object> g : rowsOf('groups')) {
      String slot = ElectiveTimes.slotOf(
        dayOf(g.get('day')),
        blockIds.textOf(g.get('block'))
      );
      if (!counts.containsKey(slot)) {
        counts.put(slot, new Map<Id, Integer>());
      }
      ElectivePlaceClashes.addOne(
        counts.get(slot),
        placeIds.of(g.get('place'))
      );
    }
    Map<Id, Location__c> places = new Map<Id, Location__c>();
    for (Map<String, Object> p : rowsOf('places')) {
      Object fit = p.get('fit');
      places.put(
        placeIds.of(p.get('id')),
        new Location__c(
          Id = placeIds.of(p.get('id')),
          Name = (String) p.get('name'),
          GroupsThatFit__c = fit == null
            ? null
            : Decimal.valueOf(String.valueOf(fit))
        )
      );
    }
    List<ElectivePeriod> periods = new List<ElectivePeriod>();
    for (Map<String, Object> p : rowsOf('periods')) {
      ElectivePeriod at = new ElectivePeriod();
      at.day = dayOf(p.get('day'));
      at.blockId = blockIds.textOf(p.get('block'));
      periods.add(at);
    }
    List<Object> over = new List<Object>();
    for (
      ElectivePlaceClashes.Over each : ElectivePlaceClashes.overOf(
        periods,
        counts,
        places
      )
    ) {
      over.add(
        new Map<String, Object>{
          'day' => String.valueOf(each.at.day),
          'block' => blockIds.caseOf(each.at.blockId),
          'place' => placeIds.caseOf(each.location.Id)
        }
      );
    }
    return new Map<String, Object>{ 'over' => over };
  }

  // ELECT-2.12: ElectiveClearEarlier.earlierOf, statusesOf and namedOf.
  private Object clearEarlier() {
    List<Map<String, Object>> runs = new List<Map<String, Object>>();
    for (Map<String, Object> r : rowsOf('runs')) {
      Map<String, Object> run = new Map<String, Object>{
        'Name' => r.get('name'),
        PackageSchema.queryName(ElectiveRun__c.Status__c) => r.get('status'),
        PackageSchema.queryName(ElectiveRun__c.Week__c) => weekIds.of(
          r.get('week')
        )
      };
      Map<String, Object> schedule = (Map<String, Object>) r.get('schedule');
      if (schedule != null) {
        run.put(
          parentOf(ElectiveRun__c.Schedule__c),
          new Map<String, Object>{
            'attributes' => typed(Schedule__c.SObjectType),
            PackageSchema.queryName(Schedule__c.Status__c) => schedule.get(
              'status'
            ),
            PackageSchema.queryName(Schedule__c.PublishedAt__c) => schedule.get(
                'published'
              ) == true
              ? (Object) Datetime.newInstanceGmt(2027, 6, 1)
              : null,
            PackageSchema.queryName(Schedule__c.Program__c) => programIds.of(
              r.get('program')
            )
          }
        );
      }
      runs.add(run);
    }
    List<Schedule__c> schedules = new List<Schedule__c>();
    for (Map<String, Object> s : rowsOf('schedules')) {
      schedules.add(
        new Schedule__c(
          Week__c = weekIds.of(s.get('week')),
          Program__c = programIds.of(s.get('program')),
          Status__c = (String) s.get('status')
        )
      );
    }
    List<Program__c> programs = new List<Program__c>();
    for (Map<String, Object> p : rowsOf('programs')) {
      programs.add(
        new Program__c(
          Id = programIds.of(p.get('id')),
          Name = (String) p.get('name')
        )
      );
    }
    List<Object> result = new List<Object>();
    for (
      ElectiveClearEarlier.Earlier each : ElectiveClearEarlier.earlierOf(
        (List<ElectiveRun__c>) JSON.deserialize(
          JSON.serialize(runs),
          List<ElectiveRun__c>.class
        ),
        ElectiveClearEarlier.statusesOf(schedules),
        ElectiveClearEarlier.namedOf(programs)
      )
    ) {
      List<Object> names = new List<Object>();
      for (ElectiveRun__c run : each.runs) {
        names.add(run.Name);
      }
      result.add(
        new Map<String, Object>{
          'week' => weekIds.caseOf(each.runs[0].Week__c),
          'program' => each.program,
          'runs' => names,
          'build' => each.build,
          'unpublish' => each.unpublish
        }
      );
    }
    return new Map<String, Object>{ 'earlier' => result };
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
