/* Private, authenticated refill log. No patient data is embedded in this asset. */
(function(root){
  'use strict';
  const DAY=86400000;
  const ymd=d=>new Date(d).toISOString().slice(0,10);
  const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(String(s))&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&ymd(Date.parse(s+'T00:00:00Z'))===s;
  const shift=(s,n)=>ymd(Date.parse(s+'T00:00:00Z')+n*DAY);
  const key=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
  const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  function calculate(row,day){
    const [med,filled,q,d,l,id,handled]=row,qty=Number(q),rate=Number(d),lead=Number(l);
    if(!key(med)||!validDate(filled)||!validDate(day)||filled>day||!Number.isInteger(qty)||qty<=0||!Number.isFinite(rate)||rate<=0||!Number.isInteger(lead)||lead<0||lead>30||!id||qty/rate>3650)return null;
    const days=Math.ceil(qty/rate),runOut=shift(filled,days),request=shift(filled,Math.max(0,days-lead)),elapsed=Math.floor((Date.parse(day)-Date.parse(filled))/DAY);
    return {med,filled,qty,rate,lead,id,handled,runOut,request,left:Math.max(0,qty-Math.max(0,elapsed)*rate)};
  }
  function latest(rows,day){const m=new Map(); for(const row of rows){const r=calculate(row,day); if(r&&(!m.has(key(r.med))||m.get(key(r.med)).filled<=r.filled))m.set(key(r.med),r);} return [...m.values()].sort((a,b)=>a.request.localeCompare(b.request)||a.med.localeCompare(b.med));}
  // Match saved prescription names to the current medication card; never combine different brands or release types.
  const cardKey=s=>key(s).replace(/\s+(tablets?|capsules?)$/,'').replace(/^citalopram hbr$/,'citalopram');
  function matchMedication(entries,name){
    const exact=entries.find(r=>key(r.med)===key(name));
    if(exact)return exact;
    const matches=entries.filter(r=>cardKey(r.med)===cardKey(name));
    return matches.length===1?matches[0]:null;
  }
  if(typeof module==='object'&&module.exports){module.exports={calculate,latest,validDate,matchMedication};return;}
  const book='1sZgS4EeY-pj_A-OVuAjShuKcOG5MMyCzQm1MmrlfLko',tab="'Prescription Refills'!";
  const el=(tag,txt)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;return n;};
  async function request(path,options={}){
    if(typeof thAuthorized!=='function'||!thAuthorized()||!thToken)throw Error('Sign in to view your private refill records.');
    const response=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+book+path,{...options,headers:{Authorization:'Bearer '+thToken,'Content-Type':'application/json'},cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error('Private refill records unavailable. Reconnect and try again.');
    return response.json();
  }
  function mount(){
    if(document.getElementById('medical-refills')||!document.getElementById('medical-todd'))return;
    const dialog=el('dialog');dialog.id='medical-refills';dialog.className='medical-refill-dialog';
    const title=el('h2','Log prescription refill'),status=el('p');status.setAttribute('role','status');
    const form=el('form'),fields={};
    const field=(k,label,type,min,max,step)=>{const wrap=el('label',label),input=el('input');input.type=type;input.required=true;if(min!==undefined)input.min=min;if(max!==undefined)input.max=max;if(step!==undefined)input.step=step;wrap.append(input);form.append(wrap);fields[k]=input;};
    field('med','Medication','text');fields.med.maxLength=120;const suggestions=el('datalist');suggestions.id='medical-refill-names';fields.med.setAttribute('list',suggestions.id);form.append(suggestions);
    field('fill','Date supply started','date');field('qty','Quantity dispensed (tablets)','number',1,10000,1);field('rate','Tablets per day (as prescribed)','number',0.01,100,0.01);field('lead','Reminder lead days','number',0,30,1);
    fields.fill.max=today();fields.fill.value=today();fields.qty.value=30;fields.rate.value=1;fields.lead.value=7;
    const save=el('button','Save refill');save.type='submit';form.append(save);
    const refresh=el('button','Refresh records');refresh.type='button';refresh.onclick=()=>load();
    const close=el('button','Close');close.type='button';close.onclick=()=>dialog.close();
    const actions=el('div');actions.className='medical-refill-dialog-actions';actions.append(refresh,close);
    const caption=el('p','Estimates use the supply start date and prescribed daily quantity. Refills are not ordered automatically.');
    dialog.append(title,status,form,actions,caption);document.body.append(dialog);
    let records=[],busy=false,connected=false,loaded=false;
    const authorized=()=>typeof thAuthorized==='function'&&thAuthorized();
    const displayDate=s=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(Date.parse(s+'T00:00:00Z'));
    function render(){
      const panel=document.getElementById('medical-current-medications');
      if(!panel)return;
      panel.querySelectorAll('.medical-refill-summary').forEach(node=>node.remove());
      const controls=panel.querySelector('.medical-medication-controls');
      let open=controls?.querySelector('.medical-refill-open');
      const cards=[...panel.querySelectorAll('[data-refill-medication]')];
      if(!cards.length){open?.remove();return;}
      if(controls&&!open){open=el('button','Log refill');open.type='button';open.className='medical-refill-open';open.onclick=()=>{if(!authorized())return;fields.fill.max=today();fields.fill.value=today();fields.med.value='';dialog.showModal();if(!connected)load();};controls.append(open);}
      if(open)open.disabled=!authorized();
      if(!authorized()){records=[];connected=false;loaded=false;dialog.open&&dialog.close();return;}
      const entries=latest(records,today());
      suggestions.replaceChildren();
      for(const name of [...new Set([...entries.map(r=>r.med),...cards.map(card=>matchMedication(entries,card.dataset.refillMedication)?.med||card.dataset.refillMedication)])]){const opt=el('option');opt.value=name;suggestions.append(opt);}
      for(const card of cards){
        const r=matchMedication(entries,card.dataset.refillMedication);
        const box=el('span');box.className='medical-refill-summary';
        if(!r){box.textContent=connected?'No refill logged':busy?'Loading refill…':'Refill details unavailable';card.querySelector('.medical-regimen-copy')?.append(box);continue;}
        const line=(label,value)=>{const row=el('span');row.className='medical-refill-line';row.append(el('span',label),el('b',value));return row;};
        box.append(line('Quantity dispensed',String(r.qty)),line('Est. remaining',String(Math.round(r.left*100)/100)),line('Refill due',displayDate(r.request)));
        box.title='Supply started '+displayDate(r.filled)+'; estimated new supply needed '+displayDate(r.runOut)+'. Reminder date uses the existing '+r.lead+'-day lead time.';
        if(today()>=r.request)box.dataset.due='true';
        card.querySelector('.medical-regimen-copy')?.append(box);
      }
    }
    fields.med.addEventListener('change',()=>{const r=matchMedication(latest(records,today()),fields.med.value);if(r){fields.med.value=r.med;fields.qty.value=r.qty;fields.rate.value=r.rate;fields.lead.value=r.lead;}});
    async function load(){
      if(busy)return;
      if(!authorized()){records=[];connected=false;loaded=false;render();return;}
      busy=true;save.disabled=true;refresh.disabled=true;status.textContent='Loading private refill records…';
      try{const data=await request('/values/'+encodeURIComponent(tab+'A2:H1000'));if(!authorized())return;records=data.values||[];connected=true;loaded=true;status.textContent='Private refill log connected.';render();}
      catch(e){records=[];connected=false;status.textContent=e.message;render();}
      finally{busy=false;save.disabled=!connected;refresh.disabled=false;}
    }
    form.onsubmit=async e=>{
      e.preventDefault();if(busy||save.disabled||!authorized())return;
      const existing=matchMedication(latest(records,today()),fields.med.value);
      const row=[existing?.med||fields.med.value.trim(),fields.fill.value,Number(fields.qty.value),Number(fields.rate.value),Number(fields.lead.value),crypto.randomUUID(),'',new Date().toISOString()];
      if(!calculate(row,today())){status.textContent='Enter a valid medication, supply start date, quantity and daily tablet count.';return;}
      if(records.some(r=>key(r[0])===key(row[0])&&r[1]>=row[1])){status.textContent='A refill on this date or a newer date is already recorded.';return;}
      busy=true;save.disabled=true;refresh.disabled=true;status.textContent='Saving private refill record…';
      try{await request('/values/'+encodeURIComponent(tab+'A:H')+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',{method:'POST',body:JSON.stringify({values:[row]})});const data=await request('/values/'+encodeURIComponent(tab+'A2:H1000'));if(!authorized())return;records=data.values||[];if(!records.some(r=>r[5]===row[5]))throw Error('Save could not be verified. Refresh before retrying.');connected=true;render();status.textContent='Refill saved and verified.';dialog.close();}
      catch(e){status.textContent=e.message+' Refresh before retrying.';connected=false;}finally{busy=false;save.disabled=!connected;refresh.disabled=false;}
    };
    window.thMedicalRefills={render};
    window.addEventListener('tiszod-drive-books-connected',load);window.addEventListener('tiszod-task-intake-ready',load);render();load();
    let timer=setInterval(()=>{if(authorized()){clearInterval(timer);if(!loaded)load();}},1000);setTimeout(()=>clearInterval(timer),60000);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})(typeof globalThis!=='undefined'?globalThis:this);
