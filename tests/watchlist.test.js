import { test, assert } from './harness.js';
import { detectFeed, feedUrl, parseFeed, parseSmartRecruitersDetail, htmlToText, matchJob, checkWatchlist, fetchJobDetail, toImportInput, isExcludedEmployer, DEFAULT_FILTERS } from '../app/discovery/watchlist.js';
import { prepareJobImport } from '../app/intake/jobImport.js';

// Shapes copied from the providers' public APIs (checked 4 Dec 2026); content is fictional.
const DESC = 'We are hiring a Delivery Manager to lead several Scrum teams, run release planning, manage vendors and report delivery metrics to senior stakeholders across the region.';
const GH = { jobs: [
  { id: 101, title: 'Senior Delivery Manager', absolute_url: 'https://boards.greenhouse.io/acme/jobs/101?gh_jid=101', location: { name: 'Dubai, United Arab Emirates' }, first_published: '2026-12-01T09:00:00-05:00', content: '&lt;p&gt;' + DESC + '&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Scrum&amp;amp;Kanban&lt;/li&gt;&lt;/ul&gt;' },
  { id: 102, title: 'Junior Project Manager', absolute_url: 'https://boards.greenhouse.io/acme/jobs/102', location: { name: 'Dubai' }, content: '' },
  { id: 103, title: 'Programme Manager', absolute_url: 'https://boards.greenhouse.io/acme/jobs/103', location: { name: 'London, UK' }, content: '' },
  { id: 104, title: 'Data Engineer', absolute_url: 'https://boards.greenhouse.io/acme/jobs/104', location: { name: 'Abu Dhabi' }, content: '' },
] };
const LEVER = [{ id: 'abc', text: 'Technical Program Manager', hostedUrl: 'https://jobs.lever.co/beta/abc', createdAt: Date.parse('2026-11-20T00:00:00Z'), categories: { location: 'Abu Dhabi', allLocations: ['Abu Dhabi', 'Remote'] }, descriptionPlain: DESC, lists: [{ text: 'Requirements', content: '<li>8+ years</li>' }], additionalPlain: '' }];
const SR = { content: [{ id: '7001', name: 'Agile Delivery Lead', company: { name: 'Gamma' }, releasedDate: '2026-12-02T08:00:00Z', location: { city: 'Dubai', country: 'ae', fullLocation: 'Dubai, Dubai, United Arab Emirates' } }] };
const SR_DETAIL = { postingUrl: 'https://jobs.smartrecruiters.com/Gamma/7001-agile-delivery-lead', jobAd: { sections: { jobDescription: { title: 'Job Description', text: '<p>' + DESC + '</p>' }, qualifications: { title: 'Qualifications', text: '<ul><li>SAFe</li></ul>' } } } };
const fakeFetch = async url => {
  const body = url.includes('greenhouse') ? GH : url.includes('lever') ? LEVER : url.includes('/postings/7001') ? SR_DETAIL : url.includes('smartrecruiters') ? SR : null;
  if (url.includes('missing')) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => body };
};

test('careers links and API links are recognised for all three providers', () => {
  assert.deepEqual(detectFeed('https://boards.greenhouse.io/Careem'), { provider: 'greenhouse', token: 'careem' });
  assert.deepEqual(detectFeed('https://job-boards.greenhouse.io/acme/jobs/123'), { provider: 'greenhouse', token: 'acme' });
  assert.deepEqual(detectFeed('https://boards-api.greenhouse.io/v1/boards/acme/jobs'), { provider: 'greenhouse', token: 'acme' });
  assert.deepEqual(detectFeed('https://jobs.lever.co/palantir/xyz'), { provider: 'lever', token: 'palantir', region: '' });
  assert.deepEqual(detectFeed('https://jobs.eu.lever.co/acme'), { provider: 'lever', token: 'acme', region: 'eu' });
  assert.deepEqual(detectFeed('https://careers.smartrecruiters.com/DeliveryHero'), { provider: 'smartrecruiters', token: 'DeliveryHero' });
  assert.deepEqual(detectFeed('lever:acme'), { provider: 'lever', token: 'acme' });
  assert.equal(detectFeed('https://www.linkedin.com/jobs/view/1'), null);
  assert.equal(detectFeed('https://www.bayt.com/en/uae/jobs/'), null);
  assert.ok(feedUrl({ provider: 'lever', token: 'acme', region: 'eu' }).startsWith('https://api.eu.lever.co/'));
});
test('feed HTML becomes readable text, including double-encoded Greenhouse content', () => {
  assert.equal(htmlToText('&lt;p&gt;Hello&amp;amp;bye&lt;/p&gt;&lt;ul&gt;&lt;li&gt;One&lt;/li&gt;&lt;/ul&gt;'), 'Hello&bye\n• One');
  assert.equal(htmlToText('<p>A&nbsp;B</p><br>C'), 'A B\n\nC');
});
test('each provider is normalised to the same job shape', () => {
  const gh = parseFeed({ provider: 'greenhouse', token: 'acme', name: 'Acme' }, GH)[0];
  assert.equal(gh.sourceUrl, 'https://boards.greenhouse.io/acme/jobs/101');
  assert.ok(gh.description.startsWith('We are hiring') && gh.description.includes('• Scrum&Kanban'));
  assert.equal(gh.postedAt, '2026-12-01T14:00:00.000Z');
  const lv = parseFeed({ provider: 'lever', token: 'beta', name: 'Beta' }, LEVER)[0];
  assert.equal(lv.location, 'Abu Dhabi, Remote'); assert.ok(lv.description.includes('Requirements\n• 8+ years'));
  const sr = parseFeed({ provider: 'smartrecruiters', token: 'Gamma', name: '' }, SR)[0];
  assert.equal(sr.employer, 'Gamma'); assert.ok(sr.needsDetail);
  const full = parseSmartRecruitersDetail(sr, SR_DETAIL);
  assert.ok(full.description.includes('Qualifications\n• SAFe')); assert.equal(full.sourceUrl, SR_DETAIL.postingUrl);
});
test('matching keeps senior roles in UAE locations and drops junior, other-city and excluded employers', () => {
  const job = (title, location, employer = 'Acme') => ({ title, location, employer });
  assert.ok(matchJob(job('Senior Delivery Manager', 'Dubai, United Arab Emirates')).ok);
  assert.equal(matchJob(job('Junior Project Manager', 'Dubai')).reason, 'excluded term "junior"');
  assert.equal(matchJob(job('Programme Manager', 'London, UK')).reason, 'location');
  assert.equal(matchJob(job('Data Engineer', 'Abu Dhabi')).reason, 'title');
  assert.equal(matchJob(job('Accelerator Program - Events', 'United Arab Emirates')).ok, false);
  assert.equal(matchJob(job('Delivery Manager', 'Dubai', 'Accenture Middle East')).reason, 'excluded employer');
  assert.ok(isExcludedEmployer('Halian Technology'));
  assert.ok(matchJob({ title: 'Agile Delivery Lead', location: 'Somewhere', countryCode: 'ae', employer: 'G' }).ok);
});
test('checking the watchlist keeps local roles, marks title matches and survives a failing employer', async () => {
  const state = { employers: [{ id: '1', name: 'Acme', provider: 'greenhouse', token: 'acme' }, { id: '2', name: 'Gone', provider: 'greenhouse', token: 'missing' }, { id: '3', name: 'Beta', provider: 'lever', token: 'beta' }], filters: DEFAULT_FILTERS };
  const out = await checkWatchlist(state, fakeFetch, { now: '2026-12-04T00:00:00.000Z' });
  assert.deepEqual(out.results.map(r => [r.title, r.titleMatch]), [['Senior Delivery Manager', true], ['Technical Program Manager', true], ['Junior Project Manager', false], ['Data Engineer', false]]);
  assert.equal(out.employers[0].lastMatches, 1); assert.equal(out.employers[0].lastLocal, 3);
  assert.ok(out.employers[1].lastError.includes('No public job board'));
  assert.equal(out.employers[2].lastMatches, 1);
});
test('adding a SmartRecruiters role fetches its description and passes normal import validation', async () => {
  const sr = parseFeed({ provider: 'smartrecruiters', token: 'Gamma', name: 'Gamma' }, SR)[0];
  const full = await fetchJobDetail(sr, fakeFetch);
  const preview = prepareJobImport({ jobs: [toImportInput(full, '2026-12-04T00:00:00.000Z')] }, []);
  assert.equal(preview.ready, 1, JSON.stringify(preview.rows[0].errors));
  assert.equal(preview.rows[0].input.postedAt, '2026-12-02T08:00:00.000Z');
  const dup = prepareJobImport({ jobs: [toImportInput(full)] }, [{ sourceUrl: full.sourceUrl }]);
  assert.equal(dup.duplicates, 1);
});
