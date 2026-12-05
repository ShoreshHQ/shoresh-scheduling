/**
 * A linked choice's name and who it applies to are saved only while they are as the person saw
 * them (CORE-6.26): the editor and the AI's change_linked_choice send what each showed. Changed
 * by someone else since, nothing of the gesture is saved and the refusal says what it is now.
 * Someone else having made the same change is no refusal. Periods and divisions ticked need no
 * check: a tick says what the person wants, and ticking twice is the same as once.
 */
public with sharing class LinkedChoiceSeen {
  /** Changed by someone else since it was seen: nothing of the gesture was saved. */
  public class ChangedException extends ChangedSinceException {
  }

  /** Refused unless what the gesture changes is as seen (choice: held, as it is now). */
  public static void refuseChanged(
    LinkedChoiceSaves.Edit edit,
    LinkedChoice__c choice
  ) {
    List<String> now = new List<String>();
    if (
      edit.name != null &&
      changedSince(edit.seenName, choice.Name, edit.name.trim())
    ) {
      now.add('it is now called "' + choice.Name + '"');
    }
    if (
      edit.appliesTo != null &&
      changedSince(edit.seenAppliesTo, choice.AppliesTo__c, edit.appliesTo)
    ) {
      now.add(
        '"' +
          choice.Name +
          '" now applies to ' +
          appliesSaid(choice.AppliesTo__c)
      );
    }
    if (!now.isEmpty()) {
      throw new ChangedException(
        'Changed by someone else since you opened it: ' +
          String.join(now, '; ') +
          '.'
      );
    }
  }

  /**
   * Changed by someone else: nothing said of what was seen (these screens always say it), or not
   * what was seen, nor already what is wanted (capitals count; Apex's == on text ignores case).
   */
  private static Boolean changedSince(String seen, String now, String wanted) {
    if (seen == null) {
      throw new SchedulingException('These screens can\'t save that.');
    }
    return !SeenSaves.value(now, seen) && !SeenSaves.value(now, wanted);
  }

  /** Who it applies to, as the editor says it. */
  private static String appliesSaid(String value) {
    return value == 'OnlyThese'
      ? 'Only these'
      : value == 'AllExcept' ? 'All except' : 'All';
  }
}
