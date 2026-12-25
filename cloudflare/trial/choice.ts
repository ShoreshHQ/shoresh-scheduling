/** The choice's one script: the dot field behind it, which is decoration, so the choice needs no script. */
import { dotField } from "../page/dot-field.ts";

const page = document.querySelector<HTMLElement>(".choosing");
if (page !== null) {
  dotField(page);
}
