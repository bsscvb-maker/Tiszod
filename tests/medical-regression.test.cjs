'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const base=path.resolve(__dirname,'..');
const refill=require(path.join(base,'medical-refills.js'));
const row=(name='Example tablet',date='2026-12-06',qty=30,rate=1,lead=7,id='test-cycle')=>[name,date,qty,rate,lead,id,''];

test('strict refill dates and numeric validation',()=>{
  assert.equal(refill.validDate('2024-02-29'),true);
  assert.equal(refill.validDate('2026-02-29'),false);
  assert.equal(refill.validDate('2026-2-09'),false);
  for(const invalid of [null,{},[],row('','2026-12-06'),row('Test','2026-12-21'),row('Test','2026-12-06',0),row('Test','2026-12-06',30,0),row('Test','2026-12-06',30,1,''),row('Test','2026-12-06',30,1,true),row('Test','2026-12-06',30,1,31),row('Test','2026-12-06',30,1,7,' ')])assert.equal(refill.calculate(invalid,'2026-12-20'),null);
});
test('refill estimates roll across month/year and DST boundaries',()=>{
  const r=refill.calculate(row(),'2026-12-20');
  assert.equal(r.left,16);assert.equal(r.runOut,'2027-01-05');assert.equal(r.request,'2026-12-29');
  const dst=refill.calculate(row('Test','2026-03-07',4,1,2),'2026-03-09');
  assert.equal(dst.left,2);assert.equal(dst.runOut,'2026-03-11');assert.equal(dst.request,'2026-03-09');
  assert.equal(refill.calculate(row(),'2027-02-01').left,0);
});
test('latest refill resets supply and malformed rows are ignored',()=>{
  const a=refill.latest([null,row(),row('example tablet','2026-12-20',30,1,7,'next'),row('Another tablet','2026-12-10',30,1,7,'second')],'2026-12-20');
  assert.equal(a.length,2);assert.equal(a.find(x=>x.id==='next').left,30);
  assert.equal(refill.latest(null,'2026-12-20').length,0);
});
test('do not conflate release types or ambiguous medication names',()=>{
  const entries=refill.latest([row('Example XL'),row('Example SR','2026-12-07',30,1,7,'other')],'2026-12-20');
  assert.equal(refill.matchMedication(entries,'Example XL tablet').med,'Example XL');
  assert.equal(refill.matchMedication(entries,'Example IR'),null);
});
test('Apple Health retry is bounded, auth-gated, and continues after morning cutoff',()=>{
  const js=fs.readFileSync(path.join(base,'medical-apple-health.js'),'utf8');
  const start=js.indexOf('  function checkScheduledSync()'),end=js.indexOf('  function placeSyncControls()',start);
  assert.ok(start>=0&&end>start);
  let calls=0,clock='2026-12-20 10:00',now=Date.parse('2026-12-20T15:00:00Z'),auth=true;
  const context=vm.createContext({document:{hidden:false},readPrivate:()=>{},privateRead:null,signedIn:()=>auth,Date:{now:()=>now,parse:Date.parse},easternClock:{format:value=>value===now?clock:'2026-12-19 08:30'},imported:{exportModifiedTime:'2026-12-19T13:30:00Z'},lastAutoDay:'2026-12-20',lastAutoCheck:now-31*60000,error:true,sync:()=>calls++});
  vm.runInContext(js.slice(start,end)+';checkScheduledSync()',context);assert.equal(calls,1);
  now+=5*60000;vm.runInContext('checkScheduledSync()',context);assert.equal(calls,1);
  now+=30*60000;auth=false;vm.runInContext('checkScheduledSync()',context);assert.equal(calls,1);
});
test('both tablet meshes remain watertight and non-degenerate',()=>{
  const js=fs.readFileSync(path.join(base,'medical-medication-viewer.js'),'utf8');
  const start=js.indexOf('  function tabletMeshData'),end=js.indexOf('  function createMedicationSpin',start);
  assert.ok(start>=0&&end>start);
  const get=vm.runInNewContext(js.slice(start,end)+';tabletMeshData');
  for(const oval of [true,false]){
    const {positions,indices}=get(oval),edges=new Map();
    for(let j=0;j<indices.length;j+=3){
      const tri=indices.slice(j,j+3);const [a,b,c]=tri.map(x=>positions.slice(x*3,x*3+3));const u=b.map((x,i)=>x-a[i]),v=c.map((x,i)=>x-a[i]);
      assert.ok(Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])>1e-7);
      for(let i=0;i<3;i++){const edge=[tri[i],tri[(i+1)%3]].sort((a,b)=>a-b).join(',');edges.set(edge,(edges.get(edge)||0)+1);}
    }
    assert.ok([...edges.values()].every(n=>n===2));assert.equal(positions.length/3-edges.size+indices.length/3,2);
  }
});

test('inventory count changes leave name, strength, schedule and metadata untouched',()=>{
  const js=fs.readFileSync(path.join(base,'medical-about.js'),'utf8');
  const start=js.indexOf('  function parseStockCount'),end=js.indexOf('  function medicationStockForm',start);
  assert.ok(start>=0&&end>start);
  const {parse,read,write}=vm.runInNewContext(js.slice(start,end)+';({parse:parseStockCount,read:stockCount,write:withStockCount})');
  for(const value of ['','-1','1.5','1e3','x','100001'])assert.equal(parse(value),null);
  assert.equal(parse('0'),0);assert.equal(parse('25'),25);
  const a='Example tablet | 10 mg | Daily | extra';
  const b=write(a,25);assert.equal(b,a+' | qty=25');assert.equal(read(b),25);
  assert.equal(write(b,0),a+' | qty=0');assert.equal(read(write(b,0)),0);
  assert.equal(read(a),null);assert.throws(()=>write(a,-1));
});

test('weekly shot refills count whole shots and preserve due dates',()=>{
  const weekly=row('Example injection','2026-12-06',4,1/7,7,'weekly');
  const before=refill.calculate(weekly,'2026-12-12'),after=refill.calculate(weekly,'2026-12-13');
  assert.equal(before.left,4);assert.equal(after.left,3);assert.equal(after.runOut,'2027-01-03');assert.equal(after.request,'2026-12-27');
  assert.equal(refill.calculate(weekly,'2027-01-03').left,0);
});
test('remaining quantity form appears only inside medication photo viewer',()=>{
  const js=fs.readFileSync(path.join(base,'medical-about.js'),'utf8');
  assert.ok(js.includes('if(stock)dialog.append(medicationStockForm('));
  assert.ok(!js.includes('medical-stock-edit'));
  assert.ok(js.includes('await saveProfileEdits({currentList:current.join('));
});

test('capture-phase 3D photo viewer uses the current card private stock form',()=>{
  const about=fs.readFileSync(path.join(base,'medical-about.js'),'utf8');
  const viewer=fs.readFileSync(path.join(base,'medical-medication-viewer.js'),'utf8');
  assert.ok(about.includes("picture.medicalStockForm=(dialog,close)=>medicationStockForm("));
  assert.ok(viewer.includes("dialog.append(trigger.medicalStockForm(dialog,close))"));
  assert.ok(viewer.includes("trigger.dataset.medicationName||"));
});

test('dated manual inventory prefill and due date update from the confirmed refill cadence',()=>{
  const r=refill.calculate(row('Example tablet','2026-12-06',30,1,7,'cycle'),'2026-12-24');
  const at='2026-12-24T15:00:00Z';
  assert.equal(refill.inventoryState(r,null,'','Daily',false,'2026-12-24').remaining,12);
  const correction=refill.inventoryState(r,20,at,'Daily',false,'2026-12-24');
  assert.equal(correction.remaining,20);assert.equal(correction.request,'2027-01-06');
  assert.equal(refill.inventoryState(r,20,at,'Daily',false,'2026-12-25').remaining,19);
  assert.equal(refill.inventoryState(r,0,at,'Daily',false,'2026-12-24').request,'2026-12-24');
  const newer={...r,filled:'2026-12-25',left:30,request:'2027-01-17'};
  assert.equal(refill.inventoryState(newer,20,at,'Daily',false,'2026-12-25').remaining,30);
});
test('weekly scheduled stock can estimate refill dates without fabricating a dispensed count',()=>{
  const at='2026-12-24T15:00:00Z';
  const s=refill.inventoryState(null,3,at,'Every Saturday',true,'2026-12-24');
  assert.equal(s.remaining,3);assert.equal(s.runOut,'2027-01-16');assert.equal(s.request,'2027-01-09');assert.equal(s.defaultLead,true);
  assert.equal(refill.inventoryState(null,3,at,'Every Saturday',true,'2026-12-27').remaining,2);
  assert.equal(refill.inventoryState(null,null,'','Every Saturday',true,'2026-12-24').remaining,null);
  assert.equal(refill.inventoryState(null,3,at,'Unknown',true,'2026-12-24').request,null);
});
