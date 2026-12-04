/**
 * Employer watchlist: reads employers' own public job-board feeds (Greenhouse, Lever, SmartRecruiters) straight from
 * the browser. These are documented, key-less, CORS-open APIs published for exactly this use; no scraping, no login.
 * Job boards (LinkedIn, Bayt, GulfTalent…) are deliberately not supported: use their own email alerts instead.
 * Pure parsing/matching here; fetching takes an injectable fetch for tests.
 */
export const PROVIDERS = { greenhouse: 'Greenhouse', lever: 'Lever', smartrecruiters: 'SmartRecruiters' };
/** Same exclusions as the daily cloud search. */
export const EXCLUDED_EMPLOYERS = ['accenture', 'halian'];

/** Verified on 4 Dec 2026 to publish a public feed with at least one UAE role. */
export const SUGGESTED_EMPLOYERS = [
  { name: 'Careem', provider: 'greenhouse', token: 'careem' },
  { name: 'Delivery Hero (talabat)', provider: 'smartrecruiters', token: 'DeliveryHero' },
  { name: 'Tamara', provider: 'greenhouse', token: 'tamara' },
  { name: 'Binance', provider: 'greenhouse', token: 'binance' },
  { name: 'Coinbase', provider: 'greenhouse', token: 'coinbase' },
  { name: 'Datadog', provider: 'greenhouse', token: 'datadog' },
  { name: 'MongoDB', provider: 'greenhouse', token: 'mongodb' },
  { name: 'Databricks', provider: 'greenhouse', token: 'databricks' },
  { name: 'GitLab', provider: 'greenhouse', token: 'gitlab' },
  { name: 'Palantir', provider: 'lever', token: 'palantir' },
];

export const DEFAULT_FILTERS = {
  include: ['delivery manager', 'delivery lead', 'delivery director', 'head of delivery', 'service delivery', 'program manager', 'programme manager', 'program lead', 'programme lead', 'program director', 'programme director', 'technical program', 'project manager', 'project lead', 'project director', 'technical project', 'scrum master', 'agile coach', 'agile delivery', 'pmo', 'release manager', 'transformation', 'portfolio manager', 'engineering manager', 'implementation manager'],
  exclude: ['intern', 'internship', 'graduate', 'junior', 'trainee', 'accelerator', 'builders program', 'early careers', 'apprentice', 'account executive', 'sales', 'accountant', 'legal'],
  locations: ['dubai', 'abu dhabi', 'united arab emirates', 'uae', 'sharjah'],
};

/** Recognise a careers-page URL, an API URL, or "provider:token". */
export function detectFeed(input) {
  const s = String(input || '').trim();
  let m;
  if ((m = /^(greenhouse|lever|smartrecruiters):([\w.-]+)$/i.exec(s))) return { provider: m[1].toLowerCase(), token: m[2] };
  if ((m = /greenhouse\.io\/(?:v1\/boards\/|embed\/job_board\?for=)?([\w-]+)/i.exec(s)) && !/^(v1|embed)$/i.test(m[1])) return { provider: 'greenhouse', token: m[1].toLowerCase() };
  if ((m = /(?:jobs|api)\.(eu\.)?lever\.co\/(?:v0\/postings\/)?([\w.-]+)/i.exec(s))) return { provider: 'lever', token: m[2], region: m[1] ? 'eu' : '' };
  if ((m = /smartrecruiters\.com\/(?:v1\/companies\/)?([\w-]+)/i.exec(s)) && !/^v1$/i.test(m[1])) return { provider: 'smartrecruiters', token: m[1] };
  return null;
}

export function feedUrl({ provider, token, region = '' }) {
  if (provider === 'greenhouse') return `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`;
  if (provider === 'lever') return `https://api.${region === 'eu' ? 'eu.' : ''}lever.co/v0/postings/${encodeURIComponent(token)}?mode=json`;
  if (provider === 'smartrecruiters') return `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(token)}/postings?limit=100`;
  throw new Error('Unknown provider');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' };
const decode = s => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (all, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENTITIES[e.toLowerCase()] ?? all);
/** Feed HTML (sometimes entity-encoded twice) to readable plain text with bullets. */
export function htmlToText(html) {
  let s = String(html || '');
  if (/&lt;\/?[a-z]/i.test(s)) s = decode(s);
  return decode(s.replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\s*li[^>]*>/gi, '\n• ').replace(/<\/\s*(p|div|li|ul|ol|h[1-6]|tr)\s*>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n+• /g, '\n• ').replace(/\n{3,}/g, '\n\n').trim();
}

const iso = v => { const t = typeof v === 'number' ? v : Date.parse(v || ''); return Number.isFinite(t) ? new Date(t).toISOString() : ''; };
/** Normalise any provider's response to { key, provider, token, employer, title, location, sourceUrl, postedAt, description, needsDetail }. */
export function parseFeed(employer, data) {
  const base = { provider: employer.provider, token: employer.token, employer: employer.name };
  if (employer.provider === 'greenhouse') return (data?.jobs || []).map(j => ({ ...base, key: `greenhouse:${employer.token}:${j.id}`, id: String(j.id), title: String(j.title || '').trim(), location: j.location?.name || (j.offices || []).map(o => o.name).join(', '), sourceUrl: String(j.absolute_url || '').replace(/\?gh_jid=\d+$/, ''), postedAt: iso(j.first_published || j.updated_at), description: htmlToText(j.content), needsDetail: false }));
  if (employer.provider === 'lever') return (Array.isArray(data) ? data : []).map(j => ({ ...base, key: `lever:${employer.token}:${j.id}`, id: String(j.id), title: String(j.text || '').trim(), location: [...new Set([j.categories?.location, ...(j.categories?.allLocations || [])].filter(Boolean))].join(', '), sourceUrl: j.hostedUrl || '', postedAt: iso(j.createdAt), description: [j.descriptionPlain, ...(j.lists || []).map(l => `${l.text}\n${htmlToText(l.content)}`), j.additionalPlain].filter(Boolean).join('\n\n').trim(), needsDetail: false }));
  if (employer.provider === 'smartrecruiters') return (data?.content || []).map(j => ({ ...base, employer: employer.name || j.company?.name, key: `smartrecruiters:${employer.token}:${j.id}`, id: String(j.id), title: String(j.name || '').trim(), location: j.location?.fullLocation || [j.location?.city, j.location?.country].filter(Boolean).join(', ') + (j.location?.remote ? ' (remote)' : ''), sourceUrl: `https://jobs.smartrecruiters.com/${encodeURIComponent(employer.token)}/${j.id}`, postedAt: iso(j.releasedDate), description: '', needsDetail: true, countryCode: j.location?.country || '' }));
  return [];
}
/** SmartRecruiters lists omit the description; one detail call per job the user chooses to add. */
export function parseSmartRecruitersDetail(job, detail) {
  const sec = detail?.jobAd?.sections || {};
  const description = ['jobDescription', 'qualifications', 'additionalInformation', 'companyDescription'].map(k => sec[k] ? `${sec[k].title || ''}\n${htmlToText(sec[k].text)}`.trim() : '').filter(Boolean).join('\n\n');
  return { ...job, description, sourceUrl: detail?.postingUrl || job.sourceUrl, needsDetail: false };
}

const norm = s => ` ${String(s || '').toLowerCase().replace(/[^a-z0-9&+]+/g, ' ')} `;
const has = (text, term) => norm(text).includes(norm(term));
export const isExcludedEmployer = name => EXCLUDED_EMPLOYERS.some(x => norm(name).includes(` ${x} `));

/** Does a job fit the user's watchlist filters? Returns the reason it was kept or dropped. */
export function matchJob(job, filters = DEFAULT_FILTERS) {
  const f = { ...DEFAULT_FILTERS, ...filters };
  if (isExcludedEmployer(job.employer)) return { ok: false, reason: 'excluded employer' };
  const loc = `${job.location} ${job.countryCode === 'ae' ? 'united arab emirates' : ''}`;
  if (f.locations.length && !f.locations.some(t => has(loc, t))) return { ok: false, reason: 'location' };
  const hit = f.include.find(t => has(job.title, t));
  if (f.include.length && !hit) return { ok: false, reason: 'title' };
  const bad = f.exclude.find(t => has(job.title, t));
  if (bad) return { ok: false, reason: `excluded term "${bad}"` };
  return { ok: true, reason: hit ? `title mentions "${hit}"` : 'matches' };
}

export async function fetchEmployerJobs(employer, fetchImpl = globalThis.fetch, { signal } = {}) {
  const res = await fetchImpl(feedUrl(employer), { signal, headers: { accept: 'application/json' } });
  if (res.status === 404) throw new Error('No public job board found for this name. Check the careers page URL.');
  if (!res.ok) throw new Error(`${PROVIDERS[employer.provider]} returned ${res.status}`);
  return parseFeed(employer, await res.json());
}
export async function fetchJobDetail(job, fetchImpl = globalThis.fetch) {
  if (!job.needsDetail) return job;
  const res = await fetchImpl(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(job.token)}/postings/${encodeURIComponent(job.id)}`, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`SmartRecruiters returned ${res.status} for the job description`);
  return parseSmartRecruitersDetail(job, await res.json());
}

/**
 * Check every employer, one at a time. Returns updated employer records (last check, counts, errors) and all matches.
 * One employer failing never stops the others.
 */
export async function checkWatchlist(state, fetchImpl = globalThis.fetch, { now = new Date().toISOString(), onProgress = () => {}, signal } = {}) {
  const employers = [], matches = [];
  for (const [i, e] of (state.employers || []).entries()) {
    onProgress({ index: i, employer: e });
    try {
      const jobs = await fetchEmployerJobs(e, fetchImpl, { signal });
      // Keep every role in the watched locations; titleMatch marks the ones that fit your title filters.
      const local = jobs.map(j => ({ j, m: matchJob(j, state.filters) })).filter(x => x.m.ok || !['location', 'excluded employer'].includes(x.m.reason))
        .map(x => ({ ...x.j, titleMatch: x.m.ok, matchReason: x.m.reason }));
      matches.push(...local);
      employers.push({ ...e, lastCheckedAt: now, lastError: '', lastTotal: jobs.length, lastLocal: local.length, lastMatches: local.filter(x => x.titleMatch).length });
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      employers.push({ ...e, lastCheckedAt: now, lastError: err.message });
    }
  }
  matches.sort((a, b) => (b.titleMatch - a.titleMatch) || (b.postedAt || '').localeCompare(a.postedAt || ''));
  return { ...state, employers, results: matches, lastCheckedAt: now };
}

/** Watchlist match → job-import input (validated and de-duplicated by the normal import path). */
export function toImportInput(job, now = new Date().toISOString()) {
  return { title: job.title, company: job.employer, location: job.location, sourceUrl: job.sourceUrl, description: job.description, postedAt: job.postedAt, sourcedAt: now, notes: `From your employer watchlist (${PROVIDERS[job.provider]} feed).` };
}
