(function(){
  'use strict';
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
  const shapes={round:'圆灯',box:'柔光箱',strip:'条形灯',pin:'小硬光'};
  const lamp=(x,y,z,color,power,size,shape='round',roll=0)=>({x,y,z,color,power,size,shape,roll});
  window.defaultRoomLights=()=>[lamp(0,.9,-2.4,'#fff0cc',300,180),lamp(3.9,-.1,2,'#a4cbff',95,55)];
  const rigs=[
    ['signature','我的暖背光双灯','暖色大灯从后方透亮拼片，右前方的蓝灯轻轻补光。',window.defaultRoomLights],
    ['studio','摄影棚','顶部柔光箱铺开亮面，左右两根条灯勾出切边。',([c])=>[
      lamp(-1.2,2.4,1.6,c,210,180,'box',25),lamp(2.1,.4,-1.9,c,170,160,'strip',-26),lamp(-2.6,.2,.4,c,115,145,'strip',12)]],
    ['meteor','陨石香水','中性硬光从背面穿过拼片，远处柔光箱和右下小灯留下两处亮边。',()=>[
      lamp(.4,-.3,-1.5,'#ffffff',300,45,'pin'),lamp(-2.6,2.7,2.2,'#ffffff',55,105,'box',28),
      lamp(1.8,-1.4,.2,'#ffffff',32,18,'pin')]],
    ['lagoon','浅海玻璃','后方一窄一宽两盏灯铺开青绿色渐变，前上方的小光面勾出玻璃边。',()=>[
      lamp(-.5,.2,-1.6,'#92ffde',185,78),lamp(1.1,.3,-1.8,'#53cfd9',155,180,'box',74),
      lamp(.4,1.8,1.2,'#ecfffb',80,72,'box',-25)]],
    ['whisky','琥珀威士忌','背后的小金色灯面模拟金卡透光，左侧竖柔光和顶部硬光分别刻出长短亮面。',()=>[
      lamp(-.4,-.2,-1.5,'#ff942d',230,107,'box',-8),lamp(-1.5,.1,.7,'#fff3e3',115,142,'box'),
      lamp(.2,2.3,-.3,'#fff4dc',140,34,'pin')]],
    ['swan','粉晶天鹅','暖白大面光塑形，玫瑰色后灯透色，右前小硬光点亮少数切面。',()=>[
      lamp(-1.2,1.7,1.5,'#fff4ea',175,165,'box',22),lamp(-.9,.6,-1.9,'#ff9fc8',185,145,'box',-16),
      lamp(2.1,.7,.8,'#fffaff',285,24,'pin'),lamp(-2,-.6,-.4,'#bfcdff',80,125,'strip',-30)]],
    ['ice','冰蓝暗场','后方两支冷色条灯勾出轮廓，正面只留微弱补光。',()=>[
      lamp(-1.6,.4,-1.4,'#9bc8ff',285,175,'strip',-16),lamp(1.5,.1,-1.5,'#edfaff',240,165,'strip',20),
      lamp(0,1.2,2.8,'#cadcff',32,135,'box')]],
    ['gold','香槟展柜','暖金背光托起透明区域，斜上方一条暖白亮边压住轮廓。',()=>[
      lamp(-.2,-.6,-1.7,'#ffc078',275,175,'box',8),lamp(-1.5,1.8,.6,'#fff0cd',215,170,'strip',52),
      lamp(1.8,.8,1.1,'#d9e8ff',90,115,'box'),lamp(.8,-1.3,1.6,'#fff6dc',150,29,'pin')]]
  ];
  const buildRig=(rig,colours)=>rig[3](colours || ['#fdffe5']);
  window.roomPresetLights=key=>buildRig(rigs.find(r=>r[0]===key));
  window.roomPresets=rigs.map(([id,name])=>({id,name}));
  window.roomShapeName=s=>shapes[s] || shapes.round;
  window.readRoomLights=function(saved){
    if(!Array.isArray(saved))return window.defaultRoomLights();
    return saved.slice(0,6).filter(l=>l && ['x','y','z','power','size'].every(k=>Number.isFinite(l[k])) &&
      /^#[a-f\d]{6}$/i.test(l.color)).map(l=>({x:clamp(l.x,-4,4),y:clamp(l.y,-4,4),z:clamp(l.z,-4,4),
      color:l.color,power:clamp(l.power,0,300),size:clamp(l.size,10,180),
      shape:Object.hasOwn(shapes,l.shape)?l.shape:'round',roll:Number.isFinite(l.roll)?clamp(l.roll,-90,90):0}));
  };
  window.createLightRoom=function(material,notify,onClose){
    const el=id=>document.getElementById(id),room=el('lightRoom'),plan=el('roomPlan'),select=el('roomLamp');
    const controls={x:el('roomX'),y:el('roomY'),z:el('roomZ'),color:el('roomColor'),power:el('roomPower'),size:el('roomSize')};
    const preset=el('roomPreset'),hint=el('roomPresetNote'),undo=el('roomUndo');
    rigs.forEach(([key,name])=>preset.add(new Option(name,key)));
    let selected=0,top=true,drag=null,previous=null;
    const lamps=()=>material.roomLights;
    const clone=window.readRoomLights;
    const current=rigs.find(r=>r[0]===material.roomPreset);
    if(current)material.roomLights=buildRig(current);
    else if(material.roomPreset!=='custom'){
      const match=rigs.find(r=>JSON.stringify(buildRig(r))===JSON.stringify(lamps()));
      material.roomPreset=match?.[0] || 'custom';
    }
    if(material.roomPreset==='custom')material.customLights=clone(lamps());
    let lastLights=JSON.stringify(lamps());
    function change(save){
      const next=JSON.stringify(lamps());
      if(next!==lastLights){
        material.roomPreset='custom';material.customLights=clone(lamps());lastLights=next;
        sync();
      }
      notify(save);
    }
    function selectLights(key,lights){
      material.roomPreset=key;material.roomLights=clone(lights);lastLights=JSON.stringify(lamps());
      if(key==='custom')material.customLights=clone(lamps());
      selected=0;sync();notify(true);
    }
    function applyRig(key,colours){
      const rig=rigs.find(row=>row[0]===key);
      if(!rig && !(key==='custom' && material.customLights))return;
      previous={key:material.roomPreset,lights:clone(lamps())};
      const lights=rig?buildRig(rig,colours):material.customLights;
      selectLights(rig && colours && JSON.stringify(lights)!==JSON.stringify(buildRig(rig))?'custom':key,lights);
    }
    preset.onchange=()=>applyRig(preset.value);
    undo.onclick=()=>{if(previous){const restore=previous;previous=null;selectLights(restore.key,restore.lights);}};
    function sync(){
      const all=lamps();selected=clamp(selected,0,Math.max(0,all.length-1));const lamp=all[selected];
      const match=rigs.find(r=>r[0]===material.roomPreset);
      preset.options[0].disabled=!material.customLights;
      preset.value=material.roomPreset;hint.textContent=match?.[2] || '自定义灯位会自动保存。';undo.disabled=!previous;
      el('roomFields').hidden=!lamp;el('roomRemove').disabled=!lamp;select.disabled=!lamp;el('roomAdd').disabled=all.length>=6;
      select.replaceChildren(...all.map((_,i)=>new Option('灯 '+(i+1),i)));select.value=selected;
      plan.querySelectorAll('button').forEach(b=>b.remove());
      all.forEach((l,i)=>{
        const b=document.createElement('button');b.type='button';b.className='room-marker';b.textContent=i+1;
        b.setAttribute('aria-label','灯 '+(i+1));b.setAttribute('aria-pressed',String(i===selected));
        b.dataset.index=i;b.style.setProperty('--lamp',l.color);
        b.style.left=(50+11.2*l.x)+'%';b.style.top=(50+11.2*(top?l.z:-l.y))+'%';plan.appendChild(b);
      });
      if(lamp)for(const [key,input] of Object.entries(controls)){
        input.value=lamp[key];
      }
      if(lamp){
        el('roomShape').value=lamp.shape;
        const rectangular=lamp.shape==='strip' || lamp.shape==='box';
        el('roomRollRow').hidden=!rectangular;
        el('roomRoll').value=el('roomRollValue').value=lamp.roll;
        el('roomExtent').textContent=rectangular?'灯面长边':'灯面直径';
        el('roomPowerValue').value=lamp.power;
        el('roomSizeValue').value=(lamp.size/100).toFixed(2);
        controls.color.nextElementSibling.textContent=lamp.color.toUpperCase();
      }
      el('roomFar').textContent=top?'后墙':'顶';el('roomNear').textContent=top?'镜头':'底';
      el('roomTop').setAttribute('aria-pressed',top);el('roomFront').setAttribute('aria-pressed',!top);
    }
    function move(e){
      const b=plan.getBoundingClientRect(),lamp=lamps()[selected];
      const coord=v=>Math.round(clamp(v,-4,4)*10)/10;
      lamp.x=coord(((e.clientX-b.left)/b.width-.5)/.112);
      lamp[top?'z':'y']=coord(((e.clientY-b.top)/b.height-.5)/.112*(top?1:-1));
      sync();change(false);
    }
    plan.addEventListener('pointerdown',e=>{
      const b=e.target.closest('.room-marker');if(!b)return;
      selected=Number(b.dataset.index);drag=e.pointerId;plan.setPointerCapture(drag);sync();e.preventDefault();
    });
    plan.addEventListener('pointermove',e=>{if(e.pointerId===drag)move(e);});
    function end(e){if(e.pointerId!==drag)return;drag=null;change(true);}
    plan.addEventListener('pointerup',end);plan.addEventListener('pointercancel',end);
    plan.addEventListener('click',e=>{const b=e.target.closest('.room-marker');if(b){selected=Number(b.dataset.index);sync();}});
    select.onchange=()=>{selected=Number(select.value);sync();};
    el('roomTop').onclick=()=>{top=true;sync();};el('roomFront').onclick=()=>{top=false;sync();};
    el('roomAdd').onclick=()=>{
      const all=lamps();if(all.length>=6)return;const a=all.length*2.4;
      all.push(lamp(+(2.8*Math.cos(a)).toFixed(1),1.5,+(2.8*Math.sin(a)).toFixed(1),'#ffffff',100,55));
      selected=all.length-1;sync();change(true);
    };
    el('roomRemove').onclick=()=>{if(lamps()[selected])lamps().splice(selected,1);sync();change(true);};
    for(const [key,input] of Object.entries(controls)){
      const position=input.type==='number';
      const update=save=>{
        const lamp=lamps()[selected];if(!lamp)return;
        if(key==='color')lamp.color=input.value;
        else if(Number.isFinite(input.valueAsNumber))lamp[key]=clamp(input.valueAsNumber,Number(input.min),Number(input.max));
        sync();change(save);
      };
      if(!position)input.oninput=()=>update(false);
      input.onchange=()=>update(true);
      if(position)input.onkeydown=e=>{if(e.key==='Enter')input.blur();};
    }
    el('roomShape').onchange=e=>{lamps()[selected].shape=e.target.value;sync();change(true);};
    el('roomRoll').oninput=e=>{lamps()[selected].roll=e.target.valueAsNumber;sync();change(false);};
    el('roomRoll').onchange=e=>{lamps()[selected].roll=e.target.valueAsNumber;sync();change(true);};
    for(const [key,id,scale] of [['power','roomPowerValue',1],['size','roomSizeValue',100],['roll','roomRollValue',1]]){
      const input=el(id);
      input.onchange=()=>{
        if(!lamps()[selected] || !Number.isFinite(input.valueAsNumber)){sync();return;}
        lamps()[selected][key]=Math.round(clamp(input.valueAsNumber,Number(input.min),Number(input.max))*scale);
        sync();change(true);
      };
      input.onkeydown=e=>{if(e.key==='Enter')input.blur();};
    }
    function close(){room.hidden=true;document.body.classList.remove('room-open');onClose();}
    el('closeRoom').onclick=close;
    room.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape')close();});
    return {applyRig,open(){room.hidden=false;document.body.classList.add('room-open');sync();preset.focus();},close,
      reset(){previous=null;selected=0;lastLights=JSON.stringify(lamps());close();},
      refresh(){if(!room.hidden)sync();}};
  };
})();
