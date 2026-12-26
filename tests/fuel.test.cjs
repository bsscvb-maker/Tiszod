const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),path=require('path');const root=path.resolve(__dirname,'..');const Core=require(path.join(root,'fuel-core.js'));
const e={id:'test',vehicle:'Mustang',name:'2004 Ford Mustang',date:'2026-10-29',odo:204779.9,gallons:10.439,price:4.079,total:42.58,station:'7-Eleven',account:'Debit 0377',method:'Debit',full:'yes',notes:'',receipt:'2045072'};
assert.equal(Core.parseReceipt('7-ELEVEN\n1328 KEMPSVILLE RD\n10/29/2026 07:30:25\n10.439 GAL @ 4.079 /GAL\nFUEL TOTAL $42.58\nReceipt #:2045072').total,42.58);
assert.equal(Core.parseReceipt('10.439 GAL @ 4.079 /GAL').gallons,10.439);assert.deepEqual(Core.parseOdometer('RPM 1000 204779.9'),[1000,204779.9]);
assert.throws(()=>Core.validate({...e,date:'2026-02-30'}));assert.throws(()=>Core.validate({...e,total:99}));
assert.equal(Core.records([{date:'2026-01-01',odo:100,gallons:10,full:'yes'},{date:'2026-01-02',odo:200,gallons:5,full:'no'},{date:'2026-01-03',odo:400,gallons:10,full:'yes'}])[2].mpg,20);
// Full-to-full measured MPG includes all documented intermediate purchases, even if their fill status is unknown.
const mixed=Core.records([{date:'2026-01-01',odo:100,gallons:10,full:'yes'},{date:'2026-01-02',odo:200,gallons:5,full:'unknown',notes:'Dashboard average 18.5 MPG'},{date:'2026-01-03',odo:400,gallons:10,full:'yes'}]);
assert.equal(mixed[0].mpg,null);
assert.equal(mixed[1].mpg,null);
assert.equal(mixed[1].estimatedMpg,18.5);
assert.equal(mixed[2].mpg,20);
assert.equal(mixed[2].mpgMiles,300);
assert.equal(mixed[2].mpgGallons,15);
assert.equal(mixed[2].estimatedMpg,null);
// An unknown first or last tank is not a confirmed endpoint; the next confirmed full starts a new baseline.
const endpoints=Core.records([{date:'2026-01-01',odo:100,gallons:10,full:'unknown'},{date:'2026-01-02',odo:200,gallons:5,full:'yes'},{date:'2026-01-03',odo:400,gallons:10,full:'unknown'},{date:'2026-01-04',odo:500,gallons:5,full:'yes'}]);
assert.deepEqual(endpoints.map(x=>x.mpg),[null,null,null,20]);
async function scenario({tx=[],cloud=[],current=204774.3,fail=false}={}){let writes=[];const ctx={window:{FUEL_LEGACY:{}},FuelCore:Core,TH_SHEET_ID:'mock',thToken:'mock',thAuthorized:()=>true,localStorage:{getItem:()=>null},crypto:require('crypto').webcrypto,Blob,Date,console,thSheets:async()=>({sheets:[{properties:{title:'Portal Asset Profiles',sheetId:4,gridProperties:{columnCount:30}}},{properties:{title:'Portal Fuel Log',sheetId:1,gridProperties:{rowCount:1000}}},{properties:{title:'Personal Finance Transactions',sheetId:2}},{properties:{title:'Mileage-2025.10.16',sheetId:3,gridProperties:{rowCount:1007}}}]}),thValues:async range=>range.includes('Portal Fuel Log')?cloud:range.includes('Personal Finance')?tx:range.includes('Portal Asset Profiles')?[[e.name]]:[["Mustang",2004,'',200000,current]],fetch:async(url,opts)=>{writes.push(JSON.parse(opts.body));return {ok:!fail,json:async()=>fail?{error:{message:'network'}}:{}}}};vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(root,'fuel-store.js'),'utf8'),ctx);return {store:ctx.window.TisFuelStore,writes};}
(async()=>{
 let s=await scenario();await s.store.save({...e},{key:'Mustang',name:e.name,mileageRow:5});assert.equal(s.writes.length,1);let req=s.writes[0].requests;assert.equal(req.filter(x=>x.appendCells).length,2);const stamp=req.find(x=>x.updateCells?.range.sheetId===4).updateCells;assert.equal(stamp.range.startColumnIndex,29);assert.equal(stamp.range.startRowIndex,1);assert.ok(Number.isFinite(Date.parse(stamp.rows[0].values[0].userEnteredValue.stringValue)));assert.equal(req.find(x=>x.updateCells?.range.sheetId===3).updateCells.rows[0].values[0].userEnteredValue.numberValue,204779.9);
 s=await scenario({current:205000});await s.store.save({...e},{key:'Mustang',name:e.name,mileageRow:5});assert(!s.writes[0].requests.some(x=>x.updateCells?.range.sheetId===3));assert(s.writes[0].requests.some(x=>x.updateCells?.range.sheetId===4),'Fuel edit updates timestamp even without raising mileage');
 let tx=['bank123','2026-10-30','360 Checking','7-Eleven','Shopping','Convenience store','',0,42.58,'Cleared','Bank note','Debit','Expense','',''];
 s=await scenario({tx:[tx]});await s.store.save({...e},{key:'Mustang',name:e.name,mileageRow:5},2);req=s.writes[0].requests;assert.equal(req.filter(x=>x.appendCells).length,1);const updated=req.find(x=>x.updateCells?.range.sheetId===2).updateCells.rows[0].values;assert.equal(updated[9].userEnteredValue.stringValue,'Cleared');assert.equal(updated[1].userEnteredValue.stringValue,'2026-10-30');assert.equal(updated[6].userEnteredValue.stringValue,e.name);
 s=await scenario({tx:[tx]});await assert.rejects(()=>s.store.save({...e},{key:'Mustang',name:e.name,mileageRow:5}),/matching transaction/);assert.equal(s.writes.length,0);
 s=await scenario({cloud:[['other-id','Mustang',e.name,e.date,e.odo,e.gallons,e.price,e.total,'yes','7-Eleven','','','','','','','date','Active','']]});await assert.rejects(()=>s.store.save({...e},{key:'Mustang',name:e.name,mileageRow:5}),/already has/);assert.equal(s.writes.length,0);
 s=await scenario({fail:true});await assert.rejects(()=>s.store.save({...e},{key:'Mustang',name:e.name,mileageRow:5}),/not confirmed/);
 console.log('PASS: receipt extraction, odometer parsing, validation, partial/unknown MPG, atomic saving, bank matching, duplicates, mileage protection, failed-save reporting');
})();
