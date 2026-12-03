/**
 * Job posting checks for the UAE market. Deterministic text rules, no network.
 * scam        — patterns MoHRE and Dubai Police warn about (fees, visit-visa work, banking details, chat-only recruiters)
 * eligibility — roles reserved for or strongly preferring UAE nationals, or hard language requirements you do not meet
 * age / fresh — how old the posting is: early applications are reviewed first; old ones may be filled or reposted
 */
import { languagesOf } from '../schemas/cv_master.js';

const RULES = [
  { level: 'scam', rx: /\b(registration|processing|visa|training|security|medical|placement|application)\s+(fee|fees|charges?)\b|\bpay\s+(a|the|an)?\s*(fee|deposit)\b|\brefundable\s+deposit\b/i, text: 'Asks for a fee or deposit. Legitimate UAE employers and licensed agencies do not charge candidates.' },
  { level: 'scam', rx: /\b(visit|tourist)\s+visa\b/i, text: 'Mentions working on a visit or tourist visa, which never permits work in the UAE.' },
  { level: 'scam', rx: /\b(bank\s+account|bank\s+details|iban|debit\s+card)\b/i, text: 'Mentions bank accounts or banking details. Never share these before a signed MoHRE offer.' },
  { level: 'scam', rx: /\b(whats\s?app|telegram)\b[^.\n]{0,50}\b(only|send|apply|cv|resume|contact)\b|\b(send|apply|cv|resume)\b[^.\n]{0,40}\b(whats\s?app|telegram)\b/i, text: 'Recruitment through WhatsApp or Telegram. Check the employer on its own website before sending documents.' },
  { level: 'scam', rx: /\b(no\s+interview|guaranteed\s+(job|placement|visa|employment)|immediate\s+(offer|joining)\s+guaranteed)\b/i, text: 'Promises a job or visa without a proper interview.' },
  { level: 'scam', rx: /\b(hr|careers?|recruit\w*|jobs?)[\w.+-]*@(gmail|yahoo|hotmail|outlook|live)\.com\b/i, text: 'Uses a free email address for recruitment. Verify the company through its official domain.' },
  { level: 'eligibility', rx: /\b(uae|emirati|gcc)\s+nationals?\s+only\b|\bonly\s+(open\s+to\s+)?(uae\s+|emirati\s+|gcc\s+)?nationals\b|\bemiratis?\s+only\b|\b(open|restricted|limited)\s+to\s+(uae\s+|emirati\s+)?nationals\b|\bemiratisation\s+(role|position|vacancy|opportunity)\b|\bnafis\b/i, text: 'Reserved for UAE or GCC nationals. Expats are unlikely to be considered.' },
  { level: 'info', rx: /\b(uae|emirati)\s+nationals?\s+(are\s+)?(preferred|encouraged)\b|\bpriority\s+(will\s+be\s+)?given\s+to\s+(uae\s+)?nationals\b/i, text: 'UAE nationals preferred. Worth applying only with a strong match or a referral.' },
];
const ARABIC_REQUIRED = /\b(arabic)\b[^.\n]{0,40}\b(required|mandatory|essential|must)\b|\b(fluent|fluency|native|bilingual)\b[^.\n]{0,25}\barabic\b/i;

export function postingAgeDays(job, now = Date.now()) {
  const at = Date.parse(job?.postedAt || '');
  return Number.isFinite(at) ? Math.max(0, (now - at) / 864e5) : null;
}

/** @returns {Array<{level:'scam'|'eligibility'|'info'|'fresh'|'age', text:string}>} */
export function jobRedFlags(job, cv = null, now = Date.now()) {
  const text = [job?.title, job?.jdClean || job?.jdRaw || job?.raw || job?.description, job?.notes].filter(Boolean).join('\n');
  const flags = [];
  for (const r of RULES) if (r.rx.test(text)) flags.push({ level: r.level, text: r.text });
  if (flags.some(f => f.level === 'eligibility')) { const i = flags.findIndex(f => f.level === 'info'); if (i >= 0) flags.splice(i, 1); }
  if (ARABIC_REQUIRED.test(text) && !languagesOf(cv || {}).some(l => /arabic/i.test(l.name || ''))) flags.push({ level: 'eligibility', text: 'Requires Arabic, which is not in your CV languages.' });
  const age = postingAgeDays(job, now);
  if (age != null && age <= 2) flags.push({ level: 'fresh', text: 'Posted in the last 48 hours. Early applications are often reviewed first, so apply today.' });
  else if (age != null && age > 30) flags.push({ level: 'age', text: `Posted ${Math.floor(age)} days ago. It may be filled or a repost: check it is still open, or find a contact there first.` });
  return flags;
}
export const FLAG_CHIP = { scam: ['bad', 'Possible scam'], eligibility: ['stretch', 'Eligibility'], info: ['info', 'Note'], fresh: ['good', 'Fresh'], age: ['', 'Older posting'] };
