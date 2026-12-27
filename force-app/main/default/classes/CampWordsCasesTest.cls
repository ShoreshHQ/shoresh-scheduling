/**
 * The rulebook's camp-words cases (rulebook/cases/campWords/cases.json) passed by today's camp
 * words: CampLabels, CampWordRules and the one save's check, CampLabelSaves.checked (CORE-1.34
 * to 1.37, CORE-6.26 to 6.28): the same cases the Rust core passes. Each case's words are a
 * synthetic camp's own, saved before it is asked. A refusal is compared by its kind and the
 * sentence a person sees today (the case's says), and a word changed since by Shoresh's own
 * word for its term (ChangedException.words).
 */
@IsTest
private class CampWordsCasesTest {
  // Cases from rulebook/cases/campWords/cases.json (npm run rulebook:apex).
  private static final List<String> CASES = new List<String>{
    '{"id":"save-001","name":"A word saved as seen is changed","protocol":["CORE-1.37"],"ask":{"call":"campWordsSave","words":[{"term":"Group","singular":"Bunk","plural":"Bunks"}],"sent":[{"term":"Group","singular":"Bunk","plural":"Bunks","seen":"Bunk / Bunks"}]},"reply":{"answer":{"added":[],"changed":[{"plural":"Bunks","singular":"Bunk","term":"Group"}],"removed":[]}}}',
    '{"id":"save-002","name":"A new word is added","protocol":["CORE-1.37"],"ask":{"call":"campWordsSave","words":[],"sent":[{"term":"Group","singular":"Bunk","plural":"Bunks","seen":"Group / Groups"}]},"reply":{"answer":{"added":[{"plural":"Bunks","singular":"Bunk","term":"Group"}],"changed":[],"removed":[]}}}',
    '{"id":"save-003","name":"Both words cleared puts back Shoresh\'s own","protocol":["CORE-1.37"],"ask":{"call":"campWordsSave","words":[{"term":"Group","singular":"Bunk","plural":"Bunks"}],"sent":[{"term":"Group","singular":"","plural":"","seen":"Bunk / Bunks"}]},"reply":{"answer":{"added":[],"changed":[],"removed":[{"plural":"Bunks","singular":"Bunk","term":"Group"}]}}}',
    '{"id":"save-004","name":"Shoresh\'s own words typed in any capitals put back Shoresh\'s own","protocol":["CORE-1.37"],"ask":{"call":"campWordsSave","words":[{"term":"Group","singular":"Bunk","plural":"Bunks"}],"sent":[{"term":"Group","singular":"group","plural":"GROUPS","seen":"Bunk / Bunks"}]},"reply":{"answer":{"added":[],"changed":[],"removed":[{"plural":"Bunks","singular":"Bunk","term":"Group"}]}}}',
    '{"id":"save-005","name":"Only one of the two words is refused","protocol":["CORE-1.35"],"ask":{"call":"campWordsSave","words":[],"sent":[{"term":"Group","singular":"Bunk","plural":"","seen":"Group / Groups"}]},"reply":{"failure":{"kind":"refused","problem":{"says":"bothWords","term":"Group"}}},"says":"Give \\"Group\\" both a singular and a plural word, or clear both."}',
    '{"id":"save-006","name":"A word someone else changed since is refused, naming it now","protocol":["CORE-6.27"],"ask":{"call":"campWordsSave","words":[{"term":"Group","singular":"Cabin","plural":"Cabins"}],"sent":[{"term":"Group","singular":"Kid","plural":"Kids","seen":"Bunk / Bunks"}]},"reply":{"failure":{"kind":"changedSince","problem":{"says":"changedSince","words":[{"now":"Cabin / Cabins","standardWords":false,"term":"Group"}]}}},"says":"Changed by someone else since you opened it: \\"Group\\" is now \\"Cabin / Cabins\\"."}',
    '{"id":"save-007","name":"A word someone else put back since is said as Shoresh\'s own","protocol":["CORE-6.27"],"ask":{"call":"campWordsSave","words":[],"sent":[{"term":"Group","singular":"Cabin","plural":"Cabins","seen":"Bunk / Bunks"}]},"reply":{"failure":{"kind":"changedSince","problem":{"says":"changedSince","words":[{"now":"Group / Groups","standardWords":true,"term":"Group"}]}}},"says":"Changed by someone else since you opened it: \\"Group\\" is now Shoresh\'s own, \\"Group / Groups\\"."}',
    '{"id":"save-008","name":"Someone else having made the same change is no refusal","protocol":["CORE-6.26"],"ask":{"call":"campWordsSave","words":[{"term":"Group","singular":"Cabin","plural":"Cabins"}],"sent":[{"term":"Group","singular":"Cabin","plural":"Cabins","seen":"Bunk / Bunks"}]},"reply":{"answer":{"added":[],"changed":[{"plural":"Cabins","singular":"Cabin","term":"Group"}],"removed":[]}}}',
    '{"id":"save-009","name":"Someone else having put it back too is no refusal","protocol":["CORE-6.27"],"ask":{"call":"campWordsSave","words":[],"sent":[{"term":"Group","singular":"","plural":"","seen":"Bunk / Bunks"}]},"reply":{"answer":{"added":[],"changed":[],"removed":[]}}}',
    '{"id":"save-010","name":"A following word typed back to its standard word is kept as the camp\'s own","protocol":["CORE-1.34","CORE-6.28"],"ask":{"call":"campWordsSave","words":[{"term":"Elective","singular":"Chug","plural":"Chugim"}],"sent":[{"term":"ElectiveSet","singular":"Elective set","plural":"Elective sets","seen":"Chug / Chugim"}]},"reply":{"answer":{"added":[{"plural":"Elective sets","singular":"Elective set","term":"ElectiveSet"}],"changed":[],"removed":[]}}}',
    '{"id":"save-011","name":"A following word left as shown keeps following","protocol":["CORE-1.34"],"ask":{"call":"campWordsSave","words":[{"term":"Elective","singular":"Chug","plural":"Chugim"}],"sent":[{"term":"ElectiveSet","singular":"Chug","plural":"Chugim","seen":"Chug / Chugim"}]},"reply":{"answer":{"added":[],"changed":[],"removed":[]}}}',
    '{"id":"save-012","name":"A following word typed back in other capitals is kept in Shoresh\'s capitals","protocol":["CORE-1.34"],"ask":{"call":"campWordsSave","words":[{"term":"Elective","singular":"Chug","plural":"Chugim"}],"sent":[{"term":"ElectiveSet","singular":"elective set","plural":"elective sets","seen":"Chug / Chugim"}]},"reply":{"answer":{"added":[{"plural":"Elective sets","singular":"Elective set","term":"ElectiveSet"}],"changed":[],"removed":[]}}}',
    '{"id":"save-013","name":"A following word changed since is said as it reads","protocol":["CORE-6.27"],"ask":{"call":"campWordsSave","words":[{"term":"Elective","singular":"Chug","plural":"Chugim"}],"sent":[{"term":"ElectiveSet","singular":"Kvutza","plural":"Kvutzot","seen":"Elective set / Elective sets"}]},"reply":{"failure":{"kind":"changedSince","problem":{"says":"changedSince","words":[{"now":"Chug / Chugim","standardWords":false,"term":"ElectiveSet"}]}}},"says":"Changed by someone else since you opened it: \\"Elective set\\" is now \\"Chug / Chugim\\"."}',
    '{"id":"save-014","name":"A term Shoresh doesn\'t have is refused","protocol":["CORE-6.26"],"ask":{"call":"campWordsSave","words":[],"sent":[{"term":"Bunk","singular":"Bunk","plural":"Bunks","seen":"Bunk / Bunks"}]},"reply":{"failure":{"kind":"refused","problem":{"says":"cantSaveThat"}}},"says":"These screens can\'t save that."}',
    '{"id":"save-015","name":"A term sent twice is refused","protocol":["CORE-6.26"],"ask":{"call":"campWordsSave","words":[],"sent":[{"term":"Group","singular":"Bunk","plural":"Bunks","seen":"Group / Groups"},{"term":"Group","singular":"Cabin","plural":"Cabins","seen":"Group / Groups"}]},"reply":{"failure":{"kind":"refused","problem":{"says":"cantSaveThat"}}},"says":"These screens can\'t save that."}',
    '{"id":"save-016","name":"A word that says nothing of what was seen is refused","protocol":["CORE-6.26"],"ask":{"call":"campWordsSave","words":[],"sent":[{"term":"Group","singular":"Bunk","plural":"Bunks"}]},"reply":{"failure":{"kind":"refused","problem":{"says":"cantSaveThat"}}},"says":"These screens can\'t save that."}',
    '{"id":"save-017","name":"Spaces around the words are trimmed","protocol":["CORE-1.37"],"ask":{"call":"campWordsSave","words":[],"sent":[{"term":"Group","singular":"  Bunk ","plural":"Bunks\\t","seen":"Group / Groups"}]},"reply":{"answer":{"added":[{"plural":"Bunks","singular":"Bunk","term":"Group"}],"changed":[],"removed":[]}}}',
    '{"id":"save-018","name":"A row that can\'t be saved after a changed word refuses the whole save as unreadable","protocol":["CORE-6.26"],"ask":{"call":"campWordsSave","words":[{"term":"Group","singular":"Cabin","plural":"Cabins"}],"sent":[{"term":"Group","singular":"Kid","plural":"Kids","seen":"Bunk / Bunks"},{"term":"Nope","singular":"A","plural":"B","seen":"A / B"}]},"reply":{"failure":{"kind":"refused","problem":{"says":"cantSaveThat"}}},"says":"These screens can\'t save that."}',
    '{"id":"save-019","name":"Every word changed since is named, in the order sent","protocol":["CORE-6.27"],"ask":{"call":"campWordsSave","words":[{"term":"Group","singular":"Cabin","plural":"Cabins"},{"term":"Week","singular":"Session","plural":"Sessions"}],"sent":[{"term":"Week","singular":"Term","plural":"Terms","seen":"Week / Weeks"},{"term":"Group","singular":"Kid","plural":"Kids","seen":"Bunk / Bunks"}]},"reply":{"failure":{"kind":"changedSince","problem":{"says":"changedSince","words":[{"now":"Session / Sessions","standardWords":false,"term":"Week"},{"now":"Cabin / Cabins","standardWords":false,"term":"Group"}]}}},"says":"Changed by someone else since you opened it: \\"Week\\" is now \\"Session / Sessions\\"; \\"Group\\" is now \\"Cabin / Cabins\\"."}',
    '{"id":"save-020","name":"A following word given words of its own is added","protocol":["CORE-1.34"],"ask":{"call":"campWordsSave","words":[{"term":"Group","singular":"Bunk","plural":"Bunks"}],"sent":[{"term":"GroupsAtOnce","singular":"Kids at once","plural":"Kids at once","seen":"Bunks at once / Bunks at once"},{"term":"Division","singular":"Unit","plural":"Units","seen":"Division / Divisions"}]},"reply":{"answer":{"added":[{"plural":"Kids at once","singular":"Kids at once","term":"GroupsAtOnce"},{"plural":"Units","singular":"Unit","term":"Division"}],"changed":[],"removed":[]}}}',
    '{"id":"save-021","name":"A blank word sent after someone else set one is refused, never removing theirs","protocol":["CORE-6.27"],"ask":{"call":"campWordsSave","words":[{"term":"Group","singular":"Cabin","plural":"Cabins"}],"sent":[{"term":"Group","singular":"","plural":"","seen":"Group / Groups"}]},"reply":{"failure":{"kind":"changedSince","problem":{"says":"changedSince","words":[{"now":"Cabin / Cabins","standardWords":false,"term":"Group"}]}}},"says":"Changed by someone else since you opened it: \\"Group\\" is now \\"Cabin / Cabins\\"."}',
    '{"id":"save-022","name":"A following word sent with only a plural keeps following","protocol":["CORE-1.34"],"ask":{"call":"campWordsSave","words":[{"term":"Elective","singular":"Chug","plural":"Chugim"}],"sent":[{"term":"ElectiveSet","singular":"","plural":"Chugim","seen":"Chug / Chugim"}]},"reply":{"answer":{"added":[],"changed":[],"removed":[]}}}',
    '{"id":"words-001","name":"Every term in Shoresh\'s own words, as the Camp words screen lists them","protocol":["CORE-1.35"],"ask":{"call":"campWords","words":[],"terms":["Group","TimeBlock","Activity","RainyDay","Seats","Station","Elective","ElectiveSet","Offering","GroupsAtOnce","TimesPerWeek"],"all":true},"reply":{"answer":{"all":[{"isCustom":false,"modelPlural":"Schedulers","modelSingular":"Scheduler","plural":"Schedulers","singular":"Scheduler","term":"Scheduler"},{"isCustom":false,"modelPlural":"Campers","modelSingular":"Camper","plural":"Campers","singular":"Camper","term":"Camper"},{"isCustom":false,"modelPlural":"Seasons","modelSingular":"Season","plural":"Seasons","singular":"Season","term":"Season"},{"isCustom":false,"modelPlural":"Weeks","modelSingular":"Week","plural":"Weeks","singular":"Week","term":"Week"},{"isCustom":false,"modelPlural":"Week exceptions","modelSingular":"Week exception","plural":"Week exceptions","singular":"Week exception","term":"WeekException"},{"isCustom":false,"modelPlural":"Rainy days","modelSingular":"Rainy day","plural":"Rainy days","singular":"Rainy day","term":"RainyDay"},{"isCustom":false,"modelPlural":"Rain plans","modelSingular":"Rain plan","plural":"Rain plans","singular":"Rain plan","term":"RainPlan"},{"isCustom":false,"modelPlural":"Programs","modelSingular":"Program","plural":"Programs","singular":"Program","term":"Program"},{"isCustom":false,"modelPlural":"Divisions","modelSingular":"Division","plural":"Divisions","singular":"Division","term":"Division"},{"isCustom":false,"modelPlural":"Groups","modelSingular":"Group","plural":"Groups","singular":"Group","term":"Group"},{"isCustom":false,"modelPlural":"Availability","modelSingular":"Availability","plural":"Availability","singular":"Availability","term":"Availability"},{"isCustom":false,"modelPlural":"Time blocks","modelSingular":"Time block","plural":"Time blocks","singular":"Time block","term":"TimeBlock"},{"isCustom":false,"modelPlural":"Draft schedules","modelSingular":"Draft schedule","plural":"Draft schedules","singular":"Draft schedule","term":"DraftSchedule"},{"isCustom":false,"modelPlural":"Versions","modelSingular":"Version","plural":"Versions","singular":"Version","term":"Version"},{"isCustom":false,"modelPlural":"Published schedules","modelSingular":"Published schedule","plural":"Published schedules","singular":"Published schedule","term":"PublishedSchedule"},{"isCustom":false,"modelPlural":"Activities","modelSingular":"Activity","plural":"Activities","singular":"Activity","term":"Activity"},{"isCustom":false,"modelPlural":"Locations","modelSingular":"Location","plural":"Locations","singular":"Location","term":"Location"},{"isCustom":false,"modelPlural":"Location types","modelSingular":"Location type","plural":"Location types","singular":"Location type","term":"LocationType"},{"isCustom":false,"modelPlural":"Staff members","modelSingular":"Staff member","plural":"Staff members","singular":"Staff member","term":"StaffMember"},{"isCustom":false,"modelPlural":"Placements","modelSingular":"Placement","plural":"Placements","singular":"Placement","term":"Placement"},{"isCustom":false,"modelPlural":"Lengths","modelSingular":"Length","plural":"Lengths","singular":"Length","term":"Length"},{"isCustom":false,"modelPlural":"Times per week","modelSingular":"Times per week","plural":"Times per week","singular":"Times per week","term":"TimesPerWeek"},{"isCustom":false,"modelPlural":"Locks","modelSingular":"Lock","plural":"Locks","singular":"Lock","term":"Lock"},{"isCustom":false,"modelPlural":"Electives","modelSingular":"Elective","plural":"Electives","singular":"Elective","term":"Elective"},{"isCustom":false,"modelPlural":"Elective sets","modelSingular":"Elective set","plural":"Elective sets","singular":"Elective set","term":"ElectiveSet"},{"isCustom":false,"modelPlural":"Offerings","modelSingular":"Offering","plural":"Offerings","singular":"Offering","term":"Offering"},{"isCustom":false,"modelPlural":"Preferences","modelSingular":"Preference","plural":"Preferences","singular":"Preference","term":"Preference"},{"isCustom":false,"modelPlural":"Linked choices","modelSingular":"Linked choice","plural":"Linked choices","singular":"Linked choice","term":"LinkedChoice"},{"isCustom":false,"modelPlural":"Assignments","modelSingular":"Assignment","plural":"Assignments","singular":"Assignment","term":"Assignment"},{"isCustom":false,"modelPlural":"Fixed activities","modelSingular":"Fixed activity","plural":"Fixed activities","singular":"Fixed activity","term":"FixedActivity"},{"isCustom":false,"modelPlural":"Recurring activities","modelSingular":"Recurring activity","plural":"Recurring activities","singular":"Recurring activity","term":"RecurringActivity"},{"isCustom":false,"modelPlural":"Special events","modelSingular":"Special event","plural":"Special events","singular":"Special event","term":"SpecialEvent"},{"isCustom":false,"modelPlural":"Stations","modelSingular":"Station","plural":"Stations","singular":"Station","term":"Station"},{"isCustom":false,"modelPlural":"Teams","modelSingular":"Team","plural":"Teams","singular":"Team","term":"Team"},{"isCustom":false,"modelPlural":"Special days","modelSingular":"Special day","plural":"Special days","singular":"Special day","term":"SpecialDay"},{"isCustom":false,"modelPlural":"Trips","modelSingular":"Trip","plural":"Trips","singular":"Trip","term":"Trip"},{"isCustom":false,"modelPlural":"Groups that fit","modelSingular":"Groups that fit","plural":"Groups that fit","singular":"Groups that fit","term":"GroupsThatFit"},{"isCustom":false,"modelPlural":"Groups at once","modelSingular":"Groups at once","plural":"Groups at once","singular":"Groups at once","term":"GroupsAtOnce"},{"isCustom":false,"modelPlural":"Seats","modelSingular":"Seat","plural":"Seats","singular":"Seat","term":"Seats"},{"isCustom":false,"modelPlural":"Minimum to run","modelSingular":"Minimum to run","plural":"Minimum to run","singular":"Minimum to run","term":"MinimumToRun"},{"isCustom":false,"modelPlural":"Conflicts","modelSingular":"Conflict","plural":"Conflicts","singular":"Conflict","term":"Conflict"},{"isCustom":false,"modelPlural":"Shortfalls","modelSingular":"Shortfall","plural":"Shortfalls","singular":"Shortfall","term":"Shortfall"}],"electiveSeatsTitle":"Elective seats","said":[{"follows":false,"plural":"Groups","pluralInSentence":"groups","singular":"Group","singularInSentence":"group","term":"Group","withArticle":"a group"},{"follows":false,"plural":"Time blocks","pluralInSentence":"time blocks","singular":"Time block","singularInSentence":"time block","term":"TimeBlock","withArticle":"a time block"},{"follows":false,"plural":"Activities","pluralInSentence":"activities","singular":"Activity","singularInSentence":"activity","term":"Activity","withArticle":"an activity"},{"follows":false,"plural":"Rainy days","pluralInSentence":"rainy days","singular":"Rainy day","singularInSentence":"rainy day","term":"RainyDay","withArticle":"a rainy day"},{"follows":false,"plural":"Seats","pluralInSentence":"seats","singular":"Seat","singularInSentence":"seat","term":"Seats","withArticle":"a seat"},{"follows":false,"plural":"Stations","pluralInSentence":"stations","singular":"Station","singularInSentence":"station","term":"Station","withArticle":"a station"},{"follows":false,"plural":"Electives","pluralInSentence":"electives","singular":"Elective","singularInSentence":"elective","term":"Elective","withArticle":"an elective"},{"follows":false,"plural":"Elective sets","pluralInSentence":"elective sets","singular":"Elective set","singularInSentence":"elective set","term":"ElectiveSet","withArticle":"an elective set"},{"follows":false,"plural":"Electives","pluralInSentence":"electives","singular":"Elective","singularInSentence":"elective","term":"Offering","withArticle":"an elective"},{"follows":false,"plural":"Groups at once","pluralInSentence":"groups at once","singular":"Groups at once","singularInSentence":"groups at once","term":"GroupsAtOnce","withArticle":"a groups at once"},{"follows":false,"plural":"Times per week","pluralInSentence":"times per week","singular":"Times per week","singularInSentence":"times per week","term":"TimesPerWeek","withArticle":"a times per week"}]}}}',
    '{"id":"words-002","name":"A camp\'s word replaces Shoresh\'s exactly as typed; the group counts follow its plural","protocol":["CORE-1.0","CORE-1.34"],"ask":{"call":"campWords","words":[{"term":"Group","singular":"Bunk","plural":"Bunks"}],"terms":["Group","GroupsThatFit","GroupsAtOnce","Division"]},"reply":{"answer":{"electiveSeatsTitle":"Elective seats","said":[{"follows":false,"plural":"Bunks","pluralInSentence":"Bunks","singular":"Bunk","singularInSentence":"Bunk","term":"Group","withArticle":"a Bunk"},{"follows":true,"plural":"Bunks that fit","pluralInSentence":"Bunks that fit","singular":"Bunks that fit","singularInSentence":"Bunks that fit","term":"GroupsThatFit","withArticle":"a Bunks that fit"},{"follows":true,"plural":"Bunks at once","pluralInSentence":"Bunks at once","singular":"Bunks at once","singularInSentence":"Bunks at once","term":"GroupsAtOnce","withArticle":"a Bunks at once"},{"follows":false,"plural":"Divisions","pluralInSentence":"divisions","singular":"Division","singularInSentence":"division","term":"Division","withArticle":"a division"}]}}}',
    '{"id":"words-003","name":"Elective set and an offering read in the camp\'s Elective words","protocol":["CORE-1.34","CORE-1.36"],"ask":{"call":"campWords","words":[{"term":"Elective","singular":"Chug","plural":"Chugim"},{"term":"Group","singular":"Bunk","plural":"Bunks"}],"terms":["Elective","ElectiveSet","Offering"],"all":true},"reply":{"answer":{"all":[{"isCustom":false,"modelPlural":"Schedulers","modelSingular":"Scheduler","plural":"Schedulers","singular":"Scheduler","term":"Scheduler"},{"isCustom":false,"modelPlural":"Campers","modelSingular":"Camper","plural":"Campers","singular":"Camper","term":"Camper"},{"isCustom":false,"modelPlural":"Seasons","modelSingular":"Season","plural":"Seasons","singular":"Season","term":"Season"},{"isCustom":false,"modelPlural":"Weeks","modelSingular":"Week","plural":"Weeks","singular":"Week","term":"Week"},{"isCustom":false,"modelPlural":"Week exceptions","modelSingular":"Week exception","plural":"Week exceptions","singular":"Week exception","term":"WeekException"},{"isCustom":false,"modelPlural":"Rainy days","modelSingular":"Rainy day","plural":"Rainy days","singular":"Rainy day","term":"RainyDay"},{"isCustom":false,"modelPlural":"Rain plans","modelSingular":"Rain plan","plural":"Rain plans","singular":"Rain plan","term":"RainPlan"},{"isCustom":false,"modelPlural":"Programs","modelSingular":"Program","plural":"Programs","singular":"Program","term":"Program"},{"isCustom":false,"modelPlural":"Divisions","modelSingular":"Division","plural":"Divisions","singular":"Division","term":"Division"},{"isCustom":true,"modelPlural":"Groups","modelSingular":"Group","plural":"Bunks","singular":"Bunk","term":"Group"},{"isCustom":false,"modelPlural":"Availability","modelSingular":"Availability","plural":"Availability","singular":"Availability","term":"Availability"},{"isCustom":false,"modelPlural":"Time blocks","modelSingular":"Time block","plural":"Time blocks","singular":"Time block","term":"TimeBlock"},{"isCustom":false,"modelPlural":"Draft schedules","modelSingular":"Draft schedule","plural":"Draft schedules","singular":"Draft schedule","term":"DraftSchedule"},{"isCustom":false,"modelPlural":"Versions","modelSingular":"Version","plural":"Versions","singular":"Version","term":"Version"},{"isCustom":false,"modelPlural":"Published schedules","modelSingular":"Published schedule","plural":"Published schedules","singular":"Published schedule","term":"PublishedSchedule"},{"isCustom":false,"modelPlural":"Activities","modelSingular":"Activity","plural":"Activities","singular":"Activity","term":"Activity"},{"isCustom":false,"modelPlural":"Locations","modelSingular":"Location","plural":"Locations","singular":"Location","term":"Location"},{"isCustom":false,"modelPlural":"Location types","modelSingular":"Location type","plural":"Location types","singular":"Location type","term":"LocationType"},{"isCustom":false,"modelPlural":"Staff members","modelSingular":"Staff member","plural":"Staff members","singular":"Staff member","term":"StaffMember"},{"isCustom":false,"modelPlural":"Placements","modelSingular":"Placement","plural":"Placements","singular":"Placement","term":"Placement"},{"isCustom":false,"modelPlural":"Lengths","modelSingular":"Length","plural":"Lengths","singular":"Length","term":"Length"},{"isCustom":false,"modelPlural":"Times per week","modelSingular":"Times per week","plural":"Times per week","singular":"Times per week","term":"TimesPerWeek"},{"isCustom":false,"modelPlural":"Locks","modelSingular":"Lock","plural":"Locks","singular":"Lock","term":"Lock"},{"isCustom":true,"modelPlural":"Electives","modelSingular":"Elective","plural":"Chugim","singular":"Chug","term":"Elective"},{"isCustom":false,"modelPlural":"Elective sets","modelSingular":"Elective set","plural":"Chugim","singular":"Chug","term":"ElectiveSet"},{"isCustom":false,"modelPlural":"Offerings","modelSingular":"Offering","plural":"Offerings","singular":"Offering","term":"Offering"},{"isCustom":false,"modelPlural":"Preferences","modelSingular":"Preference","plural":"Preferences","singular":"Preference","term":"Preference"},{"isCustom":false,"modelPlural":"Linked choices","modelSingular":"Linked choice","plural":"Linked choices","singular":"Linked choice","term":"LinkedChoice"},{"isCustom":false,"modelPlural":"Assignments","modelSingular":"Assignment","plural":"Assignments","singular":"Assignment","term":"Assignment"},{"isCustom":false,"modelPlural":"Fixed activities","modelSingular":"Fixed activity","plural":"Fixed activities","singular":"Fixed activity","term":"FixedActivity"},{"isCustom":false,"modelPlural":"Recurring activities","modelSingular":"Recurring activity","plural":"Recurring activities","singular":"Recurring activity","term":"RecurringActivity"},{"isCustom":false,"modelPlural":"Special events","modelSingular":"Special event","plural":"Special events","singular":"Special event","term":"SpecialEvent"},{"isCustom":false,"modelPlural":"Stations","modelSingular":"Station","plural":"Stations","singular":"Station","term":"Station"},{"isCustom":false,"modelPlural":"Teams","modelSingular":"Team","plural":"Teams","singular":"Team","term":"Team"},{"isCustom":false,"modelPlural":"Special days","modelSingular":"Special day","plural":"Special days","singular":"Special day","term":"SpecialDay"},{"isCustom":false,"modelPlural":"Trips","modelSingular":"Trip","plural":"Trips","singular":"Trip","term":"Trip"},{"isCustom":false,"modelPlural":"Groups that fit","modelSingular":"Groups that fit","plural":"Bunks that fit","singular":"Bunks that fit","term":"GroupsThatFit"},{"isCustom":false,"modelPlural":"Groups at once","modelSingular":"Groups at once","plural":"Bunks at once","singular":"Bunks at once","term":"GroupsAtOnce"},{"isCustom":false,"modelPlural":"Seats","modelSingular":"Seat","plural":"Seats","singular":"Seat","term":"Seats"},{"isCustom":false,"modelPlural":"Minimum to run","modelSingular":"Minimum to run","plural":"Minimum to run","singular":"Minimum to run","term":"MinimumToRun"},{"isCustom":false,"modelPlural":"Conflicts","modelSingular":"Conflict","plural":"Conflicts","singular":"Conflict","term":"Conflict"},{"isCustom":false,"modelPlural":"Shortfalls","modelSingular":"Shortfall","plural":"Shortfalls","singular":"Shortfall","term":"Shortfall"}],"electiveSeatsTitle":"Chug seats","said":[{"follows":false,"plural":"Chugim","pluralInSentence":"Chugim","singular":"Chug","singularInSentence":"Chug","term":"Elective","withArticle":"a Chug"},{"follows":true,"plural":"Chugim","pluralInSentence":"Chugim","singular":"Chug","singularInSentence":"Chug","term":"ElectiveSet","withArticle":"a Chug"},{"follows":false,"plural":"Chugim","pluralInSentence":"Chugim","singular":"Chug","singularInSentence":"Chug","term":"Offering","withArticle":"a Chug"}]}}}',
    '{"id":"words-004","name":"Articles by sound and the Elective seats screen\'s name in the camp\'s words","protocol":["CORE-1.35"],"ask":{"call":"campWords","words":[{"term":"Division","singular":"Edah","plural":"Edot"},{"term":"Seats","singular":"Spot","plural":"Spots"},{"term":"Week","singular":"Unit","plural":"Units"}],"terms":["Division","TimeBlock","Seats","Week","Activity"]},"reply":{"answer":{"electiveSeatsTitle":"Elective spots","said":[{"follows":false,"plural":"Edot","pluralInSentence":"Edot","singular":"Edah","singularInSentence":"Edah","term":"Division","withArticle":"an Edah"},{"follows":false,"plural":"Time blocks","pluralInSentence":"time blocks","singular":"Time block","singularInSentence":"time block","term":"TimeBlock","withArticle":"a time block"},{"follows":false,"plural":"Spots","pluralInSentence":"Spots","singular":"Spot","singularInSentence":"Spot","term":"Seats","withArticle":"a Spot"},{"follows":false,"plural":"Units","pluralInSentence":"Units","singular":"Unit","singularInSentence":"Unit","term":"Week","withArticle":"a Unit"},{"follows":false,"plural":"Activities","pluralInSentence":"activities","singular":"Activity","singularInSentence":"activity","term":"Activity","withArticle":"an activity"}]}}}',
    '{"id":"words-005","name":"A word the camp set itself no longer follows","protocol":["CORE-1.34"],"ask":{"call":"campWords","words":[{"term":"Group","singular":"Bunk","plural":"Bunks"},{"term":"GroupsAtOnce","singular":"Cabins together","plural":"Cabins together"},{"term":"ElectiveSet","singular":"Chug block","plural":"Chug blocks"}],"terms":["GroupsAtOnce","GroupsThatFit","ElectiveSet"]},"reply":{"answer":{"electiveSeatsTitle":"Elective seats","said":[{"follows":false,"plural":"Cabins together","pluralInSentence":"Cabins together","singular":"Cabins together","singularInSentence":"Cabins together","term":"GroupsAtOnce","withArticle":"a Cabins together"},{"follows":true,"plural":"Bunks that fit","pluralInSentence":"Bunks that fit","singular":"Bunks that fit","singularInSentence":"Bunks that fit","term":"GroupsThatFit","withArticle":"a Bunks that fit"},{"follows":false,"plural":"Chug blocks","pluralInSentence":"Chug blocks","singular":"Chug block","singularInSentence":"Chug block","term":"ElectiveSet","withArticle":"a Chug block"}]}}}',
    '{"id":"words-006","name":"English plurals and articles of any word (SKY gives SKYs: a capital Y takes a plain s, CORE-1.35, 2026-12-27)","protocol":["CORE-1.35"],"ask":{"call":"englishWords","english":["Activity","Day","Toy","Lunch","Class","Box","Quiz","Bush","Seat","hour","Unit","Umbrella","Yom","Edah","honor","heir","European","ewe","one","once","use","utility","urea","Ice","SKY",""]},"reply":{"answer":[{"plural":"Activities","withArticle":"an Activity","word":"Activity"},{"plural":"Days","withArticle":"a Day","word":"Day"},{"plural":"Toys","withArticle":"a Toy","word":"Toy"},{"plural":"Lunches","withArticle":"a Lunch","word":"Lunch"},{"plural":"Classes","withArticle":"a Class","word":"Class"},{"plural":"Boxes","withArticle":"a Box","word":"Box"},{"plural":"Quizes","withArticle":"a Quiz","word":"Quiz"},{"plural":"Bushes","withArticle":"a Bush","word":"Bush"},{"plural":"Seats","withArticle":"a Seat","word":"Seat"},{"plural":"hours","withArticle":"an hour","word":"hour"},{"plural":"Units","withArticle":"a Unit","word":"Unit"},{"plural":"Umbrellas","withArticle":"an Umbrella","word":"Umbrella"},{"plural":"Yoms","withArticle":"a Yom","word":"Yom"},{"plural":"Edahs","withArticle":"an Edah","word":"Edah"},{"plural":"honors","withArticle":"an honor","word":"honor"},{"plural":"heirs","withArticle":"an heir","word":"heir"},{"plural":"Europeans","withArticle":"a European","word":"European"},{"plural":"ewes","withArticle":"a ewe","word":"ewe"},{"plural":"ones","withArticle":"a one","word":"one"},{"plural":"onces","withArticle":"a once","word":"once"},{"plural":"uses","withArticle":"a use","word":"use"},{"plural":"utilities","withArticle":"a utility","word":"utility"},{"plural":"ureas","withArticle":"a urea","word":"urea"},{"plural":"Ices","withArticle":"an Ice","word":"Ice"},{"plural":"SKYs","withArticle":"a SKY","word":"SKY"},{"plural":"s","withArticle":"a ","word":""}]}}',
    '{"id":"words-007","name":"A line break in a word stops Apex\'s patterns: no \\"an\\", and \\"es\\" only by the last letter","protocol":["CORE-1.35"],"ask":{"call":"englishWords","english":["a\\nbox","Edah\\nx","sk\\ny","Ice\\r"]},"reply":{"answer":[{"plural":"a\\nboxs","withArticle":"a a\\nbox","word":"a\\nbox"},{"plural":"Edah\\nxs","withArticle":"a Edah\\nx","word":"Edah\\nx"},{"plural":"sk\\nies","withArticle":"a sk\\ny","word":"sk\\ny"},{"plural":"Ice\\rs","withArticle":"a Ice\\r","word":"Ice\\r"}]}}',
    '{"id":"words-008","name":"A term asked in other capitals: an offering, and the words that follow, are found capitals aside","protocol":["CORE-1.34","CORE-1.36"],"ask":{"call":"campWords","words":[{"term":"Elective","singular":"Chug","plural":"Chugim"},{"term":"Group","singular":"Bunk","plural":"Bunks"}],"terms":["offering","OFFERING","electiveset","groupsthatfit","GroupsAtONCE"]},"reply":{"answer":{"electiveSeatsTitle":"Chug seats","said":[{"follows":false,"plural":"Chugim","pluralInSentence":"Chugim","singular":"Chug","singularInSentence":"Chug","term":"offering","withArticle":"a Chug"},{"follows":false,"plural":"Chugim","pluralInSentence":"Chugim","singular":"Chug","singularInSentence":"Chug","term":"OFFERING","withArticle":"a Chug"},{"follows":true,"plural":"Chugim","pluralInSentence":"Chugim","singular":"Chug","singularInSentence":"Chug","term":"electiveset","withArticle":"a Chug"},{"follows":true,"plural":"Bunks that fit","pluralInSentence":"Bunks that fit","singular":"Bunks that fit","singularInSentence":"Bunks that fit","term":"groupsthatfit","withArticle":"a Bunks that fit"},{"follows":true,"plural":"Bunks at once","pluralInSentence":"Bunks at once","singular":"Bunks at once","singularInSentence":"Bunks at once","term":"GroupsAtONCE","withArticle":"a Bunks at once"}]}}}',
    '{"id":"words-009","name":"A word in capitals keeps them and takes a small ending, as CITs and BUNKs do; only a capital Y takes a plain s (after a vowel it already did: BAYs, KEYs), so SKY is SKYs, never SKYies or SKies (CORE-1.35, 2026-12-27)","protocol":["CORE-1.35"],"ask":{"call":"englishWords","english":["SKY","CY","SkY","BUNK","CIT","BUS","BOX","QUIZ","LUNCH","DISH","HERO","STAFF","KNIFE","EDAH","HOUR","UNIT","Sky","sky","BAY","KEY","PLAY DAY","מדורה"]},"reply":{"answer":[{"plural":"SKYs","withArticle":"a SKY","word":"SKY"},{"plural":"CYs","withArticle":"a CY","word":"CY"},{"plural":"SkYs","withArticle":"a SkY","word":"SkY"},{"plural":"BUNKs","withArticle":"a BUNK","word":"BUNK"},{"plural":"CITs","withArticle":"a CIT","word":"CIT"},{"plural":"BUSes","withArticle":"a BUS","word":"BUS"},{"plural":"BOXes","withArticle":"a BOX","word":"BOX"},{"plural":"QUIZes","withArticle":"a QUIZ","word":"QUIZ"},{"plural":"LUNCHes","withArticle":"a LUNCH","word":"LUNCH"},{"plural":"DISHes","withArticle":"a DISH","word":"DISH"},{"plural":"HEROs","withArticle":"a HERO","word":"HERO"},{"plural":"STAFFs","withArticle":"a STAFF","word":"STAFF"},{"plural":"KNIFEs","withArticle":"a KNIFE","word":"KNIFE"},{"plural":"EDAHs","withArticle":"an EDAH","word":"EDAH"},{"plural":"HOURs","withArticle":"an HOUR","word":"HOUR"},{"plural":"UNITs","withArticle":"a UNIT","word":"UNIT"},{"plural":"Skies","withArticle":"a Sky","word":"Sky"},{"plural":"skies","withArticle":"a sky","word":"sky"},{"plural":"BAYs","withArticle":"a BAY","word":"BAY"},{"plural":"KEYs","withArticle":"a KEY","word":"KEY"},{"plural":"PLAY DAYs","withArticle":"a PLAY DAY","word":"PLAY DAY"},{"plural":"מדורהs","withArticle":"a מדורה","word":"מדורה"}]}}'
  };
  // End of the cases.

  // Save cases per test method: each check reads the camp's words itself, four queries, so 20
  // stay well inside a test's 100. A save case past the last method's slice fails the first.
  private static final Integer SAVES_PER_TEST = 20;
  private static final Integer SAVE_TESTS = 2;

  // The camp each case asks of, by case id; the record of each word set, by its Id.
  private static Map<String, Id> campOf = new Map<String, Id>();
  private static Map<Id, CampLabel__c> wordOf = new Map<Id, CampLabel__c>();

  // CORE-1.34, CORE-1.35, CORE-1.36
  @IsTest
  static void wordsReadAsTheRulebookSays() {
    List<Map<String, Object>> cases = casesOf(
      new Set<String>{ 'campWords', 'englishWords' }
    );
    Assert.isFalse(cases.isEmpty(), 'no camp-words case');
    // The camps and their words are set up; what reads them gets its own limits.
    Test.startTest();
    Map<Id, CampLabels> words = CampLabels.forCamps(
      new Set<Id>(campOf.values())
    );
    for (Map<String, Object> testCase : cases) {
      Map<String, Object> ask = (Map<String, Object>) testCase.get('ask');
      Object answer;
      if (ask.get('call') == 'englishWords') {
        answer = english(RulebookCases.texts(ask.get('english')));
      } else {
        answer = said(words.get(campOf.get((String) testCase.get('id'))), ask);
      }
      RulebookCases.assertReply(
        testCase,
        new Map<String, Object>{ 'answer' => answer }
      );
    }
    Test.stopTest();
  }

  // CORE-1.37, CORE-6.26, CORE-6.27, CORE-6.28
  @IsTest
  static void savesCheckAsTheRulebookSaysFirstSlice() {
    Assert.isTrue(
      textsOf(new Set<String>{ 'campWordsSave' }).size() <=
      SAVES_PER_TEST * SAVE_TESTS,
      'more save cases than the save tests hold: add a test method'
    );
    Assert.isTrue(savesCheck(0) > 0, 'no camp-words save case');
  }

  @IsTest
  static void savesCheckAsTheRulebookSaysSecondSlice() {
    Assert.isTrue(savesCheck(1) >= 0, 'the second slice ran');
  }

  /**
   * Checks one slice of the save cases, after their camps are set up; gives how many it
   * checked.
   */
  private static Integer savesCheck(Integer slice) {
    List<String> texts = RulebookCases.slice(
      textsOf(new Set<String>{ 'campWordsSave' }),
      slice,
      SAVES_PER_TEST
    );
    List<Map<String, Object>> cases = withCamps(RulebookCases.read(texts));
    Test.startTest();
    for (Map<String, Object> testCase : cases) {
      Map<String, Object> reply = (Map<String, Object>) testCase.get('reply');
      Map<String, Object> failure = (Map<String, Object>) reply.get('failure');
      try {
        CampLabelSaves.Changes changes = CampLabelSaves.checked(
          campOf.get((String) testCase.get('id')),
          sent((Map<String, Object>) testCase.get('ask'))
        );
        RulebookCases.assertReply(
          testCase,
          new Map<String, Object>{ 'answer' => answerOf(changes) }
        );
      } catch (CampLabelSaves.ChangedException e) {
        Assert.areEqual(
          'changedSince',
          kindOf(failure),
          testCase.get('id') + ': ' + e.getMessage()
        );
        Assert.isTrue(
          ((String) testCase.get('says')).equals(e.getMessage()),
          testCase.get('id') + ': ' + e.getMessage()
        );
        List<String> standard = new List<String>();
        Map<String, Object> problem = (Map<String, Object>) failure.get(
          'problem'
        );
        for (Object word : (List<Object>) problem.get('words')) {
          standard.add(
            standardOf((String) ((Map<String, Object>) word).get('term'))
          );
        }
        Assert.isTrue(
          RulebookCases.same(standard, e.words),
          testCase.get('id') + ': ' + e.words
        );
      } catch (CampLabels.LabelException e) {
        Assert.areEqual(
          'refused',
          kindOf(failure),
          testCase.get('id') + ': ' + e.getMessage()
        );
        Assert.isTrue(
          ((String) testCase.get('says')).equals(e.getMessage()),
          testCase.get('id') + ': ' + e.getMessage()
        );
      }
    }
    Test.stopTest();
    return cases.size();
  }

  private static String kindOf(Map<String, Object> failure) {
    return failure == null ? 'none' : (String) failure.get('kind');
  }

  /**
   * The cases of these calls, each with a synthetic camp holding the case's words. Only those
   * cases are read: a case's text names its call.
   */
  private static List<Map<String, Object>> casesOf(Set<String> calls) {
    return withCamps(RulebookCases.read(textsOf(calls)));
  }

  /** The text of each case of these calls, unread. */
  private static List<String> textsOf(Set<String> calls) {
    return RulebookCases.ofCalls(CASES, calls);
  }

  /** A synthetic camp for each case, holding the case's words; gives the cases. */
  private static List<Map<String, Object>> withCamps(
    List<Map<String, Object>> picked
  ) {
    Map<String, Camp__c> camps = new Map<String, Camp__c>();
    for (Map<String, Object> testCase : picked) {
      camps.put(
        (String) testCase.get('id'),
        new Camp__c(
          Name = 'Camp ' + testCase.get('id'),
          TimeZone__c = 'America/New_York'
        )
      );
    }
    Database.insert(camps.values(), AccessLevel.SYSTEM_MODE);
    List<CampLabel__c> labels = new List<CampLabel__c>();
    for (Map<String, Object> testCase : picked) {
      String id = (String) testCase.get('id');
      campOf.put(id, camps.get(id).Id);
      Object words = ((Map<String, Object>) testCase.get('ask')).get('words');
      for (
        Object raw : words == null ? new List<Object>() : (List<Object>) words
      ) {
        Map<String, Object> word = (Map<String, Object>) raw;
        labels.add(
          new CampLabel__c(
            Camp__c = camps.get(id).Id,
            ModelTerm__c = (String) word.get('term'),
            Singular__c = (String) word.get('singular'),
            Plural__c = (String) word.get('plural')
          )
        );
      }
    }
    Database.insert(labels, AccessLevel.SYSTEM_MODE);
    for (CampLabel__c label : labels) {
      wordOf.put(label.Id, label);
    }
    return picked;
  }

  /** What each term asked reads as, as the door's campWords answers it. */
  private static Map<String, Object> said(
    CampLabels words,
    Map<String, Object> ask
  ) {
    List<Object> rows = new List<Object>();
    for (String term : RulebookCases.texts(ask.get('terms'))) {
      rows.add(
        new Map<String, Object>{
          'term' => term,
          'singular' => words.singular(term),
          'plural' => words.plural(term),
          'singularInSentence' => words.singularInSentence(term),
          'pluralInSentence' => words.pluralInSentence(term),
          'withArticle' => words.withArticle(term),
          'follows' => words.follows(term)
        }
      );
    }
    Map<String, Object> answer = new Map<String, Object>{
      'said' => rows,
      'electiveSeatsTitle' => words.electiveSeatsTitle()
    };
    if (ask.get('all') == true) {
      List<Object> all = new List<Object>();
      for (CampLabels.TermLabel row : words.all()) {
        all.add(
          new Map<String, Object>{
            'term' => row.term,
            'modelSingular' => row.modelSingular,
            'modelPlural' => row.modelPlural,
            'singular' => row.singular,
            'plural' => row.plural,
            'isCustom' => row.isCustom
          }
        );
      }
      answer.put('all', all);
    }
    return answer;
  }

  private static List<Object> english(List<String> words) {
    List<Object> rows = new List<Object>();
    for (String word : words) {
      rows.add(
        new Map<String, Object>{
          'word' => word,
          'plural' => CampWordRules.pluralOf(word),
          'withArticle' => CampWordRules.withArticle(word)
        }
      );
    }
    return rows;
  }

  /** The words sent, as a screen sends them. */
  private static List<CampLabels.TermLabel> sent(Map<String, Object> ask) {
    List<CampLabels.TermLabel> rows = new List<CampLabels.TermLabel>();
    for (Object raw : (List<Object>) ask.get('sent')) {
      Map<String, Object> word = (Map<String, Object>) raw;
      CampLabels.TermLabel row = new CampLabels.TermLabel();
      row.term = (String) word.get('term');
      row.singular = (String) word.get('singular');
      row.plural = (String) word.get('plural');
      row.seen = (String) word.get('seen');
      rows.add(row);
    }
    return rows;
  }

  /** What the save writes, as the door's campWordsSave answers it. */
  private static Map<String, Object> answerOf(CampLabelSaves.Changes changes) {
    List<Object> changed = new List<Object>();
    for (CampLabel__c label : changes.changed) {
      changed.add(wordRow(wordOf.get(label.Id).ModelTerm__c, label));
    }
    return new Map<String, Object>{
      'added' => wordRows(changes.added),
      'changed' => changed,
      'removed' => wordRows(changes.removed)
    };
  }

  private static List<Object> wordRows(List<CampLabel__c> labels) {
    List<Object> rows = new List<Object>();
    for (CampLabel__c label : labels) {
      rows.add(wordRow(label.ModelTerm__c, label));
    }
    return rows;
  }

  private static Map<String, Object> wordRow(String term, CampLabel__c label) {
    return new Map<String, Object>{
      'term' => term,
      'singular' => label.Singular__c,
      'plural' => label.Plural__c
    };
  }

  /** Shoresh's own word for a term ("Group"). */
  private static String standardOf(String term) {
    for (CampLabels.TermLabel row : CampLabels.modelTermsOnly().all()) {
      if (row.term.equals(term)) {
        return row.modelSingular;
      }
    }
    return null;
  }
}
