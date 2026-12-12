//! Golden tests: one per fixture in `docs/FIXTURES.md`.
//!
//! Assertions use raw byte slices, not only display strings.

use hl7_core::ack::{build_ack, AckCode};
use hl7_core::codes;
use hl7_core::fixtures::{self, frame, Fixture};
use hl7_core::{apply_rule, parse, sanitize_span, PipelineRule, Severity};

fn fx(id: &str) -> &'static Fixture {
    fixtures::get(id).expect("fixture exists")
}

fn field_bytes<'a>(raw: &'a [u8], p: &hl7_core::ParsedMessage, seg: &str, field: u16) -> &'a [u8] {
    let t = p.field_token(seg, field).expect("field token");
    &raw[t.start_byte as usize..t.end_byte as usize]
}

fn has_line(ack: &str, line: &str) -> bool {
    ack.split('\r').any(|l| l == line)
}

#[test]
fn fixture_1a_clean_adt() {
    let f = fx("1A");
    let wire = f.wire();
    let p = parse(&wire);
    assert!(p.mllp_valid);
    assert!(p.mllp_framed);
    assert!(p.diagnostics.is_empty(), "{:?}", p.diagnostics);
    assert!(p.is_clean());
    assert_eq!(p.control_id, "MSG1001");
    assert_eq!(p.message_type, "ADT^A01");
    let ack = build_ack(&p, AckCode::AA, None);
    assert!(has_line(&ack, "MSA|AA|MSG1001"), "{ack:?}");
    assert_eq!(field_bytes(&wire, &p, "PID", 3), b"MRN-88412^^^HOSP^MR");
}

#[test]
fn fixture_1b_missing_pid3() {
    let f = fx("1B");
    let wire = f.wire();
    let p = parse(&wire);
    assert!(p.mllp_valid);
    let d: Vec<_> = p.diagnostics_with(codes::MISSING_PATIENT_ID).collect();
    assert_eq!(d.len(), 1, "{:?}", p.diagnostics);
    assert_eq!(d[0].segment, "PID");
    assert_eq!(d[0].field_index, 3);
    assert_eq!(d[0].severity, Severity::Error);
    assert!(!p.is_clean());
    let ack = build_ack(&p, AckCode::AE, Some(codes::ack_text(codes::MISSING_PATIENT_ID)));
    assert!(has_line(&ack, "MSA|AE|MSG1002|MISSING PID-3"), "{ack:?}");
}

#[test]
fn fixture_1c_unterminated_mllp() {
    let f = fx("1C");
    let wire = f.wire();
    assert_eq!(wire[0], 0x0B);
    assert_ne!(&wire[wire.len() - 2..], &[0x1C, 0x0D]);
    let p = parse(&wire);
    assert!(!p.mllp_valid);
    assert!(p.has_code(codes::MLLP_UNTERMINATED));
    assert!(!p.is_clean());
    assert!(codes::is_unrepairable(codes::MLLP_UNTERMINATED));
}

#[test]
fn fixture_2a_unescaped_obx5_pipe() {
    let f = fx("2A");
    let wire = f.wire();
    let p = parse(&wire);
    let d: Vec<_> = p.diagnostics_with(codes::UNESCAPED_FIELD_SEP).collect();
    assert_eq!(d.len(), 1, "{:?}", p.diagnostics);
    let d = d[0];
    assert_eq!(d.byte_end - d.byte_start, 1);
    assert_eq!(wire[d.byte_start as usize], b'|');
    assert_eq!(d.segment, "OBX");
    assert_eq!(d.field_index, 5);

    // The stray byte lies inside OBX-5 (between the text pieces), not at a real separator.
    let before = &wire[..d.byte_start as usize];
    assert!(before.ends_with(b"chest pain "), "{:?}", String::from_utf8_lossy(before));
    assert_eq!(&wire[d.byte_end as usize..d.byte_end as usize + 10], b" dizziness");

    let repaired = f.canonical_wire().expect("canonical");
    let rule = PipelineRule::EscapeFreeTextField { segment: "OBX".into(), field: 5 };
    assert_eq!(apply_rule(&wire, &rule), repaired);
    let brushed = sanitize_span(&wire, d.byte_start as usize, d.byte_end as usize).expect("brush");
    assert_eq!(brushed, repaired);
    assert!(parse(&repaired).is_clean());
    // Idempotent.
    assert_eq!(apply_rule(&repaired, &rule), repaired);
}

#[test]
fn fixture_3a_custom_delimiter() {
    let f = fx("3A");
    let wire = f.wire();
    assert_eq!(&wire[1..10], &[0x4D, 0x53, 0x48, 0x23, 0x5E, 0x7E, 0x5C, 0x26, 0x23]);
    let p = parse(&wire);
    assert_eq!(p.delimiters.field, b'#');
    assert_eq!(p.delimiters.component, b'^');
    assert_eq!(p.delimiters.repetition, b'~');
    assert_eq!(p.delimiters.escape, b'\\');
    assert_eq!(p.delimiters.subcomponent, b'&');
    assert!(p.has_code(codes::NON_STANDARD_DELIMITER));

    // MSH off-by-one: MSH-1 is the separator byte, MSH-2 the encoding chars, MSH-3 the sender.
    assert_eq!(field_bytes(&wire, &p, "MSH", 1), b"#");
    assert_eq!(field_bytes(&wire, &p, "MSH", 2), b"^~\\&");
    assert_eq!(field_bytes(&wire, &p, "MSH", 3), b"LAB_LEGACY");
    assert_eq!(field_bytes(&wire, &p, "PID", 3), b"MRN-77310^^^HOSP^MR");
    assert_eq!(field_bytes(&wire, &p, "OBX", 5), b"O-");

    let normalized = apply_rule(&wire, &PipelineRule::NormalizeMshDelimiters);
    assert_eq!(normalized, f.canonical_wire().expect("canonical"));
    let q = parse(&normalized);
    assert!(q.delimiters.is_standard());
    assert!(q.is_clean(), "{:?}", q.diagnostics);
    assert_eq!(field_bytes(&normalized, &q, "MSH", 3), b"LAB_LEGACY");
    assert_eq!(field_bytes(&normalized, &q, "PID", 3), b"MRN-77310^^^HOSP^MR");
    assert_eq!(field_bytes(&normalized, &q, "OBX", 5), b"O-");
    // Idempotent.
    assert_eq!(apply_rule(&normalized, &PipelineRule::NormalizeMshDelimiters), normalized);
}

#[test]
fn fixture_4a_win1252_byte() {
    let f = fx("4A");
    let wire = f.wire();
    let at = wire.iter().position(|&b| b == 0x92).expect("0x92 present");
    let p = parse(&wire);
    let d: Vec<_> = p.diagnostics_with(codes::INVALID_ASCII_BYTE).collect();
    assert_eq!(d.len(), 1, "{:?}", p.diagnostics);
    assert_eq!(d[0].byte_start as usize, at);

    let fixed = apply_rule(&wire, &PipelineRule::TranscodeWin1252ToAscii);
    assert_eq!(fixed[at], 0x27);
    assert_eq!(fixed, f.canonical_wire().expect("canonical"));
    assert!(parse(&fixed).is_clean());
    assert_eq!(apply_rule(&fixed, &PipelineRule::TranscodeWin1252ToAscii), fixed);
}

#[test]
fn fixture_5a_schema_drift_and_z_segment() {
    let f = fx("5A");
    let wire = f.wire();
    let p = parse(&wire);
    let d: Vec<_> = p.diagnostics_with(codes::SCHEMA_DRIFT_EXTRA_SEP).collect();
    assert_eq!(d.len(), 1, "{:?}", p.diagnostics);
    assert_eq!(d[0].segment, "PV1");
    assert_eq!(d[0].field_index, 3);
    assert_eq!(wire[d[0].byte_start as usize], b'|');
    let z: Vec<_> = p.diagnostics_with(codes::PROPRIETARY_Z_SEGMENT).collect();
    assert_eq!(z.len(), 1);
    assert_eq!(z[0].severity, Severity::Info);
    assert_eq!(z[0].segment, "ZPD");

    let rule = PipelineRule::TrimExtraSeparator { segment: "PV1".into(), after_field: 2 };
    let fixed = apply_rule(&wire, &rule);
    assert_eq!(fixed, f.canonical_wire().expect("canonical"));
    let q = parse(&fixed);
    assert!(q.is_clean(), "{:?}", q.diagnostics);
    assert!(q.diagnostics.iter().all(|d| d.severity == Severity::Info));
    let pv1 = q.segments.iter().find(|s| s.name == "PV1").expect("PV1");
    assert_eq!(&fixed[pv1.start_byte as usize..pv1.end_byte as usize], b"PV1|1|E|ICU^01^A");
    assert_eq!(apply_rule(&fixed, &rule), fixed);
}

#[test]
fn msh_off_by_one_standard_set() {
    let wire = fx("1A").wire();
    let p = parse(&wire);
    assert_eq!(field_bytes(&wire, &p, "MSH", 1), b"|");
    assert_eq!(field_bytes(&wire, &p, "MSH", 2), b"^~\\&");
    assert_eq!(field_bytes(&wire, &p, "MSH", 3), b"ER_ADT");
    assert_eq!(field_bytes(&wire, &p, "MSH", 9), b"ADT^A01");
    assert_eq!(field_bytes(&wire, &p, "MSH", 10), b"MSG1001");
    // Other segments count from the first byte after the segment separator.
    assert_eq!(field_bytes(&wire, &p, "PID", 1), b"1");
    assert_eq!(field_bytes(&wire, &p, "PID", 3), b"MRN-88412^^^HOSP^MR");
    assert_eq!(field_bytes(&wire, &p, "PID", 5), b"VANCE^ELENA");
    // MSH-1 offset is 3 inside the payload (4 with the MLLP start byte).
    let t = p.field_token("MSH", 1).expect("MSH-1");
    assert_eq!(t.start_byte, 4);
}

#[test]
fn every_fixture_frames_consistently() {
    for f in fixtures::ALL {
        assert_eq!(f.canonical_wire().map(|w| w.len()).unwrap_or(0) > 0, f.canonical.is_some());
        if f.terminated {
            assert_eq!(f.wire(), frame(f.payload));
        }
    }
}
