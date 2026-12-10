'use strict';
(()=>{
 const $=id=>document.getElementById(id);let records=[],sources=[],editing=null;const bureaus=['Equifax','TransUnion'];let latest={}, scoreHistory=[]; const snapshot=r=>r.details.snapshotDate||'Oct 28, 2026'; const selectedDate=b=>$('credit-version').value||latest[b]; const active=r=>snapshot(r)===selectedDate(r.bureau);const statuses=['Not reviewed','Reviewing','Needs information','Dispute in progress','Contacted creditor','Payment arrangement','Resolved'];
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=x=>x===''||x==null?'Not reported':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(x));
 function message(text,error=false){$('credit-message').textContent=text;$('credit-message').classList.toggle('credit-error',error);}
 window.thStart=async()=>{const [rows,src,scores,feed]=await Promise.all([thValues("'Portal Credit Reports'!A1:N1000"),thValues("'Portal Credit Sources'!A1:C100"),thValues("'Personal Finance Settings'!D1:E6",'UNFORMATTED_VALUE').catch(()=>[]),thValues("'Personal Finance Settings'!D8:E8").catch(()=>[])]);renderReportFeed(feed[0]);scoreHistory=scores;records=rows.slice(1).filter(r=>r[0]).map((r,i)=>{let details;try{details=JSON.parse(r[8]||'{}')}catch{throw new Error('A credit report entry could not be read. Please check the workbook.')}return {row:i+2,id:r[0],bureau:r[1],section:r[2],name:r[3],balance:r[4]??'',status:r[5]||'',reported:r[6]||'',original:r[7]||'',details,review:r[9]||'Not reviewed',priority:r[10]||'',action:r[11]||'',follow:r[12]||'',notes:r[13]||''}});sources=src.slice(1);const overviews=records.filter(r=>r.section==='Overview');const dates=[...new Set(overviews.map(snapshot))].sort((a,b)=>Date.parse(b)-Date.parse(a));latest=Object.fromEntries(bureaus.map(b=>[b,dates.find(d=>overviews.some(r=>r.bureau===b&&snapshot(r)===d))]));const selector=$('credit-version'), previous=selector.value;selector.replaceChildren(new Option('Latest by bureau',''),...dates.map(d=>new Option(d,d)));if(dates.includes(previous))selector.value=previous;renderScores();render();message('');$('th-connection').textContent='Private workbook connected';};
 function renderReportFeed(row = []) {
  const panel = $('credit-daily-report');
  panel.innerHTML = '<h2>Credit Karma daily check</h2><p>Waiting for the first verified check.</p>';
  if (row[0] !== 'Credit Karma Report Sync v1') return;
  let feed;
  try {
   feed = JSON.parse(row[1]);
  } catch {
   panel.innerHTML = '<h2>Credit Karma daily check</h2><p>The saved check could not be read.</p>';
   return;
  }
  if (!Number.isFinite(Date.parse(feed?.checkedAt)) || !Array.isArray(feed.reports)) return;
  const checked = new Date(feed.checkedAt).toLocaleString();
  const reports = feed.reports.map(({ bureau, reportDate, accounts }) => {
   const entries = accounts.map(account => '<tr><td>' + esc(account.name) + '</td><td>' + esc(money(account.balance)) + '</td><td>' + esc(account.status) + '</td><td>' + esc(account.reported) + '</td></tr>').join('');
   return '<h3>' + esc(bureau) + '</h3><p>Report dated ' + esc(reportDate) + '</p>' +
    (entries ? '<div class="credit-table-wrap"><table class="credit-table"><thead><tr><th>Creditor</th><th>Reported balance</th><th>Status</th><th>Last reported</th></tr></thead><tbody>' + entries + '</tbody></table></div>' : '<p>No auto loans or mortgages listed.</p>');
  });
  panel.innerHTML = '<h2>Credit Karma daily check</h2><p>Last checked ' + esc(checked) + '</p>' + reports.join('');
 }
 function renderScores(){
  const selected = $('credit-version').value;
  const overviews = records.filter(row => row.section === 'Overview');
  const goals = [[601,'Fair'],[661,'Good'],[781,'Excellent']];
  $('credit-scores').innerHTML = bureaus.map(bureau => {
   const index = bureau === 'TransUnion' ? 0 : 1;
   const report = overviews.find(row => row.bureau === bureau && active(row));
   if (selected && !report) return '';
   const [current, scoreDate] = scoreHistory[index] || [];
   const usingScoreFeed = !selected && Number.isInteger(current) && current >= 300 && current <= 850;
   const score = usingScoreFeed ? current : Number(report?.details.score);
   const reportDate = Date.parse(report && snapshot(report));
   const earlier = overviews.filter(row => row.bureau === bureau && Date.parse(snapshot(row)) < reportDate)
    .sort((a,b) => Date.parse(snapshot(b))-Date.parse(snapshot(a)))[0];
   const prior = Number(usingScoreFeed ? scoreHistory[index+2]?.[0] : earlier?.details.score);
   const delta = prior >= 300 && prior <= 850 ? score - prior : null;
   const [knownDirection, knownDate] = scoreHistory[index+4] || [];
   const direction = delta === null
    ? (usingScoreFeed && knownDate === scoreDate && ['up','down'].includes(knownDirection) ? knownDirection : '')
    : delta > 0 ? 'up' : delta < 0 ? 'down' : '';
   const next = goals.find(([minimum]) => score < minimum);
   const tier = [...goals].reverse().find(([minimum]) => score >= minimum)?.[1] || 'Poor';
   const movement = direction ? `<span class="finance-score-change" data-direction="${direction}" aria-label="${direction === 'up' ? 'Up' : 'Down'}${delta === null ? '' : ' ' + Math.abs(delta) + ' points'}"><span class="finance-score-arrow" aria-hidden="true"></span><span class="finance-score-points" aria-hidden="true">${delta === null ? '' : Math.abs(delta)}</span></span>` : '';
   const logo = bureau === 'Equifax' ? 'equifax.svg' : 'transunion.svg?v=wordmark';
   return `<article class="finance-score-card" aria-label="${esc(bureau)}">
    <div class="finance-score-logo"><img src="assets/finance/${logo}" alt="${esc(bureau)}"></div>
    <div class="finance-score-number"><output aria-label="${esc(bureau)} score">${Number.isFinite(score) ? esc(score) : '—'}</output>${movement}</div>
    <span class="finance-score-rating" data-tier="${Number.isFinite(score) ? tier.toLowerCase() : ''}">${Number.isFinite(score) ? esc(tier) : ''}${Number.isFinite(score) && next ? ' <span class="finance-score-next">(' + esc((next[0]-score) + ' pts to ' + next[1]) + ')</span>' : ''}</span>
    <p class="credit-score-dates">Report date ${esc(report?.reported || 'Unavailable')}${usingScoreFeed && scoreDate ? '<br>Score updated ' + esc(scoreDate) : ''}</p>
   </article>`;
  }).join('');
 }
 function render(){const bureau=$('credit-bureau').value,section=$('credit-section').value,review=$('credit-review').value,q=$('credit-search').value.toLowerCase();const list=records.filter(r=>active(r)&&r.section!=='Overview'&&(bureau==='All bureaus'||r.bureau===bureau)&&(review==='All review statuses'||r.review===review)&&(!q||[r.name,r.original,r.notes,r.action].join(' ').toLowerCase().includes(q))&&(section==='All sections'||(section==='Accounts'&&!['Collections','Hard inquiries','Public records'].includes(r.section))||(section==='Action plan'&&Boolean(r.action||r.follow||r.priority))||r.section===section));$('credit-summary').textContent=`${list.length} reported entries · ${list.filter(r=>r.review==='Resolved').length} marked resolved · Balances shown per reported entry, not a verified payoff total.`;$('credit-rows').innerHTML=list.length?list.map(r=>`<tr><td><strong>${esc(r.name)}</strong>${r.original?`<small>Original: ${esc(r.original)}</small>`:''}<small>Reported: ${esc(r.reported||'Not provided')}</small></td><td>${esc(r.bureau)}<small>${esc(r.section)}</small></td><td>${money(r.balance)}</td><td>${esc(r.status||'Not reported')}</td><td>${esc(r.review)}<small>${esc(r.priority?r.priority+' priority':'Priority not set')}</small></td><td>${esc(r.action||'No next action yet')}<small>${esc(r.follow?'Follow up: '+r.follow:'')}</small></td><td><button type="button" data-credit-id="${esc(r.id)}">Review</button></td></tr>`).join(''):'<tr><td colspan="7">No entries match these filters.</td></tr>';}
 function open(id){editing=records.find(r=>r.id===id);if(!editing)return;const r=editing;$('credit-title').textContent=r.name;$('credit-record-meta').textContent=[r.bureau,r.section,r.reported].join(' · ');$('credit-fields').innerHTML=Object.entries(r.details).filter(([k,v])=>k!=='sourceText'&&k!=='snapshotDate'&&v!==''&&typeof v!=='object').map(([k,v])=>`<div class="credit-field"><span>${esc(k)}</span>${esc(v)}</div>`).join('');$('credit-entry-source').textContent=r.details.sourceText||'See original report text.';const form=$('credit-form');for(const [name,value] of Object.entries({review:r.review,priority:r.priority,action:r.action,follow:r.follow,notes:r.notes}))form.elements.namedItem(name).value=value;$('credit-save-message').textContent='';$('credit-editor').showModal();}
 $('credit-rows').addEventListener('click',e=>{const b=e.target.closest('[data-credit-id]');if(b)open(b.dataset.creditId)});
 ['credit-bureau','credit-section','credit-review','credit-search'].forEach(id=>$(id).addEventListener(id==='credit-search'?'input':'change',render));
 $('credit-version').addEventListener('change',()=>{renderScores();render();});
 $('credit-close').onclick=()=>$('credit-editor').close();$('credit-source-close').onclick=()=>$('credit-source-dialog').close();
 $('credit-refresh').onclick=async()=>{const b=$('credit-refresh');b.disabled=true;try{await window.thStart()}catch(e){message(e.message,true)}finally{b.disabled=false}};
 $('credit-form').onsubmit=async e=>{e.preventDefault();if(!editing)return;const form=e.target,b=form.querySelector('[type=submit]');b.disabled=true;$('credit-save-message').textContent='Saving…';try{const values=['review','priority','action','follow','notes'].map(k=>form.elements.namedItem(k).value);if(!statuses.includes(values[0]))throw new Error('Choose a valid review status.');const response=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+TH_SHEET_ID+'/values/'+encodeURIComponent("'Portal Credit Reports'!J"+editing.row+':N'+editing.row)+'?valueInputOption=RAW',{method:'PUT',headers:{Authorization:'Bearer '+thToken,'Content-Type':'application/json'},body:JSON.stringify({values:[values]})});if(!response.ok)throw new Error('Review was not saved. Check your connection or sign in again.');[editing.review,editing.priority,editing.action,editing.follow,editing.notes]=values;$('credit-editor').close();render();message('Review saved to your private workbook.')}catch(err){$('credit-save-message').textContent=err.message}finally{b.disabled=false}};
 $('credit-source').onclick=()=>{const b=$('credit-bureau').value;$('credit-source-text').textContent=bureaus.filter(bureau=>b==='All bureaus'||b===bureau).map(bureau=>{const date=selectedDate(bureau);const chunks=sources.filter(r=>r[0]===bureau&&r[1]===date);return chunks.length?bureau+' · '+date+'\n\n'+chunks.map(r=>r[2]).join(''):'';}).filter(Boolean).join('\n\n────────\n\n')||'No report for this selection.';$('credit-source-dialog').showModal()};
 $('credit-export').onclick=()=>{if(!records.length){message('Load your reports before exporting.',true);return}const blob=new Blob([JSON.stringify({exportedAt:new Date().toISOString(),records,sources},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='TisZod-credit-report-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);message('Backup downloaded. It contains personal credit information.');};

window.thViewAdapter={capture:()=>({}),restore:()=>render()};
})();
