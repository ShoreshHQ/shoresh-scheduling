/**
 * One message at a time in a bar's place for them (Greg 2026-12-25): the newest, whole; but a
 * problem (an alert) keeps the place from an ordinary message. The others wait behind it, still
 * read out, and one comes back when what is before it goes. Each c-bar-note says it is there with
 * "barnote", its detail { alert, show(is), left }: left is what it calls when it goes.
 */
export class NotePlace {
  notes = [];

  come = (event) => {
    event.stopPropagation();
    const note = event.detail;
    this.leave(note);
    this.notes = [...this.notes, note];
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
    const [first] = (alerts.length ? alerts : this.notes).slice(-1);
    this.notes.forEach((note) => note.show(note === first));
  }
}
