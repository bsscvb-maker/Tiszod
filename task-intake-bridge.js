'use strict';
{
 const book='1sZgS4EeY-pj_A-OVuAjShuKcOG5MMyCzQm1MmrlfLko';
 const tab="'TisZod Task Intake'!";
 async function request(path,options={}) {
  if (!thToken) throw Error('Sign in to reconnect task intake.');
  const response=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+book+path,{
   ...options,headers:{Authorization:'Bearer '+thToken,'Content-Type':'application/json'}
  });
  const result=await response.json();
  if(!response.ok) throw Error(result.error?.message||'Task intake is unavailable.');
  return result;
 }
 async function read() {
  return (await request('/values/'+encodeURIComponent(tab+'A2:P'))).values||[];
 }
 const imageDataPattern = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
 let previewRead;
 function readPreviewRows() {
  if (!previewRead) {
   const range = encodeURIComponent("'Email Previews'!A2:B");
   previewRead = request('/values/' + range)
    .then(result => result.values || [])
    .finally(() => { previewRead = undefined; });
  }
  return previewRead;
 }
 window.taskIntake={
  read,
  ready: thAuthorized,
  async preview(id) {
   if(!id)return null;
   const rows=await readPreviewRows();
   const row=rows.find(row=>row[0]===id);
   if(!row?.[1])return null;
   try{return JSON.parse(row[1]);}catch{throw Error('This saved email preview could not be read.');}
  },
  async screenshot(id) {
   const rows = await readPreviewRows();
   const key = id + ':screenshot';
   let found = false;
   for (let start = rows.length - 1; start >= 0; start--) {
    if (rows[start][0] !== key) continue;
    found = true;
    const count = Number(rows[start][1]);
    if (!Number.isInteger(count) || count < 1 || count > 26) continue;
    const chunks = rows.slice(start + 1, start + count + 1);
    if (chunks.length !== count || chunks.some((row, index) => row[0] !== key + ':' + index || !row[1])) continue;
    const data = chunks.map(row => row[1]).join('');
    if (imageDataPattern.test(data)) return data;
   }
   if (found) throw Error('The screenshot saved for this task is incomplete.');
   return '';
  },
  async saveScreenshot(id, data) {
   if (!imageDataPattern.test(data) || data.length > 1040000) {
    throw Error('Use a JPEG, PNG, or WebP screenshot smaller than 750 KB.');
   }
   const key = id + ':screenshot';
   const chunks = data.match(/.{1,40000}/g);
   const values = [[key, String(chunks.length)], ...chunks.map((chunk, index) => [key + ':' + index, chunk])];
   await request('/values/' + encodeURIComponent("'Email Previews'!A:B") + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', {
    method:'POST', body:JSON.stringify({values})
   });
  },
  async update(id,{status,due,priority,category,reviewChoice,company,title,notes,description}) {
   if(status!==undefined&&!['Needs review','Open','Done','Dismissed'].includes(status))throw Error('Choose a valid status.');
   if(due!==undefined&&due!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(due))throw Error('Choose a valid date.');
   if(priority!==undefined&&!['High','Medium','Low'].includes(priority))throw Error('Choose a priority.');
   if(category!==undefined&&(typeof category!=='string'||category.length>200))throw Error('Choose a valid category.');
   if(title!==undefined&&(typeof title!=='string'||!title.trim()))throw Error('Enter a task title.');
   const rows=await read(),index=rows.findIndex(row=>row[0]===id);
   if(index<0)throw Error('Task is no longer available. Refresh and try again.');
   const row=index+2,data=[];
   if(description!==undefined)data.push({range:tab+'P'+row,values:[[description]]});
   if(notes!==undefined)data.push({range:tab+'O'+row,values:[[notes]]});
   if(title!==undefined)data.push({range:tab+'C'+row,values:[[title.trim()]]});
   if(status!==undefined)data.push({range:tab+'G'+row,values:[[status]]});
   if(reviewChoice!==undefined)data.push({range:tab+'M'+row,values:[[reviewChoice]]});
   if(company!==undefined)data.push({range:tab+'N'+row,values:[[company]]});
   if(due!==undefined)data.push({range:tab+'E'+row,values:[[due]]});
   if(priority!==undefined)data.push({range:tab+'I'+row,values:[[priority]]});
   if(category!==undefined)data.push({range:tab+'L'+row,values:[[category]]});
   await request('/values:batchUpdate',{method:'POST',body:JSON.stringify({valueInputOption:'RAW',data})});
  }
 };
 if (thAuthorized()) window.dispatchEvent(new Event('tiszod-task-intake-ready'));
}
