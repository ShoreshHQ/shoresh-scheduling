/**
 * What Undo needs of one import (ImportWriter.logged): what it created and what it changed, checked
 * to fit the import's record (fitting, the only way to one) and kept across its fields as it
 * needs them, three for each half (Created__c, Created2__c, Created3__c; the same for Changed),
 * then read back whole (createdOf, changedOf). INGEST-5.10: a large camp's Copy season needs more
 * than one field; more than all three is refused, nothing saved.
 */
public with sharing class ImportLogged {
  // Each field's length, and how many each half has.
  private static final Integer PART_LENGTH = 131072;
  private static final Integer PARTS = 3;
  // At most this long: a cut moved back one character so as not to split an emoji (parts) can
  // leave each field but the last one short, so the whole is that much less than the fields hold.
  @TestVisible
  private static Integer logLimit = PART_LENGTH * PARTS - (PARTS - 1);

  private final String created;
  private final String changed;
  private final String tooBig;

  private ImportLogged(String created, String changed, String tooBig) {
    this.created = created;
    this.changed = changed;
    this.tooBig = tooBig;
  }

  /** Into the import's record, each across its fields as it needs them (ImportLog). */
  public void putInto(Import__c done) {
    List<String> made = whole(parts(created), created);
    done.Created__c = made[0];
    done.Created2__c = made[1];
    done.Created3__c = made[2];
    List<String> was = whole(parts(changed), changed);
    done.Changed__c = was[0];
    done.Changed2__c = was[1];
    done.Changed3__c = was[2];
  }

  /**
   * What Undo needs (ImportWriter.logged), refused with tooBig when it can't fit in the import's
   * record even across its fields: nothing is saved (INGEST-5.10). The only way to an ImportLogged, so
   * every import's record is checked.
   */
  public static ImportLogged fitting(
    String created,
    String changed,
    String tooBig
  ) {
    if (Math.max(created.length(), changed.length()) > logLimit) {
      throw new TooBigException(tooBig);
    }
    return new ImportLogged(created, changed, tooBig);
  }

  /** The pieces, only if they join back to the text exactly: never a character dropped. */
  private List<String> whole(List<String> pieces, String text) {
    // Exactly, capitals too (Apex != on text ignores them).
    if (!(joined(pieces) ?? '').equals(text ?? '')) {
      throw new TooBigException(tooBig);
    }
    return pieces;
  }

  /**
   * Text cut into PARTS pieces of at most PART_LENGTH, the unused ones null; never between the
   * two halves of a character written as two (an emoji in a name).
   */
  private static List<String> parts(String text) {
    List<String> result = new List<String>();
    Integer start = 0;
    for (Integer i = 0; i < PARTS; i++) {
      Integer to = Math.min(text.length(), start + PART_LENGTH);
      if (
        to < text.length() &&
        text.charAt(to - 1) >= 55296 &&
        text.charAt(to - 1) <= 56319
      ) {
        to--;
      }
      result.add(start < to ? text.substring(start, to) : null);
      start = to;
    }
    return result;
  }

  /** What an import created, read back whole (its Created fields, as fitting kept them). */
  public static String createdOf(Import__c done) {
    return joined(
      new List<String>{ done.Created__c, done.Created2__c, done.Created3__c }
    );
  }

  /** What an import changed, read back whole (its Changed fields, as fitting kept them). */
  public static String changedOf(Import__c done) {
    return joined(
      new List<String>{ done.Changed__c, done.Changed2__c, done.Changed3__c }
    );
  }

  private static String joined(List<String> pieces) {
    String result = '';
    for (String part : pieces) {
      result += part ?? '';
    }
    return String.isBlank(result) ? null : result;
  }

  /** An import too big to be undone later: nothing is saved. */
  public class TooBigException extends SchedulingException {
  }
}
