//! Client-side, deterministic HL7 v2 PHI pseudonymizer (`BL-8`).
//!
//! Uses only [`crate::parser::scan_layout`] and [`crate::prng::fnv1a64`]:
//! zero regexes, zero external crates, panic-free, preserves MLLP framing,
//! single-byte dynamic delimiters (`MSH-1`/`MSH-2`), and original terminators.

use crate::parser::{scan_layout, slice};
use crate::prng::fnv1a64;
use crate::types::Delimiters;

const LAST_NAMES: [&str; 8] = [
    "ALVAREZ", "CHEN", "PATEL", "MORALES", "NOVAK", "OKI", "REYES", "VANCE",
];
const FIRST_NAMES: [&str; 8] = [
    "ARJUN", "ELENA", "LIN", "MARCUS", "NORA", "SAMIR", "SOFIA", "TARIQ",
];

fn scrub_single_cx(rep: &[u8], d: &Delimiters, fallback_h: u64) -> Vec<u8> {
    let h = if rep.is_empty() { fallback_h } else { fnv1a64(rep) };
    let num = (h % 900_000) + 100_000;
    let prefix = format!("SYN-{num:06}");
    let mut comps = rep.split(|&b| b == d.component);
    let _id = comps.next();
    let c2 = comps.next();
    let c3 = comps.next();
    let c4 = comps.next();
    let c5 = comps.next();

    if c2.is_none() && c3.is_none() && c4.is_none() && c5.is_none() {
        return prefix.into_bytes();
    }

    let mut out = Vec::with_capacity(prefix.len() + 16);
    out.extend_from_slice(prefix.as_bytes());
    out.push(d.component);
    out.push(d.component);
    out.push(d.component);
    out.extend_from_slice(b"SYNTH");

    if let Some(raw_type) = c5 {
        // Strip subcomponents (e.g. `MR&CLINIC`) and keep only short ASCII identifier codes.
        let code = raw_type.split(|&b| b == d.subcomponent).next().unwrap_or(&[]);
        if !code.is_empty() && code.len() <= 8 && code.iter().all(|b| b.is_ascii_alphanumeric()) {
            out.push(d.component);
            out.extend_from_slice(code);
        }
    }
    out
}

fn scrub_cx_list(field: &[u8], d: &Delimiters, h: u64) -> Vec<u8> {
    let mut out = Vec::new();
    for (idx, rep) in field.split(|&b| b == d.repetition).enumerate() {
        if idx > 0 {
            out.push(d.repetition);
        }
        if !rep.is_empty() {
            out.extend_from_slice(&scrub_single_cx(rep, d, h));
        }
    }
    out
}

fn scrub_name(comp: u8, h: u64) -> Vec<u8> {
    let last = LAST_NAMES[(h as usize) % LAST_NAMES.len()];
    let first = FIRST_NAMES[((h >> 8) as usize) % FIRST_NAMES.len()];
    let mut out = Vec::with_capacity(last.len() + 1 + first.len());
    out.extend_from_slice(last.as_bytes());
    out.push(comp);
    out.extend_from_slice(first.as_bytes());
    out
}

fn scrub_address(comp: u8, h: u64) -> Vec<u8> {
    let street = 100 + (h % 900);
    let head = format!("{street} TEST AVE");
    let mut out = Vec::with_capacity(head.len() + 24);
    out.extend_from_slice(head.as_bytes());
    out.push(comp);
    out.push(comp);
    out.extend_from_slice(b"SYNTHCITY");
    out.push(comp);
    out.extend_from_slice(b"XX");
    out.push(comp);
    out.extend_from_slice(b"00000");
    out
}

fn scrub_pid_field(field_idx: u16, raw_field: &[u8], d: &Delimiters) -> Option<Vec<u8>> {
    if raw_field.is_empty() {
        return None;
    }
    let h = fnv1a64(raw_field);
    match field_idx {
        2..=4 => Some(scrub_cx_list(raw_field, d, h)),
        5 | 6 | 9 => Some(scrub_name(d.component, h)),
        7 => {
            let year = 1950 + (h % 56);
            let month = 1 + ((h >> 8) % 12);
            let day = 1 + ((h >> 16) % 28);
            Some(format!("{year:04}{month:02}{day:02}").into_bytes())
        }
        11 => Some(scrub_address(d.component, h)),
        13 | 14 => Some(format!("555-01{:02}", h % 100).into_bytes()),
        18 => {
            let num = (h % 900_000) + 100_000;
            Some(format!("ACCT-{num:06}").into_bytes())
        }
        19 => Some(format!("000-00-{:04}", h % 10_000).into_bytes()),
        _ => None,
    }
}

fn scrub_mrg_field(field_idx: u16, raw_field: &[u8], d: &Delimiters) -> Option<Vec<u8>> {
    if raw_field.is_empty() {
        return None;
    }
    let h = fnv1a64(raw_field);
    match field_idx {
        1 | 2 | 4 => Some(scrub_cx_list(raw_field, d, h)),
        3 | 5 | 6 => {
            let num = (h % 900_000) + 100_000;
            Some(format!("ACCT-{num:06}").into_bytes())
        }
        7 => Some(scrub_name(d.component, h)),
        _ => None,
    }
}

/// Deterministically pseudonymize patient identifiers (`PID` and `MRG` fields)
/// while preserving MLLP framing, single-byte delimiters, and all other segments.
pub fn scrub_phi(raw: &[u8]) -> Vec<u8> {
    let layout = scan_layout(raw);
    let d = &layout.delims;
    let mut edits: Vec<(usize, usize, Vec<u8>)> = Vec::new();

    for seg in &layout.segments {
        for f in &seg.fields {
            let rep = match seg.name.as_str() {
                "PID" => scrub_pid_field(f.index, slice(raw, f.start, f.end), d),
                "MRG" => scrub_mrg_field(f.index, slice(raw, f.start, f.end), d),
                _ => None,
            };
            if let Some(r) = rep {
                edits.push((f.start, f.end, r));
            }
        }
    }

    edits.sort_by_key(|a| std::cmp::Reverse(a.0));
    let mut out = raw.to_vec();
    for (start, end, rep) in edits {
        if start <= end && end <= out.len() {
            out.splice(start..end, rep);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::parse;

    #[test]
    fn scrubs_all_target_pid_and_mrg_fields_deterministically() {
        let msg = b"\x0bMSH|^~\\&|ADT|PIPE_ER|ENGINE|HOSP|20261212020000||ADT^A40|MSG1|P|2.5.1\r\
PID|1||99887766^^^REALHOSP^MR~987654321^^^SSA^SS&CLINIC||DOE^JANE^Q||19741129|F|||742 REAL ST^^REALCITY^CA^94107||415-892-1122|||||ACCT-9911|987-65-4321\r\
MRG|776655^^^REALHOSP^MR||OLDACCT1||||OLDNAME^JANE\r\
PV1|1|E|ER^04^A\r\x1c\x0d";
        let scrubbed = scrub_phi(msg);
        assert_eq!(scrubbed, scrub_phi(msg), "scrubber must be deterministic");
        assert_eq!(scrubbed.first().copied(), Some(0x0B));
        assert!(scrubbed.ends_with(b"\x1c\x0d"));

        let s = String::from_utf8_lossy(&scrubbed);
        for sensitive in [
            "99887766", "987654321", "REALHOSP", "SSA", "CLINIC", "DOE", "JANE",
            "19741129", "742 REAL ST", "REALCITY", "415-892-1122", "ACCT-9911",
            "987-65-4321", "776655", "OLDACCT1", "OLDNAME",
        ] {
            assert!(!s.contains(sensitive), "scrubbed message still contains {sensitive}: {s}");
        }
        assert!(s.contains("SYN-"));
        assert!(s.contains("555-01"));
        assert!(s.contains("000-00-"));
        assert!(s.contains("ACCT-"));
        assert!(s.contains("PV1|1|E|ER^04^A"));
        assert!(parse(&scrubbed).is_clean());
    }

    #[test]
    fn preserves_custom_and_high_byte_delimiters_without_panicking() {
        let mut custom = b"MSH#\xA7~\\&#A#B#C#D#20261212##ADT^A01#M1#P#2.5.1\nPID#1##12345".to_vec();
        custom.extend_from_slice(&[0xA7, 0xA7, 0xA7]);
        custom.extend_from_slice(b"HOSP\xA7MR##SMITH\xA7BOB##19800101#M\n");

        let out = scrub_phi(&custom);
        assert!(out.contains(&0xA7));
        assert!(!out.windows(2).any(|w| w == [0xC2, 0xA7]), "high-byte delimiter must not expand to UTF-8");
        let parsed = parse(&out);
        assert_eq!(parsed.delimiters.component, 0xA7);
        assert!(!String::from_utf8_lossy(&out).contains("12345"));
        assert!(!String::from_utf8_lossy(&out).contains("SMITH"));

        assert_eq!(scrub_phi(b""), b"");
        let _ = scrub_phi(&[0x00, 0xFF, 0x0B, b'P', b'I', b'D', 0x1C]);
    }
}
