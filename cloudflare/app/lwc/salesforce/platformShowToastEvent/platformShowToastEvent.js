/** What a screen says in passing. Salesforce shows it; here page/toast.ts does. */
export class ShowToastEvent extends CustomEvent {
  constructor(detail) {
    super("lightning__showtoast", {
      detail,
      bubbles: true,
      composed: true,
      cancelable: true
    });
  }
}
