import { GoogleGenAI, Type } from '@google/genai';
import { normalizePhoneNumber } from './deduplicator.js';
import { extractPhoneFromText } from './contactExtractor.js';

const SYSTEM_INSTRUCTION = `You are an expert B2B lead qualification analyst for a UAE Corporate Bank Account opening consultancy in Dubai.
Analyze a single social media comment (from Facebook or Instagram) and classify it strictly into ONE category:

1. "BUYER_LEAD": A genuine business owner, founder, entrepreneur, freelancer, or non-resident who NEEDS or is INQUIRING about opening a UAE corporate/business bank account, facing KYC/compliance/bank rejection (Wio, Mashreq NeoBiz, ENBD, FAB, ADCB, RAKBANK, CBD), freezone banking issues (IFZA, Shams, Meydan, DMCC, RAKEZ, SPC, Mainland DED), zero-balance business accounts, crypto/e-commerce/general trading bank accounts, or asking "how much / DM me / please contact me / I need help opening a bank account".
2. "COMPETITOR": Another PRO, business setup agency, corporate services provider, bank agent, or marketer PROMOTING their own services (e.g., "We open corporate bank accounts in 3 days", "DM us for UAE license & banking", "Contact our team for guaranteed approval").
3. "SPAM": Crypto scams, bot comments, unrelated promotions, random links, gibberish.
4. "IRRELEVANT": Generic praise ("Nice video", "Thanks", emojis only), unrelated chatter, or comments with zero banking intent.

For every BUYER_LEAD, output:
- clean_name: Clean full name or business/person name derived from author_name (strip emojis, excess underscores, random numbers if possible; fallback to author_name).
- mobile_number: Any phone or WhatsApp number found in the comment text in strict E.164 format (e.g. "+971501234567"), including obfuscated/written-out numbers. Return null if no phone number is present.
- requirement: A crisp, clear 1-2 sentence actionable summary of exactly what they need (mentioning freezone/mainland, bank rejections like Wio/ENBD/Mashreq, residency status, or business activity if stated).
- intent_score: Integer 1-100 reflecting urgency and clarity of buying intent.

For COMPETITOR, SPAM, or IRRELEVANT:
- Set intent_score to 0-20, mobile_number to null, and a brief 1-line reason in requirement.`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    classification: {
      type: Type.STRING,
      enum: ['BUYER_LEAD', 'COMPETITOR', 'SPAM', 'IRRELEVANT'],
    },
    clean_name: {
      type: Type.STRING,
    },
    mobile_number: {
      type: Type.STRING,
      nullable: true,
    },
    requirement: {
      type: Type.STRING,
    },
    intent_score: {
      type: Type.INTEGER,
    },
  },
  required: ['classification', 'clean_name', 'requirement', 'intent_score'],
};

function hasValidGeminiKey() {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'your_gemini_api_key_here' && key.length > 10);
}

/**
 * Clean up raw social media author handles into a readable display name.
 */
export function cleanAuthorName(rawName) {
  if (!rawName) return 'Unknown Prospect';
  const stripped = String(rawName)
    .replace(/^@+/, '')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripped) return 'Unknown Prospect';

  // Title-case lowercase handles like "tariq al mansoor"
  if (stripped === stripped.toLowerCase()) {
    return stripped.replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return stripped;
}

/**
 * Classify a fresh unseen comment using Gemini 2.5 Flash structured JSON output.
 * Falls back gracefully to deterministic heuristic classification when GEMINI_API_KEY is not yet configured.
 */
export async function classifyComment({
  author_name,
  comment_text,
  platform = 'instagram',
  post_context = '',
}) {
  const regexExtraction = extractPhoneFromText(comment_text);

  if (hasValidGeminiKey()) {
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });
      const userPrompt = [
        `Platform: ${platform}`,
        `Author Name / Handle: ${author_name || 'Unknown'}`,
        post_context ? `Post Context: ${post_context}` : null,
        `Comment Text: """${comment_text}"""`,
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: userPrompt,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
          temperature: 0.1,
        },
      });

      const rawJson = response.text;
      const parsed = JSON.parse(rawJson);

      const aiNormalizedPhone = parsed.mobile_number
        ? normalizePhoneNumber(parsed.mobile_number)
        : null;
      const finalMobile = aiNormalizedPhone || regexExtraction.mobile_number || null;

      return {
        classification: parsed.classification || 'IRRELEVANT',
        clean_name: parsed.clean_name?.trim() || cleanAuthorName(author_name),
        mobile_number: finalMobile,
        requirement: String(parsed.requirement || '').trim(),
        intent_score: Math.min(100, Math.max(0, Number(parsed.intent_score || 0))),
        used_ai: true,
      };
    } catch (err) {
      console.error('[AIClassifier] Gemini API call failed, falling back to heuristic:', err.message);
    }
  }

  return classifyHeuristically({ author_name, comment_text, regexMobile: regexExtraction.mobile_number });
}

/**
 * Deterministic fallback classifier used when GEMINI_API_KEY is unset or unavailable.
 */
export function classifyHeuristically({ author_name, comment_text, regexMobile = null }) {
  const text = String(comment_text || '').trim();
  const lower = text.toLowerCase();
  const clean_name = cleanAuthorName(author_name);
  const mobile = regexMobile || extractPhoneFromText(text).mobile_number || null;

  // Competitor detection (agencies/PROs selling services)
  const competitorSignals = [
    /\bwe\s+(offer|provide|assist|help|open|guarantee)\b/i,
    /\bdm\s+us\b/i,
    /\bcontact\s+our\s+(team|office|consultants)\b/i,
    /\bguaranteed\s+approval\b/i,
    /\b100%\s+approval\b/i,
    /\bcorporate\s+services\s+provider\b/i,
    /\bpro\s+services\b/i,
    /\bcall\s+us\s+today\b/i,
    /\bvisit\s+our\s+website\b/i,
  ];
  if (competitorSignals.some((rx) => rx.test(text))) {
    return {
      classification: 'COMPETITOR',
      clean_name,
      mobile_number: null,
      requirement: 'Competitor/agency promoting banking or setup services.',
      intent_score: 5,
      used_ai: false,
    };
  }

  // Spam detection
  const spamSignals = [
    /\b(crypto\s+signals|forex\s+profit|earn\s+\$\d+|investment\s+manager|telegram\s+channel)\b/i,
    /https?:\/\/(bit\.ly|tinyurl\.com)/i,
  ];
  if (spamSignals.some((rx) => rx.test(text))) {
    return {
      classification: 'SPAM',
      clean_name,
      mobile_number: null,
      requirement: 'Promotional spam comment.',
      intent_score: 0,
      used_ai: false,
    };
  }

  // Buyer lead detection
  const bankingKeywords = [
    'bank account', 'corporate account', 'business account', 'wio', 'mashreq', 'enbd', 'fab',
    'adcb', 'rakbank', 'cbd', 'neobiz', 'kyc', 'compliance', 'rejected', 'ifza', 'shams',
    'meydan', 'dmcc', 'rakez', 'spc', 'freezone', 'free zone', 'mainland', 'non-resident',
    'non resident', 'zero balance', 'zero-balance', 'trade license', 'llc', 'iban',
  ];
  const inquirySignals = [
    'need', 'help', 'how', 'please', 'can you', 'looking for', 'want to open', 'trying to open',
    'rejected', 'stuck', 'issue', 'problem', 'contact me', 'whatsapp me', 'call me', 'dm me',
    'interested', 'price', 'fees', 'cost', 'requirements', 'info', 'details', '?',
  ];

  const hasBankingTopic = bankingKeywords.some((k) => lower.includes(k));
  const hasInquiryIntent = inquirySignals.some((k) => lower.includes(k));

  if (hasBankingTopic || (hasInquiryIntent && (mobile || lower.includes('account') || lower.includes('bank')))) {
    let score = 68;
    if (mobile) score += 15;
    if (lower.includes('rejected') || lower.includes('urgent') || lower.includes('asap')) score += 12;
    if (hasBankingTopic && hasInquiryIntent) score += 5;
    score = Math.min(98, score);

    const summary = buildHeuristicRequirement(text);
    return {
      classification: 'BUYER_LEAD',
      clean_name,
      mobile_number: mobile,
      requirement: summary,
      intent_score: score,
      used_ai: false,
    };
  }

  return {
    classification: 'IRRELEVANT',
    clean_name,
    mobile_number: null,
    requirement: 'No UAE corporate banking buyer intent detected.',
    intent_score: 10,
    used_ai: false,
  };
}

function buildHeuristicRequirement(rawText) {
  const cleaned = rawText
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= 180) {
    return cleaned;
  }
  return `${cleaned.slice(0, 177).trim()}...`;
}
