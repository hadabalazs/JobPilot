/** batch_v3: batch_v2 with the tailor_v4 rule set (ATS rules, headline choice, bullet-level trimming). Do not edit once runs exist. */
import * as previous from './batch_v1.js';
import { COVER_RULES } from './snippets.js';
import { RULES_V4, ATS_RULES_V4, RESEARCH_RULES_V4, headlineText } from './snippets_v4.js';
export const VERSION = 'batch_v3';
export function systemText(opts = {}) {
  const rules = [...RULES_V4, ...(opts.includeCover ? COVER_RULES : []), ...ATS_RULES_V4, ...RESEARCH_RULES_V4];
  return `You are tailoring one CV for several jobs at once. Output exactly one JSON array and nothing else: no prose, no markdown fences.\n\nRules:\n${rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}`;
}
export const userText = req => previous.userText(req) + headlineText(req) + '\nPick the headline separately for each job.\n# Recruiter context by job (priorities, not candidate evidence)\n' + JSON.stringify(req.items.map(it => ({ job_id: it.jobId, context: it.applicationContext || '' }))) + '\nKeep contexts separate and use only source CV facts.';
export const render = req => systemText(req.options) + '\n\n' + userText(req);
