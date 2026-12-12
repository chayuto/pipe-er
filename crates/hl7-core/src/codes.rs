//! Diagnostic codes, human summaries and ACK texts.

pub const EMPTY_MESSAGE: &str = "EMPTY_MESSAGE";
pub const MLLP_UNTERMINATED: &str = "MLLP_UNTERMINATED";
pub const MLLP_MISSING_START_BLOCK: &str = "MLLP_MISSING_START_BLOCK";
pub const MLLP_TRAILING_BYTES: &str = "MLLP_TRAILING_BYTES";
pub const MISSING_MSH: &str = "MISSING_MSH";
pub const MALFORMED_MSH: &str = "MALFORMED_MSH";
pub const NON_STANDARD_DELIMITER: &str = "NON_STANDARD_DELIMITER";
pub const MALFORMED_SEGMENT_NAME: &str = "MALFORMED_SEGMENT_NAME";
pub const MISSING_MESSAGE_TYPE: &str = "MISSING_MESSAGE_TYPE";
pub const MISSING_CONTROL_ID: &str = "MISSING_CONTROL_ID";
pub const MISSING_PATIENT_ID: &str = "MISSING_PATIENT_ID";
pub const UNESCAPED_FIELD_SEP: &str = "UNESCAPED_FIELD_SEP";
pub const INVALID_ASCII_BYTE: &str = "INVALID_ASCII_BYTE";
pub const INVALID_UTF8_BYTE: &str = "INVALID_UTF8_BYTE";
pub const SCHEMA_DRIFT_EXTRA_SEP: &str = "SCHEMA_DRIFT_EXTRA_SEP";
pub const PROPRIETARY_Z_SEGMENT: &str = "PROPRIETARY_Z_SEGMENT";

/// `(summary, suggested_fix)` for a code.
pub fn describe(code: &str) -> (&'static str, &'static str) {
    match code {
        EMPTY_MESSAGE => ("Message is empty", "Ask the sender to retransmit"),
        MLLP_UNTERMINATED => (
            "MLLP frame never closed: missing 0x1C 0x0D trailer",
            "Quarantine or reject (AE); the payload may be truncated",
        ),
        MLLP_MISSING_START_BLOCK => (
            "MLLP frame has a trailer but no 0x0B start block",
            "Reject (AE) and ask the sender to fix framing",
        ),
        MLLP_TRAILING_BYTES => (
            "Unexpected bytes after the MLLP trailer",
            "Check for concatenated or corrupted frames",
        ),
        MISSING_MSH => (
            "Message does not start with an MSH header segment",
            "Reject (AE); nothing downstream can route this",
        ),
        MALFORMED_MSH => (
            "MSH-1 field separator is not a usable delimiter",
            "Reject (AE) and contact the sending system",
        ),
        NON_STANDARD_DELIMITER => (
            "Sender declared non-standard delimiters in MSH-1/MSH-2",
            "Apply NormalizeMshDelimiters before accepting",
        ),
        MALFORMED_SEGMENT_NAME => (
            "Segment name is not three uppercase letters/digits",
            "Inspect for a broken segment terminator",
        ),
        MISSING_MESSAGE_TYPE => ("MSH-9 Message Type is empty", "Reject (AE)"),
        MISSING_CONTROL_ID => (
            "MSH-10 Message Control ID is empty; the ACK cannot be correlated",
            "Reject (AE)",
        ),
        MISSING_PATIENT_ID => (
            "PID-3 Patient ID (MRN) is missing",
            "Reject (AE): a message without an MRN creates phantom patients",
        ),
        UNESCAPED_FIELD_SEP => (
            "Unescaped field separator inside free text shifts every later field",
            "Brush it with the Sanitizer (becomes \\F\\) or apply EscapeFreeTextField",
        ),
        INVALID_ASCII_BYTE => (
            "Byte above 0x7F in a message that declares MSH-18 = ASCII",
            "Apply TranscodeWin1252ToAscii",
        ),
        INVALID_UTF8_BYTE => (
            "Invalid UTF-8 byte sequence in a UTF-8 message",
            "Ask the sender to fix their character encoding",
        ),
        SCHEMA_DRIFT_EXTRA_SEP => (
            "Extra field separator: Assigned Location slid from PV1-3 into PV1-4",
            "Send the vendor a byte-level receipt, then deploy TrimExtraSeparator",
        ),
        PROPRIETARY_Z_SEGMENT => (
            "Proprietary vendor Z-segment (allowed, ignored downstream)",
            "No action required",
        ),
        _ => ("Unknown diagnostic", "Inspect manually"),
    }
}

/// `MSA-3` text used when rejecting a message with this code.
pub fn ack_text(code: &str) -> &'static str {
    match code {
        MISSING_PATIENT_ID => "MISSING PID-3",
        MLLP_UNTERMINATED => "MLLP FRAME UNTERMINATED",
        MLLP_MISSING_START_BLOCK => "MLLP START BLOCK MISSING",
        MISSING_MSH | MALFORMED_MSH => "MALFORMED MSH",
        MISSING_MESSAGE_TYPE => "MISSING MSH-9",
        MISSING_CONTROL_ID => "MISSING MSH-10",
        NON_STANDARD_DELIMITER => "NON-STANDARD DELIMITERS",
        UNESCAPED_FIELD_SEP => "UNESCAPED FIELD SEPARATOR",
        INVALID_ASCII_BYTE | INVALID_UTF8_BYTE => "INVALID CHARACTER ENCODING",
        SCHEMA_DRIFT_EXTRA_SEP => "SCHEMA DRIFT PV1",
        _ => "APPLICATION ERROR",
    }
}

/// Codes that no pipeline rule can repair. Messages carrying these must be
/// rejected (`AE`) or quarantined.
pub fn is_unrepairable(code: &str) -> bool {
    matches!(
        code,
        EMPTY_MESSAGE
            | MLLP_UNTERMINATED
            | MLLP_MISSING_START_BLOCK
            | MISSING_MSH
            | MALFORMED_MSH
            | MISSING_MESSAGE_TYPE
            | MISSING_CONTROL_ID
            | MISSING_PATIENT_ID
            | INVALID_UTF8_BYTE
    )
}
