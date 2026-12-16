(() => {
'use strict';
const root=document.getElementById('career-portfolio'); if(!root)return;
const title='TisZod Career Portfolio', tab='Accomplishments', headers=['ID','Period','Date','Title','Project','Skills','Status','Accomplishment','Next steps','Source','Updated'];
const $=id=>root.querySelector('#cp-'+id);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let workbook=TH_SHEET_ID, records=[], editing='', busy=false;
function status(s){$('status').textContent=s}
function control(){const connected=thAuthorized(); $('connect').hidden=connected; $('connect').disabled=busy; $('create').hidden=true; $('entry').hidden=!connected; $('refresh').disabled=!connected||busy; $('export').disabled=!connected||busy; $('save').disabled=!connected||busy; }
async function request(url,opts={}){const response=await fetch(url,{...opts,headers:{Authorization:'Bearer '+thToken,'Content-Type':'application/json',...(opts.headers||{})}});if(!response.ok)throw Error('Google returned '+response.status+(response.status===401?' — reconnect your personal account.':''));return response.json()}
const drive='https://www.googleapis.com/drive/v3/files', sheets='https://sheets.googleapis.com/v4/spreadsheets';
function fileUrl(id){return sheets+'/'+encodeURIComponent(id)}
function valUrl(range){return fileUrl(workbook)+'/values/'+encodeURIComponent("'"+tab+"'!"+range)}
function setBusy(v){busy=v;control()}
function setBusy(v){busy=v;control()}
$('connect').onclick=()=>thSignIn();
async function load(){if(!thAuthorized()){records=[];render();control();status('Sign in with your TisZod account to view the portfolio.');return}
const data=await request(valUrl('A1:K10000'));const rows=data.values||[];if(headers.some((h,i)=>rows[0]?.[i]!==h))throw Error('Portfolio header does not match the required structure. No changes made.');records=rows.slice(1).map((r,i)=>({row:i+2,v:r})).filter(x=>x.v[0]);render();status('TisZod shared-account workbook · '+records.length+' saved entries · Updated '+new Date().toLocaleString());control();}
function selected(){const mode=$('range').value, d=$('filterdate').value||today(), prefix=mode==='year'?d.slice(0,4):mode==='month'?d.slice(0,7):d;const query=$('search').value.trim().toLowerCase();return records.filter(x=>(mode==='all'||String(x.v[2]||'').startsWith(prefix))&&(!query||x.v.join(' ').toLowerCase().includes(query))).sort((a,b)=>String(b.v[2]).localeCompare(String(a.v[2])))}
function render(){const rows=selected(),tags=new Map();for(const x of rows)for(const k of new Set(String(x.v[5]||'').split(',').map(t=>t.trim()).filter(Boolean)))tags.set(k,(tags.get(k)||0)+1);
$('count').textContent=rows.length;$('completed').textContent=rows.filter(x=>x.v[6]==='Completed').length;$('skills').textContent=tags.size;
$('breakdown').replaceChildren();for(const [name,n] of [...tags].sort((a,b)=>b[1]-a[1]).slice(0,16)){const item=document.createElement('div');item.textContent=name+' — '+n+' entries';$('breakdown').append(item)}
$('list').replaceChildren();for(const {v} of rows){const item=document.createElement('article');item.className='cp-record';const h=document.createElement('h3');h.textContent=v[3]||'Untitled';const meta=document.createElement('small');meta.textContent=[v[2],v[1],v[4],v[6],v[9]].filter(Boolean).join(' · ');const p=document.createElement('p');p.textContent=v[7]||'';const s=document.createElement('p');s.textContent=(v[5]?'Skills: '+v[5]:'')+(v[8]?' · Next: '+v[8]:'');const edit=document.createElement('button');edit.type='button';edit.textContent='Edit';edit.onclick=()=>editRecord(v);item.append(h,meta,p,s,edit);$('list').append(item)}
if(!rows.length){const el=document.createElement('p');el.textContent=thAuthorized()?'No entries for this selection.':'Sign in to view your portfolio.';$('list').append(el)}}
function reset(){editing='';$('entry').reset();$('date').value=today();$('save').textContent='Save accomplishment'}
function editRecord(v){editing=v[0];for(const [i,field] of [[1,'period'],[2,'date'],[3,'title'],[4,'project'],[5,'tags'],[6,'state'],[7,'details'],[8,'next']])$(field).value=v[i]||'';$('save').textContent='Save changes';$('entry').scrollIntoView({behavior:'smooth',block:'start'});}
$('entry').onsubmit=async e=>{e.preventDefault();if(!thAuthorized()||busy)return;setBusy(true);try{await load();const old=editing?records.find(r=>r.v[0]===editing):null;if(editing&&!old)throw Error('Entry no longer exists. Cancel editing and refresh.');const v=[editing||crypto.randomUUID(),$('period').value,$('date').value,$('title').value.trim(),$('project').value.trim(),$('tags').value.trim(),$('state').value,$('details').value.trim(),$('next').value.trim(),old?.v[9]||'Manual',new Date().toISOString()];
if(old){await request(valUrl('A'+old.row+':K'+old.row)+'?valueInputOption=RAW',{method:'PUT',body:JSON.stringify({values:[v]})})}
else{await request(valUrl('A:K')+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',{method:'POST',body:JSON.stringify({values:[v]})})}reset();await load();
}catch(err){status(err.message)}finally{setBusy(false)}};
$('cancel').onclick=reset;$('refresh').onclick=async()=>{setBusy(true);try{await load()}catch(e){status(e.message)}finally{setBusy(false)}};
for(const id of ['range','filterdate','search'])$(id).addEventListener('input',render);
$('export').onclick=()=>{const safe=x=>{let s=String(x??'');if(/^[=+@\-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};const csv=[headers,...selected().map(x=>x.v)].map(row=>row.map(safe).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));const a=document.createElement('a');a.href=url;a.download='TisZod-career-accomplishments.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
$('filterdate').value=today();reset();control();render();const reload=async()=>{setBusy(true);try{await load()}catch(e){status(e.message)}finally{setBusy(false)}};window.addEventListener('tiszod-drive-books-connected',reload);window.addEventListener('storage',e=>{if(e.key===TH_SESSION_KEY){if(thAuthorized())reload();else{records=[];render();control();status('Sign in to view your portfolio.')}}});if(thAuthorized())reload();
})();