import { test, assert } from './harness.js';
import { loadCV, JD_DELIVERY } from './fixtures/load.js';
import { buildSlice } from '../app/slice/cvSlice.js';
import { render, VERSION } from '../app/prompts/tailor_v1.js';
import { cleanJD } from '../app/intake/clean.js';

test('prompt renders with schema, example, JD and every sliced bullet id exactly once', async () => {
  const cv = await loadCV(); const jd = cleanJD(JD_DELIVERY);
  const { slice, includedBulletIds } = buildSlice(cv, jd);
  const p = render({ jobId: 'JOB1', jdText: jd, jdMeta: { title: 'Delivery Manager', company: 'Falcon Bank' }, slice, localKeywords: ['scrum'], options: { pageTarget: 2 } });
  assert.ok(p.includes('tailor_result_v1')); assert.ok(p.includes('"job_id":"JOB1"')); assert.ok(p.includes('<<<JD')); assert.ok(p.includes('Requirements'));
  for (const id of includedBulletIds) { const n = p.split(`"${id}"`).length - 1; assert.equal(n, 1, `${id} appears ${n} times`); }
  assert.equal(VERSION, 'tailor_v1');
});
test('cover-letter rules only appear when requested', async () => {
  const cv = await loadCV(); const { slice } = buildSlice(cv, JD_DELIVERY);
  const base = { jobId: 'j', jdText: JD_DELIVERY, slice, localKeywords: [] };
  assert.ok(!render({ ...base, options: {} }).includes('Cover letter:'));
  assert.ok(render({ ...base, options: { includeCover: true } }).includes('Cover letter:'));
});
test('cleanJD strips boilerplate and keeps headings', () => { const c = cleanJD(JD_DELIVERY); assert.ok(!/Apply now/.test(c)); assert.ok(!/Show more/.test(c)); assert.ok(/Requirements/.test(c)); });

test('batch prompt covers every job, echoes ids and asks for an array', async () => {
  const cv = await loadCV();
  const { render, VERSION } = await import('../app/prompts/batch_v1.js');
  const { buildSlice } = await import('../app/slice/cvSlice.js');
  const items = [
    { jobId: 'J1', jdText: JD_DELIVERY, jdMeta: { title: 'Delivery Manager', company: 'Falcon' } },
    { jobId: 'J2', jdText: 'Programme Manager\nRequirements\n- Scrum', jdMeta: { title: 'Programme Manager' } },
  ];
  const { slice } = buildSlice(cv, items.map(i => i.jdText).join('\n'));
  const p = render({ items, slice, localKeywords: [], options: { pageTarget: 2 } });
  assert.equal(VERSION, 'batch_v1');
  assert.ok(p.includes('JSON ARRAY with exactly 2 objects'));
  assert.ok(p.includes('job_id="J1"')); assert.ok(p.includes('job_id="J2"'));
  assert.ok(p.includes('Falcon'));
  assert.ok(p.includes('do not let a strong match make a weak one look better'));
});

test('tailor_v4 restores ATS placement rules, headline choice and bullet-level trimming', async () => {
  const cv = await loadCV(); cv.identity.headline_options = ['Technical Project Manager'];
  const { slice } = buildSlice(cv, JD_DELIVERY);
  const v4 = await import('../app/prompts/tailor_v4.js');
  const p = v4.render({ jobId: 'J', jdText: JD_DELIVERY, jdMeta: { title: 'Technical Project Manager' }, slice, options: { pageTarget: 2 } });
  assert.equal(v4.VERSION, 'tailor_v4');
  assert.ok(p.includes('two or three highest-weight requirement terms in the summary'));
  assert.ok(p.includes('8-14 skills'));
  assert.ok(p.includes('- Technical Project Manager'));
  assert.ok(p.includes('selection.headline'));
  assert.ok(p.includes('Keep every employment role with at least one bullet'));
  assert.ok(!p.includes('OLDEST roles first'));
  assert.ok(!p.includes('guaranteed ranking advantage'));
  assert.ok(!p.includes('only where a competency alias says the meaning is identical'));
});
test('frozen prompt versions keep their original rules', async () => {
  const cv = await loadCV(); const { slice } = buildSlice(cv, JD_DELIVERY);
  const v3 = await import('../app/prompts/tailor_v3.js');
  assert.ok(v3.render({ jobId: 'J', jdText: JD_DELIVERY, slice, options: {} }).includes('OLDEST roles first'));
});
test('batch_v3 and enhance_v3 carry the headline options', async () => {
  const cv = await loadCV(); cv.identity.headline_options = ['Technical Project Manager'];
  const { slice } = buildSlice(cv, JD_DELIVERY);
  const b = await import('../app/prompts/batch_v3.js'); const e = await import('../app/prompts/enhance_v3.js');
  const bp = b.render({ items: [{ jobId: 'J1', jdText: JD_DELIVERY, jdMeta: {} }], slice, options: {} });
  assert.ok(bp.includes('- Technical Project Manager')); assert.ok(bp.includes('Keep every employment role'));
  const ep = e.render({ jobId: 'J', jdText: JD_DELIVERY, jdMeta: {}, slice, options: {} });
  assert.ok(ep.includes('- Technical Project Manager')); assert.equal(e.VERSION, 'enhance_v3');
});
