/**
 * Rows to write, held as their values with each field's name kept once, not as records (CORE-6.22).
 * A record holds the name of every field set on it, and installed, every Shoresh field's name
 * carries the package's namespace (HereComesThe__), 14 characters more each: a large camp's 12,000
 * seats to write, held as records, came to 3.6 MB of a request's 6 MB in the namespaced test org
 * (2026-12-07). Held here they take a fraction of that, the same with or without the namespace.
 * Each row is made a record again only when it is written. A field set to blank stays set to blank
 * (an update that clears it), and a field never set stays unset.
 */
public with sharing class HeldRows {
  // A blank record of the rows' kind, each row is made from.
  private SObject blank;
  // Each field's name, once.
  private List<String> fields = new List<String>();
  private Map<String, Integer> fieldAt = new Map<String, Integer>();
  // The fields a row has set (by place in fields), once for all the rows that set the same.
  private List<List<Integer>> shapes = new List<List<Integer>>();
  private Map<String, Integer> shapeAt = new Map<String, Integer>();
  // Each row: its shape's place, then its values in that shape's order; or, when every row sets
  // the same fields (HeldRows(kind, fields)), only its values.
  private List<List<Object>> rows = new List<List<Object>>();
  private Boolean sameFields = false;

  public HeldRows() {
    return;
  }

  /**
   * For rows of this kind that each set these fields, and only these, given as their values
   * (add(values)): no record is made to hold them. Every field is set on each row as it is written,
   * a blank one to blank.
   */
  public HeldRows(SObjectType kind, List<SObjectField> setFields) {
    blank = kind.newSObject();
    sameFields = true;
    List<Integer> shape = new List<Integer>();
    for (SObjectField field : setFields) {
      shape.add(placeOf(PackageSchema.queryName(field)));
    }
    shapes.add(shape);
  }

  /** The rows given, held (the list given can be let go of after). */
  public HeldRows(List<SObject> given) {
    for (SObject row : given) {
      add(row);
    }
  }

  /** Holds a row by its values, in the order of the fields every row sets (HeldRows(kind, fields)). */
  public void add(List<Object> values) {
    rows.add(values);
  }

  /** Holds a row as its values. The record given is not kept. */
  public void add(SObject row) {
    if (blank == null) {
      blank = row.getSObjectType().newSObject();
    }
    if (sameFields) {
      List<Object> values = new List<Object>();
      for (Integer at : shapes[0]) {
        values.add(row.get(fields[at]));
      }
      rows.add(values);
      return;
    }
    Map<String, Object> populated = row.getPopulatedFieldsAsMap();
    Set<String> names = populated.keySet();
    List<Object> values = new List<Object>{ shapeOf(names) };
    for (String field : names) {
      values.add(populated.get(field));
    }
    rows.add(values);
  }

  public Integer size() {
    return rows.size();
  }

  public Boolean isEmpty() {
    return rows.isEmpty();
  }

  /** Row i, as a record again. */
  public SObject get(Integer i) {
    List<Object> values = rows[i];
    Integer first = sameFields ? 0 : 1;
    List<Integer> shape = shapes[sameFields ? 0 : (Integer) values[0]];
    SObject row = blank.getSObjectType().newSObject();
    for (Integer j = 0; j < shape.size(); j++) {
      row.put(fields[shape[j]], values[j + first]);
    }
    return row;
  }

  /** Every row, as records (a save that fits one request). */
  public List<SObject> all() {
    List<SObject> made = new List<SObject>();
    for (Integer i = 0; i < rows.size(); i++) {
      made.add(get(i));
    }
    return made;
  }

  private Integer placeOf(String field) {
    Integer at = fieldAt.get(field);
    if (at == null) {
      at = fields.size();
      fields.add(field);
      fieldAt.put(field, at);
    }
    return at;
  }

  /** The place of the shape these fields make, kept the first time it is seen. */
  private Integer shapeOf(Set<String> names) {
    String key = String.join(names, ',');
    Integer at = shapeAt.get(key);
    if (at == null) {
      List<Integer> shape = new List<Integer>();
      for (String field : names) {
        shape.add(placeOf(field));
      }
      at = shapes.size();
      shapes.add(shape);
      shapeAt.put(key, at);
    }
    return at;
  }
}
