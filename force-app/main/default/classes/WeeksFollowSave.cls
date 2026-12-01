/**
 * Saves the weeks that follow a program's new days (SeasonWeeksFollow, SetupWrite rule 5). A week
 * that can't be saved refuses the whole save it is part of, saying so before why (API-1.49).
 */
public with sharing class WeeksFollowSave {
  /** Weeks saved as they are, in user mode. */
  public with sharing class InUserMode implements SetupWrite.WeekSaves {
    public void saveWeeks(List<Week__c> weeks) {
      Database.update(weeks, AccessLevel.USER_MODE);
    }
  }

  public static void save(
    List<Week__c> changed,
    SetupWrite.WeekSaves saves,
    CampLabels labels
  ) {
    try {
      saves.saveWeeks(changed);
    } catch (Exception e) {
      throw new ShoreshException(
        'The ' +
          labels.pluralInSentence('Week') +
          ' couldn\'t follow the new days, so nothing was saved. ' +
          ScreenErrors.words(e)
      );
    }
  }
}
