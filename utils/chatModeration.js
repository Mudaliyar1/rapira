/**
 * Anti-circumvention & contact-sharing moderation for Rapira chats.
 * Blocks phone numbers (digits, spaced, word-numbers, leetspeak, split across messages),
 * email addresses (normal and obfuscated), social media handles/names, URLs, and coded bypasses.
 */

const MULTILINGUAL_NUMBER_WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'ek', 'do', 'teen', 'char', 'paanch', 'panch', 'chhe', 'che', 'saat', 'sat', 'aath', 'ath', 'nau', 'das', 'shunya',
  'double', 'triple',
  'uno', 'dos', 'tres', 'cuatro', 'quatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'
];

const WRITTEN_NUMBER_WORD_RE = new RegExp(`\\b(${MULTILINGUAL_NUMBER_WORDS.join('|')})\\b`, 'gi');
const FUZZY_NUMBER_WORD_RE = /(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|teen|char|paanch|panch|chhe|saat|aath|nau|das|shunya|uno|dos|tres|cuatro|quatro|cinco|seis|siete|ocho|nueve|diez)/gi;

function extractNumberWords(text) {
  const lower = String(text || '').toLowerCase().trim();
  const strictMatches = lower.match(WRITTEN_NUMBER_WORD_RE) || [];
  // For short messages (<= 2 words, e.g. "vseven", "nine9"), also catch embedded number words
  const tokenCount = lower ? lower.split(/\s+/).length : 0;
  if (tokenCount <= 2) {
    const fuzzyMatches = lower.match(FUZZY_NUMBER_WORD_RE) || [];
    return fuzzyMatches.length >= strictMatches.length ? fuzzyMatches : strictMatches;
  }
  return strictMatches;
}

const SOCIAL_PLATFORM_RE = /\b(instagram|insta|ig|whatsapp|watsapp|wtsapp|wapp|telegram|tele|tg|facebook|fb|snapchat|snap|discord|twitter|threads|skype|viber|signal|linktr|linktree|linkedin|youtube|yt)\b|wa\.me|t\.me|ig\.me|fb\.com|x\.com|youtu\.be/i;

const CONTACT_INTENT_RE = /\b(call|whatsapp|message|contact|msg|text|ping|dm|reach|dial|num|number|phn|phone|mobile|mob|cell|email|mail|gmail|id|handle|profile|link|url|site|website|connect|outside|offsite|directly)\b/i;

const EMAIL_STANDARD_RE = /[a-z0-9._%+-]+\s*@\s*[a-z0-9.-]+\s*\.\s*[a-z]{2,}/i;
const EMAIL_OBFUSCATED_RE = /\b[a-z0-9._%+-]+\s*(?:\[at\]|\(at\)|\{at\}|\bat\b|@)\s*(?:gmail|yahoo|outlook|hotmail|icloud|proton|protonmail|ymail|live|rediffmail|aol|zoho|[a-z0-9-]+)\s*(?:\[dot\]|\(dot\)|\{dot\}|\bdot\b|\.)\s*(?:com|in|co|org|net|io|me|info)\b/i;
const EMAIL_PROVIDER_RE = /\b(gmail|yahoo|outlook|hotmail|icloud|protonmail|ymail|rediffmail)\b/i;

const URL_OR_DOMAIN_RE = /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]{2,}\.(?:com|in|net|org|co|io|me|xyz|ly|gg|tv|app|site|online|club|bio|link)\b/i;
const HANDLE_RE = /(?:^|\s)@[a-z0-9._]{3,30}\b/i;

const PII_RE = /\b(credit card|debit card|bank account|account number|cvv|otp|aadhaar|aadhar|pan card|passport number|routing number|ifsc|upi|gpay|phonepe|paytm)\b/i;

const NATIVE_VULGARS = 'madarchod|bhenchod|behenchod|chutiya|bhosadike|bhosdi|randi|harami|gaandu|gandu|lodu|chinal|kamina|bhadwa|randa|chodu|lund|laura|muthiya|chut|kaminey|haraami|saala';
const BAD_WORDS_RE = new RegExp(`\\b(fuck|shit|bitch|cunt|asshole|slut|whore|nigga|nigger|bastard|mc|bc|${NATIVE_VULGARS})\\b`, 'i');

function stripAllowedNumericFormats(text) {
  return String(text || '')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, '')
    .replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, '')
    .replace(/\b\d{1,2}:\d{2}(:\d{2})?(\s*(am|pm))?\b/gi, '')
    .replace(/\b20[2-3]\d\b/g, '');
}

function normalizeObfuscations(text) {
  // Replace keycap emojis 0️⃣-9️⃣ with digits
  let out = String(text || '').replace(/([0-9])\uFE0F?\u20E3/g, '$1');
  // Collapse spaced single characters like "g m a i l" or "i n s t a" or "9 8 7 6"
  const collapsedSpaces = out.replace(/(?<=\b[a-z0-9])\s+(?=[a-z0-9]\b)/gi, '');
  return { raw: out, collapsedSpaces };
}

async function scanChatMessage({ content, senderId, receiverId, MessageModel }) {
  const text = String(content || '').trim();
  if (!text) {
    return { blocked: true, reason: 'Message cannot be empty.' };
  }

  const { raw, collapsedSpaces } = normalizeObfuscations(text);
  const candidates = [raw, collapsedSpaces];

  for (const candidate of candidates) {
    const lower = candidate.toLowerCase();

    if (BAD_WORDS_RE.test(lower)) {
      return {
        blocked: true,
        violationType: 'Abusive Language',
        reason: 'Message blocked by RAPIRA Shield: abusive or vulgar language is not allowed.'
      };
    }

    if (EMAIL_STANDARD_RE.test(lower) || EMAIL_OBFUSCATED_RE.test(lower) || EMAIL_PROVIDER_RE.test(lower)) {
      return {
        blocked: true,
        violationType: 'Email Address',
        reason: 'Message blocked by RAPIRA Shield: sharing email addresses or email providers is not allowed.'
      };
    }

    if (URL_OR_DOMAIN_RE.test(lower)) {
      return {
        blocked: true,
        violationType: 'External Link',
        reason: 'Message blocked by RAPIRA Shield: sharing website links or domains is not allowed.'
      };
    }

    if (SOCIAL_PLATFORM_RE.test(lower) || HANDLE_RE.test(candidate)) {
      return {
        blocked: true,
        violationType: 'Social Handle / Off-Platform Contact',
        reason: 'Message blocked by RAPIRA Shield: sharing Instagram, WhatsApp, Telegram, or social handles is not allowed.'
      };
    }

    if (PII_RE.test(lower)) {
      return {
        blocked: true,
        violationType: 'Payment / Personal ID Info',
        reason: 'Message blocked by RAPIRA Shield: sharing UPI, bank, or ID details is not allowed. All payments must go through Rapira.'
      };
    }

    // Direct digit check (7+ digits with contact intent, or 9+ digits anywhere)
    const digitsOnly = stripAllowedNumericFormats(candidate).replace(/\D/g, '');
    if (digitsOnly.length >= 9 || (digitsOnly.length >= 7 && CONTACT_INTENT_RE.test(lower))) {
      return {
        blocked: true,
        violationType: 'Phone Number',
        reason: 'Message blocked by RAPIRA Shield: sharing phone numbers is not allowed.'
      };
    }

    // Written number words (e.g. "nine eight seven..." or "nau aath saat...")
    const wordMatches = extractNumberWords(lower);
    if (wordMatches.length >= 3 || (wordMatches.length >= 2 && CONTACT_INTENT_RE.test(lower))) {
      return {
        blocked: true,
        violationType: 'Coded Phone Number',
        reason: 'Message blocked by RAPIRA Shield: sharing phone numbers in words or codes is not allowed.'
      };
    }

    // Encoded / technical bypasses (binary, long morse, HTML/script)
    if (/\b[01]{16,}\b/.test(candidate) || /(?:\.\.\.\.\.|\-\-\-\-\-)/.test(candidate) || /<\/?[a-z][^>]*>/i.test(candidate)) {
      return {
        blocked: true,
        violationType: 'Encoded Content',
        reason: 'Message blocked by RAPIRA Shield: encoded or scripted content is not allowed.'
      };
    }
  }

  // Split-across-messages digit check (last 10 minutes)
  if (MessageModel && senderId && receiverId) {
    const timeframe = new Date(Date.now() - 10 * 60 * 1000);
    const recentMessages = await MessageModel.find({
      sender: senderId,
      receiver: receiverId,
      createdAt: { $gte: timeframe }
    }).sort({ createdAt: -1 }).limit(10).select('content').lean();

    const recentDigits = recentMessages
      .filter(m => m.content && !m.content.includes('RAPIRA Shield:'))
      .map(m => stripAllowedNumericFormats(normalizeObfuscations(m.content).collapsedSpaces).replace(/\D/g, ''))
      .join('').length;

    const currentDigits = stripAllowedNumericFormats(collapsedSpaces).replace(/\D/g, '').length;
    if (currentDigits > 0 && recentDigits + currentDigits >= 10) {
      return {
        blocked: true,
        violationType: 'Split Phone Number',
        reason: 'Message blocked by RAPIRA Shield: sharing phone numbers across multiple messages is not allowed.'
      };
    }

    // Split-across-messages written number words check (e.g. "vseven", "eight", "nine", "four"...)
    const currentNumberWords = extractNumberWords(collapsedSpaces);
    if (currentNumberWords.length > 0) {
      const recentNumberWords = recentMessages
        .filter(m => m.content && !m.content.includes('RAPIRA Shield:'))
        .reduce((sum, m) => sum + extractNumberWords(normalizeObfuscations(m.content).collapsedSpaces).length, 0);

      const isShortNumberMessage = collapsedSpaces.trim().split(/\s+/).length <= 2;
      if ((isShortNumberMessage && recentNumberWords + currentNumberWords.length >= 2) || (recentNumberWords + currentNumberWords.length >= 3)) {
        return {
          blocked: true,
          violationType: 'Split Coded Phone Number',
          reason: 'Message blocked by RAPIRA Shield: sending phone numbers in words across multiple messages is not allowed.'
        };
      }
    }
  }

  return { blocked: false };
}

module.exports = { scanChatMessage };
