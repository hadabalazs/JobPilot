import { test, assert } from './harness.js';
import { loadCV, JD_DELIVERY } from './fixtures/load.js';
import { parseCsv, parseConnectionsCsv, companyKey, companyMatch, mergeContacts, warmPaths, contactRole, topCompanies } from '../app/network/contacts.js';
import { addBusinessDays, followUpPlan, dueFollowUps } from '../app/tracker/followUp.js';
import { digest } from '../app/tracker/pipeline.js';
import { channelStats } from '../app/tracker/channels.js';
import { checkOutreach, templateDraft, parseOutreachResponse, buildOutreachPrompt, OUTREACH_KINDS, OUTREACH_FORMATS } from '../app/network/outreach.js';
import * as outreachV1 from '../app/prompts/outreach_v1.js';

// Synthetic export in LinkedIn's layout: a "Notes" preamble, then the header row. All people are fictional.
const CSV = `Notes:
"When exporting your connection data, you may notice that some of the email addresses are missing."

First Name,Last Name,URL,Email Address,Company,Position,Connected On
Dana,Example,https://www.linkedin.com/in/dana-example,dana@example.com,Falcon Bank PJSC,Head of Digital Delivery,01 Mar 2023
Sam,"Quote, Jr",https://www.linkedin.com/in/sam-q,,Falcon Bank,Talent Acquisition Partner,02 Apr 2022
Lee,Person,https://evil.example.com/x,,Other Co LLC,Engineer,03 May 2021
,,,,Some Co,,
Rae,Peer,https://www.linkedin.com/in/rae-peer,,Falcon Bank,Business Analyst,04 Jun 2020
`;
const JOB = { id: 'j1', title: 'Delivery Manager – Digital Banking', company: 'Falcon Bank', location: 'Dubai, UAE', jdClean: JD_DELIVERY, status: 'selected' };

test('CSV parser handles quoted commas, doubled quotes and CRLF', () => {
  const rows = parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\r\n');
  assert.deepEqual(rows, [['a', 'b, c', 'say "hi"'], ['1', '2', '3']]);
});
test('LinkedIn Connections.csv: finds header after notes, drops emails and non-LinkedIn URLs, skips blank names', () => {
  const r = parseConnectionsCsv(CSV);
  assert.equal(r.error, undefined);
  assert.equal(r.contacts.length, 4);
  assert.equal(r.skipped, 1);
  assert.equal(r.contacts[1].lastName, 'Quote, Jr');
  assert.ok(r.contacts.every(c => !('email' in c) && !JSON.stringify(c).includes('@example.com')));
  assert.equal(r.contacts[2].profileUrl, '');
});
test('Connections import rejects files without a LinkedIn header', () => {
  assert.ok(parseConnectionsCsv('name,company\nA,B').error);
});
test('company names normalise legal suffixes and match whole words only', () => {
  assert.equal(companyKey('Emirates NBD PJSC'), 'emirates nbd');
  assert.equal(companyKey('Acme FZ-LLC'), 'acme');
  assert.equal(companyMatch('Falcon Bank PJSC', 'falcon bank'), 'exact');
  assert.equal(companyMatch('Falcon Bank Group Technology', 'Falcon Bank'), 'partial');
  assert.equal(companyMatch('Falconry Ltd', 'Falcon'), null);
  assert.equal(companyMatch('', 'Falcon'), null);
});
test('re-import keeps ids and the user notes, refreshes title, and de-duplicates', () => {
  const first = mergeContacts([], parseConnectionsCsv(CSV).contacts);
  assert.equal(first.added, 4);
  const saved = first.upserts.map(c => (c.name === 'Dana Example' ? { ...c, relationship: 'Worked together at a previous employer' } : c));
  const changed = parseConnectionsCsv(CSV.replace('Head of Digital Delivery', 'Director of Delivery')).contacts;
  const second = mergeContacts(saved, [...changed, changed[0]]);
  assert.equal(second.added, 0); assert.equal(second.updated, 1); assert.equal(second.unchanged, 3);
  const dana = second.upserts[0];
  assert.equal(dana.id, saved[0].id);
  assert.equal(dana.position, 'Director of Delivery');
  assert.equal(dana.relationship, 'Worked together at a previous employer');
});
test('warm paths rank recruiters and same-function leaders first and detect a former employer', async () => {
  const cv = await loadCV();
  const contacts = mergeContacts([], parseConnectionsCsv(CSV).contacts).upserts;
  const w = warmPaths(JOB, contacts, cv);
  assert.equal(w.contacts.length, 3);
  assert.equal(w.contacts[0].contact.name, 'Dana Example');
  assert.ok(w.contacts[0].sameFunction);
  assert.equal(w.contacts[2].role, 'peer');
  assert.equal(w.formerEmployer.length, 0);
  const former = warmPaths({ ...JOB, company: cv.experience[0].employer }, contacts, cv);
  assert.equal(former.formerEmployer[0].id, cv.experience[0].id);
  assert.equal(contactRole('Senior Talent Acquisition Specialist'), 'recruiter');
  assert.equal(topCompanies(contacts)[0].count, 3);
});

test('business days skip Saturday and Sunday', () => {
  assert.equal(addBusinessDays('2026-12-04T09:00:00.000Z', 1), '2026-12-07T09:00:00.000Z'); // Fri → Mon
  assert.equal(addBusinessDays('2026-12-01T09:00:00.000Z', 5), '2026-12-08T09:00:00.000Z'); // Tue → next Tue
});
test('follow-up cadence: wait, due, second follow-up, then stop', () => {
  const job = { id: 'a', status: 'applied' };
  const applied = { id: 'e1', jobId: 'a', kind: 'status_change', toStatus: 'applied', at: '2026-12-01T09:00:00.000Z' };
  const at = s => Date.parse(s);
  assert.equal(followUpPlan(job, [applied], {}, at('2026-12-07T09:00:00Z')).state, 'waiting');
  const due = followUpPlan(job, [applied], {}, at('2026-12-08T10:00:00Z'));
  assert.equal(due.state, 'due'); assert.equal(due.attempt, 1);
  const sent1 = { id: 'e2', jobId: 'a', kind: 'follow_up_sent', at: '2026-12-08T10:00:00.000Z' };
  const second = followUpPlan(job, [applied, sent1], {}, at('2026-12-15T10:00:00Z'));
  assert.equal(second.state, 'waiting'); assert.equal(second.attempt, 2); assert.equal(second.dueAt, '2026-12-22T10:00:00.000Z');
  const sent2 = { ...sent1, id: 'e3', at: '2026-12-22T11:00:00.000Z' };
  assert.equal(followUpPlan(job, [applied, sent1, sent2], {}, at('2027-01-30T00:00:00Z')).state, 'done');
  assert.equal(followUpPlan({ ...job, status: 'screening' }, [applied], {}, at('2027-01-30T00:00:00Z')).state, 'inactive');
  assert.equal(followUpPlan(job, [applied], { followUpBusinessDays: 2 }, at('2026-12-03T10:00:00Z')).state, 'due');
});
test('follow-ups from an earlier application round are ignored after re-applying', () => {
  const job = { id: 'a', status: 'applied' };
  const old = { id: 'o', jobId: 'a', kind: 'follow_up_sent', at: '2026-01-01T00:00:00.000Z' };
  const applied = { id: 'e1', jobId: 'a', kind: 'status_change', toStatus: 'applied', at: '2026-12-01T09:00:00.000Z' };
  assert.equal(followUpPlan(job, [old, old, applied], {}, Date.parse('2026-12-09T00:00:00Z')).attempt, 1);
});
test('pipeline digest uses the business-day cadence and skips archived jobs', () => {
  const events = [{ id: 'e1', jobId: 'a', kind: 'status_change', toStatus: 'applied', at: '2026-12-01T09:00:00.000Z' }, { id: 'e2', jobId: 'b', kind: 'status_change', toStatus: 'applied', at: '2026-12-01T09:00:00.000Z' }];
  const jobs = [{ id: 'a', status: 'applied' }, { id: 'b', status: 'applied', archived: 1 }];
  const d = digest(jobs, events, Date.parse('2026-12-09T00:00:00Z'));
  assert.equal(d.followUpsDue.length, 1); assert.equal(d.followUpsDue[0].jobId, 'a');
  assert.equal(dueFollowUps(jobs, events, {}, Date.parse('2026-12-02T00:00:00Z')).length, 0);
});

test('channel stats count reached stages from history, not only current status', () => {
  const jobs = [
    { id: '1', status: 'closed_lost', channel: 'referral' },
    { id: '2', status: 'interviewing', channel: 'referral' },
    { id: '3', status: 'applied', channel: 'job_board' },
    { id: '4', status: 'applied' },
    { id: '5', status: 'selected', channel: 'job_board' },
  ];
  const events = [{ jobId: '1', kind: 'status_change', toStatus: 'interviewing' }];
  const s = channelStats(jobs, events);
  assert.equal(s.totalApplied, 4); assert.equal(s.untagged, 1);
  const ref = s.rows.find(r => r.channel === 'referral');
  assert.equal(ref.interviews, 2); assert.equal(ref.interviewRate, 1); assert.ok(ref.lowSample);
  assert.equal(s.rows[0].channel, 'referral');
  assert.equal(s.rows.at(-1).channel, 'untagged');
});

test('every template draft passes the outreach checks for every kind and format', async () => {
  const cv = await loadCV();
  const contact = { id: 'c', firstName: 'Dana', name: 'Dana Example', company: 'Falcon Bank', position: 'Head of Digital Delivery' };
  for (const k of OUTREACH_KINDS) for (const f of OUTREACH_FORMATS) for (const c of [contact, null]) {
    const text = templateDraft({ kind: k.id, job: JOB, contact: c, cv, format: f.id });
    const r = checkOutreach(text, { cv, job: JOB, contact: c, format: f.id });
    assert.ok(r.passed, `${k.id}/${f.id}: ${r.hard.join('; ')}`);
    assert.equal(r.warn.length, 0, `${k.id}/${f.id}: ${r.warn.join('; ')}`);
  }
});
test('outreach checks block invented numbers, placeholders, overlong text and forbidden claims', async () => {
  const cv = await loadCV();
  const ctx = { cv, job: JOB, format: 'linkedin_message', settings: { forbiddenClaims: ['PMP certified'] } };
  assert.ok(checkOutreach('Hi Dana, I cut release lead time from 6 weeks to 2 weeks. Could we talk?', ctx).passed);
  assert.ok(checkOutreach('Hi Dana, I saved AED 4,000,000 last year. Could we talk?', ctx).hard.some(h => /4000000/.test(h)));
  assert.ok(checkOutreach('Hi [Name], could we talk?', ctx).hard.some(h => /placeholder/.test(h)));
  assert.ok(checkOutreach('Hi Dana, could we talk? ' + 'x'.repeat(400), ctx).hard.some(h => /under 400/.test(h)));
  assert.ok(checkOutreach('Hi Dana, I am PMP certified. Could we talk?', ctx).hard.some(h => /Forbidden/.test(h)));
});
test('outreach checks warn on unrecorded relationships and unknown names, not recorded ones', async () => {
  const cv = await loadCV();
  const contact = { name: 'Dana Example', company: 'Falcon Bank' };
  const text = 'Hi Dana, great to meet you at the summit. I used Kubernetes daily. Could we talk?';
  const r = checkOutreach(text, { cv, job: JOB, contact });
  assert.ok(r.passed);
  assert.ok(r.warn.some(w => /already know/.test(w)));
  assert.ok(r.warn.some(w => /Kubernetes/.test(w)));
  const known = checkOutreach('Hi Dana, great to meet you at the summit. Could we talk?', { cv, job: JOB, contact: { ...contact, relationship: 'Met at a summit' } });
  assert.ok(!known.warn.some(w => /already know/.test(w)));
});
test('outreach AI responses parse, and unknown evidence ids are reported', async () => {
  const cv = await loadCV();
  const r = parseOutreachResponse('```json\n{"message":"Hi Dana, could we talk?","evidence_bullet_ids":["b_bank_01","b_fake"]}\n```', cv);
  assert.ok(r.ok); assert.deepEqual(r.evidenceIds, ['b_bank_01']); assert.deepEqual(r.unknownIds, ['b_fake']);
  assert.ok(!parseOutreachResponse('{"nope":1}', cv).ok);
});
test('outreach_v1 prompt carries the limit, the no-fabrication rules and only a CV extract', async () => {
  const cv = await loadCV();
  const p = buildOutreachPrompt({ kind: 'referral_ask', format: 'connection_note', job: JOB, contact: { firstName: 'Dana', name: 'Dana Example', company: 'Falcon Bank', position: 'Head', relationship: '' }, cv });
  assert.equal(outreachV1.VERSION, 'outreach_v1'); assert.equal(p.version, 'outreach_v1');
  assert.ok(p.promptText.includes('Hard limit: 300 characters'));
  assert.ok(p.promptText.includes('Never invent numbers'));
  assert.ok(p.promptText.includes('Do not claim a prior relationship'));
  assert.ok(!p.promptText.includes(cv.identity.email) && !p.promptText.includes(cv.identity.phone));
});
