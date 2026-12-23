//! A remembered question's key: its parts, cut at "|", a "\" taking the character after it as
//! itself (`keyPart`, `keyParts`).

/// `keyPart`: "\" and "|" each after a "\".
pub fn key_part(value: &str) -> String {
    value.replace('\\', "\\\\").replace('|', "\\|")
}

/// `keyParts`: a key's parts, a "\" taking the character after it as itself.
pub fn key_parts(key: &str) -> Vec<String> {
    let units: Vec<u16> = key.encode_utf16().collect();
    let mut parts = Vec::new();
    let mut part: Vec<u16> = Vec::new();
    let mut i = 0;
    while let Some(&u) = units.get(i) {
        if u == u16::from(b'\\') && i + 1 < units.len() {
            i += 1;
            part.extend(units.get(i));
        } else if u == u16::from(b'|') {
            parts.push(String::from_utf16_lossy(&part));
            part.clear();
        } else {
            part.push(u);
        }
        i += 1;
    }
    parts.push(String::from_utf16_lossy(&part));
    parts
}
