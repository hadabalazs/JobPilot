/** Your own LinkedIn connections, kept on this device, and the warm paths they open into active jobs. */
import { useState, useEffect, useMemo } from 'preact/hooks';
import { html, Chip, Note, toast, readFileText } from './components.js';
import { loadContacts, saveContact, importConnections, clearContacts } from './store.js';
import { warmPaths, topCompanies, contactRole, ROLE_LABELS } from '../network/contacts.js';

const ACTIVE = ['inbox', 'scored', 'selected', 'tailored', 'ready', 'applied'];
const PAGE = 100;

export function Network({ jobs, cv, navigate }) {
  const [contacts, setContacts] = useState(null);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const reload = async () => setContacts(await loadContacts());
  useEffect(() => { reload(); }, []);

  const onFile = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    setBusy(true);
    try {
      const r = await importConnections(await readFileText(f));
      toast(`${r.total} connections read · ${r.added} new · ${r.updated} updated${r.skipped ? ` · ${r.skipped} rows skipped` : ''}`);
      await reload();
    } catch (err) { toast(err.message, 'bad'); } finally { setBusy(false); }
  };
  const removeAll = async () => {
    if (!confirm(`Delete all ${contacts.length} imported connections from this browser? Your notes on them will be lost. Jobs and CVs are not affected.`)) return;
    await clearContacts(); toast('Connections deleted from this browser'); await reload();
  };
  const saveRel = async (c, value) => { if ((c.relationship || '') === value.trim()) return; await saveContact({ ...c, relationship: value.trim() }); await reload(); };

  const warm = useMemo(() => !contacts?.length ? [] : jobs.filter(j => !j.archived && ACTIVE.includes(j.status) && j.company)
    .map(job => ({ job, ...warmPaths(job, contacts, cv) }))
    .filter(x => x.contacts.length || x.formerEmployer.length)
    .sort((a, b) => b.formerEmployer.length - a.formerEmployer.length || b.contacts.length - a.contacts.length), [contacts, jobs, cv]);
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = (contacts || []).slice().sort((a, b) => a.name.localeCompare(b.name));
    return t ? list.filter(c => [c.name, c.company, c.position, c.relationship].some(x => String(x || '').toLowerCase().includes(t))) : list;
  }, [contacts, q]);

  if (contacts === null) return html`<div class="muted" style="padding:20px">Loading…</div>`;
  return html`
    <div class="topbar"><div><h1>Network</h1><div class="muted small">${contacts.length} connection${contacts.length === 1 ? '' : 's'} · stored only in this browser</div></div>
      <div class="actions"><label class="btn primary" aria-disabled=${busy}>${busy ? 'Importing…' : contacts.length ? 'Re-import Connections.csv' : 'Import Connections.csv'}<input type="file" accept=".csv,text/csv" onChange=${onFile} disabled=${busy} style="display:none" /></label></div></div>
    <div class="stack">
      ${!contacts.length ? html`<div class="panel"><div class="body stack small">
        <b>Find who you already know at the companies you apply to.</b>
        <p>Referred candidates reach interview many times more often than cold applicants. Import your own LinkedIn connections and JobPilot shows, on each job, who you know there.</p>
        <ol style="margin:0;padding-left:18px"><li>On LinkedIn, open <b>Settings → Data privacy → Get a copy of your data</b>.</li><li>Choose <b>Connections</b> only and request the archive. LinkedIn emails a link, usually within minutes.</li><li>Unzip it and import <b>Connections.csv</b> here.</li></ol>
      </div></div>` : null}
      <${Note}>Your connections stay in this browser's local storage. They are not synced to the cloud or sent to any AI provider. Email addresses in the file are discarded. App settings → Backup does include them, so keep backup files private. Re-import any time; notes you add are kept.<//>

      ${contacts.length ? html`<div class="panel"><div class="head"><h2>Warm paths into your active jobs</h2><span class="muted small">${warm.length} job${warm.length === 1 ? '' : 's'}</span></div><div class="body stack" style="gap:10px">
        ${warm.length ? warm.map(w => html`<div class="contact-row" key=${w.job.id}>
          <div><b>${w.job.title}</b> <span class="muted">@ ${w.job.company}</span>
            <div class="small">${w.formerEmployer.length ? html`<${Chip} kind="good">former employer<//> ` : null}${w.contacts.length ? `${w.contacts.length} connection${w.contacts.length === 1 ? '' : 's'}: ${w.contacts.slice(0, 3).map(m => m.contact.name).join(', ')}${w.contacts.length > 3 ? '…' : ''}` : ''}</div></div>
          <div class="actions"><button class="btn sm" onClick=${() => navigate('#/job/' + w.job.id + '/outreach')}>Open outreach</button></div>
        </div>`) : html`<p class="small muted">None of your active jobs are at companies where you have a first-degree connection. Try second-degree introductions, or target companies from the list below.</p>`}
      </div></div>
      <div class="panel"><div class="head"><h2>Where your network is</h2></div><div class="body small">${topCompanies(contacts).map(c => html`<span class="chip" style="margin:0 6px 6px 0">${c.name} · ${c.count}</span>`)}</div></div>
      <div class="panel"><div class="head"><h2>Connections</h2><input type="search" value=${q} onInput=${e => { setQ(e.target.value); setLimit(PAGE); }} placeholder="Search name, company, title…" aria-label="Search connections" style="max-width:260px" /></div><div class="body stack" style="gap:8px">
        ${filtered.slice(0, limit).map(c => html`<div class="contact-row" key=${c.id}>
          <div><b>${c.profileUrl ? html`<a href=${c.profileUrl} target="_blank" rel="noopener noreferrer">${c.name} ↗</a>` : c.name}</b> <${Chip}>${ROLE_LABELS[contactRole(c.position)]}<//>
            <div class="small muted">${[c.position, c.company].filter(Boolean).join(' · ') || 'No title or company'}</div></div>
          <input class="rel-input" value=${c.relationship || ''} onBlur=${e => saveRel(c, e.target.value)} placeholder="How you know them (optional)" aria-label=${'How you know ' + c.name} />
        </div>`)}
        ${filtered.length > limit ? html`<button class="btn ghost sm" onClick=${() => setLimit(l => l + PAGE)}>Show more (${filtered.length - limit} left)</button>` : null}
        ${!filtered.length ? html`<p class="muted small">No matches.</p>` : null}
      </div></div>
      <div><button class="btn ghost danger sm" onClick=${removeAll}>Delete all connections from this browser</button></div>` : null}
    </div>`;
}
