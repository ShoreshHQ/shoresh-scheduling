/**
 * Why end-of-season Clear refuses what it was asked (ElectiveClear): the season moved since it was
 * drawn, or seats in what it would remove are still being worked on. For ElectiveClear and
 * ElectiveClearEarlier.
 */
public with sharing class ElectiveClearRefusals {
  /** The picture Clear was asked from is not the season now: refused, nothing removed. */
  public static void refuseIfMoved(
    ElectiveClearReading now,
    Integer held,
    String stamp
  ) {
    if (now.picture.stamp != stamp || now.runs.size() != held) {
      throw changed();
    }
  }

  /**
   * The season held and read must be the one asked to be cleared: two with no runs and as many
   * campers carry the same stamp.
   */
  public static void refuseAnotherSeason(Id held, Id asked) {
    if (held != asked) {
      throw changed();
    }
  }

  private static ChangedSinceException changed() {
    return new ChangedSinceException(
      'Something changed since this was drawn. Look again, then clear.'
    );
  }

  /** Refused while seats in what Clear would remove are still being worked on, naming them. */
  public static void refuseWorking(ElectiveClear.Picture picture, Id weekId) {
    List<String> working = new List<String>();
    List<String> earlier = new List<String>();
    for (ElectiveClear.WeekCounts week : picture.weeks) {
      if (weekId == null || week.weekId == weekId) {
        working.addAll(week.working);
        earlier.addAll(week.workingEarlierWhy);
      }
    }
    // The screen's advice is the screen's: an AI hears only what is wrong (API-1.105). The screen
    // says the same before Clear is pressed (c/electiveSeats clear.js, workingWords).
    String said = (stillWorkedOn(working, '.', 'Finalize first, then clear.') +
      ' ' +
      String.join(earlier, ' '))
      .trim();
    if (said != '') {
      throw new SchedulingException(said);
    }
  }

  /** '"Chugim · Week 2" is still being worked on' and ending, and on a screen, what to do. */
  public static String stillWorkedOn(
    List<String> names,
    String ending,
    String fix
  ) {
    if (names.isEmpty()) {
      return '';
    }
    names.sort();
    return AgentRefusal.withFix(
      '"' +
        String.join(names, '", "') +
        (names.size() == 1 ? '" is' : '" are') +
        ' still being worked on' +
        ending,
      fix
    );
  }
}
