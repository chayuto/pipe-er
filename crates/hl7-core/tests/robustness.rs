//! Seeded robustness tests (no extra dependencies): the scanner must survive
//! arbitrary bytes, and its spans and repair rules must obey basic invariants.

use hl7_core::fixtures;
use hl7_core::generator::{generate, BugKind, GenContext};
use hl7_core::{apply_rule, parse, sanitize_span, PipelineRule, SplitMix64};

const CASES: u32 = 2_000;

fn random_bytes(rng: &mut SplitMix64) -> Vec<u8> {
    let len = rng.below(300) as usize;
    (0..len)
        .map(|_| match rng.below(8) {
            // Bias towards structural bytes so the scanner hits real code paths.
            0 => b'|',
            1 => b'\r',
            2 => *rng.pick(&[0x0B, 0x1C, 0x0D, b'^', b'~', b'\\', b'&']).unwrap_or(&b'x'),
            3 => rng.below(256) as u8,
            _ => b'A' + rng.below(26) as u8,
        })
        .collect()
}

fn mutate(rng: &mut SplitMix64, base: &[u8]) -> Vec<u8> {
    let mut v = base.to_vec();
    for _ in 0..1 + rng.below(4) {
        if v.is_empty() {
            break;
        }
        let at = rng.below(v.len() as u32) as usize;
        match rng.below(4) {
            0 => v[at] ^= 1 << rng.below(8),
            1 => v.insert(at, rng.below(256) as u8),
            2 => v.truncate(at),
            _ => {
                v.remove(at);
            }
        }
    }
    v
}

fn corpus(rng: &mut SplitMix64) -> Vec<Vec<u8>> {
    let mut out = Vec::new();
    for i in 0..CASES {
        if i % 2 == 0 {
            out.push(random_bytes(rng));
        } else {
            let f = &fixtures::ALL[rng.below(fixtures::ALL.len() as u32) as usize];
            let base = if rng.below(2) == 0 { f.wire() } else { f.canonical_wire().unwrap_or_else(|| f.wire()) };
            out.push(mutate(rng, &base));
        }
    }
    out
}

#[test]
fn parse_never_panics_and_spans_are_in_bounds() {
    let mut rng = SplitMix64::new(0xDEAD_BEEF);
    for raw in corpus(&mut rng) {
        let p = parse(&raw);
        let len = raw.len() as u32;
        assert_eq!(p.raw_hex, raw);
        assert!(p.payload_start <= p.payload_end && p.payload_end <= len, "payload {raw:?}");
        for t in &p.tokens {
            assert!(t.start_byte <= t.end_byte && t.end_byte <= len, "token {t:?} in {raw:?}");
        }
        for d in &p.diagnostics {
            assert!(d.byte_start <= d.byte_end, "diag {d:?}");
            assert!(d.byte_start <= len, "diag start {d:?} len {len}");
        }
        for s in &p.segments {
            assert!(s.start_byte <= s.end_byte && s.end_byte <= len, "segment {s:?}");
        }
    }
}

#[test]
fn token_at_matches_brute_force() {
    let mut rng = SplitMix64::new(77);
    for raw in corpus(&mut rng).into_iter().take(600) {
        let p = parse(&raw);
        for _ in 0..8 {
            let b = rng.below(raw.len() as u32 + 2);
            let width = |t: &hl7_core::TokenSpan| t.end_byte - t.start_byte;
            let mut best: Option<&hl7_core::TokenSpan> = None;
            for t in &p.tokens {
                if t.start_byte <= b && b < t.end_byte && best.is_none_or(|x| width(t) < width(x)) {
                    best = Some(t);
                }
            }
            assert_eq!(p.token_at(b), best, "byte {b} in {raw:?}");
        }
    }
}

#[test]
fn repair_rules_are_idempotent_and_never_panic() {
    let rules = [
        PipelineRule::NormalizeMshDelimiters,
        PipelineRule::EscapeFreeTextField { segment: "OBX".into(), field: 5 },
        PipelineRule::TranscodeWin1252ToAscii,
    ];
    let mut rng = SplitMix64::new(4242);
    for raw in corpus(&mut rng) {
        for rule in &rules {
            let once = apply_rule(&raw, rule);
            let twice = apply_rule(&once, rule);
            assert_eq!(once, twice, "{rule:?} not idempotent on {raw:?}");
        }
        // The other rules and the brush must also be panic-free on garbage.
        let trim = PipelineRule::TrimExtraSeparator { segment: "PV1".into(), after_field: 2 };
        let _ = apply_rule(&raw, &trim);
        let a = rng.below(raw.len() as u32 + 3) as usize;
        let b = rng.below(raw.len() as u32 + 3) as usize;
        let _ = sanitize_span(&raw, a, b);
    }
}

#[test]
fn normalizing_custom_delimiters_preserves_field_values() {
    let ctx = GenContext { date: "20261212".into(), base_secs: 3600, ctrl_prefix: "R".into() };
    let mut rng = SplitMix64::new(9);
    for seq in 0..300u32 {
        let bugs: &[BugKind] = match seq % 3 {
            0 => &[BugKind::CustomDelimiter],
            1 => &[BugKind::CustomDelimiter, BugKind::UnescapedObx5],
            _ => &[BugKind::CustomDelimiter, BugKind::Win1252Bytes],
        };
        let g = generate(&mut rng, &ctx, seq, bugs);
        let before = parse(&g.bytes);
        assert_eq!(before.delimiters.field, b'#');
        let normalized = apply_rule(&g.bytes, &PipelineRule::NormalizeMshDelimiters);
        let after = parse(&normalized);
        assert!(after.delimiters.is_standard());
        let values = |p: &hl7_core::ParsedMessage| -> Vec<(String, u16, String)> {
            p.tokens
                .iter()
                .filter(|t| t.field_index >= 3 && t.component_index == 0)
                .map(|t| (t.segment.clone(), t.field_index, t.display_value.clone()))
                .collect()
        };
        // Fields declared before and after must decode to the same text, except the
        // free-text field that held a stray `#` (now an escaped separator).
        let (vb, va) = (values(&before), values(&after));
        assert_eq!(vb.len(), va.len(), "seq {seq}");
        for (b, a) in vb.iter().zip(va.iter()) {
            assert_eq!((&b.0, b.1), (&a.0, a.1));
            if !(b.0 == "OBX" && b.1 == 5) {
                assert_eq!(b.2, a.2, "seq {seq}");
            }
        }
    }
}
