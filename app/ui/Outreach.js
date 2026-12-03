/** Job-level warm paths, application channel, follow-up cadence and guardrailed outreach drafts. Nothing is sent from here. */
import { useState, useEffect, useMemo } from 'preact/hooks';
import { html, Chip, Note, Field, toast, copyText, fmtDate } from './components.js';
import { loadContacts, saveContact, setJobChannel, logFollowUp, logOutreach, runOutreachDraft, isProviderReady } from './store.js';
import { warmPaths, ROLE_LABELS } from '../network/contacts.js';
import { OUTREACH_KINDS, OUTREACH_FORMATS, templateDraft, checkOutreach, buildOutreachPrompt, parseOutreachResponse } from '../network/outreach.js';
import { followUpPlan } from '../tracker/followUp.js';
import { CHANNELS } from '../tracker/channels.js';

const PRE_APPLY = ['inbox', 'scored', 'selected', 'tailored', 'ready'];
const peopleSearchUrl = company => 'https://www.linkedin.com/search/results/people/?keywords=' + encodeURIComponent(company || '');

export function OutreachPanel({ job, cv, settings, events, onChange, navigate }) {
  const [contacts, setContacts] = useState(null);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => { loadContacts().then(setContacts); }, [job.id]);
  const paths = useMemo(() => (contacts ? warmPaths(job, contacts, cv) : null), [contacts, job.company, cv]);
  const plan = followUpPlan(job, events, settings);
  const [kind, setKind] = useState(plan.state === 'due' ? 'follow_up' : 'referral_ask');
  const [format, setFormat] = useState('linkedin_message');
  const [contactId, setContactId] = useState('');
  const contact = (contacts || []).find(c => c.id === contactId) || null;
  const [relationship, setRelationship] = useState('');
  useEffect(() => setRelationship(contact?.relationship || ''), [contactId]);
  const [text, setText] = useState('');
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [unknownIds, setUnknownIds] = useState([]);
  const checkContact = contact ? { ...contact, relationship } : null;
  const check = text.trim() ? checkOutreach(text, { cv, job, contact: checkContact, format, settings }) : null;
  const prompt = buildOutreachPrompt({ kind, format, job, contact: checkContact, cv });
  const providerReady = isProviderReady(settings);

  const draft = (k = kind, c = contact, f = format) => { setUnknownIds([]); setText(templateDraft({ kind: k, job, contact: c, cv, format: f })); };
  const pick = (c, k) => { setContactId(c.id); setKind(k); draft(k, c); requestAnimationFrame(() => document.getElementById('outreach-draft')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); };
  const saveRelationship = async () => {
    if (!contact || relationship === (contact.relationship || '')) return;
    const next = await saveContact({ ...contact, relationship: relationship.trim() });
    setContacts(cs => cs.map(c => (c.id === next.id ? next : c)));
  };
  const aiDraft = async () => {
    setBusy(true);
    try { const r = await runOutreachDraft({ kind, format, job, contact: checkContact, cv, settings }); setText(r.message); setUnknownIds(r.unknownIds); toast('Draft ready — check it before copying'); }
    catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const usePasted = () => {
    const r = parseOutreachResponse(pasted, cv);
    if (!r.ok) { toast(r.error, 'bad'); return; }
    setText(r.message); setUnknownIds(r.unknownIds); setPasted('');
  };
  const copy = async () => { if (await copyText(text.trim())) toast('Copied. Paste it into LinkedIn or your email and send it yourself.'); };
  const markSent = async () => {
    if (kind === 'follow_up') await logFollowUp(job, { attempt: plan.attempt || 1, contactId: contact?.id || '' });
    else await logOutreach(job, { contact, kind });
    toast(kind === 'follow_up' ? 'Follow-up logged' : `Logged message${contact ? ` to ${contact.name}` : ''}`);
    await onChange();
  };
  const markFollowUp = async () => { await logFollowUp(job, { attempt: plan.attempt || 1 }); toast('Follow-up logged'); await onChange(); };

  const matches = paths?.contacts || [];
  const shown = showAll ? matches : matches.slice(0, 8);
  return html`<div class="stack">
    <div class="split">
      <div class="stack">
        <h3>Who you know at ${job.company || 'this company'}</h3>
        ${contacts === null ? html`<p class="muted small">Loading…</p>`
          : !contacts.length ? html`<${Note}>Import your LinkedIn connections on the <a href="#/network" onClick=${e => { e.preventDefault(); navigate('#/network'); }}>Network</a> page to see who you already know here. Referrals reach interview far more often than cold applications.<//>`
          : !job.company ? html`<${Note} kind="warn">Add the company name to this job to look for connections.<//>` : null}
        ${paths?.formerEmployer.length ? html`<${Note} kind="good"><b>You used to work here</b> (${paths.formerEmployer.map(r => r.title).join(', ')}). Former colleagues are your warmest route in — mention it in your message.<//>` : null}
        ${contacts?.length && job.company ? (matches.length ? html`<div class="stack" style="gap:8px">
            ${shown.map(m => html`<div class="contact-row" key=${m.contact.id}>
              <div><b>${m.contact.profileUrl ? html`<a href=${m.contact.profileUrl} target="_blank" rel="noopener noreferrer">${m.contact.name} ↗</a>` : m.contact.name}</b>
                <div class="small muted">${m.contact.position || 'No title'} · ${m.contact.company}</div>
                <div class="small"><${Chip} kind=${m.role === 'peer' ? '' : 'info'}>${ROLE_LABELS[m.role]}<//>${m.sameFunction ? html` <${Chip} kind="good">same function<//>` : null}${m.match === 'partial' ? html` <${Chip} kind="stretch">check company<//>` : null}${m.contact.relationship ? html` <span class="muted">· ${m.contact.relationship}</span>` : null}</div></div>
              <div class="actions"><button class="btn sm" onClick=${() => pick(m.contact, m.role === 'recruiter' ? 'recruiter' : m.role === 'leader' && !PRE_APPLY.includes(job.status) ? 'hiring_manager' : 'referral_ask')}>Draft message</button></div>
            </div>`)}
            ${matches.length > shown.length ? html`<button class="btn ghost sm" onClick=${() => setShowAll(true)}>Show all ${matches.length}</button>` : null}
          </div>` : html`<div class="stack small"><p>No first-degree connections at ${job.company}.</p><p class="muted">Look for a second-degree contact and ask your mutual connection for an introduction. <a href=${peopleSearchUrl(job.company)} target="_blank" rel="noopener noreferrer">Search people at ${job.company} on LinkedIn ↗</a></p></div>`) : null}
      </div>
      <div class="stack">
        <h3>How you applied</h3>
        <${Field} label="Application channel" hint="Tag every application so the Pipeline can show which channels turn into interviews.">
          <select value=${job.channel || ''} onChange=${async e => { await setJobChannel(job, e.target.value); toast('Channel saved'); await onChange(); }}>
            <option value="">Not tagged yet</option>
            ${CHANNELS.map(c => html`<option value=${c.id}>${c.label}</option>`)}
          </select><//>
        <h3>Follow-up</h3>
        ${plan.state === 'inactive' ? html`<p class="small muted">${PRE_APPLY.includes(job.status) ? 'Reminders start when you move this job to Applied: one follow-up after about a week, a second about two weeks later, then stop.' : 'No reminder: this job is past the waiting stage.'}</p>`
          : plan.state === 'waiting' ? html`<p class="small">Follow-up ${plan.attempt} of 2 is due <b>${fmtDate(plan.dueAt)}</b>.${plan.sent ? ` First follow-up sent ${fmtDate(plan.lastSentAt)}.` : ''}</p><div><button class="btn ghost sm" onClick=${markFollowUp}>I already followed up</button></div>`
          : plan.state === 'due' ? html`<${Note} kind="warn"><b>Follow-up ${plan.attempt} of 2 is due</b> (since ${fmtDate(plan.dueAt)}). Keep it short and polite.<div class="actions" style="margin-top:8px"><button class="btn sm" onClick=${() => { setKind('follow_up'); draft('follow_up'); }}>Draft follow-up</button><button class="btn ghost sm" onClick=${markFollowUp}>Mark as sent</button></div><//>`
          : plan.state === 'done' ? html`<${Note}>You have sent two follow-ups. Stop chasing this one and put the time into new applications, unless they reply.<//>`
          : html`<p class="small muted">Applied date unknown.</p><div><button class="btn ghost sm" onClick=${markFollowUp}>Log a follow-up</button></div>`}
      </div>
    </div>

    <div class="panel" id="outreach-draft"><div class="head"><h2>Draft a message</h2><span class="muted small">JobPilot never sends messages. Copy, then send it yourself.</span></div><div class="body stack">
      <div class="row">
        <${Field} label="Purpose"><select value=${kind} onChange=${e => setKind(e.target.value)}>${OUTREACH_KINDS.map(k => html`<option value=${k.id}>${k.label}</option>`)}</select><//>
        <${Field} label="Format"><select value=${format} onChange=${e => setFormat(e.target.value)}>${OUTREACH_FORMATS.map(f => html`<option value=${f.id}>${f.label} (max ${f.limit})</option>`)}</select><//>
        <${Field} label="To"><select value=${contactId} onChange=${e => setContactId(e.target.value)}>
          <option value="">No specific person</option>
          ${matches.map(m => html`<option value=${m.contact.id}>${m.contact.name} — ${m.contact.position || m.contact.company}</option>`)}
        </select><//>
      </div>
      ${contact ? html`<${Field} label=${`How you know ${contact.firstName || contact.name} (optional)`} hint="Only facts you confirm. The checks warn if a draft claims a relationship you have not recorded."><input value=${relationship} onInput=${e => setRelationship(e.target.value)} onBlur=${saveRelationship} placeholder="e.g. Worked together on a programme in 2021" /><//>` : null}
      <div class="actions">
        <button class="btn" onClick=${() => draft()}>Start from template</button>
        ${providerReady ? html`<button class="btn primary" disabled=${busy} onClick=${aiDraft}>${busy ? 'Drafting…' : 'Draft with AI'}</button>` : null}
      </div>
      ${!providerReady ? html`<details><summary class="small">Draft with your AI chat (free)</summary><div class="stack" style="margin-top:8px">
        <div><button class="btn sm" onClick=${async () => { if (await copyText(prompt.promptText)) toast('Prompt copied'); }}>Copy prompt</button></div>
        <textarea value=${pasted} onInput=${e => setPasted(e.target.value)} placeholder="Paste the AI's JSON reply here" style="min-height:90px"></textarea>
        <div><button class="btn sm" disabled=${!pasted.trim()} onClick=${usePasted}>Use this reply</button></div>
      </div></details>` : null}
      <textarea aria-label="Message draft" value=${text} onInput=${e => setText(e.target.value)} placeholder="Start from a template or write your own message." style="min-height:150px"></textarea>
      ${check ? html`<div class="small ${check.length > check.limit ? 'bad-ink' : 'muted'}">${check.length} / ${check.limit} characters</div>` : null}
      ${check?.hard.length ? html`<${Note} kind="bad"><b>Fix before copying:</b><ul>${check.hard.map(x => html`<li>${x}</li>`)}</ul><//>` : null}
      ${check && (check.warn.length || unknownIds.length) ? html`<${Note} kind="warn"><b>Check:</b><ul>${check.warn.map(x => html`<li>${x}</li>`)}${unknownIds.length ? html`<li>The AI cited evidence ids that are not in your Master CV: ${unknownIds.join(', ')}.</li>` : null}</ul><//>` : null}
      <div class="actions">
        <button class="btn primary" disabled=${!check || !check.passed} onClick=${copy}>Copy message</button>
        ${contact?.profileUrl ? html`<a class="btn ghost" href=${contact.profileUrl} target="_blank" rel="noopener noreferrer">Open ${contact.firstName || 'their'} profile ↗</a>` : null}
        <button class="btn ghost" disabled=${!check || !check.passed} onClick=${markSent}>I sent it — log it</button>
      </div>
    </div></div>
  </div>`;
}
