/* Mobile navigation for standalone top-level TisZod pages only. */
(() => {
  if (window.top !== window.self) return;
  function mount() {
    if (document.querySelector('.tz-phone-dock,.tz-standalone-dock')) return;
    const nav=document.createElement('nav');
    nav.className='tz-standalone-dock';
    nav.setAttribute('aria-label','TisZod quick navigation');
    const page=location.pathname.split('/').pop()||'index.html';
    const group=/fuel|fleet|insurance/.test(page)?'Garage':/tracker/.test(page)?'Tasks':page==='home-preview.html'?'Home':'';
    const links=[['Home','index.html','⌂'],['Finance','finance.html','$'],['Garage','garage.html','▰'],['Health','medical.html','♡'],['Records','personal-records.html','▣'],['Tasks','plan-tracker.html','✓']];
    for(const [label,url,icon] of links){
      const a=document.createElement('a');a.href=url;
      if(label===group)a.setAttribute('aria-current','page');
      const graphic=document.createElement('span');graphic.className='tz-standalone-icon';graphic.setAttribute('aria-hidden','true');graphic.textContent=icon;
      const name=document.createElement('span');name.textContent=label;
      a.append(graphic,name);nav.append(a);
    }
    document.body.classList.add('tz-standalone-top');document.body.append(nav);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
