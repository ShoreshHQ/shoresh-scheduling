/** Settings' About and Legal on this page, in place of c/about's own words (build.ts). */
import { LEGAL as TODAYS } from "todays/aboutText";
import { STARTS_OVER } from "../door/shared/tab.ts";

/** What the page hands out, put in by the build, from what licences.txt is made from. */
declare const PARTS_OF_THIS_PAGE: readonly string[];

export const ABOUT = `
# About Shoresh

This camp is made up. Shoresh builds its week here, in your browser. ${STARTS_OVER}

The purpose of Shoresh is to understand the consequences of a scheduling decision without presuming to know whether it was the right decision for your camp.
`;

export const LEGAL = { ...TODAYS, parts: PARTS_OF_THIS_PAGE };
