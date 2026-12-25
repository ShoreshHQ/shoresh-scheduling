/** Where the page is: `?c__preview=…` and the rest, as Salesforce's page reference gives them. */
export class CurrentPageReference {
  constructor(tell) {
    this.tell = tell;
  }
  connect() {
    this.tell({
      state: Object.fromEntries(new URLSearchParams(window.location.search))
    });
  }
  update() {}
  disconnect() {}
}
