/**
 * Standard answers to the knockout questions UAE application forms ask (visa, notice, salary, languages...).
 * Knockout questions are the main automatic filter in many ATSs, so answers must be ready, consistent across
 * applications, and consistent with the CV. Stored locally; never sent anywhere by the app.
 */
export const ANSWER_FIELDS = [
  { id: 'work_authorization', label: 'Visa / work authorisation', hint: 'e.g. UAE residence visa (employment), transferable', rx: /\b(visa|work authori[sz]ation|right to work|sponsorship|residen(ce|cy))\b/i },
  { id: 'notice_period', label: 'Notice period', hint: 'e.g. 1 month', rx: /\b(notice period|join(ing)? (date|immediately)|immediate joiner|available to start|start date)\b/i },
  { id: 'location', label: 'Current location', hint: 'e.g. Dubai, UAE', rx: /\b(based in|located in|current location|must (be|reside) in|relocat\w+)\b/i },
  { id: 'salary_expectation', label: 'Salary expectation (monthly)', hint: 'e.g. AED 45,000–50,000 per month, all-in', rx: /\b(salary|compensation|package|ctc|expected pay)\b/i },
  { id: 'languages', label: 'Languages', hint: 'e.g. English (C2), Hungarian (native)', rx: /\b(arabic|english|french|hindi|urdu|language)\b/i },
  { id: 'driving_licence', label: 'UAE driving licence', hint: 'e.g. Yes, valid UAE licence', rx: /\b(driving licen[cs]e|valid licen[cs]e|own car)\b/i },
  { id: 'certifications', label: 'Certifications', hint: 'Only ones you hold, e.g. PSM I', rx: /\b(certif\w+|pmp|prince2|psm|csm|safe|itil)\b/i },
  { id: 'nationality', label: 'Nationality (optional)', hint: 'Only if you choose to share it', rx: /\b(nationality|nationals?|citizen(ship)?)\b/i },
];

/** Start from what the CV already states, so answers and CV agree. */
export function prefillFromCv(cv, saved = {}) {
  const i = cv?.identity || {};
  const langs = (i.languages || []).map(l => (typeof l === 'string' ? l : `${l.name}${l.level ? ` (${l.level})` : ''}`)).join(', ');
  const certs = (cv?.certifications || []).map(c => c.name).filter(Boolean).join(', ');
  return { work_authorization: i.work_authorization || '', location: i.location || '', languages: langs, certifications: certs, ...Object.fromEntries(Object.entries(saved || {}).filter(([, v]) => String(v || '').trim())) };
}

const cityWords = s => new Set(String(s || '').toLowerCase().match(/[a-z]{3,}/g) || []);
/** Answers that contradict the CV. An interviewer or background check will notice. */
export function answerConflicts(answers, cv) {
  const out = [], i = cv?.identity || {};
  if (answers.location && i.location && ![...cityWords(answers.location)].some(w => cityWords(i.location).has(w))) out.push(`Location "${answers.location}" differs from your CV ("${i.location}").`);
  if (answers.work_authorization && i.work_authorization && ![...cityWords(answers.work_authorization)].some(w => cityWords(i.work_authorization).has(w))) out.push(`Visa answer "${answers.work_authorization}" differs from your CV ("${i.work_authorization}").`);
  const cvLangs = (i.languages || []).map(l => String(typeof l === 'string' ? l : l.name).toLowerCase());
  for (const name of String(answers.languages || '').toLowerCase().match(/[a-z]{4,}/g) || []) if (!['native', 'fluent', 'basic', 'conversational', 'professional', 'working', 'proficiency', 'level'].includes(name) && cvLangs.length && !cvLangs.some(l => l.includes(name))) out.push(`Answers mention ${name[0].toUpperCase() + name.slice(1)}, which your CV languages do not list.`);
  const cvCerts = (cv?.certifications || []).map(c => String(c.name || '').toLowerCase());
  for (const c of String(answers.certifications || '').split(/[,;]+/).map(x => x.trim()).filter(Boolean)) if (!cvCerts.some(x => x.includes(c.toLowerCase()) || c.toLowerCase().includes(x))) out.push(`Certification "${c}" is not in your CV.`);
  return out;
}

/** Which saved answers this job's screening lines are likely to ask for. */
export function answersForJob(screeningLines, answers) {
  const text = (screeningLines || []).join('\n');
  return ANSWER_FIELDS.filter(f => f.rx.test(text)).map(f => ({ ...f, value: String(answers?.[f.id] || '').trim() }));
}
