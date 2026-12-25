//! The WebAssembly door: plain `wasm32-unknown-unknown` exports, no JavaScript glue, so a
//! Salesforce static resource and a Cloudflare Worker load the same file with
//! `WebAssembly.instantiate(bytes, {})` (it imports nothing). Text crosses as UTF-8 bytes in
//! the module's own memory:
//!
//! 1. `input(len)` makes room for a request of `len` bytes and gives where to write it;
//! 2. the caller writes the request's JSON there and calls `answer(len)`, which gives the
//!    answer's length;
//! 3. `output()` gives where the answer's bytes are.
//!
//! Built with the `live` feature, for a browser's background worker, it imports two functions from
//! `screen` and a Generate tells them how it is going (`progress.rs`, `Listener`): `at(part)` at
//! every pause, answering 1 to hear what the build is doing now, which `now(where, length)` then
//! gives as JSON, there until it returns. The answers are the same.
//!
//! Every failure comes back as an answer (`{"failure":...}`), never a trap.

// `no_mangle` is the only unsafe here: it is unsafe only because two exports of one name would
// clash, and these three names are unique to this module; and `extern`, for the two functions a
// `live` build imports, which take plain numbers and touch none of the module's memory. No unsafe
// code runs.
#![allow(unsafe_code)]

use std::cell::RefCell;

thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[cfg(feature = "live")]
mod live {
    use crate::progress::Listener;

    #[link(wasm_import_module = "screen")]
    unsafe extern "C" {
        safe fn at(part: f64) -> i32;
        safe fn now(place: *const u8, length: usize);
    }

    pub const LISTENER: Listener = Listener {
        at: |part| at(part) != 0,
        now: |text| now(text.as_ptr(), text.len()),
    };
}

fn reply_to(request: &str) -> String {
    #[cfg(feature = "live")]
    let listener = Some(live::LISTENER);
    #[cfg(not(feature = "live"))]
    let listener = None;
    crate::answer_heard(request, listener)
}

/// Room for a request of `len` bytes; gives where to write it (0 if the room is in use).
#[unsafe(no_mangle)]
pub extern "C" fn input(len: usize) -> *mut u8 {
    INPUT.with(|cell| match cell.try_borrow_mut() {
        Ok(mut buf) => {
            buf.clear();
            buf.resize(len, 0);
            buf.as_mut_ptr()
        }
        Err(_) => std::ptr::null_mut(),
    })
}

/// Answers the request written by the caller; gives the answer's length in bytes.
#[unsafe(no_mangle)]
pub extern "C" fn answer(len: usize) -> usize {
    let reply = INPUT.with(|cell| match cell.try_borrow() {
        Ok(buf) => match buf.get(..len).map(std::str::from_utf8) {
            Some(Ok(request)) => reply_to(request),
            _ => reply_to(""),
        },
        Err(_) => reply_to(""),
    });
    OUTPUT.with(|cell| match cell.try_borrow_mut() {
        Ok(mut out) => {
            *out = reply.into_bytes();
            out.len()
        }
        Err(_) => 0,
    })
}

/// Where the last answer's bytes are.
#[unsafe(no_mangle)]
pub extern "C" fn output() -> *const u8 {
    OUTPUT.with(|cell| match cell.try_borrow() {
        Ok(out) => out.as_ptr(),
        Err(_) => std::ptr::null(),
    })
}
