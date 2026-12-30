const FIN_SAVINGS=document.body.dataset.bankAccount==='savings';
const FIN_SHEET=FIN_SAVINGS?'Capital One Savings Transactions':'Personal Finance Transactions';
const FIN_SETTINGS_SHEET=FIN_SAVINGS?'Capital One Savings Settings':'Personal Finance Settings';
const FIN_ACCOUNT=FIN_SAVINGS?'Capital One 360 Savings':'Capital One 360 Checking';

const FIN_METHODS=['Credit card','Check','Cash','ATM','EFT','AR','ACH','Digital','Debit','Zelle','Deposit'];
function finInferMethod(description){const d=String(description||'').toLowerCase();if(/zelle/.test(d))return 'Zelle';if(/credit card/.test(d))return 'Credit card';if(/digital card purchase/.test(d))return 'Digital';if(/debit card|card purchase/.test(d))return 'Debit';if(/\batm\b/.test(d))return 'ATM';if(/\bach\b/.test(d))return 'ACH';if(/\beft\b|transfer|withdrawal to/.test(d))return 'EFT';if(/\bcheck\b/.test(d))return 'Check';if(/deposit|interest paid/.test(d))return 'Deposit';if(/\bcash\b/.test(d))return 'Cash';if(/accounts receivable|\ba\/?r\b/.test(d))return 'AR';return ''}
const finPayee=description=>String(description||'').replace(/^(?:digital card purchase|debit card purchase)\s*[-–—:]\s*/i,'').replace(/^zelle money sent to\s+/i,'').replace(/^zelle money received from\s+/i,'').replace(/^deposit from\s+/i,'').trim();
// Match repeat merchants while ignoring bank prefixes and 7-Eleven store numbers.
function finMerchantKey(description){const name=finPayee(description).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();if(/^7 eleven\b|^7eleven\b|^seven eleven\b/.test(name))return '7-eleven';return name.replace(/\s+(?:store\s*)?\d+$/,'').trim()}
function finMerchantDefaults(description,rows=finRows){
 const key=finMerchantKey(description);if(!key)return null;
 const matches=rows.filter(x=>finMerchantKey(x.r[3])===key).sort((a,b)=>String(b.r[1]).localeCompare(String(a.r[1]))||b.sheetRow-a.sheetRow);
 const classified=matches.find(x=>x.r[4]&&x.r[5]&&x.r[5]!=='Needs review')||matches.find(x=>x.r[4]&&x.r[5])||matches.find(x=>x.r[4]);
 const method=matches.find(x=>x.r[11]);
 return {category:classified?.r[4]||(key==='7-eleven'?'Groceries':''),subcategory:classified?.r[5]||(key==='7-eleven'?'Food':''),method:finInferMethod(description)||method?.r[11]||'',type:classified?finType(classified.r):'Expense'};
}
function finMissingDefaults(item,rows=finRows){
 const r=item.r,d=finMerchantDefaults(r[3],rows),updates=[];
 const category=r[4]||d?.category||(FIN_SAVINGS?'Other':'');
 if(!r[4]&&category)updates.push([4,category]);
 if(!r[5]&&d?.category===category&&d?.subcategory&&d.subcategory!=='Needs review')updates.push([5,d.subcategory]);
 else if(!r[5]&&FIN_SAVINGS)updates.push([5,'Needs review']);
 if(!r[11]&&(finInferMethod(r[3])||d?.method))updates.push([11,finInferMethod(r[3])||d.method]);
 if(!r[12])updates.push([12,finType(r)]);
 return updates;
}
let finCategoryTestShown=false;
function finNeedsClassification(category,subcategory){
 return !category.trim()||!subcategory.trim()||subcategory.trim().toLowerCase()==='needs review';
}
function finClassificationItem(){
 return finRows.slice().reverse().find(({r})=>finNeedsClassification(String(r[4]||''),String(r[5]||'')));
}
function finOfferClassificationReview(){
 if(FIN_SAVINGS||$('editor').open)return;
 if(new URL(location.href).searchParams.get('test-category-prompt')==='1'&&!finCategoryTestShown){
  finCategoryTestShown=true;
  finOpen();
  const form=$('transaction-form');
  form.elements.payee.value='Test purchase';
  form.elements.amount.value='0';
  const save=form.querySelector('[type=submit]');
  save.disabled=true;
  $('editor').addEventListener('close',()=>{save.disabled=false;},{once:true});
  finEditorStatus('Choose a category and subcategory for this test purchase. Cancel to discard it.');
  return;
 }
 let review=$('finance-review-categories');
 if(!review){
  review=document.createElement('button');
  review.id='finance-review-categories';
  review.type='button';
  review.textContent='Review uncategorized';
  review.addEventListener('click',()=>{
   const item=finClassificationItem();
   if(!item)return;
   finOpen(item.sheetRow);
   finEditorStatus('Choose a category and subcategory for this transaction.');
  });
  $('finance-sync-status').before(review);
 }
 review.hidden=!finClassificationItem();
}
let finAutoFields={};
function finApplyMerchantDefaults(){
 if(finEdit!==-1)return;
 const f=$('transaction-form'),d=finMerchantDefaults(f.elements.payee.value);
 for(const field of ['category','subcategory','method','type']){
  const input=f.elements[field],previous=finAutoFields[field];
  if(input.value===''||input.value===previous||(field==='type'&&previous===undefined&&input.value==='Expense')){
   input.value=d?.[field]|| (field==='type'?'Expense':'');finAutoFields[field]=input.value;
  }
 }
 finCategoryOptions();
}
const finDate=date=>{const m=String(date||'').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);return m?Number(m[2])+'/'+Number(m[3])+'/'+m[1]:String(date||'')};
const FIN_STORAGE_HEADERS=['ID','Date','Account','Payee / Description','Category','Subcategory','Vehicle','Money In','Money Out','Status','Notes','Transaction Method','Type','Event / Activity','Club related'];
const FIN_TABS=[['dashboard','Dashboard'],['control','Control'],['lineitem','Line-Item Budget'],['baseline','Budget Baseline'],['transactions2026','Transactions'],['reconciliation','Reconciliation'],['transactionlist','Transaction List']];
let finVehicleNames=[],finTabOrder=FIN_TABS.map(([id])=>id),finHiddenTabs=new Set(),finSavedOrder=[],finSavedHidden=[],finRows=[],finTab='dashboard',finEdit=-1,finFilter='',finBankBalance=0,finBankCurrent=null,finAvailableRef=null,finAvailableRefAt='',finBankSyncAt='',finCurrentEditAt='',finEditMode=false,finBankEditing=false,finSelected=new Set();
const FIN_CATEGORY_OPTIONS={
 'Income':['Paycheck','Unemployment','Benefits','Refund','Reimbursement','Interest','Gift received','Other income'],
 'Housing':['Rent or mortgage','Property tax','Home insurance','HOA','Repairs','Maintenance','Supplies'],
 'Utilities':['Electric','Water','Sewer','Natural gas','Trash','Internet','Mobile phone','Streaming'],
 'Groceries':['Food','Household supplies','Pet food'],
 'Dining':['Restaurant','Fast food','Coffee','Delivery'],
 'Transportation':['Gas','Parking','Tolls','Rideshare','Public transit'],
 'Vehicles':['Payment','Insurance','Registration','Repairs','Maintenance','Parts','Car wash'],
 'Health':['Doctor','Dental','Vision','Prescription','Medical supplies','Therapy'],
 'Insurance':['Health','Life','Home','Auto','Other'],
 'Debt':['Credit card payment','Loan payment','Interest','Fees'],
 'Savings':['Emergency fund','Retirement','Transfer to savings'],
 'Shopping':['Clothing','Electronics','Home goods','Personal care'],
 'Pets':['Veterinarian','Medication','Food','Grooming','Supplies','Boarding'],
 'Family':['Child care','Child support','School','Activities','Support'],
 'Entertainment':['Movies','Games','Concerts','Hobbies','Subscriptions'],
 'Travel':['Lodging','Flights','Fuel','Meals','Attractions'],
 'Taxes':['Federal','State','Local','Tax preparation'],
 'Gifts & Donations':['Gift','Charitable donation'],
 'Cash & Transfers':['ATM withdrawal','Cash deposit','Transfer between accounts','Zelle sent','Zelle received'],
 'Banking':['Bank fee','Overdraft fee','Interest earned'],
 'Other':['Miscellaneous','One-time expense']
};
FIN_CATEGORY_OPTIONS['Personal care']=['Haircut','Grooming','Cosmetics'];
FIN_CATEGORY_OPTIONS['Shopping'].push('Discount store','Convenience store','Online purchase');
FIN_CATEGORY_OPTIONS['Entertainment'].push('Digital services');
FIN_CATEGORY_OPTIONS['Income'].push('Unemployment benefits');
FIN_CATEGORY_OPTIONS['Dining'].push('Bar & drinks');
FIN_CATEGORY_OPTIONS['Travel'].push('Camping');
FIN_CATEGORY_OPTIONS['Other'].push('Needs review');
function finPopulateCategoryPicker(){const choices=[...new Set([...Object.keys(FIN_CATEGORY_OPTIONS),...finRows.map(x=>String(x.r[4]||'').trim()).filter(Boolean)])].sort();$('category-picker').innerHTML='<option value="">Choose category</option>'+choices.map(v=>'<option value="'+fe(v)+'">'+fe(v)+'</option>').join('');$('payee-options').innerHTML=[...new Set(finRows.map(x=>finPayee(x.r[3])).filter(Boolean))].sort().map(v=>'<option value="'+fe(v)+'"></option>').join('');}
const FIN_VEHICLE_FUEL_KEYS=[
 [/^2020 Toyota 4Runner\b/i,'4Runner'],
 [/^2019 Ram (?:Ram )?3500\b/i,'3500'],
 [/^2004 Ford Mustang\b/i,'Mustang'],
 [/^2023 Harley[ -]Davidson .*?(?:Road Glide|FLTRK)\b/i,'FLTRK'],
 [/^2000 Harley[ -]Davidson .*?(?:Ultra Classic|FLHTCUI|Electra Glide)\b/i,'FLHTCUI'],
 [/^1977 Ford (?:F[ -]?150|F[ -]?100|F[ -]?Series)\b/i,'F150'],
];
const finVehicleIdentity=name=>String(name??'').toLowerCase().replace(/[^a-z0-9]/g,'');
function finGarageVehicles(fleet){
 return thGarageInventory(fleet)
  .filter(asset=>/^(active|managed)$/i.test(String(asset.status||'').trim()))
  .map(asset=>{
   const name=thGarageAssetTitle(asset);
   const index=FIN_VEHICLE_FUEL_KEYS.findIndex(([pattern])=>pattern.test(name));
   const key=FIN_VEHICLE_FUEL_KEYS[index]?.[1]||(String(asset.reportId||'').startsWith('PDF-')
    ?'report-'+String(asset.reportId).slice(4):asset.profileRow?'profile-'+asset.profileRow:'item-'+finVehicleIdentity(name));
   return {name,key,priority:index===-1?FIN_VEHICLE_FUEL_KEYS.length:index};
  });
}
function finRankVehicles(vehicles,histories,today){
 const readings=histories.map(entries=>entries
  .filter(entry=>!entry.deleted&&/^\d{4}-\d{2}-\d{2}$/.test(entry.date)&&entry.date<=today)
  .sort((a,b)=>a.date.localeCompare(b.date)||(a.odo??0)-(b.odo??0)));
 const years=[...new Set(readings.flat().map(entry=>entry.date.slice(0,4)))].sort().reverse().slice(0,2);
 const annualMileage=(entries,year)=>{
  const inYear=entries.filter(entry=>entry.date.startsWith(year));
  if(!inYear.length)return -1;
  const isReading=entry=>Number.isFinite(entry.odo)&&entry.odo>0;
  const odometers=inYear.filter(isReading);
  if(!odometers.length)return 0;
  const baseline=entries.findLast(entry=>entry.date.slice(0,4)<year&&isReading(entry))||odometers[0];
  return Math.max(0,odometers.at(-1).odo-baseline.odo);
 };
 return vehicles.map((vehicle,i)=>({...vehicle,miles:years.map(year=>annualMileage(readings[i],year))}))
  .sort((a,b)=>(b.miles[0]??0)-(a.miles[0]??0)||(b.miles[1]??0)-(a.miles[1]??0)
   ||a.priority-b.priority||a.name.localeCompare(b.name))
  .map(vehicle=>vehicle.name);
}
let finFleetPromise,finVehicleRefresh;
async function finRefreshVehicles(){
 if(finVehicleRefresh)return finVehicleRefresh;
 finVehicleRefresh=(async()=>{
  try{
   const vehicles=await finFleetPromise;
   const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date());
   const [{entries},transactions]=await Promise.all([
    TisFuelStore.read(),
    FIN_SAVINGS?TisFuelStore.transactions():finRows,
   ]);
   const fuelPurchases=transactions.map(item=>item.r).filter(row=>
    Number(row[8])>0&&/^(gas|gasoline|fuel|diesel)$/i.test(String(row[5]).trim())
    &&!/Fuel ID:/.test(String(row[10]||''))&&!/^(void|voided|deleted)$/i.test(String(row[9]).trim()));
   const histories=await Promise.all(vehicles.map(async vehicle=>{
    const alias=FIN_VEHICLE_FUEL_KEYS.find(([,key])=>key===vehicle.key)?.[0];
    const matchesName=name=>finVehicleIdentity(name)===finVehicleIdentity(vehicle.name)||!!alias?.test(name);
    const matching=entries.filter(entry=>matchesName(entry.name)||(vehicle.key!=='F150'&&entry.vehicle===vehicle.key));
    const history=await TisFuelStore.history(vehicle,matching.map(entry=>({...entry,vehicle:vehicle.key})));
    return [...history,...fuelPurchases.filter(row=>matchesName(row[6])).map(row=>({date:row[1]}))];
   }));
   finVehicleNames=finRankVehicles(vehicles,histories,today);
   if($('editor').open)finVehicleOptions();
  }catch(error){console.warn('Vehicle mileage could not load',error);}
 })().finally(()=>{finVehicleRefresh=null;});
 return finVehicleRefresh;
}
function finVehicleOptions(){
 const current=$('transaction-form').elements.activity.value;
 $('activity-options').innerHTML=finVehicleNames.map(v=>'<option value="'+fe(v)+'"></option>').join('');
 $('vehicle-picker').innerHTML='<option value="">Choose a vehicle</option>'+finVehicleNames.map(v=>'<option value="'+fe(v)+'">'+fe(v)+'</option>').join('');
 $('vehicle-picker').value=finVehicleNames.includes(current)?current:'';
}
function finCategoryOptions(){const form=$('transaction-form'),category=form.elements.category.value.trim(),preset=category?(FIN_CATEGORY_OPTIONS[category]||[]):Object.values(FIN_CATEGORY_OPTIONS).flat(),saved=finRows.filter(x=>!category||String(x.r[4]).trim().toLowerCase()===category.toLowerCase()).map(x=>String(x.r[5]||'').trim()).filter(Boolean),suggestions=[...new Set([...preset,...saved])].sort();$('subcategories').innerHTML=suggestions.map(v=>'<option value="'+fe(v)+'"></option>').join('');$('subcategory-picker').innerHTML='<option value="">Choose subcategory</option>'+suggestions.map(v=>'<option value="'+fe(v)+'">'+fe(v)+'</option>').join('');$('category-picker').value=category;$('subcategory-picker').value=form.elements.subcategory.value.trim()}
const FIN_FILTER_KEY=FIN_SAVINGS?'tiszod-savings-filters':'tiszod-finance-2026-filters';let finFilters={};
const $=id=>document.getElementById(id);
const fm=n=>{const cents=Math.round((Number(n)||0)*100);return (cents<0?'−':'')+'$'+(Math.abs(cents)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})};
const fe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>Number(String(n||'').replace(/[^0-9.-]/g,''))||0;
const finStatus=(s,error=false)=>{ $('save-status').textContent=s; $('save-status').classList.toggle('error',error); };
async function finRequest(path,method='GET',body){const response=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+TH_SHEET_ID+path,{method,headers:{Authorization:'Bearer '+thToken,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});if(!response.ok){const detail=await response.json().catch(()=>({}));throw new Error(detail.error?.message||'Finance data could not be saved.')}return response.json();}
const finSettings=range=>'/values/'+encodeURIComponent("'"+FIN_SETTINGS_SHEET+"'!"+range);
const finRange=range=>'/values/'+encodeURIComponent("'"+FIN_SHEET.replace(/'/g,"''")+"'!"+range);
async function finInit(){
 try{finFilters=JSON.parse(await thSaved.readPreference(FIN_FILTER_KEY)||'{}')||{}}catch{finFilters={}}
 const meta=await thSheets('?fields=sheets.properties(title,sheetId,gridProperties(columnCount))');
 if(!(meta.sheets||[]).some(s=>s.properties.title===FIN_SHEET)){
  await finRequest(':batchUpdate','POST',{requests:[{addSheet:{properties:{title:FIN_SHEET,gridProperties:{rowCount:1000,columnCount:15}}}}]});
  await finRequest(finRange('A1:O1')+'?valueInputOption=RAW','PUT',{values:[FIN_STORAGE_HEADERS]});
 }
 if(!(meta.sheets||[]).some(s=>s.properties.title===FIN_SETTINGS_SHEET)){
  await finRequest(':batchUpdate','POST',{requests:[{addSheet:{properties:{title:FIN_SETTINGS_SHEET,gridProperties:{rowCount:100,columnCount:2}}}}]});
  await finRequest(finSettings('A1:B3')+'?valueInputOption=RAW','PUT',{values:[['Setting','Amount'],['Bank available balance',0],['Bank current balance','']]});
 }
 const ledgerMeta=(meta.sheets||[]).find(s=>s.properties.title===FIN_SHEET)?.properties;
 if(ledgerMeta&&ledgerMeta.gridProperties.columnCount<15)await finRequest(':batchUpdate','POST',{requests:[{appendDimension:{sheetId:ledgerMeta.sheetId,dimension:'COLUMNS',length:15-ledgerMeta.gridProperties.columnCount}}]});
 const batch=await finRequest('/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&ranges='+encodeURIComponent("'"+FIN_SETTINGS_SHEET+"'!A2:B17")+'&ranges='+encodeURIComponent("'"+FIN_SHEET+"'!A1:O"));
 const settings=batch.valueRanges[0],ledger=batch.valueRanges[1];
 const expectedHeaders=FIN_STORAGE_HEADERS.slice(11);
 if(JSON.stringify((ledger.values?.[0]||[]).slice(11,15))!==JSON.stringify(expectedHeaders))await finRequest(finRange('L1:O1')+'?valueInputOption=RAW','PUT',{values:[expectedHeaders]});const savedOrder=String(settings.values?.[2]?.[1]||'').split(',');finTabOrder=[...new Set(savedOrder.filter(id=>FIN_TABS.some(([key])=>key===id))),...FIN_TABS.map(([id])=>id).filter(id=>!savedOrder.includes(id))];finHiddenTabs=new Set(String(settings.values?.[3]?.[1]||'').split(',').filter(id=>FIN_TABS.some(([key])=>key===id)));finSavedOrder=[...finTabOrder];finSavedHidden=[...finHiddenTabs];if(finHiddenTabs.has(finTab))finTab=finTabOrder.find(id=>!finHiddenTabs.has(id))||'';finBankBalance=settings.values?.[0]?.[1]!==undefined&&settings.values?.[0]?.[1]!==''?num(settings.values[0][1]):null;finBankCurrent=settings.values?.[1]?.[1]!==undefined&&settings.values?.[1]?.[1]!==''?num(settings.values[1][1]):null;
 const referenceSettings=Object.fromEntries(settings.values||[]);
 finBankSyncAt=String(referenceSettings['Last successful bank sync']||'');finCurrentEditAt=String(referenceSettings['Manual current balance updated']||'');
 const hasReference=Object.prototype.hasOwnProperty.call(referenceSettings,'Available balance reference'),reference=referenceSettings['Available balance reference'];
 finAvailableRef=!hasReference?finBankBalance:reference===undefined||reference===''?null:num(reference);finAvailableRefAt=String(referenceSettings['Available balance reference updated']||'');
 // Preserve an existing reference separately from balance fields overwritten by bank sync.

 await finLoad({values:(ledger.values||[]).slice(1)});
 const connection=$('th-connection');if(connection){connection.textContent='Private workbook connected';connection.classList.add('connected');}
 // Vehicle suggestions are only needed by the editor; do not delay the dashboard.
 finFleetPromise=thFleetData().then(fleet=>{
  const vehicles=finGarageVehicles(fleet);
  finVehicleNames=finRankVehicles(vehicles,vehicles.map(()=>[]),'');
  if($('editor').open)finVehicleOptions();
  return vehicles;
 }).catch(error=>{
  console.warn('Vehicle choices could not load',error);
  return [];
 });
 finRefreshVehicles();
}
async function finLoad(data){if(!data)data=await finRequest(finRange('A2:O')+'?valueRenderOption=UNFORMATTED_VALUE');finRows=(data.values||[]).map((r,i)=>({r:r.concat(Array(13).fill('')).slice(0,13),sheetRow:i+2})).filter(x=>x.r[0]&&!['void','voided','deleted'].includes(String(x.r[9]).trim().toLowerCase()));const defaultUpdates=finRows.flatMap(x=>finMissingDefaults(x).map(([col,value])=>({item:x,col,value})));if(defaultUpdates.length){await finRequest('/values:batchUpdate','POST',{valueInputOption:'RAW',data:defaultUpdates.map(x=>({range:"'"+FIN_SHEET+"'!"+String.fromCharCode(65+x.col)+x.item.sheetRow,values:[[x.value]]}))});defaultUpdates.forEach(x=>{x.item.r[x.col]=x.value})}$('categories').innerHTML=[...new Set([...Object.keys(FIN_CATEGORY_OPTIONS),...finRows.map(x=>String(x.r[4]||'').trim()).filter(Boolean)])].sort().map(v=>'<option value="'+fe(v)+'"></option>').join('');finPopulateCategoryPicker();finCategoryOptions();finRender();finOfferClassificationReview();}
// Cash receipts stay in the transaction register but are outside bank reconciliation.
const finBankRows=()=>finRows.filter(x=>String(x.r[2]).trim().toLowerCase()!=='cash');
const finBankPending=rows=>rows.filter(x=>String(x.r[9]).trim().toLowerCase()!=='cleared');
function finVisible(){let rows=finRows;
 if(finTab==='reconciliation')rows=finBankPending(finBankRows());
 if(finFilter)rows=rows.filter(x=>x.r.join(' ').toLowerCase().includes(finFilter.toLowerCase()));return rows;
}
function finCards(rows){const income=rows.reduce((s,x)=>s+num(x.r[7]),0),expense=rows.reduce((s,x)=>s+num(x.r[8]),0),pending=rows.filter(x=>String(x.r[9]).trim().toLowerCase()!=='cleared').reduce((s,x)=>s+num(x.r[7])-num(x.r[8]),0);return '<div class="finance-cards"><div><span>Deposits</span><strong>'+fm(income)+'</strong></div><div><span>Withdrawals</span><strong>'+fm(expense)+'</strong></div><div><span>Balance</span><strong>'+fm(income-expense)+'</strong></div><div><span>Pending transactions</span><strong>'+fm(pending)+'</strong></div></div>'}
function finTable(rows){return '<div class="table-scroll"><table><thead><tr><th>Date</th><th>Payee / Description</th><th>Category</th><th>Subcategory</th><th>Vehicle</th><th>Deposits</th><th>Withdrawals</th><th>Status</th><th></th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+fe(x.r[1])+'</td><td>'+fe(x.r[2])+'</td><td>'+fe(x.r[3])+'</td><td>'+fe(x.r[4])+'</td><td>'+fe(x.r[5])+'</td><td>'+fe(x.r[6])+'</td><td>'+fm(x.r[7])+'</td><td>'+fm(x.r[8])+'</td><td><span class="status '+(x.r[9]==='Cleared'?'cleared':'pending')+'">'+fe(x.r[9]||'Pending')+'</span></td><td><button class="row-edit" data-row="'+x.sheetRow+'">Edit</button></td></tr>').join('')+'</tbody></table></div>'}
function finGroup(rows,index){const groups=new Map();for(const x of rows){const key=String(x.r[index]||'Uncategorized');const v=groups.get(key)||{in:0,out:0,count:0};v.in+=num(x.r[7]);v.out+=num(x.r[8]);v.count++;groups.set(key,v)}return '<div class="table-scroll"><table><thead><tr><th>Group</th><th>Transactions</th><th>Deposits</th><th>Withdrawals</th><th>Difference</th></tr></thead><tbody>'+[...groups].sort((a,b)=>a[0].localeCompare(b[0])).map(([k,v])=>'<tr><td>'+fe(k)+'</td><td>'+v.count+'</td><td>'+fm(v.in)+'</td><td>'+fm(v.out)+'</td><td>'+fm(v.in-v.out)+'</td></tr>').join('')+'</tbody></table></div>'}
const finSum=(rows,col)=>rows.reduce((total,x)=>total+num(x.r[col]),0);
function finDashboard(){
 const now=new Date(),period=now.toLocaleDateString('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit'}),monthLabel=now.toLocaleDateString('en-US',{timeZone:'America/New_York',month:'long',year:'numeric'});
 const bankRows=finBankRows(),thisMonth=finRows.filter(x=>String(x.r[1]).startsWith(period)),pending=finBankPending(bankRows),pendingIn=finSum(pending,7),pendingOut=finSum(pending,8),pendingNet=pendingIn-pendingOut;
 const book=finSum(bankRows,7)-finSum(bankRows,8),cleared=book-pendingNet,diff=finBankCurrent===null?null:finBankCurrent-cleared,matched=diff!==null&&Math.abs(diff)<.005,projected=finBankCurrent===null?null:finBankCurrent+pendingNet;
 const tile=(label,value,detail,tone='',breakdown='')=>{const tag=breakdown?'button':'div';return '<'+tag+(breakdown?' type="button" data-fin-breakdown="'+breakdown+'" data-fin-period="'+fe(period)+'" aria-haspopup="dialog" style="text-align:left;font:inherit;cursor:pointer;width:100%"':'')+' class="snapshot-tile '+tone+(value!==null&&value<0?' negative':'')+'"><small>'+label+'</small><strong>'+(value===null?'—':fm(value))+'</strong><span class="tile-detail">'+detail+(breakdown?' · View transactions ↗':'')+'</span></'+tag+'>'};
 const status=diff===null?'Bank balance needed':matched?'Current balance matches your records':'Bank balance needs review';
 const statusDetail=diff===null?'Open Control to review your bank balance.':matched?(pending.length?pending.length+' pending '+(pending.length===1?'transaction':'transactions')+' still to clear.':'No recorded transactions waiting to clear.'):'The bank and cleared ledger differ by '+fm(Math.abs(diff))+'.';
 const pendingList=pending.slice().sort((a,b)=>String(b.r[1]).localeCompare(String(a.r[1]))||b.sheetRow-a.sheetRow).slice(0,3);
 return '<div class="snapshot"><div class="snapshot-title"><strong>'+ (FIN_SAVINGS?'Savings':'Checking')+' Account Summary</strong><span class="live-marker">Capital One · '+fe(monthLabel)+'</span></div>'+
 '<div class="account-status '+(matched?'matched':'review')+'"><div><strong>'+status+'</strong><span>'+statusDetail+'</span></div><button type="button" data-fin-open="'+(matched?'reconciliation':'control')+'">'+(matched?'Review pending':'Open Control')+'</button></div>'+
 '<h3>ACCOUNT BALANCES</h3><div class="snapshot-grid">'+tile('CURRENT BALANCE',finBankCurrent,'Latest saved bank balance','primary')+tile('PENDING TRANSACTIONS',-pendingOut,pending.length+' pending '+(pending.length===1?'entry':'entries')+(pendingIn?' · '+fm(pendingIn)+' incoming':''),'','pending')+tile('ESTIMATED AVAILABLE BALANCE',projected,'Current balance after recorded pending transactions',!FIN_SAVINGS&&projected!==null&&projected>0?'balanced':'')+'</div>'+
 '<p class="dashboard-note">Estimated available balance = current balance minus pending withdrawals plus pending deposits. Your bank may show a different available balance if it has other holds.</p>'+
 '<h3>THIS MONTH · '+fe(monthLabel.toUpperCase())+'</h3><div class="snapshot-grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))">'+tile('DEPOSITS',finSum(thisMonth,7),'Deposits recorded this month','positive','deposits')+tile('WITHDRAWALS',-finSum(thisMonth,8),'Withdrawals recorded this month','','withdrawals')+'</div>'+
 '<div class="dashboard-review"><div class="dashboard-review-head"><h3>PENDING TRANSACTIONS'+(pending.length?' · '+pending.length:'')+'</h3><button type="button" data-fin-open="reconciliation">View reconciliation</button></div>'+
 (pendingList.length?'<ul>'+pendingList.map(x=>'<li><div><strong>'+fe(finPayee(x.r[3]))+'</strong><span>'+fe(finDate(x.r[1]))+(x.r[10]?' · '+fe(x.r[10]):'')+'</span></div><strong class="'+(num(x.r[8])?'negative':'positive')+'">'+(num(x.r[8])?fm(-num(x.r[8])):fm(num(x.r[7])))+'</strong></li>').join('')+'</ul>':'<p>No recorded pending transactions.</p>')+'</div></div>';
}

function finSummaryRows(kind,period,rows=finRows){
 return rows.filter(x=>kind==='pending'?String(x.r[9]).trim().toLowerCase()!=='cleared':String(x.r[1]).startsWith(period)&&(kind==='deposits'?num(x.r[7])!==0:kind==='withdrawals'?num(x.r[8])!==0:false)).sort((a,b)=>String(b.r[1]).localeCompare(String(a.r[1]))||b.sheetRow-a.sheetRow);
}
function finOpenSummary(kind,period){
 if(!['pending','deposits','withdrawals'].includes(kind))return;
 let dialog=$('finance-summary-dialog');
 if(!dialog){
  dialog=document.createElement('dialog');dialog.id='finance-summary-dialog';dialog.setAttribute('aria-labelledby','finance-summary-title');dialog.style.cssText='width:min(960px,calc(100vw - 32px));max-height:85vh;overflow:auto;padding:24px;border:1px solid #aebed3;border-radius:14px;background:#fff;color:#172331;font:14px/1.5 system-ui,sans-serif';
  document.body.append(dialog);
 }
 const rows=finSummaryRows(kind,period,kind==='pending'?finBankRows():finRows),deposits=finSum(rows,7),withdrawals=finSum(rows,8),title={pending:'Pending Transactions',deposits:'Deposits',withdrawals:'Withdrawals'}[kind],scope=kind==='pending'?'All transactions waiting to clear':new Date(period+'-01T12:00:00Z').toLocaleDateString('en-US',{timeZone:'America/New_York',month:'long',year:'numeric'}),total=kind==='deposits'?deposits:-withdrawals;
 dialog.innerHTML='<header style="display:flex;justify-content:space-between;gap:16px;align-items:start"><div><h2 id="finance-summary-title" style="margin:0">'+title+'</h2><p>'+fe(finAccountName())+' · '+fe(scope)+'</p></div><form method="dialog"><button type="submit" autofocus style="padding:8px 14px">Close</button></form></header><p><strong>'+fm(total)+'</strong> '+(kind==='pending'?'pending withdrawals':title.toLowerCase())+' · '+rows.length+' transaction'+(rows.length===1?'':'s')+(kind==='pending'&&deposits?' · '+fm(deposits)+' pending deposits':'')+'</p>'+
 (rows.length?'<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;text-align:left"><thead><tr><th>Date</th><th>Payee / Description</th><th>Category</th><th>Deposits</th><th>Withdrawals</th><th>Status</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+fe(finDate(x.r[1]))+'</td><td>'+fe(finPayee(x.r[3]))+'</td><td>'+fe(x.r[4])+'</td><td>'+ (num(x.r[7])?fm(num(x.r[7])):'—')+'</td><td>'+(num(x.r[8])?fm(-num(x.r[8])):'—')+'</td><td>'+fe(x.r[9]||'Pending')+'</td></tr>').join('')+'</tbody><tfoot><tr><th colspan="3">Total</th><th>'+fm(deposits)+'</th><th>'+fm(-withdrawals)+'</th><th></th></tr></tfoot></table></div>':'<p>No '+title.toLowerCase()+' in this total.</p>')+
 '<style>#finance-summary-dialog::backdrop{background:rgba(0,0,0,.6)}#finance-summary-dialog th,#finance-summary-dialog td{padding:10px 12px;border-bottom:1px solid #d9e2ed;vertical-align:top}#finance-summary-dialog th{white-space:nowrap}#finance-summary-dialog tfoot{background:#edf3fb}button[data-fin-breakdown]:hover{outline:2px solid #3574c8}button[data-fin-breakdown]:focus-visible{outline:3px solid #3574c8;outline-offset:3px}</style>';
 dialog.showModal();
}

function finAccountName(){return finRows.map(x=>String(x.r[2]||'')).find(name=>/360|capital one/i.test(name))||FIN_ACCOUNT;}
function finControl(){
 const now=new Date(),year=now.getFullYear(),period=now.toLocaleDateString('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit'}),thisMonth=finRows.filter(x=>String(x.r[1]).startsWith(period)),thisYear=finRows.filter(x=>String(x.r[1]).startsWith(String(year)));
 const bankRows=finBankRows(),balance=finSum(bankRows,7)-finSum(bankRows,8),pending=finBankPending(bankRows),pendingIn=finSum(pending,7),pendingOut=finSum(pending,8),pendingNet=pendingIn-pendingOut,cleared=balance-pendingNet,diff=finBankCurrent===null?null:finBankCurrent-cleared;
 const dateLabel=value=>value&&!Number.isNaN(Date.parse(value))?new Date(value).toLocaleString('en-US',{timeZone:'America/New_York',timeZoneName:'short'}):'Date not recorded';
 const currentManual=finCurrentEditAt&&(!finBankSyncAt||Date.parse(finCurrentEditAt)>Date.parse(finBankSyncAt));
 const source=currentManual?'Manual entry · '+dateLabel(finCurrentEditAt):finBankSyncAt?'Bank sync · '+dateLabel(finBankSyncAt):'Saved balance · source not recorded';
 const bankField=(id,value)=>finBankEditing?'<input class="control-balance-input" id="'+id+'" type="number" step="0.01" value="'+(value===null?'':Number(value).toFixed(2))+'" aria-label="'+(id==='bank-available'?'Available balance reference':'Current balance')+'"'+(id==='bank-current'?' required':'')+'>':value===null?'Not entered':fm(value);
 const box=(title,items,tone='green')=>'<section class="control-box '+tone+'"><h3>'+title+'</h3><div>'+items.map(item=>typeof item==='string'?item:'<p><span>'+fe(item[0])+'</span><strong>'+item[1]+'</strong></p>').join('')+'</div></section>';
 const pendingDetails=(label,column)=>{
  const rows=pending.filter(x=>num(x.r[column])>0).sort((a,b)=>String(b.r[1]).localeCompare(String(a.r[1]))||b.sheetRow-a.sheetRow),outgoing=column===8;
  const total=finSum(rows,column)*(outgoing?-1:1),tone=total===0?'':outgoing?'negative':'positive';
  return '<details class="control-pending"><summary><span>'+fe(label)+'</span><strong class="'+tone+'">'+fm(total)+'</strong></summary><ul>'+ (rows.length?rows.map(x=>'<li><div><b>'+fe(finPayee(x.r[3])||'Unnamed transaction')+'</b><small>'+fe(finDate(x.r[1]))+' · '+fe(x.r[9]||'Pending')+'</small>'+(x.r[10]?'<small>'+fe(x.r[10])+'</small>':'')+'</div><strong class="'+(outgoing?'negative':'positive')+'">'+fm(num(x.r[column])*(outgoing?-1:1))+'</strong><button type="button" data-row="'+Number(x.sheetRow)+'" aria-label="Edit '+fe(x.r[3]||'transaction')+'">Edit</button></li>').join(''):'<li class="control-pending-empty">'+(outgoing?'No payments waiting to clear.':'No income waiting to clear.')+'</li>')+'</ul></details>';
 };
 return '<div class="control-intro"><strong>'+fe(finAccountName())+' — Account Control</strong><span>Bank comparison and detailed totals</span></div><div class="control-action"><button id="edit-bank" type="button">'+(finBankEditing?'Save current balance':'Edit current balance')+'</button>'+(finBankEditing?'<button id="cancel-bank" type="button">Cancel</button>':'')+'</div>'+
 (finBankEditing?'<p class="control-edit-hint">Only change the current balance to correct it. The next successful bank sync replaces this value.</p>':'')+
 '<div class="control-grid">'+box('BANK BALANCE CHECK',[['Current bank balance',bankField('bank-current',finBankCurrent)],['Balance source',fe(source)],['Cleared balance in your records',fm(cleared)],['Difference',diff===null?'—':fm(diff)],['Status',diff===null?'CURRENT BALANCE NEEDED':Math.abs(diff)<.005?'BALANCES MATCH':'REVIEW NEEDED']],diff===null?'gold':Math.abs(diff)<.005?'green':'red')+
 box('YOUR ACCOUNT BALANCE',[['Account',fe(finAccountName())],['Cleared balance',fm(cleared)],pendingDetails('Income waiting to clear',7),pendingDetails('Payments waiting to clear',8),['Balance after pending activity',fm(balance)]])+
 box('CURRENT MONTH',[['Income',fm(finSum(thisMonth,7))],['Expenses',fm(finSum(thisMonth,8))],['Net this month',fm(finSum(thisMonth,7)-finSum(thisMonth,8))]])+
 box('YEAR TO DATE · '+year,[['Income',fm(finSum(thisYear,7))],['Expenses',fm(finSum(thisYear,8))],['Net position',fm(finSum(thisYear,7)-finSum(thisYear,8))]])+'</div>';
}

const finType=r=>String(r[12]||'')|| (num(r[7])>0?'Income':'Expense');
function finFilterRows(){let rows=finRows;const f=finFilters;
 for(const [key,col] of [['category',4],['subcategory',5],['account',2],['activity',6],['payee',3],['cleared',9]])if(f[key])rows=rows.filter(x=>String(x.r[col]||'')===f[key]);
 if(f.method)rows=rows.filter(x=>String(x.r[11]||'')===f.method);
 if(f.type)rows=rows.filter(x=>(x.r[12]||finType(x.r))===f.type);
 if(f.description)rows=rows.filter(x=>String(x.r[3]+' '+x.r[10]).toLowerCase().includes(f.description.toLowerCase()));
 if(f.from)rows=rows.filter(x=>String(x.r[1])>=f.from);if(f.through)rows=rows.filter(x=>String(x.r[1])<=f.through);
 if(f.min)rows=rows.filter(x=>Math.max(num(x.r[7]),num(x.r[8]))>=num(f.min));if(f.max)rows=rows.filter(x=>Math.max(num(x.r[7]),num(x.r[8]))<=num(f.max));
 if(finFilter)rows=rows.filter(x=>x.r.join(' ').toLowerCase().includes(finFilter.toLowerCase()));
 const sort=f.sort||'newest';return [...rows].sort((a,b)=>sort==='oldest'?String(a.r[1]).localeCompare(String(b.r[1])):sort==='amount-high'?Math.max(num(b.r[7]),num(b.r[8]))-Math.max(num(a.r[7]),num(a.r[8])):sort==='amount-low'?Math.max(num(a.r[7]),num(a.r[8]))-Math.max(num(b.r[7]),num(b.r[8])):sort==='payee'?String(a.r[3]).localeCompare(String(b.r[3])):String(b.r[1]).localeCompare(String(a.r[1]))||b.sheetRow-a.sheetRow);
}
function finChoice(label,key,col){const options=[...new Set(finRows.map(x=>String(x.r[col]||'').trim()).filter(Boolean))].sort();return '<label>'+label+'<select data-fin-filter="'+key+'"><option value="">All</option>'+options.map(v=>'<option value="'+fe(v)+'" '+(finFilters[key]===v?'selected':'')+'>'+fe(v)+'</option>').join('')+'</select></label>'}
function finInput(label,key,type='text',placeholder=''){return '<label>'+label+'<input data-fin-filter="'+key+'" type="'+type+'" value="'+fe(finFilters[key]||'')+'" placeholder="'+fe(placeholder)+'"></label>'}
function finTransactions(){const rows=finFilterRows();return '<div class="transaction-workspace"><p class="transaction-count">'+finRows.length+' rows loaded from your personal workbook — '+(finEditMode?'edit':'view')+' mode.</p><div class="transaction-toolbar"><label class="transaction-search">⌕ <input id="finance-search" value="'+fe(finFilter)+'" placeholder="Search by payee, amount, category, method, or date"></label><button data-fin-action="export">⇩ Export Data</button><button data-fin-action="details">'+(finFilters.details?'Hide':'Show')+' month, year & notes</button><button data-fin-action="add">+ New Transaction</button><button data-fin-action="editmode">'+(finEditMode?'Done Editing':'✎ Edit Data')+'</button></div><details class="transaction-filters"><summary>Sort & filter transactions</summary><div class="filter-grid">'+finChoice('Category','category',4)+finChoice('Subcategory','subcategory',5)+finChoice('Vehicle','activity',6)+finChoice('Payee/Payer','payee',3)+'<label>Type<select data-fin-filter="type"><option value="">All</option><option value="Income" '+(finFilters.type==='Income'?'selected':'')+'>Income</option><option value="Expense" '+(finFilters.type==='Expense'?'selected':'')+'>Expense</option><option value="Adjustment" '+(finFilters.type==='Adjustment'?'selected':'')+'>Adjustment</option></select></label>'+finChoice('Cleared','cleared',9)+finChoice('Transaction method','method',11)+finInput('Description contains','description','text','Any description')+finInput('Date from','from','date')+finInput('Date through','through','date')+finInput('Amount at least','min','number','Any amount')+finInput('Amount at most','max','number','Any amount')+'<label>Sort by<select data-fin-filter="sort"><option value="newest" '+(!finFilters.sort||finFilters.sort==='newest'?'selected':'')+'>Newest entry</option><option value="oldest" '+(finFilters.sort==='oldest'?'selected':'')+'>Oldest entry</option><option value="amount-high" '+(finFilters.sort==='amount-high'?'selected':'')+'>Highest amount</option><option value="amount-low" '+(finFilters.sort==='amount-low'?'selected':'')+'>Lowest amount</option><option value="payee" '+(finFilters.sort==='payee'?'selected':'')+'>Payee A–Z</option></select></label></div><p>Filters work together with search and stay until you clear them.</p><button data-fin-action="clear">Clear filters</button></details><p class="transaction-count">'+rows.length+' of '+finRows.length+' transactions shown</p>'+(finEditMode?'<div class="bulk-actions"><span>'+finSelected.size+' selected</span><button data-fin-action="clear-selected">Mark cleared</button><button data-fin-action="pending-selected">Mark pending</button></div>':'')+'<div class="table-scroll transaction-table"><table><thead><tr>'+(finEditMode?'<th><input id="fin-select-all" type="checkbox" aria-label="Select all visible transactions"></th>':'')+'<th>#</th><th>Date</th><th>Payee / Description</th><th>Category</th><th>Subcategory</th><th class="vehicle-column">Vehicle</th><th>Amount</th><th>Type</th><th>Transaction method</th><th>Cleared</th>'+(finFilters.details?'<th>Notes</th>':'')+'<th>Action</th></tr></thead><tbody>'+rows.map(x=>'<tr class="'+(String(x.r[9]).trim().toLowerCase()!=='cleared'?'pending-transaction ':'')+(finSelected.has(x.sheetRow)?'selected':'')+'">'+(finEditMode?'<td><input type="checkbox" data-fin-select="'+x.sheetRow+'" '+(finSelected.has(x.sheetRow)?'checked':'')+'></td>':'')+'<td>'+x.sheetRow+'</td><td>'+fe(finDate(x.r[1]))+'</td><td>'+fe(finPayee(x.r[3]))+'</td><td>'+fe(x.r[4])+'</td><td>'+fe(x.r[5])+'</td><td class="vehicle-column">'+fe(x.r[6])+'</td><td class="transaction-amount '+(num(x.r[8])?'negative':'positive')+'">'+(num(x.r[8])?'-':'')+fm(num(x.r[7])||num(x.r[8]))+'</td><td>'+fe(finType(x.r))+'</td><td>'+(finEditMode?'<select class="method-select" data-method-row="'+x.sheetRow+'" aria-label="Method for row '+x.sheetRow+'"><option value="">Choose method</option>'+FIN_METHODS.map(method=>'<option value="'+method+'" '+(x.r[11]===method?'selected':'')+'>'+method+'</option>').join('')+'</select>':fe(x.r[11]))+'</td><td>'+fe(x.r[9]||'Pending')+'</td>'+(finFilters.details?'<td>'+fe(x.r[10])+'</td>':'')+'<td><button class="row-edit" data-row="'+x.sheetRow+'">Edit</button></td></tr>').join('')+'</tbody></table></div></div>'}
function finReconciliation(){const pending=finBankPending(finBankRows()),rows=pending.filter(x=>!finFilter||x.r.join(' ').toLowerCase().includes(finFilter.toLowerCase())).sort((a,b)=>String(b.r[1]).localeCompare(String(a.r[1])));return '<div class="reconcile-workspace"><p class="transaction-count">'+pending.length+' uncleared transaction'+(pending.length===1?'':'s')+' to review.</p><label class="reconcile-search">⌕ <input id="finance-search" value="'+fe(finFilter)+'" placeholder="Search uncleared transactions"></label>'+(pending.length?'<div class="table-scroll reconcile-table"><table><thead><tr><th>Date</th><th>Description</th><th>Account</th><th>Category</th><th>Payee / Payer</th><th>Amount</th><th>Bank status / clear</th><th>Action</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+fe(x.r[1])+'</td><td>'+fe(x.r[3])+(x.r[10]?' <small>'+fe(x.r[10])+'</small>':'')+'</td><td>'+fe(x.r[2])+'</td><td>'+fe(x.r[4])+'</td><td>'+fe(x.r[3])+'</td><td class="reconcile-amount">'+(num(x.r[8])?'-'+fm(x.r[8]):'+'+fm(x.r[7]))+'</td><td><label class="clear-check"><input type="checkbox" data-clear-row="'+x.sheetRow+'"> Mark cleared</label></td><td><button class="row-edit" data-row="'+x.sheetRow+'">Edit</button></td></tr>').join('')+'</tbody></table></div>':'<div class="empty-finance"><h3>All caught up</h3><p>No personal transactions are waiting to be cleared.</p></div>')+'</div>'}
function finRender(){const tabs=$('finance-tabs');const refresh=tabs.querySelector('#finance-refresh');tabs.innerHTML=finTabOrder.filter(id=>!finHiddenTabs.has(id)).map(id=>[id,FIN_TABS.find(x=>x[0]===id)[1]]).map(([id,label])=>'<button type="button" data-tab="'+id+'" class="'+(id===finTab?'active':'')+'">'+label+(id==='reconciliation'?' ('+finBankPending(finBankRows()).length+')':'')+'</button>').join('');
 if(refresh){
  const budget=tabs.querySelector('[data-tab="lineitem"]');
  if(budget){
   const actions=document.createElement('span');
   actions.className='checking-budget-actions';
   budget.before(actions);
   actions.append(budget,refresh);
  }else tabs.append(refresh);
 }
 if(!finTab){$('finance-content').innerHTML='<div class="empty-finance">All Finance tabs are hidden. Open Admin to show a tab.</div>';return}const rows=finVisible(),title=FIN_TABS.find(x=>x[0]===finTab)[1];let grouping={lineitem:4,baseline:4}[finTab];let content='<section class="finance-panel"><div class="panel-head"><h2>'+title+'</h2>'+(finTab==='dashboard'||finTab==='control'||finTab==='transactions2026'?'':'<label>Search <input id="finance-search" value="'+fe(finFilter)+'" placeholder="Search these records"></label>')+'</div>';
 if(finTab==='dashboard')content+=finDashboard();
 else if(finTab==='control')content+=finControl();
 else if(finTab==='transactions2026')content+=finTransactions();
 else if(finTab==='reconciliation')content+=finReconciliation();
 else{content+=finCards(rows);if(!finRows.length)content+='<div class="empty-finance"><h3>Starting fresh at $0.00</h3><p>Add your first personal transaction.</p><button type="button" id="first-add">Add first transaction</button></div>';else if(!rows.length)content+='<p class="empty-finance">No records in this section yet.</p>';else content+=grouping!==undefined?finGroup(rows,grouping):finTable(rows)}
 $('finance-content').innerHTML=content+'</section>';const search=$('finance-search');search?.addEventListener('input',e=>{finFilter=e.target.value;const at=e.target.selectionStart;finRender();$('finance-search').focus();$('finance-search').setSelectionRange(at,at)});$('first-add')?.addEventListener('click',()=>finOpen());}
function finEditorStatus(message,error=false){const el=$('editor-status');el.textContent=message;el.classList.toggle('error',error)}
function finOpen(sheetRow){finEditorStatus('');finEdit=sheetRow||-1;finAutoFields={};const form=$('transaction-form');form.reset();form.elements.account.value=finAccountName();const item=finRows.find(x=>x.sheetRow===sheetRow);const fields=['date','account','payee','category','subcategory','activity'];if(item){fields.forEach((f,i)=>form.elements[f].value=item.r[i+1]??'');form.elements.payee.value=finPayee(item.r[3]);form.elements.amount.value=num(item.r[8])?-num(item.r[8]):num(item.r[7]);form.elements.type.value=finType(item.r);form.elements.cleared.value=item.r[9]||'Pending';form.elements.notes.value=item.r[10]||'';form.elements.method.value=item.r[11]||finInferMethod(item.r[3])||''}else{form.elements.date.value=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);form.elements.cleared.value='Pending'}finCategoryOptions();finVehicleOptions();$('editor-title').textContent=item?'Edit transaction':'Add transaction';$('editor').showModal();finRefreshVehicles()}
function finAdminRender(){ $('finance-order').innerHTML=finTabOrder.map((id,i)=>'<li><span>'+fe(FIN_TABS.find(x=>x[0]===id)[1])+'</span><div class="finance-order-actions"><label class="tab-visibility"><input type="checkbox" data-visible="'+id+'" '+(finHiddenTabs.has(id)?'':'checked')+'> Show</label><button type="button" data-move="'+id+':up" '+(i===0?'disabled':'')+' aria-label="Move '+fe(id)+' up">↑</button><button type="button" data-move="'+id+':down" '+(i===finTabOrder.length-1?'disabled':'')+' aria-label="Move '+fe(id)+' down">↓</button></div></li>').join('') }
$('finance-admin').addEventListener('click',()=>{finAdminRender();$('finance-admin-dialog').showModal()});
$('finance-admin-close').addEventListener('click',()=>{finTabOrder=[...finSavedOrder];finHiddenTabs=new Set(finSavedHidden);$('finance-admin-dialog').close()});
$('finance-order').addEventListener('click',e=>{const move=e.target.closest('[data-move]')?.dataset.move;if(!move)return;const [id,direction]=move.split(':');const i=finTabOrder.indexOf(id),j=i+(direction==='up'?-1:1);if(j<0||j>=finTabOrder.length)return;[finTabOrder[i],finTabOrder[j]]=[finTabOrder[j],finTabOrder[i]];finAdminRender()});
$('finance-order').addEventListener('change',e=>{const box=e.target.closest('[data-visible]');if(!box)return;box.checked?finHiddenTabs.delete(box.dataset.visible):finHiddenTabs.add(box.dataset.visible)});
$('finance-admin-save').addEventListener('click',async e=>{e.target.disabled=true;try{await finRequest(finSettings('A4:B5')+'?valueInputOption=RAW','PUT',{values:[['Finance tab order',finTabOrder.join(',')],['Hidden finance tabs',[...finHiddenTabs].join(',')]]});finSavedOrder=[...finTabOrder];finSavedHidden=[...finHiddenTabs];if(finHiddenTabs.has(finTab))finTab=finTabOrder.find(id=>!finHiddenTabs.has(id))||'';$('finance-admin-dialog').close();finRender();finStatus('Finance tab order and visibility saved.')}catch(err){finStatus(err.message,true)}finally{e.target.disabled=false}});
$('finance-tabs').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b){finTab=b.dataset.tab;finFilter='';finRender()}});
$('finance-content').addEventListener('click',async e=>{const summary=e.target.closest('[data-fin-breakdown]');if(summary){finOpenSummary(summary.dataset.finBreakdown,summary.dataset.finPeriod);return}const nav=e.target.closest('[data-fin-open]');if(nav){finTab=nav.dataset.finOpen;finFilter='';finRender();return}const action=e.target.closest('[data-fin-action]')?.dataset.finAction;if(action){if(action==='clear'){finFilters={};finFilter='';finSelected.clear();void thSaved.writePreference(FIN_FILTER_KEY,null);finRender()}if(action==='details'){finFilters.details=!finFilters.details;void thSaved.writePreference(FIN_FILTER_KEY,JSON.stringify(finFilters));finRender()}if(action==='editmode'){finEditMode=!finEditMode;finSelected.clear();finRender()}if(action==='add')finOpen();if(action==='clear-selected'||action==='pending-selected'){if(!finSelected.size){finStatus('Select transactions first.',true);return}try{const status=action==='clear-selected'?'Cleared':'Pending';await finRequest('/values:batchUpdate','POST',{valueInputOption:'RAW',data:[...finSelected].map(row=>({range:"'"+FIN_SHEET+"'!J"+row,values:[[status]]}))});finSelected.clear();await finLoad();finStatus('Selected transactions updated.')}catch(err){finStatus(err.message,true)}return}if(action==='export')$('export').click();return}const b=e.target.closest('[data-row]');if(b)finOpen(Number(b.dataset.row));if(e.target.closest('#cancel-bank')){finBankEditing=false;finRender();return}if(e.target.closest('#edit-bank')){if(!finBankEditing){finBankEditing=true;finRender();$('bank-current').focus();return}

 const currentText=$('bank-current').value,current=Number(currentText);
 if(currentText===''||!Number.isFinite(current)){finStatus('Enter a valid current balance.',true);return}
 const button=e.target.closest('#edit-bank');button.disabled=true;finStatus('Saving current balance…');try{if(current!==finBankCurrent){const now=new Date().toISOString();await finRequest('/values:batchUpdate','POST',{valueInputOption:'RAW',data:[{range:"'"+FIN_SETTINGS_SHEET+"'!A3:B3",values:[['Bank current balance',current]]},{range:"'"+FIN_SETTINGS_SHEET+"'!A17:B17",values:[['Manual current balance updated',now]]}]});finCurrentEditAt=now;}finBankCurrent=current;finBankEditing=false;finRender();finStatus('Current balance saved.');}catch(err){button.disabled=false;finStatus(err.message,true)}}});

$('finance-content').addEventListener('change',async e=>{const method=e.target.closest('[data-method-row]');if(method){const row=finRows.find(x=>x.sheetRow===Number(method.dataset.methodRow));if(!row)return;method.disabled=true;try{await finRequest(finRange('L'+row.sheetRow)+'?valueInputOption=RAW','PUT',{values:[[method.value]]});row.r[11]=method.value;finStatus('Transaction method saved.')}catch(err){method.value=row.r[11];finStatus(err.message,true)}finally{method.disabled=false}return}const clear=e.target.closest('[data-clear-row]');if(clear){clear.disabled=true;finStatus('Clearing transaction…');try{await finRequest(finRange('J'+clear.dataset.clearRow)+'?valueInputOption=RAW','PUT',{values:[['Cleared']]});await finLoad();finStatus('Transaction cleared.')}catch(err){clear.checked=false;clear.disabled=false;finStatus(err.message,true)}return}const field=e.target.closest('[data-fin-filter]');if(field){finFilters[field.dataset.finFilter]=field.value;void thSaved.writePreference(FIN_FILTER_KEY,JSON.stringify(finFilters));finRender();return}const pick=e.target.closest('[data-fin-select]');if(pick){const n=Number(pick.dataset.finSelect);pick.checked?finSelected.add(n):finSelected.delete(n);pick.closest('tr').classList.toggle('selected',pick.checked)}if(e.target.id==='fin-select-all'){document.querySelectorAll('[data-fin-select]').forEach(box=>{box.checked=e.target.checked;const n=Number(box.dataset.finSelect);e.target.checked?finSelected.add(n):finSelected.delete(n);box.closest('tr').classList.toggle('selected',e.target.checked)})}});
$('finance-content').addEventListener('input',e=>{const field=e.target.closest('[data-fin-filter]:not(select)');if(!field)return;finFilters[field.dataset.finFilter]=field.value});

$('categories').innerHTML=[...new Set([...Object.keys(FIN_CATEGORY_OPTIONS),...finRows.map(x=>String(x.r[4]||'').trim()).filter(Boolean)])].sort().map(v=>'<option value="'+fe(v)+'"></option>').join('');finPopulateCategoryPicker();$('transaction-form').elements.category.addEventListener('input',finCategoryOptions);$('transaction-form').elements.subcategory.addEventListener('input',()=>{$('subcategory-picker').value=$('transaction-form').elements.subcategory.value.trim()});$('category-picker').addEventListener('change',e=>{$('transaction-form').elements.category.value=e.target.value;$('transaction-form').elements.subcategory.value='';finCategoryOptions()});$('subcategory-picker').addEventListener('change',e=>{$('transaction-form').elements.subcategory.value=e.target.value});
$('transaction-form').elements.payee.addEventListener('input',finApplyMerchantDefaults);
$('transaction-form').elements.payee.addEventListener('change',finApplyMerchantDefaults);
$('add-category').addEventListener('click',()=>{const input=$('transaction-form').elements.category;input.focus();input.select()});$('add-subcategory').addEventListener('click',()=>{const input=$('transaction-form').elements.subcategory;input.focus();input.select()});
$('vehicle-picker').addEventListener('change',e=>{$('transaction-form').elements.activity.value=e.target.value});$('transaction-form').elements.activity.addEventListener('input',e=>{$('vehicle-picker').value=e.target.value});
$('add').addEventListener('click',()=>finOpen());$('cancel').addEventListener('click',()=>$('editor').close());
$('transaction-form').addEventListener('submit',async e=>{e.preventDefault();const f=e.target;
 if(!FIN_SAVINGS&&finNeedsClassification(f.elements.category.value,f.elements.subcategory.value)){
  finEditorStatus('Choose a category and subcategory before saving.',true);
  f.elements.category.focus();
  return;
 }
 const amount=Number(f.elements.amount.value),type=f.elements.type.value;if(!f.elements.amount.value||!Number.isFinite(amount)||amount===0||(type==='Income'&&amount<0)){finEditorStatus('Enter an amount. Income must be positive; adjustments can use either sign.',true);return}const income=type==='Income'||(type==='Adjustment'&&amount>0)?Math.abs(amount):0,expense=type==='Expense'||(type==='Adjustment'&&amount<0)?Math.abs(amount):0;const existing=finRows.find(x=>x.sheetRow===finEdit);const row=[existing?.r[0]||crypto.randomUUID(),...['date','account','payee','category','subcategory','activity'].map(k=>f.elements[k].value.trim()),income||'',expense||'',f.elements.cleared.value,f.elements.notes.value.trim(),f.elements.method.value||finInferMethod(f.elements.payee.value),type];const button=f.querySelector('[type=submit]');button.disabled=true;finEditorStatus('Saving…');try{if(existing)await finRequest(finRange('A'+finEdit+':M'+finEdit)+'?valueInputOption=RAW','PUT',{values:[row]});else {const meta=await finRequest('?fields=sheets.properties(title,sheetId)');const sheet=meta.sheets.find(s=>s.properties.title===FIN_SHEET);if(!sheet)throw new Error('Transaction sheet not found.');await finRequest(':batchUpdate','POST',{requests:[{appendCells:{sheetId:sheet.properties.sheetId,rows:[{values:row.map(value=>({userEnteredValue:typeof value==='number'?{numberValue:value}:{stringValue:String(value)}}))}],fields:'userEnteredValue'}}]});}$('editor').close();await finLoad();finTab='transactions2026';finFilter='';finFilters={};finSelected.clear();void thSaved.writePreference(FIN_FILTER_KEY,null);finRender();finStatus('Transaction saved.')}catch(err){finEditorStatus(err.message,true)}finally{button.disabled=false}});
$('export').addEventListener('click',()=>{const rows=[FIN_STORAGE_HEADERS.slice(0,13),...finVisible().map(x=>x.r)];const csv=rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download='TisZod-Finance-'+finTab+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
window.thStart=finInit;
