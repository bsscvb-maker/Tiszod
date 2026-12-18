(() => {
'use strict';
const root=document.getElementById('career-portfolio'); if(!root)return;
const title='TisZod Career Portfolio', tab='Accomplishments', headers=['ID','Period','Date','Title','Project','Skills','Status','Accomplishment','Next steps','Source','Updated','Evidence / basis','External replacement estimate low USD','External replacement estimate high USD','Verified cost avoidance USD','Verified recurring hours saved per month','Verification status'];
const $=id=>root.querySelector('#cp-'+id);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let workbook=TH_SHEET_ID, records=[], archiveRecords=[], archiveError='', editing='', busy=false;
function status(s){$('status').textContent=s}
function control(){const connected=thAuthorized(); $('connect').hidden=connected; $('connect').disabled=busy; $('create').hidden=true; $('entry').hidden=!connected; $('refresh').disabled=!connected||busy; $('export').disabled=!connected||busy; $('save').disabled=!connected||busy; }
async function request(url,opts={}){const response=await fetch(url,{...opts,headers:{Authorization:'Bearer '+thToken,'Content-Type':'application/json',...(opts.headers||{})}});if(!response.ok)throw Error('Google returned '+response.status+(response.status===401?' — reconnect your personal account.':''));return response.json()}
const drive='https://www.googleapis.com/drive/v3/files', sheets='https://sheets.googleapis.com/v4/spreadsheets';
function fileUrl(id){return sheets+'/'+encodeURIComponent(id)}
function valUrl(range){return fileUrl(workbook)+'/values/'+encodeURIComponent("'"+tab+"'!"+range)}
function setBusy(v){busy=v;control()}
$('connect').onclick=()=>thSignIn();
async function load(){if(!thAuthorized()){records=[];archiveRecords=[];archiveError='';render();control();status('Sign in with your TisZod account to view the portfolio.');return}
const rows=await thValues("'Accomplishments'!A:Q");if(headers.some((h,i)=>rows[0]?.[i]!==h))throw Error('The Accomplishments sheet could not be read.');records=rows.slice(1).map((r,i)=>({row:i+2,v:r})).filter(x=>x.v[0]);render();status(records.length+' saved accomplishments across '+new Set(records.map(x=>String(x.v[2]||'').trim()).filter(Boolean)).size+' dates. Use the All time filter to see every saved write-up.');control();
try{const raw=await thValues("'Career Original Write-ups'!A1:D100");if(raw[0]?.[0]!=='Original ID')throw Error('Archive header missing');const parsed=raw.slice(1).filter(r=>r[0]).map(r=>{const x=JSON.parse(r[3]);if(x.id!==r[0]||x.title!==r[2])throw Error('Archive record mismatch');return x});if(new Set(parsed.map(x=>x.id)).size!==parsed.length)throw Error('Duplicate source IDs');archiveRecords=parsed;archiveError=''}catch(e){archiveRecords=[];archiveError=e.message}renderArchive();
const goals=await thValues("'Career Advancement'!A1:B10").catch(()=>null);
if(goals){$('goals').replaceChildren();for(const row of goals.slice(1)){const block=document.createElement('div');block.className='cp-kpi';const label=document.createElement('small');label.textContent=row[0]||'';const value=document.createElement('p');value.textContent=row[0]==='Target annual base salary USD'?'$'+Number(String(row[1]).replace(/[^0-9.]/g,'')).toLocaleString('en-US'):row[1]||'';block.append(label,value);$('goals').append(block)}}
}
function selected(){const mode=$('range').value, d=$('filterdate').value||today(), prefix=mode==='year'?d.slice(0,4):mode==='month'?d.slice(0,7):d;const query=$('search').value.trim().toLowerCase();return records.filter(x=>(mode==='all'||String(x.v[2]||'').startsWith(prefix))&&(!query||x.v.join(' ').toLowerCase().includes(query))).sort((a,b)=>String(b.v[2]).localeCompare(String(a.v[2])))}
function renderArchive(){
const host=$('archive-list'),label=$('archive-status');if(!host||!label)return;host.replaceChildren();
if(!thAuthorized()){label.textContent='Sign in to view archived originals.';return}
if(archiveError){label.textContent='Original write-ups could not load: '+archiveError;return}
const mode=$('range').value,d=$('filterdate').value||today(),prefix=mode==='year'?d.slice(0,4):mode==='month'?d.slice(0,7):d,q=$('search').value.trim().toLowerCase();
const visible=archiveRecords.filter(r=>(mode==='all'||String(r.date).startsWith(prefix))&&(!q||JSON.stringify(r).toLowerCase().includes(q))).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
label.textContent=visible.length+' of '+archiveRecords.length+' original write-ups. Historical source records are separate from the accomplishment counts above.';
const groups=new Map();
for(const r of visible){const date=r.date||'Undated';let group=groups.get(date);if(!group){group=document.createElement('section');group.className='cp-day';const heading=document.createElement('h3');heading.textContent=date;group.append(heading);host.append(group);groups.set(date,group)}
const item=document.createElement('details');item.className='cp-record';const heading=document.createElement('summary');heading.textContent=r.title+' — '+r.state;item.append(heading);const meta=document.createElement('small');meta.textContent=[r.category,r.workstream].filter(Boolean).join(' · ');item.append(meta);
for(const [label,value] of [['Original write-up',r.result],['Evidence / feedback',r.evidence],['Lesson / next action',r.lesson],['Hours',r.hours],['Time basis',r.timeBasis],['Vendor cost',r.vendorCost],['Internal cost',r.internalCost],['Cost basis',r.costBasis],['Cost source',r.costSource],['Monthly hours saved',r.monthlyHoursSaved]]){if(value===undefined||value===null||value==='')continue;const p=document.createElement('p');const strong=document.createElement('strong');strong.textContent=label+': ';p.append(strong,document.createTextNode(String(value)));item.append(p)}group.append(item)}
}
function render(){renderArchive();const rows=selected(),tags=new Map();for(const x of rows)for(const k of new Set(String(x.v[5]||'').split(',').map(t=>t.trim()).filter(Boolean)))tags.set(k,(tags.get(k)||0)+1);
$('count').textContent=rows.length;$('completed').textContent=rows.filter(x=>x.v[6]==='Completed').length;$('skills').textContent=tags.size;
$('breakdown').replaceChildren();for(const [name,n] of [...tags].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))){const item=document.createElement('div');item.textContent=name+' — '+n+' entries';$('breakdown').append(item)}
$('list').replaceChildren();
const groups=new Map();
const dateFormat=new Intl.DateTimeFormat('en-US',{dateStyle:'full',timeZone:'UTC'});
for(const {v} of rows){
const date=String(v[2]||'').trim();
let group=groups.get(date);
if(!group){
 const section=document.createElement('section');section.className='cp-day';
 const day=document.createElement('h3');
 const parsed=/^\d{4}-\d{2}-\d{2}$/.test(date)?new Date(date+'T12:00:00Z'):null;
 day.textContent=parsed&&!Number.isNaN(parsed.getTime())?dateFormat.format(parsed):date||'Undated';
 section.append(day);$('list').append(section);groups.set(date,section);group=section;
}const item=document.createElement('article');item.className='cp-record';const h=document.createElement('h4');h.textContent=v[3]||'Untitled';const meta=document.createElement('small');meta.textContent=[v[2],v[1],v[4],v[6],v[9]].filter(Boolean).join(' · ');const p=document.createElement('p');p.textContent=v[7]||'';const s=document.createElement('p');s.textContent=(v[5]?'Skills: '+v[5]:'')+(v[8]?' · Next: '+v[8]:'');const edit=document.createElement('button');edit.type='button';edit.textContent='Edit';edit.onclick=()=>editRecord(v);const evidence=document.createElement('p');evidence.textContent=[v[11]?'Evidence: '+v[11]:'',v[12]||v[13]?'Estimated external price (USD): '+(v[12]||'—')+'–'+(v[13]||'—'):'',v[14]?'Verified avoided cost (USD): '+v[14]:'',v[15]?'Verified recurring hours/month: '+v[15]:'',v[16]?'Verification: '+v[16]:''].filter(Boolean).join(' · ');item.append(h,meta,p,s,evidence,edit);group.append(item)}
if(!rows.length){const el=document.createElement('p');el.textContent=thAuthorized()?'No entries for this selection.':'Sign in to view your portfolio.';$('list').append(el)}}
function reset(){editing='';$('entry').reset();$('date').value=today();$('save').textContent='Save accomplishment'}
function editRecord(v){editing=v[0];for(const [i,field] of [[1,'period'],[2,'date'],[3,'title'],[4,'project'],[5,'tags'],[6,'state'],[7,'details'],[8,'next'],[11,'evidence'],[12,'low'],[13,'high'],[14,'avoid'],[15,'hours'],[16,'verify']])$(field).value=v[i]||'';$('save').textContent='Save changes';$('entry').scrollIntoView({behavior:'smooth',block:'start'});}
$('entry').onsubmit=async e=>{e.preventDefault();if(!thAuthorized()||busy)return;setBusy(true);try{await load();const old=editing?records.find(r=>r.v[0]===editing):null;if(editing&&!old)throw Error('Entry no longer exists. Cancel editing and refresh.');const v=[editing||crypto.randomUUID(),$('period').value,$('date').value,$('title').value.trim(),$('project').value.trim(),$('tags').value.trim(),$('state').value,$('details').value.trim(),$('next').value.trim(),old?.v[9]||'Manual',new Date().toISOString(),$('evidence').value.trim(),$('low').value,$('high').value,$('avoid').value,$('hours').value,$('verify').value];
if(old){await request(valUrl('A'+old.row+':Q'+old.row)+'?valueInputOption=RAW',{method:'PUT',body:JSON.stringify({values:[v]})})}
else{await request(valUrl('A:Q')+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',{method:'POST',body:JSON.stringify({values:[v]})})}reset();await load();
}catch(err){status(err.message)}finally{setBusy(false)}};
$('cancel').onclick=reset;$('refresh').onclick=async()=>{setBusy(true);try{await load()}catch(e){status(e.message)}finally{setBusy(false)}};
for(const id of ['range','filterdate','search'])$(id).addEventListener('input',render);
$('export').onclick=()=>{const safe=x=>{let s=String(x??'');if(/^[=+@\-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};const csv=[headers,...selected().map(x=>x.v)].map(row=>row.map(safe).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));const a=document.createElement('a');a.href=url;a.download='TisZod-career-accomplishments.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
$('filterdate').value=today();reset();control();render();const reload=async()=>{if(busy)return;setBusy(true);if(thAuthorized())status('Loading accomplishments…');try{await load()}catch(e){status('Could not load accomplishments. '+e.message)}finally{setBusy(false)}};window.thCareerPortfolioLoad=reload;window.addEventListener('tiszod-drive-books-connected',()=>{if(thAuthorized())void reload()});if(thAuthorized())void reload();window.addEventListener('storage',e=>{if(e.key===TH_SESSION_KEY){if(thAuthorized())reload();else{records=[];archiveRecords=[];archiveError='';$('goals').replaceChildren();render();control();status('Sign in to view your portfolio.')}}});})();