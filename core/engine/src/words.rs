//! Protocol step 9's one wording step (`words.js`; GEN-9.3, GEN-9.6): a rule a placement bends,
//! or why a cell is Open, said in the camp's words, and the notes on setup and the floor. The
//! checks and the build keep problems as codes and ids; only this module makes their sentences
//! (`docs/conversion/core-shape.md`, section 3).

use crate::js::text;
use crate::terms::{Terms, article, listed};
use crate::week_rules::{rule, why};
use serde_json::Value;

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

/// GEN-9.3: the reason for one rule a placement bends, or why a cell is Open, in camp words.
/// Manual Build says its dots in the same words.
pub fn reason_for(code: &str, n: &Named, t: &Terms) -> String {
    match code {
        rule::WEEKLY_MAX => "Over its weekly limit".into(),
        rule::ONCE_A_DAY => "Twice in a day".into(),
        rule::ELIGIBILITY => format!("Not set up for {}", n.group),
        rule::GROUPS_AT_ONCE => format!(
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
        rule::SAME_DIVISION => {
            if n.place.is_empty() {
                format!("With another {} at the same time", t.s_in("Division"))
            } else {
                format!("Shares {} with another {}", n.place, t.s_in("Division"))
            }
        }
        rule::PLACE_CAPACITY => format!(
            "More {} at {} than fit{}",
            t.p_in("Group"),
            n.place,
            if n.in_use_by.is_empty() {
                String::new()
            } else {
                format!(", in use by {}", listed(&n.in_use_by))
            }
        ),
        why::NO_FIT => format!("No {} fits here", t.s_in("Activity")),
        why::BUSY => "Already busy then".into(),
        why::FULL => format!("Everything for {} is taken then", n.group),
        why::SEARCHED => "Everything that fits this day is already placed".into(),
        why::MIN_COST => {
            if n.group.is_empty() || n.activity.is_empty() {
                format!(
                    "Filling it would leave {} short of a weekly minimum",
                    article(&t.s_in("Group"))
                )
            } else {
                format!("Filling it would leave {} short of {}", n.group, n.activity)
            }
        }
        why::TRADE => {
            if n.group.is_empty() || n.activity.is_empty() {
                format!(
                    "Open, so {} gets a weekly minimum",
                    article(&t.s_in("Group"))
                )
            } else {
                format!("Open, so {} gets {}", n.group, n.activity)
            }
        }
        why::BUDGET => "Shoresh couldn't finish checking every way to fill this".into(),
        why::NONE_FOR => format!(
            "No {} this {} is set up for {}",
            t.s_in("Activity"),
            t.s_in("Week"),
            n.group
        ),
        why::OFF_TIME => {
            if n.group.is_empty() {
                "Not running then".into()
            } else {
                format!("No {} for {} runs then", t.s_in("Activity"), n.group)
            }
        }
        _ => String::new(),
    }
}

/// Why a cell is Open (the build's code) -> the words that say so (`notes.js` OPEN_WHY); none
/// for a code it doesn't know.
pub fn open_why(code: &str) -> Option<&'static str> {
    Some(match code {
        why::OVERLAP => why::BUSY,
        why::LENGTH => why::NO_FIT,
        why::FULL => why::FULL,
        why::NONE_FOR => why::NONE_FOR,
        why::SEARCHED => why::SEARCHED,
        why::MIN_COST => why::MIN_COST,
        why::BUDGET => why::BUDGET,
        why::TRADE => why::TRADE,
        why::OFF_TIME => why::OFF_TIME,
        _ => return None,
    })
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

/// GEN-8.23: what the floor found. kind "frame": the imported week no longer matches this one;
/// otherwise this week is still emptier than the imported week (built and imported filled).
/// built and imported are written as JavaScript writes them in text (a missing one "undefined").
pub fn floor_note(
    kind: &str,
    name: &str,
    built: Option<&Value>,
    imported: Option<&Value>,
    t: &Terms,
) -> String {
    let week = t.s_in("Week");
    let called = if name.is_empty() {
        String::new()
    } else {
        format!(" (\"{name}\")")
    };
    if kind == "frame" {
        return format!(
            "The imported {week}{called} no longer matches this {week}'s days, {} or {}, so it wasn't compared.",
            t.p_in("TimeBlock"),
            t.p_in("Group")
        );
    }
    format!(
        "This {week} has {} {} filled; the imported {week}{called} has {}.",
        text(built),
        if built.and_then(Value::as_f64) == Some(1.0) {
            "cell"
        } else {
            "cells"
        },
        text(imported)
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
            reason_for(rule::GROUPS_AT_ONCE, &n, &t),
            "Over its limit of 1 group at once, with another program"
        );
        assert_eq!(
            reason_for(why::TRADE, &Named::default(), &t),
            "Open, so a group gets a weekly minimum"
        );
        assert_eq!(
            floor_note("emptier", "Week 1", Some(&1.into()), Some(&3.into()), &t),
            "This week has 1 cell filled; the imported week (\"Week 1\") has 3."
        );
    }
}
