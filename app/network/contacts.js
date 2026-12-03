/**
 * Local-only contacts imported from the user's own LinkedIn "Connections.csv" export.
 * Nothing here scrapes LinkedIn, enriches contacts from third parties, or syncs to the cloud.
 * Email addresses in the export are dropped on purpose: JobPilot never sends messages itself.
 */
import { ulid, nowIso } from '../ids.js';

/** RFC 4180-style CSV parser: quoted fields, doubled quotes, CRLF and newlines inside quotes. */
export function parseCsv(text) {
  const s = String(text || '').replace(/^﻿/, '');
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}

const LEGAL_SUFFIX = /\b(l\s?l\s?c|ltd|limited|fz\s?llc|fzco|fze|fz|dmcc|pjsc|psc|inc|incorporated|corp|corporation|plc|gmbh|bv|ag|llp|group|holding|holdings|international|intl|uae|middle east|mena)\b/g;
/** Normalised company name for matching ("Emirates NBD PJSC" → "emirates nbd"). */
export function companyKey(name) {
  return String(name || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9؀-ۿ]+/g, ' ')
    .replace(LEGAL_SUFFIX, ' ').replace(/^\s*the\s+/, ' ').replace(/\s+/g, ' ').trim();
}
/** 'exact' when normalised names are equal, 'partial' when one is a whole-word prefix of the other, else null. */
export function companyMatch(a, b) {
  const x = companyKey(a), y = companyKey(b);
  if (!x || !y) return null;
  if (x === y) return 'exact';
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 4 && long.startsWith(short + ' ') ? 'partial' : null;
}

const profileKey = url => String(url || '').trim().toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/^https?:\/\/(www\.)?/, '');
export const contactKey = c => profileKey(c.profileUrl) || `${String(c.name || '').toLowerCase().trim()}|${companyKey(c.company)}`;

const COLS = { firstName: /^first ?name$/i, lastName: /^last ?name$/i, profileUrl: /^(url|profile ?url)$/i, company: /^company$/i, position: /^(position|title|job title)$/i, connectedOn: /^connected ?on$/i };
/**
 * Parse a LinkedIn Connections.csv export. LinkedIn prefixes the file with a few "Notes:" lines,
 * so the header row is located rather than assumed to be first.
 * @returns {{ contacts: object[], skipped: number, error?: string }}
 */
export function parseConnectionsCsv(text) {
  const rows = parseCsv(text);
  const h = rows.findIndex(r => r.some(c => COLS.firstName.test(c.trim())) && r.some(c => COLS.lastName.test(c.trim())));
  if (h === -1) return { contacts: [], skipped: 0, error: 'No "First Name, Last Name" header found. Use the Connections.csv file from your LinkedIn data export.' };
  const idx = Object.fromEntries(Object.entries(COLS).map(([k, rx]) => [k, rows[h].findIndex(c => rx.test(c.trim()))]));
  const at = (r, k) => (idx[k] >= 0 ? String(r[idx[k]] || '').trim() : '');
  const contacts = []; let skipped = 0;
  for (const r of rows.slice(h + 1)) {
    const firstName = at(r, 'firstName'), lastName = at(r, 'lastName');
    const name = [firstName, lastName].filter(Boolean).join(' ');
    if (!name) { skipped++; continue; }
    const url = at(r, 'profileUrl');
    contacts.push({ firstName, lastName, name, profileUrl: /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(url) ? url : '', company: at(r, 'company'), position: at(r, 'position'), connectedOn: at(r, 'connectedOn') });
  }
  return { contacts, skipped };
}

/**
 * Merge freshly imported contacts into saved ones. Keeps ids and the user's own notes/relationship;
 * refreshes company and position from the newer export. Pure — the caller persists `upserts`.
 */
export function mergeContacts(existing, incoming, now = nowIso()) {
  const byKey = new Map(existing.map(c => [contactKey(c), c]));
  const upserts = []; let added = 0, updated = 0, unchanged = 0;
  const seen = new Set();
  for (const c of incoming) {
    const key = contactKey(c);
    if (seen.has(key)) continue; seen.add(key);
    const cur = byKey.get(key);
    if (!cur) { upserts.push({ id: ulid(), ...c, companyKey: companyKey(c.company), source: 'linkedin_csv', notes: '', relationship: '', createdAt: now, updatedAt: now }); added++; continue; }
    const next = { ...cur, firstName: c.firstName, lastName: c.lastName, name: c.name, profileUrl: c.profileUrl || cur.profileUrl, company: c.company, companyKey: companyKey(c.company), position: c.position, connectedOn: c.connectedOn || cur.connectedOn };
    if (['company', 'position', 'profileUrl', 'name', 'connectedOn'].some(k => next[k] !== cur[k])) { upserts.push({ ...next, updatedAt: now }); updated++; } else unchanged++;
  }
  return { upserts, added, updated, unchanged };
}

const RECRUITER = /recruit|talent|sourc|\bhr\b|human resources|people (partner|operations)|hiring/i;
const LEADER = /\b(head|director|vp|vice president|chief|cto|cio|coo|ceo|cdo|founder|co-founder|partner|general manager|gm|svp|evp)\b/i;
const MANAGER = /\b(manager|lead|principal)\b/i;
/** Rough role of a contact, from their job title only. */
export function contactRole(position) {
  const p = String(position || '');
  if (RECRUITER.test(p)) return 'recruiter';
  if (LEADER.test(p)) return 'leader';
  if (MANAGER.test(p)) return 'manager';
  return 'peer';
}
export const ROLE_LABELS = { recruiter: 'Recruiter / HR', leader: 'Senior leader', manager: 'Manager', peer: 'Colleague' };
const ROLE_WEIGHT = { recruiter: 3, leader: 3, manager: 2, peer: 1 };
const FUNCTION_WORDS = ['delivery', 'project', 'program', 'programme', 'agile', 'scrum', 'pmo', 'portfolio', 'engineering', 'technology', 'digital', 'product', 'transformation', 'it'];

/**
 * Who you already know at this job's company, ranked by likely usefulness, and whether you used to work there.
 * Ranking: recruiters and senior leaders first, then people whose title overlaps the job's function.
 */
export function warmPaths(job, contacts, cv) {
  const company = job?.company || '';
  const titleWords = new Set(String(job?.title || '').toLowerCase().match(/[a-z]+/g) || []);
  const relevantWords = FUNCTION_WORDS.filter(w => titleWords.has(w));
  const matches = [];
  for (const contact of contacts || []) {
    const match = companyMatch(contact.company, company);
    if (!match) continue;
    const role = contactRole(contact.position);
    const pos = String(contact.position || '').toLowerCase();
    const sameFunction = relevantWords.some(w => pos.includes(w));
    matches.push({ contact, match, role, sameFunction, score: ROLE_WEIGHT[role] + (sameFunction ? 2 : 0) + (match === 'exact' ? 1 : 0) });
  }
  matches.sort((a, b) => b.score - a.score || a.contact.name.localeCompare(b.contact.name));
  const formerEmployer = (cv?.experience || []).filter(r => companyMatch(r.employer, company)).map(r => ({ id: r.id, employer: r.employer, title: r.title }));
  return { company, contacts: matches, formerEmployer };
}

/** Most-connected companies, for the Network overview. */
export function topCompanies(contacts, n = 12) {
  const counts = new Map();
  for (const c of contacts) { const k = companyKey(c.company); if (!k) continue; const cur = counts.get(k) || { name: c.company, count: 0 }; cur.count++; counts.set(k, cur); }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, n);
}
