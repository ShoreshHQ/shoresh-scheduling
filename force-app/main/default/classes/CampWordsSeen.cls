/**
 * Whether the camp words sent are still as the person saw them (CORE-6.26, CORE-6.27), for the one
 * save of camp words (CampLabelSaves): each word sent once, for a term Shoresh has, with what it
 * showed (TermLabel.seen). Changed by someone else since, nothing is saved and the refusal names
 * what each is now. Shoresh's own words and each word's record are taken from the camp as it is.
 */
public with sharing class CampWordsSeen {
  /** Refused unless every word is as seen; fills each row's standard words and record. */
  public static void refuseChanged(
    List<CampLabels.TermLabel> rows,
    CampLabels now
  ) {
    Map<String, CampLabels.TermLabel> nowByTerm = new Map<String, CampLabels.TermLabel>();
    for (CampLabels.TermLabel row : now.all()) {
      nowByTerm.put(row.term, row);
    }
    CampLabelSaves.ChangedException changedSince = new CampLabelSaves.ChangedException();
    List<String> said = new List<String>();
    Set<String> terms = new Set<String>();
    for (CampLabels.TermLabel row : rows) {
      CampLabels.TermLabel nowRow = taken(row, nowByTerm, terms);
      if (!asSeen(row, nowRow)) {
        changedSince.words.add(nowRow.modelSingular);
        said.add(nowSaid(nowRow, now.follows(row.term)));
      }
    }
    if (!said.isEmpty()) {
      changedSince.setMessage(
        'Changed by someone else since you opened it: ' +
          String.join(said, '; ') +
          '.'
      );
      throw changedSince;
    }
  }

  /**
   * The camp's word now for a row sent: refused when the row names no term Shoresh has, names one
   * twice, or says nothing of what was seen. Shoresh's own words and the record are the server's,
   * whatever was sent.
   */
  private static CampLabels.TermLabel taken(
    CampLabels.TermLabel row,
    Map<String, CampLabels.TermLabel> nowByTerm,
    Set<String> terms
  ) {
    CampLabels.TermLabel nowRow = row == null ? null : nowByTerm.get(row.term);
    if (nowRow == null || !terms.add(row.term) || row.seen == null) {
      throw new CampLabels.LabelException('These screens can\'t save that.');
    }
    row.modelSingular = nowRow.modelSingular;
    row.modelPlural = nowRow.modelPlural;
    row.labelId = nowRow.labelId;
    return nowRow;
  }

  /**
   * Still what the person saw (capitals and spaces count; Apex's == on text ignores case), or
   * someone else already made the same change.
   */
  private static Boolean asSeen(
    CampLabels.TermLabel row,
    CampLabels.TermLabel nowRow
  ) {
    String shownNow = CampLabelSaves.shown(nowRow);
    if (SeenSaves.value(shownNow, row.seen)) {
      return true;
    }
    String one = String.isBlank(row.singular) ? '' : row.singular.trim();
    String many = String.isBlank(row.plural) ? '' : row.plural.trim();
    if (one + many == '') {
      // Put back to Shoresh's own: someone else did so too.
      return !nowRow.isCustom;
    }
    // The words wanted are already what it shows (someone else typed them, or put it back to
    // the standard words typed here).
    return SeenSaves.value(shownNow, one + ' / ' + many);
  }

  /**
   * What a word changed by someone else is now: "Group" is now "Cabin / Cabins", or Shoresh's own
   * words; a word that follows another (CORE-1.34) is said as it reads, never as Shoresh's own.
   */
  private static String nowSaid(CampLabels.TermLabel nowRow, Boolean follows) {
    String words = '"' + CampLabelSaves.shown(nowRow) + '"';
    return '"' +
      nowRow.modelSingular +
      '" is now ' +
      (nowRow.isCustom || follows ? words : 'Shoresh\'s own, ' + words);
  }
}
