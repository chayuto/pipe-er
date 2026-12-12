//! Deterministic SplitMix64 PRNG and daily seed derivation.
//!
//! No system clock or OS entropy is ever consulted in `hl7-core`.

/// SplitMix64 (Steele, Lea & Flood 2014). Tiny, fast and fully deterministic.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SplitMix64 {
    state: u64,
}

impl SplitMix64 {
    pub const fn new(seed: u64) -> Self {
        Self { state: seed }
    }

    pub fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// Uniform integer in `0..n` (returns 0 when `n == 0`).
    pub fn below(&mut self, n: u32) -> u32 {
        if n == 0 {
            return 0;
        }
        (((self.next_u64() >> 32) * u64::from(n)) >> 32) as u32
    }

    /// Uniform integer in `lo..=hi`.
    pub fn range(&mut self, lo: u32, hi: u32) -> u32 {
        if hi <= lo {
            return lo;
        }
        lo + self.below(hi - lo + 1)
    }

    /// Pick an element uniformly.
    pub fn pick<'a, T>(&mut self, items: &'a [T]) -> Option<&'a T> {
        let n = u32::try_from(items.len()).unwrap_or(u32::MAX);
        items.get(self.below(n) as usize)
    }

    /// Weighted index selection. Returns 0 for empty / all-zero weights.
    pub fn weighted(&mut self, weights: &[u32]) -> usize {
        let total: u32 = weights.iter().fold(0u32, |a, &w| a.saturating_add(w));
        if total == 0 {
            return 0;
        }
        let mut roll = self.below(total);
        for (i, &w) in weights.iter().enumerate() {
            if roll < w {
                return i;
            }
            roll -= w;
        }
        weights.len().saturating_sub(1)
    }
}

/// 64-bit FNV-1a hash.
pub fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xCBF2_9CE4_8422_2325;
    for &b in bytes {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x0000_0100_0000_01B3);
    }
    h
}

/// Validate a `YYYY-MM-DD` date string (calendar-correct, incl. leap years).
pub fn is_valid_date(date: &str) -> bool {
    let b = date.as_bytes();
    if b.len() != 10 || b.get(4) != Some(&b'-') || b.get(7) != Some(&b'-') {
        return false;
    }
    let num = |s: usize, e: usize| -> Option<u32> {
        let part = b.get(s..e)?;
        let mut v = 0u32;
        for &c in part {
            if !c.is_ascii_digit() {
                return None;
            }
            v = v * 10 + u32::from(c - b'0');
        }
        Some(v)
    };
    let (Some(y), Some(m), Some(d)) = (num(0, 4), num(5, 7), num(8, 10)) else {
        return false;
    };
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let dim = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    y >= 1 && (1..=dim).contains(&d)
}

/// Deterministic seed for the Daily Seeded Shift from a local `YYYY-MM-DD`.
pub fn daily_seed(date: &str) -> Option<u64> {
    if !is_valid_date(date) {
        return None;
    }
    let mut mixer = SplitMix64::new(fnv1a64(date.as_bytes()) ^ 0x5049_5045_5F45_5221);
    Some(mixer.next_u64())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splitmix_reference_vector() {
        // Reference outputs for seed 1234567 (Vigna's splitmix64.c).
        let mut r = SplitMix64::new(1_234_567);
        assert_eq!(r.next_u64(), 6_457_827_717_110_365_317);
        assert_eq!(r.next_u64(), 3_203_168_211_198_807_973);
        assert_eq!(r.next_u64(), 9_817_491_932_198_370_423);
    }

    #[test]
    fn deterministic_and_bounded() {
        let mut a = SplitMix64::new(42);
        let mut b = SplitMix64::new(42);
        for _ in 0..1000 {
            let x = a.below(7);
            assert_eq!(x, b.below(7));
            assert!(x < 7);
        }
        assert_eq!(a.below(0), 0);
        assert_eq!(a.range(5, 5), 5);
        assert_eq!(a.weighted(&[]), 0);
        assert_eq!(a.weighted(&[0, 0]), 0);
        assert_eq!(a.weighted(&[0, 3]), 1);
    }

    #[test]
    fn daily_seed_validation() {
        assert!(daily_seed("2026-12-12").is_some());
        assert_eq!(daily_seed("2026-12-12"), daily_seed("2026-12-12"));
        assert_ne!(daily_seed("2026-12-12"), daily_seed("2026-12-13"));
        assert!(daily_seed("2024-02-29").is_some());
        assert!(daily_seed("2026-02-29").is_none());
        assert!(daily_seed("2026-13-01").is_none());
        assert!(daily_seed("2026-1-01").is_none());
        assert!(daily_seed("not-a-date").is_none());
    }
}
