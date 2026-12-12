# ADR 0003: SplitMix64 with a local-date seed

**Status:** accepted

**Context.** Shifts must be reproducible for tests, and the Daily shift must be identical for everyone on the same day.

**Decision.** All randomness comes from SplitMix64 inside `hl7-core`; nothing reads a clock or OS entropy. The Daily seed is
derived from the player's **local** `YYYY-MM-DD` date (FNV-1a hashed, then mixed). The date is read once per page load in
the UI and passed in as a string.

**Consequences.** Headless bots and the determinism tests can assert identical hashes for identical inputs. A player in a
different time zone gets a different "today", by design (the research's UTC option was rejected). Midnight rollover during a
session does not change the current run.
