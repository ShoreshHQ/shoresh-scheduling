/**
 * Where this page's files are, from a camp's page (`/try/<camp>/`). Every file but the pages is in a
 * folder named for the build that made it (`/try/v/<build>/`, build.ts), so a tab left open across a
 * new version asks only for its own version's files, and never gets one of another's. The build puts
 * its name in place of `BUILD_ID` in every script, style and page, and stops if one is left.
 */
export const BUILD_ID = "build-id-here";
export const ASSETS = `../v/${BUILD_ID}/`;
