/* Private, authenticated refill log. No patient data is embedded in this asset. */
(function(root){
  'use strict';
  const DAY=86400000;
  const ymd=d=>new Date(d).toISOString().slice(0,10);
  const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(String(s))&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&ymd(Date.parse(s+'T00:00:00Z'))===s;
  const shift=(s,n)=>ymd(Date.parse(s+'T00:00:00Z')+n*DAY);
  const key=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
  const localDay=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
  const today=()=>localDay(new Date());
  const numeric=v=>(typeof v==='number'||(typeof v==='string'&&v.trim()!==''))?Number(v):NaN;
  const isShotMedication=name=>/tirzepatide|zepbound|injection|injectable|syringe|prefilled pen/i.test(String(name||''));
  function calculate(row,day){
    if(!Array.isArray(row))return null;
    const [med,filled,q,d,l,id,handled,savedAt]=row,qty=numeric(q),rate=numeric(d),lead=numeric(l);
    if(typeof med!=='string'||!key(med)||!validDate(filled)||!validDate(day)||filled>day||!Number.isInteger(qty)||qty<=0||!Number.isFinite(rate)||rate<=0||!Number.isInteger(lead)||lead<0||lead>30||typeof id!=='string'||!id.trim()||qty/rate>3650)return null;
    const shots=isShotMedication(med),interval=shots?1/rate:null;
    const wholeInterval=shots&&Number.isInteger(Math.round(interval))&&Math.abs(interval-Math.round(interval))<1e-8?Math.round(interval):null;
    const days=wholeInterval?qty*wholeInterval:Math.ceil(qty/rate),runOut=shift(filled,days),request=shift(filled,Math.max(0,days-lead)),elapsed=Math.floor((Date.parse(day)-Date.parse(filled))/DAY);
    const used=wholeInterval?Math.floor(Math.max(0,elapsed)/wholeInterval):Math.max(0,elapsed)*rate;
    return {med,filled,qty,rate,lead,id,handled,savedAt,runOut,request,left:Math.max(0,qty-used)};
  }
  function latest(rows,day){const m=new Map(); for(const row of Array.isArray(rows)?rows:[]){const r=calculate(row,day); if(r&&(!m.has(key(r.med))||m.get(key(r.med)).filled<=r.filled))m.set(key(r.med),r);} return [...m.values()].sort((a,b)=>a.request.localeCompare(b.request)||a.med.localeCompare(b.med));}
  // Match saved prescription names to the current medication card; never combine different brands or release types.
  const cardKey=s=>key(s).replace(/\s+(tablets?|capsules?)$/,'').replace(/^citalopram hbr$/,'citalopram');
  function matchMedication(entries,name){
    const exact=entries.find(r=>key(r.med)===key(name));
    if(exact)return exact;
    const matches=entries.filter(r=>cardKey(r.med)===cardKey(name));
    return matches.length===1?matches[0]:null;
  }
  // A counted inventory is a separate, dated correction. Never rewrite the original dispensed quantity.
  function inventoryState(refill,count,countAt,schedule,shots,day){
    const n=numeric(count),hasCount=Number.isInteger(n)&&n>=0&&n<=100000;
    const parsed=Date.parse(countAt),anchor=Number.isFinite(parsed)?localDay(new Date(parsed)):null;
    const newerRefill=refill&&anchor&&(refill.filled>anchor||(refill.filled===anchor&&Number.isFinite(Date.parse(refill.savedAt))&&Date.parse(refill.savedAt)>parsed));
    if(!hasCount||newerRefill)return {remaining:refill?Math.round(refill.left*100)/100:null,request:refill?.request??null,runOut:refill?.runOut??null,counted:false};
    if(!anchor||anchor>day)return {remaining:n,request:refill?.request??null,runOut:refill?.runOut??null,counted:true};
    // A saved weekly injection schedule supplies cadence even before the first refill has been logged.
    const weekdayNames=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
    const weekday=shots?weekdayNames.findIndex(name=>new RegExp('\\b'+name+'s?\\b','i').test(String(schedule||''))):-1;
    const weekly=shots&&(weekday>=0||/^(?:once )?weekly$/i.test(String(schedule||'').trim()));
    const rate=refill?.rate??(weekly?1/7:null),lead=refill?.lead??7;
    if(!Number.isFinite(rate)||rate<=0||n/rate>3650)return {remaining:n,request:null,runOut:null,counted:true};
    const elapsed=Math.max(0,(Date.parse(day)-Date.parse(anchor))/DAY);
    let remaining,runOut;
    const interval=shots?Math.round(1/rate):null;
    if(shots&&interval>0&&Math.abs(1/rate-interval)<1e-8){
      const first=interval===7&&weekday>=0?(weekday-new Date(anchor+'T00:00:00Z').getUTCDay()+7)%7:0;
      // A count on a given date is treated as before that day's scheduled usage.
      const used=Math.max(0,Math.ceil((elapsed-first)/interval));
      remaining=Math.max(0,n-used);
      runOut=n===0?anchor:shift(anchor,first+n*interval);
    }else{
      remaining=Math.max(0,n-elapsed*rate);
      runOut=shift(anchor,Math.ceil(n/rate));
    }
    const request=shift(runOut,-lead)<anchor?anchor:shift(runOut,-lead);
    return {remaining:Math.round(remaining*100)/100,request,runOut,counted:day===anchor,lead,defaultLead:!refill};
  }
  if(typeof module==='object'&&module.exports){module.exports={calculate,latest,validDate,matchMedication,inventoryState};return;}
  const book='1sZgS4EeY-pj_A-OVuAjShuKcOG5MMyCzQm1MmrlfLko',tab="'Prescription Refills'!";
  const el=(tag,txt)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;return n;};
  async function request(path,options={},token=typeof thToken==='string'?thToken:''){
    if(typeof thAuthorized!=='function'||!thAuthorized()||!token||thToken!==token)throw Error('Sign in to view your private refill records.');
    const response=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+book+path,{...options,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error('Private refill records unavailable. Reconnect and try again.');
    const result=await response.json();
    if(!thAuthorized()||thToken!==token)throw Error('Your session changed. Reconnect and refresh.');
    return result;
  }
  function mount(){
    if(document.getElementById('medical-refills')||!document.getElementById('medical-todd'))return;
    const dialog=el('dialog');dialog.id='medical-refills';dialog.className='medical-refill-dialog';
    const title=el('h2','Log prescription refill'),status=el('p');status.setAttribute('role','status');
    const form=el('form'),fields={};
    const field=(k,label,type,min,max,step)=>{const wrap=el('label',label),input=el('input');input.type=type;input.required=true;if(min!==undefined)input.min=min;if(max!==undefined)input.max=max;if(step!==undefined)input.step=step;wrap.append(input);form.append(wrap);fields[k]=input;};
    field('med','Medication','text');fields.med.maxLength=120;const suggestions=el('datalist');suggestions.id='medical-refill-names';fields.med.setAttribute('list',suggestions.id);form.append(suggestions);
    field('fill','Date supply started','date');field('qty','Quantity dispensed (tablets)','number',1,10000,1);field('rate','Tablets per day (as prescribed)','number',0.01,100,0.01);field('lead','Reminder lead days','number',0,30,1);
    function configureUnits(name,previous){
      const shots=isShotMedication(name);
      fields.qty.parentElement.firstChild.nodeValue=shots?'Quantity dispensed (shots)':'Quantity dispensed (tablets)';
      fields.rate.parentElement.firstChild.nodeValue=shots?'Days between shots (as prescribed)':'Tablets per day (as prescribed)';
      fields.rate.min=shots?'1':'0.01';fields.rate.max=shots?'365':'100';fields.rate.step=shots?'1':'0.01';
      fields.qty.value=previous?previous.qty:shots?'':30;
      fields.rate.value=previous?(shots?1/previous.rate:previous.rate):shots?'':1;
      fields.lead.value=previous?previous.lead:7;
    }
    fields.fill.max=today();fields.fill.value=today();fields.qty.value=30;fields.rate.value=1;fields.lead.value=7;
    const save=el('button','Save refill');save.type='submit';form.append(save);
    const refresh=el('button','Refresh records');refresh.type='button';refresh.onclick=()=>load();
    const close=el('button','Close');close.type='button';close.onclick=()=>dialog.close();
    const actions=el('div');actions.className='medical-refill-dialog-actions';actions.append(refresh,close);
    const caption=el('p','Estimates use the supply start date and prescribed daily quantity. Refills are not ordered automatically.');
    dialog.append(title,status,form,actions,caption);document.body.append(dialog);
    let records=[],busy=false,connected=false,loaded=false,recordToken='',renderedDay='';
    const authorized=()=>typeof thAuthorized==='function'&&thAuthorized();
    const displayDate=s=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(Date.parse(s+'T00:00:00Z'));
    function clearPrivateState(){
      records=[];connected=false;loaded=false;recordToken='';save.disabled=true;
      suggestions.replaceChildren();fields.med.value='';
      if(dialog.open)dialog.close();
    }
    function stockState(name,count,countAt,schedule,shots){
      const r=authorized()&&recordToken===thToken?matchMedication(latest(records,today()),name):null;
      const state=inventoryState(r,count,countAt,schedule,shots,today());
      return {...state,requestLabel:state.request?displayDate(state.request):null};
    }
    function render(){
      if(!authorized()||(recordToken&&recordToken!==thToken))clearPrivateState();
      renderedDay=today();
      const panel=document.getElementById('medical-current-medications');
      if(!panel)return;
      panel.querySelectorAll('.medical-refill-summary').forEach(node=>node.remove());
      const controls=panel.querySelector('.medical-medication-controls');
      let open=controls?.querySelector('.medical-refill-open');
      const cards=[...panel.querySelectorAll('[data-refill-medication]')];
      if(!cards.length){open?.remove();return;}
      if(controls&&!open){open=el('button','Log refill');open.type='button';open.className='medical-refill-open';open.onclick=()=>{if(!authorized())return;fields.fill.max=today();fields.fill.value=today();fields.med.value='';configureUnits('');dialog.showModal();if(!connected)load();};controls.append(open);}
      if(open)open.disabled=!authorized();
      if(!authorized())return;
      const entries=latest(records,today());
      suggestions.replaceChildren();
      for(const name of [...new Set([...entries.map(r=>r.med),...cards.map(card=>matchMedication(entries,card.dataset.refillMedication)?.med||card.dataset.refillMedication)])]){const opt=el('option');opt.value=name;suggestions.append(opt);}
      for(const card of cards){
        const r=matchMedication(entries,card.dataset.refillMedication);
        const box=el('span');box.className='medical-refill-summary';
        const line=(label,value)=>{const row=el('span');row.className='medical-refill-line';row.append(el('span',label),el('b',value));return row;};
        const state=stockState(card.dataset.refillMedication,card.dataset.stockCount,card.dataset.stockAt,card.dataset.refillSchedule,card.dataset.refillUnit==='shots');
        const pending=busy?'Loading…':'—';
        box.append(line('Quantity dispensed',r?String(r.qty):pending),
          line(state.counted?'Remaining (counted)':'Est. remaining',state.remaining==null?pending:String(state.remaining)),
          line('Refill due',state.requestLabel??pending));
        box.title=state.runOut?'Estimated new supply needed '+displayDate(state.runOut)+'. Refill due uses '+(state.defaultLead?'the default 7':(state.lead??r?.lead??7))+'-day lead time.':connected?'No refill logged, or prescribed frequency is not recorded.':'Private refill records unavailable.';
        if(state.request&&today()>=state.request)box.dataset.due='true';
        card.querySelector('.medical-regimen-copy')?.append(box);
      }
      window.dispatchEvent(new Event('tiszod-refill-summary-ready'));
    }
    fields.med.addEventListener('change',()=>{const r=matchMedication(latest(records,today()),fields.med.value);if(r)fields.med.value=r.med;configureUnits(fields.med.value,r);});
    async function load(){
      if(busy)return;
      if(!authorized()){clearPrivateState();render();return;}
      const token=thToken;
      if(recordToken&&recordToken!==token)clearPrivateState();
      busy=true;save.disabled=true;refresh.disabled=true;status.textContent='Loading private refill records…';
      try{const data=await request('/values/'+encodeURIComponent(tab+'A2:H1000'),{},token);if(!authorized()||thToken!==token)return;records=Array.isArray(data.values)?data.values:[];recordToken=token;connected=true;loaded=true;status.textContent='Private refill log connected.';render();}
      catch(e){records=[];connected=false;status.textContent=e.message;render();}
      finally{busy=false;save.disabled=!connected;refresh.disabled=false;}
    }
    form.onsubmit=async e=>{
      e.preventDefault();if(busy||save.disabled||!authorized())return;
      const token=thToken;
      const name=fields.med.value.trim(),shots=isShotMedication(name),frequency=numeric(fields.rate.value);
      if(shots&&(!Number.isInteger(frequency)||frequency<1||frequency>365)){status.textContent='Enter the prescribed whole number of days between shots.';return;}
      const row=[name,fields.fill.value,fields.qty.value,shots?1/frequency:fields.rate.value,fields.lead.value,crypto.randomUUID(),'',new Date().toISOString()];
      if(!calculate(row,today())){status.textContent='Enter a valid medication, supply start date, quantity and prescribed frequency.';return;}
      row[2]=Number(row[2]);row[3]=Number(row[3]);row[4]=Number(row[4]);
      busy=true;save.disabled=true;refresh.disabled=true;status.textContent='Checking private refill records…';
      try{
        const current=await request('/values/'+encodeURIComponent(tab+'A2:H1000'),{},token);
        records=Array.isArray(current.values)?current.values:[];recordToken=token;connected=true;
        const existing=matchMedication(latest(records,today()),row[0]);if(existing)row[0]=existing.med;
        if(records.some(r=>Array.isArray(r)&&key(r[0])===key(row[0])&&r[1]>=row[1])){status.textContent='A refill on this date or a newer date is already recorded.';render();return;}
        status.textContent='Saving private refill record…';
        await request('/values/'+encodeURIComponent(tab+'A:H')+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',{method:'POST',body:JSON.stringify({values:[row]})},token);
        const data=await request('/values/'+encodeURIComponent(tab+'A2:H1000'),{},token);
        if(!authorized()||thToken!==token)return;
        records=Array.isArray(data.values)?data.values:[];recordToken=token;
        if(!records.some(r=>Array.isArray(r)&&r[5]===row[5]))throw Error('Save could not be verified. Refresh before retrying.');
        connected=true;render();status.textContent='Refill saved and verified.';dialog.close();
      }
      catch(e){status.textContent=e.message+' Refresh before retrying.';connected=false;}finally{busy=false;save.disabled=!connected;refresh.disabled=false;}
    };
    window.thMedicalRefills={render,stockState};
    window.addEventListener('tiszod-drive-books-connected',load);window.addEventListener('tiszod-task-intake-ready',load);render();load();
    function checkClock(){
      if(!authorized()){if(recordToken||records.length||dialog.open)render();return;}
      if(recordToken&&recordToken!==thToken){clearPrivateState();render();load();return;}
      if(renderedDay!==today())render();
    }
    let timer=setInterval(()=>{if(authorized()){clearInterval(timer);if(!loaded)load();}},1000);setTimeout(()=>clearInterval(timer),60000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkClock();});
    setInterval(checkClock,30000);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})(typeof globalThis!=='undefined'?globalThis:this);
