import { useState, useRef } from 'preact/hooks';
import { html, toast } from './components.js';
import { isUntailored } from '../cloud/reviewStatus.js';
import { swipeDirection, matchingJob } from '../cloud/review.js';
import { importJobs, loadJobs } from './store.js';
import { jobRedFlags, FLAG_CHIP } from '../intake/redFlags.js';

const date = value => value ? new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}) : 'Date unknown';
const safeUrl = value => { try { const url=new URL(value); return ['https:','http:'].includes(url.protocol) ? url.href : null; } catch { return null; } };

export function Discover({queue,view='discover',jobs=[],cv,refresh,navigate}) {
  const {feed,loading,saving,error,message,undo,reload,decide} = queue;
  const [opening,setOpening] = useState(null);
  const unseen = feed.jobs.filter(j=>j.decision==='unseen' && isUntailored(matchingJob(j.job,jobs))).slice().reverse();
  const saved = feed.jobs.filter(j=>j.decision==='keep').sort((a,b)=>(b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const passed = feed.jobs.filter(j=>j.decision==='pass').slice().reverse();
  const disabled = saving || loading || !!opening;
  const review = async row => {
    setOpening(row.id);
    try {
      const run = async () => {
        let existing = matchingJob(row.job,await loadJobs());
        if (!existing) { await importJobs([row.job],cv); existing=matchingJob(row.job,await loadJobs()); }
        if (!existing) throw new Error('Could not open this job. Please try again.');
        await refresh(); navigate('#/job/'+existing.id);
      };
      if (navigator.locks) await navigator.locks.request('jobpilot-daily-import',run); else await run();
    } catch(e) { toast(e.message); } finally { setOpening(null); }
  };
  return html`<div class=${view==='discover' ? 'discover discover-swipe' : 'discover'}>
    <header class="topbar"><div><h1>${view==='saved' ? 'Selected jobs' : view==='passed' ? 'Archived jobs' : 'Discover jobs'}</h1></div>
      <div class="actions"><button class="btn ghost" onClick=${()=>navigate('#/search')}>Search</button><button class="btn ghost" disabled=${disabled} onClick=${reload}>${loading ? 'Checking…' : 'Refresh'}</button></div></header>
    <div class="review-tabs" aria-label="Job match views">
      <button class=${view==='discover' ? 'active' : ''} onClick=${()=>navigate('#/discover')}>Discover <span>${unseen.length}</span></button>
      <button class=${view==='saved' ? 'active' : ''} onClick=${()=>navigate('#/saved')}>Selected <span>${saved.length}</span></button>
      <button class=${view==='passed' ? 'active' : ''} onClick=${()=>navigate('#/passed')}>Archived <span>${passed.length}</span></button>
    </div>
    <div class="review-status" aria-live="polite">${saving ? 'Saving your choice…' : error ? html`<span class="error-text" role="alert">${error}</span>` : message || (feed.checkedAt ? 'Synced' : 'Connecting to your account…')}
      ${undo ? html`<button class="btn sm ghost" disabled=${disabled} onClick=${()=>decide(undo.row,undo.previous,true)}>Undo</button>` : null}</div>
    ${view==='discover' ? html`<div class="swipe-stage">
      ${unseen.length ? html`<p class="muted small swipe-count">← Archive · Swipe to select →</p>
        <${SwipeCard} key=${unseen[0].id} row=${unseen[0]} cv=${cv} disabled=${disabled} onDecide=${decision=>decide(unseen[0],decision)} />`
      : html`<div class="review-empty"><div class="empty-symbol">✓</div><h2>${loading ? 'Finding your matches…' : feed.jobs.length ? 'You’re all caught up.' : 'Your next chapter starts here.'}</h2>
        <p class="muted">${feed.jobs.length ? 'Your selected jobs are waiting in Selected. New recommendations will appear here after the next search.' : 'The daily search runs at 9 am Dubai time. New matches will arrive here ready to swipe.'}</p>
        ${saved.length ? html`<button class="btn primary" onClick=${()=>navigate('#/saved')}>Review ${saved.length} selected job${saved.length===1?'':'s'}</button>` : null}</div>`}
    </div>` : html`<p class="muted">${view==='saved' ? 'Selected on your phone, ready for a closer look here. Open a job to review the full description, tailor your CV and track the application.' : 'Changed your mind? Return a job to Discover or select it for review.'}</p>
      <div class="saved-grid">${(view==='saved' ? saved : passed).map(row=>html`<article class="saved-card" key=${row.id}>
        <div class="company-mark">${(row.job.company || 'J').slice(0,2).toUpperCase()}</div><p class="eyebrow">${row.job.company}</p><h2>${row.job.title}</h2><p class="muted small">${row.job.location}</p>
        <p class="saved-notes">${row.job.notes || (row.job.raw || row.job.description || '').slice(0,350)}</p>
        <div class="actions">${view==='saved' ? html`<button class="btn primary" disabled=${disabled} onClick=${()=>review(row)}>${opening===row.id ? 'Opening…' : 'Review & tailor CV'}</button><button class="btn ghost" disabled=${disabled} onClick=${()=>decide(row,'pass')}>Archive</button>` : html`<button class="btn primary" disabled=${disabled} onClick=${()=>decide(row,'keep')}>Select</button><button class="btn" disabled=${disabled} onClick=${()=>decide(row,'unseen')}>Back to Discover</button>`}</div>
        ${safeUrl(row.job.sourceUrl) ? html`<a class="small" href=${safeUrl(row.job.sourceUrl)} target="_blank" rel="noopener noreferrer">View original posting ↗</a>` : null}
      </article>`)}</div>
      ${!(view==='saved' ? saved : passed).length ? html`<div class="review-empty"><h2>${view==='saved' ? 'Your shortlist is waiting to happen.' : 'No archived matches yet.'}</h2><p class="muted">Explore your matches and make your first choice.</p><button class="btn" onClick=${()=>navigate('#/discover')}>Discover jobs</button></div>` : null}`}
    <footer class="discovery-footer"><details><summary>Search & sync details</summary><div class="search-details"><p class="small muted">${feed.latestRun ? `Last search: ${date(feed.latestRun.completedAt)} · ${feed.latestRun.summary}` : 'Daily search · 9 am Dubai time'}</p>
      <p class="small muted">Selected and archived choices sync into your inbox and pipeline. CVs, tailored documents and application tracking stay in the browser where you create them. Selecting a job never applies or starts paid tailoring.</p></div></details></footer>
  </div>`;
}

function FlagChips({ job, cv }) {
  const flags = jobRedFlags(job, cv);
  return flags.length ? html`<div class="flag-list">${flags.map(f => html`<p class="small"><span class=${'chip ' + FLAG_CHIP[f.level][0]}>${FLAG_CHIP[f.level][1]}</span> ${f.text}</p>`)}</div>` : null;
}

function SwipeCard({row,disabled,onDecide,cv}) {
  const [offset,setOffset] = useState(0), [dragging,setDragging] = useState(false), [leaving,setLeaving] = useState(0);
  const start = useRef(null);
  const job=row.job;
  // Fly the card off screen, then record the decision; bring it back if saving fails.
  const decide=d=>{ if(leaving || disabled) return; setLeaving(d==='keep' ? 1 : -1); setTimeout(()=>Promise.resolve(onDecide(d)).finally(()=>{ setLeaving(0); setOffset(0); }),180); };
  const down=e=> {
    if(disabled || leaving || (e.pointerType==='mouse' && e.button!==0) || e.target.closest('a,button,summary,input,textarea' + (e.pointerType==='mouse' ? ',details' : ''))) return;
    start.current={x:e.clientX,y:e.clientY,t:e.timeStamp,width:e.currentTarget.clientWidth,axis:null,id:e.pointerId};
  };
  const move=e=> {
    const s=start.current; if(!s || e.pointerId!==s.id) return;
    const dx=e.clientX-s.x, dy=e.clientY-s.y;
    if(!s.axis) {
      if(Math.hypot(dx,dy)<8) return;
      // Lock to one axis: vertical scrolls the card, horizontal drags it.
      s.axis=Math.abs(dx)>Math.abs(dy) ? 'x' : 'y';
      if(s.axis==='y') { start.current=null; return; }
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
      setDragging(true);
    }
    setOffset(dx);
  };
  const end=(e,commit)=> {
    const s=start.current; start.current=null; setDragging(false);
    if(!s || s.axis!=='x') return;
    const d=commit ? swipeDirection(e.clientX-s.x,e.clientY-s.y,s.width,e.timeStamp-s.t) : null;
    if(d) decide(d); else setOffset(0);
  };
  const x=leaving ? leaving*(window.innerWidth+200) : offset;
  return html`<div class="swipe-wrap"><article class="swipe-card" aria-label=${job.title+' at '+job.company} onPointerDown=${down} onPointerMove=${move} onPointerUp=${e=>end(e,true)} onPointerCancel=${e=>end(e,false)} style=${{transform:`translateX(${x}px) rotate(${x/25}deg)`,transition:dragging ? 'none' : 'transform .18s ease-out'}}>
    ${Math.abs(x)>35 ? html`<div class=${'swipe-stamp '+(x>0?'keep':'pass')} style=${{opacity:Math.min(1,Math.abs(x)/100)}}>${x>0 ? 'SELECT' : 'ARCHIVE'}</div>` : null}
    <div class="swipe-card-top"><div class="company-mark">${(job.company || 'J').slice(0,2).toUpperCase()}</div><span class="chip good">Daily match</span></div>
    <div class="swipe-card-content" tabindex="0" role="region" aria-label="Job information"><p class="eyebrow">${job.company}</p><h2>${job.title}</h2><p class="muted">${job.location}</p>
    <p class="small muted">${job.postedAt ? 'Posted '+date(job.postedAt) : job.postingAgeText || 'Posting date unknown'}</p>
    <${FlagChips} job=${job} cv=${cv} />
    <div class="fit-notes"><h3>Why it’s on your radar</h3><p>${job.notes || 'Selected by your daily job search. Review the role details to decide whether it fits.'}</p></div>
    <details><summary>Read the job details</summary><p class="job-description">${job.raw || job.description}</p>
      ${(job.links || []).filter(l=>safeUrl(l.url)).map(l=>html`<p><a href=${safeUrl(l.url)} target="_blank" rel="noopener noreferrer">${l.label || 'Application link'} ↗</a></p>`)}</details>
    ${safeUrl(job.sourceUrl) ? html`<a class="small original-link" href=${safeUrl(job.sourceUrl)} target="_blank" rel="noopener noreferrer">Open original posting ↗</a>` : null}
    </div>
  </article><div class="swipe-actions"><button class="swipe-pass" disabled=${disabled} onClick=${()=>decide('pass')} aria-label="Archive this job"><b>×</b><span>Archive</span></button><button class="swipe-keep" disabled=${disabled} onClick=${()=>decide('keep')} aria-label="Select this job for review"><b>♡</b><span>Select</span></button></div></div>`;
}
