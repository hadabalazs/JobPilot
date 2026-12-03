/**
 * Outreach drafts held to the same no-fabrication standard as the CV.
 * JobPilot only drafts and checks; the user copies and sends each message themselves.
 */
import { extractNumbers } from '../guardrails/traceability.js';
import { extractJSON } from '../providers/parse.js';
import { resolveHeadline } from '../schemas/cv_master.js';
import * as outreachV1 from '../prompts/outreach_v1.js';

export const OUTREACH_KINDS = [
  { id: 'referral_ask', label: 'Ask a connection about the role / for a referral' },
  { id: 'hiring_manager', label: 'Short note to the hiring manager' },
  { id: 'recruiter', label: 'Message to a recruiter' },
  { id: 'follow_up', label: 'Follow-up on my application' },
];
export const OUTREACH_FORMATS = [
  { id: 'connection_note', label: 'LinkedIn connection note', limit: 300 },
  { id: 'linkedin_message', label: 'LinkedIn message', limit: 400 },
  { id: 'email', label: 'Email', limit: 1200 },
];
export const formatLimit = id => (OUTREACH_FORMATS.find(f => f.id === id) || OUTREACH_FORMATS[1]).limit;

const PLACEHOLDER = /\[[^\]]{1,60}\]|\{\{?[^}]{1,60}\}?\}|<[A-Za-z][^>]{0,60}>|\bXX+\b|\bTBD\b/;
const PRIOR_CONTACT = /\b(we (have )?(met|worked|spoke|talked|chatted)|as (we )?discussed|following (up on )?our (call|conversation|chat|meeting)|great (catching up|to meet|meeting you)|you (referred|recommended) me|our mutual (friend|contact|colleague)|(.{0,20}) suggested I (reach|contact|message))\b/i;
const HYPE = /\b(perfect (fit|candidate)|guarantee|rockstar|ninja|world[- ]class|best in the industry)\b/i;

function sourceCorpus(cv, job, contact) {
  return [JSON.stringify(cv || {}), job?.title, job?.company, job?.location, job?.jdClean, contact?.name, contact?.company, contact?.position, contact?.relationship, contact?.notes].filter(Boolean).join('\n');
}
function capitalisedTerms(text) {
  const out = new Set(); const W = "[A-Z][A-Za-z0-9&+#'-]*(?:\\.[A-Za-z0-9]+)*"; const rx = new RegExp(`(^|[.!?:]\\s+|\\s)(${W}(?:[ \\t]+${W})*)`, 'g'); let m;
  while ((m = rx.exec(text))) { if (m[1] === '' || /[.!?:]\s+/.test(m[1])) { const rest = m[2].split(/\s+/).slice(1).join(' '); if (rest) out.add(rest); } else out.add(m[2]); }
  return [...out].map(t => t.replace(/[.'-]+$/, '')).filter(t => t.length > 1 && !/^(I|I'm|I've|I'd|I'll|Hi|Hello|Dear|Thanks|Thank|Best|Regards|Kind|LinkedIn|CV|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/.test(t));
}

/**
 * Deterministic checks on a draft (from a template, an AI, or the user's own edit).
 * hard: must fix before copying. warn: confirm it is true.
 */
export function checkOutreach(text, { cv, job, contact = null, format = 'linkedin_message', settings = {} } = {}) {
  const t = String(text || '').trim();
  const hard = [], warn = [];
  const limit = formatLimit(format);
  if (!t) hard.push('The message is empty.');
  if (t.length > limit) hard.push(`${t.length} characters — keep it under ${limit} for a ${OUTREACH_FORMATS.find(f => f.id === format)?.label || 'message'}. Short messages get more replies.`);
  if (PLACEHOLDER.test(t)) hard.push(`Fill in or remove the placeholder "${t.match(PLACEHOLDER)[0]}".`);
  const corpus = sourceCorpus(cv, job, contact);
  const known = extractNumbers(corpus);
  const newNumbers = [...extractNumbers(t)].filter(n => !known.has(n));
  if (newNumbers.length) hard.push(`Number${newNumbers.length > 1 ? 's' : ''} not found in your Master CV or this job: ${newNumbers.join(', ')}. Use only figures you can back up.`);
  const lower = t.toLowerCase();
  for (const f of settings.forbiddenClaims || []) { const s = String(f || '').trim().toLowerCase(); if (s && lower.includes(s)) hard.push(`Forbidden claim present: "${f}"`); }
  if (PRIOR_CONTACT.test(t) && !String(contact?.relationship || contact?.notes || '').trim()) warn.push('The message implies you already know this person or were referred. Keep it only if that is true.');
  if (HYPE.test(t)) warn.push(`"${t.match(HYPE)[0]}" reads as hype. Plain, specific wording works better.`);
  const corpusLower = corpus.toLowerCase();
  const unknownTerms = capitalisedTerms(t).filter(term => !corpusLower.includes(term.toLowerCase()));
  if (unknownTerms.length) warn.push(`Names or terms not found in your CV or this job: ${unknownTerms.slice(0, 6).join(', ')}. Check each one is accurate.`);
  if (!/\?/.test(t) && !/\b(would you|could we|happy to|open to|let me know)\b/i.test(t)) warn.push('No clear ask. End with one simple question.');
  return { passed: hard.length === 0, hard, warn, length: t.length, limit };
}

const firstName = c => (c?.firstName || String(c?.name || '').split(/\s+/)[0] || '').trim();
const myFirst = cv => String(cv?.identity?.full_name || '').split(/\s+/)[0] || '';
const role = (cv, job) => String(resolveHeadline(cv, null) || '').split(/[·|•,]/)[0].trim() || 'delivery leader';
const article = w => (/^[aeiou]/i.test(w) ? 'an' : 'a');

/** No-AI starting point built only from the job, the contact and the CV headline. */
export function templateDraft({ kind, job, contact = null, cv, format = 'linkedin_message' }) {
  const hi = firstName(contact) ? `Hi ${firstName(contact)},` : 'Hello,';
  const title = job?.title || 'the open role', company = job?.company || 'your company';
  const me = role(cv, job), sign = myFirst(cv) ? `\n${myFirst(cv)}` : '';
  const short = format === 'connection_note';
  const lines = {
    referral_ask: short
      ? `${hi} I'm applying for the ${title} role at ${company} and saw you work there. Would you be open to a quick chat about the team?`
      : `${hi} I'm applying for the ${title} role at ${company} and saw you work there. I'm ${article(me)} ${me}, and the role looks like a strong match for my experience. Would you be open to a short chat about the team? If it seems a fit, I'd be grateful for a referral.${sign}`,
    hiring_manager: short
      ? `${hi} I've applied for the ${title} role at ${company}. I'm ${article(me)} ${me} and would value a short conversation. Would you be open to that?`
      : `${hi} I've applied for the ${title} role at ${company}. I'm ${article(me)} ${me}, and I'd value a few minutes to understand what matters most for this hire. Would you be open to a short call?${sign}`,
    recruiter: short
      ? `${hi} I'm ${article(me)} ${me} interested in the ${title} role at ${company}. Could we have a short call?`
      : `${hi} I'm ${article(me)} ${me}${cv?.identity?.location ? ` based in ${cv.identity.location}` : ''}, interested in the ${title} role at ${company}. Could we have a short call about the role and the hiring timeline?${sign}`,
    follow_up: short
      ? `${hi} I'm following up on my application for ${title} and I'm still very interested. Is there anything else I can share?`
      : `${hi} I'm following up on my application for the ${title} role at ${company}. I'm still very interested and happy to share more about my delivery work. Is there anything else you need from me?${sign}`,
  };
  return lines[kind] || lines.referral_ask;
}

/** Prompt for an AI draft (versioned contract in prompts/outreach_v1.js). */
export function buildOutreachPrompt({ kind, format, job, contact = null, cv }) {
  const f = OUTREACH_FORMATS.find(x => x.id === format) || OUTREACH_FORMATS[1];
  return { ...outreachV1.render({ kind, formatLabel: f.label, limit: f.limit, job, contact, cv }), version: outreachV1.VERSION };
}
export const PROMPT_VERSION = outreachV1.VERSION;

/** Parse a pasted or API response. Unknown evidence ids become a warning, not silent acceptance. */
export function parseOutreachResponse(raw, cv) {
  const parsed = extractJSON(raw);
  let message = '', ids = [];
  if (parsed.ok && parsed.value && typeof parsed.value === 'object') { message = String(parsed.value.message || '').trim(); ids = Array.isArray(parsed.value.evidence_bullet_ids) ? parsed.value.evidence_bullet_ids.map(String) : []; }
  else if (String(raw || '').trim() && !/^\s*[{[]/.test(raw)) message = String(raw).trim();
  if (!message) return { ok: false, error: 'Expected JSON with a "message" field.' };
  const known = new Set((cv?.experience || []).flatMap(r => (r.bullets || []).map(b => b.id)));
  const unknownIds = ids.filter(id => !known.has(id));
  return { ok: true, message, evidenceIds: ids.filter(id => known.has(id)), unknownIds };
}
