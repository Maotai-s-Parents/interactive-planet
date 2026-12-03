(() => {
  'use strict';
  const workspace=window.EarthWorkspace;
  if(workspace?.role==='visual')return;
  const attached=workspace?.role==='front';
  const $ = id => document.getElementById(id);
  const canvas = $('globe'), ctx = canvas.getContext('2d');
  const mask = document.createElement('canvas');
  mask.width = mask.height = 144;
  const maskCtx = mask.getContext('2d', {willReadFrequently:true});
  const rad = Math.PI / 180, center = 256, baseRadius = 240;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const names = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
  const noteName = midi => names[midi % 12] + (Math.floor(midi / 12) - 1);
  const orbitalSpeed = 4.5;
  let lon = 98, lat = 23, spin = true, pointer = null, selected = 0;
  let zoom = 1, targetZoom = 1, radius = baseRadius;
  const contacts = new Map();
  let pinch = null;
  let visible = [], plain = [], lit = [], ocean = .6, density = 3, sampled = false;
  let focusGain=1, landPresence=0, landTier=0;
  const landNames=['单线疏奏','分解和弦','低音与应答','切分合奏'];
  const roleNames=['低音','中声部','高声部','副旋律'];
  const sections={land:[],lead:[]};
  const shares={ocean:.6,land:.4,lead:0};
  const voiceNames={swell:'呼吸低弦',dew:'露珠电琴',clay:'空腔陶鼓',bowed:'弓擦晶片'};
  const extraNames={off:'无',flute:'长笛',bass:'拨奏低音提琴',viola:'中提琴',harp:'竖琴',
    kalimba:'拇指琴',celesta:'钢片琴',glassHarp:'玻璃竖琴',halo:'泛音人声',...voiceNames};
  const additions={ocean:['flute','glassHarp'],land:['bass','kalimba'],lead:['viola','celesta']};
  let musicSpeed=1,stepTime=60/72/2;
  const maskWeights=new Float32Array(mask.width*mask.height);
  let maskKey='',totalMaskWeight=0;
  const chords=[
    {name:'D6', notes:[50,54,57,59,64]}, {name:'Bm7', notes:[47,50,54,57,61]},
    {name:'Gmaj7', notes:[43,47,50,54,57]}, {name:'A7sus4', notes:[45,50,52,55,59]}
  ];
  let chord=chords[0], barTier=0, upperColour=false, leadActivity=0;
  const ramp=(value,start,end)=>clamp((value-start)/(end-start),0,1);
  let dirty = true, lastFrame = 0, lastDraw = -Infinity, lastSample = -Infinity;
  function makeRing(flat) {
    const xyz = new Float32Array(flat.length / 2 * 3);
    for (let i = 0, j = 0; i < flat.length; i += 2, j += 3) {
      const a = flat[i]*rad, b = flat[i+1]*rad;
      xyz[j] = Math.cos(b)*Math.cos(a); xyz[j+1] = Math.sin(b); xyz[j+2] = Math.cos(b)*Math.sin(a);
    }
    return xyz;
  }
  const countries = WORLD_DATA.countries.map((data, id) => {
    const rings = attached ? [] : (data.rc || data.r).map(makeRing);
    const detail = !attached && data.rc ? data.r.map(makeRing) : rings;
    // Pick the ring with the largest spherical area for the camera target.
    let biggest = -1, target = [0,0];
    for (const ring of rings) {
      let x=0,y=0,z=0,ax=0,ay=0,az=0;
      for (let i=0;i<ring.length;i+=3) {
        const j=(i+3)%ring.length, a=ring[i],b=ring[i+1],c=ring[i+2];
        x+=a;y+=b;z+=c;
        ax+=b*ring[j+2]-c*ring[j+1];ay+=c*ring[j]-a*ring[j+2];az+=a*ring[j+1]-b*ring[j];
      }
      const area=Math.hypot(ax,ay,az);
      if (area>biggest) {biggest=area; target=[Math.atan2(z,x)/rad,Math.atan2(y,Math.hypot(x,z))/rad];}
    }
    const seed=Array.from(data.n).reduce((h,c)=>(h*31+c.charCodeAt(0))>>>0,7);
    const code=id+1;
    const maskColour='rgb('+code+','+(code*89%256)+','+(code*151%256)+')';
    return {id,maskColour,name:data.cn||data.n,coastal:data.coastal,territory:!!data.u,rings,detail,target,seed,marks:0,generated:0,
      path:null,area:0,x:0,y:0,eligible:false,landWeight:0,leadWeight:0,answerWeight:0,counterWeight:0,pan:0};
  });
  const priorityId = WORLD_DATA.countries.findIndex(country => country.n === window.planetMapProfile.priority);
  const order = countries.slice().sort((a, b) => Number(a.id === priorityId) - Number(b.id === priorityId));
  // Clip only intersecting rings. The full path is kept for painting so a
  // cropped country never acquires a fictitious border along the viewport.
  function clipEdge(points,axis,sign) {
    const result=[];
    let prev=points[points.length-1];
    for(const p of points){
      const a=center-sign*prev[axis], b=center-sign*p[axis];
      if((a<0)!==(b<0)){
        const t=a/(a-b);
        result.push([prev[0]+t*(p[0]-prev[0]),prev[1]+t*(p[1]-prev[1])]);
      }
      if(b>=0) result.push(p);
      prev=p;
    }
    return result;
  }
  function globeAreaInView() {
    if(radius<=center) return Math.PI*radius**2;
    if(radius>=Math.SQRT2*center) return (2*center)**2;
    const cap=radius**2*Math.acos(center/radius)-center*Math.sqrt(radius**2-center**2);
    return Math.PI*radius**2-4*cap;
  }
  function project() {
    const sa=Math.sin(lon*rad), ca=Math.cos(lon*rad), sb=Math.sin(lat*rad), cb=Math.cos(lat*rad);
    visible=[];
    for (const c of order) {
      const path=new Path2D();
      let largest=0, area=0;
      for (const ring of (zoom>2 ? c.detail : c.rings)) {
        const part=new Path2D();
        let front=false,firstX=0,firstY=0,prevX=0,prevY=0,twice=0,mx=0,my=0;
        let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
        const points=radius>center ? [] : null;
        for(let i=0;i<ring.length;i+=3) {
          const h=ring[i]*ca+ring[i+2]*sa, z=h*cb+ring[i+1]*sb;
          let x=ring[i+2]*ca-ring[i]*sa, y=h*sb-ring[i+1]*cb;
          if(z>=0) front=true;
          else {const len=Math.hypot(x,y)||1;x/=len;y/=len;}
          x*=radius;y*=radius;
          if(points){
            left=Math.min(left,x);right=Math.max(right,x);
            top=Math.min(top,y);bottom=Math.max(bottom,y);
            points.push([x,y]);
          }
          if(i===0) {firstX=x;firstY=y;part.moveTo(center+x,center+y);}
          else {
            part.lineTo(center+x,center+y);
            const v=prevX*y-x*prevY;twice+=v;mx+=(prevX+x)*v;my+=(prevY+y)*v;
          }
          prevX=x;prevY=y;
        }
        if(!front || (points && (left>center || right< -center || top>center || bottom< -center))) continue;
        const v=prevX*firstY-firstX*prevY;twice+=v;mx+=(prevX+firstX)*v;my+=(prevY+firstY)*v;
        if(points && (left< -center || right>center || top< -center || bottom>center)){
          let clipped=points;
          if(left< -center)clipped=clipEdge(clipped,0,-1);
          if(right>center)clipped=clipEdge(clipped,0,1);
          if(top< -center)clipped=clipEdge(clipped,1,-1);
          if(bottom>center)clipped=clipEdge(clipped,1,1);
          if(clipped.length<3)continue;
          twice=mx=my=0;
          let a=clipped[clipped.length-1];
          for(const b of clipped){
            const cross=a[0]*b[1]-b[0]*a[1];twice+=cross;
            mx+=(a[0]+b[0])*cross;my+=(a[1]+b[1])*cross;a=b;
          }
        }
        const size=Math.abs(twice)/2;
        if(size<.035) continue;
        part.closePath();path.addPath(part);area+=size;
        if(size>largest) {largest=size;c.x=center+mx/(3*twice);c.y=center+my/(3*twice);}
      }
      c.path=path;c.area=area;
      if(area>0) visible.push(c);
    }
  }
  // Equal-weight contours are 10% wider horizontally than the old circle.
  // Vertical squared distance contributes half as much as horizontal distance.
  function focusWeight(dx,dy,extent,falloff){
    const width=1.1*extent;
    return Math.exp(-falloff*(dx*dx+.5*dy*dy)/(width*width));
  }
  function measureFocus(){
    const falloff=Number($('focusWidth').value),key=radius+'/'+falloff;
    if(key!==maskKey){
      maskKey=key;totalMaskWeight=0;
      for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++){
        const dx=(x+.5)*512/mask.width-center,dy=(y+.5)*512/mask.height-center;
        const d2=dx*dx+dy*dy;
        const weight=d2>radius*radius ? 0 : focusWeight(dx,dy,Math.min(radius,center),falloff);
        maskWeights[y*mask.width+x]=weight;totalMaskWeight+=weight;
      }
    }
    maskCtx.setTransform(mask.width/512,0,0,mask.height/512,0,0);
    maskCtx.clearRect(0,0,512,512);
    for(const c of countries){c.maskArea=0;c.focusArea=0;}
    for(const c of visible){maskCtx.fillStyle=c.maskColour;maskCtx.fill(c.path,'evenodd');}
    const pixels=maskCtx.getImageData(0,0,mask.width,mask.height).data;
    let coverage=0,focusedLand=0;
    for(let i=0;i<pixels.length;i+=4){
      const alpha=pixels[i+3]/255;
      if(!alpha)continue;
      const weighted=alpha*maskWeights[i/4];
      coverage+=alpha;focusedLand+=weighted;
      const code=pixels[i],c=countries[code-1];
      // Ignore blended border colours for ownership; their coverage still counts as land.
      if(!c || pixels[i+1]!==code*89%256 || pixels[i+2]!==code*151%256)continue;
      c.maskArea+=alpha;c.focusArea+=weighted;
    }
    return {visibleSea:clamp(1-coverage/(globeAreaInView()*(mask.width/512)**2),0,1),
      sea:clamp(1-focusedLand/totalMaskWeight,0,1),totalWeight:totalMaskWeight,falloff};
  }
  // Measure the front faces already projected by the crystal renderer. Keep
  // its rectangular crop, globe centre, zoom, drawing order and mark counts.
  function sampleFront(now){
    const view=window.GP.musicScene(),scale=144/Math.max(view.width,view.height);
    const w=Math.max(1,Math.round(view.width*scale)),h=Math.max(1,Math.round(view.height*scale));
    if(mask.width!==w)mask.width=w;
    if(mask.height!==h)mask.height=h;
    maskCtx.setTransform(w/view.width,0,0,h/view.height,0,0);
    maskCtx.clearRect(0,0,view.width,view.height);
    for(const c of countries){c.area=0;c.maskArea=0;c.focusArea=0;c.x=0;c.y=0;c.marks=view.marks[c.id]||0;}
    for(const id of view.order){
      const face=view.countries[id];
      if(!face.vis || !face.face)continue;
      maskCtx.fillStyle=countries[id].maskColour;maskCtx.fill(face.face,'evenodd');
    }
    const pixels=maskCtx.getImageData(0,0,w,h).data,falloff=Number($('focusWidth').value);
    const extent=Math.min(view.radius,Math.min(view.width,view.height)/2);
    let total=0,weightSum=0,land=0,weightedLand=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const dx=(x+.5)*view.width/w-view.cx,dy=(y+.5)*view.height/h-view.cy;
      const d2=dx*dx+dy*dy;
      if(d2>view.radius**2)continue;
      const weight=focusWeight(dx,dy,extent,falloff),i=4*(y*w+x),alpha=pixels[i+3]/255;
      total++;weightSum+=weight;land+=alpha;weightedLand+=alpha*weight;
      const code=pixels[i],c=countries[code-1];
      if(!alpha || !c || pixels[i+1]!==code*89%256 || pixels[i+2]!==code*151%256)continue;
      c.maskArea+=alpha;c.focusArea+=weight*alpha;c.x+=dx*alpha;c.y+=dy*alpha;
    }
    for(const c of countries){
      if(!c.maskArea)continue;
      c.area=c.maskArea*(view.width/w)*(view.height/h)*(center/extent)**2;
      c.x=center+center*c.x/(extent*c.maskArea);c.y=center+center*c.y/(extent*c.maskArea);
    }
    zoom=view.zoom;lon=GP.S.lon;lat=GP.S.lat;radius=center;
    const dt=Number.isFinite(lastSample)?(now-lastSample)/1000:.12;
    lastSample=now;
    sample(dt,{visibleSea:1-land/Math.max(1,total),sea:1-weightedLand/Math.max(1,weightSum),
      totalWeight:Math.max(1,weightSum),falloff});
  }
  function markMultiplier(count,strength){
    return 1+strength*4*count/(count+4);
  }
  // Effective country count is 1 for a single landmass, and N for N
  // equally prominent countries. Small shapes on the rim have little say.
  const landscapes={
    water:{name:'远洋 · 低音与留白',beats:[0,6,3,5,2,7,1,4]},
    shore:{name:'海岸 · 错拍问答',beats:[1,6,3,7,4,0,5,2]},
    interior:{name:'腹地 · 低音独奏',beats:[0,5,4,7,2,6,3,1]},
    ensemble:{name:'多国 · 交错合奏',beats:[0,3,6,1,5,7,2,4]}
  };
  const contours=[[0,2,1,3],[2,1,0,1],[0,3,2,1],[1,0,2,3],[3,1,2,0],[1,2,0,2]];
  const oceanCentres=[[-155,20],[-112,-32],[-38,34],[-20,-38],[76,-18],[15,78],[88,-67]];
  let terrain='shore',waterCover=.5,countryCount=1,dominant=null,basin=0;
  let barTerrain=null,barContour=contours[0],barVariant=0;
  function readLandscape(sea,mix){
    let sum=0,squares=0,largest=null;
    for(const c of countries){
      if(c.territory||!c.focusArea)continue;
      sum+=c.focusArea;squares+=c.focusArea*c.focusArea;
      if(!largest||c.focusArea>largest.focusArea)largest=c;
    }
    if(!dominant?.focusArea||largest?.focusArea>dominant.focusArea*1.18)dominant=largest;
    waterCover+=(sea-waterCover)*mix;
    countryCount+=((squares?sum*sum/squares:1)-countryCount)*mix;
    if(waterCover>(terrain==='water'?.81:.88))terrain='water';
    else if(waterCover>(terrain==='shore'?.39:.46))terrain='shore';
    else if(countryCount>(terrain==='ensemble'?2.9:3.6))terrain='ensemble';
    else terrain='interior';
    if(terrain==='water'){
      const distances=oceanCentres.map(([x,y])=>Math.sin(lat*rad)*Math.sin(y*rad)+Math.cos(lat*rad)*Math.cos(y*rad)*Math.cos((lon-x)*rad));
      const nearest=distances.indexOf(Math.max(...distances));
      if(distances[nearest]>distances[basin]+.06)basin=nearest;
    }
  }
  function sample(dt,focus=measureFocus()) {
    const mix=sampled ? 1-Math.exp(-dt*musicSpeed/.7) : 1;
    readLandscape(focus.sea,mix);
    const strength=$('markInfluence').valueAsNumber;
    let markedArea=0,markedScore=0;
    for(const c of countries){
      if(!c.marks || !c.focusArea || c.territory)continue;
      markedArea+=c.focusArea;
      markedScore+=c.focusArea*markMultiplier(c.marks,strength);
    }
    const totalScore=focus.totalWeight+markedScore-markedArea;
    ocean+=(focus.sea*focus.totalWeight/totalScore-ocean)*mix;
    shares.ocean=ocean;
    shares.lead+=(markedScore/totalScore-shares.lead)*mix;
    shares.land=Math.max(0,1-ocean-shares.lead);
    const mode=$('extraThreshold').value;
    for(const [track,layers] of Object.entries(additions)){
      const active=[];
      layers.forEach((layer,i)=>{
        const threshold=mode==='dual' ? [.4,.8][i] : i===0 ? Number(mode) : Infinity;
        layer.on=layer.select.value!=='off' && shares[track]>=(layer.on ? threshold-.09 : threshold);
        if(layer.on)active.push(extraNames[layer.select.value]);
      });
      const base=track==='lead'?'　·　次数加权前 '+Math.round(100*markedArea/focus.totalWeight)+'%':'';
      $(track+'Share').textContent='配器权重 '+Math.round(100*shares[track])+'%'+base+(active.length?'　·　加配 '+active.join('＋'):'');
    }
    const voices=[];
    for(const c of countries){
      c.eligible=!c.territory && c.area>(c.eligible ? .22 : .65);
      if(c.eligible)voices.push(c);
      const centrality=c.maskArea ? c.focusArea/c.maskArea :
        focusWeight(c.x-center,c.y-center,Math.min(center,radius),focus.falloff);
      const target=c.eligible ? (1-Math.exp(-Math.sqrt(c.area/340)))*centrality : 0;
      const approach=(key,value)=>{c[key]+=(value-c[key])*mix;};
      if(c.eligible)approach('pan',clamp((c.x-center)/center,-.8,.8));
      approach('landWeight',c.marks ? 0 : target);
      const leadTarget=c.marks ? target*Math.sqrt(markMultiplier(c.marks,strength)) : 0;
      approach('leadWeight',leadTarget);
      approach('answerWeight',c.marks>=3 ? leadTarget : 0);
      approach('counterWeight',c.marks>=8 ? leadTarget : 0);
    }
    plain=voices.filter(c=>!c.marks);lit=voices.filter(c=>c.marks);
    sections.land=collectParts('landWeight');
    sections.lead=collectParts('leadWeight');
    landPresence=sections.land.reduce((n,part)=>n+part.mass,0);
    const markedMass=sections.lead.reduce((n,part)=>n+part.mass,0);
    leadActivity=sections.lead.reduce((sum,p)=>sum+p.answer+.7*p.counter,0);
    focusGain=1+.72*Math.log(zoom)/Math.log(14)/(1+(landPresence+markedMass)/8);
    // Hysteresis keeps the arrangement stable at a coastline during a slow drag.
    const boundaries=[1.5,4,8];
    while(landTier<3 && landPresence>boundaries[landTier]*1.08)landTier++;
    while(landTier>0 && landPresence<boundaries[landTier-1]*.90)landTier--;
    density=landPresence>.008 ? [2,4,6,8][landTier] : 0;
    if(playing)updateWeights();
    sampled=true;
    const responsive=$('geography').value==='responsive';
    const current=playing?barTerrain:terrain;
    $('terrainInfo').textContent=!responsive?'沿用原乐句':current?landscapes[current].name:'等待下一小节';
    $('visibleCount').textContent='可见 '+voices.length+' 国';
    $('plainCount').textContent=plain.length+' 国';$('litCount').textContent=lit.length+' 国';
    const top=lit.slice().sort((a,b)=>b.leadWeight-a.leadWeight).slice(0,4);
    $('bellPool').textContent=top.length ? top.map(c=>c.name+' ×'+c.marks+' · '+(c.marks>=8?'二声部':c.marks>=3?'应答':'动机')).join('　') : '当前视野没有点亮的国家';
    $('sea').textContent='可见海面 '+Math.round(focus.visibleSea*100)+'%';$('seaBar').style.width=(ocean*100)+'%';
    $('harmony').textContent=chord.name+(upperColour?' · 加九度':'')+'　/　'+(ocean>.68?'开放五度 · 长延音':ocean>.32?'持续和弦 · 上声部回响':'短和声 · 拍间点缀');
    $('landScore').textContent=(density ? landNames[landTier] : '休止')+'　/　近景权重 ×'+focusGain.toFixed(2);
    if(landPresence<.008)$('plainNote').textContent='休止';
    if(markedMass<.008)$('bellNote').textContent='休止';
    $('position').textContent=Math.abs(lat).toFixed(0)+'°'+(lat>=0?'N':'S')+'　'+Math.abs(lon).toFixed(0)+'°'+(lon>=0?'E':'W');
    if(!playing) showPattern(density,-1);
    else densityText();
  }
  function collectParts(key){
    const groups=Array.from({length:4},()=>({mass:0,answer:0,counter:0,colour:0,pan:0,leader:null,votes:[0,0,0,0]}));
    for(const c of countries){
      const weight=c[key];
      if(weight<.00005)continue;
      const part=groups[(c.seed>>>4)%4];
      part.mass+=weight;part.pan+=c.pan*weight;part.colour+=((c.seed>>>10)%13)/12*weight;
      part.votes[c.seed%4]+=weight;
      if(key==='leadWeight'){part.answer+=c.answerWeight;part.counter+=c.counterWeight;}
      if(!part.leader || weight>part.leader[key])part.leader=c;
    }
    for(const part of groups){
      const divisor=part.mass||1;
      part.degree=part.votes.indexOf(Math.max(...part.votes));
      part.pan/=divisor;part.colour/=divisor;
    }
    return groups;
  }
  let flashes=[], displayQueue=[];
  function paint(now) {
    const size=Math.max(1,Math.round(canvas.getBoundingClientRect().width*Math.min(devicePixelRatio||1,2)));
    if(canvas.width!==size) canvas.width=canvas.height=size;
    ctx.setTransform(size/512,0,0,size/512,0,0);
    ctx.clearRect(0,0,512,512);ctx.beginPath();ctx.arc(center,center,radius,0,2*Math.PI);
    ctx.fillStyle='#e4eeea';ctx.fill();ctx.save();ctx.clip();
    flashes=flashes.filter(f=>f.end>now);
    for(const c of visible) {
      const active=flashes.some(f=>f.id===c.id);
      ctx.fillStyle=c.marks?(active?'#f1b58a':'#fae4c8'):'#f6f4e8';
      ctx.fill(c.path,'evenodd');ctx.lineWidth=active?1.8:.7;
      ctx.strokeStyle=active?(c.marks?'#a64619':'#006b63'):'#728880';ctx.stroke(c.path);
    }
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 13px "Microsoft YaHei", sans-serif';
    for(const c of visible) if(c.marks) {
      const text=String(c.marks),w=Math.max(17,ctx.measureText(text).width+7);
      ctx.fillStyle='#853d22';ctx.fillRect(c.x-w/2,c.y-8,w,16);
      ctx.fillStyle='white';ctx.fillText(text,c.x,c.y+.5);
    }
    ctx.restore();ctx.beginPath();ctx.arc(center,center,radius,0,2*Math.PI);ctx.lineWidth=1.3;ctx.strokeStyle='#667f75';ctx.stroke();
  }
  function turn(dx,dy){lon=((lon+dx+540)%360+360)%360-180;lat=clamp(lat+dy,-88,88);dirty=true;}
  function pick(x,y){
    ctx.save();ctx.resetTransform();
    const found=visible.filter(c=>!c.territory && ctx.isPointInPath(c.path,x,y,'evenodd')).sort((a,b)=>a.area-b.area)[0];
    ctx.restore();return found;
  }
  const options=countries.filter(c=>!c.territory).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
  for(const c of options) $('country').add(new Option(c.name,c.id));
  function choose(id){
    selected=id;$('country').value=String(id);
    const n=countries[id].marks;$('selectedCount').textContent=n+' 次';
    $('minus').disabled=$('zero').disabled=!n;
  }
  function change(n){
    const c=countries[selected];c.marks=clamp(n,0,9999);c.generated=Math.min(c.generated,c.marks);
    choose(selected);lastSample=-Infinity;dirty=true;
  }
  choose(priorityId >= 0 ? priorityId : options[0].id);
  $('country').onchange=e=>choose(Number(e.target.value));
  for(const button of document.querySelectorAll('[data-marks]'))button.onclick=()=>change(Number(button.dataset.marks));
  $('plus').onclick=()=>change(countries[selected].marks+1);$('minus').onclick=()=>change(countries[selected].marks-1);
  $('zero').onclick=()=>change(0);
  $('focus').onclick=()=>{[lon,lat]=countries[selected].target;dirty=true;};
  function motion(){
    $('spin').setAttribute('aria-pressed',String(spin));$('spin').textContent=spin?'暂停自转':'开启自转';
    $('motion').textContent=pointer?.drag?'手动旋转':spin?'自转中':'视角固定';
  }
  $('spin').onclick=()=>{spin=!spin;motion();};
  function setZoom(value){
    targetZoom=clamp(value,1,14);
    $('zoomOut').disabled=$('zoomReset').disabled=targetZoom===1;
    $('zoomIn').disabled=targetZoom===14;
  }
  $('zoomIn').onclick=()=>setZoom(targetZoom*1.5);
  $('zoomOut').onclick=()=>setZoom(targetZoom/1.5);
  $('zoomReset').onclick=()=>setZoom(1);
  setZoom(1);
  function setView(a,b,z){
    lon=a;lat=b;spin=false;motion();setZoom(z);dirty=true;
  }
  for(const button of document.querySelectorAll('[data-view]')){
    const label = window.planetMapProfile.viewLabels?.[button.dataset.view];
    if (label) button.textContent = label;
    button.onclick=()=>{
      setView(...WORLD_DATA.views[button.dataset.view]);
    };
  }
  function clearGenerated(){
    for(const c of countries){c.marks-=c.generated;c.generated=0;}
    choose(selected);dirty=true;lastSample=-Infinity;
  }
  for(const [id,unit] of [['coverage','%'],['strength',' 次']]){
    $(id).oninput=()=>$(id+'Value').textContent=$(id).value+unit;
  }
  $('countMode').onchange=()=>{$('fixedStrength').style.display=$('countMode').value==='fixed'?'flex':'none';};
  $('clearRandom').onclick=()=>{clearGenerated();$('randomInfo').textContent='已清除随机点亮，手动标记保留。';};
  $('randomize').onclick=()=>{
    const mode=$('distribution').value,strength=Number($('strength').value);
    const allowed=c=>!c.territory && (mode!=='coast'||c.coastal);
    project();
    let pool=visible.filter(c=>c.area>3 && allowed(c));
    if(!pool.length){
      const all=countries.filter(allowed),anchor=all[Math.floor(Math.random()*all.length)];
      if(!anchor)return;
      setView(...anchor.target,2.5);zoom=targetZoom;radius=baseRadius*zoom;
      $('zoomLevel').textContent=zoom+'×';project();pool=visible.filter(c=>c.area>3 && allowed(c));
    }
    if(!pool.length)return;
    clearGenerated();
    const size=Math.min(pool.length,Math.max(1,Math.round(pool.length*Number($('coverage').value)/100)));
    for(let i=pool.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
    if(mode==='cluster'){
      const anchor=pool[0];
      pool.sort((a,b)=>Math.hypot(a.x-anchor.x,a.y-anchor.y)-Math.hypot(b.x-anchor.x,b.y-anchor.y));
    }
    const varied=$('countMode').value==='random';
    const batch=pool.slice(0,size);
    for(const c of batch){c.generated=varied ? 1+Math.floor(Math.random()*10) : strength;c.marks+=c.generated;}
    choose(pool[0].id);sample(.12);dirty=true;
    const values=batch.map(c=>c.generated);
    $('randomInfo').textContent='本批 '+size+' 国，'+(varied?'逐国随机，本批增加 '+Math.min(...values)+'–'+Math.max(...values):'每国增加 '+strength)+' 次。';
    if(!playing && !$('play').disabled)$('play').click();
  };
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    const unit=e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1;
    setZoom(targetZoom*Math.exp(-clamp(e.deltaY*unit,-500,500)*.002));
  },{passive:false});
  function distance(){
    const [a,b]=contacts.values();
    return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
  }
  canvas.onpointerdown=e=>{
    if(contacts.size>=2||e.button!==0)return;
    const contact={id:e.pointerId,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,drag:false};
    contacts.set(contact.id,contact);
    if(contacts.size===2){pinch={span:distance(),zoom:targetZoom};pointer.drag=true;}
    else pointer=contact;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove=e=>{
    const contact=contacts.get(e.pointerId);
    if(!contact)return;
    if(pinch){contact.x=e.clientX;contact.y=e.clientY;setZoom(pinch.zoom*distance()/pinch.span);return;}
    if(pointer?.id!==e.pointerId)return;
    if(!pointer.drag && Math.hypot(e.clientX-pointer.startX,e.clientY-pointer.startY)<5)return;
    pointer.drag=true;const gain=145/(canvas.clientWidth*zoom);
    turn((pointer.x-e.clientX)*gain,(e.clientY-pointer.y)*gain);
    pointer.x=e.clientX;pointer.y=e.clientY;motion();
  };
  function release(e){
    if(!contacts.has(e.pointerId))return;
    if(e.type==='pointerup' && !pinch && !pointer.drag){const rect=canvas.getBoundingClientRect(), c=pick((e.clientX-rect.left)*512/rect.width,(e.clientY-rect.top)*512/rect.height);
      if(c){choose(c.id);change(c.marks+1);}
    }
    contacts.delete(e.pointerId);
    pointer=contacts.values().next().value||null;
    if(pointer)pointer.drag=true;
    pinch=null;motion();
  }
  canvas.onpointerup=canvas.onlostpointercapture=canvas.onpointercancel=release;
  canvas.onkeydown=e=>{
    const d={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,8],ArrowDown:[0,-8]}[e.key];
    if(d){e.preventDefault();turn(d[0]/zoom,d[1]/zoom);}
    if(['+','=','-','0'].includes(e.key)){e.preventDefault();setZoom(e.key==='0'?1:targetZoom*(e.key==='-'?1/1.5:1.5));}
  };

  const cells=[];
  for(let i=0;i<8;i++)cells.push($('sequence').appendChild(document.createElement('i')));
  function hit(i,count){return count>0 && (i*count)%8<count;}
  function rhythmHit(step,count,place){
    return place?landscapes[place].beats.indexOf(step)<count:hit(step,count);
  }
  let playing=false,audio=null,master=null,timer=0,nextTime=0,tick=0,barDensity=0,displayDensity=0;
  let solo=null, scoreDegrees={land:[],lead:[]};
  const partOutputs={land:[],lead:[]};
  let seaOutput=null;
  const buses={},samples=new Map();
  const choices={
    ocean:[['felt','毡音琴'],['glass','玻璃和声'],['strings','柔弦长音'],['organ','管风琴'],['choir','合成合唱']],
    land:[['strings','拨弦合奏'],['wood','木琴合奏'],['keys','柔和电键'],['kalimba','拇指琴'],['nylon','尼龙弦吉他']],
    lead:[['bell','玻璃铃'],['reed','呼吸簧管'],['harp','竖琴'],['violin','独奏小提琴'],['trumpet','弱音小号'],
      ['celesta','钢片琴'],['glassHarp','玻璃竖琴'],['halo','泛音人声']]
  };
  const captions={ocean:'海洋',land:'未点亮国家',lead:'已点亮国家'};
  for(const [track,styles] of Object.entries({ocean:['swell','bowed'],land:['clay','dew'],lead:['dew','bowed','clay']})){
    for(const style of styles)choices[track].push([style,voiceNames[style]]);
  }
  // The scene library defines motifs. The ensemble responds to the live globe.
  const {soundscapes, palette, instruments} = window.planetMusicLibrary;
  let activeScene='custom',barScene=null;
  function setSpeed(){
    musicSpeed=$('musicSpeed').valueAsNumber;
    stepTime=60/(72*musicSpeed)/2;
    $('speedValue').textContent=Number(musicSpeed.toFixed(2))+'×';
    $('tempoInfo').textContent=Number((72*musicSpeed).toFixed(1))+' BPM · 4/4';
  }
  $('musicSpeed').oninput=setSpeed;
  function showInfluence(){
    const strength=$('markInfluence').valueAsNumber;
    $('markInfluenceValue').textContent=strength+'×';
    $('weightExample').textContent='同一位置的国家点亮 1 / 4 / 10 次，参与配器的分量分别为原来的 '+
      [1,4,10].map(n=>Number(markMultiplier(n,strength).toFixed(2))+' 倍').join(' / ')+'。';
  }
  $('markInfluence').oninput=showInfluence;showInfluence();
  $('resetSpeed').onclick=()=>{$('musicSpeed').value=1;$('musicSpeed').dispatchEvent(new Event('input'));};
  function showLayers(){
    const mode=$('extraThreshold').value;
    for(const layers of Object.values(additions))layers.forEach((layer,i)=>{
      layer.select.disabled=mode==='off'||(i===1 && mode!=='dual');
      layer.label.textContent=i===1?'80% 层':mode==='dual'||mode==='off'?'40% 层':Number(mode)*100+'% 层';
    });
  }
  function audible(track){return (!solo||solo===track) && Number($(track+'Volume').value)>0;}
  function setLevels(){
    for(const track of Object.keys(choices)){
      const button=$(track+'Solo');
      button.setAttribute('aria-pressed',String(solo===track));
      button.textContent=solo===track?'恢复合奏':'独听';
      if(buses[track])buses[track].gain.setTargetAtTime(audible(track)?Number($(track+'Volume').value)/100:0,audio.currentTime,.035);
    }
  }
  for(const [track,presets] of Object.entries(choices)){
    const box=document.createElement('div');box.className='mix-controls';
    box.innerHTML='<select id="'+track+'Preset" aria-label="'+captions[track]+'音色"></select>'+
      '<button id="'+track+'Solo" aria-pressed="false" aria-label="独听或恢复'+captions[track]+'">独听</button>'+
      '<label>音量<input id="'+track+'Volume" aria-label="'+captions[track]+'音量" type="range" min="0" max="125" value="100"></label>';
    $(track+'Track').appendChild(box);
    for(const [value,name] of presets)$(track+'Preset').add(new Option(name,value));
    const row=document.createElement('div');row.className='mix-controls';
    additions[track]=additions[track].map((initial,i)=>{
      const wrap=document.createElement('label'),label=document.createElement('span'),select=document.createElement('select');
      select.id=track+'Extra'+(i+1);select.setAttribute('aria-label',captions[track]+'第'+(i+1)+'层配器');
      for(const [value,name] of Object.entries(extraNames))select.add(new Option(name,value));
      select.value=initial;wrap.append(label,select);row.append(wrap);
      return {select,label,on:false,output:null};
    });
    $(track+'Track').append(row);
    const share=document.createElement('small');
    share.id=track+'Share';$(track+'Track').appendChild(share);
    $(track+'Solo').onclick=()=>{solo=solo===track?null:track;setLevels();};
    $(track+'Volume').oninput=setLevels;
  }
  const score=document.createElement('p');score.id='landScore';score.className='sub';$('landTrack').appendChild(score);
  $('extraThreshold').onchange=showLayers;showLayers();
  const keys=['focusWidth','extraThreshold','musicSpeed','markInfluence','phraseMode','geography',...Object.keys(choices).flatMap(t=>[t+'Preset',t+'Volume',t+'Extra1',t+'Extra2'])];
  function settings(){return Object.fromEntries(keys.map(k=>[k,$(k).value]));}
  const defaults=settings();
  function factorySettings(scene){
    const preset=soundscapes[scene],values={...defaults};
    if(preset){
      values.musicSpeed=preset.speed;values.phraseMode=preset.phrase;
      for(const track of Object.keys(choices)){
        const [instrument,volume,first,second]=preset[track];
        values[track+'Preset']=instrument;values[track+'Volume']=volume;
        values[track+'Extra1']=first;values[track+'Extra2']=second;
      }
    }
    return values;
  }
  for(const [id,preset] of Object.entries(soundscapes))$('soundscape').add(new Option(preset.name,id));
  function loadScene(id,overrides){
    activeScene=Object.hasOwn(soundscapes,id)?id:'custom';
    const preset=soundscapes[activeScene],values={...factorySettings(activeScene),...overrides};
    for(const k of keys){
      const el=$(k),v=values[k];
      if(el instanceof HTMLSelectElement){
        if([...el.options].some(o=>o.value===v))el.value=v;
      }else if(v!==null && Number.isFinite(Number(v)))el.value=v;
    }
    $('soundscape').value=activeScene;
    $('soundscapeInfo').textContent=preset?.description||'这里保留你自己的混音设置。';
    const link=$('soundscapeSource');link.hidden=!preset?.source;
    if(preset?.source){link.textContent='参考 · '+preset.source[0];link.href=preset.source[1];}
    $('restoreSoundscape').hidden=!preset;
    setLevels();setSpeed();showLayers();showInfluence();lastSample=-Infinity;
  }
  const store=window.planetMusicSettings;
  const published=store.read();
  if(attached){
    const select=$('viewer-music');
    select.add(new Option('跟随后台',''));
    for(const [id,scene] of Object.entries(soundscapes))select.add(new Option(scene.name,id));
    select.value=store.preference();
    function receive(saved){
      select.options[0].textContent='跟随后台 · '+(soundscapes[saved?.soundscape]?.name || '自定义');
      if(select.selectedIndex<0)select.selectedIndex=0;
      if(select.value)loadScene(select.value);
      else if(saved?.soundscape && saved.soundscape!=='custom' && !Object.hasOwn(soundscapes,saved.soundscape))loadScene('custom',saved.customSettings);
      else loadScene(saved?.soundscape,saved);
    }
    select.onchange=()=>{
      store.choose(select.value);
      receive(store.read());
    };
    receive(published);store.watch(receive);
  }else{
    const prefix='xilanSynth.scenes.v1.'+(workspace?'editor.':'lab.');
    const drafts=new Map();
    function readDraft(key){
      try{
        const current=localStorage.getItem(prefix+key);
        const legacy=current===null ? localStorage.getItem('xilanSynth.scenes.v1.lab.'+key) : null;
        return JSON.parse(current??legacy)??drafts.get(key);
      }
      catch{return drafts.get(key);}
    }
    function writeDraft(key,value){
      drafts.set(key,value);
      try{localStorage.setItem(prefix+key,JSON.stringify(value));}catch{}
    }
    // The previous mixer published a flat settings object. Its values belong
    // to Custom, even after a named preset becomes the published front score.
    if(!readDraft('custom'))writeDraft('custom',
      published?.customSettings||(!published?.soundscape||published.soundscape==='custom'?published:null)||defaults);
    const requested=readDraft('selected')||published?.soundscape;
    const initial=Object.hasOwn(soundscapes,requested)?requested:'custom';
    loadScene(initial,readDraft(initial)||(initial===published?.soundscape?published:null));
    function remember(){writeDraft(activeScene,settings());}
    for(const k of keys)$(k).addEventListener($(k).tagName==='SELECT'?'change':'input',remember);
    $('soundscape').onchange=e=>{
      const id=e.target.value;
      remember();loadScene(id,readDraft(id));writeDraft('selected',activeScene);
    };
    $('restoreSoundscape').onclick=()=>{loadScene(activeScene);remember();};
    function validSettings(values) {
      if (!values || typeof values!=='object' || Array.isArray(values)) return false;
      return keys.every(key=>{
        const field=$(key), value=values[key];
        if (typeof value!=='string') return false;
        if (field instanceof HTMLSelectElement) return [...field.options].some(option=>option.value===value);
        const numeric=Number(value);
        return value.trim()!=='' && Number.isFinite(numeric) && numeric>=Number(field.min) && numeric<=Number(field.max);
      });
    }
    store.editorButtons(
      ()=>({...settings(),soundscape:activeScene}),
      mix=>{loadScene(mix.soundscape,mix);remember();writeDraft('selected',activeScene);},
      mix=>validSettings(mix) && (mix.soundscape==='custom' || Object.hasOwn(soundscapes,mix.soundscape))
    );
  }
  function connectParts(){
    seaOutput=audio.createGain();seaOutput.gain.value=0;seaOutput.connect(buses.ocean);
    for(const [track,layers] of Object.entries(additions))for(const extra of layers){
      extra.output=audio.createGain();extra.output.gain.value=0;extra.output.connect(buses[track]);
    }
    for(const track of ['land','lead']){
      partOutputs[track]=Array.from({length:4},()=>{
        const gain=audio.createGain(),pan=audio.createStereoPanner();
        gain.gain.value=0;gain.connect(pan).connect(buses[track]);
        return {gain,pan};
      });
    }
    updateWeights();
  }
  function updateWeights(){
    // These gains sit downstream of the instruments, so held notes and tails
    // follow camera movement even between attacks.
    seaOutput.gain.setTargetAtTime(Math.sqrt(ocean)*.93,audio.currentTime,.23);
    for(const [track,layers] of Object.entries(additions))for(const extra of layers){
      extra.output.gain.setTargetAtTime(extra.on ? Math.sqrt(shares[track]) : 0,audio.currentTime,.24/musicSpeed);
    }
    // An entire ring of distant countries shares one foreground budget.
    const landMix=Math.min(1,Math.sqrt((1-ocean)/.25));
    for(const track of ['land','lead']){
      const masses=sections[track].map(part=>Math.tanh(part.mass*focusGain*1.8));
      const norm=Math.max(1,Math.sqrt(masses.reduce((sum,v)=>sum+v*v,0)));
      sections[track].forEach((part,i)=>{
        const output=partOutputs[track][i];
        output.gain.gain.setTargetAtTime(landMix*masses[i]/norm,audio.currentTime,.16);
        output.pan.pan.setTargetAtTime(part.pan,audio.currentTime,.24);
      });
    }
  }
  function densityText(){
    const n=playing?displayDensity:density;
    $('density').textContent='每小节采用 '+n+' 个节奏位置'+(playing && n!==density?'　/　下一小节 '+density+' 个':'');
  }
  function showPattern(n,step,place=$('geography').value==='responsive'?terrain:null){
    displayDensity=n;cells.forEach((cell,i)=>{cell.className=[rhythmHit(i,n,place)?'hit':'',i===step?'now':''].join(' ');});densityText();
  }
  function tone(out,at,midi,duration,level,type='sine',ratio=1,attack=.012,hold=0,vibrato=0) {
    const oscillator=audio.createOscillator(),amp=audio.createGain();
    oscillator.type=type;oscillator.frequency.value=440*2**((midi-69)/12)*ratio;
    amp.gain.setValueAtTime(.0001,at);amp.gain.exponentialRampToValueAtTime(level,at+attack);
    if(hold>0)amp.gain.setValueAtTime(level,at+attack+hold);
    amp.gain.exponentialRampToValueAtTime(.0001,at+duration);
    oscillator.connect(amp).connect(out);oscillator.start(at);oscillator.stop(at+duration+.01);
    if(vibrato){
      const lfo=audio.createOscillator(),depth=audio.createGain();
      lfo.frequency.value=5.1;depth.gain.setValueAtTime(0,at);
      depth.gain.linearRampToValueAtTime(vibrato,at+duration*.42);
      lfo.connect(depth).connect(oscillator.detune);lfo.start(at);lfo.stop(at+duration+.01);
      lfo.onended=()=>{lfo.disconnect();depth.disconnect();};
    }
    oscillator.onended=()=>{oscillator.disconnect();amp.disconnect();};
  }
  function landscapeNote(style,out,at,midi,duration,level){
    const hz=440*2**((midi-69)/12);
    if(style==='bowed'){
      const ring=duration+.55;
      tone(out,at,midi,ring*.83,level*.32,'sine',2.54,.09,ring*.22,3);
      tone(out,at,midi,ring,level*.80,'sine',1,ring*.29,ring*.23,4);
      tone(out,at+.035,midi,ring*.91,level*.23,'sine',1.006,ring*.33,ring*.16);
      return;
    }
    const carrier=audio.createOscillator(),amp=audio.createGain();
    const nodes=[carrier,amp];
    carrier.frequency.value=hz;
    let length=duration;
    amp.gain.setValueAtTime(.0001,at);
    if(style==='swell'){
      const filter=audio.createBiquadFilter();
      carrier.type='sawtooth';filter.type='lowpass';filter.Q.value=.8;
      filter.frequency.setValueAtTime(hz*.85,at);
      filter.frequency.exponentialRampToValueAtTime(hz*4.6,at+length*.53);
      filter.frequency.exponentialRampToValueAtTime(hz*.94,at+length);
      carrier.connect(filter).connect(amp);nodes.push(filter);
      amp.gain.linearRampToValueAtTime(level*.90,at+length*.25);
      amp.gain.setValueAtTime(level*.80,at+length*.68);
    }else if(style==='dew'){
      length=Math.min(duration+.32,1.45);
      const mod=audio.createOscillator(),depth=audio.createGain();
      mod.frequency.value=hz*1.97;
      depth.gain.setValueAtTime(hz*2.6,at);
      depth.gain.exponentialRampToValueAtTime(hz*.026,at+.19);
      mod.connect(depth).connect(carrier.frequency);carrier.connect(amp);
      mod.start(at);mod.stop(at+length);nodes.push(mod,depth);
      amp.gain.linearRampToValueAtTime(level*.86,at+.008);
      amp.gain.exponentialRampToValueAtTime(level*.44,at+.18);
    }else{
      // A short pitch drop and a separately damped rim give the pot its knock.
      length=Math.min(duration,.43);
      carrier.frequency.setValueAtTime(hz*1.48,at);
      carrier.frequency.exponentialRampToValueAtTime(hz,at+.053);
      carrier.connect(amp);amp.gain.linearRampToValueAtTime(level,at+.005);
      tone(out,at,midi,.084,level*.28,'triangle',2.67,.003);
    }
    amp.gain.exponentialRampToValueAtTime(.0001,at+length);
    amp.connect(out);carrier.start(at);carrier.stop(at+length+.01);
    carrier.onended=()=>nodes.forEach(node=>node.disconnect());
  }
  function sampledNote(out,at,midi,style,level){
    const key=style+':'+midi,fx=window.GlobeZzFX;
    if(!samples.has(key)){
      const p=instruments[style],frequency=440*2**((midi-69)/12);
      const params=[1,0,frequency,p.attack,.035,p.release,p.shape,p.curve];
      params[17]=p.sustain;params[18]=p.decay;
      const data=fx.buildSamples(...params),buf=audio.createBuffer(1,data.length,fx.sampleRate);
      if(p.partial){
        const [ratio,level,release]=p.partial;
        const transient=fx.buildSamples(level,0,frequency*ratio,.003,0,release);
        for(let i=0;i<Math.min(data.length,transient.length);i++)data[i]=(data[i]+transient[i])*.85;
      }
      buf.copyToChannel(data,0);samples.set(key,buf);
    }
    const src=audio.createBufferSource(),gain=audio.createGain();
    src.buffer=samples.get(key);gain.gain.value=level;
    src.connect(gain).connect(out);src.start(at);
    src.onended=()=>{src.disconnect();gain.disconnect();};
  }
  const lines=[[0,2,1,2],[0,1,2,3],[2,1,0,1],[0,3,2,1]];
  function chordTone(degree,octave=0){
    const voice=degree%4;
    return chord.notes[upperColour && voice===3 ? 4 : voice]+12*(Math.floor(degree/4)+octave);
  }
  function playHarmony(at,index){
    const s=index%8, preset=$('oceanPreset').value;
    const glass=preset==='glass', felt=preset==='felt';
    const offshore=barTerrain==='water',coastal=barTerrain==='shore';
    if(barScene||offshore||coastal){
      let accent=barScene?.seaNotes.find(([position])=>position===index%16);
      if(offshore){
        const notes=barScene?.seaNotes;
        const colour=notes?notes[(Math.floor(index/16)+barVariant)%notes.length][1]:0;
        accent=index%16===9+barVariant%5?[s,(barContour[1]+colour)%5]:null;
      }
      if(coastal && (s===2||s===5))accent=[s,barContour[s===2?0:2]];
      if(accent){
        const length=stepTime*(felt?1.6:glass?2.5:4);
        if(voiceNames[preset])landscapeNote(preset,seaOutput,at,chordTone(accent[1],1),length,.066);
        else tone(seaOutput,at,chordTone(accent[1],1),length,.080,
          preset==='strings'?'triangle':'sine',1,felt?.012:Math.min(.19,length*.22));
      }
    }
    if(s===0 && (!offshore||index%16===0)){
      const duration=stepTime*(offshore?13:3.2+5.2*ocean);
      const attack=felt ? .03 : .31;
      const hold=duration*(felt ? .26 : .48);
      // Open root and fifth share the exact harmonic clock with both ensembles.
      for(const degree of [0,2]){
        const midi=chordTone(degree,offshore&&degree===0?-1:0);
        if(voiceNames[preset]){
          landscapeNote(preset,seaOutput,at,midi,duration,.112);
        }else if(preset==='organ'){
          for(const [ratio,level] of [[1,.072],[2,.041],[3,.026]]){
            tone(seaOutput,at,midi,duration,level,'sine',ratio,.045,duration*.68);
          }
        }else if(preset==='choir'){
          tone(seaOutput,at,midi,duration,.053,'triangle',.998,.33,duration*.36,6);
          tone(seaOutput,at,midi,duration,.040,'triangle',1.003,.39,duration*.33,9);
          tone(seaOutput,at,midi,duration*.8,.018,'sine',4,.29);
        }else{
          tone(seaOutput,at,midi,duration,.094,glass||felt?'sine':'triangle',1,attack,hold);
          if(glass)tone(seaOutput,at,midi+12,duration*.68,.022,'sine',1,.12);
        }
      }
    }
    if(s===4 && ocean<.88){
      tone(seaOutput,at,chordTone(1,1),.65+1.5*ocean,.077*(1-ocean),'sine',1,.08);
    }
    if(s===6 && ocean<.55){
      tone(seaOutput,at,chordTone(3,1),.55,.06*(1-ocean),'triangle',1,.035);
    }
  }
  function landNote(out,at,midi,style,level){
    if(voiceNames[style])landscapeNote(style,out,at,midi,stepTime*1.8,level);
    else sampledNote(out,at,midi,style,level);
  }
  function playLand(at,index,events){
    const step=index%8,bar=Math.floor(index/8),style=$('landPreset').value;
    if(!rhythmHit(step,barDensity,barTerrain))return;
    sections.land.forEach((part,role)=>{
      if(part.mass<.005)return;
      const out=partOutputs.land[role].gain,degree=scoreDegrees.land[role];
      const phrase=lines[role],position=(Math.floor(step/2)+bar%2)%4;
      if(barTerrain==='ensemble' && step!==0 && (role+step+bar)%3===0)return;
      let movement=barTier===0 ? (step===0?0:2) : phrase[position];
      let octave=role===0?0:1;
      if(barTerrain){
        const pos=(step+bar+role)%4;
        movement=barContour[pos];
        if(barTerrain==='interior')octave=step===0?-1:0;
        if(barTerrain==='shore')octave=step%2?1:0;
      }
      const midi=chordTone((degree+movement)%4,octave);
      const level=.17+.06*part.colour;
      landNote(out,at,midi,style,level);
      if(barTier>=1 && step===0){
        tone(out,at,chordTone(0),stepTime*(2.6+ocean),.055,'triangle',1,.06,.32);
      }
      if(barTier>=2 && step===4){
        // When the marked voices answer, the ensemble answers them on the offbeat.
        const reply=leadActivity>.55 ? 3 : 1;
        landNote(out,at+stepTime/2,chordTone((degree+reply)%4,1),style,.13);
      }
      if(barTier===3 && (step+role)%4===3){
        landNote(out,at+stepTime/2,chordTone((degree+2)%4,role===0?0:1),style,.15);
      }
      events.push({id:part.leader.id,lane:'plainNote',text:roleNames[role]+' · '+noteName(midi)});
    });
  }
  const airyStyles=new Set(['celesta','glassHarp','halo']);
  function airyNote(style,out,at,midi,level,duration,colour){
    if(style==='celesta'){
      // The struck bar's upper partial damps quickly; the resonator rings on.
      tone(out,at,midi,duration+.32,level*.86,'sine',1,.007);
      tone(out,at,midi,.23,level*(.23+.13*colour),'sine',2.74,.003);
      tone(out,at+stepTime*.5,midi,duration*.8,level*.18,'sine',2,.025);
    }else if(style==='glassHarp'){
      const swell=duration+.64;
      tone(out,at,midi,swell,level*.64,'sine',1,.22,swell*.17);
      tone(out,at+.045,midi,swell,level*.38,'sine',1.004,.28,swell*.19);
      tone(out,at,midi,swell*.78,level*(.12+.16*colour),'sine',2,.27);
    }else{
      const swell=duration+.8;
      tone(out,at,midi-12,swell,level*.6,'triangle',1,.28,swell*.24,7);
      tone(out,at+.055,midi-12,swell,level*.44,'sine',2.003,.32,swell*.18,9);
      tone(out,at+.09,midi-12,swell*.85,level*(.16+.15*colour),'sine',3,.27,swell*.13,5);
      tone(out,at+.13,midi-12,swell*.73,level*.10,'sine',5,.23,0,4);
    }
  }
  function leadNote(out,at,midi,level,duration,colour){
    const style=$('leadPreset').value;
    if(voiceNames[style]){
      landscapeNote(style,out,at,midi,duration,level);
    }else if(airyStyles.has(style)){
      airyNote(style,out,at,midi,level,duration,colour);
    }else if(style==='harp'){
      sampledNote(out,at,midi,'harp',level*1.4);
      sampledNote(out,at,midi+12,'harp',level*(.15+.35*colour));
    }else if(style==='violin'){
      tone(out,at,midi,duration,level*.67,'triangle',1,.095,duration*.37,16);
      tone(out,at,midi,duration*.94,level*(.15+.13*colour),'sine',2,.12,duration*.31,16);
    }else if(style==='trumpet'){
      for(const [ratio,amplitude] of [[1,.63],[2,.36],[3,.20],[5,.13]]){
        tone(out,at,midi-12,duration*.72,level*amplitude,'sine',ratio,.035*ratio,duration*.09);
      }
    }else if(style==='reed'){
      tone(out,at,midi-12,duration,level,'triangle',1,.07,duration*.24);
      tone(out,at,midi-12,duration*.84,level*(.13+.18*colour),'sine',3,.08);
    }else{
      tone(out,at,midi,duration,level);
      tone(out,at,midi,duration*.57,level*(.19+.34*colour),'sine',2.01);
    }
  }
  function playLead(at,index,events){
    const bar=Math.floor(index/8);
    const offset=barTerrain==='shore'?2:barTerrain==='ensemble'?barVariant%4:0;
    const position=(index+16-offset)%16,step=position%8;
    const motif=barScene?.leadNotes.find(([s])=>s===position);
    sections.lead.forEach((part,role)=>{
      if(part.mass<.005)return;
      const out=partOutputs.lead[role].gain;
      const theme=scoreDegrees.lead[role];
      const degree=barTerrain?(theme+barContour[(bar+Math.floor(step/2))%4])%4:theme;
      const call=barScene?!!motif:step===0 || step===3;
      const answer=step===4 || step===6,counter=[0,2,5,7].includes(step);
      const answerMix=Math.min(1,part.answer/part.mass);
      const counterMix=Math.min(1,part.counter/part.mass);
      const duration=.64+.48*ocean;
      let label='';
      if(call){
        const midi=chordTone((degree+(motif?motif[1]:step===3?2:0))%4,barTerrain==='interior'?1:2);
        leadNote(out,at,midi,.155,duration,part.colour);label='动机';
      }
      if(answer && answerMix>.012){
        const midi=chordTone((degree+(step===4?1:bar%2?0:3))%4,2);
        leadNote(out,at,midi,.15*answerMix,duration*.75,part.colour);label='应答';
      }
      if(counter && counterMix>.012){
        const midi=chordTone((degree+lines[role][(step+bar)%4])%4,1);
        leadNote(out,at,midi,.16*counterMix,duration*1.25,part.colour);label=label?'双声':'副旋律';
      }
      if(label)events.push({id:part.leader.id,lane:'bellNote',text:label+' · '+part.leader.name});
    });
  }
  function extraNote(layer,at,degree,level){
    if(!layer.on)return;
    const style=layer.select.value,out=layer.output,midi=chordTone(degree,1);
    if(voiceNames[style]){
      landscapeNote(style,out,at,style==='swell'?midi-12:midi,stepTime*2.8,level);
    }else if(airyStyles.has(style)){
      airyNote(style,out,at,midi,level,stepTime*2.5,.55);
    }else if(style==='flute'){
      tone(out,at,midi,stepTime*5.9,level*.8,'sine',1,.24,stepTime*2.35);
      tone(out,at,midi,stepTime*4.9,level*.21,'sine',2,.31,stepTime*1.73);
    }else if(style==='viola'){
      tone(out,at,midi-12,stepTime*2.52,level,'triangle',1,.15,stepTime*.82);
      tone(out,at,midi-12,stepTime*2.1,level*.30,'sine',2.004,.15,stepTime*.6);
    }else if(style!=='off'){
      sampledNote(out,at,style==='bass'?midi-24:midi,style,level*1.9);
    }
  }
  // Each layer has a two-bar phrase. Positions are eighth notes and pitches
  // are chord degrees, so both layers follow the live harmonic progression.
  const extraPhrases={
    rise:{
      ocean:[[[3,0],[6,1]],[[10,2],[14,3]]],
      land:[[[0,0],[4,1],[9,3],[12,0]],[[3,1],[6,2],[11,3],[14,4]]],
      lead:[[[0,0],[3,1],[6,2],[10,1],[14,3]],[[4,2],[5,3],[8,4],[12,3],[15,2]]]
    },
    turn:{
      ocean:[[[1,2],[7,0]],[[11,3],[15,1]]],
      land:[[[1,0],[6,2],[9,1],[13,0]],[[3,3],[7,1],[10,2],[15,1]]],
      lead:[[[1,3],[4,1],[7,2],[11,0],[14,1]],[[3,2],[6,0],[9,3],[12,2],[15,1]]]
    }
  };
  let barPhrase='original';
  function playAdditions(at,index){
    if(barTerrain==='water'){
      // Leave room around the bass pedal. Both selected layers still get a turn.
      const offbeat=barPhrase==='turn',rising=barPhrase==='rise';
      if(index%16===(offbeat?3:4)+barVariant%3)extraNote(additions.ocean[0],at,barContour[0],.10);
      if(index%16===(offbeat?13:14))extraNote(additions.ocean[1],at,barContour[3]+(rising?4:0),.080);
    }
    if(barPhrase!=='original'){
      for(const [track,phrases] of Object.entries(extraPhrases[barPhrase])){
        if(track==='ocean' && barTerrain==='water')continue;
        phrases.forEach((notes,i)=>{
          const layer=additions[track][i];
          if(!layer.on)return;
          const note=notes.find(([position])=>position===index%16);
          if(note)extraNote(layer,at,note[1],i===0?.115:.096);
        });
      }
      return;
    }
    const step=index%8,bar=Math.floor(index/8);
    // Over open ocean leave space between the slow call and its higher answer.
    if(barTerrain!=='water'){
      if(bar%2===0 && step===4)extraNote(additions.ocean[0],at,bar%4===0?2:0,.115);
      if(bar%2===1 && step===0)extraNote(additions.ocean[1],at,3,.092);
    }
    if(step===0 || step===5)extraNote(additions.land[0],at,step===0?0:2,.115);
    if(step===2 || step===7)extraNote(additions.land[1],at,step===2?1:3,.096);
    if(step===2 || step===6)extraNote(additions.lead[0],at,step===2?1:3,.115);
    if(step===1 || step===5)extraNote(additions.lead[1],at,step===1?2:0,.096);
  }
  function schedule(at,index){
    const s=index%8,events=[];
    if(s===0){
      const mode=$('phraseMode').value;
      barPhrase=mode==='cycle'?['rise','turn','original'][Math.floor(index/16)%3]:mode;
      barScene=soundscapes[activeScene];
      barTerrain=$('geography').value==='responsive'?terrain:null;
      barVariant=barTerrain==='water'?basin:(dominant?.seed??0)%contours.length;
      barContour=contours[barVariant%contours.length];
      let chordSpan=barScene?.bars??2;
      if(barTerrain==='water')chordSpan=Math.max(4,chordSpan);
      if(barTerrain==='ensemble')chordSpan=1;
      const chordIndex=Math.floor(index/(8*chordSpan))+(barTerrain?barVariant:0);
      if(barScene){
        const progression=barScene.progression;
        const name=progression[chordIndex%progression.length];
        chord={name,notes:palette[name]};
      }else chord=chords[chordIndex%chords.length];
      upperColour=leadActivity>.55 || (ocean>.65 && landPresence>1.5);
      barDensity=density;barTier=landTier;
      scoreDegrees={land:sections.land.map(v=>v.degree),lead:sections.lead.map(v=>v.degree)};
    }
    playHarmony(at,index);playLand(at,index,events);playLead(at,index,events);playAdditions(at,index);
    if(!attached)displayQueue.push({at,s,n:barDensity,place:barTerrain,events});
  }
  function pump(){
    if(!playing)return;
    const hidden=document.hidden;
    if(attached && !hidden && performance.now()-lastSample>=120)sampleFront(performance.now());
    const now=audio.currentTime;
    if(nextTime<now-.02){const missed=Math.ceil((now+.025-nextTime)/stepTime);tick+=missed;nextTime+=missed*stepTime;}
    // Hidden tabs can service timers only once a second. Queue audio ahead
    // on its own clock, and discard visual cues that have already sounded.
    if(hidden)while(displayQueue.length && displayQueue[0].at<=now)displayQueue.shift();
    const horizon=hidden?1.8:.13;
    while(nextTime<now+horizon){schedule(Math.max(nextTime,now+.002),tick++);nextTime+=stepTime;}
  }
  function runClock(){
    clearInterval(timer);pump();
    timer=setInterval(pump,document.hidden?250:25);
  }
  function stop(){
    playing=false;clearInterval(timer);displayQueue=[];flashes=[];
    seaOutput=null;partOutputs.land=[];partOutputs.lead=[];
    for(const track of Object.keys(buses))delete buses[track];
    if(master && audio){const old=master;old.gain.setTargetAtTime(.0001,audio.currentTime,.018);setTimeout(()=>old.disconnect(),220);}
    $('play').textContent='▶ 开始试听';$('status').textContent='试听已停止';
    $('plainNote').textContent='等待起奏';$('bellNote').textContent=lit.length?'等待起奏':'等待点亮';
    showPattern(density,-1);dirty=true;
  }
  let startRequest=0;
  $('play').onclick=async()=>{
    if(playing){stop();return;}
    const request=++startRequest;
    $('play').disabled=true;
    try{
      audio ||= new (window.AudioContext||window.webkitAudioContext)();await audio.resume();
      if(request!==startRequest)return;
      master=audio.createGain();master.gain.value=.84;
      const limiter=audio.createDynamicsCompressor();limiter.threshold.value=-10;limiter.ratio.value=6;
      master.connect(limiter).connect(audio.destination);
      for(const track of Object.keys(choices)){buses[track]=audio.createGain();buses[track].gain.value=0;buses[track].connect(master);}
      if(attached)sampleFront(performance.now());
      else if(!sampled){project();sample(.12);}
      setLevels();connectParts();
      playing=true;tick=0;nextTime=audio.currentTime+.06;barDensity=density;
      $('status').textContent='试听中 · 下方显示最近奏响的国家';$('play').textContent='■ 停止试听';
      runClock();
    }catch{stop();$('status').textContent='无法启动音频，请检查浏览器声音权限后再试。';}
    finally{$('play').disabled=false;}
  };
  document.addEventListener('visibilitychange',()=>{
    lastFrame=0;
    if(!playing)return;
    if(!document.hidden){
      while(displayQueue.length && displayQueue[0].at<=audio.currentTime)displayQueue.shift();
      flashes=[];
    }
    runClock();
  });
  window.addEventListener('pagehide',()=>{
    startRequest++;
    if(playing)stop();
    if(attached){
      $('musicToggle').classList.remove('on');$('musicToggle').setAttribute('aria-pressed','false');
      $('musicToggle').setAttribute('aria-label','开启音乐');$('viewer-play').textContent='播放音乐';
    }
  });
  function frame(now){
    const dt=lastFrame?Math.min((now-lastFrame)/1000,.1):0;lastFrame=now;
    if(zoom!==targetZoom){
      zoom+=(targetZoom-zoom)*(1-Math.exp(-dt/.10));
      if(Math.abs(zoom-targetZoom)<.002)zoom=targetZoom;
      radius=baseRadius*zoom;dirty=true;
      $('zoomLevel').textContent=Number(zoom.toFixed(1))+'×';
    }
    if(spin && !pointer)turn(dt*orbitalSpeed/zoom,0);
    if(now-lastDraw>=31){
      if(dirty){project();dirty=false;}
      if(now-lastSample>=115){sample(Number.isFinite(lastSample)?(now-lastSample)/1000:.115);lastSample=now;}
      while(playing && displayQueue.length && displayQueue[0].at<=audio.currentTime){
        const beat=displayQueue.shift();showPattern(beat.n,beat.s,beat.place);
        for(const e of beat.events){
          if(!audible(e.lane==='bellNote'?'lead':'land'))continue;
          $(e.lane).textContent=e.text;flashes.push({id:e.id,end:now+230});
        }
      }
      paint(now);lastDraw=now;
    }
    requestAnimationFrame(frame);
  }
  if(attached){
    const toggle=$('musicToggle');
    const panelPlay=$('viewer-play');
    panelPlay.onclick=toggle.onclick=async()=>{
      panelPlay.disabled=toggle.disabled=true;
      try{
        await $('play').onclick();
        toggle.setAttribute('aria-pressed',String(playing));toggle.classList.toggle('on',playing);
        toggle.setAttribute('aria-label',playing?'关闭音乐':'开启音乐');
        panelPlay.textContent=playing?'暂停音乐':'播放音乐';
        if(!playing && $('status').textContent.includes('无法'))toggle.title=$('status').textContent;
      }finally{panelPlay.disabled=toggle.disabled=false;}
    };
  }else requestAnimationFrame(frame);
})();
