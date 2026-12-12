//! `MSA` ACK / NACK generation.

use crate::codes;
use crate::types::ParsedMessage;

/// HL7 acknowledgment codes.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AckCode {
    AA,
    AE,
    AR,
}

impl AckCode {
    pub fn as_str(self) -> &'static str {
        match self {
            AckCode::AA => "AA",
            AckCode::AE => "AE",
            AckCode::AR => "AR",
        }
    }
}

/// Strip delimiter / control bytes so free text can't corrupt the ACK.
fn clean(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            '|' | '^' | '~' | '\\' | '&' => ' ',
            c if c.is_ascii_graphic() || c == ' ' => c,
            _ => '?',
        })
        .collect::<String>()
        .trim()
        .to_string()
}

/// Build the `MSA` segment (without trailing CR), e.g. `MSA|AA|MSG1001` or
/// `MSA|AE|MSG1002|MISSING PID-3`.
pub fn msa_segment(code: AckCode, control_id: &str, text: Option<&str>) -> String {
    let ctrl = clean(control_id);
    let ctrl = if ctrl.is_empty() { "UNKNOWN".to_string() } else { ctrl };
    match text.map(clean).filter(|t| !t.is_empty()) {
        Some(t) => format!("MSA|{}|{}|{}", code.as_str(), ctrl, t),
        None => format!("MSA|{}|{}", code.as_str(), ctrl),
    }
}

/// Default `MSA-3` text for a rejection: derived from the first blocking
/// diagnostic.
pub fn default_reject_text(parsed: &ParsedMessage) -> &'static str {
    parsed
        .diagnostics
        .iter()
        .filter(|d| d.severity >= crate::types::Severity::Warning)
        .find(|d| codes::is_unrepairable(&d.code))
        .or_else(|| {
            parsed
                .diagnostics
                .iter()
                .find(|d| d.severity >= crate::types::Severity::Warning)
        })
        .map(|d| codes::ack_text(&d.code))
        .unwrap_or("APPLICATION ERROR")
}

/// Full ACK wire message (standard delimiters, CR-terminated segments).
pub fn build_ack(parsed: &ParsedMessage, code: AckCode, text: Option<&str>) -> String {
    let h = &parsed.header;
    let trigger = h.message_type.split('^').nth(1).unwrap_or("");
    let msh = format!(
        "MSH|^~\\&|{}|{}|{}|{}|{}||ACK^{}|ACK{}|P|{}",
        clean(&h.receiving_application),
        clean(&h.receiving_facility),
        clean(&h.sending_application),
        clean(&h.sending_facility),
        clean(&h.timestamp),
        clean(trigger),
        clean(&parsed.control_id),
        if h.version.is_empty() { "2.5.1".to_string() } else { clean(&h.version) },
    );
    format!("{}\r{}\r", msh, msa_segment(code, &parsed.control_id, text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn msa_formats() {
        assert_eq!(msa_segment(AckCode::AA, "MSG1001", None), "MSA|AA|MSG1001");
        assert_eq!(
            msa_segment(AckCode::AE, "MSG1002", Some("MISSING PID-3")),
            "MSA|AE|MSG1002|MISSING PID-3"
        );
        assert_eq!(msa_segment(AckCode::AE, "", Some("x|y")), "MSA|AE|UNKNOWN|x y");
    }
}
