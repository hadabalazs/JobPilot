/** Employer watchlist: new roles from employers' own public job feeds, added to the Inbox only when you choose. */
import { useState, useEffect } from 'preact/hooks';
import { html, Chip, Note, Field, toast, fmtDate, fmtDateTime } from './components.js';
import { loadWatchlist, saveWatchlist, addWatchlistJob } from './store.js';
import { PROVIDERS, SUGGESTED_EMPLOYERS, DEFAULT_FILTERS, detectFeed, fetchEmployerJobs, checkWatchlist, isExcludedEmployer } from '../discovery/watchlist.js';
import { jobRedFlags, FLAG_CHIP } from '../intake/redFlags.js';
import { ulid } from '../ids.js';

const STALE_MS = 12 * 36e5;
const lines = s => String(s || '').split(/[\n,]+/).map(x => x.trim().toLowerCase()).filter(Boolean);

export function Watchlist({ cv, refresh, navigate }) {
  const [w, setW] = useState(null);
  const [busy, setBusy] = useState('');
  const [view, setView] = useState('new');
  const [input, setInput] = useState(''), [name, setName] = useState('');
  const [filters, setFilters] = useState(null);
  const persist = async next => { setW(next); await saveWatchlist(next); };

  const checkAll = async (state = w) => {
    if (!state.employers.length) return;
    setBusy('check');
    try {
      const next = await checkWatchlist(state, fetch, { onProgress: ({ employer }) => setBusy('Checking ' + employer.name + '…') });
      await persist(next);
      const fresh = next.results.filter(r => r.titleMatch && !next.seen[r.key]).length;
      toast(fresh ? `${fresh} matching role${fresh === 1 ? '' : 's'} to review` : 'Checked. No new matching roles.');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  useEffect(() => { loadWatchlist().then(state => { setW(state); if (state.employers.length && (!state.lastCheckedAt || Date.now() - Date.parse(state.lastCheckedAt) > STALE_MS)) checkAll(state); }); }, []);
  if (!w) return html`<div class="muted" style="padding:20px">Loading…</div>`;

  const addEmployer = async (feed, label) => {
    if (!feed) { toast('Paste a Greenhouse, Lever or SmartRecruiters careers link, e.g. https://boards.greenhouse.io/careem', 'bad'); return; }
    if (w.employers.some(e => e.provider === feed.provider && e.token.toLowerCase() === feed.token.toLowerCase())) { toast('Already on your watchlist'); return; }
    const employer = { id: ulid(), name: (label || '').trim() || feed.token, ...feed, addedAt: new Date().toISOString() };
    if (isExcludedEmployer(employer.name)) { toast(`${employer.name} is excluded from discovery.`, 'bad'); return; }
    setBusy('add');
    try {
      const jobs = await fetchEmployerJobs(employer);
      if (!jobs.length && feed.provider === 'smartrecruiters') toast('SmartRecruiters returned no open roles. Check the company id in the careers URL.', 'warn');
      const next = { ...w, employers: [...w.employers, { ...employer, name: (label || '').trim() || jobs[0]?.employer || feed.token }] };
      setInput(''); setName('');
      await checkAll(next);
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const removeEmployer = async e => { if (!confirm(`Stop watching ${e.name}?`)) return; await persist({ ...w, employers: w.employers.filter(x => x.id !== e.id), results: w.results.filter(r => !(r.provider === e.provider && r.token === e.token)) }); };
  const mark = async (key, status) => { const seen = { ...w.seen }; if (status) seen[key] = { status, at: new Date().toISOString() }; else delete seen[key]; await persist({ ...w, seen }); };
  const add = async r => {
    setBusy(r.key);
    try {
      const out = await addWatchlistJob(r, cv);
      await mark(r.key, 'added'); await refresh();
      if (out.added) toast(`Added to Inbox: ${r.title}`); else toast(out.reason);
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const saveFilters = async () => { const f = { include: lines(filters.include), exclude: lines(filters.exclude), locations: lines(filters.locations) }; setFilters(null); await checkAll({ ...w, filters: f }); };

  const fresh = w.results.filter(r => r.titleMatch && !w.seen[r.key]);
  const shown = view === 'new' ? fresh : view === 'all' ? w.results.filter(r => !w.seen[r.key]) : w.results.filter(r => w.seen[r.key]);
  const watching = new Set(w.employers.map(e => e.provider + ':' + e.token.toLowerCase()));
  return html`
    <div class="topbar"><div><h1>Employer watchlist</h1><div class="muted small">${w.employers.length} employer${w.employers.length === 1 ? '' : 's'}${w.lastCheckedAt ? ` · last checked ${fmtDateTime(w.lastCheckedAt)}` : ''}</div></div>
      <div class="actions"><button class="btn primary" disabled=${!!busy || !w.employers.length} onClick=${() => checkAll()}>${busy && busy !== 'add' && !busy.includes(':') ? (busy === 'check' ? 'Checking…' : busy) : 'Check now'}</button></div></div>
    <div class="stack">
      <${Note}>Reads the public job feeds employers publish on Greenhouse, Lever and SmartRecruiters, straight from your browser: no scraping, no login, nothing sent to JobPilot's servers. Roles are added to your Inbox only when you click Add. Job boards such as LinkedIn, Bayt and GulfTalent are not read here; use their own email alerts.<//>

      <div class="panel"><div class="head"><h2>Roles</h2>
        <div class="tabs" role="tablist" style="margin:0">
          <button role="tab" class="tab" aria-selected=${view === 'new'} onClick=${() => setView('new')}>Matching your titles (${fresh.length})</button>
          <button role="tab" class="tab" aria-selected=${view === 'all'} onClick=${() => setView('all')}>All roles in your locations (${w.results.filter(r => !w.seen[r.key]).length})</button>
          <button role="tab" class="tab" aria-selected=${view === 'done'} onClick=${() => setView('done')}>Added or dismissed (${w.results.filter(r => w.seen[r.key]).length})</button>
        </div></div><div class="body stack" style="gap:8px">
        ${shown.length ? shown.map(r => { const flags = jobRedFlags({ title: r.title, jdClean: r.description, postedAt: r.postedAt }, cv); const seen = w.seen[r.key]; return html`<div class="contact-row" key=${r.key}>
          <div><b>${r.title}</b> <span class="muted">· ${r.employer}</span>
            <div class="small muted">${r.location}${r.postedAt ? ` · posted ${fmtDate(r.postedAt)}` : ''} · ${PROVIDERS[r.provider]}${!r.titleMatch ? ' · outside your title filters' : ''}</div>
            ${flags.length ? html`<div class="small">${flags.map(f => html`<${Chip} kind=${FLAG_CHIP[f.level][0]}>${FLAG_CHIP[f.level][1]}<//> `)}<span class="muted">${flags.map(f => f.text).join(' ')}</span></div>` : null}
            ${seen ? html`<div class="small"><${Chip} kind=${seen.status === 'added' ? 'good' : ''}>${seen.status === 'added' ? 'Added to Inbox' : 'Dismissed'}<//> ${fmtDate(seen.at)}</div>` : null}</div>
          <div class="actions">
            ${seen ? html`<button class="btn ghost sm" onClick=${() => mark(r.key, null)}>Undo</button>` : html`<button class="btn sm primary" disabled=${!!busy} onClick=${() => add(r)}>${busy === r.key ? 'Adding…' : 'Add to Inbox'}</button><button class="btn ghost sm" onClick=${() => mark(r.key, 'dismissed')}>Dismiss</button>`}
            <a class="btn ghost sm" href=${r.sourceUrl} target="_blank" rel="noopener noreferrer">Posting ↗</a>
          </div></div>`; })
        : html`<p class="small muted">${!w.employers.length ? 'Add employers below to start.' : view === 'new' ? 'No new roles match your title filters. Try "All roles in your locations", or widen the filters.' : 'Nothing here.'}</p>`}
      </div></div>

      <div class="panel"><div class="head"><h2>Employers you watch</h2></div><div class="body stack" style="gap:8px">
        ${w.employers.map(e => html`<div class="contact-row" key=${e.id}><div><b>${e.name}</b> <${Chip}>${PROVIDERS[e.provider]}<//>
            <div class="small ${e.lastError ? 'bad-ink' : 'muted'}">${e.lastError ? e.lastError : e.lastCheckedAt ? `${e.lastTotal} open roles · ${e.lastLocal ?? 0} in your locations · ${e.lastMatches} matching titles` : 'Not checked yet'}</div></div>
          <div class="actions"><button class="btn ghost sm" onClick=${() => removeEmployer(e)}>Remove</button></div></div>`)}
        <div class="row" style="align-items:flex-end">
          <${Field} label="Careers page link" hint="Greenhouse, Lever or SmartRecruiters, e.g. https://jobs.lever.co/company"><input value=${input} onInput=${e => setInput(e.target.value)} placeholder="https://boards.greenhouse.io/…" /><//>
          <${Field} label="Name (optional)"><input value=${name} onInput=${e => setName(e.target.value)} /><//>
          <div class="field"><button class="btn" disabled=${!!busy || !input.trim()} onClick=${() => addEmployer(detectFeed(input), name)}>${busy === 'add' ? 'Checking…' : 'Watch'}</button></div>
        </div>
        <div class="small"><b>Suggested</b> <span class="muted">(each had at least one UAE role when checked on 4 Dec 2026)</span>
          <div style="margin-top:6px">${SUGGESTED_EMPLOYERS.filter(s => !watching.has(s.provider + ':' + s.token.toLowerCase())).map(s => html`<button class="btn ghost sm" style="margin:0 6px 6px 0" disabled=${!!busy} onClick=${() => addEmployer({ provider: s.provider, token: s.token }, s.name)}>+ ${s.name}</button>`)}</div></div>
        <p class="small muted">Many UAE employers (banks, government entities, ADNOC) use their own portals without public feeds. Check those on their sites, or on Dubai Careers and TAMM.</p>
      </div></div>

      <div class="panel"><div class="head"><h2>Filters</h2>${filters ? null : html`<button class="btn ghost sm" onClick=${() => setFilters({ include: w.filters.include.join('\n'), exclude: w.filters.exclude.join('\n'), locations: w.filters.locations.join('\n') })}>Edit filters</button>`}</div><div class="body small">
        ${filters ? html`<div class="row">
            <${Field} label="Title includes any of" hint="One per line"><textarea value=${filters.include} onInput=${e => setFilters(f => ({ ...f, include: e.target.value }))} style="min-height:160px"></textarea><//>
            <${Field} label="Title excludes" hint="One per line"><textarea value=${filters.exclude} onInput=${e => setFilters(f => ({ ...f, exclude: e.target.value }))} style="min-height:160px"></textarea><//>
            <${Field} label="Locations" hint="One per line"><textarea value=${filters.locations} onInput=${e => setFilters(f => ({ ...f, locations: e.target.value }))} style="min-height:160px"></textarea><//>
          </div><div class="actions"><button class="btn primary sm" onClick=${saveFilters}>Save and re-check</button><button class="btn ghost sm" onClick=${() => setFilters({ include: DEFAULT_FILTERS.include.join('\n'), exclude: DEFAULT_FILTERS.exclude.join('\n'), locations: DEFAULT_FILTERS.locations.join('\n') })}>Reset to defaults</button><button class="btn ghost sm" onClick=${() => setFilters(null)}>Cancel</button></div>`
        : html`<p><b>Titles:</b> ${w.filters.include.join(', ')}</p><p><b>Excluding:</b> ${w.filters.exclude.join(', ')}</p><p><b>Locations:</b> ${w.filters.locations.join(', ')}</p><p class="muted">Accenture and Halian are always excluded, as in the daily search.</p>`}
      </div></div>
    </div>`;
}
