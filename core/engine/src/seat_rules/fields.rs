//! The edge: reading a request's fields the way the part sends them, once, before any rule runs.
//! Every by-name read of the seat rules is here or in a call's own `read` function. A field that
//! can't be read refuses the request naming the field (`requestMissing`); the planner raises those
//! refusals in the old order (convention point 3).

use serde_json::Value;

use crate::failure::{Failure, Problem};

/// The request couldn't be read: `field` is missing or of the wrong kind.
pub(crate) fn missing(field: &'static str) -> Failure {
    Failure::Refused {
        problem: Problem {
            field: Some(field),
            ..Problem::of("requestMissing")
        },
    }
}

/// Text, borrowed, or None for null or left out; anything else refuses the request.
pub(crate) fn opt_str<'a>(
    v: Option<&'a Value>,
    field: &'static str,
) -> Result<Option<&'a str>, Failure> {
    match v {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s)),
        Some(_) => Err(missing(field)),
    }
}

/// Text that must be there.
pub(crate) fn str_of<'a>(v: Option<&'a Value>, field: &'static str) -> Result<&'a str, Failure> {
    opt_str(v, field)?.ok_or_else(|| missing(field))
}

/// [`opt_str`], owned (for `seat_saves`).
pub(crate) fn opt_text(v: Option<&Value>, field: &'static str) -> Result<Option<String>, Failure> {
    Ok(opt_str(v, field)?.map(str::to_owned))
}

/// [`str_of`], owned (for `seat_saves`).
pub(crate) fn text(v: Option<&Value>, field: &'static str) -> Result<String, Failure> {
    str_of(v, field).map(str::to_owned)
}

/// A whole number (the fields hold no decimals), or None for null or left out.
pub(crate) fn opt_int(v: Option<&Value>, field: &'static str) -> Result<Option<i64>, Failure> {
    match v {
        None | Some(Value::Null) => Ok(None),
        Some(n) => n.as_i64().map(Some).ok_or_else(|| missing(field)),
    }
}

/// Ticked only when true (Apex `== true`); null or left out is not.
pub(crate) fn ticked(v: Option<&Value>, field: &'static str) -> Result<bool, Failure> {
    match v {
        None | Some(Value::Null) => Ok(false),
        Some(Value::Bool(b)) => Ok(*b),
        Some(_) => Err(missing(field)),
    }
}

/// The request's list `field`, which must be there.
pub(crate) fn list<'a>(request: &'a Value, field: &'static str) -> Result<&'a Vec<Value>, Failure> {
    request
        .get(field)
        .and_then(Value::as_array)
        .ok_or_else(|| missing(field))
}

/// A list that may be left out or null (none).
pub(crate) fn rows<'a>(v: Option<&'a Value>, field: &'static str) -> Result<&'a [Value], Failure> {
    match v {
        None | Some(Value::Null) => Ok(&[]),
        Some(Value::Array(a)) => Ok(a),
        Some(_) => Err(missing(field)),
    }
}

/// Ids as a part sends them, a list that may be left out; a null id kept (Apex lists hold it).
pub(crate) fn ids<'a>(
    v: Option<&'a Value>,
    field: &'static str,
) -> Result<Vec<Option<&'a str>>, Failure> {
    rows(v, field)?
        .iter()
        .map(|id| opt_str(Some(id), field))
        .collect()
}

/// A day as Apex writes a date, "2027-07-06".
pub(crate) fn day_str<'a>(v: Option<&'a Value>, field: &'static str) -> Result<&'a str, Failure> {
    let day = str_of(v, field)?;
    let shaped = day.len() == 10
        && day.bytes().enumerate().all(|(i, c)| {
            if i == 4 || i == 7 {
                c == b'-'
            } else {
                c.is_ascii_digit()
            }
        });
    if shaped { Ok(day) } else { Err(missing(field)) }
}

/// [`day_str`], owned (for `seat_saves`).
pub(crate) fn day_of(v: Option<&Value>, field: &'static str) -> Result<String, Failure> {
    day_str(v, field).map(str::to_owned)
}

/// How Apex writes a missing value in a key.
pub(crate) fn or_null(v: Option<&str>) -> &str {
    v.unwrap_or("null")
}

/// "2027-07-06|<block>": a place in the week (`ElectiveTimes.slotOf`).
pub(crate) fn slot_of(day: &str, block: Option<&str>) -> String {
    format!("{day}|{}", or_null(block))
}
