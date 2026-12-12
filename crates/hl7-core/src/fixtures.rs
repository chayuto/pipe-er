//! Golden synthetic fixtures from `docs/FIXTURES.md` (100% non-PHI).

use crate::generator::{BugKind, GeneratedMessage};
use crate::parser::{CR, FS, VT};

/// One golden fixture.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fixture {
    pub id: &'static str,
    pub shift: u8,
    /// Payload (CR-terminated segments) without MLLP framing.
    pub payload: &'static [u8],
    /// Whether the MLLP trailer `0x1C 0x0D` is present.
    pub terminated: bool,
    /// Fully repaired payload, or `None` for poison pills.
    pub canonical: Option<&'static [u8]>,
    pub bugs: &'static [BugKind],
    pub sender: &'static str,
    pub message_type: &'static str,
    pub control_id: &'static str,
    pub patient: &'static str,
    pub ward: &'static str,
}

/// Wrap a payload in MLLP framing (`0x0B` ... `0x1C 0x0D`).
pub fn frame(payload: &[u8]) -> Vec<u8> {
    let mut v = Vec::with_capacity(payload.len() + 3);
    v.push(VT);
    v.extend_from_slice(payload);
    v.extend_from_slice(&[FS, CR]);
    v
}

impl Fixture {
    /// Bytes as they arrive on the wire.
    pub fn wire(&self) -> Vec<u8> {
        if self.terminated {
            frame(self.payload)
        } else {
            let mut v = vec![VT];
            v.extend_from_slice(self.payload);
            v
        }
    }

    /// Canonical repaired wire bytes.
    pub fn canonical_wire(&self) -> Option<Vec<u8>> {
        self.canonical.map(frame)
    }

    pub fn to_generated(&self) -> GeneratedMessage {
        GeneratedMessage {
            bytes: self.wire(),
            canonical: self.canonical_wire(),
            bugs: self.bugs.to_vec(),
            control_id: self.control_id.to_string(),
            sender: self.sender.to_string(),
            message_type: self.message_type.to_string(),
            patient: self.patient.to_string(),
            ward: self.ward.to_string(),
        }
    }
}

pub const F1A: &[u8] = b"MSH|^~\\&|ER_ADT|PIPE_ER|CORE_ENG|HOSP|20261212021400||ADT^A01|MSG1001|P|2.5.1||||||ASCII\r\
PID|1||MRN-88412^^^HOSP^MR||VANCE^ELENA||19880314|F\r\
PV1|1|E|ER^04^A\r";

pub const F1B: &[u8] = b"MSH|^~\\&|ER_ADT|PIPE_ER|CORE_ENG|HOSP|20261212021530||ADT^A01|MSG1002|P|2.5.1||||||ASCII\r\
PID|1||||KOWALSKI^MARCUS||19791102|M\r\
PV1|1|E|ER^02^B\r";

pub const F1C: &[u8] = b"MSH|^~\\&|ER_ADT|PIPE_ER|CORE_ENG|HOSP|20261212021645||ADT^A01|MSG1003|P|2.5.1||||||ASCII\r\
PID|1||MRN-63027^^^HOSP^MR||MORALES^SOFIA||20010417|F\r\
PV1|1|E|ER^06^A\r";

pub const F2A: &[u8] = b"MSH|^~\\&|TRIAGE_APP|PIPE_ER|CORE_ENG|HOSP|20261212022210||ORU^R01|MSG2001|P|2.5.1||||||ASCII\r\
PID|1||MRN-90124^^^HOSP^MR||CHEN^LIN||19920719|F\r\
OBX|1|TX|NOTES^TRIAGE NOTE||Patient reports chest pain | dizziness||||||F\r";

pub const F2A_REPAIRED: &[u8] = b"MSH|^~\\&|TRIAGE_APP|PIPE_ER|CORE_ENG|HOSP|20261212022210||ORU^R01|MSG2001|P|2.5.1||||||ASCII\r\
PID|1||MRN-90124^^^HOSP^MR||CHEN^LIN||19920719|F\r\
OBX|1|TX|NOTES^TRIAGE NOTE||Patient reports chest pain \\F\\ dizziness||||||F\r";

pub const F3A: &[u8] = b"MSH#^~\\&#LAB_LEGACY#PIPE_ER#CORE_ENG#HOSP#20261212023100##ORU^R01#MSG3001#P#2.5.1######ASCII\r\
PID#1##MRN-77310^^^HOSP^MR##PATEL^ARJUN##19840522#M\r\
OBX#1#ST#882-1^BLOOD TYPE^LN##O-######F\r";

pub const F3A_NORMALIZED: &[u8] = b"MSH|^~\\&|LAB_LEGACY|PIPE_ER|CORE_ENG|HOSP|20261212023100||ORU^R01|MSG3001|P|2.5.1||||||ASCII\r\
PID|1||MRN-77310^^^HOSP^MR||PATEL^ARJUN||19840522|M\r\
OBX|1|ST|882-1^BLOOD TYPE^LN||O-||||||F\r";

pub const F4A: &[u8] = b"MSH|^~\\&|WARD_NOTES|PIPE_ER|CORE_ENG|HOSP|20261212031000||ORU^R01|MSG4001|P|2.5.1||||||ASCII\r\
PID|1||MRN-55201^^^HOSP^MR||OKAFOR^AMARA||19950908|F\r\
OBX|1|TX|NOTES^PROGRESS||Patient\x92s fever spiked overnight||||||F\r";

pub const F4A_TRANSCODED: &[u8] = b"MSH|^~\\&|WARD_NOTES|PIPE_ER|CORE_ENG|HOSP|20261212031000||ORU^R01|MSG4001|P|2.5.1||||||ASCII\r\
PID|1||MRN-55201^^^HOSP^MR||OKAFOR^AMARA||19950908|F\r\
OBX|1|TX|NOTES^PROGRESS||Patient's fever spiked overnight||||||F\r";

pub const F5A: &[u8] = b"MSH|^~\\&|VENDOR_EHR|PIPE_ER|CORE_ENG|HOSP|20261212165812||ADT^A01|MSG5001|P|2.5.1||||||ASCII\r\
PID|1||MRN-11904^^^HOSP^MR||SATO^KENJI||19670130|M\r\
PV1|1|E||ICU^01^A\r\
ZPD|1|STAT|NO-CONTRAST|V4.9-HOTFIX\r";

pub const F5A_TRIMMED: &[u8] = b"MSH|^~\\&|VENDOR_EHR|PIPE_ER|CORE_ENG|HOSP|20261212165812||ADT^A01|MSG5001|P|2.5.1||||||ASCII\r\
PID|1||MRN-11904^^^HOSP^MR||SATO^KENJI||19670130|M\r\
PV1|1|E|ICU^01^A\r\
ZPD|1|STAT|NO-CONTRAST|V4.9-HOTFIX\r";

pub const ALL: &[Fixture] = &[
    Fixture {
        id: "1A",
        shift: 1,
        payload: F1A,
        terminated: true,
        canonical: Some(F1A),
        bugs: &[],
        sender: "ER_ADT",
        message_type: "ADT^A01",
        control_id: "MSG1001",
        patient: "ELENA VANCE",
        ward: "ER",
    },
    Fixture {
        id: "1B",
        shift: 1,
        payload: F1B,
        terminated: true,
        canonical: None,
        bugs: &[BugKind::MissingPatientId],
        sender: "ER_ADT",
        message_type: "ADT^A01",
        control_id: "MSG1002",
        patient: "MARCUS KOWALSKI",
        ward: "ER",
    },
    Fixture {
        id: "1C",
        shift: 1,
        payload: F1C,
        terminated: false,
        canonical: None,
        bugs: &[BugKind::MllpUnterminated],
        sender: "ER_ADT",
        message_type: "ADT^A01",
        control_id: "MSG1003",
        patient: "SOFIA MORALES",
        ward: "ER",
    },
    Fixture {
        id: "2A",
        shift: 2,
        payload: F2A,
        terminated: true,
        canonical: Some(F2A_REPAIRED),
        bugs: &[BugKind::UnescapedObx5],
        sender: "TRIAGE_APP",
        message_type: "ORU^R01",
        control_id: "MSG2001",
        patient: "LIN CHEN",
        ward: "PATH",
    },
    Fixture {
        id: "3A",
        shift: 3,
        payload: F3A,
        terminated: true,
        canonical: Some(F3A_NORMALIZED),
        bugs: &[BugKind::CustomDelimiter],
        sender: "LAB_LEGACY",
        message_type: "ORU^R01",
        control_id: "MSG3001",
        patient: "ARJUN PATEL",
        ward: "LAB",
    },
    Fixture {
        id: "4A",
        shift: 4,
        payload: F4A,
        terminated: true,
        canonical: Some(F4A_TRANSCODED),
        bugs: &[BugKind::Win1252Bytes],
        sender: "WARD_NOTES",
        message_type: "ORU^R01",
        control_id: "MSG4001",
        patient: "AMARA OKAFOR",
        ward: "MED",
    },
    Fixture {
        id: "5A",
        shift: 5,
        payload: F5A,
        terminated: true,
        canonical: Some(F5A_TRIMMED),
        bugs: &[BugKind::SchemaDrift],
        sender: "VENDOR_EHR",
        message_type: "ADT^A01",
        control_id: "MSG5001",
        patient: "KENJI SATO",
        ward: "ICU",
    },
];

/// Look up a fixture by id (`"1A"`, `"2A"`, ...).
pub fn get(id: &str) -> Option<&'static Fixture> {
    ALL.iter().find(|f| f.id == id)
}
