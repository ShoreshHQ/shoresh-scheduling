/** What the repo's JavaScript gives this folder, in as much as it is used here. */
declare module "c/app" {
  const App: unknown;
  export default App;
}
declare module "c/standIns" {
  const StandIns: unknown;
  export default StandIns;
}
declare module "c/termsText" {
  export const SHORT_TERMS: string;
  export const TERMS_OF_USE: string;
  export const AI_POLICY: string;
}
declare module "lwc" {
  export function createElement(tag: string, what: { is: unknown }): Element;
}
declare module "c/schema" {
  type Names = Readonly<Record<string, string>>;
  /** An object's fields and child lists as the server names them; a name it lacks is undefined. */
  export const FIELD: Readonly<Record<string, Names>>;
  export const CHILDREN: Readonly<Record<string, Names>>;
  export const PARENT: Readonly<Record<string, Names>>;
  export const OBJECT: Names;
}
