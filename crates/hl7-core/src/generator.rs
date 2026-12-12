//! Deterministic synthetic message generator (100% fictional, non-PHI).
//!
//! Every message is produced as a pair: the buggy wire bytes and the
//! *canonical* fully-repaired bytes (or `None` for unrepairable poison
//! pills). The canonical form is the scoring oracle for `AA` decisions.

use std::fmt::Write as _;

use crate::fixtures::frame;
use crate::parser::VT;
use crate::prng::SplitMix64;

/// Injectable HL7 bugs.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum BugKind {
    MissingPatientId,
    MllpUnterminated,
    UnescapedObx5,
    CustomDelimiter,
    Win1252Bytes,
    SchemaDrift,
}

/// A generated queue message plus its scoring oracle.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GeneratedMessage {
    pub bytes: Vec<u8>,
    pub canonical: Option<Vec<u8>>,
    pub bugs: Vec<BugKind>,
    pub control_id: String,
    pub sender: String,
    pub message_type: String,
    pub patient: String,
    pub ward: String,
}

/// Per-shift generation context.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GenContext {
    /// `YYYYMMDD` used in `MSH-7`.
    pub date: String,
    /// Shift start time, seconds after midnight.
    pub base_secs: u32,
    /// Control-id prefix, e.g. `MSG1`.
    pub ctrl_prefix: String,
}

const FAMILY: &[&str] = &[
    "ABERNATHY", "BRANDT", "CASTELLANOS", "DRUMMOND", "EKWUEME", "FALKENRATH", "GALLOWAY",
    "HOLLOWAY", "IBARRA", "JANSSEN", "KAVANAGH", "LARKSPUR", "MARCHETTI", "NAKASHIMA",
    "OYELARAN", "PELLINGTON", "QUINTERO", "ROSSBERG", "SVENDSEN", "THORNWOOD", "UDOKA",
    "VALCOURT", "WINTERBOURNE", "YAMADORI", "ZELENKO",
];

const GIVEN: &[&str] = &[
    "ADA", "BRAM", "CELESTE", "DORIAN", "EFUA", "FELIX", "GRETA", "HUGO", "IMANI", "JUNO",
    "KAI", "LIORA", "MATTEO", "NIAMH", "ORION", "PRIYA", "QUILL", "ROSALIND", "SORIN", "TALIA",
    "ULRICH", "VESNA", "WREN", "XAVI", "YARA",
];

const SPLIT_NOTES: &[(&str, &str)] = &[
    ("Patient reports chest pain", "dizziness"),
    ("Fell from ladder", "left wrist swollen"),
    ("Fever for 3 days", "rash on both arms"),
    ("Headache since noon", "sensitive to light"),
    ("Short of breath on stairs", "wheezing"),
    ("Twisted ankle at the gym", "cannot bear weight"),
    ("Nausea after lunch", "mild cramps"),
    ("Cut on palm from kitchen knife", "bleeding controlled"),
];

const PLAIN_NOTES: &[&str] = &[
    "Patient resting comfortably",
    "Vitals stable on arrival",
    "Walking without assistance",
    "Waiting for imaging",
    "Pain improved after ice pack",
    "Discharge paperwork started",
];

/// `(before, after)` around an apostrophe that a Windows client turns into 0x92.
const APOS_NOTES: &[(&str, &str)] = &[
    ("Patient", "s fever spiked overnight"),
    ("Family says it", "s her third visit"),
    ("Nurse", "s note: resting quietly"),
    ("Patient", "s pain score dropped to 3"),
    ("Doctor", "s orders: fluids and rest"),
];

const BLOOD: &[&str] = &["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
const WARDS: &[&str] = &["ER", "MED", "SURG", "PEDS"];
const BEDS: &[&str] = &["A", "B"];

/// Paired canonical / buggy byte builder.
struct Pair {
    canon: Vec<u8>,
    bug: Vec<u8>,
}

impl Pair {
    fn new() -> Self {
        Self { canon: Vec::with_capacity(256), bug: Vec::with_capacity(256) }
    }
    fn both(&mut self, s: &str) {
        self.canon.extend_from_slice(s.as_bytes());
        self.bug.extend_from_slice(s.as_bytes());
    }
    fn split(&mut self, canon: &[u8], bug: &[u8]) {
        self.canon.extend_from_slice(canon);
        self.bug.extend_from_slice(bug);
    }
}

fn pick<'a>(rng: &mut SplitMix64, items: &'a [&'a str]) -> &'a str {
    rng.pick(items).copied().unwrap_or("")
}

fn timestamp(ctx: &GenContext, seq: u32) -> String {
    let secs = (ctx.base_secs + seq * 41) % 86_400;
    format!("{}{:02}{:02}{:02}", ctx.date, secs / 3600, (secs / 60) % 60, secs % 60)
}

/// Generate one message with the given bugs.
pub fn generate(rng: &mut SplitMix64, ctx: &GenContext, seq: u32, bugs: &[BugKind]) -> GeneratedMessage {
    let has = |b: BugKind| bugs.contains(&b);
    let text_note = has(BugKind::UnescapedObx5) || has(BugKind::Win1252Bytes);
    let is_oru = if text_note {
        true
    } else if has(BugKind::SchemaDrift) {
        false
    } else if has(BugKind::CustomDelimiter) {
        true
    } else {
        rng.below(2) == 0
    };

    let sender = if has(BugKind::SchemaDrift) {
        "VENDOR_EHR"
    } else if has(BugKind::CustomDelimiter) {
        "LAB_LEGACY"
    } else if has(BugKind::Win1252Bytes) {
        "WARD_NOTES"
    } else if text_note {
        "TRIAGE_APP"
    } else if is_oru {
        if rng.below(2) == 0 { "LAB_CORE" } else { "TRIAGE_APP" }
    } else {
        "ER_ADT"
    };

    let family = pick(rng, FAMILY);
    let given = pick(rng, GIVEN);
    let mrn = rng.range(10_000, 99_999);
    let dob = format!("{}{:02}{:02}", rng.range(1940, 2012), rng.range(1, 12), rng.range(1, 28));
    let sex = if rng.below(2) == 0 { "F" } else { "M" };
    let control_id = format!("{}{:03}", ctx.ctrl_prefix, seq);
    let message_type = if is_oru { "ORU^R01" } else { "ADT^A01" };

    let mut p = Pair::new();
    p.both(&format!(
        "MSH|^~\\&|{sender}|PIPE_ER|CORE_ENG|HOSP|{}||{message_type}|{control_id}|P|2.5.1||||||ASCII\r",
        timestamp(ctx, seq)
    ));
    p.both("PID|1||");
    let mrn_field = format!("MRN-{mrn}^^^HOSP^MR");
    if has(BugKind::MissingPatientId) {
        p.split(mrn_field.as_bytes(), b"");
    } else {
        p.both(&mrn_field);
    }
    p.both(&format!("||{family}^{given}||{dob}|{sex}\r"));

    let ward;
    if is_oru {
        if text_note || rng.below(2) == 0 {
            ward = if has(BugKind::Win1252Bytes) { "MED" } else { "PATH" };
            let label = if has(BugKind::Win1252Bytes) { "NOTES^PROGRESS" } else { "NOTES^TRIAGE NOTE" };
            p.both(&format!("OBX|1|TX|{label}||"));
            if has(BugKind::Win1252Bytes) {
                let &(a, b) = rng.pick(APOS_NOTES).unwrap_or(&("Patient", "s note"));
                p.both(a);
                p.split(b"'", &[0x92]);
                p.both(b);
            } else {
                p.both(pick(rng, PLAIN_NOTES));
            }
            if has(BugKind::UnescapedObx5) {
                let &(a, b) = rng.pick(SPLIT_NOTES).unwrap_or(&("Pain", "nausea"));
                if has(BugKind::Win1252Bytes) {
                    p.both(" - ");
                } else {
                    // Replace the plain note with a split note.
                    p.canon.truncate(p.canon.len() - last_note_len(&p.canon));
                    p.bug.truncate(p.bug.len() - last_note_len(&p.bug));
                }
                p.both(a);
                p.split(b" \\F\\ ", b" | ");
                p.both(b);
            }
            p.both("||||||F\r");
        } else {
            ward = "LAB";
            p.both(&format!("OBX|1|ST|882-1^BLOOD TYPE^LN||{}||||||F\r", pick(rng, BLOOD)));
        }
    } else if has(BugKind::SchemaDrift) {
        ward = "ICU";
        let loc = format!("ICU^{:02}^{}", rng.range(1, 12), pick(rng, BEDS));
        p.split(format!("PV1|1|E|{loc}\r").as_bytes(), format!("PV1|1|E||{loc}\r").as_bytes());
        p.both("ZPD|1|STAT|NO-CONTRAST|V4.9-HOTFIX\r");
    } else {
        ward = pick(rng, WARDS);
        p.both(&format!("PV1|1|E|{ward}^{:02}^{}\r", rng.range(1, 12), pick(rng, BEDS)));
    }

    let Pair { canon, mut bug } = p;
    if has(BugKind::CustomDelimiter) {
        for b in &mut bug {
            if *b == b'|' {
                *b = b'#';
            }
        }
    }
    let bytes = if has(BugKind::MllpUnterminated) {
        let mut v = vec![VT];
        v.extend_from_slice(&bug);
        v
    } else {
        frame(&bug)
    };
    let poison = has(BugKind::MissingPatientId) || has(BugKind::MllpUnterminated);
    let mut patient = String::new();
    let _ = write!(patient, "{given} {family}");
    GeneratedMessage {
        bytes,
        canonical: if poison { None } else { Some(frame(&canon)) },
        bugs: bugs.to_vec(),
        control_id,
        sender: sender.to_string(),
        message_type: message_type.to_string(),
        patient,
        ward: ward.to_string(),
    }
}

/// Length of the trailing note text (bytes after the last `|`).
fn last_note_len(buf: &[u8]) -> usize {
    buf.iter().rev().take_while(|&&b| b != b'|').count()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse;

    fn ctx() -> GenContext {
        GenContext { date: "20261212".into(), base_secs: 7200, ctrl_prefix: "T".into() }
    }

    #[test]
    fn canonical_messages_are_clean() {
        let mut rng = SplitMix64::new(99);
        let combos: &[&[BugKind]] = &[
            &[],
            &[BugKind::UnescapedObx5],
            &[BugKind::CustomDelimiter],
            &[BugKind::Win1252Bytes],
            &[BugKind::SchemaDrift],
            &[BugKind::CustomDelimiter, BugKind::UnescapedObx5, BugKind::Win1252Bytes],
        ];
        for seq in 0..200u32 {
            let bugs = combos[(seq as usize) % combos.len()];
            let g = generate(&mut rng, &ctx(), seq, bugs);
            let canon = g.canonical.clone().unwrap_or_default();
            let pc = parse(&canon);
            assert!(pc.is_clean(), "canonical not clean: {:?}", pc.diagnostics);
            let pb = parse(&g.bytes);
            assert_eq!(pb.is_clean(), bugs.is_empty(), "bugs {bugs:?}: {:?}", pb.diagnostics);
        }
    }

    #[test]
    fn poison_has_no_canonical() {
        let mut rng = SplitMix64::new(5);
        for bugs in [[BugKind::MissingPatientId], [BugKind::MllpUnterminated]] {
            let g = generate(&mut rng, &ctx(), 1, &bugs);
            assert!(g.canonical.is_none());
            assert!(!parse(&g.bytes).is_clean());
        }
    }
}
