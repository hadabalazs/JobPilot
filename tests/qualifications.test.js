import { test, assert } from './harness.js';
import { loadCV, JD_DELIVERY, GOOD_RESULT } from './fixtures/load.js';
import { qualificationCheck, requirementLines, cvYears } from '../app/matching/requirements.js';
import { reviewItems, decide, newCredentials } from '../app/guardrails/suggestions.js';
import { evaluate } from '../app/guardrails/report.js';
import { buildRenderModel } from '../app/render/cvModel.js';
import * as v5 from '../app/prompts/enhance_v5.js';
import * as v4 from '../app/prompts/enhance_v4.js';

const NOW = new Date('2026-12-04T00:00:00Z');
test('requirement lines split required from preferred and skip headings', () => {
  const lines = requirementLines(JD_DELIVERY);
  assert.ok(lines.length >= 5);
  assert.ok(!lines.some(l => /^requirements$/i.test(l.text)));
  assert.equal(lines.find(l => l.text.startsWith('8+ years')).kind, 'required');
  assert.equal(lines.find(l => /SPC/.test(l.text)).kind, 'preferred');
});
test('CV years count overlapping roles once and skip side projects', async () => {
  const cv = await loadCV();
  const y = cvYears(cv, NOW);
  assert.ok(y > 11 && y < 13, String(y));
  const overlap = { experience: [{ start: '2020-01', end: '2021-12' }, { start: '2021-01', end: '2022-12' }, { start: '2010-01', end: '2015-12', kind: 'side_project' }] };
  assert.equal(cvYears(overlap, NOW), 3);
});
test('qualification check: fixture CV meets all basic qualifications with evidence', async () => {
  const cv = await loadCV();
  const q = qualificationCheck(JD_DELIVERY, cv, { now: NOW });
  assert.ok(q.summary.meetsAllBasic);
  assert.ok(q.items.filter(i => i.kind === 'required').every(i => i.evidence));
});
test('credentials: missing ones are not evidenced, OR lists and higher degrees are handled', async () => {
  const cv = await loadCV();
  const q = qualificationCheck('Requirements\n- PMP certification is mandatory\n- PMP or Professional Scrum Master certification\n- Bachelor degree in a related field\n- 20+ years leading delivery teams', cv, { now: NOW });
  const st = t => q.items.find(i => i.text.startsWith(t)).status;
  assert.equal(st('PMP certification'), 'missing');
  assert.equal(st('PMP or'), 'met');
  assert.equal(st('Bachelor'), 'partial');
  assert.equal(st('20+ years'), 'partial');
  assert.ok(!q.summary.meetsAllBasic);
});
test('evidence left out of this CV version is pointed out', async () => {
  const cv = await loadCV();
  const result = GOOD_RESULT('j');
  result.selection.bullet_ids_in_order.exp_bank = ['b_bank_01'];
  const model = buildRenderModel(cv, result);
  const q = qualificationCheck('Requirements\n- Vendor management and SLA negotiation with offshore teams', cv, { model, now: NOW });
  assert.equal(q.items[0].evidence.id, 'b_bank_04');
  assert.ok(q.items[0].notes.some(n => n.includes('left out')));
});
test('tailoring can never add a credential, even when the user tries to accept it', async () => {
  const cv = await loadCV();
  assert.deepEqual(newCredentials('Certified PMP and SAFe Agilist', cv), ['PMP']);
  const result = { ...GOOD_RESULT('j'), tailoringMode: 'enhance', rewrites: [{ bullet_id: 'b_bank_02', text: 'PMP-certified lead of a chapter of 5 Scrum Masters.', reason: '', keywords_injected: [] }] };
  result.selection.skills_selected = ['PRINCE2'];
  const items = reviewItems(result, cv);
  assert.ok(items.every(i => i.tier === 'new_claim' && i.flags.some(f => f.level === 'forbidden')));
  const run = { id: 'r', result, report: evaluate(result, cv) };
  assert.throws(() => decide(run, cv, {}, 'bullet:b_bank_02', { status: 'accepted' }));
  assert.throws(() => decide(run, cv, {}, 'skill:prince2', { status: 'accepted' }));
  assert.throws(() => decide(run, cv, {}, 'bullet:b_bank_02', { status: 'edited', text: 'PMP-certified chapter lead.' }));
  const fixed = decide(run, cv, {}, 'bullet:b_bank_02', { status: 'edited', text: 'Built and lead a chapter of 5 Scrum Masters.' });
  assert.equal(fixed.decisions['bullet:b_bank_02'].status, 'edited');
});
test('enhance_v5 asks for figures instead of estimating them; v4 is unchanged', () => {
  const p = v5.systemText();
  assert.equal(v5.VERSION, 'enhance_v5');
  assert.ok(p.includes('Never write a number the source does not contain'));
  assert.ok(!p.includes('hedged estimate'));
  assert.ok(v4.systemText().includes('hedged estimate'));
});
