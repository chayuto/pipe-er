//! Flat, boundary-friendly data types shared with the WASM bridge.

/// Severity used for both tokens and diagnostics.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Severity {
    Ok,
    Info,
    Warning,
    Error,
}

/// The five HL7 v2 delimiters declared by `MSH-1` and `MSH-2`.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Delimiters {
    pub field: u8,
    pub component: u8,
    pub repetition: u8,
    pub escape: u8,
    pub subcomponent: u8,
}

impl Delimiters {
    /// The standard `|^~\&` delimiter set.
    pub const STANDARD: Delimiters = Delimiters {
        field: b'|',
        component: b'^',
        repetition: b'~',
        escape: b'\\',
        subcomponent: b'&',
    };

    /// True when this is exactly the standard `|^~\&` set.
    pub fn is_standard(&self) -> bool {
        *self == Self::STANDARD
    }

    /// True when `b` is one of the five delimiter bytes.
    pub fn is_delimiter(&self, b: u8) -> bool {
        b == self.field
            || b == self.component
            || b == self.repetition
            || b == self.escape
            || b == self.subcomponent
    }
}

impl Default for Delimiters {
    fn default() -> Self {
        Self::STANDARD
    }
}

/// One hoverable span of the raw message, with a human-readable X-Ray label.
///
/// Offsets are byte offsets into the *original* input (including MLLP framing).
/// `field_index == 0` marks the segment-name token. `component_index == 0`
/// marks a whole-field token; components are numbered from 1.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TokenSpan {
    pub start_byte: u32,
    pub end_byte: u32,
    pub segment: String,
    pub segment_index: u16,
    pub field_index: u16,
    pub component_index: u16,
    pub label: String,
    pub display_value: String,
    pub severity: Severity,
}

/// A located problem in the message.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Diagnostic {
    pub code: String,
    pub severity: Severity,
    pub byte_start: u32,
    pub byte_end: u32,
    pub segment: String,
    pub field_index: u16,
    pub summary: String,
    pub suggested_fix: String,
}

/// Segment boundaries for the inspector's row layout.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SegmentInfo {
    pub name: String,
    pub index: u16,
    pub start_byte: u32,
    pub end_byte: u32,
    pub label: String,
}

/// Decoded `MSH` header values.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MessageHeader {
    pub sending_application: String,
    pub sending_facility: String,
    pub receiving_application: String,
    pub receiving_facility: String,
    pub timestamp: String,
    pub message_type: String,
    pub control_id: String,
    pub version: String,
    pub charset: String,
}

/// Result of a single coarse-grained parse.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedMessage {
    /// Original bytes, including optional MLLP framing.
    pub raw_hex: Vec<u8>,
    pub mllp_framed: bool,
    pub mllp_valid: bool,
    pub payload_start: u32,
    pub payload_end: u32,
    pub delimiters: Delimiters,
    pub message_type: String,
    pub control_id: String,
    pub header: MessageHeader,
    pub segments: Vec<SegmentInfo>,
    pub tokens: Vec<TokenSpan>,
    pub diagnostics: Vec<Diagnostic>,
}

impl ParsedMessage {
    /// No `Error` or `Warning` diagnostics (`Info` is allowed).
    pub fn is_clean(&self) -> bool {
        self.diagnostics
            .iter()
            .all(|d| d.severity < Severity::Warning)
    }

    /// True when any diagnostic carries `code`.
    pub fn has_code(&self, code: &str) -> bool {
        self.diagnostics.iter().any(|d| d.code == code)
    }

    /// Diagnostics with the given code.
    pub fn diagnostics_with<'a>(&'a self, code: &'a str) -> impl Iterator<Item = &'a Diagnostic> + 'a {
        self.diagnostics.iter().filter(move |d| d.code == code)
    }

    /// Most specific token covering `byte` (narrowest span wins).
    pub fn token_at(&self, byte: u32) -> Option<&TokenSpan> {
        self.tokens
            .iter()
            .filter(|t| t.start_byte <= byte && byte < t.end_byte)
            .min_by_key(|t| t.end_byte - t.start_byte)
    }

    /// First token for `segment`-`field` (whole field, component 0).
    pub fn field_token(&self, segment: &str, field: u16) -> Option<&TokenSpan> {
        self.tokens
            .iter()
            .find(|t| t.segment == segment && t.field_index == field && t.component_index == 0)
    }
}
