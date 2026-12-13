//! X-Ray segment dictionary: human-readable labels for the v1 schema.

/// Human label for a segment name.
pub fn segment_label(segment: &str) -> &'static str {
    match segment {
        "MSH" => "Message Header",
        "EVN" => "Event Type",
        "PID" => "Patient Identification",
        "PV1" => "Patient Visit",
        "ORC" => "Common Order",
        "OBR" => "Observation Request",
        "OBX" => "Observation Result",
        "NTE" => "Notes and Comments",
        "MSA" => "Message Acknowledgment",
        "MRG" => "Patient Merge Info",
        "ERR" => "Error Detail",
        "AL1" => "Allergy Info",
        s if is_z_segment(s) => "Proprietary Vendor Extension (Z-Segment)",
        _ => "Unknown Segment",
    }
}

/// True for `Z**` proprietary segments.
pub fn is_z_segment(segment: &str) -> bool {
    segment.len() == 3 && segment.starts_with('Z')
}

/// Human label for `segment`-`field`, if it is in the v1 dictionary.
pub fn field_label(segment: &str, field: u16) -> Option<&'static str> {
    let label = match (segment, field) {
        ("MSH", 1) => "Field Separator",
        ("MSH", 2) => "Encoding Characters",
        ("MSH", 3) => "Sending Application",
        ("MSH", 4) => "Sending Facility",
        ("MSH", 5) => "Receiving Application",
        ("MSH", 6) => "Receiving Facility",
        ("MSH", 7) => "Date/Time of Message",
        ("MSH", 8) => "Security",
        ("MSH", 9) => "Message Type",
        ("MSH", 10) => "Message Control ID",
        ("MSH", 11) => "Processing ID",
        ("MSH", 12) => "Version ID",
        ("MSH", 13) => "Sequence Number",
        ("MSH", 14) => "Continuation Pointer",
        ("MSH", 15) => "Accept Acknowledgment Type",
        ("MSH", 16) => "Application Acknowledgment Type",
        ("MSH", 17) => "Country Code",
        ("MSH", 18) => "Character Set",
        ("EVN", 1) => "Event Type Code",
        ("EVN", 2) => "Recorded Date/Time",
        ("PID", 1) => "Set ID",
        ("PID", 3) => "Patient ID (MRN)",
        ("PID", 5) => "Patient Name",
        ("PID", 7) => "Date of Birth",
        ("PID", 8) => "Administrative Sex",
        ("PID", 11) => "Home Address",
        ("PID", 13) => "Home Phone",
        ("PID", 18) => "Account Number",
        ("PID", 19) => "National ID",
        ("PV1", 1) => "Set ID",
        ("PV1", 2) => "Patient Class",
        ("PV1", 3) => "Assigned Location (Ward/Room/Bed)",
        ("PV1", 4) => "Admission Type",
        ("PV1", 7) => "Attending Clinician",
        ("PV1", 10) => "Hospital Service",
        ("PV1", 14) => "Admit Source",
        ("PV1", 19) => "Visit Number",
        ("PV1", 44) => "Admit Date/Time",
        ("PV1", 45) => "Discharge Date/Time",
        ("ORC", 1) => "Order Control",
        ("ORC", 2) => "Placer Order Number",
        ("ORC", 3) => "Filler Order Number",
        ("ORC", 4) => "Order Group ID",
        ("ORC", 5) => "Order Status",
        ("ORC", 9) => "Transaction Date/Time",
        ("ORC", 12) => "Ordering Clinician",
        ("OBR", 1) => "Set ID",
        ("OBR", 2) => "Placer Order ID",
        ("OBR", 3) => "Filler Order ID",
        ("OBR", 4) => "Universal Service ID",
        ("OBR", 7) => "Observation Date/Time",
        ("OBR", 16) => "Ordering Clinician",
        ("OBR", 22) => "Status Change Date/Time",
        ("OBR", 25) => "Result Status",
        ("OBX", 1) => "Set ID",
        ("OBX", 2) => "Value Type",
        ("OBX", 3) => "Observation Identifier",
        ("OBX", 4) => "Observation Sub-ID",
        ("OBX", 5) => "Observation Value",
        ("OBX", 6) => "Units",
        ("OBX", 7) => "Reference Range",
        ("OBX", 8) => "Abnormal Flags",
        ("OBX", 11) => "Result Status",
        ("NTE", 1) => "Set ID",
        ("NTE", 3) => "Comment",
        ("MSA", 1) => "Acknowledgment Code",
        ("MSA", 2) => "Message Control ID",
        ("MSA", 3) => "Text Message",
        ("MRG", 1) => "Prior Patient ID",
        ("MRG", 3) => "Prior Account ID",
        ("MRG", 4) => "Prior Patient ID (Legacy)",
        ("MRG", 7) => "Prior Patient Name",
        ("ERR", 1) => "Error Code Location",
        ("ERR", 2) => "Error Location",
        ("ERR", 3) => "Error Code",
        ("ERR", 4) => "Error Severity",
        ("ERR", 7) => "Diagnostic Note",
        ("ERR", 8) => "Human Error Message",
        ("AL1", 1) => "Set ID",
        ("AL1", 2) => "Allergy Category",
        ("AL1", 3) => "Allergen",
        ("AL1", 4) => "Reaction Severity",
        (s, _) if is_z_segment(s) => "Proprietary Vendor Extension (Z-Segment)",
        _ => return None,
    };
    Some(label)
}

/// Field label, falling back to a generic "Unmapped Field".
pub fn field_label_or_generic(segment: &str, field: u16) -> String {
    match field_label(segment, field) {
        Some(l) => l.to_string(),
        None => "Unmapped Field".to_string(),
    }
}

/// Human label for a component within a field.
pub fn component_label(segment: &str, field: u16, component: u16) -> Option<&'static str> {
    let label = match (segment, field, component) {
        ("MSH", 9, 1) => "Message Code",
        ("MSH", 9, 2) => "Trigger Event",
        ("PID", 3, 1) => "ID Number",
        ("PID", 3, 4) => "Assigning Authority",
        ("PID", 3, 5) => "Identifier Type",
        ("PID", 5, 1) => "Family Name",
        ("PID", 5, 2) => "Given Name",
        ("PV1", 3, 1) => "Ward",
        ("PV1", 3, 2) => "Room",
        ("PV1", 3, 3) => "Bed",
        ("OBX", 3, 1) => "Identifier",
        ("OBX", 3, 2) => "Text",
        ("OBX", 3, 3) => "Coding System",
        _ => return None,
    };
    Some(label)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dictionary_covers_v1_schema() {
        for f in 1..=18 {
            assert!(field_label("MSH", f).is_some(), "MSH-{f}");
        }
        for (seg, fields) in [
            ("EVN", &[1u16, 2][..]),
            ("PID", &[1, 3, 5, 7, 8]),
            ("PV1", &[1, 2, 3, 4, 19]),
            ("ORC", &[1, 2, 3, 5]),
            ("OBR", &[1, 4, 7, 25]),
            ("OBX", &[1, 2, 3, 4, 5, 6, 7, 8, 11]),
            ("NTE", &[1, 3]),
            ("MSA", &[1, 2, 3]),
        ] {
            for &f in fields {
                assert!(field_label(seg, f).is_some(), "{seg}-{f}");
            }
        }
        assert_eq!(
            field_label("ZPD", 3),
            Some("Proprietary Vendor Extension (Z-Segment)")
        );
        assert_eq!(segment_label("ZXY"), "Proprietary Vendor Extension (Z-Segment)");
        assert_eq!(field_label("PID", 99), None);
        assert_eq!(field_label_or_generic("PID", 99), "Unmapped Field");
    }

    #[test]
    fn dictionary_covers_stage3_extended_schema() {
        for (seg, expected) in [
            ("MRG", "Patient Merge Info"),
            ("ERR", "Error Detail"),
            ("AL1", "Allergy Info"),
        ] {
            assert_eq!(segment_label(seg), expected);
        }
        for (seg, fields) in [
            ("MRG", &[1u16, 3, 4, 7][..]),
            ("ERR", &[1, 2, 3, 4, 7, 8]),
            ("AL1", &[1, 2, 3, 4]),
            ("PID", &[11, 13, 18, 19]),
            ("PV1", &[7, 10, 14, 44, 45]),
            ("ORC", &[4, 9, 12]),
            ("OBR", &[2, 3, 16, 22]),
        ] {
            for &f in fields {
                assert!(field_label(seg, f).is_some(), "{seg}-{f}");
            }
        }
    }
}
