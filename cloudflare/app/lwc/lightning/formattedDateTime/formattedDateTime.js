import { LightningElement, api } from "lwc";

const PARTS = [
  "weekday",
  "era",
  "year",
  "month",
  "day",
  "hour",
  "minute",
  "second",
  "timeZoneName",
  "timeZone",
  "hour12"
];

/**
 * Stands in for lightning-formatted-date-time: the browser's own Intl.DateTimeFormat, in the
 * person's own language. Nothing asked for is a medium date; no value, or not a date, is nothing.
 */
export default class FormattedDateTime extends LightningElement {
  @api value;
  @api weekday;
  @api era;
  @api year;
  @api month;
  @api day;
  @api hour;
  @api minute;
  @api second;
  @api timeZoneName;
  @api timeZone;
  @api hour12;

  get text() {
    if (this.value === undefined || this.value === null || this.value === "") {
      return "";
    }
    const date = new Date(this.value);
    if (Number.isNaN(date.getTime())) {
      return "";
    }
    const asked = Object.fromEntries(
      PARTS.filter((part) => this[part] !== undefined && this[part] !== null)
        .filter((part) => this[part] !== "")
        .map((part) => [part, this[part]])
    );
    const plain = Object.keys(asked).every((part) =>
      ["timeZone", "hour12"].includes(part)
    );
    return new Intl.DateTimeFormat(undefined, {
      ...asked,
      ...(plain && { dateStyle: "medium" })
    }).format(date);
  }
}
