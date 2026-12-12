//! Hand-rolled, panic-free, error-recovering `&[u8]` scanner for MLLP-framed
//! HL7 v2 messages.
//!
//! * Never indexes without bounds checks; malformed input yields diagnostics,
//!   never panics.
//! * Delimiters are read dynamically from `MSH-1` / `MSH-2`.
//! * **MSH off-by-one:** `MSH-1` *is* the field separator byte (offset 3),
//!   `MSH-2` is the encoding characters, and `MSH-3` is the first field after
//!   the second separator. Every other segment numbers fields from 1 after its
//!   first separator.

use std::fmt::Write as _;

use crate::codes;
use crate::dictionary;
use crate::types::{
    Delimiters, Diagnostic, MessageHeader, ParsedMessage, SegmentInfo, Severity, TokenSpan,
};

/// MLLP start block (VT).
pub const VT: u8 = 0x0B;
/// MLLP end block (FS).
pub const FS: u8 = 0x1C;
/// Carriage return: HL7 segment terminator and final MLLP byte.
pub const CR: u8 = 0x0D;
/// Line feed (tolerated as a segment terminator for pasted text).
pub const LF: u8 = 0x0A;

const MAX_BYTE_DIAGNOSTICS: usize = 32;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FieldLayout {
    pub index: u16,
    pub start: usize,
    pub end: usize,
}

impl FieldLayout {
    pub fn is_empty(&self) -> bool {
        self.end <= self.start
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SegmentLayout {
    pub name: String,
    pub start: usize,
    pub end: usize,
    pub name_end: usize,
    pub fields: Vec<FieldLayout>,
}

impl SegmentLayout {
    pub fn field(&self, index: u16) -> Option<&FieldLayout> {
        self.fields.iter().find(|f| f.index == index)
    }
}

#[derive(Debug, Clone)]
pub(crate) struct Layout {
    pub framed: bool,
    pub mllp_valid: bool,
    pub payload_start: usize,
    pub payload_end: usize,
    pub msh_start: Option<usize>,
    pub enc_end: usize,
    pub delims: Delimiters,
    pub segments: Vec<SegmentLayout>,
    pub diagnostics: Vec<Diagnostic>,
}

impl Layout {
    pub fn msh(&self) -> Option<&SegmentLayout> {
        let s = self.msh_start?;
        self.segments.iter().find(|g| g.start == s)
    }
}

pub(crate) fn to_u32(x: usize) -> u32 {
    u32::try_from(x).unwrap_or(u32::MAX)
}

pub(crate) fn slice(raw: &[u8], start: usize, end: usize) -> &[u8] {
    raw.get(start..end).unwrap_or(&[])
}

fn is_ws(b: u8) -> bool {
    matches!(b, b' ' | b'\t' | CR | LF)
}

fn find_in(raw: &[u8], from: usize, to: usize, needle: u8) -> Option<usize> {
    slice(raw, from, to)
        .iter()
        .position(|&b| b == needle)
        .map(|p| p + from)
}

pub(crate) fn diag(
    code: &str,
    severity: Severity,
    start: usize,
    end: usize,
    segment: &str,
    field_index: u16,
) -> Diagnostic {
    let (summary, fix) = codes::describe(code);
    Diagnostic {
        code: code.to_string(),
        severity,
        byte_start: to_u32(start),
        byte_end: to_u32(end.max(start)),
        segment: segment.to_string(),
        field_index,
        summary: summary.to_string(),
        suggested_fix: fix.to_string(),
    }
}

/// Structural scan: framing, delimiters, segments and field boundaries.
pub(crate) fn scan_layout(raw: &[u8]) -> Layout {
    let len = raw.len();
    let mut diagnostics = Vec::new();
    let framed = raw.first() == Some(&VT);
    let mut payload_start = usize::from(framed);

    let (payload_end, mllp_valid) = match find_in(raw, payload_start, len, FS) {
        Some(i) => {
            let cr_ok = raw.get(i + 1) == Some(&CR);
            if !framed {
                diagnostics.push(diag(
                    codes::MLLP_MISSING_START_BLOCK,
                    Severity::Error,
                    i,
                    (i + 2).min(len),
                    "",
                    0,
                ));
            }
            if !cr_ok {
                diagnostics.push(diag(codes::MLLP_UNTERMINATED, Severity::Error, i, i + 1, "", 0));
            }
            let after = if cr_ok { i + 2 } else { i + 1 };
            if raw
                .get(after..)
                .is_some_and(|rest| rest.iter().any(|&b| !is_ws(b)))
            {
                diagnostics.push(diag(
                    codes::MLLP_TRAILING_BYTES,
                    Severity::Warning,
                    after,
                    len,
                    "",
                    0,
                ));
            }
            (i, framed && cr_ok)
        }
        None => {
            if framed {
                diagnostics.push(diag(
                    codes::MLLP_UNTERMINATED,
                    Severity::Error,
                    len.saturating_sub(1),
                    len,
                    "",
                    0,
                ));
            }
            (len, false)
        }
    };

    while payload_start < payload_end && raw.get(payload_start).is_some_and(|&b| is_ws(b)) {
        payload_start += 1;
    }

    // Segment ranges (CR, LF or CRLF terminated; empty lines skipped).
    let mut ranges: Vec<(usize, usize)> = Vec::new();
    let mut seg_start = payload_start;
    for (off, &b) in slice(raw, payload_start, payload_end).iter().enumerate() {
        let i = payload_start + off;
        if b == CR || b == LF {
            if i > seg_start {
                ranges.push((seg_start, i));
            }
            seg_start = i + 1;
        }
    }
    if seg_start < payload_end {
        ranges.push((seg_start, payload_end));
    }

    // Dynamic delimiters from MSH-1 / MSH-2.
    let mut delims = Delimiters::STANDARD;
    let mut msh_start = None;
    let mut enc_end = payload_start;
    match ranges.first() {
        Some(&(s, e)) => {
            let seg = slice(raw, s, e);
            if seg.starts_with(b"MSH") && e > s + 3 {
                let fsep = raw.get(s + 3).copied().unwrap_or(b'|');
                if fsep.is_ascii_alphanumeric() || is_ws(fsep) || fsep >= 0x80 {
                    diagnostics.push(diag(
                        codes::MALFORMED_MSH,
                        Severity::Error,
                        s,
                        (s + 4).min(e),
                        "MSH",
                        1,
                    ));
                } else {
                    msh_start = Some(s);
                    let enc_stop = find_in(raw, s + 4, e, fsep).unwrap_or(e);
                    let enc = slice(raw, s + 4, enc_stop);
                    delims.field = fsep;
                    if let Some(&c) = enc.first() {
                        delims.component = c;
                    }
                    if let Some(&c) = enc.get(1) {
                        delims.repetition = c;
                    }
                    if let Some(&c) = enc.get(2) {
                        delims.escape = c;
                    }
                    if let Some(&c) = enc.get(3) {
                        delims.subcomponent = c;
                    }
                    enc_end = enc_stop;
                    if !delims.is_standard() || enc.len() != 4 {
                        let mut d = diag(
                            codes::NON_STANDARD_DELIMITER,
                            Severity::Warning,
                            s + 3,
                            enc_stop,
                            "MSH",
                            1,
                        );
                        d.summary = format!(
                            "Sender declared non-standard delimiters: field '{}' (0x{:02X}), encoding \"{}\" (standard is |^~\\&)",
                            printable(fsep),
                            fsep,
                            enc.iter().map(|&b| printable(b)).collect::<String>()
                        );
                        diagnostics.push(d);
                    }
                }
            } else {
                diagnostics.push(diag(
                    codes::MISSING_MSH,
                    Severity::Error,
                    s,
                    (s + 3).min(e),
                    "",
                    0,
                ));
            }
        }
        None => {
            diagnostics.push(diag(codes::EMPTY_MESSAGE, Severity::Error, 0, len, "", 0));
        }
    }

    let segments = ranges
        .iter()
        .map(|&(s, e)| split_segment(raw, s, e, delims.field, msh_start == Some(s), enc_end))
        .collect();

    Layout {
        framed,
        mllp_valid,
        payload_start,
        payload_end,
        msh_start,
        enc_end,
        delims,
        segments,
        diagnostics,
    }
}

fn split_segment(
    raw: &[u8],
    s: usize,
    e: usize,
    fsep: u8,
    is_msh: bool,
    enc_end: usize,
) -> SegmentLayout {
    let name_end = find_in(raw, s, e, fsep).unwrap_or(e);
    let name = String::from_utf8_lossy(slice(raw, s, name_end)).into_owned();
    let mut fields = Vec::new();
    let (mut idx, mut pos) = if is_msh {
        // MSH-1 is the separator byte itself; MSH-2 runs to the next separator.
        fields.push(FieldLayout { index: 1, start: name_end, end: name_end + 1 });
        fields.push(FieldLayout { index: 2, start: name_end + 1, end: enc_end.max(name_end + 1) });
        (3u16, enc_end.max(name_end + 1))
    } else {
        (1u16, name_end)
    };
    while pos < e {
        let start = pos + 1;
        let end = find_in(raw, start, e, fsep).unwrap_or(e);
        fields.push(FieldLayout { index: idx, start, end });
        idx = idx.saturating_add(1);
        pos = end;
    }
    SegmentLayout { name, start: s, end: e, name_end, fields }
}

fn printable(b: u8) -> char {
    if (0x20..0x7F).contains(&b) {
        b as char
    } else {
        '?'
    }
}

fn push_byte(out: &mut String, b: u8) {
    if (0x20..0x7F).contains(&b) {
        out.push(b as char);
    } else {
        let _ = write!(out, "<0x{b:02X}>");
    }
}

/// Decode HL7 escape sequences into display text. Non-ASCII and control bytes
/// are rendered as `<0xNN>` so encoding lies stay visible.
pub fn decode(bytes: &[u8], d: &Delimiters) -> String {
    let mut out = String::with_capacity(bytes.len());
    let mut i = 0;
    while let Some(&b) = bytes.get(i) {
        if b == d.escape {
            let close = bytes
                .get(i + 1..)
                .and_then(|r| r.iter().position(|&x| x == d.escape));
            if let Some(rel) = close {
                let seq = slice(bytes, i + 1, i + 1 + rel);
                match seq {
                    b"F" => push_byte(&mut out, d.field),
                    b"S" => push_byte(&mut out, d.component),
                    b"R" => push_byte(&mut out, d.repetition),
                    b"E" => push_byte(&mut out, d.escape),
                    b"T" => push_byte(&mut out, d.subcomponent),
                    b".br" => out.push(' '),
                    s if s.first() == Some(&b'X') => {
                        let _ = write!(out, "<0x{}>", String::from_utf8_lossy(slice(s, 1, s.len())));
                    }
                    s => {
                        push_byte(&mut out, d.escape);
                        for &c in s {
                            push_byte(&mut out, c);
                        }
                        push_byte(&mut out, d.escape);
                    }
                }
                i += rel + 2;
                continue;
            }
        }
        push_byte(&mut out, b);
        i += 1;
    }
    out
}

fn split_on(bytes: &[u8], sep: u8) -> Vec<&[u8]> {
    bytes.split(|&b| b == sep).collect()
}

fn format_date(text: &str) -> Option<String> {
    let digits: String = text.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.len() < 8 {
        return None;
    }
    let part = |s: usize, e: usize| digits.get(s..e).unwrap_or("");
    let mut out = format!("{}-{}-{}", part(0, 4), part(4, 6), part(6, 8));
    if digits.len() >= 12 {
        let _ = write!(out, " {}:{}", part(8, 10), part(10, 12));
    }
    if digits.len() >= 14 {
        let _ = write!(out, ":{}", part(12, 14));
    }
    Some(out)
}

fn coded(text: &str, table: &[(&str, &str)]) -> String {
    match table.iter().find(|(k, _)| *k == text) {
        Some((_, v)) => format!("{v} ({text})"),
        None => text.to_string(),
    }
}

fn format_field(raw: &[u8], segment: &str, f: &FieldLayout, d: &Delimiters) -> String {
    let bytes = slice(raw, f.start, f.end);
    let comps = split_on(bytes, d.component);
    let comp = |i: usize| comps.get(i).map(|c| decode(c, d)).unwrap_or_default();
    let plain = || decode(bytes, d);
    match (segment, f.index) {
        ("MSH", 1) => {
            let b = bytes.first().copied().unwrap_or(0);
            format!("'{}' (0x{:02X}) field separator", printable(b), b)
        }
        ("MSH", 2) => {
            let c = |i: usize| bytes.get(i).map(|&b| printable(b).to_string()).unwrap_or_else(|| "∅".into());
            format!(
                "component {} · repetition {} · escape {} · subcomponent {}",
                c(0),
                c(1),
                c(2),
                c(3)
            )
        }
        ("PID", 5) => {
            let (family, given) = (comp(0), comp(1));
            match (family.is_empty(), given.is_empty()) {
                (false, false) => format!("{given} {family}"),
                (false, true) => family,
                (true, false) => given,
                (true, true) => plain(),
            }
        }
        ("PID", 7) | ("MSH", 7) | ("EVN", 2) | ("OBR", 7) => {
            let p = plain();
            format_date(&p).unwrap_or(p)
        }
        ("PID", 8) => coded(&plain(), &[("M", "Male"), ("F", "Female"), ("O", "Other"), ("U", "Unknown")]),
        ("PV1", 2) => coded(
            &plain(),
            &[("E", "Emergency"), ("I", "Inpatient"), ("O", "Outpatient"), ("P", "Preadmit")],
        ),
        ("PV1", 3) if comps.len() > 1 => {
            format!("Ward {} · Room {} · Bed {}", comp(0), comp(1), comp(2))
        }
        ("OBX", 11) | ("OBR", 25) => coded(
            &plain(),
            &[
                ("F", "Final"),
                ("P", "Preliminary"),
                ("C", "Corrected"),
                ("X", "Cannot obtain"),
                ("R", "Not verified"),
                ("I", "Pending"),
            ],
        ),
        ("MSA", 1) => coded(
            &plain(),
            &[
                ("AA", "Application Accept"),
                ("AE", "Application Error"),
                ("AR", "Application Reject"),
            ],
        ),
        _ => plain(),
    }
}

fn is_status_code(bytes: &[u8]) -> bool {
    matches!(bytes, [c] if b"FPCXRIDWSONU".contains(c))
}

fn locate(layout: &Layout, offset: usize) -> (String, u16) {
    for seg in &layout.segments {
        if offset >= seg.start && offset < seg.end {
            let field = seg
                .fields
                .iter()
                .find(|f| offset >= f.start && offset < f.end.max(f.start + 1))
                .map(|f| f.index)
                .unwrap_or(0);
            return (seg.name.clone(), field);
        }
    }
    (String::new(), 0)
}

fn semantic_checks(raw: &[u8], layout: &Layout, header: &MessageHeader, out: &mut Vec<Diagnostic>) {
    let d = &layout.delims;

    if let Some(msh) = layout.msh() {
        for (idx, code) in [(9u16, codes::MISSING_MESSAGE_TYPE), (10, codes::MISSING_CONTROL_ID)] {
            let empty = msh.field(idx).is_none_or(|f| f.is_empty());
            if empty {
                let (s, e) = match msh.field(idx) {
                    Some(f) => (f.start.saturating_sub(1), (f.end + 1).min(msh.end)),
                    None => (msh.start, msh.name_end),
                };
                out.push(diag(code, Severity::Error, s, e, "MSH", idx));
            }
        }
    }

    // Segment-name sanity.
    for seg in &layout.segments {
        let nb = slice(raw, seg.start, seg.name_end);
        let ok = nb.len() == 3 && nb.iter().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit());
        if !ok {
            out.push(diag(
                codes::MALFORMED_SEGMENT_NAME,
                Severity::Warning,
                seg.start,
                seg.name_end.max(seg.start + 1).min(seg.end),
                &seg.name,
                0,
            ));
        }
    }

    // PID-3 Patient ID.
    match layout.segments.iter().find(|s| s.name == "PID") {
        Some(pid) => {
            let f3 = pid.field(3);
            if f3.is_none_or(|f| f.is_empty()) {
                let (s, e) = match f3 {
                    Some(f) => (f.start.saturating_sub(1), (f.end + 1).min(pid.end)),
                    None => (pid.start, pid.name_end),
                };
                out.push(diag(codes::MISSING_PATIENT_ID, Severity::Error, s, e, "PID", 3));
            }
        }
        None => {
            let mt = header.message_type.as_str();
            if mt.starts_with("ADT") || mt.starts_with("ORU") {
                if let Some(msh) = layout.msh() {
                    out.push(diag(
                        codes::MISSING_PATIENT_ID,
                        Severity::Error,
                        msh.start,
                        msh.name_end,
                        "PID",
                        3,
                    ));
                }
            }
        }
    }

    for seg in &layout.segments {
        match seg.name.as_str() {
            "OBX" => check_obx_free_text(raw, seg, out),
            "PV1" => {
                let f3 = seg.field(3);
                let f4 = seg.field(4);
                let drift = f3.is_some_and(|f| f.is_empty())
                    && f4.is_some_and(|f| slice(raw, f.start, f.end).contains(&d.component));
                if let (true, Some(f)) = (drift, f3) {
                    out.push(diag(
                        codes::SCHEMA_DRIFT_EXTRA_SEP,
                        Severity::Error,
                        f.start.saturating_sub(1),
                        (f.end + 1).min(seg.end),
                        "PV1",
                        3,
                    ));
                }
            }
            n if dictionary::is_z_segment(n) => {
                out.push(diag(
                    codes::PROPRIETARY_Z_SEGMENT,
                    Severity::Info,
                    seg.start,
                    seg.end,
                    n,
                    0,
                ));
            }
            _ => {}
        }
    }

    // Character set honesty (MSH-18).
    let charset = header.charset.trim().to_ascii_uppercase();
    let payload = slice(raw, layout.payload_start, layout.payload_end);
    if charset.is_empty() || charset == "ASCII" {
        let mut count = 0;
        for (off, &b) in payload.iter().enumerate() {
            if b >= 0x80 && count < MAX_BYTE_DIAGNOSTICS {
                let at = layout.payload_start + off;
                let (seg, field) = locate(layout, at);
                let mut dg = diag(codes::INVALID_ASCII_BYTE, Severity::Error, at, at + 1, &seg, field);
                dg.summary = format!(
                    "Byte 0x{b:02X} at offset {at} in a message that declares MSH-18 = ASCII{}",
                    win1252_hint(b)
                );
                out.push(dg);
                count += 1;
            }
        }
    } else if charset.contains("UTF-8") || charset.contains("UTF8") {
        let mut off = 0usize;
        let mut count = 0;
        for chunk in payload.utf8_chunks() {
            off += chunk.valid().len();
            let bad = chunk.invalid().len();
            if bad > 0 && count < MAX_BYTE_DIAGNOSTICS {
                let at = layout.payload_start + off;
                let (seg, field) = locate(layout, at);
                out.push(diag(codes::INVALID_UTF8_BYTE, Severity::Error, at, at + bad, &seg, field));
                count += 1;
            }
            off += bad;
        }
    }
}

fn win1252_hint(b: u8) -> &'static str {
    match b {
        0x91 => " (Windows-1252 left single quote)",
        0x92 => " (Windows-1252 right single quote / apostrophe)",
        0x93 => " (Windows-1252 left double quote)",
        0x94 => " (Windows-1252 right double quote)",
        0x96 => " (Windows-1252 en dash)",
        0x97 => " (Windows-1252 em dash)",
        _ => "",
    }
}

/// Detect raw field separators typed into `OBX-5` free text.
///
/// Signature: `OBX-11` (Result Status) is empty, a valid status code appears
/// `k` fields later, and fields `OBX-6..OBX-(5+k)` hold the spilled text. The
/// `k` separators terminating `OBX-5..OBX-(5+k-1)` are the stray ones.
fn check_obx_free_text(raw: &[u8], seg: &SegmentLayout, out: &mut Vec<Diagnostic>) {
    let last = seg
        .fields
        .iter()
        .filter(|f| !f.is_empty())
        .map(|f| f.index)
        .max()
        .unwrap_or(0);
    if last <= 11 {
        return;
    }
    let k = last - 11;
    if k > 4 {
        return;
    }
    let status_ok = seg
        .field(last)
        .is_some_and(|f| is_status_code(slice(raw, f.start, f.end)));
    let f11_empty = seg.field(11).is_none_or(|f| f.is_empty());
    let text_ok = (5..=5 + k).all(|i| seg.field(i).is_some_and(|f| !f.is_empty()));
    if !(status_ok && f11_empty && text_ok) {
        return;
    }
    for i in 5..5 + k {
        if let Some(f) = seg.field(i) {
            let mut dg = diag(codes::UNESCAPED_FIELD_SEP, Severity::Error, f.end, f.end + 1, "OBX", 5);
            dg.summary = format!(
                "Unescaped field separator at offset {} inside OBX-5 free text pushes Result Status from OBX-11 to OBX-{}",
                f.end, last
            );
            out.push(dg);
        }
    }
}

/// Parse raw bytes (optionally MLLP framed) into tokens and diagnostics.
pub fn parse(raw: &[u8]) -> ParsedMessage {
    let layout = scan_layout(raw);
    let d = layout.delims;
    let mut tokens = Vec::new();
    let mut segments = Vec::new();

    for (si, seg) in layout.segments.iter().enumerate() {
        let si16 = u16::try_from(si).unwrap_or(u16::MAX);
        let is_msh = layout.msh_start == Some(seg.start);
        let seg_label = dictionary::segment_label(&seg.name);
        segments.push(SegmentInfo {
            name: seg.name.clone(),
            index: si16,
            start_byte: to_u32(seg.start),
            end_byte: to_u32(seg.end),
            label: seg_label.to_string(),
        });
        tokens.push(TokenSpan {
            start_byte: to_u32(seg.start),
            end_byte: to_u32(seg.name_end),
            segment: seg.name.clone(),
            segment_index: si16,
            field_index: 0,
            component_index: 0,
            label: seg_label.to_string(),
            display_value: seg.name.clone(),
            severity: Severity::Ok,
        });
        for f in &seg.fields {
            if f.is_empty() {
                continue;
            }
            tokens.push(TokenSpan {
                start_byte: to_u32(f.start),
                end_byte: to_u32(f.end),
                segment: seg.name.clone(),
                segment_index: si16,
                field_index: f.index,
                component_index: 0,
                label: dictionary::field_label_or_generic(&seg.name, f.index),
                display_value: format_field(raw, &seg.name, f, &d),
                severity: Severity::Ok,
            });
            if is_msh && f.index <= 2 {
                continue;
            }
            let bytes = slice(raw, f.start, f.end);
            if !bytes.contains(&d.component) {
                continue;
            }
            let mut cs = f.start;
            for (ci, comp) in split_on(bytes, d.component).iter().enumerate() {
                let ce = cs + comp.len();
                let cidx = u16::try_from(ci + 1).unwrap_or(u16::MAX);
                if !comp.is_empty() {
                    let label = match dictionary::component_label(&seg.name, f.index, cidx) {
                        Some(l) => l.to_string(),
                        None => format!("Component {cidx}"),
                    };
                    tokens.push(TokenSpan {
                        start_byte: to_u32(cs),
                        end_byte: to_u32(ce),
                        segment: seg.name.clone(),
                        segment_index: si16,
                        field_index: f.index,
                        component_index: cidx,
                        label,
                        display_value: decode(comp, &d),
                        severity: Severity::Ok,
                    });
                }
                cs = ce + 1;
            }
        }
    }

    let header = build_header(raw, &layout);
    let mut diagnostics = layout.diagnostics.clone();
    semantic_checks(raw, &layout, &header, &mut diagnostics);

    for t in &mut tokens {
        for dg in &diagnostics {
            let de = dg.byte_end.max(dg.byte_start + 1);
            if t.start_byte < de && dg.byte_start < t.end_byte && dg.severity > t.severity {
                t.severity = dg.severity;
            }
        }
    }

    ParsedMessage {
        raw_hex: raw.to_vec(),
        mllp_framed: layout.framed,
        mllp_valid: layout.mllp_valid,
        payload_start: to_u32(layout.payload_start),
        payload_end: to_u32(layout.payload_end),
        delimiters: d,
        message_type: header.message_type.clone(),
        control_id: header.control_id.clone(),
        header,
        segments,
        tokens,
        diagnostics,
    }
}

fn build_header(raw: &[u8], layout: &Layout) -> MessageHeader {
    let d = layout.delims;
    let Some(msh) = layout.msh() else {
        return MessageHeader::default();
    };
    let get = |idx: u16| {
        msh.field(idx)
            .map(|f| decode(slice(raw, f.start, f.end), &d))
            .unwrap_or_default()
    };
    let message_type = msh
        .field(9)
        .map(|f| {
            slice(raw, f.start, f.end)
                .iter()
                .map(|&b| if b == d.component { '^' } else { printable(b) })
                .collect::<String>()
        })
        .unwrap_or_default();
    MessageHeader {
        sending_application: get(3),
        sending_facility: get(4),
        receiving_application: get(5),
        receiving_facility: get(6),
        timestamp: get(7),
        message_type,
        control_id: get(10),
        version: get(12),
        charset: get(18),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tok<'a>(p: &'a ParsedMessage, seg: &str, field: u16) -> &'a TokenSpan {
        p.field_token(seg, field)
            .unwrap_or_else(|| panic!("missing token {seg}-{field}"))
    }

    fn text(p: &ParsedMessage, t: &TokenSpan) -> String {
        String::from_utf8_lossy(slice(&p.raw_hex, t.start_byte as usize, t.end_byte as usize)).into_owned()
    }

    #[test]
    fn msh_off_by_one_standard() {
        let p = parse(b"MSH|^~\\&|SEND_APP|FAC|RCV|RFAC|20260101||ADT^A01|C1|P|2.5.1\rPID|1||MRN-1\r");
        let m1 = tok(&p, "MSH", 1);
        assert_eq!((m1.start_byte, m1.end_byte), (3, 4));
        assert_eq!(text(&p, m1), "|");
        let m2 = tok(&p, "MSH", 2);
        assert_eq!(text(&p, m2), "^~\\&");
        assert_eq!(m2.label, "Encoding Characters");
        let m3 = tok(&p, "MSH", 3);
        assert_eq!(text(&p, m3), "SEND_APP");
        assert_eq!(m3.label, "Sending Application");
        assert_eq!(text(&p, tok(&p, "MSH", 9)), "ADT^A01");
        assert_eq!(text(&p, tok(&p, "MSH", 10)), "C1");
        // Non-MSH segments are 1-indexed after the first separator.
        assert_eq!(text(&p, tok(&p, "PID", 1)), "1");
        assert_eq!(text(&p, tok(&p, "PID", 3)), "MRN-1");
        assert!(p.field_token("PID", 2).is_none(), "PID-2 is empty");
    }

    #[test]
    fn msh_off_by_one_custom_delimiter() {
        let p = parse(b"MSH#^~\\&#APP#FAC\rPID#1##X\r");
        assert_eq!(p.delimiters.field, b'#');
        assert_eq!(text(&p, tok(&p, "MSH", 1)), "#");
        assert_eq!(text(&p, tok(&p, "MSH", 3)), "APP");
        assert_eq!(text(&p, tok(&p, "PID", 3)), "X");
        assert!(p.has_code(codes::NON_STANDARD_DELIMITER));
    }

    #[test]
    fn never_panics_on_garbage() {
        let inputs: [&[u8]; 12] = [
            b"",
            b"\x0b",
            b"\x1c\x0d",
            b"MSH",
            b"MSH|",
            b"MSH|^",
            b"MSHA^~\\&",
            b"\x0bMSH|^~\\&|\x1c",
            b"\xff\xfe\x00\x92",
            b"\r\r\n\n",
            b"PID|1||\x92",
            b"MSH|^~\\&|\\X\\|\\",
        ];
        for i in inputs {
            let p = parse(i);
            for t in &p.tokens {
                assert!(t.start_byte <= t.end_byte && (t.end_byte as usize) <= i.len());
            }
            for d in &p.diagnostics {
                assert!(d.byte_start <= d.byte_end && (d.byte_end as usize) <= i.len().max(1));
            }
        }
        // Deterministic pseudo-random fuzz.
        let mut rng = crate::prng::SplitMix64::new(7);
        let alphabet = b"MSHPIDOBX|^~\\&#\r\n\x0b\x1c\x92AZ09 ";
        for _ in 0..2000 {
            let len = rng.below(64) as usize;
            let buf: Vec<u8> = (0..len)
                .map(|_| *rng.pick(alphabet).unwrap_or(&b'A'))
                .collect();
            let mut with_msh = b"MSH|^~\\&|".to_vec();
            with_msh.extend_from_slice(&buf);
            let _ = parse(&buf);
            let _ = parse(&with_msh);
        }
    }

    #[test]
    fn crlf_and_lf_tolerated() {
        let p = parse(b"MSH|^~\\&|A\r\nPID|1||M\n");
        assert_eq!(p.segments.len(), 2);
        assert_eq!(p.segments[1].name, "PID");
    }

    #[test]
    fn name_and_date_display() {
        let p = parse(b"MSH|^~\\&|A|B|C|D|20261212021400||ADT^A01|X|P|2.5.1\rPID|1||M||VANCE^ELENA||19880314|F\rPV1|1|E|ER^04^A\r");
        assert_eq!(tok(&p, "PID", 5).display_value, "ELENA VANCE");
        assert_eq!(tok(&p, "PID", 7).display_value, "1988-03-14");
        assert_eq!(tok(&p, "MSH", 7).display_value, "2026-12-12 02:14:00");
        assert_eq!(tok(&p, "PID", 8).display_value, "Female (F)");
        assert_eq!(tok(&p, "PV1", 3).display_value, "Ward ER · Room 04 · Bed A");
        let given = p
            .tokens
            .iter()
            .find(|t| t.segment == "PID" && t.field_index == 5 && t.component_index == 2)
            .map(|t| t.label.as_str());
        assert_eq!(given, Some("Given Name"));
    }

    #[test]
    fn escape_sequences_decode() {
        let d = Delimiters::STANDARD;
        assert_eq!(decode(b"a \\F\\ b", &d), "a | b");
        assert_eq!(decode(b"x\\S\\y\\T\\z\\E\\", &d), "x^y&z\\");
        assert_eq!(decode(b"it\x92s", &d), "it<0x92>s");
        assert_eq!(decode(b"dangling\\", &d), "dangling\\");
    }
}
