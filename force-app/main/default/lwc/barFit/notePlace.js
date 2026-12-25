/**
 * One message at a time in a bar's place for them (Greg 2026-12-25): the newest, whole, but a
 * problem (an alert) keeps the place from an ordinary message, and one whose button is the only way
 * on (onlyWay: Reload) from any other problem too. A button that is also in a menu (an Undo) never
 * keeps the place: the answer to what was just pressed is seen. One that has focus keeps it from
 * all of them until focus leaves, so what a person is about to press never goes from under them.
 * The others wait behind, still read out, and one comes back when what is before it goes. Each
 * c-bar-note says it is there with "barnote", its detail
 * { alert, onlyWay, held, show(is), left, freed }: held while it has focus; it calls freed when
 * focus leaves it, and left when it goes.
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
    const ways = alerts.filter((note) => note.onlyWay);
    const held = this.notes.filter((note) => note.held && note === this.shown);
    const [first] = [held, ways, alerts, this.notes]
      .find((some) => some.length || some === this.notes)
      .slice(-1);
    this.shown = first;
    this.notes.forEach((note) => note.show(note === first));
  }
}
