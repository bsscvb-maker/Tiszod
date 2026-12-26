/* Career integration registry — private workbook, append-only history. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CareerApiRegistry=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const headers=["Event ID","Evidence date","API / system","Type","Organization","Integration project","Status","Evidence level","Evidence / source","Business value","Résumé statement","Recorded at"];
const statuses=['Active','In development','Needs verification','Retired'];
const norm=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const aliases={
 'microsoft graph':'microsoft graph api','graph api':'microsoft graph api','ms graph':'microsoft graph api','sharepoint graph':'microsoft graph api',
 'azure ad':'microsoft identity platform','entra id':'microsoft identity platform','microsoft entra id':'microsoft identity platform',
 'google sheets':'google sheets api','sheets api':'google sheets api','google drive':'google drive api','drive api':'google drive api',
 'google calendar':'google calendar api','gmail':'gmail api','google oauth':'google identity oauth','google oauth 2 0':'google identity oauth','google identity services':'google identity oauth',
 'firebase auth':'firebase authentication identity toolkit','firebase authentication':'firebase authentication identity toolkit','identity toolkit':'firebase authentication identity toolkit',
 'firestore':'cloud firestore api','firestore api':'cloud firestore api','cloud firestore':'cloud firestore api',
 'plaid':'plaid api','groupme':'groupme api','ship24':'ship24 api','dell warranty api':'dell techdirect warranty api','dell techdirect api':'dell techdirect warranty api',
 'ga4 data api':'google analytics data api','analytics data api':'google analytics data api','google cloud monitoring':'google cloud monitoring api',
 'nhtsa':'nhtsa recall api','github api':'github rest api','speedship':'worldwide express speedship api','paypal':'paypal api',
 'apple wallet':'apple wallet passkit','passkit':'apple wallet passkit'};
const apiKey=v=>{const n=norm(v);return aliases[n]||n;};
const key=r=>[apiKey(r[2]),norm(r[4]),norm(r[5])].join('|');
const earned=r=>r[6]==='Active'||r[6]==='Retired';
function parse(raw){if(!Array.isArray(raw)||headers.some((v,i)=>raw[0]?.[i]!==v))throw Error('Registry headers are missing or changed.');const events=[];const ids=new Set();for(const record of raw.slice(1)){if(!record?.[0])continue;const r=headers.map((_,i)=>String(record[i]??''));if(ids.has(r[0]))continue;if(!r[2]||!r[4]||!r[5]||!statuses.includes(r[6])||!['API','System'].includes(r[3]))throw Error('Invalid registry event: '+r[0]);ids.add(r[0]);events.push(r);}return events;}
function summarize(events){const map=new Map();for(const r of events){const k=key(r);const old=map.get(k);map.set(k,{key:k,latest:r,earned:Boolean(old?.earned||earned(r)),everApi:Boolean(old?.everApi||(earned(r)&&r[3]==='API')),history:[...(old?.history||[]),r]});}
const records=[...map.values()];const completed=records.filter(r=>r.earned);const lifetime=new Set(records.filter(r=>r.everApi).map(r=>apiKey(r.latest[2]))).size;return {records,unique:lifetime,completed:completed.length,active:records.filter(r=>r.latest[6]==='Active').length,development:records.filter(r=>r.latest[6]==='In development').length,review:records.filter(r=>r.latest[6]==='Needs verification').length,retired:records.filter(r=>r.latest[6]==='Retired').length,events:events.length};}
return {headers,statuses,norm,apiKey,key,parse,summarize};
});
