//! Protocol step 9's one wording step (`words.js`; GEN-9.3, GEN-9.6): a rule a placement bends,
//! or why a cell is Open, said in the camp's words, and the notes on setup and the floor. The
//! checks and the build keep problems as codes and ids; only this module makes their sentences
//! (`docs/conversion/core-shape.md`, section 3).

use crate::js::{text, truthy};
use crate::terms::{Terms, article, listed};
use crate::week_floor::Reason;
use crate::week_rules::{OpenWhy, Rule};
use serde_json::{Value, json};

/// What a sentence names: each only where its rule uses it. A name that is empty counts as
/// not there, as in JavaScript.
#[derive(Debug, Default, Clone)]
pub struct Named {
    /// The group the cell or placement belongs to (or, for `minCost` and `trade`, the group
    /// left short or the group the cell was left Open for).
    pub group: String,
    /// For `minCost` and `trade`: the activity.
    pub activity: String,
    /// The place, when it has one with a size set.
    pub place: String,
    /// The activity's limit of groups at once.
    pub groups_at_once: f64,
    /// What other programs are doing at the place then, by name.
    pub in_use_by: Vec<String>,
    /// Another program's groups count toward the limit of groups at once.
    pub other_program: bool,
}

/// GEN-9.3: the reason for one rule a placement bends, or what else marks it, in camp words.
/// Manual Build says its dots in the same words.
pub fn reason_for(rule: Rule, n: &Named, t: &Terms) -> String {
    match rule {
        Rule::WeeklyMax => "Over its weekly limit".into(),
        Rule::OnceADay => "Twice in a day".into(),
        Rule::Eligibility => format!("Not set up for {}", n.group),
        Rule::GroupsAtOnce => format!(
            "Over its limit of {} {} at once{}",
            crate::canonical::js_number(n.groups_at_once),
            if n.groups_at_once == 1.0 {
                t.s_in("Group")
            } else {
                t.p_in("Group")
            },
            if n.other_program {
                format!(", with another {}", t.s_in("Program"))
            } else {
                String::new()
            }
        ),
        Rule::SameDivision => {
            if n.place.is_empty() {
                format!("With another {} at the same time", t.s_in("Division"))
            } else {
                format!("Shares {} with another {}", n.place, t.s_in("Division"))
            }
        }
        Rule::PlaceCapacity => format!(
            "More {} at {} than fit{}",
            t.p_in("Group"),
            n.place,
            if n.in_use_by.is_empty() {
                String::new()
            } else {
                format!(", in use by {}", listed(&n.in_use_by))
            }
        ),
        Rule::Busy => open_reason(OpenWhy::Overlap, n, t),
        Rule::OffTime => open_reason(OpenWhy::OffTime, n, t),
    }
}

/// GEN-9.6: why a cell is Open, in camp words.
pub fn open_reason(why: OpenWhy, n: &Named, t: &Terms) -> String {
    let named = !n.group.is_empty() && !n.activity.is_empty();
    match why {
        OpenWhy::Overlap => "Already busy then".into(),
        OpenWhy::Length => format!("No {} fits here", t.s_in("Activity")),
        OpenWhy::OffTime if n.group.is_empty() => "Not running then".into(),
        OpenWhy::OffTime => format!("No {} for {} runs then", t.s_in("Activity"), n.group),
        OpenWhy::Full => format!("Everything for {} is taken then", n.group),
        OpenWhy::NoneFor => format!(
            "No {} this {} is set up for {}",
            t.s_in("Activity"),
            t.s_in("Week"),
            n.group
        ),
        OpenWhy::Searched => "Everything that fits this day is already placed".into(),
        OpenWhy::MinCost if named => {
            format!("Filling it would leave {} short of {}", n.group, n.activity)
        }
        OpenWhy::MinCost => format!(
            "Filling it would leave {} short of a weekly minimum",
            article(&t.s_in("Group"))
        ),
        OpenWhy::Budget => "Shoresh couldn't finish checking every way to fill this".into(),
        OpenWhy::Trade if named => format!("Open, so {} gets {}", n.group, n.activity),
        OpenWhy::Trade => format!(
            "Open, so {} gets a weekly minimum",
            article(&t.s_in("Group"))
        ),
    }
}

/// GEN-1.5, GEN-1.6: a setting left blank that the build took as 1. field: "atOnce" or "fit".
pub fn blank_setup_note(field: &str, name: &str, t: &Terms) -> String {
    let label = t.s(if field == "fit" {
        "GroupsThatFit"
    } else {
        "GroupsAtOnce"
    });
    format!("{name}: {label} is blank, so it counts as 1")
}

/// GEN-8.23: what the floor has to say.
pub struct FloorNote {
    /// What the floor has to say.
    pub reason: Reason,
    /// The imported week's name, null when it has none.
    pub name: Value,
    /// This week's cells filled.
    pub built: Option<Value>,
    /// The imported week's.
    pub imported: Option<Value>,
}

impl FloorNote {
    /// The floor's note, from what a build answers of its floor with the reason as its code; none
    /// when it has nothing to say.
    pub fn read(floor: &Value) -> Option<Self> {
        let of = |name: &str| floor.get(name).filter(|v| truthy(Some(v))).cloned();
        Some(Self {
            reason: Reason::read(&of("reason")?),
            name: of("importedName").unwrap_or_default(),
            built: floor.get("built").cloned(),
            imported: floor.get("imported").cloned(),
        })
    }

    /// The note as a week's notes keep it. A count not given is left out, as JSON.stringify leaves
    /// out undefined.
    pub fn json(&self) -> Value {
        let mut out = json!({ "kind": self.reason.code(), "name": self.name });
        for (name, count) in [("built", &self.built), ("imported", &self.imported)] {
            if let (Some(out), Some(count)) = (out.as_object_mut(), count) {
                out.insert(name.into(), count.clone());
            }
        }
        out
    }
}

/// GEN-8.23: what the floor found, in camp words. A count is written as JavaScript writes it in
/// text (a missing one "undefined").
pub fn floor_note(floor: &FloorNote, t: &Terms) -> String {
    let week = t.s_in("Week");
    let called = if floor.name.is_null() {
        String::new()
    } else {
        format!(" (\"{}\")", text(Some(&floor.name)))
    };
    if floor.reason == Reason::Frame {
        return format!(
            "The imported {week}{called} no longer matches this {week}'s days, {} or {}, so it wasn't compared.",
            t.p_in("TimeBlock"),
            t.p_in("Group")
        );
    }
    let built = floor.built.as_ref();
    format!(
        "This {week} has {} {} filled; the imported {week}{called} has {}.",
        text(built),
        if built.and_then(Value::as_f64) == Some(1.0) {
            "cell"
        } else {
            "cells"
        },
        text(floor.imported.as_ref())
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    /// GEN-9.3: the reasons, in camp words.
    #[test]
    fn gen_9_3_reasons_in_camp_words() {
        let t = Terms::default();
        let n = Named {
            groups_at_once: 1.0,
            other_program: true,
            ..Named::default()
        };
        assert_eq!(
            reason_for(Rule::GroupsAtOnce, &n, &t),
            "Over its limit of 1 group at once, with another program"
        );
        assert_eq!(
            open_reason(OpenWhy::Trade, &Named::default(), &t),
            "Open, so a group gets a weekly minimum"
        );
        let nobody = |why| open_reason(why, &Named::default(), &t);
        assert_eq!(
            nobody(OpenWhy::Searched),
            "Everything that fits this day is already placed"
        );
        assert_eq!(
            nobody(OpenWhy::MinCost),
            "Filling it would leave a group short of a weekly minimum"
        );
        assert_eq!(
            floor_note(
                &FloorNote {
                    reason: Reason::Emptier,
                    name: "Week 1".into(),
                    built: Some(1.into()),
                    imported: Some(3.into()),
                },
                &t
            ),
            "This week has 1 cell filled; the imported week (\"Week 1\") has 3."
        );
    }

    /// GEN-8.23: the floor's note by its code; none when the floor has nothing to say.
    #[test]
    fn gen_8_23_the_floors_note_by_its_code() {
        let note = |reason: Value| FloorNote::read(&json!({ "reason": reason, "built": 1 }));
        assert_eq!(note(json!("frame")).unwrap().reason, Reason::Frame);
        assert_eq!(note(json!("emptier")).unwrap().reason, Reason::Emptier);
        assert!(note(Value::Null).is_none());
    }
}
