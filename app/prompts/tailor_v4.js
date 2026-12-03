/** tailor_v4: restores explicit ATS rules, headline choice and bullet-level page trimming. Do not edit once runs exist. */
import { TAILOR_RESULT_SCHEMA } from '../schemas/tailor.js';
import { COVER_RULES } from './snippets.js';
import { RULES_V4, ATS_RULES_V4, RESEARCH_RULES_V4, EXAMPLE_V4, headlineText } from './snippets_v4.js';
import { contextText } from './ats_research_v1.js';

export const VERSION = 'tailor_v4';

export function systemText(opts = {}) {
  const rules = [...RULES_V4, ...(opts.includeCover ? COVER_RULES : [])];
  const ats = [...ATS_RULES_V4, ...RESEARCH_RULES_V4];
  return [
    'You are tailoring a CV for one specific job, optimised to pass an applicant tracking system (ATS) and the recruiter reading it afterwards. Output exactly one JSON object with all required arrays and nothing else: no prose, no markdown fences.',
    '',
    'Truthfulness rules — these override every ATS rule below. Keyword coverage is never worth a claim the source CV does not support:',
    ...rules.map((r, i) => `${i + 1}. ${r}`),
    '',
    'ATS optimisation rules (evidence-informed tailoring guidance):',
    ...ats.map((r, i) => `${rules.length + i + 1}. ${r}`),
  ].join('\n');
}

export function userText(req) {
  const { jobId, jdText, jdMeta = {}, slice, localKeywords = [], atsKeywords = [], options = {} } = req;
  const fmt = k => `${k.term}${k.priority === 'critical' ? ' [critical]' : k.priority === 'high' ? ' [high]' : ''}${k.type !== 'phrase' ? ` (${k.type})` : ''}`;
  return [
    `# Task`,
    `Tailor the source CV for the job below. Page target: ${options.pageTarget || 2} pages. ${options.includeCover ? 'Include a cover letter.' : 'Set cover_letter to null.'} Use job_id "${jobId}".`,
    ``,
    `# Output contract (JSON Schema)`,
    JSON.stringify(TAILOR_RESULT_SCHEMA),
    ``,
    `# Example of the shape (values are placeholders)`,
    JSON.stringify({ ...EXAMPLE_V4, job_id: jobId }),
    ``,
    `# ATS keyword scan of this posting, highest weight first`,
    `Cover the [critical] terms if the source CV honestly supports them. Terms it does not support belong in fit.missing_requirements, never in a bullet.`,
    atsKeywords.slice(0, 30).map(fmt).join('\n') || '(none)',
    ``,
    `# Deterministic keyword scan (secondary hint)`,
    localKeywords.slice(0, 25).join(', ') || '(none)',
    headlineText(req),
    ``,
    `# Source CV (the only facts you may use)`,
    JSON.stringify(slice),
    ``,
    `# Job description`,
    `<<<JD title="${(jdMeta.title || '').replace(/"/g, "'")}" company="${(jdMeta.company || '').replace(/"/g, "'")}" location="${(jdMeta.location || '').replace(/"/g, "'")}"`,
    jdText,
    `>>>`,
    contextText(req),
    ``,
    `Reminder: only source bullet ids; no new numbers, tools or certifications; headline only from the confirmed list; keep every job; use the posting's exact wording where it is truthful; JSON only. Output the JSON now.`,
  ].join('\n');
}

export function render(req) { return `${systemText(req.options)}\n\n${userText(req)}`; }
