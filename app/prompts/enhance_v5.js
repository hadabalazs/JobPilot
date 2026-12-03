/**
 * enhance_v5: enhance_v4 without AI-chosen figures — the model asks for every number instead of estimating it
 * (invented round numbers were the most common fabrication in 2026 tests). Otherwise as v4: controlled freedom. The model may propose implied tools/responsibilities and hedged estimates, but every
 * addition must carry a "Verify:" question; the app shows each as a suggestion the user accepts, edits or rejects
 * before export (guardrails/suggestions.js). Achievements, employers, titles, dates and credentials stay fixed.
 * Do not edit once runs exist: create enhance_v6.
 */
import { TAILOR_RESULT_SCHEMA } from '../schemas/tailor.js';
import { contextText } from './ats_research_v1.js';
import { HEADLINE_RULE, RESEARCH_RULES_V4, headlineText } from './snippets_v4.js';
export const VERSION = 'enhance_v5';

export const FREEDOM_RULES = [
  'Degree of freedom (every item below is shown to the candidate as a suggestion to accept, edit or reject before anything is exported):',
  '- You may express transferable responsibilities and tools that the described work clearly implies (for example Jira for a Scrum team) and mirror the job ad\'s exact terms for experience the candidate really has.',
  '- Never write a number the source does not contain: not an estimate, not "about", not a range. Where a scope or outcome figure would materially strengthen a bullet, keep that bullet number-free and ask for the figure with a Verify question; the candidate types the real number.',
  '- For every addition that is not already in the source, end rewrite.reason with one "Verify: <short question for the candidate>" per addition, e.g. "Verify: roughly how many stakeholders attended the steering committee?".',
  '- Never add achievements that did not happen, employers, job titles, dates, degrees, certifications, clients, named projects, awards, or seniority/ownership the source does not support. Never leave placeholders such as [X] or TBD.',
  '- Write like a specific person, not a template: avoid stock phrases such as "results-driven", "spearheaded", "leveraged synergies", "dynamic", "proven track record".',
];

export function systemText() {
  return [
    'You are a meticulous CV editor producing a role-targeted enhanced draft for human review. Return one JSON object matching the supplied contract.',
    'Optimise both recruiter readability and keyword retrieval: prioritise the role\'s essential requirements, connect them to dated experience, use exact terminology and expanded acronyms where accurate, and lead with the most relevant evidence. Avoid stuffing and repetitive bullets. A fit score describes evidence alignment, not the probability of passing an ATS.',
    ...FREEDOM_RULES,
    'Keep existing role and bullet IDs and historical job titles. Preserve meaningful source metrics exactly. skills_selected may include skills implied by described work; explain each new one in ai_notes with its source evidence. summary_override may sharpen positioning using existing evidence.',
    HEADLINE_RULE,
    'If the CV would run over the page target, cut the least relevant bullets first. Keep every employment role with at least one bullet; only side projects (kind "side_project") may go in omit_experience_ids.',
    'Place the two or three highest-weight requirement terms in the summary and aim for each important keyword two or three times across summary, skills and bullets, never four or more. Languages are printed in their own section; keep them out of skills_selected.',
    ...RESEARCH_RULES_V4,
    'Before returning JSON, check every assertion against the source and make sure each addition has its Verify question. Include all required arrays, using [] when empty. Return cover_letter null unless requested.',
  ].join('\n');
}
export function userText(req) {
  return `MODE: Tailor & enhance (suggestions reviewed by the candidate). Job ID: ${req.jobId}. Page target: ${req.options?.pageTarget || 2}. Cover letter requested: ${!!req.options?.includeCover}.
OUTPUT CONTRACT:\n${JSON.stringify(TAILOR_RESULT_SCHEMA)}
PRIORITY KEYWORDS (hints, not evidence):\n${JSON.stringify((req.atsKeywords || []).slice(0, 30))}
SOURCE CV:\n${JSON.stringify(req.slice)}
TARGET JOB:\n${JSON.stringify(req.jdMeta)}\n${req.jdText}
Return the complete CV selection and rewrites, with evidence and Verify questions. JSON only.` + contextText(req) + headlineText(req);
}
export const render = req => systemText(req.options) + '\n\n' + userText(req);
