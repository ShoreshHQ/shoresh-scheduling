//! Text as the screens' JavaScript writes it: `trim` and `\s` are JavaScript's white space, text
//! compares by UTF-16 code unit, and a part a key leaves out reads "undefined".

use std::cmp::Ordering;

use crate::canonical::js_number;
use crate::js::{compare_text, js_space};

/// JavaScript's `trim()`.
pub(super) fn trim(s: &str) -> &str {
    s.trim_matches(js_space)
}

/// `capital`: the first letter a capital.
pub(super) fn capital(s: &str) -> String {
    let mut it = s.chars();
    match it.next() {
        // `charAt(0)` is half of a character above U+FFFF, which no case changes.
        Some(first) if u32::from(first) > 0xFFFF => s.to_string(),
        Some(first) => format!("{}{}", first.to_uppercase(), it.as_str()),
        None => String::new(),
    }
}

/// A part of a key, or "undefined" where JavaScript writes a missing one into text.
pub(super) fn said(part: Option<&str>) -> String {
    part.map_or_else(|| "undefined".into(), str::to_string)
}

/// A name in curly quotes.
pub(super) fn quoted(name: Option<&str>) -> String {
    format!("\u{201c}{}\u{201d}", said(name))
}

/// `withProgram`: "Swim (Juniors)", or the name alone.
pub(super) fn with_program(name: Option<&str>, program: Option<&str>) -> Option<String> {
    match program {
        Some(p) if !p.is_empty() => Some(format!("{} ({p})", said(name))),
        _ => name.map(str::to_string),
    }
}

/// `loose`: a name with capitals and spacing aside.
pub(super) fn loose(name: &str) -> String {
    let mut out = String::new();
    let mut space = false;
    for c in trim(name).chars() {
        if js_space(c) {
            space = true;
        } else {
            if space {
                out.push(' ');
                space = false;
            }
            out.push(c);
        }
    }
    out.to_lowercase()
}

/// `compareNames`: capitals aside first, then by character code.
pub(super) fn compare_names(a: &str, b: &str) -> Ordering {
    compare_text(&a.to_lowercase(), &b.to_lowercase()).then_with(|| compare_text(a, b))
}

/// `clockText`: minutes after midnight as "9:00 AM".
pub(super) fn clock_text(minutes: f64) -> String {
    let hours = (minutes / 60.0).floor();
    let twelve = hours % 12.0;
    let shown = if twelve == 0.0 { 12.0 } else { twelve };
    let m = js_number(minutes % 60.0);
    let pad = if m.encode_utf16().count() < 2 {
        format!("0{m}")
    } else {
        m
    };
    format!(
        "{}:{pad} {}",
        js_number(shown),
        if hours < 12.0 { "AM" } else { "PM" }
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clock() {
        assert_eq!(clock_text(540.0), "9:00 AM");
        assert_eq!(clock_text(765.0), "12:45 PM");
        assert_eq!(clock_text(0.0), "12:00 AM");
    }

    #[test]
    fn loose_and_capital() {
        assert_eq!(loose("  Big\t Field "), "big field");
        assert_eq!(capital("a fixed"), "A fixed");
        assert_eq!(capital(""), "");
    }
}
