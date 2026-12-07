/**
 * Rows to write, held as their values with each field's name kept once, not as records (CORE-6.22).
 * A record holds the name of every field set on it, and installed, every Shoresh field's name
 * carries the package's namespace (HereComesThe__), 14 characters more each: a large camp's 12,000
 * seats to write, held as records, came to 3.6 MB of a request's 6 MB in the namespaced test org
 * (2026-12-07). Held here they take a fraction of that, the same with or without the namespace.
 * Every row sets the same fields, given once; each row is made a record again only when it is
 * written, with every one of those fields set, a blank one to blank (an update that clears it).
 */
public with sharing class HeldRows {
  // A blank record of the rows' kind, each row is made from.
  private SObject blank;
  // The name of each field every row sets, once.
  private List<String> fields = new List<String>();
  // Each row's values, in the fields' order.
  private List<List<Object>> rows = new List<List<Object>>();

  /** No rows, and none can be added. */
  public HeldRows() {
    return;
  }

  /** For rows of this kind that each set these fields, and only these. */
  public HeldRows(SObjectType kind, List<SObjectField> setFields) {
    blank = kind.newSObject();
    for (SObjectField field : setFields) {
      fields.add(PackageSchema.queryName(field));
    }
  }

  /** Holds a row by its values, in the order of the fields given. */
  public void add(List<Object> values) {
    if (blank == null || values.size() != fields.size()) {
      throw new IllegalArgumentException(
        'HeldRows: a row of ' +
          values.size() +
          ' values for ' +
          fields.size() +
          ' fields'
      );
    }
    rows.add(values);
  }

  public Integer size() {
    return rows.size();
  }

  /** Row i, as a record again. */
  public SObject get(Integer i) {
    List<Object> values = rows[i];
    SObject row = blank.getSObjectType().newSObject();
    for (Integer j = 0; j < fields.size(); j++) {
      row.put(fields[j], values[j]);
    }
    return row;
  }

  /**
   * Every row as a record, for a save that fits one request; each row's values are let go of as
   * its record is made, so the rows are never held both ways at once (CORE-6.22). Taken, none is
   * held any more.
   */
  public List<SObject> takeAll() {
    List<SObject> made = new List<SObject>();
    for (Integer i = 0; i < rows.size(); i++) {
      made.add(get(i));
      rows[i] = null;
    }
    rows = new List<List<Object>>();
    // Every row made a record, to be written.
    HeapPeak.note('the rows made records');
    return made;
  }
}
