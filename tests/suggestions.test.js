import { test, assert } from './harness.js';
import { loadCV, GOOD_RESULT } from './fixtures/load.js';
import { reviewItems, applyDecisions, reviewState, decide, checkEdit, verifyQuestions } from '../app/guardrails/suggestions.js';
import { evaluate } from '../app/guardrails/report.js';

const enhanced = async () => {
  const cv = await loadCV();
  const result = { ...GOOD_RESULT('job1'), tailoringMode: 'enhance' };
  result.rewrites = [
    { bullet_id: 'b_bank_01', text: 'Lead delivery of the mobile onboarding programme across 6 squads and 45 engineers, cutting release lead time from 6 weeks to 2 weeks within 9 months.', reason: 'Same facts', keywords_injected: [] },
    { bullet_id: 'b_bank_02', text: 'Built and lead a chapter of 5 Scrum Masters, raising sprint predictability to 90%.', reason: 'Adds an outcome. Verify: what predictability did the teams reach?', keywords_injected: [] },
    { bullet_id: 'b_bank_03', text: 'Ran the programme steering committee with C-level stakeholders using Jira Align dashboards.', reason: 'Mirrors JD tooling', keywords_injected: ['Jira Align'] },
  ];
  result.selection.skills_selected = [...(cv.skills.groups[0].items || []).slice(0, 2), 'Kubernetes'];
  return { cv, result };
};

test('review items label each change by provenance', async () => {
  const { cv, result } = await enhanced();
  const items = reviewItems(result, cv);
  const by = id => items.find(i => i.id === id);
  assert.equal(by('bullet:b_bank_01').tier, 'supported');
  assert.equal(by('bullet:b_bank_02').tier, 'new_claim');
  assert.ok(by('bullet:b_bank_02').flags.some(f => f.text.includes('90')));
  assert.deepEqual(by('bullet:b_bank_02').questions, ['what predictability did the teams reach?']);
  assert.equal(by('bullet:b_bank_03').tier, 'verify');
  assert.equal(by('skill:kubernetes').tier, 'verify');
  assert.ok(!items.some(i => i.id === 'skill:' + cv.skills.groups[0].items[0].toLowerCase()));
});
test('enhanced new numbers need a decision, not a silent block; the strict mode still blocks', async () => {
  const { cv, result } = await enhanced();
  const report = evaluate(result, cv);
  assert.ok(report.passed);
  assert.ok(report.confirmations.some(c => c.includes('90')));
  assert.ok(!evaluate({ ...result, tailoringMode: 'tailor' }, cv).passed);
  const run = { id: 'r', result, report };
  assert.equal(reviewState(run, cv).pendingClaims.length, 1);
});
test('accepting, editing and rejecting change only this draft and are reversible', async () => {
  const { cv, result } = await enhanced();
  let run = { id: 'r', result, report: evaluate(result, cv) };
  run = decide(run, cv, {}, 'bullet:b_bank_02', { status: 'edited', text: 'Built and lead a chapter of 5 Scrum Masters, introducing a coaching framework.' });
  assert.equal(run.result.rewrites.find(w => w.bullet_id === 'b_bank_02').text.includes('coaching framework'), true);
  assert.deepEqual(run.result.user_confirmed.bullets, ['b_bank_02']);
  assert.equal(reviewState(run, cv).pendingClaims.length, 0);
  run = decide(run, cv, {}, 'bullet:b_bank_03', { status: 'rejected' });
  assert.ok(!run.result.rewrites.some(w => w.bullet_id === 'b_bank_03'));
  assert.ok(!run.report.warnings.some(w => w.includes('Jira Align')));
  run = decide(run, cv, {}, 'skill:kubernetes', { status: 'rejected' });
  assert.ok(!run.result.selection.skills_selected.includes('Kubernetes'));
  run = decide(run, cv, {}, 'bullet:b_bank_03', null);
  assert.ok(run.result.rewrites.some(w => w.bullet_id === 'b_bank_03'));
  assert.equal(run.originalResult, result);
  assert.ok(result.rewrites.some(w => w.text.includes('90%')), 'original AI result is never mutated');
});
test('a confirmed new number in strict tailoring is the user’s own statement and passes', async () => {
  const { cv, result } = await enhanced();
  const strict = { ...result, tailoringMode: 'tailor', selection: { ...result.selection, skills_selected: null } };
  const run = decide({ id: 'r', result: strict, report: evaluate(strict, cv) }, cv, {}, 'bullet:b_bank_02', { status: 'accepted' });
  assert.ok(run.report.passed, run.report.hardFailures.join('; '));
});
test('live edit check flags numbers the user types that are not in the source', async () => {
  const { cv, result } = await enhanced();
  const item = reviewItems(result, cv).find(i => i.id === 'bullet:b_bank_01');
  assert.equal(checkEdit(item, 'Lead delivery across 6 squads and 45 engineers.', cv).length, 0);
  assert.ok(checkEdit(item, 'Lead delivery across 7 squads.', cv).some(f => f.level === 'claim'));
  assert.deepEqual(verifyQuestions('Reason. Verify: team size? Verify: tool used?'), ['team size?', 'tool used?']);
});
test('applyDecisions with no decisions keeps the AI result and records nothing as confirmed', async () => {
  const { cv, result } = await enhanced();
  const out = applyDecisions(result, {});
  assert.equal(out.rewrites.length, 3);
  assert.deepEqual(out.user_confirmed, { bullets: [], summary: false, skills: [] });
});
