# Golden HL7 v2 Synthetic Test Fixtures

All fixtures below are 100% synthetic (non-PHI). Segments are separated by `\r` (`0x0D`). MLLP framing wraps messages with `0x0B` (VT) prefix and `0x1C 0x0D` (FS + CR) suffix.

---

## Fixture 1A — Shift 1 Clean `ADT^A01`
**Expected:** Valid MLLP, zero diagnostics, action = `AA` -> generates `MSA|AA|MSG1001`.
```hl7
MSH|^~\&|ER_ADT|PIPE_ER|CORE_ENG|HOSP|20261212021400||ADT^A01|MSG1001|P|2.5.1||||||ASCII
PID|1||MRN-88412^^^HOSP^MR||VANCE^ELENA||19880314|F
PV1|1|E|ER^04^A
```

## Fixture 1B — Shift 1 Missing Required `PID-3` (Patient ID)
**Expected:** Diagnostic `MISSING_PATIENT_ID` on `PID-3`. Action = `AE` -> generates `MSA|AE|MSG1002|MISSING PID-3`.
```hl7
MSH|^~\&|ER_ADT|PIPE_ER|CORE_ENG|HOSP|20261212021530||ADT^A01|MSG1002|P|2.5.1||||||ASCII
PID|1||||KOWALSKI^MARCUS||19791102|M
PV1|1|E|ER^02^B
```

## Fixture 1C — Shift 1 Broken MLLP Framing
**Expected:** Missing trailing `0x1C 0x0D` bytes. Diagnostic `MLLP_UNTERMINATED`. Action = `Quarantine` or `AE`.

---

## Fixture 2A — Shift 2 Unescaped Pipe in `OBX-5`
**Bug:** Raw `|` inside `OBX-5` shifts `dizziness` into `OBX-6` (Units) and pushes `F` out of `OBX-11` (Result Status).
**Expected Diagnostic:** `UNESCAPED_FIELD_SEP` spanning the stray `|` byte inside `OBX-5`.
**Raw Input:**
```hl7
MSH|^~\&|TRIAGE_APP|PIPE_ER|CORE_ENG|HOSP|20261212022210||ORU^R01|MSG2001|P|2.5.1||||||ASCII
PID|1||MRN-90124^^^HOSP^MR||CHEN^LIN||19920719|F
OBX|1|TX|NOTES^TRIAGE NOTE||Patient reports chest pain | dizziness||||||F
```
**Expected Repaired Output (after Sanitizer Brush or `EscapeFreeTextField`):**
```hl7
MSH|^~\&|TRIAGE_APP|PIPE_ER|CORE_ENG|HOSP|20261212022210||ORU^R01|MSG2001|P|2.5.1||||||ASCII
PID|1||MRN-90124^^^HOSP^MR||CHEN^LIN||19920719|F
OBX|1|TX|NOTES^TRIAGE NOTE||Patient reports chest pain \F\ dizziness||||||F
```

---

## Fixture 3A — Shift 3 Dynamic Delimiter Ambush (`MSH#^~\&`)
**Bug:** Legacy analyzer switches `MSH-1` field delimiter from `|` to `#`. Hardcoded pipe splitters fail completely.
**Expected Parser Behavior:** Detect `field = b'#'` at byte offset 3, parse `MSH-3 = "LAB_LEGACY"`, `PID-3 = "MRN-77310^^^HOSP^MR"`, `OBX-5 = "O-"`, emit warning `NON_STANDARD_DELIMITER`.
**Exact MSH prefix bytes:** `4D 53 48 23 5E 7E 5C 26 23` (`MSH#^~\&` immediately followed by `#LAB_LEGACY`).
```hl7
MSH#^~\&&#LAB_LEGACY#PIPE_ER#CORE_ENG#HOSP#20261212023100##ORU^R01#MSG3001#P#2.5.1######ASCII
```
Use the exact raw string below in unit tests (single `&` before `#`):
```text
MSH#^~\&
```
followed directly by:
```text
#LAB_LEGACY#PIPE_ER#CORE_ENG#HOSP#20261212023100##ORU^R01#MSG3001#P#2.5.1######ASCII\r
PID#1##MRN-77310^^^HOSP^MR##PATEL^ARJUN##19840522#M\r
OBX#1#ST#882-1^BLOOD TYPE^LN##O-######F\r
```

---

## Fixture 4A — Shift 4 Encoding Lie (`MSH-18 = ASCII` + Windows-1252 `0x92`)
**Bug:** `MSH-18` declares `ASCII`, but `OBX-5` contains raw byte `0x92` (Windows-1252 right single quotation mark) in `Patient\x92s fever spiked`.
**Expected Diagnostic:** `INVALID_ASCII_BYTE` at exact byte offset of `0x92`.
**Expected Repair (`TranscodeWin1252ToAscii`):** `0x92` -> `0x27` (`'`).
```text
MSH|^~\&|WARD_NOTES|PIPE_ER|CORE_ENG|HOSP|20261212031000||ORU^R01|MSG4001|P|2.5.1||||||ASCII\r
PID|1||MRN-55201^^^HOSP^MR||OKAFOR^AMARA||19950908|F\r
OBX|1|TX|NOTES^PROGRESS||Patient<0x92>s fever spiked overnight||||||F\r
```

---

## Fixture 5A — Shift 5 Boss (Friday 4:58 PM Schema Drift + Z-Segment)
**Bug:** Vendor silently inserts an extra `|` before `PV1-3`, shifting `ICU^01^A` (Assigned Location) into `PV1-4` (Admission Type), and appends undocumented `ZPD`.
**Expected Diagnostic:** `SCHEMA_DRIFT_EXTRA_SEP` on `PV1` empty field 3 + info span `PROPRIETARY_Z_SEGMENT` on `ZPD`.
**Vendor Chat Win Condition:** Player highlights the offending `PV1` separator byte span and invokes `SendVendorReceipt`.
```hl7
MSH|^~\&|VENDOR_EHR|PIPE_ER|CORE_ENG|HOSP|20261212165812||ADT^A01|MSG5001|P|2.5.1||||||ASCII
PID|1||MRN-11904^^^HOSP^MR||SATO^KENJI||19670130|M
PV1|1|E||ICU^01^A
ZPD|1|STAT|NO-CONTRAST|V4.9-HOTFIX
```
