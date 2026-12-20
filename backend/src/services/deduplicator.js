import crypto from 'crypto';

const ARABIC_DIGIT_MAP = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

const WORD_DIGIT_MAP = {
  zero: '0', oh: '0', o: '0',
  one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};

/**
 * Convert Arabic/Persian numerals and spoken English digit words to ASCII digits.
 */
export function convertSpokenAndArabicDigits(input) {
  if (!input) return '';
  let str = String(input).replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] || ch);
  // Replace "double five" -> "55", "triple zero" -> "000"
  str = str.replace(
    /\b(double|triple)\s+(zero|oh|one|two|three|four|five|six|seven|eight|nine|\d)\b/gi,
    (_, mult, num) => {
      const digit = WORD_DIGIT_MAP[num.toLowerCase()] ?? num;
      return mult.toLowerCase() === 'triple' ? digit.repeat(3) : digit.repeat(2);
    }
  );
  // Replace standalone number words when part of a phone-like sequence
  str = str.replace(
    /\b(zero|one|two|three|four|five|six|seven|eight|nine)\b/gi,
    (word) => WORD_DIGIT_MAP[word.toLowerCase()] ?? word
  );
  return str;
}

/**
 * Normalize Facebook & Instagram profile URLs for strict deduplication:
 * - Strips tracking query params (?igshid=..., ?utm_..., ?mibextid=...)
 * - Preserves Facebook profile.php?id=<numericId>
 * - Strips trailing slashes & www./m./web. subdomains
 * - Lowercases host and handle
 */
export function normalizeProfileUrl(rawUrl, platform = 'instagram') {
  if (!rawUrl) return null;
  let cleaned = String(rawUrl).trim();
  if (!cleaned) return null;

  const plat = String(platform || '').toLowerCase();

  // Handle "@username" or bare handle shorthand
  if (cleaned.startsWith('@') || (!cleaned.includes('.') && !cleaned.includes('/'))) {
    const handle = cleaned.replace(/^@+/, '').replace(/[^a-zA-Z0-9._-]/g, '').toLowerCase();
    if (!handle) return null;
    const host = plat === 'facebook' ? 'facebook.com' : 'instagram.com';
    return `${host}/${handle}`;
  }

  if (!/^https?:\/\//i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }

  try {
    const parsed = new URL(cleaned);
    let host = parsed.hostname.toLowerCase().replace(/^(www|m|web|mobile|l)\./, '');
    if (host === 'instagr.am') host = 'instagram.com';
    if (host === 'fb.com' || host === 'fb.me') host = 'facebook.com';

    let pathname = parsed.pathname.replace(/\/+$/, '').toLowerCase();

    // Preserve Facebook numeric profile IDs: facebook.com/profile.php?id=100012345
    if (host === 'facebook.com' && pathname === '/profile.php') {
      const fbId = parsed.searchParams.get('id');
      if (fbId && /^\d+$/.test(fbId.trim())) {
        return `facebook.com/profile.php?id=${fbId.trim()}`;
      }
    }

    // Remove /p/ or empty root if invalid, keep standard profile path
    pathname = pathname.replace(/\/+$/, '');
    if (!pathname || pathname === '/') return host;

    return `${host}${pathname}`;
  } catch {
    return cleaned
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^(www|m|web)\./, '')
      .split(/[?#]/)[0]
      .replace(/\/+$/, '');
  }
}

/**
 * Normalize a raw phone string into strict E.164 format (e.g., +971501234567).
 * Returns null if invalid or false positive.
 */
export function normalizePhoneNumber(rawPhone) {
  if (!rawPhone) return null;

  let text = convertSpokenAndArabicDigits(String(rawPhone).trim());

  // Extract from wa.me/ or api.whatsapp.com URL if passed directly
  const waMatch = text.match(/(?:wa\.me\/|phone=)\+?(\d{8,15})/i);
  if (waMatch) {
    text = `+${waMatch[1]}`;
  }

  // Keep leading + if present, strip everything else except digits
  const hasPlus = text.trim().startsWith('+');
  const digits = text.replace(/\D/g, '');

  if (!digits || digits.length < 8 || digits.length > 16) return null;

  // Reject repetitive junk numbers like 0000000000 or 1111111111
  if (/^(\d)\1{7,}$/.test(digits)) return null;

  let e164 = null;

  // Case 1: Starts with 00 (international exit prefix)
  if (digits.startsWith('00')) {
    const stripped = digits.slice(2);
    if (stripped.length >= 8 && stripped.length <= 15) {
      e164 = `+${stripped}`;
    }
  }
  // Case 2: Explicit +971 or 971 prefix
  else if (digits.startsWith('971')) {
    // Handle common typo "+971 050 123 4567" -> strip redundant 0 after 971
    let rest = digits.slice(3);
    if (rest.startsWith('0')) {
      rest = rest.slice(1);
    }
    if (isValidUaeNationalNumber(rest)) {
      e164 = `+971${rest}`;
    }
  }
  // Case 3: UAE local mobile (050, 052, 054, 055, 056, 058 -> 10 digits)
  else if (/^05[024568]\d{7}$/.test(digits)) {
    e164 = `+971${digits.slice(1)}`;
  }
  // Case 4: UAE local mobile without leading 0 (50, 52, 54, 55, 56, 58 -> 9 digits)
  else if (/^5[024568]\d{7}$/.test(digits)) {
    e164 = `+971${digits}`;
  }
  // Case 5: UAE local landline (02, 03, 04, 06, 07, 09 -> 9 digits)
  else if (/^0[234679]\d{7}$/.test(digits)) {
    e164 = `+971${digits.slice(1)}`;
  }
  // Case 6: Explicit international number with leading +
  else if (hasPlus && digits.length >= 8 && digits.length <= 15) {
    e164 = `+${digits}`;
  }
  // Case 7: International number without + (e.g., 447..., 919..., 9665..., 923..., 1...)
  else if (
    !digits.startsWith('0') &&
    digits.length >= 10 &&
    digits.length <= 15 &&
    /^(1|20|33|34|39|44|49|61|65|86|90|91|92|94|961|962|965|966|968|973|974)/.test(digits)
  ) {
    e164 = `+${digits}`;
  }

  if (!e164) return null;

  // Final validation for UAE numbers
  if (e164.startsWith('+971')) {
    const national = e164.slice(4);
    if (!isValidUaeNationalNumber(national)) return null;
  }

  return e164;
}

function isValidUaeNationalNumber(national) {
  // Mobile: 9 digits starting with 50, 52, 54, 55, 56, 58
  if (/^5[024568]\d{7}$/.test(national)) return true;
  // Landline: 8 digits starting with 2, 3, 4, 6, 7, 9
  if (/^[234679]\d{7}$/.test(national)) return true;
  return false;
}

/**
 * Compute deterministic SHA-256 hash of platform + normalized profile + normalized comment text
 * so already-scanned comments are skipped instantly without re-calling Gemini.
 */
export function computeCommentHash(platform, normalizedProfileUrl, commentText) {
  const normPlatform = String(platform || 'unknown').trim().toLowerCase();
  const normProfile = String(normalizedProfileUrl || '').trim().toLowerCase();
  const normText = String(commentText || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

  return crypto
    .createHash('sha256')
    .update(`${normPlatform}|${normProfile}|${normText}`)
    .digest('hex');
}

export function isCommentSeen(db, commentHash) {
  const row = db
    .prepare('SELECT id, classification FROM seen_comments WHERE comment_hash = ?')
    .get(commentHash);
  return Boolean(row);
}

export function markCommentSeen(db, { commentHash, platform, normalizedProfileUrl, postUrl, commentTimestamp, classification }) {
  db.prepare(`
    INSERT OR IGNORE INTO seen_comments (
      comment_hash, platform, normalized_profile_url, post_url, comment_timestamp, classification, seen_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    commentHash,
    platform,
    normalizedProfileUrl || null,
    postUrl || null,
    commentTimestamp || null,
    classification || 'IRRELEVANT',
    new Date().toISOString()
  );
}

/**
 * Upsert a buyer lead enforcing strict uniqueness on BOTH `normalized_profile_url` AND `mobile_number`.
 * If an existing lead comments again on a newer post within 30 days:
 * - Does NOT create a duplicate row
 * - Appends any new requirement context to `requirement`
 * - Updates `last_seen_at` and upgrades mobile number if newly found
 */
export function upsertLead(db, leadInput) {
  const now = new Date().toISOString();
  const platform = String(leadInput.platform || 'instagram').toLowerCase();
  const normalizedProfileUrl =
    leadInput.normalized_profile_url || normalizeProfileUrl(leadInput.profile_url, platform);
  const mobileNumber = leadInput.mobile_number
    ? normalizePhoneNumber(leadInput.mobile_number)
    : null;

  // Lookup existing lead by normalized_profile_url OR mobile_number
  let existingByProfile = null;
  let existingByMobile = null;

  if (normalizedProfileUrl) {
    existingByProfile = db
      .prepare('SELECT * FROM leads WHERE normalized_profile_url = ?')
      .get(normalizedProfileUrl);
  }

  if (mobileNumber) {
    existingByMobile = db
      .prepare('SELECT * FROM leads WHERE mobile_number = ?')
      .get(mobileNumber);
  }

  const existing = existingByProfile || existingByMobile;

  if (existing) {
    const newReq = String(leadInput.requirement || '').trim();
    let mergedRequirement = existing.requirement;

    if (newReq && !existing.requirement.toLowerCase().includes(newReq.toLowerCase())) {
      mergedRequirement = `${existing.requirement} | Update: ${newReq}`;
    }

    // Only assign mobile_number if no other row holds it
    let finalMobile = existing.mobile_number;
    let finalMobileSource = existing.mobile_source;
    if (!finalMobile && mobileNumber && (!existingByMobile || existingByMobile.id === existing.id)) {
      finalMobile = mobileNumber;
      finalMobileSource = leadInput.mobile_source || 'comment';
    }

    const finalContactStatus = finalMobile ? 'HAS_MOBILE' : 'DM_REQUIRED';
    const finalIntentScore = Math.max(
      Number(existing.intent_score || 0),
      Number(leadInput.intent_score || 0)
    );
    const finalRawComment =
      leadInput.raw_comment && leadInput.raw_comment !== existing.raw_comment
        ? `${existing.raw_comment || ''}\n---\n${leadInput.raw_comment}`.trim()
        : existing.raw_comment;

    // Keep newer comment timestamp if available
    const finalCommentTimestamp =
      leadInput.comment_timestamp &&
      (!existing.comment_timestamp || leadInput.comment_timestamp > existing.comment_timestamp)
        ? leadInput.comment_timestamp
        : existing.comment_timestamp;

    const finalAgeLabel = leadInput.comment_age_label || existing.comment_age_label;

    db.prepare(`
      UPDATE leads
      SET
        mobile_number = ?,
        contact_status = ?,
        mobile_source = ?,
        requirement = ?,
        raw_comment = ?,
        comment_timestamp = ?,
        comment_age_label = ?,
        intent_score = ?,
        last_seen_at = ?
      WHERE id = ?
    `).run(
      finalMobile,
      finalContactStatus,
      finalMobileSource,
      mergedRequirement,
      finalRawComment,
      finalCommentTimestamp,
      finalAgeLabel,
      finalIntentScore,
      now,
      existing.id
    );

    const updatedLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(existing.id);
    return {
      action: 'updated',
      duplicateBlocked: true,
      lead: updatedLead,
    };
  }

  // Insert brand-new lead
  const contactStatus = mobileNumber ? 'HAS_MOBILE' : 'DM_REQUIRED';
  const createdAt = leadInput.created_at || now;
  const firstSeenAt = leadInput.first_seen_at || createdAt;
  const lastSeenAt = leadInput.last_seen_at || createdAt;

  const info = db
    .prepare(`
      INSERT INTO leads (
        clean_name,
        raw_author_name,
        platform,
        profile_url,
        normalized_profile_url,
        mobile_number,
        contact_status,
        mobile_source,
        requirement,
        raw_comment,
        comment_age_label,
        comment_timestamp,
        post_url,
        intent_score,
        status,
        notes,
        first_seen_at,
        last_seen_at,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      String(leadInput.clean_name || leadInput.raw_author_name || 'Unknown Lead').trim(),
      leadInput.raw_author_name || leadInput.clean_name || null,
      platform,
      leadInput.profile_url || (normalizedProfileUrl ? `https://${normalizedProfileUrl}` : null),
      normalizedProfileUrl,
      mobileNumber,
      contactStatus,
      mobileNumber ? leadInput.mobile_source || 'comment' : null,
      String(leadInput.requirement || '').trim(),
      leadInput.raw_comment || null,
      leadInput.comment_age_label || null,
      leadInput.comment_timestamp || null,
      leadInput.post_url || null,
      Number(leadInput.intent_score || 75),
      leadInput.status || 'New',
      leadInput.notes || '',
      firstSeenAt,
      lastSeenAt,
      createdAt
    );

  const insertedLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(info.lastInsertRowid);
  return {
    action: 'inserted',
    duplicateBlocked: false,
    lead: insertedLead,
  };
}
