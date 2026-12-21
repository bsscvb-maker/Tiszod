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
  if(typeof module==='object'&&module.exports){module.exports={calculate,latest,validDate};return;}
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
    const section=el('section');section.id='medical-refills';section.className='workspace';section.hidden=true;
    Object.assign(section.style,{margin:'18px 0',padding:'18px',border:'1px solid #526e8a',borderRadius:'12px',background:'#132238',color:'#eef4fd'});
    const title=el('h2','Prescription Refill Tracker'),status=el('p');status.setAttribute('role','status');
    const list=el('div');Object.assign(list.style,{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,230px),1fr))',gap:'12px'});
    const form=el('form'),fields={};Object.assign(form.style,{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,170px),1fr))',gap:'10px',marginTop:'12px'});
    const field=(k,label,type,min,max,step)=>{const wrap=el('label',label),input=el('input');input.type=type;input.required=true;if(min!==undefined)input.min=min;if(max!==undefined)input.max=max;if(step!==undefined)input.step=step;Object.assign(input.style,{display:'block',width:'100%',minWidth:0,boxSizing:'border-box',padding:'8px',borderRadius:'6px',border:'1px solid #7899ca',background:'#0c1928',color:'#eef4fd'});wrap.append(input);form.append(wrap);fields[k]=input;};
    field('med','Medication','text');fields.med.maxLength=120;const suggestions=el('datalist');suggestions.id='medical-refill-names';fields.med.setAttribute('list',suggestions.id);form.append(suggestions);
    field('fill','Date filled / supply started','date');field('qty','Quantity (tablets)','number',1,10000,1);field('rate','Tablets per day (as prescribed)','number',0.01,100,0.01);field('lead','Reminder lead days','number',0,30,1);
    fields.fill.max=today();fields.fill.value=today();fields.qty.value=30;fields.rate.value=1;fields.lead.value=7;
    const save=el('button','Log refill');save.type='submit';form.append(save);
    const refresh=el('button','Refresh');refresh.type='button';refresh.onclick=()=>load(); const caption=el('p','Estimates assume the supply starts on the fill date and is taken as prescribed. Log each actual refill to start a new cycle. Tasks are checked daily; no medication is ordered automatically.');
    section.append(title,status,list,form,refresh,caption);document.querySelector('#medical-about')?.after(section);
    let records=[],busy=false;
    function render(){list.replaceChildren();suggestions.replaceChildren();const now=today();for(const r of latest(records,now)){const opt=el('option');opt.value=r.med;suggestions.append(opt);const box=el('article');Object.assign(box.style,{padding:'12px',border:'1px solid #526e8a',borderRadius:'8px'});box.append(el('h3',r.med),el('p','Last filled: '+r.filled+' · '+r.qty+' tablets'),el('p','Estimated remaining at start of today: '+Math.round(r.left*100)/100),el('p','Request refill: '+r.request),el('p','New supply needed: '+r.runOut),el('strong',r.handled?'Reminder already recorded':now>=r.request?'Refill request due':'Refill request upcoming'));const edit=el('button','Log next refill');edit.type='button';edit.onclick=()=>{fields.med.value=r.med;fields.qty.value=r.qty;fields.rate.value=r.rate;fields.lead.value=r.lead;fields.fill.value=today();fields.fill.focus();};box.append(edit); list.append(box);}
      if(!list.children.length)list.append(el('p','No refills recorded yet.'));}
    async function load(){
      if(busy)return;
      if(typeof thAuthorized!=='function'||!thAuthorized()){section.hidden=true;return;}
      section.hidden=false;busy=true;save.disabled=true;refresh.disabled=true;list.replaceChildren();status.textContent='Loading private refill records…';
      try{records=(await request('/values/'+encodeURIComponent(tab+'A2:H1000'))).values||[];render();status.textContent='Private refill log connected.';}catch(e){records=[];list.replaceChildren();status.textContent=e.message;}finally{busy=false;save.disabled=!status.textContent.includes('connected');refresh.disabled=false;}
    }
    form.onsubmit=async e=>{
      e.preventDefault();if(busy||save.disabled)return;
      const row=[fields.med.value.trim(),fields.fill.value,Number(fields.qty.value),Number(fields.rate.value),Number(fields.lead.value),crypto.randomUUID(),'',new Date().toISOString()];
      if(!calculate(row,today())){status.textContent='Enter a valid medication, actual fill date, quantity and daily tablet count.';return;}
      if(records.some(r=>key(r[0])===key(row[0])&&r[1]>=row[1])){status.textContent='A refill on this date or a newer date is already recorded. Check the existing refill before adding another.';return;}
      busy=true;save.disabled=true;refresh.disabled=true;status.textContent='Saving private refill record…';
      try{await request('/values/'+encodeURIComponent(tab+'A:H')+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',{method:'POST',body:JSON.stringify({values:[row]})});records=(await request('/values/'+encodeURIComponent(tab+'A2:H1000'))).values||[];if(!records.some(r=>r[5]===row[5]))throw Error('Save could not be verified. Refresh before retrying.');render();status.textContent='Refill saved and verified.';fields.med.value='';}catch(e){status.textContent=e.message+' Refresh before retrying.';}finally{busy=false;save.disabled=false;refresh.disabled=false;}
    };
    window.addEventListener('tiszod-drive-books-connected',load);window.addEventListener('tiszod-task-intake-ready',load);load();
    let timer=setInterval(()=>{if(typeof thAuthorized==='function'&&thAuthorized()){clearInterval(timer);if(section.hidden)load();}},1000);setTimeout(()=>clearInterval(timer),60000);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})(typeof globalThis!=='undefined'?globalThis:this);
