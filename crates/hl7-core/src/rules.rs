//! The five composable pipeline rules plus the manual Sanitizer Brush.

use crate::codes;
use crate::parser::{parse, scan_layout, slice, CR, LF};
use crate::types::{Delimiters, ParsedMessage};

/// Condition evaluated by [`PipelineRule::RouteOrQuarantine`].
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(tag = "type"))]
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum RouteCondition {
    /// No `Error`/`Warning` diagnostics remain after the transforms.
    Clean,
    /// Any diagnostic that no rule can repair (missing MRN, broken MLLP, ...).
    Unrepairable,
    /// Any diagnostic with exactly this code.
    HasCode { code: String },
}

impl RouteCondition {
    pub fn matches(&self, parsed: &ParsedMessage) -> bool {
        match self {
            RouteCondition::Clean => parsed.is_clean(),
            RouteCondition::Unrepairable => parsed
                .diagnostics
                .iter()
                .any(|d| codes::is_unrepairable(&d.code)),
            RouteCondition::HasCode { code } => parsed.has_code(code),
        }
    }
}

/// Disposition applied by [`PipelineRule::RouteOrQuarantine`].
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RouteAction {
    Accept,
    Reject,
    Quarantine,
    DeadLetter,
}

/// Composable pipeline blocks (max 5 in v1).
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(tag = "type"))]
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum PipelineRule {
    /// Rewrite non-standard `MSH-1`/`MSH-2` to `|^~\&`.
    NormalizeMshDelimiters,
    /// Escape stray field separators inside a free-text field (`|` -> `\F\`).
    EscapeFreeTextField { segment: String, field: u8 },
    /// Replace Windows-1252 smart punctuation with ASCII.
    TranscodeWin1252ToAscii,
    /// Remove one extra separator when field `after_field + 1` is empty but
    /// the following field is populated (vendor schema drift).
    TrimExtraSeparator { segment: String, after_field: u8 },
    /// Auto-accept / reject / quarantine when `condition` matches.
    RouteOrQuarantine { condition: RouteCondition, action: RouteAction },
}

/// Rule kinds, used for unlock lists.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RuleKind {
    NormalizeMshDelimiters,
    EscapeFreeTextField,
    TranscodeWin1252ToAscii,
    TrimExtraSeparator,
    RouteOrQuarantine,
}

impl PipelineRule {
    pub fn kind(&self) -> RuleKind {
        match self {
            PipelineRule::NormalizeMshDelimiters => RuleKind::NormalizeMshDelimiters,
            PipelineRule::EscapeFreeTextField { .. } => RuleKind::EscapeFreeTextField,
            PipelineRule::TranscodeWin1252ToAscii => RuleKind::TranscodeWin1252ToAscii,
            PipelineRule::TrimExtraSeparator { .. } => RuleKind::TrimExtraSeparator,
            PipelineRule::RouteOrQuarantine { .. } => RuleKind::RouteOrQuarantine,
        }
    }

    /// True for byte-transforming rules (everything except routing).
    pub fn is_transform(&self) -> bool {
        !matches!(self, PipelineRule::RouteOrQuarantine { .. })
    }
}

/// Apply a transform rule. Routing rules and non-applicable rules return the
/// input unchanged. Never panics.
pub fn apply_rule(raw: &[u8], rule: &PipelineRule) -> Vec<u8> {
    match rule {
        PipelineRule::NormalizeMshDelimiters => normalize_delimiters(raw),
        PipelineRule::EscapeFreeTextField { segment, field } => escape_free_text(raw, segment, *field),
        PipelineRule::TranscodeWin1252ToAscii => transcode_win1252(raw),
        PipelineRule::TrimExtraSeparator { segment, after_field } => trim_extra_separator(raw, segment, *after_field),
        PipelineRule::RouteOrQuarantine { .. } => raw.to_vec(),
    }
}

fn escape_code(d: &Delimiters, b: u8) -> Option<u8> {
    if b == d.field {
        Some(b'F')
    } else if b == d.component {
        Some(b'S')
    } else if b == d.repetition {
        Some(b'R')
    } else if b == d.escape {
        Some(b'E')
    } else if b == d.subcomponent {
        Some(b'T')
    } else {
        None
    }
}

fn normalize_delimiters(raw: &[u8]) -> Vec<u8> {
    let layout = scan_layout(raw);
    let Some(ms) = layout.msh_start else {
        return raw.to_vec();
    };
    let old = layout.delims;
    if old.is_standard() && layout.enc_end == ms + 8 {
        return raw.to_vec();
    }
    let new = Delimiters::STANDARD;
    let mut out = Vec::with_capacity(raw.len() + 16);
    out.extend_from_slice(slice(raw, 0, ms));
    out.extend_from_slice(b"MSH|^~\\&");
    for &b in slice(raw, layout.enc_end, layout.payload_end) {
        let mapped = if b == CR || b == LF {
            Some(b)
        } else if b == old.field {
            Some(new.field)
        } else if b == old.component {
            Some(new.component)
        } else if b == old.repetition {
            Some(new.repetition)
        } else if b == old.escape {
            Some(new.escape)
        } else if b == old.subcomponent {
            Some(new.subcomponent)
        } else {
            None
        };
        match (mapped, escape_code(&new, b)) {
            (Some(m), _) => out.push(m),
            // A literal byte that collides with a *new* delimiter must be escaped.
            (None, Some(code)) => out.extend_from_slice(&[new.escape, code, new.escape]),
            (None, None) => out.push(b),
        }
    }
    out.extend_from_slice(slice(raw, layout.payload_end, raw.len()));
    out
}

fn escape_free_text(raw: &[u8], segment: &str, field: u8) -> Vec<u8> {
    let parsed = parse(raw);
    let d = parsed.delimiters;
    let mut positions: Vec<usize> = parsed
        .diagnostics_with(codes::UNESCAPED_FIELD_SEP)
        .filter(|x| x.segment == segment && x.field_index == u16::from(field))
        .map(|x| x.byte_start as usize)
        .collect();
    positions.sort_unstable();
    positions.dedup();
    let mut out = raw.to_vec();
    for &p in positions.iter().rev() {
        if out.get(p) == Some(&d.field) {
            out.splice(p..p + 1, [d.escape, b'F', d.escape]);
        }
    }
    out
}

/// Windows-1252 smart punctuation -> ASCII.
pub fn win1252_to_ascii(b: u8) -> Option<u8> {
    match b {
        0x91 | 0x92 => Some(b'\''),
        0x93 | 0x94 => Some(b'"'),
        0x96 | 0x97 => Some(b'-'),
        _ => None,
    }
}

fn transcode_win1252(raw: &[u8]) -> Vec<u8> {
    let layout = scan_layout(raw);
    raw.iter()
        .enumerate()
        .map(|(i, &b)| {
            if i >= layout.payload_start && i < layout.payload_end {
                win1252_to_ascii(b).unwrap_or(b)
            } else {
                b
            }
        })
        .collect()
}

fn trim_extra_separator(raw: &[u8], segment: &str, after_field: u8) -> Vec<u8> {
    let layout = scan_layout(raw);
    let target = u16::from(after_field) + 1;
    let mut removals: Vec<usize> = layout
        .segments
        .iter()
        .filter(|s| s.name == segment)
        .filter_map(|s| {
            let f = s.field(target)?;
            let next = s.field(target + 1)?;
            (f.is_empty() && !next.is_empty()).then_some(f.end)
        })
        .collect();
    removals.sort_unstable();
    let mut out = raw.to_vec();
    for &p in removals.iter().rev() {
        if p < out.len() {
            out.remove(p);
        }
    }
    out
}

/// Manual "Sanitizer Brush": escape every delimiter byte inside
/// `[start, end)` (`|`→`\F\`, `^`→`\S\`, `~`→`\R\`, `&`→`\T\`).
///
/// `MSH-1`/`MSH-2`, segment-name separators, framing and terminators are
/// protected. Returns `Err` when nothing changed.
pub fn sanitize_span(raw: &[u8], start: usize, end: usize) -> Result<Vec<u8>, &'static str> {
    if start >= end {
        return Err("Empty selection");
    }
    let layout = scan_layout(raw);
    let d = layout.delims;
    let protected_end = layout.msh_start.map(|_| layout.enc_end + 1).unwrap_or(0);
    let name_seps: Vec<usize> = layout.segments.iter().map(|s| s.name_end).collect();
    let mut out = Vec::with_capacity(raw.len() + 8);
    let mut changed = false;
    for (i, &b) in raw.iter().enumerate() {
        let eligible = i >= start
            && i < end
            && i >= layout.payload_start
            && i < layout.payload_end
            && i >= protected_end
            && !name_seps.contains(&i)
            && b != d.escape;
        if eligible {
            if let Some(code) = escape_code(&d, b) {
                out.extend_from_slice(&[d.escape, code, d.escape]);
                changed = true;
                continue;
            }
        }
        out.push(b);
    }
    if changed {
        Ok(out)
    } else {
        Err("Nothing to sanitize in that selection")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_escapes_colliding_literals() {
        let out = normalize_delimiters(b"MSH#^~\\&#A|B#C\r");
        assert_eq!(out, b"MSH|^~\\&|A\\F\\B|C\r".to_vec());
        // Already-standard input is untouched.
        let std = b"MSH|^~\\&|A\r".to_vec();
        assert_eq!(normalize_delimiters(&std), std);
    }

    #[test]
    fn normalize_maps_full_custom_set() {
        let out = normalize_delimiters(b"MSH*@!$%*X@Y*a$F$b\r");
        assert_eq!(out, b"MSH|^~\\&|X^Y|a\\F\\b\r".to_vec());
    }

    #[test]
    fn trim_only_when_next_populated() {
        let r = PipelineRule::TrimExtraSeparator { segment: "PV1".into(), after_field: 2 };
        assert_eq!(apply_rule(b"PV1|1|E||ICU^01^A\r", &r), b"PV1|1|E|ICU^01^A\r".to_vec());
        assert_eq!(apply_rule(b"PV1|1|E|ER^1^A\r", &r), b"PV1|1|E|ER^1^A\r".to_vec());
        assert_eq!(apply_rule(b"PV1|1|E||\r", &r), b"PV1|1|E||\r".to_vec());
    }

    #[test]
    fn sanitize_protects_structure() {
        let raw = b"MSH|^~\\&|A\rOBX|1|TX|N||a | b||||||F\r";
        // Brushing MSH-1/MSH-2 does nothing.
        assert!(sanitize_span(raw, 0, 9).is_err());
        // Brushing the segment-name separator does nothing.
        assert!(sanitize_span(raw, 14, 15).is_err());
        let stray = raw.iter().enumerate().filter(|(_, &b)| b == b'|').map(|(i, _)| i).nth(7).unwrap_or(0);
        let out = sanitize_span(raw, stray, stray + 1).unwrap_or_default();
        assert_eq!(out, b"MSH|^~\\&|A\rOBX|1|TX|N||a \\F\\ b||||||F\r".to_vec());
        assert!(sanitize_span(raw, 5, 5).is_err());
    }

    #[test]
    fn transcode_only_inside_payload() {
        let out = transcode_win1252(b"\x0bOBX|1|\x91a\x92 \x93b\x94 \x96\r\x1c\x0d");
        assert_eq!(out, b"\x0bOBX|1|'a' \"b\" -\r\x1c\x0d".to_vec());
    }
}
