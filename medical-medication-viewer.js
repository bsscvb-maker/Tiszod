/* Decorative medication viewer; no photo payloads or patient data are embedded. */
(()=>{
'use strict';
const make=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined&&text!==null)node.textContent=text;return node;};
const action=(text,handler)=>{const node=make('button',text);node.type='button';node.onclick=handler;return node;};
  // Illustrative 3D models only: the saved photograph remains available unchanged.
  let medicationThree;
  function openMedicationPhoto(name,source,alt,trigger) {
    const dialog=make('dialog');dialog.className='medical-photo-viewer medical-spin-viewer';
    const title=make('h2',name);title.id='medical-photo-viewer-title';
    dialog.setAttribute('aria-labelledby',title.id);
    const stage=make('div');stage.className='medical-photo-stage medical-spin-stage';
    const photo=make('img');photo.src=source;photo.alt=alt;stage.append(photo);
    const tools=make('div');tools.className='medical-photo-tools';
    const status=make('p','Loading interactive 3D model…');status.className='medical-spin-status';status.setAttribute('role','status');
    let engine=null,closed=false,mode='model',turn=0;
    const left=action('↶ Left',()=>engine&&mode==='model'?engine.rotate(-Math.PI/4,0):rotatePhoto(-90));
    const right=action('↷ Right',()=>engine&&mode==='model'?engine.rotate(Math.PI/4,0):rotatePhoto(90));
    const zoomIn=action('Zoom +',()=>engine?.zoom(-.4));
    const zoomOut=action('Zoom −',()=>engine?.zoom(.4));
    const spin=action('Auto spin',()=>{if(!engine)return;const on=engine.toggleSpin();spin.textContent=on?'Pause spin':'Auto spin';spin.setAttribute('aria-pressed',String(on));});
    spin.setAttribute('aria-pressed','false');
    const reset=action('Reset',()=>{engine?.reset();turn=0;photo.style.transform='rotate(0deg)';spin.textContent='Auto spin';spin.setAttribute('aria-pressed','false');});
    const toggle=action('Original photo',()=>{if(!engine)return;setMode(mode==='model'?'photo':'model');});
    const close=action('Close',()=>dialog.close());
    const note=make('p','Decorative 3D illustration — not for identifying, verifying, or dosing medication. Original photo is unchanged.');
    note.className='medical-photo-note';
    function rotatePhoto(degrees){turn+=degrees;photo.style.transform='rotate('+turn+'deg)';}
    function setMode(next){
      mode=next;photo.hidden=next==='model'&&!!engine;
      if(engine){engine.canvas.hidden=next!=='model';if(next!=='model'){engine.stopSpin();spin.textContent='Auto spin';spin.setAttribute('aria-pressed','false');}else engine.resize();}
      for(const button of [zoomIn,zoomOut,spin])button.disabled=!engine||next!=='model';
      toggle.disabled=!engine;toggle.textContent=next==='model'?'Original photo':'3D model';
      status.textContent=next==='model'?'Drag to rotate in any direction · scroll or pinch to zoom':'Original saved photo';
    }
    for(const button of [zoomIn,zoomOut,spin,toggle])button.disabled=true;
    tools.append(left,right,zoomIn,zoomOut,spin,reset,toggle,close);
    dialog.append(title,stage,status,tools);
    if(typeof trigger.medicalStockForm==='function')dialog.append(trigger.medicalStockForm(dialog,close));
    dialog.append(note);
    dialog.addEventListener('close',()=>{closed=true;engine?.dispose();dialog.remove();if(trigger?.isConnected)trigger.focus();else [...document.querySelectorAll('#medical-current-medications .medical-regimen-photo')].find(button=>button.dataset.medicationName===name)?.focus();},{once:true});
    document.body.append(dialog);dialog.showModal();
    (medicationThree??=import('https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.module.js').catch(error=>{medicationThree=null;throw error;})).then(THREE=>{
      if(closed)return;
      engine=createMedicationSpin(THREE,stage,name,photo);
      setMode('model');
    }).catch(()=>{if(closed)return;engine?.dispose();engine=null;setMode('photo');status.textContent='3D unavailable on this device; the original photo is still available.';});
  }

  // Watertight convex tablet mesh: indexed rings and explicit end caps.
  function tabletMeshData(oval,segments=96){
    const positions=[],indices=[];
    const radiusX=oval?.96:.75,radiusY=oval?.45:.75,exponent=oval?2/3:1;
    const rings=[[-.19,.69],[-.182,.80],[-.155,.91],[-.105,.98],[-.045,1],[.045,1],[.105,.98],[.155,.91],[.182,.80],[.19,.69]];
    positions.push(0,0,-.19);
    for(const [z,r] of rings)for(let i=0;i<segments;i++){
      const t=i*Math.PI*2/segments,c=Math.cos(t),s=Math.sin(t);
      positions.push(radiusX*r*Math.sign(c)*Math.pow(Math.abs(c),exponent),radiusY*r*Math.sign(s)*Math.pow(Math.abs(s),exponent),z);
    }
    const top=positions.length/3;positions.push(0,0,.19);
    for(let i=0;i<segments;i++){
      const n=(i+1)%segments;indices.push(0,1+n,1+i);
      for(let k=0;k<rings.length-1;k++){
        const j=1+k*segments,p=1+(k+1)*segments;indices.push(j+i,j+n,p+n,j+i,p+n,p+i);
      }
      const j=1+(rings.length-1)*segments;indices.push(top,j+i,j+n);
    }
    return {positions,indices};
  }

  function createMedicationSpin(T,stage,name,photo){
    const group=new T.Group(),scene=new T.Scene();
    scene.add(group);
    const camera=new T.PerspectiveCamera(35,1,.1,100);camera.position.set(0,0,5.5);
    const renderer=new T.WebGLRenderer({alpha:true,antialias:true});renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
    renderer.outputColorSpace=T.SRGBColorSpace;renderer.setClearColor(0x092b38,0);
    const canvas=renderer.domElement;canvas.className='medical-spin-canvas';canvas.tabIndex=0;
    canvas.setAttribute('aria-label','Interactive illustrative medication model. Use arrow keys to rotate, plus or minus to zoom.');
    stage.append(canvas);
    scene.add(new T.HemisphereLight(0xe6f7ff,0x60717f,2.1));
    const light=new T.DirectionalLight(0xffffff,3.1);light.position.set(-3,5,5);scene.add(light);
    const rim=new T.DirectionalLight(0x82d4ff,1.7);rim.position.set(3,1,-4);scene.add(rim);
    const mat=(color,roughness=.48,metalness=0)=>new T.MeshStandardMaterial({color,roughness,metalness});
    function mesh(geometry,material,x=0,y=0,z=0){const object=new T.Mesh(geometry,material);object.position.set(x,y,z);group.add(object);return object;}
    function texture(draw,w=512,h=512){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t;}
    function textPlane(draw,w,h,z,back=false){
      const map=texture(draw),m=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
      const o=mesh(new T.PlaneGeometry(w,h),m,0,0,z);if(back)o.rotation.y=Math.PI;
    }
    const isPeach=/citalopram/i.test(name),isVial=/tirzepatide|zepbound/i.test(name);
    let labelMap=null,updateVialLabel=null;
    if(isVial){
      // Proportions and cap colors follow the existing saved vial photo.
      const glass=mat(0x66300f,.24,.08);
      const profile=[[0,-1.32],[.47,-1.32],[.55,-1.29],[.58,-1.23],[.58,.23],[.57,.31],[.52,.39],[.38,.49],[.35,.56],[.35,.86],[0,.86]];
      mesh(new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),96),glass);
      const silver=mat(0xd7d9da,.32,.56),blue=mat(0x0784df,.25,.04);
      mesh(new T.LatheGeometry([[0,.82],[.43,.82],[.48,.85],[.49,.89],[.49,1.13],[.47,1.16],[0,1.16]].map(([r,y])=>new T.Vector2(r,y)),96),silver);
      mesh(new T.LatheGeometry([[0,1.12],[.46,1.12],[.50,1.14],[.51,1.18],[.51,1.30],[.48,1.34],[.43,1.35],[0,1.35]].map(([r,y])=>new T.Vector2(r,y)),96),blue);
      // Wrap the visible label straight from the original photo; the unphotographed back is plain.
      labelMap=texture((ctx,w,h)=>{ctx.fillStyle='#e6e2dc';ctx.fillRect(0,0,w,h);ctx.fillStyle='#ad3434';ctx.fillRect(0,h*.90,w,h*.10);},1024,512);
      const wrap=mesh(new T.CylinderGeometry(.584,.584,1.32,96,1,true),new T.MeshStandardMaterial({map:labelMap,roughness:.72,side:T.DoubleSide}),0,-.38);
      wrap.rotation.y=Math.PI;
      updateVialLabel=()=>{
        if(disposed||!photo.naturalWidth||!photo.naturalHeight)return;
        const ctx=labelMap.image.getContext('2d'),w=labelMap.image.width,h=labelMap.image.height;
        const sx=photo.naturalWidth/280,sy=photo.naturalHeight/420;
        // The visible label in the existing 280×420 vial photograph occupies x=65..215, y=168..350.
        // Inverse cylindrical projection makes the front match the saved photo.
        const left=Math.floor(w*.25),right=Math.ceil(w*.75),span=right-left;
        for(let i=left;i<right;i++){
          const theta=((i-left+.5)/span-.5)*Math.PI;
          const px=(140+73*Math.sin(theta))*sx;
          ctx.drawImage(photo,px,168*sy,Math.max(.65,sx),182*sy,i,0,1,h);
        }
        labelMap.needsUpdate=true;draw();
      };
    }else{
      const data=tabletMeshData(isPeach);
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',new T.Float32BufferAttribute(data.positions,3));geo.setIndex(data.indices);geo.computeVertexNormals();
      mesh(geo,mat(isPeach?0xe8a58b:0xe9e2c3,.66));
      const lettering=(ctx,w,h,lines,score=false)=>{
        ctx.clearRect(0,0,w,h);ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 145px Arial';
        if(score){ctx.strokeStyle='#996550';ctx.lineWidth=8;ctx.beginPath();ctx.moveTo(w/2,h*.08);ctx.lineTo(w/2,h*.92);ctx.stroke();}
        for(const [txt,x,y] of lines){ctx.fillStyle=isPeach?'#f3b79f':'#4f4b3a';ctx.fillText(txt,x*w+2,y*h+2);ctx.fillStyle=isPeach?'#9e6550':'#494736';ctx.fillText(txt,x*w,y*h);}
      };
      if(isPeach){textPlane((ctx,w,h)=>lettering(ctx,w,h,[['0',.28,.5],['6',.72,.5]],true),1.58,.58,.197);textPlane((ctx,w,h)=>lettering(ctx,w,h,[['A',.5,.5]]),1.58,.58,-.197,true);}
      else {textPlane((ctx,w,h)=>lettering(ctx,w,h,[['G',.5,.31],['785',.5,.67]]),1.1,1.08,.197);}
    }
    let yaw=-.18,pitch=.13,frame=0,spinning=false,disposed=false,last=0;
    const draw=()=>{if(disposed)return;group.rotation.set(pitch,yaw,0,'YXZ');renderer.render(scene,camera);};
    const resize=()=>{if(disposed||canvas.hidden)return;const w=stage.clientWidth,h=stage.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();draw();};
    const rotate=(x,y)=>{yaw+=x;pitch+=y;draw();};
    const zoom=delta=>{camera.position.z=Math.max(3.1,Math.min(10,camera.position.z+delta));draw();};
    const animate=t=>{if(!spinning||disposed)return;const dt=last?Math.min(.05,(t-last)/1000):0;last=t;rotate(dt*.8,0);frame=requestAnimationFrame(animate);};
    const stopSpin=()=>{spinning=false;cancelAnimationFrame(frame);last=0;};
    const toggleSpin=()=>{if(spinning)stopSpin();else{spinning=true;frame=requestAnimationFrame(animate);}return spinning;};
    const pointers=new Map();let priorDistance=0;
    function distance(){const p=[...pointers.values()];return p.length===2?Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y):0;}
    canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});priorDistance=distance();canvas.focus();});
    canvas.addEventListener('pointermove',e=>{const previous=pointers.get(e.pointerId);if(!previous)return;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pointers.size===1)rotate((e.clientX-previous.x)*.012,(e.clientY-previous.y)*.012);else if(pointers.size===2){const d=distance();if(priorDistance)zoom((priorDistance-d)*.013);priorDistance=d;}});
    const release=e=>{pointers.delete(e.pointerId);priorDistance=distance();};
    for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,release);
    canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY*.004);},{passive:false});
    canvas.addEventListener('keydown',e=>{const moves={ArrowLeft:[-.25,0],ArrowRight:[.25,0],ArrowUp:[0,-.25],ArrowDown:[0,.25]};if(moves[e.key]){e.preventDefault();rotate(...moves[e.key]);}else if(e.key==='+'||e.key==='='){e.preventDefault();zoom(-.4);}else if(e.key==='-'){e.preventDefault();zoom(.4);}});
    const observer=new ResizeObserver(resize);observer.observe(stage);resize();
    if(updateVialLabel){if(photo.complete&&photo.naturalWidth)updateVialLabel();else photo.addEventListener('load',updateVialLabel,{once:true});}
    return {canvas,resize,rotate,zoom,toggleSpin,stopSpin,reset(){stopSpin();yaw=-.18;pitch=.13;camera.position.z=5.5;draw();},dispose(){disposed=true;stopSpin();observer.disconnect();if(updateVialLabel)photo.removeEventListener('load',updateVialLabel);const materials=new Set(),geometries=new Set(),textures=new Set();group.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)for(const m of Array.isArray(o.material)?o.material:[o.material]){materials.add(m);if(m.map)textures.add(m.map);}});geometries.forEach(g=>g.dispose());textures.forEach(t=>t.dispose());materials.forEach(m=>m.dispose());renderer.dispose();renderer.forceContextLoss();canvas.remove();}};
  }


document.addEventListener('click',event=>{
  const trigger=event.target instanceof Element?event.target.closest('#medical-current-medications button.medical-regimen-photo'):null;
  if(!trigger||event.defaultPrevented)return;
  const photo=trigger.querySelector('img');
  const name=trigger.dataset.medicationName||trigger.closest('.medical-injection-card')?.querySelector('.medical-regimen-copy strong')?.textContent?.trim();
  if(!photo||!name)return;
  event.preventDefault();event.stopImmediatePropagation();
  openMedicationPhoto(name,photo.currentSrc||photo.src,photo.alt,trigger);
},true);
})();
