'use strict';
(() => {
 const $ = id => document.getElementById(id);
 const bureaus = ['Equifax','TransUnion'];
 const currency = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
 let records = [], latest = {}, scoreHistory = [];
 const snapshot = row => row.details.snapshotDate || row.reported;
 const active = row => snapshot(row) === ($('credit-version').value || latest[row.bureau]);
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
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

 async function loadCredit() {
  const [entries,scores,plan] = await Promise.all([
   thValues("'Portal Credit Reports'!A1:I"),
   thValues("'Personal Finance Settings'!D1:E6",'UNFORMATTED_VALUE').catch(()=>[]),
   thValues("'Portal Bankruptcy Plan'!A12:E30",'UNFORMATTED_VALUE')
  ]);
  scoreHistory = scores;
  records = entries.filter(row=>row[2]==='Overview').map(row=>({
   bureau:row[1],section:row[2],reported:row[6],details:JSON.parse(row[8]||'{}')
  }));
  const dates = [...new Set(records.map(snapshot).filter(Boolean))].sort((a,b)=>Date.parse(b)-Date.parse(a));
  latest = Object.fromEntries(bureaus.map(bureau=>[bureau,dates.find(date=>records.some(row=>row.bureau===bureau&&snapshot(row)===date))]));
  const version = $('credit-version');
  const previous = version.value;
  version.replaceChildren(new Option('Latest by bureau',''),...dates.map(date=>new Option(date,date)));
  if (dates.includes(previous)) version.value = previous;
  renderScores();
  $('credit-rows').replaceChildren(...plan.filter(row=>row[4]==='Show').map(row=>{
   const tr = document.createElement('tr');
   for (const value of [row[0],row[1],typeof row[2]==='number'?currency.format(row[2]):'—',typeof row[3]==='number'?currency.format(row[3]):row[3]||'—']) {
    const td = document.createElement('td');
    td.textContent = value;
    tr.append(td);
   }
   return tr;
  }));
  $('credit-message').textContent = '';
  $('th-connection').textContent = 'Private workbook connected';
 }
 window.thStart = loadCredit;
 $('credit-version').addEventListener('change',renderScores);
 $('credit-refresh').addEventListener('click',async()=>{
  const button = $('credit-refresh');
  button.disabled = true;
  try { await loadCredit(); }
  catch (error) { $('credit-message').textContent = error.message || 'Unable to load credit reports and plan creditors.'; }
  finally { button.disabled = false; }
 });
})();