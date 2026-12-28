use std::cmp::Ordering;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SemVer {
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
    pub pre: Vec<String>,
}

/// Strip leading `v`/`V` and surrounding whitespace from a version or release tag string.
pub fn normalize_version(raw: &str) -> String {
    let trimmed = raw.trim();
    let stripped = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed);
    stripped.trim().to_string()
}

impl SemVer {
    pub fn parse(raw: &str) -> Option<Self> {
        let normalized = normalize_version(raw);
        if normalized.is_empty() {
            return None;
        }
        let without_build = normalized.split('+').next()?;
        let (core, pre_str) = match without_build.split_once('-') {
            Some((c, p)) => (c.trim(), Some(p)),
            None => (without_build.trim(), None),
        };

        let nums: Vec<&str> = core.split('.').collect();
        if nums.len() < 2 || nums.len() > 3 {
            return None;
        }
        let major = nums[0].parse::<u64>().ok()?;
        let minor = nums[1].parse::<u64>().ok()?;
        let patch = if nums.len() == 3 {
            nums[2].parse::<u64>().ok()?
        } else {
            0
        };

        let mut pre = Vec::new();
        if let Some(s) = pre_str {
            if s.trim().is_empty() {
                return None;
            }
            for part in s.split('.') {
                let p = part.trim();
                if p.is_empty() {
                    return None;
                }
                pre.push(p.to_string());
            }
        }

        Some(Self {
            major,
            minor,
            patch,
            pre,
        })
    }

    pub fn is_newer_than(&self, other: &Self) -> bool {
        self.cmp(other) == Ordering::Greater
    }
}

impl Ord for SemVer {
    fn cmp(&self, other: &Self) -> Ordering {
        let core = (self.major, self.minor, self.patch).cmp(&(other.major, other.minor, other.patch));
        if core != Ordering::Equal {
            return core;
        }
        match (self.pre.is_empty(), other.pre.is_empty()) {
            // Stable release > prerelease for identical major.minor.patch
            (true, true) => Ordering::Equal,
            (true, false) => Ordering::Greater,
            (false, true) => Ordering::Less,
            (false, false) => compare_prerelease(&self.pre, &other.pre),
        }
    }
}

impl PartialOrd for SemVer {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn compare_prerelease(a: &[String], b: &[String]) -> Ordering {
    for (left, right) in a.iter().zip(b.iter()) {
        let ord = match (left.parse::<u64>(), right.parse::<u64>()) {
            (Ok(ln), Ok(rn)) => ln.cmp(&rn),
            (Ok(_), Err(_)) => Ordering::Less,
            (Err(_), Ok(_)) => Ordering::Greater,
            (Err(_), Err(_)) => left.cmp(right),
        };
        if ord != Ordering::Equal {
            return ord;
        }
    }
    a.len().cmp(&b.len())
}

pub fn compare_versions(a: &str, b: &str) -> Option<Ordering> {
    SemVer::parse(a).zip(SemVer::parse(b)).map(|(x, y)| x.cmp(&y))
}

pub fn is_newer_version(latest: &str, current: &str) -> bool {
    match (SemVer::parse(latest), SemVer::parse(current)) {
        (Some(l), Some(c)) => l.is_newer_than(&c),
        _ => false,
    }
}

pub fn is_prerelease_version(raw: &str) -> bool {
    SemVer::parse(raw)
        .map(|v| !v.pre.is_empty())
        .unwrap_or(false)
}
