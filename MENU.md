# Where a camp can keep its Shoresh records

Shoresh is one program with a part for each place a camp can keep its records. Pick a place;
whoever installs it there (the camp, or someone the camp asks) uses that place's install skill.

**Keeping a camp's own copy fitted to that camp is the camp's job, not Greg's.** This menu says
what each place offers; it is not a promise to change Shoresh for one camp.

| Place                                                   | Can a camp run its summer there? | Status                                             |
| ------------------------------------------------------- | -------------------------------- | -------------------------------------------------- |
| **Salesforce** (the camp's own Salesforce)              | **Full**                         | Built                                              |
| **Cloudflare** (the camp's own free Cloudflare account) | **Part**                         | Install steps written; never run on a real account |

## Salesforce: Full, Built

Everything in Shoresh today runs here: setup, building and publishing weeks, electives and
seats, special days, imports, learned answers and camp words.

| Extra                                                                                 | Status |
| ------------------------------------------------------------------------------------- | ------ |
| AI connector (an AI works the camp's schedule as the person, 102 tools)               | Built  |
| Outside systems send campers, groups, staff and choices in (`Send_*` permission sets) | Built  |
| Outside systems read published weeks and final seats (`Read_*` permission sets)       | Built  |
| Flow actions for the same outside capabilities                                        | Built  |

## Cloudflare: Part, not yet tried on a real account

Planned for step 6 of the conversion. Sign-in is Cloudflare Access, with the camp choosing who
may sign in; records are kept in a Durable Object; a camp file can be saved and opened.

**Where it stands:** the app, behind sign-in with the camp's records kept in its Durable Object, is
built and tested on a developer's computer only (`cloudflare/README.md`). The install skill
(`skills/install-cloudflare`) lets a camp's own AI install, check, update, take back and delete the
camp's own copy, with the person saying yes. Its scripts are tested against stand-ins; **it has never
been run on a real account**, so until a rehearsal has, it is for made-up camps only. The copy is the
camp's own: Shoresh pushes no updates and sends no notices. It stays **Part** until the protocol says
it is Full.

| Extra                                      | Status                                        |
| ------------------------------------------ | --------------------------------------------- |
| AI connector reaching Cloudflare           | Not built yet                                 |
| Saving a camp file                         | Built                                         |
| Opening a camp file                        | Built                                         |
| Outside systems sending or reading records | Not built yet, and not in the conversion plan |

Sources: the wiki page "one core, a part for each place" (`projects/`, core-and-parts plan) ("The shape", step 6);
conversion map `apex.md:129-131`, `screens-connector.md:66`. Details: `docs/conversion/`.
