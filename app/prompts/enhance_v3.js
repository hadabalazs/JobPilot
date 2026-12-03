/** enhance_v3: enhance_v2 with the v4 research rules plus headline choice and bullet-level page trimming. Do not edit once runs exist. */
import * as base from './enhance_v1.js';
import { contextText } from './ats_research_v1.js';
import { HEADLINE_RULE, RESEARCH_RULES_V4, headlineText } from './snippets_v4.js';
export const VERSION = 'enhance_v3';
const EXTRA = [
  HEADLINE_RULE,
  'If the CV would run over the page target, cut the least relevant bullets first. Keep every employment role with at least one bullet; only side projects (kind "side_project") may go in omit_experience_ids.',
  'Place the two or three highest-weight requirement terms in the summary and aim for each important keyword two or three times across summary, skills and bullets, never four or more. Languages are printed in their own section; keep them out of skills_selected.',
];
export const systemText = () => base.systemText() + '\n' + [...RESEARCH_RULES_V4, ...EXTRA].join('\n');
export const userText = req => base.userText(req) + contextText(req) + headlineText(req);
export const render = req => systemText() + '\n\n' + userText(req);
