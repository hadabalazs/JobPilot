import { test, assert } from './harness.js';
import { loadCV, JD_DELIVERY } from './fixtures/load.js';
import { jobRedFlags, postingAgeDays } from '../app/intake/redFlags.js';
import { genericPhrases, defendQuestions, decide } from '../app/guardrails/suggestions.js';
import { GOOD_RESULT } from './fixtures/load.js';
import { evaluate } from '../app/guardrails/report.js';

const job = extra => ({ title: 'Delivery Manager', jdClean: JD_DELIVERY + '\n' + extra });
const levels = (j, cv, now) => jobRedFlags(j, cv, now).map(f => f.level);

test('a normal posting has no red flags', async () => {
  assert.deepEqual(levels(job(''), await loadCV()), []);
});
test('UAE scam patterns are flagged', async () => {
  const cv = await loadCV();
  for (const t of ['A refundable deposit of AED 2,000 secures your visa.', 'Candidates on visit visa can join immediately.', 'Send your bank account details for salary setup.', 'Send your CV on WhatsApp only.', 'Guaranteed job and visa, no interview.', 'Email hr.dubaijobs@gmail.com'])
    assert.ok(levels(job(t), cv).includes('scam'), t);
});
test('nationals-only and Arabic requirements are eligibility flags; "preferred" is a softer note', async () => {
  const cv = await loadCV();
  assert.ok(levels(job('This role is open to UAE Nationals only.'), cv).includes('eligibility'));
  assert.ok(levels(job('Emiratisation role under Nafis.'), cv).includes('eligibility'));
  assert.deepEqual(levels(job('UAE nationals are preferred.'), cv), ['info']);
  assert.ok(levels(job('Fluent Arabic is required.'), cv).includes('eligibility'));
  const arabic = { ...cv, identity: { ...cv.identity, languages: [...cv.identity.languages, { name: 'Arabic', level: 'C1' }] } };
  assert.ok(!levels(job('Fluent Arabic is required.'), arabic).includes('eligibility'));
});
test('posting age: fresh under 48 hours, older than 30 days is flagged', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  assert.ok(levels({ ...job(''), postedAt: '2026-12-03T09:00:00Z' }, null, now).includes('fresh'));
  assert.ok(levels({ ...job(''), postedAt: '2026-10-01T09:00:00Z' }, null, now).includes('age'));
  assert.equal(postingAgeDays({ postedAt: 'not a date' }, now), null);
});
test('stock phrasing is noticed only when the AI introduced it', () => {
  assert.deepEqual(genericPhrases('Results-driven leader who spearheaded delivery'), ['results-driven', 'spearheaded']);
  assert.deepEqual(genericPhrases('Led delivery across 6 squads'), []);
});
test('defend-your-CV questions cover every non-trivial change and skip rejected ones', async () => {
  const cv = await loadCV();
  const result = { ...GOOD_RESULT('j'), tailoringMode: 'enhance' };
  result.rewrites = [
    { bullet_id: 'b_bank_02', text: 'Built and lead a chapter of 5 Scrum Masters, raising sprint predictability to 90%.', reason: 'Verify: what predictability did the teams reach?', keywords_injected: [] },
    { bullet_id: 'b_bank_03', text: 'Ran the programme steering committee with C-level stakeholders using Jira Align dashboards.', reason: '', keywords_injected: [] },
  ];
  let run = { id: 'r', result, report: evaluate(result, cv) };
  let qs = defendQuestions(run, cv);
  assert.equal(qs.length, 2);
  assert.ok(qs[0].questions.some(q => q.includes('90')));
  assert.ok(qs[0].questions.some(q => q.startsWith('Your answer to:')));
  assert.ok(qs[1].questions.some(q => q.includes('Jira Align')));
  run = decide(run, cv, {}, 'bullet:b_bank_03', { status: 'rejected' });
  assert.equal(defendQuestions(run, cv).length, 1);
});
test('placeholders left by the AI are new claims that block export', async () => {
  const cv = await loadCV();
  const { reviewItems } = await import('../app/guardrails/suggestions.js');
  const result = { ...GOOD_RESULT('j'), tailoringMode: 'enhance', rewrites: [{ bullet_id: 'b_bank_02', text: 'Built and lead a chapter of 5 Scrum Masters across [X] teams.', reason: '', keywords_injected: [] }] };
  assert.equal(reviewItems(result, cv)[0].tier, 'new_claim');
});
test('application answers prefill from the CV, flag contradictions and match screening lines', async () => {
  const cv = await loadCV();
  const { prefillFromCv, answerConflicts, answersForJob } = await import('../app/schemas/applicationAnswers.js');
  const a = prefillFromCv(cv, { notice_period: '1 month', location: '' });
  assert.equal(a.location, cv.identity.location);
  assert.equal(a.notice_period, '1 month');
  assert.deepEqual(answerConflicts(a, cv), []);
  const bad = answerConflicts({ ...a, location: 'London, UK', languages: 'English, Arabic', certifications: 'PMP' }, cv);
  assert.ok(bad.some(c => c.includes('London')) && bad.some(c => c.includes('Arabic')) && bad.some(c => c.includes('PMP')));
  const asked = answersForJob(['Valid UAE residence visa required', 'Notice period of 30 days or less'], a).map(f => f.id);
  assert.ok(asked.includes('work_authorization') && asked.includes('notice_period'));
});
