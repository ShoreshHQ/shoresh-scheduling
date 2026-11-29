/**
 * The CSV that goes out to other systems (OutgoingRows.csvOf; docs/protocol/api/outside-systems.md).
 * Camp Willow Bend's names (synthetic).
 */
@IsTest
private class OutgoingRowsTest {
  /**
   * API-6.8: a cell that a spreadsheet would run as a formula goes out as text, a leading line feed
   * among them, by the screens' own rule (c/shoreshLists cells.js FORMULA_START).
   */
  @IsTest
  static void aCellThatWouldRunAsAFormulaGoesOutAsText() {
    Map<String, String> sent = new Map<String, String>{
      'Cedar' => 'Cedar',
      '=1+1' => '\'=1+1',
      '+1' => '\'+1',
      '-1' => '\'-1',
      '@SUM(A1)' => '\'@SUM(A1)',
      '\t=1' => '\'\t=1',
      '\r=1' => '"\'\r=1"',
      '\n=HYPERLINK("x")' => '"\'\n=HYPERLINK(""x"")"'
    };
    for (String name : sent.keySet()) {
      String csv = OutgoingRows.csvOf(
        new List<String>{ 'activity' },
        new List<Map<String, Object>>{
          new Map<String, Object>{ 'activity' => name }
        }
      );
      Assert.areEqual(
        'activity\n' + sent.get(name) + '\n',
        csv,
        'The activity named ' + name.escapeJava()
      );
    }
  }
}
