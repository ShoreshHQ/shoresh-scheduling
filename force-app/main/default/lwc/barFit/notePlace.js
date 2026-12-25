/**
 * One message at a time in a bar's place for them (Greg 2026-12-25): the newest, whole, but a
 * problem (an alert) keeps the place from an ordinary message, and so does one whose button is the
 * only way on (onlyWay: Reload, a Rebuild's Undo). A problem comes before an offer, and a problem
 * with the only way on before any other. One that has focus keeps the place from all of them until
 * focus leaves it, so what a person is about to press never goes from under them. The others wait
 * behind, still read out, and one comes back when what is before it goes. Each c-bar-note says it is
 * there with "barnote", its detail { alert, onlyWay, held, show(is), left, freed }: held while it has
 * focus; it calls freed when focus leaves it, and left when it goes.
 */
export class NotePlace {
  notes = [];
  shown = null;

  come = (event) => {
    event.stopPropagation();
    const note = event.detail;
    this.leave(note);
    this.notes = [...this.notes, note];
    note.freed = () => this.show();
    note.left = () => {
      this.leave(note);
      this.show();
    };
    this.show();
  };

  leave(note) {
    this.notes = this.notes.filter((one) => one !== note);
  }

  show() {
    const alerts = this.notes.filter((note) => note.alert);
    const ways = this.notes.filter((note) => note.onlyWay);
    const [first] = [
      this.notes.filter((note) => note.held && note === this.shown),
      alerts.filter((note) => note.onlyWay),
      alerts,
      ways,
      this.notes
    ]
      .find((some) => some.length || some === this.notes)
      .slice(-1);
    this.shown = first;
    this.notes.forEach((note) => note.show(note === first));
  }
}
