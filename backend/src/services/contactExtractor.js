import { convertSpokenAndArabicDigits, normalizePhoneNumber } from './deduplicator.js';

/**
 * Step A: Extract UAE (+971, 00971, 050/052/054/055/056/058, landline 04/02/etc.)
 * and international phone/WhatsApp numbers from raw comment text or bio text.
 * Handles wa.me links, obfuscated spaced digits, Arabic numerals, and spoken number words.
 */
export function extractPhoneFromText(rawText) {
  if (!rawText) return { mobile_number: null, raw_match: null };
  const text = String(rawText);

  // 1. Direct WhatsApp links (wa.me/..., api.whatsapp.com/send?phone=...)
  const waRegex = /(?:https?:\/\/)?(?:wa\.me\/|api\.whatsapp\.com\/send\?[^ \n]*phone=)\+?([0-9\s\-().]{8,20})/gi;
  for (const match of text.matchAll(waRegex)) {
    const normalized = normalizePhoneNumber(`+${match[1]}`);
    if (normalized) {
      return { mobile_number: normalized, raw_match: match[0] };
    }
  }

  // Convert Arabic numerals and spoken digit words ("zero five zero...")
  const converted = convertSpokenAndArabicDigits(text);

  // 2. Explicit UAE patterns (+971 / 00971 / 971 / 05x / 04) allowing spaces, hyphens, dots, parentheses
  const patterns = [
    // +971 or 00971 followed by optional 0 and 8-9 digits with flexible separators
    /(?:\+|00)\s*9\s*7\s*1[\s\-().]*(?:0[\s\-().]*)?[2-9](?:[\s\-().]*\d){7,8}/g,
    // Bare 971 followed by 5x or landline
    /\b971[\s\-().]*5[\s\-().]*[024568](?:[\s\-().]*\d){7}\b/g,
    // UAE local mobile: 050, 052, 054, 055, 056, 058 (handles spaced digits like "0 5 0 1 2 3 4 5 6 7")
    /(?<!\d)0[\s\-().]*5[\s\-().]*[024568](?:[\s\-().]*\d){7}(?!\d)/g,
    // UAE mobile without leading 0 when preceded by context words (whatsapp/call/mob/num/wa/tel)
    /(?:whatsapp|whats\s*app|wa|call|mob|mobile|num|number|phone|tel|contact|reach\s+me)[\s:+#-]*5[\s\-().]*[024568](?:[\s\-().]*\d){7}\b/gi,
    // UAE landline: 04, 02, 03, 06, 07, 09
    /(?<!\d)0[\s\-().]*[234679](?:[\s\-().]*\d){7}(?!\d)/g,
    // International numbers with explicit + or 00 prefix (8-15 digits)
    /(?:\+|00)[1-9](?:[\s\-().]*\d){7,14}/g,
  ];

  for (const regex of patterns) {
    const matches = converted.match(regex);
    if (!matches) continue;
    for (const candidate of matches) {
      const cleanedCandidate = candidate.replace(/^[a-z\s:]+/i, '').trim();
      const normalized = normalizePhoneNumber(cleanedCandidate);
      if (normalized) {
        return { mobile_number: normalized, raw_match: candidate.trim() };
      }
    }
  }

  return { mobile_number: null, raw_match: null };
}

/**
 * Parse a scraped public profile payload (from Apify or Playwright) for a mobile/WhatsApp number
 * across bio text, external links (wa.me, api.whatsapp.com), and business contact fields.
 */
export function extractPhoneFromProfilePayload(profileData) {
  if (!profileData || typeof profileData !== 'object') {
    return { mobile_number: null, source: null, bio_snippet: null };
  }

  const candidateFields = [
    profileData.business_phone_number,
    profileData.public_phone_number,
    profileData.phone,
    profileData.whatsapp_url,
    profileData.external_url,
    ...(Array.isArray(profileData.external_urls) ? profileData.external_urls : []),
    ...(Array.isArray(profileData.links) ? profileData.links : []),
    profileData.bio,
    profileData.biography,
    profileData.about,
  ].filter(Boolean);

  for (const field of candidateFields) {
    const extracted = extractPhoneFromText(String(field));
    if (extracted.mobile_number) {
      return {
        mobile_number: extracted.mobile_number,
        source: 'bio',
        bio_snippet: String(profileData.bio || profileData.biography || profileData.about || field).slice(0, 240),
      };
    }
  }

  return {
    mobile_number: null,
    source: null,
    bio_snippet: String(profileData.bio || profileData.biography || profileData.about || '').slice(0, 240) || null,
  };
}

/**
 * Step B: Enrich a high-intent BUYER_LEAD that has no mobile number in their comment text
 * by checking their public IG/FB profile bio, wa.me links, and public business contact fields.
 * Supports Apify Profile Scraper mode OR Playwright persistent session (5s-9s human delay).
 */
export async function enrichContactFromProfile({
  profileUrl,
  platform,
  scraperMode = 'apify',
  apifyFetcher = null,
  playwrightFetcher = null,
}) {
  if (!profileUrl) {
    return {
      mobile_number: null,
      contact_status: 'DM_REQUIRED',
      mobile_source: null,
    };
  }

  try {
    let profilePayload = null;

    if (scraperMode === 'apify' && typeof apifyFetcher === 'function') {
      profilePayload = await apifyFetcher(profileUrl, platform);
    } else if (scraperMode === 'playwright' && typeof playwrightFetcher === 'function') {
      profilePayload = await playwrightFetcher(profileUrl, platform);
    }

    if (profilePayload) {
      const found = extractPhoneFromProfilePayload(profilePayload);
      if (found.mobile_number) {
        return {
          mobile_number: found.mobile_number,
          contact_status: 'HAS_MOBILE',
          mobile_source: 'bio',
          bio_snippet: found.bio_snippet,
        };
      }
    }
  } catch (err) {
    console.warn(`[ContactExtractor] Bio enrichment skipped/failed for ${profileUrl}: ${err.message}`);
  }

  return {
    mobile_number: null,
    contact_status: 'DM_REQUIRED',
    mobile_source: null,
  };
}

/**
 * Determine contact_status from normalized mobile number.
 */
export function resolveContactStatus(mobileNumber) {
  return mobileNumber ? 'HAS_MOBILE' : 'DM_REQUIRED';
}
