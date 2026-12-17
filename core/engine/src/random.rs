//! The engine's only source of chance (`random.js`; GEN-3.11): every number comes from a stream
//! seeded by text, so the same program, week and option give the same week on every machine.
//! Nothing here reads a clock, a locale or the system's randomness.

/// A 32-bit FNV-1a hash of text, over its UTF-16 code units as JavaScript's `charCodeAt` gives
/// them.
pub fn hash(text: &str) -> u32 {
    let mut h: u32 = 0x811c_9dc5;
    for unit in text.encode_utf16() {
        h ^= u32::from(unit);
        h = h.wrapping_mul(0x0100_0193);
    }
    h
}

/// Mulberry32, as the desktop generator uses: numbers in [0, 1) from a 32-bit seed.
#[derive(Debug, Clone)]
pub struct Mulberry32 {
    state: u32,
}

impl Mulberry32 {
    /// A stream from a seed.
    pub fn new(seed: u32) -> Self {
        Self { state: seed }
    }

    /// The next number, bit for bit as `random.js` draws it.
    pub fn next_draw(&mut self) -> f64 {
        self.state = self.state.wrapping_add(0x6d2b_79f5);
        let s = self.state;
        let mut t = (s ^ (s >> 15)).wrapping_mul(1 | s);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
}

/// A stream seeded from text (`random.js` streamFor).
pub fn stream_for(text: &str) -> Mulberry32 {
    Mulberry32::new(hash(text))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// GEN-3.11: the draws match today's engine bit for bit (values from `random.js` in Node).
    #[test]
    fn gen_3_11_draws_match_javascript_bit_for_bit() {
        let cases: [(&str, u32, [f64; 3]); 3] = [
            (
                "",
                2_166_136_261,
                [0.6112444521859288, 0.4935242917854339, 0.7740248835179955],
            ),
            (
                "p1|w1|1|2026-07-06|g1|b0",
                1_853_478_452,
                [0.4511845954693854, 0.7780558031518012, 0.10342693189159036],
            ),
            (
                "\u{dc}n\u{ef}c\u{f8}d\u{e9} \u{1F600}",
                1_907_890_697,
                [0.4509210002142936, 0.10633591655641794, 0.44806410325691104],
            ),
        ];
        for (seed, h, draws) in cases {
            assert_eq!(hash(seed), h, "{seed}");
            let mut s = stream_for(seed);
            for want in draws {
                assert_eq!(s.next_draw().to_bits(), want.to_bits(), "{seed}");
            }
        }
        let mut m = Mulberry32::new(u32::MAX);
        assert_eq!(m.next_draw().to_bits(), 0.8964226141106337_f64.to_bits());
        assert_eq!(m.next_draw().to_bits(), 0.189478256739676_f64.to_bits());
    }
}
