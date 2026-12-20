const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/**
 * Format a Date into a concise human-readable age label (e.g., "Just now", "5 hours ago", "2 days ago").
 */
export function formatRelativeAge(dateInput, now = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return 'Unknown date';

  const diffMs = Math.max(0, now.getTime() - date.getTime());
  const mins = Math.floor(diffMs / MS_PER_MINUTE);
  const hours = Math.floor(diffMs / MS_PER_HOUR);
  const days = Math.floor(diffMs / MS_PER_DAY);

  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  if (days === 1) return '1 day ago';
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (days < 30) return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago`;
  const months = Math.floor(days / 30);
  return `${months} ${months === 1 ? 'month' : 'months'} ago`;
}

/**
 * Parse both ISO/exact timestamps (Apify/API) and Meta relative timestamps (Playwright/DOM)
 * into a structured freshness evaluation.
 *
 * Business Rule:
 * - ACCEPT: Just now, Xm, Xh, Xd (1-29 days), 1w, 2w, 3w, 4w, or exact dates within maxAgeDays (default 30).
 * - REJECT IMMEDIATELY: 5w+, Xmo / X months, Xy / X years, or any exact timestamp older than now - maxAgeDays.
 */
export function evaluateCommentFreshness(timestampInput, options = {}) {
  const maxAgeDays = Number(options.maxAgeDays ?? 30);
  const now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());

  if (timestampInput === null || timestampInput === undefined || timestampInput === '') {
    return {
      isFresh: false,
      reason: 'missing_timestamp',
      ageDays: Infinity,
      parsedDate: null,
      ageLabel: 'Unknown date',
    };
  }

  // Handle Date instance
  if (timestampInput instanceof Date) {
    return evaluateExactDate(timestampInput, maxAgeDays, now);
  }

  // Handle numeric epoch (seconds or milliseconds)
  if (typeof timestampInput === 'number' && Number.isFinite(timestampInput)) {
    const ms = timestampInput < 1e12 ? timestampInput * 1000 : timestampInput;
    return evaluateExactDate(new Date(ms), maxAgeDays, now);
  }

  const raw = String(timestampInput).trim();
  const normalized = raw
    .toLowerCase()
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^edited\s*[:·•-]?\s*/i, '')
    .trim();

  // Numeric string epoch
  if (/^\d{10,13}$/.test(normalized)) {
    const num = Number(normalized);
    const ms = normalized.length === 10 ? num * 1000 : num;
    return evaluateExactDate(new Date(ms), maxAgeDays, now);
  }

  // IMMEDIATE REJECTION: Months & Years (Meta shows "1mo", "2mo", "3 months", "1y", "2 years")
  const yearMatch = normalized.match(/^(\d+|a|an)\s*(y|yr|yrs|year|years)\+?(?:\s+ago)?$/i);
  if (yearMatch) {
    const val = yearMatch[1] === 'a' || yearMatch[1] === 'an' ? 1 : parseInt(yearMatch[1], 10);
    const ageDays = val * 365;
    const parsedDate = new Date(now.getTime() - ageDays * MS_PER_DAY);
    return {
      isFresh: false,
      reason: 'older_than_max_age_years',
      ageDays,
      parsedDate,
      ageLabel: `${val} ${val === 1 ? 'year' : 'years'} ago`,
    };
  }

  const monthMatch = normalized.match(/^(\d+|a|an)\s*(mo|mos|mth|mths|month|months)\+?(?:\s+ago)?$/i);
  if (monthMatch) {
    const val = monthMatch[1] === 'a' || monthMatch[1] === 'an' ? 1 : parseInt(monthMatch[1], 10);
    const ageDays = val * 31;
    const parsedDate = new Date(now.getTime() - ageDays * MS_PER_DAY);
    return {
      isFresh: false,
      reason: 'older_than_max_age_months',
      ageDays,
      parsedDate,
      ageLabel: `${val} ${val === 1 ? 'month' : 'months'} ago`,
    };
  }

  // IMMEDIATE ACCEPT: Just now / now / today / seconds
  if (
    /^(just now|now|today|moments? ago|a few seconds? ago|few seconds? ago)$/i.test(normalized)
  ) {
    return {
      isFresh: true,
      reason: 'fresh_relative',
      ageDays: 0,
      parsedDate: new Date(now.getTime()),
      ageLabel: 'Just now',
    };
  }

  const secMatch = normalized.match(/^(\d+|a|an)\s*(s|sec|secs|second|seconds)(?:\s+ago)?$/i);
  if (secMatch) {
    const val = secMatch[1] === 'a' || secMatch[1] === 'an' ? 1 : parseInt(secMatch[1], 10);
    const parsedDate = new Date(now.getTime() - val * 1000);
    return {
      isFresh: true,
      reason: 'fresh_relative',
      ageDays: val / 86400,
      parsedDate,
      ageLabel: 'Just now',
    };
  }

  // Minutes: Xm / X min / X minutes ago
  const minMatch = normalized.match(/^(\d+|a|an)\s*(m|min|mins|minute|minutes)(?:\s+ago)?$/i);
  if (minMatch) {
    const val = minMatch[1] === 'a' || minMatch[1] === 'an' ? 1 : parseInt(minMatch[1], 10);
    const ageDays = val / 1440;
    const parsedDate = new Date(now.getTime() - val * MS_PER_MINUTE);
    const isFresh = ageDays <= maxAgeDays;
    return {
      isFresh,
      reason: isFresh ? 'fresh_relative' : 'older_than_max_age',
      ageDays,
      parsedDate,
      ageLabel: val <= 1 ? '1m ago' : `${val}m ago`,
    };
  }

  // Hours: Xh / X hr / X hours ago
  const hourMatch = normalized.match(/^(\d+|a|an)\s*(h|hr|hrs|hour|hours)(?:\s+ago)?$/i);
  if (hourMatch) {
    const val = hourMatch[1] === 'a' || hourMatch[1] === 'an' ? 1 : parseInt(hourMatch[1], 10);
    const ageDays = val / 24;
    const parsedDate = new Date(now.getTime() - val * MS_PER_HOUR);
    const isFresh = ageDays <= maxAgeDays;
    return {
      isFresh,
      reason: isFresh ? 'fresh_relative' : 'older_than_max_age',
      ageDays,
      parsedDate,
      ageLabel: `${val} ${val === 1 ? 'hour' : 'hours'} ago`,
    };
  }

  // Yesterday
  if (/^yesterday(\s+at\s+.+)?$/i.test(normalized)) {
    const ageDays = 1;
    const parsedDate = new Date(now.getTime() - MS_PER_DAY);
    const isFresh = ageDays <= maxAgeDays;
    return {
      isFresh,
      reason: isFresh ? 'fresh_relative' : 'older_than_max_age',
      ageDays,
      parsedDate,
      ageLabel: '1 day ago',
    };
  }

  // Days: Xd / X day / X days ago
  const dayMatch = normalized.match(/^(\d+|a|an)\s*(d|day|days)\+?(?:\s+ago)?$/i);
  if (dayMatch) {
    const val = dayMatch[1] === 'a' || dayMatch[1] === 'an' ? 1 : parseInt(dayMatch[1], 10);
    const hasPlus = normalized.includes('+');
    const parsedDate = new Date(now.getTime() - val * MS_PER_DAY);
    // Strict rule: for default 30 days, 1-29d accepted (and 30+ rejected if >=30 or >maxAgeDays)
    const isFresh = !hasPlus && (maxAgeDays === 30 ? val <= 29 : val <= maxAgeDays);
    return {
      isFresh,
      reason: isFresh ? 'fresh_relative' : 'older_than_max_age_days',
      ageDays: val,
      parsedDate,
      ageLabel: `${val} ${val === 1 ? 'day' : 'days'} ago`,
    };
  }

  // Weeks: 1w, 2w, 3w, 4w accepted (when <= maxAgeDays); 5w / 5w+ REJECTED immediately
  const weekMatch = normalized.match(/^(\d+|a|an)\s*(w|wk|wks|week|weeks)\+?(?:\s+ago)?$/i);
  if (weekMatch) {
    const val = weekMatch[1] === 'a' || weekMatch[1] === 'an' ? 1 : parseInt(weekMatch[1], 10);
    const hasPlus = normalized.includes('+');
    const ageDays = val * 7;
    const parsedDate = new Date(now.getTime() - ageDays * MS_PER_DAY);
    const isFresh = !hasPlus && val <= 4 && ageDays <= maxAgeDays;
    return {
      isFresh,
      reason: isFresh ? 'fresh_relative' : 'older_than_max_age_weeks',
      ageDays,
      parsedDate,
      ageLabel: `${val} ${val === 1 ? 'week' : 'weeks'} ago`,
    };
  }

  // Short date without year (e.g., "Dec 12", "12 Dec", "Dec 12 at 3:45 PM")
  const cleanedForDate = raw.replace(/\s+at\s+/i, ' ').trim();
  const hasFourDigitYear = /\b\d{4}\b/.test(cleanedForDate);
  let parsed = new Date(hasFourDigitYear ? cleanedForDate : `${cleanedForDate} ${now.getFullYear()}`);

  if (!Number.isNaN(parsed.getTime())) {
    // If year was inferred and the date is more than 2 days in the future, it belongs to the previous year
    if (!hasFourDigitYear && parsed.getTime() - now.getTime() > 2 * MS_PER_DAY) {
      parsed = new Date(`${cleanedForDate} ${now.getFullYear() - 1}`);
    }
    return evaluateExactDate(parsed, maxAgeDays, now);
  }

  // Fallback native Date.parse
  const fallback = new Date(raw);
  if (!Number.isNaN(fallback.getTime())) {
    return evaluateExactDate(fallback, maxAgeDays, now);
  }

  return {
    isFresh: false,
    reason: 'unparseable_timestamp',
    ageDays: Infinity,
    parsedDate: null,
    ageLabel: raw,
  };
}

function evaluateExactDate(date, maxAgeDays, now) {
  if (Number.isNaN(date.getTime())) {
    return {
      isFresh: false,
      reason: 'invalid_date',
      ageDays: Infinity,
      parsedDate: null,
      ageLabel: 'Invalid date',
    };
  }

  const diffMs = now.getTime() - date.getTime();
  // Allow slight clock skew (up to 24h in future)
  if (diffMs < -MS_PER_DAY) {
    return {
      isFresh: false,
      reason: 'future_date_invalid',
      ageDays: diffMs / MS_PER_DAY,
      parsedDate: date,
      ageLabel: date.toISOString().slice(0, 10),
    };
  }

  const ageDays = Math.max(0, diffMs / MS_PER_DAY);
  const isFresh = ageDays <= maxAgeDays;

  return {
    isFresh,
    reason: isFresh ? 'fresh_exact_date' : 'older_than_max_age_exact',
    ageDays: Number(ageDays.toFixed(2)),
    parsedDate: date,
    ageLabel: formatRelativeAge(date, now),
  };
}

/**
 * Convenience boolean wrapper for strict freshness filtering.
 */
export function isFreshComment(timestampInput, options = {}) {
  return evaluateCommentFreshness(timestampInput, options).isFresh;
}
