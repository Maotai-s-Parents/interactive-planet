/* =========================================================
   星球画板 · Earth Painter
   WebGL 折射球壳 + 纯色政区拼片 + Canvas 2D 涂鸦与兼容渲染
   无任何外部依赖
   ========================================================= */
(function () {
  'use strict';
  const workspace=window.EarthWorkspace;
  if(workspace?.role==='music')return;

  var D2R = Math.PI / 180, R2D = 180 / Math.PI, TAU = Math.PI * 2;
  var flatEdition = document.documentElement.dataset.edition === 'flat';

  /* ---------------- DOM ---------------- */
  var canvas = document.getElementById('stage');
  var ctx = canvas.getContext('2d');
  var base = document.createElement('canvas');
  var bctx = base.getContext('2d');
  var inlays = document.createElement('canvas');
  var inlayCtx = inlays.getContext('2d');
  var starCv = document.createElement('canvas');
  var tipEl = document.getElementById('tip');

  /* ---------------- 视图状态 ---------------- */
  var S = {
    lon: 100, lat: 22,
    zoom: 1,
    spin: true,
    grid: false,
    showNames: false,
    tool: 'hand',
    color: '#ff5470',
    brush: 7,
    brushKind: 'ink',
    hover: -1,
    fills: Object.create(null),
    strokes: [],
    draft: null,
    labels: [],                      // {id,owner,lon,lat,c,text,t}
    marks: Object.create(null),      // countryIndex -> 标记人数
    marksBy: Object.create(null),    // countryIndex -> [用户名...]
    marksMine: Object.create(null),  // countryIndex -> true（我标记过）
    taper: true                      // 笔锋（真实压力优先，没有压力用速度）
  };

  /* 多指 / 手势 */
  var pointers = Object.create(null);   // pointerId -> {x, y}
  var pinch = null;                      // {d0, z0}

  function pinchCount() {
    var n = 0;
    for (var k in pointers) n++;
    return n;
  }
  function pinchDist() {
    var ids = Object.keys(pointers);
    if (ids.length < 2) return 0;
    var a = pointers[ids[0]], b = pointers[ids[1]];
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  var W = 0, H = 0, DPR = 1, cx = 0, cy = 0, R = 400, baseR = 400;
  var MAX_ZOOM = 14;              // 最大放大倍率
  var baseDirty = true;
  var needRender = true;
  var mouse = { x: -999, y: -999, over: false };
  var spaceDown = false;

  /* 协作层（collab.js）挂载点 */
  var HOOKS = null;
  var EXT_HIST = false;
  var STR_BY_ID = Object.create(null);
  var strokeSeq = 0;
  function newStrokeId() {
    strokeSeq++;
    return 'k' + Date.now().toString(36) + '-' + strokeSeq.toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }
  function mySid() {
    return (window.GP && window.GP.owner) || 'me';
  }

  /* 能不能在星球上留下痕迹：单机模式永远可以；
     协作模式下要登录且在白名单里（否则弹登录框） */
  function writable() {
    if (!HOOKS) return true;
    if (!HOOKS.canWrite) return true;
    if (HOOKS.canWrite()) return true;
    if (HOOKS.requestIdentity) HOOKS.requestIdentity();
    return false;
  }

  /* 相机基向量: C=朝向观察者, RV=屏幕右, UV=屏幕上 */
  var C = [1, 0, 0], RV = [0, 0, 1], UV = [0, 1, 0];

  /* ---------------- 世界数据 ---------------- */
  var PALETTE = ['#469fdb','#e88eaf','#e6b454','#ba69a5','#9c86d6','#63c7c2',
    '#e99075','#a2cda4','#637bc5','#7bd4c2','#d9b891','#d997c7','#80c5e6',
    '#efd986','#a7c5ad','#dc8e9b','#9ad8dd','#bab0dc'];
  var COUNTRIES = [];
  var borderCurves, builtSmoothness = -1, builtGeneralization = -1, builtRadius = -1, builtStraight, builtAngle;

  function buildWorld() {
    var raw = (window.WORLD_DATA && window.WORLD_DATA.countries) || [];
    if (!borderCurves) borderCurves = flatEdition ? window.prepareBorderCurves(raw,material.generalization) : window.prepareCrystalBoundaries(raw);
    builtGeneralization = material.generalization;
    builtRadius = material.turnRadius;
    builtStraight = material.straightCut;
    builtAngle = material.turnAngle;
    if (flatEdition) borderCurves.setGeneralization(builtGeneralization);
    else borderCurves.setRadius(builtRadius,builtStraight,builtAngle);
    projectedView = '';
    COUNTRIES.length = 0;
    builtSmoothness = material.smoothness;
    for (var i = 0; i < raw.length; i++) {
      var d = raw[i];
      var co = {
        name: d.n, cn: d.cn || '', colorIdx: d.c | 0, unclaimed: !!d.u,
        rings: [], sc: null, rstart: null, rcount: null,
        n: 0, vis: false, bbox: null,
        lx: 0, ly: 0, lz: -1, labPx: 0
      };
      var total = 0, bestArea = -1, bestRing = null;
      var rings = d.r;
      for (var j = 0; j < rings.length; j++) {
        var flat = borderCurves.ring(rings[j], builtSmoothness / 100);
        var m = flat.length / 2;
        if (m < 3) continue;
        var xyz = new Float32Array(m * 3);
        var sx = 0, sy = 0, sz = 0;
        var ax = 0, ay = 0, az = 0;
        for (var k = 0; k < m; k++) {
          var lon = flat[k * 2] * D2R, lat = flat[k * 2 + 1] * D2R;
          var cl = Math.cos(lat);
          var X = cl * Math.cos(lon), Y = Math.sin(lat), Z = cl * Math.sin(lon);
          xyz[k * 3] = X; xyz[k * 3 + 1] = Y; xyz[k * 3 + 2] = Z;
        }
        // Keep label anchors and culling centres independent of arc tessellation.
        var reference = rings[j], originalCount = reference.length / 2;
        for (var k = 0; k < originalCount; k++) {
          var lon = reference[k * 2] * D2R, lat = reference[k * 2 + 1] * D2R;
          var cl = Math.cos(lat);
          var X = cl * Math.cos(lon), Y = Math.sin(lat), Z = cl * Math.sin(lon);
          sx += X; sy += Y; sz += Z;
          var k2 = (k + 1) % originalCount;
          var lon2 = reference[k2 * 2] * D2R, lat2 = reference[k2 * 2 + 1] * D2R;
          var cl2 = Math.cos(lat2);
          var X2 = cl2 * Math.cos(lon2), Y2 = Math.sin(lat2), Z2 = cl2 * Math.sin(lon2);
          ax += Y * Z2 - Z * Y2;
          ay += Z * X2 - X * Z2;
          az += X * Y2 - Y * X2;
        }
        var area = Math.sqrt(ax * ax + ay * ay + az * az) / 2;
        var sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1;
        var cxx = sx / sl, cyy = sy / sl, czz = sz / sl;
        var minDot = 1;
        for (var q = 0; q < m; q++) {
          var dd = xyz[q * 3] * cxx + xyz[q * 3 + 1] * cyy + xyz[q * 3 + 2] * czz;
          if (dd < minDot) minDot = dd;
        }
        if (minDot < -1) minDot = -1;
        if (minDot > 1) minDot = 1;
        var ring = {
          xyz: xyz, n: m, xyzF: xyz, nF: m, xyzC: null, nC: 0,
          cx: cxx, cy: cyy, cz: czz,
          sinR: Math.sqrt(Math.max(0, 1 - minDot * minDot)),
          rad: Math.acos(minDot), area: area
        };
        // 粗档几何：直接来自数据（同样由共享弧线简化而来，邻国之间不会裂缝）
        if (flatEdition && flat === d.r[j] && d.rc && d.rc[j]) {
          var flatC = d.rc[j];
          var mC = flatC.length >> 1;
          if (mC >= 3 && mC !== m) {
            var xyzC = new Float32Array(mC * 3);
            for (var q3 = 0; q3 < mC; q3++) {
              var lonC = flatC[q3 * 2] * D2R, latC = flatC[q3 * 2 + 1] * D2R;
              var clC = Math.cos(latC);
              xyzC[q3 * 3] = clC * Math.cos(lonC);
              xyzC[q3 * 3 + 1] = Math.sin(latC);
              xyzC[q3 * 3 + 2] = clC * Math.sin(lonC);
            }
            ring.xyzC = xyzC;
            ring.nC = mC;
          }
        }
        co.rings.push(ring);
        total += m;
        if (area > bestArea) { bestArea = area; bestRing = ring; }
      }
      co.sc = new Float32Array(total * 2);
      co.rstart = new Int32Array(co.rings.length);
      co.rcount = new Int32Array(co.rings.length);
      co.labV = bestRing ? [bestRing.cx, bestRing.cy, bestRing.cz] : [0,0,0];
      co.labRad = bestRing ? bestRing.rad : 0;
      COUNTRIES.push(co);
    }
    buildDrawOrder();
    LOD_COARSE = false;
  }

  /* 政区按地图顺序绘制，未归属区域最后绘制。 */
  var DRAW_ORDER = [];
  var LOD_COARSE = false;

  /* 缩小时切粗档几何（帧率），放大时用精细档（边界细节） */
  function applyLOD() {
    var want = R < baseR * 1.5;
    if (want === LOD_COARSE) return;
    LOD_COARSE = want;
    for (var i = 0; i < COUNTRIES.length; i++) {
      var rs = COUNTRIES[i].rings;
      for (var j = 0; j < rs.length; j++) {
        var r = rs[j];
        if (want && r.xyzC) { r.xyz = r.xyzC; r.n = r.nC; }
        else { r.xyz = r.xyzF; r.n = r.nF; }
      }
    }
    baseDirty = true;
  }

  var priorityIndex = -1;

  function buildDrawOrder() {
    DRAW_ORDER = [];
    
    priorityIndex = -1;
    for (var i = 0; i < COUNTRIES.length; i++) {
      if (COUNTRIES[i].name === window.planetMapProfile.priority) { priorityIndex = i; }
      else if (!COUNTRIES[i].unclaimed) DRAW_ORDER.push(i);
    }
    // 叠加区域依地图的绘制优先级覆盖相邻面。
    for (var u = 0; u < COUNTRIES.length; u++) if (COUNTRIES[u].unclaimed) DRAW_ORDER.push(u);
    if (priorityIndex >= 0) DRAW_ORDER.push(priorityIndex);
  }

  /* 对指定叠加区域做镂空裁剪，避免相邻面的高亮覆盖其轮廓。 */
  function clipOutsidePriority(g) {
    var co = priorityIndex >= 0 ? COUNTRIES[priorityIndex] : null;
    if (!co || !co.vis) return false;
    g.beginPath();
    g.rect(0, 0, W, H);
    for (var ri = 0; ri < co.rings.length; ri++) {
      var cnt = co.rcount[ri];
      if (cnt < 3) continue;
      var s = co.rstart[ri];
      g.moveTo(co.sc[s * 2], co.sc[s * 2 + 1]);
      for (var k = 1; k < cnt; k++) g.lineTo(co.sc[(s + k) * 2], co.sc[(s + k) * 2 + 1]);
      g.closePath();
    }
    g.clip('evenodd');
    return true;
  }

  /* ---------------- 尺寸 / 渐变 ---------------- */
  var G = {};

  var frameLimit=240,pixelPercent=0,antiAlias='off',motionScale=true,capture=null,nextFrameAt=0;
  const displayKey=workspace?'xilanPainter.local.display.'+workspace.role:'xilanPainter.display.v1';
  function savedDisplay(render){
    try{
      if(workspace?.role==='visual')return null;
      const saved=JSON.parse(window.planetPreferences.getItem(displayKey));
      if(!window.PlanetStudio && workspace?.role==='front' && saved?.baseline!==JSON.stringify(render || null))return null;
      return saved;
    }catch{return null;}
  }
  function bindRenderSettings(){
    const fps=document.getElementById('frameLimit'),scale=document.getElementById('pixelScale');
    const aa=document.getElementById('antiAlias'),motion=document.getElementById('motionScale');
    try{
      const saved=savedDisplay(workspace?.read('visual')?.render);
      if(Number.isInteger(saved?.fps) && saved.fps>=1 && saved.fps<=240)frameLimit=saved.fps;
      if([...scale.options].some(o=>+o.value===saved?.scale))pixelPercent=saved.scale;
      if(['off','fxaa','ssaa'].includes(saved?.aa))antiAlias=saved.aa;
      if(typeof saved?.motion==='boolean')motionScale=saved.motion;
    }catch{}
    aa.value=antiAlias;motion.checked=motionScale;
    aa.onchange=()=>{antiAlias=aa.value;baseDirty=needRender=true;save();};
    motion.onchange=()=>{motionScale=motion.checked;baseDirty=needRender=true;save();};
    fps.value=frameLimit;scale.value=pixelPercent;
    function save(){
      if(workspace?.role==='visual')return;
      const baseline=workspace?JSON.stringify(workspace.read('visual')?.render || null):undefined;
      try{window.planetPreferences.setItem(displayKey,JSON.stringify({fps:frameLimit,scale:pixelPercent,aa:antiAlias,motion:motionScale,baseline}));}catch{}
    }
    fps.onchange=()=>{
      if(fps.value!=='' && fps.validity.valid){frameLimit=fps.valueAsNumber;nextFrameAt=0;save();}
      fps.value=frameLimit;
    };
    fps.onkeydown=e=>{if(e.key==='Enter')fps.blur();};
    scale.onchange=()=>{pixelPercent=+scale.value;resize();save();};
  }
  function resize() {
    W = window.innerWidth || document.documentElement.clientWidth;
    H = window.innerHeight || document.documentElement.clientHeight;
    const requested=pixelPercent?pixelPercent/100:Math.min(window.devicePixelRatio || 1,2);
    DPR=Math.min(requested,startupScale,Math.sqrt(16777216/(W*H)),8192/Math.max(W,H));
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    document.getElementById('renderPixels').textContent='画布 '+canvas.width+' × '+canvas.height+' 像素';
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    base.width = canvas.width;
    base.height = canvas.height;
    inlays.width = canvas.width;
    inlays.height = canvas.height;
    inlayCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    bctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    // 把球体放在不被顶栏 / 底部工具坞遮住的区域中央
    const panel = document.getElementById('materialPanel');
    const panelTop = W <= 720 && !panel.hidden ? panel.getBoundingClientRect().top - 8 : Infinity;
    const framing = parent.crystalFraming(panelTop);
    cx = framing.cx;
    cy = framing.cy;
    baseR = framing.baseRadius;
    R = baseR * S.zoom;
    buildStars();
    buildGradients();
    baseDirty = true;
    needRender = true;
  }

  // 旋钮只控制显示。房间里的笔迹、国家填色和标记仍使用原有数据。
  var materialDefaults = { transmission: 100, reflection: 100, roughness: 0, depth: 100, tone: 85, stars: 100, ior: 46, dispersion: 100, rounding: 30, smoothness: 81, generalization: 37, turnRadius: 50 };
  if(flatEdition)materialDefaults.seam=52;
  else Object.assign(materialDefaults,{ior:1.40,tone:100,stars:200,turnAngle:90,rounding:100,
    markCurve:window.MarkLight.defaults(),panelEast:0,panelNorth:-66,panelGap:10,markChroma:80,markEdge:100,relief:10,flare:100,flareSize:160,reflection:50,sky:'silver',lighting:4,roomPreset:'whisky',straightCut:true});
  var material=Object.assign({},materialDefaults);
  function shellIor(){return material.ior;}
  if(!flatEdition)material.roomLights=window.roomPresetLights(materialDefaults.roomPreset);
  var roomUI=null,markTestUI=null,lastCountry=-1;
  function canTestMarks(){
    return !flatEdition && ((HOOKS && HOOKS.isAdmin?.()) || (!HOOKS && (location.protocol==='file:' || document.documentElement.dataset.edition==='standalone')));
  }
  function defaultTestCountry(){
    if(lastCountry>=0 && !COUNTRIES[lastCountry]?.unclaimed)return lastCountry;
    const centre=pickCountry(cx,cy);
    if(centre>=0 && !COUNTRIES[centre].unclaimed)return centre;
    return COUNTRIES.reduce((best,c,i)=>!c.unclaimed && c.labPx>(COUNTRIES[best]?.labPx||0)?i:best,priorityIndex>=0?priorityIndex:0);
  }
  function setCountryView(ci){
    const v=COUNTRIES[ci].labV;S.spin=false;syncChips();
    window.GP.setView(Math.atan2(v[2],v[0])*R2D,Math.asin(v[1])*R2D,S.zoom);
  }
  function openMarkTest(ci,n){
    if(!canTestMarks())return;
    if(document.getElementById('materialPanel').hidden)document.getElementById('btnMaterial').click();
    document.getElementById('markSettings').open=true;
    markTestUI.open(ci,n);
  }

  var materialKey=flatEdition?'xilanPainter.flat.v1':'xilanPainter.crystal.v10';
  var optics = null, skyVersion = 0, projectedView = '';
  var settleAt = 0, settleTimer = 0, exporting = false;
  function zoomGesture() {
    settleAt = performance.now() + 140;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(function () { baseDirty = needRender = true; }, 155);
  }
  var lensStars = document.createElement('canvas');
  var glossMap = document.createElement('canvas');
  var stars = [];
  var lastRoughness = -1;

  function buildGradients() {
    if (flatEdition) return;
    var ocean = ctx.createRadialGradient(cx - R * .20, cy - R * .30, 0, cx, cy, R * 1.2);
    ocean.addColorStop(0, '#52768b');
    ocean.addColorStop(.55, '#2b485d');
    ocean.addColorStop(1, '#162f47');
    G.ocean = ocean;
    var shade = ctx.createRadialGradient(cx - R * .22, cy - R * .28, R * .09, cx, cy, R);
    shade.addColorStop(0, 'rgba(0,2,10,0)');
    shade.addColorStop(.52, 'rgba(0,2,10,.03)');
    shade.addColorStop(.84, 'rgba(0,3,12,.29)');
    shade.addColorStop(1, 'rgba(0,2,8,.62)');
    G.shade = shade;
    var lip = ctx.createRadialGradient(cx, cy, R * .987, cx, cy, R * 1.017);
    lip.addColorStop(0, 'rgba(166,202,239,0)');
    lip.addColorStop(.38, 'rgba(94,132,160,.15)');
    lip.addColorStop(.76, 'rgba(67,92,117,.24)');
    lip.addColorStop(.94, 'rgba(211,232,255,.68)');
    lip.addColorStop(1, 'rgba(211,232,255,0)');
    G.shellEdge = lip;
    buildLensStars();
  }

  // A reflection map in camera space: sample two elongated studio lights with
  // the reflection vector, then strengthen grazing reflections (Fresnel).
  let glossPixels;
  function buildGloss() {
    if (lastRoughness === material.roughness) return;
    lastRoughness = material.roughness;
    var size = 512, rough = material.roughness / 100;
    glossMap.width = glossMap.height = size;
    var g = glossMap.getContext('2d'), pixels = g.createImageData(size, size);
    var data = pixels.data;
    var width = .045 + .26 * rough, height = .28 + .25 * rough;
    for (var y = 0; y < size; y++) {
      var ny = (y + .5) * 2 / size - 1;
      for (var x = 0; x < size; x++) {
        var nx = (x + .5) * 2 / size - 1;
        var nz2 = 1 - nx * nx - ny * ny;
        if (nz2 <= 0) continue;
        var nz = Math.sqrt(nz2), rx = 2 * nz * nx, ry = 2 * nz * ny, rz = 2 * nz2 - 1;
        var u = (rx + .66) * .83 - (ry + .63) * .55;
        var v = (rx + .66) * .55 + (ry + .63) * .83;
        var key = Math.exp(-Math.pow(u / width, 4) - Math.pow(v / height, 4)) * Math.max(0, rz + .48);
        var edge = Math.pow(1 - nz, 4);
        var bounce = Math.exp(-Math.pow((rx - .72) / (.08 + rough * .15), 2) - Math.pow((ry - .48) / .48, 2)) * Math.max(0, -rz);
        var skyRibbon = Math.exp(-Math.pow((rx + .12) / .52, 2) - Math.pow((ry + .77) / (.055 + rough * .12), 2)) * Math.max(0, -rz);
        var alpha = Math.min(1, key * (1.30 - rough) + bounce * .62 + edge * .97 + skyRibbon * .62);
        var idx = (y * size + x) * 4;
        data[idx] = 184 + 71 * Math.min(1,key + bounce * .9);
        data[idx + 1] = 216 + 39 * Math.min(1,key);
        data[idx + 2] = 255;
        data[idx + 3] = Math.round(alpha * 255);
      }
    }
    glossPixels=data;g.putImageData(pixels, 0, 0);
  }

  function drawStar(g, x, y, star, scale) {
    var radius = star.r * scale;
    g.fillStyle = 'rgba(' + star.rgb + ',' + star.a + ')';
    g.beginPath(); g.arc(x, y, radius, 0, TAU); g.fill();
    if (star.bright) {
      g.globalAlpha = .22;
      g.fillRect(x - radius * 2.8, y - .35, radius * 5.6, .7);
      g.fillRect(x - .35, y - radius * 2.8, .7, radius * 5.6);
      g.globalAlpha = 1;
    }
  }

  // Cache distant dust and emission separately from the adjustable point stars.
  var galaxyPlate,galaxyKey;
  function galacticLatitude(u,warm){
    return warm ? .85-.76*u+.042*Math.sin(7*u) : .12+.69*u+.045*Math.sin(6*u);
  }
  function drawGalaxy(g,sky){
    const warm=sky==='amber';
    const w=Math.max(2,Math.min(1000,Math.ceil(W*.85))),h=Math.max(2,Math.round(w*H/Math.max(W,1)));
    const key=[w,h,sky].join('/');
    if(galaxyKey!==key){
      galaxyPlate=document.createElement('canvas');galaxyPlate.width=w;galaxyPlate.height=h;
      const ctx=galaxyPlate.getContext('2d'),img=ctx.createImageData(w,h);
      function hash(x,y){
        let n=Math.imul(x,374761393)+Math.imul(y,668265263);
        n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;
      }
      function noise(x,y){
        const i=Math.floor(x),j=Math.floor(y);
        let f=x-i,t=y-j;f=f*f*(3-2*f);t=t*t*(3-2*t);
        const a=hash(i,j),b=hash(i+1,j),c=hash(i,j+1),d=hash(i+1,j+1);
        return (a+(b-a)*f)*(1-t)+(c+(d-c)*f)*t;
      }
      const aspect=w/h;
      for(let x=0;x<w;x++){
        const u=x/w,mid=galacticLatitude(u,warm),core=Math.exp(-(((u-(warm ? .76 : .23))/.24)**2));
        for(let y=0;y<h;y++){
          const v=y/h,off=v-mid;
          const i=(y*w+x)*4;img.data[i+3]=255;
          if(sky==='aurora'){
            const curtain=.25+.12*Math.sin(6*u+.65)+.035*Math.sin(19*u);
            const dy=v-curtain, folds=.3+.7*noise(135*u,4*v);
            const ribbon=Math.exp(-Math.abs(dy)/(dy<0?.085:.022))*folds;
            const fringe=Math.exp(-(((dy+.10)/.065)**2))*folds;
            img.data[i]=9*ribbon+16*fringe;
            img.data[i+1]=95*ribbon+6*fringe;
            img.data[i+2]=65*ribbon+29*fringe;
            continue;
          }
          if(sky==='nebula'){
            const X=(u-.76)*aspect,Y=v-.66;
            const coarse=noise(5*X+15,5*Y+3),grain=noise(24*X+coarse,24*Y);
            const rim=Math.hypot(X+.16*Y,Y*1.3)+.16*(coarse-.5);
            const shell=Math.exp(-(((rim-.31)/.105)**2))*(.18+.82*grain)*
              (.3+.7*Math.max(0,Math.min(1,.45+X-1.5*Y)));
            img.data[i]=100*shell;img.data[i+1]=29*shell;img.data[i+2]=64*shell;
            continue;
          }
          if(Math.abs(off)>.55)continue;
          const X=u*aspect,Y=v;
          const n=noise(4*X+8,4*Y+3),s=noise(15*X,15*Y),fine=noise(48*X,48*Y);
          const cloud=.53*n+.30*s+.17*fine;
          const warp=off+.105*(n-.5)+.04*(s-.5);
          const band=Math.exp(-((warp/(.086+.074*core))**2));
          const lane=Math.exp(-(((warp+.024*Math.sin(12*u)+.018*(fine-.5))/.022)**2));
          const filament=noise(105*X+2*s,86*Y+2*n);
          const grain=hash(x+501,y+807);
          const light=band*(.14+2.8*cloud**2.6)*(.70+core)*(1-.84*lane)*
            (.69+.37*filament+.30*grain)+(band*(1-lane))*Math.max(0,grain-.94)*2.5;
          const tint=warm?core:core*.2;
          img.data[i]=light*(47+64*tint);img.data[i+1]=light*(60+20*tint);img.data[i+2]=light*(85-35*tint);
        }
      }
      ctx.putImageData(img,0,0);galaxyKey=key;
    }
    g.drawImage(galaxyPlate,0,0,W,H);
  }
  function buildStars() {
    skyVersion++;
    starCv.width = canvas.width; starCv.height = canvas.height;
    var g = starCv.getContext('2d');
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    stars = [];
    if(material.sky==='void')return;
    var seed = 72919;
    function random() {
      seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const galaxy=material.sky==='silver' || material.sky==='amber',warm=material.sky==='amber';
    if(galaxy || material.sky==='aurora' || material.sky==='nebula')drawGalaxy(g,material.sky);
    var count = Math.round(Math.min(4200,W*H/1240)*material.stars/100);
    for (var i = 0; i < count; i++) {
      var x = W * random(), y = H * random(), magnitude = Math.pow(random(), 3);
      var hue = random();
      var star = { x:x, y:y, r:.28 + magnitude * .95, a:.22 + .76 * magnitude,
        rgb:hue < .13 ? '211,224,255' : hue < .22 ? '255,230,206' : '244,246,250',
        bright:magnitude > .96 };
      stars.push(star);
      drawStar(g, x, y, star, 1);
    }
    if(galaxy){
      // The random sequence for the band is independent of the field count.
      seed=warm?83413:19237;
      for(let i=0;i<count*3;i++){
        const u=random(),offset=Math.sqrt(-2*Math.log(Math.max(1e-9,random())))*Math.cos(TAU*random());
        const v=galacticLatitude(u,warm)+offset*(.036+.06*random());
        if(v<0 || v>1)continue;
        const star={x:u*W,y:v*H,r:.19+.58*random(),a:.15+.56*random(),
          rgb:warm?'255,228,206':'206,225,255',bright:false};
        stars.push(star);drawStar(g,star.x,star.y,star,1);
      }
    }
  }

  // Render transmitted starlight once per view size/zoom. Radial displacement
  // makes the ocean read as a curved lens when compared with the sky outside.
  function buildLensStars() {
    if (flatEdition || (optics && optics.ready)) return;
    lensStars.width = canvas.width; lensStars.height = canvas.height;
    var g = lensStars.getContext('2d');
    g.setTransform(DPR,0,0,DPR,0,0);
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i], dx = s.x - cx, dy = s.y - cy;
      var d = (dx * dx + dy * dy) / (R * R);
      if (d >= 1) continue;
      var bend = .78 + .22 * d;
      drawStar(g, cx + dx * bend, cy + dy * bend, s, 1.1);
    }
  }

  /* ---------------- 相机 ---------------- */
  function updateBasis() {
    var la = S.lon * D2R, ph = S.lat * D2R;
    var cp = Math.cos(ph), sp = Math.sin(ph);
    C[0] = cp * Math.cos(la); C[1] = sp; C[2] = cp * Math.sin(la);
    var rx = -C[2], ry = 0, rz = C[0];
    var rl = Math.sqrt(rx * rx + rz * rz) || 1;
    RV[0] = rx / rl; RV[1] = 0; RV[2] = rz / rl;
    UV[0] = RV[1] * C[2] - RV[2] * C[1];
    UV[1] = RV[2] * C[0] - RV[0] * C[2];
    UV[2] = RV[0] * C[1] - RV[1] * C[0];
  }

  function editableRadius(){return optics && optics.ready?R*(1+material.relief*.00045):R;}

  function screenToGeo(mx, my) {
    const faceR=editableRadius();
    var xv = (mx - cx) / faceR, yv = (cy - my) / faceR;
    var d2 = xv * xv + yv * yv;
    if (d2 > 1) return null;
    var zv = Math.sqrt(1 - d2);
    var px = RV[0] * xv + UV[0] * yv + C[0] * zv;
    var py = RV[1] * xv + UV[1] * yv + C[1] * zv;
    var pz = RV[2] * xv + UV[2] * yv + C[2] * zv;
    var lat = Math.asin(Math.max(-1, Math.min(1, py)));
    var lon = Math.atan2(pz, px);
    return [lon * R2D, lat * R2D];
  }

  var TMP = [0, 0, 0];
  function geoToXyz(lon, lat, out) {
    var la = lon * D2R, ph = lat * D2R, cl = Math.cos(ph);
    out[0] = cl * Math.cos(la); out[1] = Math.sin(ph); out[2] = cl * Math.sin(la);
    return out;
  }

  /* 经纬度 -> 屏幕坐标（不可见返回 null） */
  function geoScreen(lon, lat) {
    const faceR=editableRadius();
    var v = geoToXyz(lon, lat, [0, 0, 0]);
    var z = v[0] * C[0] + v[1] * C[1] + v[2] * C[2];
    if (z <= 0) return null;
    return [
      cx + faceR * (v[0] * RV[0] + v[1] * RV[1] + v[2] * RV[2]),
      cy - faceR * (v[0] * UV[0] + v[1] * UV[1] + v[2] * UV[2])
    ];
  }

  /* ---------------- 基础层 ---------------- */
  function mapOutline(g) {
    g.beginPath();
    g.arc(cx,cy,R,0,TAU);
  }
  function renderFlat(b) {
    b.drawImage(starCv,0,0,W,H);
    b.save();mapOutline(b);b.clip();
    b.fillStyle='rgba(14,28,42,'+(1-material.transmission/100)+')';b.fillRect(0,0,W,H);
    drawCountries(null);
    for (var i of DRAW_ORDER) {
      var co=COUNTRIES[i];
      if (!co.vis) continue;
      var hex=co.unclaimed?'#7e8692':S.fills[i] || PALETTE[co.colorIdx%PALETTE.length];
      b.fillStyle=hex;
      b.fill(co.face,'evenodd');
      if (material.tone<100) {
        b.fillStyle='rgba(0,0,0,'+(1-material.tone/100)+')';b.fill(co.face,'evenodd');
      }
      if (material.seam>0) {
        b.strokeStyle='rgba(14,22,33,.76)';b.lineJoin='round';
        b.lineWidth=material.seam*.019;b.stroke(co.face);
      }
      if (S.marks[i]) { b.strokeStyle='#ffe3a0';b.lineWidth=2;b.stroke(co.face); }
    }
    if (S.grid) drawGraticule(b);
    b.restore();mapOutline(b);b.lineWidth=.8;b.strokeStyle='#445665';b.stroke();
  }
  function renderBase() {
    var b = bctx;
    b.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (flatEdition) { renderFlat(b); return; }
    if (optics && optics.ready) {
      b.clearRect(0,0,W,H);
      var projection = [S.lon,S.lat,cx,cy,editableRadius(),W,H,LOD_COARSE,builtSmoothness,JSON.stringify(S.fills)].join('/');
      if (projectedView !== projection) {
        drawCountries(null);
        projectedView = projection;
      }
      optics.draw({w:W,h:H,x:cx,y:cy,r:R,dpr:DPR,fixedScale:pixelPercent!==0,antiAlias,motionScale,right:RV,up:UV,front:C,zoom:S.zoom,lon:S.lon,lat:S.lat,
        openingLamp:exporting?null:openingLamp,gesture:!exporting && (performance.now()<settleAt || inertia.on),
        spinning:!exporting && (S.spin || capture?.orbit), exporting:exporting,
        sky:starCv,skyVersion:skyVersion,countries:COUNTRIES,palette:PALETTE,fills:S.fills,markPowerAt:markPowerAt,material:material,shellIor:shellIor()});
      b.save(); b.beginPath(); b.arc(cx,cy,R,0,TAU); b.clip();
      if (S.grid) drawGraticule(b);
      b.restore();
      return;
    }
    projectedView = '';
    b.drawImage(starCv, 0, 0, W, H);

    updateBasis();

    b.save();
    b.beginPath(); b.arc(cx, cy, R, 0, TAU); b.clip();
    var transmission = material.transmission / 100;
    b.fillStyle = '#000'; b.fillRect(0, 0, W, H);
    b.globalAlpha = transmission;
    b.drawImage(lensStars, 0, 0, W, H);
    b.globalAlpha = 1 - transmission;
    b.fillStyle = G.ocean; b.fillRect(0, 0, W, H);
    // The far side is visible through open water, but has no labels or hit targets.
    if (transmission > 0) {
      b.globalAlpha = transmission * .16;
      drawCountries(b, true);
    }
    b.globalAlpha = 1;
    if (S.grid) drawGraticule(b);
    // The clear coat ends at the bevel; the political faces remain solid.
    b.fillStyle = G.shade;
    b.fillRect(0,0,W,H);
    if (material.reflection > 0) {
      buildGloss();
      b.globalAlpha = Math.min(1,material.reflection / 100);
      b.drawImage(glossMap,cx-R,cy-R,R*2,R*2);
      b.globalAlpha = 1;
    }
    inlayCtx.clearRect(0, 0, W, H);
    drawCountries(inlayCtx);
    b.filter = 'brightness(' + (.69 + material.tone * .0062) + ')';
    b.drawImage(inlays, 0, 0, W, H);
    b.filter = 'none';
    b.restore();
  }

  function drawGraticule(b) {
    var STEP = 2, lon, lat, pen, v, z, x, y;
    b.lineWidth = 0.8;
    b.strokeStyle = 'rgba(150,215,255,0.16)';
    for (lon = -180; lon < 180; lon += 30) {
      b.beginPath(); pen = false;
      for (lat = -90; lat <= 90; lat += STEP) {
        v = geoToXyz(lon, lat, TMP);
        z = v[0] * C[0] + v[1] * C[1] + v[2] * C[2];
        if (z > 0.002) {
          x = cx + R * (v[0] * RV[0] + v[1] * RV[1] + v[2] * RV[2]);
          y = cy - R * (v[0] * UV[0] + v[1] * UV[1] + v[2] * UV[2]);
          if (pen) b.lineTo(x, y); else { b.moveTo(x, y); pen = true; }
        } else pen = false;
      }
      b.stroke();
    }
    for (lat = -60; lat <= 60; lat += 30) {
      b.beginPath(); pen = false;
      for (lon = -180; lon <= 180; lon += STEP) {
        v = geoToXyz(lon, lat, TMP);
        z = v[0] * C[0] + v[1] * C[1] + v[2] * C[2];
        if (z > 0.002) {
          x = cx + R * (v[0] * RV[0] + v[1] * RV[1] + v[2] * RV[2]);
          y = cy - R * (v[0] * UV[0] + v[1] * UV[1] + v[2] * UV[2]);
          if (pen) b.lineTo(x, y); else { b.moveTo(x, y); pen = true; }
        } else pen = false;
      }
      b.stroke();
    }
    b.strokeStyle = 'rgba(150,215,255,0.26)';
    b.beginPath(); pen = false;
    for (lon = -180; lon <= 180; lon += STEP) {
      v = geoToXyz(lon, 0, TMP);
      z = v[0] * C[0] + v[1] * C[1] + v[2] * C[2];
      if (z > 0.002) {
        x = cx + R * (v[0] * RV[0] + v[1] * RV[1] + v[2] * RV[2]);
        y = cy - R * (v[0] * UV[0] + v[1] * UV[1] + v[2] * UV[2]);
        if (pen) b.lineTo(x, y); else { b.moveTo(x, y); pen = true; }
      } else pen = false;
    }
    b.stroke();
  }

  var borderW = 0.85;

  function drawCountries(b, farSide) {
    const faceR=editableRadius();
    var c0 = C[0], c1 = C[1], c2 = C[2];
    if (farSide) { c0 = -c0; c1 = -c1; c2 = -c2; }
    var r0 = RV[0], r1 = RV[1], r2 = RV[2];
    var u0 = UV[0], u1 = UV[1], u2 = UV[2];

    for (var oi = 0; oi < DRAW_ORDER.length; oi++) {
      var i = DRAW_ORDER[oi];
      var co = COUNTRIES[i];
      var rings = co.rings;
      var buf = co.sc;
      var n = 0, anyVis = false, hasPath = false;
      var minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;

      var face = new Path2D();
      for (var ri = 0; ri < rings.length; ri++) {
        var ring = rings[ri];
        var zc = ring.cx * c0 + ring.cy * c1 + ring.cz * c2;
        // 背面剔除
        if (zc < -ring.sinR) { co.rcount[ri] = 0; continue; }
        // 环在屏幕上的近似半径（投影上限）
        var rpx = faceR * (ring.sinR < 0.999 ? ring.sinR : 1) * 1.1 + 2;
        // 亚像素的小岛直接不画（放大后会重新出现）
        if (rpx < 1.4) { co.rcount[ri] = 0; continue; }
        // 屏幕外剔除（放大时特别有效）
        var pcx = cx + faceR * (ring.cx * r0 + ring.cy * r1 + ring.cz * r2);
        var pcy = cy - faceR * (ring.cx * u0 + ring.cy * u1 + ring.cz * u2);
        if (pcx + rpx < -6 || pcx - rpx > W + 6 || pcy + rpx < -6 || pcy - rpx > H + 6) {
          co.rcount[ri] = 0;
          continue;
        }
        var xyz = ring.xyz, cnt = ring.n;
        var start = n >> 1;
        var vis = false;
        var ldx = 1, ldy = 0;
        for (var k = 0; k < cnt; k++) {
          var X = xyz[k * 3], Y = xyz[k * 3 + 1], Z = xyz[k * 3 + 2];
          var z = X * c0 + Y * c1 + Z * c2;
          var xv = X * r0 + Y * r1 + Z * r2;
          var yv = X * u0 + Y * u1 + Z * u2;
          var sx, sy, dd;
          if (z >= 0) {
            vis = true;
            sx = cx + faceR * xv; sy = cy - faceR * yv;
            dd = Math.sqrt(xv * xv + yv * yv);
            if (dd > 1e-6) { ldx = xv / dd; ldy = yv / dd; }
          } else {
            dd = Math.sqrt(xv * xv + yv * yv);
            if (dd > 1e-6) { ldx = xv / dd; ldy = yv / dd; }
            sx = cx + faceR * ldx; sy = cy - faceR * ldy;
          }
          buf[n++] = sx; buf[n++] = sy;
          if (sx < minx) minx = sx; if (sx > maxx) maxx = sx;
          if (sy < miny) miny = sy; if (sy > maxy) maxy = sy;
        }
        co.rstart[ri] = start;
        if (!vis) { n = start * 2; co.rcount[ri] = 0; continue; }
        face.moveTo(buf[start * 2], buf[start * 2 + 1]);
        for (var pi = start * 2 + 2; pi < n; pi += 2) face.lineTo(buf[pi], buf[pi + 1]);
        face.closePath();
        hasPath = anyVis = true;
        co.rcount[ri] = (n >> 1) - start;
      }

      co.n = n >> 1;
      co.vis = anyVis && hasPath;
      co.bbox = [minx, miny, maxx, maxy];
      co.face = face;
      co.tint = co.unclaimed ? '#7e8692' : S.fills[i] || PALETTE[co.colorIdx % PALETTE.length];
      co.baseTint=co.tint;
      co.lit = !flatEdition && !co.unclaimed ? markPowerAt(i) : 0;
      if (b && co.lit) {
        let hex=co.tint.slice(1);
        if(hex.length===3)hex=hex.split('').map(c=>c+c).join('');
        const rgb=parseInt(hex,16), channels=[rgb>>16,(rgb>>8)&255,rgb&255];
        const peak=Math.max(...channels), strength=1-Math.exp(-co.lit*2);
        const saturation=peak?1-Math.min(...channels)/peak:0;
        const chroma=Math.min(material.markChroma/100,1/Math.max(.00001,saturation));
        co.tint='rgb('+channels.map(c=>{
          const tint=peak?1-(1-c/peak)*chroma:0;
          return Math.round(c+(255*tint-c)*strength);
        }).join(',')+')';
      }
      if (farSide && co.vis) {
        b.fillStyle = co.tint;
        b.fill(face, 'evenodd');
      }

      var lv = co.labV;
      var lz = lv[0] * c0 + lv[1] * c1 + lv[2] * c2;
      co.lz = lz;
      if (lz > 0) {
        co.lx = cx + faceR * (lv[0] * r0 + lv[1] * r1 + lv[2] * r2);
        co.ly = cy - faceR * (lv[0] * u0 + lv[1] * u1 + lv[2] * u2);
        co.labPx = Math.sin(Math.min(co.labRad, 1.4)) * faceR * (0.35 + 0.65 * lz);
      } else {
        co.labPx = 0;
      }
    }
    if (farSide || !b) return;
    // Inner faces lie on a smaller concentric sphere. Project the connecting
    // walls before the caps so shared borders never obscure a neighbouring cap.
    if (material.depth > 0) drawInlayWalls(b);
    for (var k = 0; k < DRAW_ORDER.length; k++) {
      var top = COUNTRIES[DRAW_ORDER[k]];
      if (top.vis) paintCountryFace(b, top);
    }
  }

  var wallAtlas = document.createElement('canvas');
  var wallCtx = wallAtlas.getContext('2d');

  // The shell cross sections are concentric: for an orthographic camera their
  // projected coordinates differ by a uniform scale about the sphere centre.
  // Batch the country silhouettes once, then composite slices back to front.
  function drawInlayWalls(g) {
    var inset = material.depth * .00093;
    var left = Math.max(0, Math.floor(cx - R)), top = Math.max(0, Math.floor(cy - R));
    // At high zoom an offscreen coast can enter the view on an inner slice.
    var margin = Math.ceil(Math.max(W, H) * inset);
    left -= margin; top -= margin;
    var width = Math.min(W, Math.ceil(cx + R)) + margin - left;
    var height = Math.min(H, Math.ceil(cy + R)) + margin - top;
    var scale = Math.min(DPR, 1.25);
    var w = Math.ceil(width * scale), h = Math.ceil(height * scale);
    if (wallAtlas.width !== w || wallAtlas.height !== h) {
      wallAtlas.width = w; wallAtlas.height = h;
    }
    var a = wallCtx;
    a.setTransform(scale,0,0,scale,-left * scale,-top * scale);
    a.clearRect(left, top, width + 1, height + 1);
    for (var i = 0; i < DRAW_ORDER.length; i++) {
      var co = COUNTRIES[DRAW_ORDER[i]];
      if (!co.vis) continue;
      a.fillStyle = co.tint; a.fill(co.face, 'evenodd');
    }
    a.globalCompositeOperation = 'source-atop';
    a.fillStyle = 'rgba(6,13,34,.43)'; a.fillRect(left,top,width,height);
    a.globalCompositeOperation = 'source-over';
    var slices = Math.min(56, Math.max(2, Math.ceil(Math.min(R,W) * inset / .9)));
    for (var layer = 0; layer < slices; layer++) {
      var s = 1 - inset * (1 - layer / slices);
      g.drawImage(wallAtlas,cx + (left - cx) * s,cy + (top - cy) * s,width * s,height * s);
    }
  }

  function paintCountryFace(g, co) {
    g.fillStyle=co.tint;
    if (co.lit) {
      const span=Math.max(3,co.labPx), v=co.labV;
      const lat=Math.asin(v[1]), lon=Math.atan2(v[2],v[0]), reach=Math.sin(Math.min(1.4,co.labRad));
      const point=geoScreen((lon+material.panelEast*.01*reach/Math.max(.05,Math.cos(lat)))*R2D,
        Math.max(-89.9,Math.min(89.9,(lat+material.panelNorth*.01*reach)*R2D)));
      const x=point?point[0]:co.lx, y=point?point[1]:co.ly;
      const field=g.createRadialGradient(x,y,0,x,y,span*(1.25+material.panelGap*.005));
      field.addColorStop(0,co.tint);
      field.addColorStop(.55,'color-mix(in srgb,'+co.tint+' 87%, '+co.baseTint+')');
      field.addColorStop(1,co.baseTint);
      g.fillStyle=field;
    }
    g.fill(co.face, 'evenodd');
    g.lineJoin = 'round';
    if (co.name === window.planetMapProfile.priority) {
      g.strokeStyle = co.tint;
      g.lineWidth = Math.min(7, Math.max(1, R * .0015));
      g.stroke(co.face);
    }
    g.strokeStyle = 'rgba(8,13,29,.70)';
    g.lineWidth = .5; g.stroke(co.face);
    if (co.lit && material.markEdge>0) {
      g.save();g.globalAlpha=Math.min(1,co.lit*material.markEdge/100);g.clip(co.face,'evenodd');g.shadowColor=g.strokeStyle=co.tint;
      g.shadowBlur=4+6*co.lit;g.lineWidth=1+2*co.lit;g.stroke(co.face);g.restore();
    }
    if (material.depth && material.reflection) {
      g.save(); g.clip(co.face, 'evenodd');
      g.translate(.55,.8);
      g.strokeStyle = 'rgba(230,247,255,' + material.reflection * .005 + ')';
      g.lineWidth = .45 + material.depth * .015; g.stroke(co.face);
      g.restore();
    }
  }
  /* ---------------- 涂鸦 ---------------- */
  function strokeAddPoint(st, lonlat) {
    st.pts.push(lonlat[0], lonlat[1]);
    st.n++;
    st._built = false;
  }

  function strokeXyz(st) {
    if (st._built && st._xyzN === st.n) return st._xyz;
    if (!st._xyz || st._xyz.length < st.n * 3) {
      st._xyz = new Float32Array(Math.max(64, st.n * 3 * 2));
    }
    var a = st._xyz, p = st.pts;
    for (var i = 0; i < st.n; i++) {
      var lon = p[i * 2] * D2R, lat = p[i * 2 + 1] * D2R, cl = Math.cos(lat);
      a[i * 3] = cl * Math.cos(lon);
      a[i * 3 + 1] = Math.sin(lat);
      a[i * 3 + 2] = cl * Math.sin(lon);
    }
    st._built = true;
    st._xyzN = st.n;
    return a;
  }

  function projectStroke(st) {
    const faceR=editableRadius();
    if (st.n < 1) return false;
    var a = strokeXyz(st);
    var n = st.n;
    if (!st._b || st._b.length < n * 3) {
      st._b = new Float32Array(n * 3 + 64);
      st._v = new Uint8Array(n + 8);
    }
    var b = st._b, v = st._v;
    var c0 = C[0], c1 = C[1], c2 = C[2];
    var r0 = RV[0], r1 = RV[1], r2 = RV[2];
    var u0 = UV[0], u1 = UV[1], u2 = UV[2];
    var any = false;
    for (var i = 0; i < n; i++) {
      var X = a[i * 3], Y = a[i * 3 + 1], Z = a[i * 3 + 2];
      var z = X * c0 + Y * c1 + Z * c2;
      var xv = X * r0 + Y * r1 + Z * r2;
      var yv = X * u0 + Y * u1 + Z * u2;
      if (z > 0) {
        b[i * 3] = cx + faceR * xv;
        b[i * 3 + 1] = cy - faceR * yv;
        var kp = (st.pw && st.pw[i] !== undefined) ? st.pw[i] / 255 : 1;
        b[i * 3 + 2] = Math.max(0.35, st.aw * faceR * z * kp);
        v[i] = 1; any = true;
      } else {
        v[i] = 0;
      }
    }
    return any;
  }

  /* 线宽量化分档：细线小步、粗线大步，兼顾笔锋平滑与绘制次数 */
  function quantW(v) {
    if (v < 1) v = 1;
    var q = v < 6 ? 0.5 : (v < 16 ? 1 : 2.5);
    return Math.max(1, Math.round(v / q) * q);
  }

  function drawStroke(g, st) {
    if (!projectStroke(st)) return;
    g.save();
    if (st.brushKind==='fiber') {
      // Cladding, coloured core and a narrow line of escaping light.
      g.shadowColor=st.col;
      g.shadowBlur=Math.min(14,Math.max(2,st.aw*editableRadius()*.6));
      drawStrokeLayer(g,st,1.8,st.col,.20);
      g.shadowBlur=0;
      drawStrokeLayer(g,st,1.08,st.col,.64);
      drawStrokeLayer(g,st,.55,st.col,1);
      drawStrokeLayer(g,st,.18,'#fffaf2',.88);
    } else if (st.brushKind==='engrave' || st.brushKind==='metal') {
      let lx=-.65,ly=-.76,lamp='#fff4df';
      if (material.lighting===4 && material.roomLights?.length) {
        const key=material.roomLights.reduce((a,b)=>a.power>=b.power?a:b);
        const len=Math.hypot(key.x,key.y);
        if (len>.01){lx=key.x/len;ly=-key.y/len;}
        lamp=key.color;
      }
      if (st.brushKind==='engrave') {
        // The recessed edge facing the key is in shadow; the opposite lip catches it.
        drawStrokeLayer(g,st,.82,'#17222f',.65,lx*.16,ly*.16);
        drawStrokeLayer(g,st,.66,lamp,.80,-lx*.21,-ly*.21);
        drawStrokeLayer(g,st,.48,st.col,.60);
      } else {
        const span=editableRadius();
        const stripe=g.createLinearGradient(cx-lx*span,cy-ly*span,cx+lx*span,cy+ly*span);
        stripe.addColorStop(0,'#19212b');stripe.addColorStop(.31,st.col);
        stripe.addColorStop(.47,lamp);stripe.addColorStop(.54,st.col);
        stripe.addColorStop(.71,'#39333a');stripe.addColorStop(.88,lamp);stripe.addColorStop(1,st.col);
        drawStrokeLayer(g,st,1,'#30272b',.94);
        drawStrokeLayer(g,st,.78,stripe,1);
        drawStrokeLayer(g,st,.19,lamp,.70,lx*.21,ly*.21);
      }
    } else drawStrokeLayer(g,st,1,st.col,1);
    g.restore();
  }

  function drawStrokeLayer(g,st,scale,colour,opacity,dx=0,dy=0) {
    const b=st._b,v=st._v,n=st.n;
    g.globalAlpha=opacity;
    g.strokeStyle=g.fillStyle=colour;
    g.lineCap=g.lineJoin='round';

    if (n === 1) {
      if (v[0]) { g.beginPath(); g.arc(b[0]+dx*b[2], b[1]+dy*b[2], Math.max(0.6, b[2] / 2)*scale, 0, TAU); g.fill(); }
      return;
    }

    var i = 0;
    while (i < n - 1) {
      if (!(v[i] && v[i + 1])) { i++; continue; }
      var qw = quantW((b[i * 3 + 2] + b[i * 3 + 5]) * 0.5);
      g.beginPath();
      g.moveTo(b[i*3]+dx*b[i*3+2], b[i*3+1]+dy*b[i*3+2]);
      var j = i;
      while (j < n - 1) {
        if (!(v[j] && v[j + 1])) break;
        var wj = quantW((b[j * 3 + 2] + b[j * 3 + 5]) * 0.5);
        if (wj !== qw) break;
        g.lineTo(b[j*3+3]+dx*b[j*3+5], b[j*3+4]+dy*b[j*3+5]);
        j++;
      }
      g.lineWidth = qw*scale;
      g.stroke();
      i = j > i ? j : i + 1;
    }
  }

  /* ---------------- 国家标记：多人累积发光 ---------------- */

  function markPowerAt(ci) {
    const real=S.marks[ci] || 0;
    const n=markTestUI?markTestUI.countFor(ci,real):real;
    return window.MarkLight.brightness(material.markCurve,n)/100;
  }

  function strokeCountryPath(g, co) {
    g.beginPath();
    for (var ri = 0; ri < co.rings.length; ri++) {
      var cnt = co.rcount[ri];
      if (cnt < 3) continue;
      var s = co.rstart[ri];
      g.moveTo(co.sc[s * 2], co.sc[s * 2 + 1]);
      for (var k = 1; k < cnt; k++) g.lineTo(co.sc[(s + k) * 2], co.sc[(s + k) * 2 + 1]);
      g.closePath();
    }
  }

  function drawHoverHighlight(g, hi) {
    var co = COUNTRIES[hi];
    if (!co || !co.vis) return;
    if (flatEdition) {
      g.save();g.strokeStyle='#fff';g.lineWidth=1.3;g.stroke(co.face);g.restore();return;
    }
    g.save();
    const clipped = priorityIndex >= 0 && hi !== priorityIndex && clipOutsidePriority(g);
    var p = new Path2D();
    for (var ri = 0; ri < co.rings.length; ri++) {
      var cnt = co.rcount[ri];
      if (cnt < 3) continue;
      var s = co.rstart[ri];
      p.moveTo(co.sc[s * 2], co.sc[s * 2 + 1]);
      for (var k = 1; k < cnt; k++) p.lineTo(co.sc[(s + k) * 2], co.sc[(s + k) * 2 + 1]);
      p.closePath();
    }
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 1.3;
    g.stroke(p);
    if (clipped) { strokeCountryPath(g, COUNTRIES[priorityIndex]); g.stroke(); }
    g.restore();
  }

  /* ---------------- 文字标注：小标签 + 聚合 ---------------- */
  var LABEL_LAYOUT = [];
  var LABEL_HOVER = -1;
  var labelPop = null, labelPopIdx = -1, labelInput = null, labelDraft = null;

  function layoutLabelPins() {
    var raw = [];
    for (var i = 0; i < S.labels.length; i++) {
      var l = S.labels[i];
      var s = geoScreen(l.lon, l.lat);
      if (!s) continue;
      if (s[0] < -30 || s[0] > W + 30 || s[1] < -30 || s[1] > H + 30) continue;
      raw.push({ x: s[0], y: s[1], items: [l] });
    }
    var res = [];
    for (var k = 0; k < raw.length; k++) {
      var it = raw[k], hit = null;
      for (var j = 0; j < res.length; j++) {
        var dx = res[j].x - it.x, dy = res[j].y - it.y;
        if (dx * dx + dy * dy < 36 * 36) { hit = res[j]; break; }
      }
      if (hit) {
        var c = hit.items.length;
        hit.x = (hit.x * c + it.x) / (c + 1);
        hit.y = (hit.y * c + it.y) / (c + 1);
        hit.items.push(it.items[0]);
      } else {
        res.push(it);
      }
    }
    return res;
  }

  function drawLabelPins(g) {
    LABEL_LAYOUT = layoutLabelPins();
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (var i = 0; i < LABEL_LAYOUT.length; i++) {
      var cl = LABEL_LAYOUT[i];
      var single = cl.items.length === 1;
      var hov = LABEL_HOVER === i;
      var r = single ? 9 : 11.5;
      g.beginPath();
      g.arc(cl.x, cl.y, r + (hov ? 1.4 : 0), 0, TAU);
      g.fillStyle = 'rgba(10,17,27,0.93)';
      g.shadowColor = 'rgba(0,0,0,0.6)';
      g.shadowBlur = 9;
      g.fill();
      g.shadowBlur = 0;
      g.lineWidth = single ? 1.8 : 2;
      g.strokeStyle = single
        ? (hov ? '#cdefff' : 'rgba(150,220,255,0.92)')
        : (hov ? '#ffeeb0' : 'rgba(255,209,102,0.95)');
      g.stroke();
      if (single) {
        g.fillStyle = hov ? '#eaf9ff' : '#9fe0ff';
        g.font = '700 10px system-ui,-apple-system,sans-serif';
        g.fillText('T', cl.x, cl.y + 0.5);
      } else {
        g.fillStyle = hov ? '#fff6d6' : '#ffe0a0';
        g.font = '700 11.5px system-ui,-apple-system,sans-serif';
        g.fillText(String(cl.items.length), cl.x, cl.y + 0.5);
      }
    }
    g.restore();
  }

  function pickLabelPin(mx, my, shrink) {
    for (var i = LABEL_LAYOUT.length - 1; i >= 0; i--) {
      var cl = LABEL_LAYOUT[i];
      var r = (cl.items.length > 1 ? 13 : 11) + 4 - (shrink || 0);
      if (r < 4) r = 4;
      var dx = cl.x - mx, dy = cl.y - my;
      if (dx * dx + dy * dy <= r * r) return i;
    }
    return -1;
  }

  function ensureLabelDOM() {
    if (!labelPop) {
      labelPop = document.createElement('div');
      labelPop.className = 'label-pop';
      labelPop.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      labelPop.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('.lp-del') : null;
        if (!b) return;
        removeLabel(b.getAttribute('data-id'), true);
      });
      document.body.appendChild(labelPop);
    }
    if (!labelInput) {
      labelInput = document.createElement('input');
      labelInput.className = 'label-input';
      labelInput.maxLength = 120;
      labelInput.setAttribute('placeholder', '写点什么 · 回车保存');
      labelInput.addEventListener('keydown', function (e) {
        e.stopPropagation();
        if (e.key === 'Enter') commitLabel();
        else if (e.key === 'Escape') cancelLabel();
      });
      labelInput.addEventListener('blur', function () {
        if (labelDraft) commitLabel();
      });
      document.body.appendChild(labelInput);
    }
  }

  function openLabelInput(pt) {
    ensureLabelDOM();
    var geo = screenToGeo(pt.x, pt.y);
    if (!geo) return;
    closeLabelPop();
    labelDraft = { lon: geo[0], lat: geo[1], c: pickCountry(pt.x, pt.y) };
    labelInput.value = '';
    var halfW = Math.min(160, W / 2 - 12);
    labelInput.style.left = Math.round(Math.min(Math.max(halfW, pt.x), W - halfW)) + 'px';
    labelInput.style.top = Math.round(Math.min(Math.max(48, pt.y - 8), H - 30)) + 'px';
    labelInput.classList.add('show');
    setTimeout(function () { if (labelInput) labelInput.focus(); }, 20);
  }

  function hideLabelInput() {
    labelDraft = null;
    if (!labelInput) return;
    labelInput.classList.remove('show');
    labelInput.blur();
  }

  function cancelLabel() { hideLabelInput(); }

  function commitLabel() {
    if (!labelInput || !labelDraft) { hideLabelInput(); return; }
    var text = (labelInput.value || '').trim();
    var d = labelDraft;
    hideLabelInput();
    if (!text) return;
    var l = {
      id: newStrokeId(), owner: mySid(),
      lon: d.lon, lat: d.lat, c: d.c,
      text: text.slice(0, 120), t: Date.now()
    };
    // 点在国家上时，标签一律收束到该国国土重心，避免同国多条标签散落各处
    if (d.c >= 0 && COUNTRIES[d.c]) {
      var v = COUNTRIES[d.c].labV;
      l.lat = Math.asin(Math.max(-1, Math.min(1, v[1]))) * R2D;
      l.lon = Math.atan2(v[2], v[0]) * R2D;
    }
    S.labels.push(l);
    if (HOOKS && HOOKS.labelAdd) HOOKS.labelAdd(l);
    needRender = true;
  }

  function removeLabel(id, notify) {
    for (var i = S.labels.length - 1; i >= 0; i--) {
      if (S.labels[i].id !== id) continue;
      var l = S.labels.splice(i, 1)[0];
      if (notify && HOOKS && HOOKS.labelDel) HOOKS.labelDel(l);
    }
    closeLabelPop();
    needRender = true;
  }

  function labelMeta(l) {
    var bits = [];
    if (l.c >= 0 && COUNTRIES[l.c]) bits.push(COUNTRIES[l.c].cn || COUNTRIES[l.c].name);
    if (l.t) {
      var dt = new Date(l.t);
      bits.push((dt.getMonth() + 1) + '/' + dt.getDate() + ' ' +
        ('0' + dt.getHours()).slice(-2) + ':' + ('0' + dt.getMinutes()).slice(-2));
    }
    var s = escapeHtml(bits.join(' · '));
    if (l.owner === mySid() || (HOOKS && HOOKS.isAdmin && HOOKS.isAdmin())) {
      s += ' <button class="lp-del" data-id="' + escapeHtml(l.id) + '">删除</button>';
    }
    return s;
  }

  function renderLabelPop() {
    var cl = LABEL_LAYOUT[labelPopIdx];
    if (!cl || !labelPop) return;
    var html = '';
    if (cl.items.length === 1) {
      html = '<div class="lp-text">' + escapeHtml(cl.items[0].text) + '</div>' +
        '<div class="lp-meta">' + labelMeta(cl.items[0]) + '</div>';
    } else {
      html = '<div class="lp-head">这里叠了 ' + cl.items.length + ' 条标注</div>';
      for (var i = 0; i < cl.items.length; i++) {
        var it = cl.items[i];
        html += '<div class="lp-item"><div class="lp-text">' + escapeHtml(it.text) +
          '</div><div class="lp-meta">' + labelMeta(it) + '</div></div>';
      }
    }
    labelPop.innerHTML = html;
  }

  function positionLabelPop() {
    if (labelPopIdx < 0 || !labelPop) return;
    var cl = LABEL_LAYOUT[labelPopIdx];
    if (!cl) { closeLabelPop(); return; }
    var w = labelPop.offsetWidth || 240;
    var h = labelPop.offsetHeight || 70;
    // 整块气泡都要在视口内：贴边也不裁切
    var half = Math.min(w / 2, W / 2 - 12);
    var x = Math.min(Math.max(12 + half, cl.x), W - 12 - half);
    var y = cl.y - 18 - h;
    if (y < 10) y = cl.y + 22;
    y = Math.max(10, Math.min(y, H - 12 - h));
    labelPop.style.left = Math.round(x) + 'px';
    labelPop.style.top = Math.round(y) + 'px';
  }

  function openLabelPop(idx) {
    ensureLabelDOM();
    labelPopIdx = idx;
    renderLabelPop();
    labelPop.classList.add('show');
    positionLabelPop();
  }

  function closeLabelPop() {
    labelPopIdx = -1;
    if (labelPop) labelPop.classList.remove('show');
  }

  /* ---------------- 管理员：按人删标记 ---------------- */
  var markPop = null, markPopC = -1, markPopPos = { x: 0, y: 0 };

  function ensureMarkPop() {
    if (markPop) return;
    markPop = document.createElement('div');
    markPop.className = 'label-pop mark-pop';
    markPop.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    markPop.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('.mp-del') : null;
      if(e.target.closest('.mp-test')){const ci=markPopC;closeMarkPop();openMarkTest(ci);return;}
      if (!b) return;
      removeMarkBy(markPopC, b.getAttribute('data-n'));
    });
    document.body.appendChild(markPop);
  }

  function renderMarkPop() {
    if (!markPop || markPopC < 0) return;
    var c = markPopC;
    var by = S.marksBy[c] || [];
    var co = COUNTRIES[c];
    var label = co ? (co.cn || co.name) : ('国家 ' + c);
    var html = '<div class="lp-head">' + escapeHtml(label) + ' · ' + by.length + ' 人标记</div>';
    if (!by.length) {
      html += '<div class="lp-meta">现在没有人标记这个国家</div>';
    } else {
      for (var i = 0; i < by.length; i++) {
        html += '<div class="mp-row"><span class="mp-name">' + escapeHtml(by[i]) +
          '</span><button class="lp-del mp-del" data-n="' + escapeHtml(by[i]) + '">删除</button></div>';
      }
    }
    if(canTestMarks())html+='<button type="button" class="lp-del mp-test">测试点亮次数</button>';
    markPop.innerHTML = html;
    positionMarkPop();
  }

  function positionMarkPop() {
    if (!markPop || markPopC < 0) return;
    var w = markPop.offsetWidth || 200, h = markPop.offsetHeight || 80;
    var half = Math.min(w / 2, W / 2 - 12);
    var x = Math.min(Math.max(12 + half, markPopPos.x), W - 12 - half);
    var y = markPopPos.y - 16 - h;
    if (y < 10) y = markPopPos.y + 22;
    y = Math.max(10, Math.min(y, H - 12 - h));
    markPop.style.left = Math.round(x) + 'px';
    markPop.style.top = Math.round(y) + 'px';
  }

  function openMarkPop(ci, pt) {
    ensureMarkPop();
    markPopC = ci;
    markPopPos = { x: pt.x, y: pt.y };
    renderMarkPop();
    markPop.classList.add('show');
  }

  function closeMarkPop() {
    markPopC = -1;
    if (markPop) markPop.classList.remove('show');
  }

  function removeMarkBy(ci, name) {
    var by = S.marksBy[ci] || [];
    var i = by.indexOf(name);
    if (i >= 0) by.splice(i, 1);
    if (by.length) {
      S.marks[ci] = by.length;
      S.marksBy[ci] = by;
    } else {
      delete S.marks[ci];
      delete S.marksBy[ci];
    }
    baseDirty = true;
    needRender = true;
    if (HOOKS && HOOKS.markRemove) HOOKS.markRemove(ci, name);
    renderMarkPop();
  }

  function toggleMark(ci) {
    if (ci < 0) return;
    var on = !S.marksMine[ci];
    if (on) {
      S.marks[ci] = (S.marks[ci] || 0) + 1;
      S.marksMine[ci] = true;
    } else {
      S.marks[ci] = Math.max(0, (S.marks[ci] || 0) - 1);
      delete S.marksMine[ci];
      if (!S.marks[ci]) delete S.marks[ci];
    }
    baseDirty = true;
    needRender = true;
    if (HOOKS && HOOKS.mark) HOOKS.mark(ci, on);
  }

  /* ---------------- 合成 ---------------- */
  function render() {
    if (builtAngle !== material.turnAngle || builtStraight !== material.straightCut || builtRadius !== material.turnRadius || builtSmoothness !== material.smoothness || builtGeneralization !== material.generalization) buildWorld();
    updateBasis();
    applyLOD();
    if (baseDirty) { renderBase(); baseDirty = false; }

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(base, 0, 0, W, H);
    if(openingLamp && !optics?.ready)parent.planetOpening.shadeCanvas(ctx,cx,cy,editableRadius(),openingLamp);

    ctx.save();
    ctx.beginPath();ctx.arc(cx,cy,editableRadius(),0,TAU);ctx.clip();

    var hov = S.hover;
    var hovValid = !optics?.ready && hov >= 0 && COUNTRIES[hov] && COUNTRIES[hov].vis;
    if (hovValid) drawHoverHighlight(ctx, hov);

    // Keep ink, labels and gestures on the editable face of the crystal.
    for (var i = 0; i < S.strokes.length; i++) drawStroke(ctx, S.strokes[i]);
    if (S.draft) drawStroke(ctx, S.draft);

    if (S.showNames) drawLabels(ctx);
    ctx.restore();
    if (!flatEdition && (!optics || !optics.ready)) {
      ctx.globalAlpha = Math.min(1,.38 + .62 * material.reflection / 100);
      ctx.fillStyle = G.shellEdge;
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.017, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 标签小圆点画在裁剪层之外：贴到球体边缘也不会被切掉
    drawLabelPins(ctx);

    if (labelPopIdx >= 0) positionLabelPop();

    if (mouse.over && (S.tool === 'brush' || S.tool === 'eraser') && !S.spin) {
      var rr = Math.max(2, S.brush / 2);
      ctx.beginPath();
      ctx.arc(mouse.x, mouse.y, rr + 2.5, 0, TAU);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(mouse.x, mouse.y, rr, 0, TAU);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  function drawLabels(g) {
    var list = [], i;
    for (i = 0; i < COUNTRIES.length; i++) {
      var co = COUNTRIES[i];
      if (!co.vis || co.labPx < 16 || co.lz < 0.20) continue;
      if (co.unclaimed) continue;
      list.push(co);
    }
    list.sort(function (a, b) { return b.labPx - a.labPx; });

    var placed = [];
    var fs = Math.max(9.5, Math.min(12.5, Math.sqrt(R) * 0.44));
    g.font = workspace?.role==='front'
      ? '700 '+fs.toFixed(1)+'px '+viewerFont
      : '600 '+fs.toFixed(1)+'px system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';

    for (var j = 0; j < list.length; j++) {
      var c = list[j];
      var label = document.documentElement.lang==='en' ? c.name : c.cn || c.name;
      var tw = g.measureText(label).width;
      // 标签比国土还宽就不画，避免较小政区标签糊成一片
      if (c.bbox) {
        var bbw = c.bbox[2] - c.bbox[0], bbh = c.bbox[3] - c.bbox[1];
        if (tw > Math.max(bbw, bbh) * 1.7 + 6) continue;
      }
      var rect = [c.lx - tw / 2 - 2, c.ly - fs * 0.7, tw + 4, fs * 1.4];
      var clash = false;
      for (var q = 0; q < placed.length; q++) {
        var o = placed[q];
        if (rect[0] < o[0] + o[2] && rect[0] + rect[2] > o[0] &&
            rect[1] < o[1] + o[3] && rect[1] + rect[3] > o[1]) { clash = true; break; }
      }
      if (clash) continue;
      placed.push(rect);

      var a = Math.min(1, c.labPx / 40) * Math.min(1, (c.lz - 0.20) / 0.34);
      if (a <= 0.03) continue;
      g.globalAlpha = a * 0.96;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(3,9,17,0.82)';
      g.strokeText(label, c.lx, c.ly);
      g.fillStyle = 'rgba(255,255,255,0.95)';
      g.fillText(label, c.lx, c.ly);
      g.globalAlpha = 1;
    }
  }

  /* ---------------- 命中测试 ---------------- */
  function pointInRing(px, py, buf, start, cnt) {
    var inside = false;
    var j = cnt - 1;
    for (var i = 0; i < cnt; i++) {
      var xi = buf[(start + i) * 2], yi = buf[(start + i) * 2 + 1];
      var xj = buf[(start + j) * 2], yj = buf[(start + j) * 2 + 1];
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) inside = !inside;
      j = i;
    }
    return inside;
  }

  function pickCountry(mx, my) {
    var best = -1, bestA = Infinity;
    for (var i = 0; i < COUNTRIES.length; i++) {
      var co = COUNTRIES[i];
      if (!co.vis || !co.bbox || co.unclaimed) continue;
      var bb = co.bbox;
      if (mx < bb[0] || mx > bb[2] || my < bb[1] || my > bb[3]) continue;
      var inside = false;
      for (var ri = 0; ri < co.rings.length; ri++) {
        var cnt = co.rcount[ri];
        if (cnt < 3) continue;
        if (pointInRing(mx, my, co.sc, co.rstart[ri], cnt)) inside = !inside;
      }
      if (inside) {
        var a = 0;
        for (var q = 0; q < co.rings.length; q++) a += co.rings[q].area;
        if (a < bestA) { bestA = a; best = i; }
      }
    }
    return best;
  }

  /* ---------------- 历史 ---------------- */
  var undoStack = [], redoStack = [];
  function snapshot() {
    return { strokes: S.strokes.slice(), fills: Object.assign({}, S.fills) };
  }
  function pushUndo() {
    if (EXT_HIST) return;
    undoStack.push(snapshot());
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
  }
  function restore(s) {
    S.strokes = s.strokes;
    S.fills = s.fills;
    baseDirty = true;
    needRender = true;
  }
  function undo() {
    if (EXT_HIST) { if (HOOKS && HOOKS.undo) HOOKS.undo(); return; }
    if (!undoStack.length) return;
    redoStack.push(snapshot());
    restore(undoStack.pop());
  }
  function redo() {
    if (EXT_HIST) { if (HOOKS && HOOKS.redo) HOOKS.redo(); return; }
    if (!redoStack.length) return;
    undoStack.push(snapshot());
    restore(redoStack.pop());
  }
  /* ---------------- 交互 ---------------- */
  var drag = null;
  var inertia = { vx: 0, vy: 0, on: false };

  function setTool(t) {
    S.tool = t;
    var els = document.querySelectorAll('.tool');
    for (var i = 0; i < els.length; i++) {
      var active = els[i].dataset.tool === t;
      els[i].classList.toggle('on', active);
      els[i].setAttribute('aria-pressed', String(active));
    }
    clearPendingTap();
    document.getElementById('brushOptions').hidden = t !== 'brush';
    canvas.className = { brush:'drawing', eraser:'erasing', fill:'filling' }[t] || '';
    if (labelDraft) cancelLabel();
    closeLabelPop();
    closeMarkPop();
    needRender = true;
  }

  function pointerPos(e) {
    var r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /* ---------- 双指缩放 ---------- */
  function commitDraftNow() {
    var st = S.draft;
    S.draft = null;
    if (!st || st.n < 2) return;
    st._built = false;
    S.strokes.push(st);
    if (HOOKS && HOOKS.strokeCommit) HOOKS.strokeCommit(st);
  }

  function startPinch() {
    // 第三根手指 / 已有笔画：收尾进入缩放
    if (S.draft) {
      if (S.draft.n >= 4) commitDraftNow(); else S.draft = null;
    }
    drag = null;
    inertia.on = false;
    if (labelDraft) cancelLabel();
    closeLabelPop();
    closeMarkPop();
    pinch = { d0: Math.max(14, pinchDist()), z0: S.zoom };
    needRender = true;
  }

  function updatePinch() {
    if (!pinch) return;
    var d = pinchDist();
    if (d < 14) return;
    var z = pinch.z0 * (d / pinch.d0);
    if (z < 0.62) z = 0.62;
    if (z > MAX_ZOOM) z = MAX_ZOOM;
    if (Math.abs(z - S.zoom) < 0.0015) return;
    S.zoom = z;
    if (S.spin && z>=2.6) { S.spin=false; syncChips(); }
    zoomGesture();
    R = baseR * z;
    buildGradients();
    baseDirty = true;
    needRender = true;
  }

  /* ---------- 笔锋：真实压力优先，没有压力就用速度 ---------- */
  function strokeAddWidth(st, e, px, py) {
    var w = 255;
    if (S.taper !== false) {
      var raw;
      if (e && e.pointerType === 'pen' && typeof e.pressure === 'number') {
        if (st._pwMode === undefined) {
          st._pwMode = 'pen';
          st._pMin = e.pressure;
          st._pMax = e.pressure;
        } else {
          if (e.pressure < st._pMin) st._pMin = e.pressure;
          if (e.pressure > st._pMax) st._pMax = e.pressure;
          // 采样一段时间后压力几乎不变 -> 这支笔不报压力，改用速度
          if (st._pwMode === 'pen' && st.n > 12 && (st._pMax - st._pMin) < 0.02) st._pwMode = 'speed';
        }
        if (st._pwMode === 'pen') {
          var pv = Math.max(0, Math.min(1, e.pressure));
          raw = 0.18 + 0.82 * Math.pow(pv, 0.65);
        }
      }
      if (raw === undefined) {
        var d = 0;
        if (st._lx !== undefined) {
          var dx = px - st._lx, dy = py - st._ly;
          d = Math.sqrt(dx * dx + dy * dy);
        }
        var s = Math.min(1, d / 17);
        raw = 1.02 - 0.5 * s;
      }
      st._lx = px; st._ly = py;
      if (st._pwLast !== undefined) raw = st._pwLast * 0.55 + raw * 0.45;
      st._pwLast = raw;
      w = Math.round(raw * 255);
      if (w < 40) w = 40;
      if (w > 255) w = 255;
    }
    if (!st.pw) st.pw = [];
    st.pw.push(w);
  }

  function onDown(e) {
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (pinchCount() >= 2) { clearPendingTap(); startPinch(); return; }

    if (e.button === 2 || e.button === 1 || spaceDown) { startRotate(e); return; }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    var p = pointerPos(e);

    // 画笔画布优先画画；其他工具下点标签小圆点 = 展开内容
    if (S.tool === 'hand') {
      startRotate(e, true);
      return;
    }
    if (S.tool === 'fill') {
      var pi = pickLabelPin(p.x, p.y);
      if (pi >= 0) { closeMarkPop(); openLabelPop(pi); return; }
      if (labelPopIdx >= 0) closeLabelPop();
    }
    if (markPopC >= 0) closeMarkPop();

    var geo = screenToGeo(p.x, p.y);
    if (!geo) { startRotate(e); return; }

    try { canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId); } catch (err) {}

    if (S.tool === 'brush') {
      if (!writable()) return;
      if (S.spin) { S.spin = false; syncChips(); }
      pushUndo();
      var st0 = {
        id: newStrokeId(), owner: mySid(),
        brushKind:S.brushKind, col: S.color, aw: Math.max(0.0008, S.brush / R),
        pts: [geo[0], geo[1]], n: 1
      };
      STR_BY_ID[st0.id] = st0;
      st0.pw = [];
      strokeAddWidth(st0, e, p.x, p.y);
      S.draft = st0;
      drag = { mode: 'draw', id: e.pointerId };
      if (HOOKS && HOOKS.strokeStart) HOOKS.strokeStart(st0);
      needRender = true;
    } else if (S.tool === 'eraser') {
      if (!writable()) return;
      pushUndo();
      drag = { mode: 'erase', id: e.pointerId, dirty: false };
      eraseAt(p.x, p.y);
    } else if (S.tool === 'fill') {
      if (!writable()) return;
      var ci = pickCountry(p.x, p.y);
      if (ci >= 0) {
        var prevFill = S.fills[ci];
        pushUndo();
        S.fills[ci] = S.color;
        if (HOOKS && HOOKS.fill) HOOKS.fill(ci, S.color, prevFill);
        baseDirty = true;
        needRender = true;
      }
    }
  }

  var pendingTap = null;
  function clearPendingTap() {
    if (pendingTap) clearTimeout(pendingTap.timer);
    pendingTap = null;
  }
  function singleTap(tap) {
    closeMarkPop(); closeLabelPop();
    if(tap.country>=0 && !COUNTRIES[tap.country].unclaimed){
      lastCountry=tap.country;
      if(markTestUI?.active){markTestUI.select(tap.country);return;}
    }
    if(markTestUI?.active)return;
    if (tap.pin >= 0) { openLabelPop(tap.pin); return; }
    if (tap.country < 0 || !writable()) return;
    if (HOOKS && HOOKS.isAdmin && HOOKS.isAdmin()) {
      openMarkPop(tap.country, tap.at);
    } else toggleMark(tap.country);
  }
  function finishTap(e) {
    const at=pointerPos(e), country=pickCountry(at.x,at.y);
    if (drag.secondTap) {
      if (writable()) openLabelInput(at);
      return;
    }
    const tap={at,country,pin:pickLabelPin(at.x,at.y),type:e.pointerType};
    pendingTap=tap;
    tap.timer=setTimeout(()=>{pendingTap=null;singleTap(tap);},350);
  }
  function startRotate(e, canTap=false) {
    let secondTap=false;
    if (pendingTap) {
      const first=pendingTap, at=pointerPos(e);
      secondTap=canTap && first.type===e.pointerType && Math.hypot(first.at.x-at.x,first.at.y-at.y)<=12;
      clearPendingTap();
      if (!secondTap && canTap) singleTap(first);
    }
    try { canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId); } catch (err) {}
    drag = {
      mode: 'rotate', id: e.pointerId, canTap, secondTap,
      x: e.clientX, y: e.clientY,
      vx: 0, vy: 0, t: performance.now()
    };
    inertia.on = false;
  }

  function onMove(e) {
    if (pointers[e.pointerId]) { pointers[e.pointerId].x = e.clientX; pointers[e.pointerId].y = e.clientY; }
    if (pinch) { updatePinch(); return; }

    var p = pointerPos(e);
    mouse.x = p.x; mouse.y = p.y;
    var inDisk = (p.x-cx)*(p.x-cx)+(p.y-cy)*(p.y-cy)<=editableRadius()**2;
    mouse.over = inDisk;

    if (drag && drag.id !== undefined && e.pointerId !== drag.id) return;

    if (drag && drag.mode === 'rotate') {
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (drag.canTap && Math.hypot(dx,dy) < 5) return;
      drag.canTap=false;
      drag.x = e.clientX; drag.y = e.clientY;
      var k = R2D / R;
      S.lon -= dx * k;
      S.lat += dy * k;
      zoomGesture();
      clampLat();
      var now = performance.now();
      var dt = Math.max(4, now - drag.t);
      drag.t = now;
      drag.vx = -dx * k / dt;
      drag.vy = dy * k / dt;
      baseDirty = true;
      needRender = true;
      return;
    }

    if (drag && drag.mode === 'draw') {
      var geo = screenToGeo(p.x, p.y);
      if (geo && S.draft && S.draft.n < 6000) {
        var lx = S.draft.pts[(S.draft.n - 1) * 2];
        var ly = S.draft.pts[(S.draft.n - 1) * 2 + 1];
        if (Math.abs(geo[0] - lx) + Math.abs(geo[1] - ly) > 0.05) {
          strokeAddPoint(S.draft, geo);
          strokeAddWidth(S.draft, e, p.x, p.y);
          if (HOOKS && HOOKS.strokePoint) HOOKS.strokePoint(S.draft);
          needRender = true;
        }
      }
      return;
    }

    if (drag && drag.mode === 'erase') { eraseAt(p.x, p.y); return; }

    // 标签小圆点的悬停态
    var ph = (S.tool === 'brush' || S.tool === 'eraser') ? -1 : pickLabelPin(p.x, p.y);
    if (ph !== LABEL_HOVER) {
      LABEL_HOVER = ph;
      needRender = true;
    }
    canvas.style.cursor = ph >= 0 ? 'pointer' : '';

    var h = -1;
    if (inDisk && (S.tool === 'fill' || S.tool === 'brush' || S.tool === 'hand')) {
      h = pickCountry(p.x, p.y);
    }
    if (h !== S.hover) {
      S.hover = h;
      updateTip();
    } else if (inDisk) {
      updateTipPos();
    }
    needRender = true;
  }

  function onUp(e) {
    delete pointers[e.pointerId];
    if (pinch) {
      if (pinchCount() < 2) { pinch = null; }
      needRender = true;
      return;
    }
    if (!drag || drag.id !== e.pointerId) return;
    var mode = drag.mode;
    if (mode === 'draw') {
      if (S.draft && S.draft.n >= 1) {
        S.draft._built = false;
        S.strokes.push(S.draft);
        if (HOOKS && HOOKS.strokeCommit) HOOKS.strokeCommit(S.draft);
      }
      S.draft = null;
    } else if (mode === 'erase') {
      if (!drag.dirty) { undoStack.pop(); }
    } else if (mode === 'rotate' && e.type !== 'pointercancel') {
      if (drag.canTap && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5) finishTap(e);
      if (Math.abs(drag.vx) > 0.00010 || Math.abs(drag.vy) > 0.00010) {
        inertia.vx = drag.vx * 0.55; inertia.vy = drag.vy * 0.55; inertia.on = true;
      }
    }
    drag = null;
    needRender = true;
  }

  function clampLat() {
    if (S.lat > 85) S.lat = 85;
    if (S.lat < -85) S.lat = -85;
    if (S.lon > 180) S.lon -= 360;
    if (S.lon < -180) S.lon += 360;
  }

  function eraseAt(mx, my) {
    var hit = -1, blocked = false;
    for (var i = S.strokes.length - 1; i >= 0; i--) {
      var st = S.strokes[i];
      if (!projectStroke(st)) continue;
      var b = st._b, v = st._v, n = st.n;
      var touched = false;
      for (var k = 0; k < n; k++) {
        if (!v[k]) continue;
        var rad = b[k * 3 + 2] * 0.5 + 5;
        var dx = b[k * 3] - mx, dy = b[k * 3 + 1] - my;
        if (dx * dx + dy * dy <= rad * rad) { touched = true; break; }
      }
      if (!touched) continue;
      if (HOOKS && HOOKS.canErase && !HOOKS.canErase(st)) { blocked = true; continue; }
      hit = i;
      break;
    }
    if (hit >= 0) {
      var gone = S.strokes[hit];
      S.strokes.splice(hit, 1);
      if (gone) delete STR_BY_ID[gone.id];
      if (drag) drag.dirty = true;
      if (HOOKS && HOOKS.erase) HOOKS.erase([gone]);
      needRender = true;
    } else if (blocked && HOOKS && HOOKS.denied) {
      HOOKS.denied('别人的笔迹擦不掉，只能擦自己的');
    }
  }

  /* ---------------- 提示 ---------------- */
  function updateTip() {
    if (S.hover < 0) { tipEl.classList.remove('show'); return; }
    var co = COUNTRIES[S.hover];
    var cn = document.documentElement.lang==='en' ? co.name : co.cn || co.name;
    var en = co.cn && cn!==co.name ? co.name : '';
    var n = S.marks[S.hover] | 0;
    var badge = n > 0
      ? '<em>' + n + ' 人标记' + (S.marksMine[S.hover] ? '（含你）' : '') + '</em>'
      : (S.tool === 'hand' ? '<em>单击点亮</em>' : '');
    tipEl.innerHTML = '<b>' + escapeHtml(cn) + '</b>' +
      (en ? '<span>' + escapeHtml(en) + '</span>' : '') + badge;
    tipEl.classList.add('show');
    updateTipPos();
  }
  function updateTipPos() {
    if (S.hover < 0) return;
    tipEl.style.left = mouse.x + 'px';
    tipEl.style.top = mouse.y + 'px';
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ---------------- 主循环 ---------------- */
  const spinDegreesPerSecond=1.9;
  var lastT = performance.now();
  let openingLamp=null;
  let compilingOptics=false;
  let startupScale=flatEdition?Infinity:.5;
  let refineAt=0;
  function frame(now) {
    requestAnimationFrame(frame);
    if(window.frameElement?.hidden || parent.frameElement?.hidden){lastT=now;return;}
    if(startupScale!==Infinity && !compilingOptics && now>=refineAt){
      const target=pixelPercent?pixelPercent/100:Math.min(window.devicePixelRatio||1,2);
      startupScale=startupScale===.5 && target>1?1:Infinity;
      refineAt=now+200;
      if(DPR<target && DPR<startupScale)resize();
    }
    const interval=1000/(capture?.orbit?Math.min(capture.fps,frameLimit):frameLimit);
    if(now+.1<nextFrameAt)return;
    // Keep the fractional phase for limits that do not divide the display refresh rate.
    nextFrameAt=nextFrameAt && now-nextFrameAt<interval ? nextFrameAt+interval : now+interval;
    const orbit=capture?.advance(now);
    var dt = Math.min(Math.max(.05,1/frameLimit), Math.max(0, (now - lastT) / 1000));
    lastT = now;
    var moving = false;

    if (!orbit && inertia.on) {
      S.lon += inertia.vx * dt * 1000;
      S.lat += inertia.vy * dt * 1000;
      clampLat();
      var damp = Math.pow(0.88, dt * 60);
      inertia.vx *= damp; inertia.vy *= damp;
      if (Math.abs(inertia.vx) < 0.00008 && Math.abs(inertia.vy) < 0.00008) inertia.on = false;
      baseDirty = true;
      moving = true;
    }
    if (!orbit && S.spin && !(drag && (drag.mode === 'rotate' || drag.mode === 'draw'))) {
      S.lon += spinDegreesPerSecond * dt;
      clampLat();
      baseDirty = true;
      moving = true;
    }

    const opening=parent.planetOpening, openingStyle='crystal';
    const priorLamp=openingLamp;
    openingLamp=opening?.sample(openingStyle,now,!compilingOptics);
    if(priorLamp || openingLamp)baseDirty=true;
    if (needRender || baseDirty || moving) {
      render();
      opening?.painted(openingStyle);
      needRender = false;
    }
    capture?.sample(now);
  }

  /* ---------------- UI ---------------- */
  var COLORS = ['#ff5470', '#ff9f43', '#ffe066', '#7bed9f', '#3ae3c4', '#49d3ff', '#7c9cff', '#c084fc', '#ff8adf', '#ffffff'];

  function buildSwatches() {
    var box = document.getElementById('swatches');
    for (var i = 0; i < COLORS.length; i++) {
      var b = document.createElement('button');
      b.className = 'sw';
      b.style.background = COLORS[i];
      b.setAttribute('data-c', COLORS[i]);
      b.title = COLORS[i];
      if (COLORS[i] === S.color) b.classList.add('on');
      box.appendChild(b);
    }
    box.addEventListener('click', function (e) {
      var t = e.target;
      if (!t.getAttribute || !t.getAttribute('data-c')) return;
      setColor(t.getAttribute('data-c'));
    });
  }

  function setColor(c) {
    S.color = c;
    var els = document.querySelectorAll('.sw');
    for (var i = 0; i < els.length; i++) {
      els[i].classList.toggle('on', els[i].getAttribute('data-c') === c);
    }
    var inp = document.getElementById('customColor');
    if (inp && /^#[0-9a-f]{6}$/i.test(c)) inp.value = c;
    needRender = true;
  }

  function syncChips() {
    for (const [id,active] of [['btnLabels',S.showNames],['btnGrid',S.grid],['btnSpin',S.spin]]) {
      const button=document.getElementById(id);
      button.classList.toggle('on',active);button.setAttribute('aria-pressed',String(active));
    }
  }

  function setSize(v) {
    S.brush = Math.max(1, Math.min(42, v | 0));
    var el = document.getElementById('size');
    el.value = S.brush;
    el.style.setProperty('--p', ((S.brush - 1) / 41 * 100).toFixed(1) + '%');
    document.getElementById('sizeVal').textContent = S.brush;
    needRender = true;
  }

  function resetView() {
    S.lon = 100; S.lat = 22; S.zoom = 1;
    R = baseR * S.zoom;
    buildGradients();
    inertia.on = false;
    baseDirty = true; needRender = true;
  }

  function paintPicture(g){
    const surface=g.canvas;
    const scale=Math.min(surface.width/W,surface.height/H);
    g.setTransform(1,0,0,1,0,0);
    g.fillStyle='#000';g.fillRect(0,0,surface.width,surface.height);
    g.setTransform(scale,0,0,scale,(surface.width-W*scale)/2,(surface.height-H*scale)/2);
    if(optics?.ready){
      g.drawImage(starCv,0,0,W,H);
      g.drawImage(optics.canvas,...optics.bounds);
    }
    g.drawImage(canvas,0,0,W,H);
    const moon=document.getElementById('satellitePaint');
    if(moon?.width && moon.height) g.drawImage(moon,0,0,W,H);
  }
  function pictureCanvas(){
    if(!optics?.ready && !document.getElementById('satellitePaint'))return canvas;
    const image=document.createElement('canvas');
    image.width=canvas.width;image.height=canvas.height;
    paintPicture(image.getContext('2d'));
    return image;
  }

  function savePng() {
    var keep = S.hover;
    S.hover = -1;
    var tipShow = tipEl.classList.contains('show');
    tipEl.classList.remove('show');
    exporting = true;
    try { baseDirty = true; render(); } finally { exporting = false; }
    var url = pictureCanvas().toDataURL('image/png');
    S.hover = keep;
    if (tipShow) tipEl.classList.add('show');
    var a = document.createElement('a');
    a.download = 'earth-painter-' + new Date().toISOString().slice(0, 10) + '.png';
    a.href = url;
    a.click();
    needRender = true;
  }

  const viewerFont=getComputedStyle(document.documentElement).getPropertyValue('--viewer-font').trim() || 'system-ui,sans-serif';

  function bindViewerSections(){
    const reduce=matchMedia('(prefers-reduced-motion:reduce)');
    for(const group of document.querySelectorAll('#materialSliders > .setting-group')){
      const summary=group.querySelector('summary');
      let motion=null,opening=false;
      summary.addEventListener('click',e=>{
        e.preventDefault();
        const expand=motion ? !opening : !group.open;
        const from=group.getBoundingClientRect().height;
        motion?.cancel();
        motion=null;
        group.classList.remove('section-moving');
        group.open=expand;
        if(reduce.matches)return;
        const to=group.getBoundingClientRect().height;
        if(from===to)return;
        group.open=true;
        group.classList.add('section-moving');
        opening=expand;
        motion=group.animate([{height:from+'px'},{height:to+'px'}],
          {duration:expand?380:280,easing:'cubic-bezier(.22,.72,.24,1)'});
        motion.onfinish=()=>{
          group.open=expand;
          group.classList.remove('section-moving');
          motion=null;
        };
      });
    }
  }

  function bindToolReveal() {
    const top=document.getElementById('viewTools'), bottom=document.getElementById('dock');
    const settings=document.getElementById('settingsTools'),groups=[settings,top,bottom];
    const brush=document.getElementById('brushOptions');
    for(const group of groups){
      const setDelays=()=>{
        let index=0;
        for(const button of group.querySelectorAll(':scope > button')){
          if(!button.getClientRects().length)continue;
          const delay=(index++ * (workspace?.role==='front' ? 160/3 : 160))+'ms';
          button.style.setProperty('--enter-delay',delay);
          if(button.dataset.tool==='brush')brush.style.setProperty('--enter-delay',delay);
        }
      };
      setDelays();
      const observer=new ResizeObserver(setDelays);
      observer.observe(group);
      new MutationObserver(setDelays).observe(group,{childList:true});
    }
    function near(box,x,y,pad) {
      return x>=box.left-pad && x<=box.right+pad && y>=box.top-pad && y<=box.bottom+pad;
    }
    document.addEventListener('pointermove', e=>{
      if (e.pointerType==='touch' || e.buttons) return;
      const x=e.clientX,y=e.clientY;
      for(const group of [settings,top])group.classList.toggle('revealed',near(group.getBoundingClientRect(),x,y,52) || !!group.querySelector('.planet-menu[data-open]'));
      const overBrush=!brush.hidden && bottom.classList.contains('revealed') && near(brush.getBoundingClientRect(),x,y,12);
      bottom.classList.toggle('revealed',near(bottom.getBoundingClientRect(),x,y,48) || overBrush);
    }, {passive:true});
    function placeLight(surface,e) {
      const box=surface.getBoundingClientRect();
      const x=(e.clientX-box.left)/box.width, y=(e.clientY-box.top)/box.height;
      const angle=Math.atan2(x-.5,.5-y)*180/Math.PI;
      surface.style.setProperty('--shine-angle',angle+'deg');
      surface.style.setProperty('--shine-x',(100*x)+'%');
      surface.style.setProperty('--shine-y',(100*y)+'%');
    }
    function moveButtonLight(e) {
      const button=e.target.closest('button');
      if (button && e.currentTarget.contains(button))placeLight(button,e);
    }
    for (const group of groups) {
      group.addEventListener('pointermove',moveButtonLight,{passive:true});
      group.addEventListener('pointerdown',moveButtonLight,{passive:true});
    }
    if(workspace?.role==='front'){
      for(const surface of document.querySelectorAll('#materialPanel,#capturePanel,#brushOptions')){
        const illuminate=e=>{
          placeLight(surface,e);
          surface.classList.add('glass-lit');
        };
        const clear=()=>surface.classList.remove('glass-lit');
        surface.addEventListener('pointermove',illuminate,{passive:true});
        surface.addEventListener('pointerdown',illuminate,{passive:true});
        surface.addEventListener('pointerleave',clear);
        surface.addEventListener('pointercancel',clear);
        surface.addEventListener('pointerup',e=>{if(e.pointerType==='touch')clear();});
      }
    }
    for (const [handle,group] of [['.settings-handle',settings],['.top-handle',top],['.bottom-handle',bottom]]) {
      document.querySelector(handle).onclick=()=>{
        if(group.classList.contains('revealed'))fold(group);else unfold(group);
      };
    }
    let edgeTouch=null;
    function fold(group){
      group.classList.remove('revealed');
      if(group.contains(document.activeElement))document.activeElement.blur();
    }
    function unfold(group){
      groups.filter(g=>g!==group).forEach(fold);group.classList.add('revealed');
    }
    document.addEventListener('pointerdown',e=>{
      if(e.pointerType!=='touch')return;
      if(edgeTouch){onDown(edgeTouch.down);edgeTouch=null;return;}
      if(e.target!==canvas){
        if(e.target.closest('.edge-handle'))return;
        groups.filter(g=>!g.contains(e.target)).forEach(fold);
        return;
      }
      if(pinchCount() || drag)return;
      const x=e.clientX,y=e.clientY;
      const group=groups.find(g=>near(g.getBoundingClientRect(),x,y,20) && getComputedStyle(g).visibility!=='hidden');
      if(!group && !groups.some(g=>g.classList.contains('revealed')))return;
      edgeTouch={down:e,group};e.stopPropagation();e.preventDefault();
    },true);
    document.addEventListener('pointermove',e=>{
      if(!edgeTouch || e.pointerId!==edgeTouch.down.pointerId)return;
      const down=edgeTouch.down;
      if(Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)<7){e.stopPropagation();return;}
      edgeTouch=null;groups.forEach(fold);onDown(down);
    },true);
    document.addEventListener('pointerup',e=>{
      if(!edgeTouch || e.pointerId!==edgeTouch.down.pointerId)return;
      const group=edgeTouch.group;edgeTouch=null;e.stopPropagation();e.preventDefault();
      clearPendingTap();
      if(group)unfold(group);else groups.forEach(fold);
    },true);
    document.addEventListener('pointercancel',e=>{
      if(edgeTouch?.down.pointerId===e.pointerId){edgeTouch=null;e.stopPropagation();}
    },true);
    document.documentElement.addEventListener('pointerleave',e=>{
      if (e.pointerType==='touch') return;
      groups.forEach(g=>g.classList.remove('revealed'));
    });
  }

  function bindUI() {
    bindToolReveal();
    bindMaterial();
    var tools = document.querySelectorAll('.tool');
    for (var i = 0; i < tools.length; i++) {
      tools[i].addEventListener('click', function () {
        setTool(this.getAttribute('data-tool'));
      });
    }
    document.getElementById('btnLabels').addEventListener('click', function () {
      S.showNames = !S.showNames; syncChips(); needRender = true;
    });
    document.getElementById('btnGrid').addEventListener('click', function () {
      S.grid = !S.grid; syncChips(); baseDirty = true; needRender = true;
    });
    document.getElementById('btnSpin').addEventListener('click', function () {
      S.spin = !S.spin; syncChips(); baseDirty = needRender = true;
    });
    document.getElementById('btnReset').addEventListener('click', resetView);
    document.getElementById('btnClear').addEventListener('click', function () {
      if (EXT_HIST) { if (HOOKS && HOOKS.clear) HOOKS.clear(); return; }
      if (!S.strokes.length && !Object.keys(S.fills).length) return;
      pushUndo();
      S.strokes = [];
      S.fills = Object.create(null);
      baseDirty = true; needRender = true;
    });
    bindRenderSettings();
    capture=window.bindCapture({
      canvas,savePng,paintPicture,orbitSeconds:360/spinDegreesPerSecond,getLimit:()=>frameLimit,
      longitude:()=>S.lon,
      rotate(lon){inertia.on=false;S.lon=lon;clampLat();baseDirty=needRender=true;},
      prepare(){baseDirty=true;render();}
    });
    document.getElementById('size').addEventListener('input', function () { setSize(+this.value); });
    document.getElementById('brushKind').onchange=e=>{S.brushKind=e.target.value;};
    var taperBtn = document.getElementById('btnTaper');
    if (taperBtn) {
      taperBtn.classList.toggle('on', S.taper !== false);
      taperBtn.addEventListener('click', function () {
        S.taper = !S.taper;
        this.classList.toggle('on', S.taper);
        this.blur();
        needRender = true;
      });
    }
    document.getElementById('customColor').addEventListener('input', function () { setColor(this.value); });

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('pointerleave', function () {
      mouse.over = false;
      S.hover = -1;
      tipEl.classList.remove('show');
      needRender = true;
    });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      var f = Math.exp(-e.deltaY * 0.0014);
      S.zoom = Math.max(0.62, Math.min(MAX_ZOOM, S.zoom * f));
      if (S.spin && S.zoom>=2.6) { S.spin=false; syncChips(); }
      zoomGesture();
      R = baseR * S.zoom;
      buildGradients();
      baseDirty = true; needRender = true;
    }, { passive: false });

    window.addEventListener('keydown', function (e) {
      if (e.target && (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable)) return;
      var k = e.key.toLowerCase();
      if (e.code === 'Space') { spaceDown = true; canvas.style.cursor = 'grab'; }
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault(); redo();
      } else if (k === 'b') setTool('brush');
      else if (k === 'e') setTool('eraser');
      else if (k === 'g') setTool('fill');
      else if (k === 'h' || k === 'm' || k === 't') setTool('hand');
      else if (k === 'r') resetView();
      else if (k === '[') setSize(S.brush - 1);
      else if (k === ']') setSize(S.brush + 1);
    });
    window.addEventListener('keyup', function (e) {
      if (e.code === 'Space') { spaceDown = false; canvas.style.cursor = ''; }
    });

    window.addEventListener('blur', clearPendingTap);
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });
  }

  function bindMaterial() {
    var panel = document.getElementById('materialPanel');
    var toggle = document.getElementById('btnMaterial');
    var status = document.getElementById('materialStatus');
    var names = { depth:'拼片嵌入深度',
      ior:'球体折射率', dispersion:'水晶色散', turnRadius:'最小走线长度', turnAngle:'最大转弯角度', rounding:'切面宽度', relief:'拼片凸起程度', flareSize:'炫光大小', flare:'炫光亮度',
      reflection:'反光强度',
      tone:'拼片明度', stars:'星点密度' };
    const markNames={markChroma:'发光色浓度',markEdge:'切边高光',panelEast:'底灯东西偏移',panelNorth:'底灯南北偏移',panelGap:'底灯背距'};
    if (!flatEdition) Object.assign(names,markNames);
    if (flatEdition) names={generalization:'国界概括程度',smoothness:'国界圆滑程度',seam:'边线宽度',
      transmission:'海洋透明度',tone:'国家明度',stars:'星点密度'};
    var limits=flatEdition?{}:{panelEast:[-100,100],panelNorth:[-100,100],panelGap:[0,100],markChroma:[0,200],markEdge:[0,200],stars:[0,400],reflection:[0,200],dispersion:[0,200],depth:[0,200],turnAngle:[40,120],ior:[1.01,1.91],flareSize:[40,300]};
    function reading(key,value=material[key]) {
      if (key === 'turnRadius') return value + ' km';
      if (key === 'turnAngle') return value + '°';
      return key === 'ior' ? value.toFixed(2) : value + '%';
    }
    var sliders = {};
    var lighting = document.getElementById('material-lighting');
    var skySelect=document.getElementById('material-sky');
    const viewerSky=window.PlanetStudio ? null : document.getElementById('viewer-sky');
    if(viewerSky){
      if(!workspace.viewerOnly)viewerSky.add(new Option('跟随后台',''));
      viewerSky.append(...[...skySelect.options].map(o=>o.cloneNode(true)));
      viewerSky.value=workspace.preference('sky') || (workspace.viewerOnly?materialDefaults.sky:'');
      viewerSky.onchange=()=>{
        workspace.choose('sky',viewerSky.value);
        applyViewerSky();
        buildStars();buildLensStars();baseDirty=needRender=true;
      };
    }
    function applyViewerSky(){
      if(!viewerSky)return;
      const published=workspace.read('visual')?.material?.sky;
      const preset=[...skySelect.options].find(o=>o.value===published) || [...skySelect.options].find(o=>o.value===materialDefaults.sky);
      if(!workspace.viewerOnly)viewerSky.options[0].textContent='跟随后台 · '+preset.textContent;
      else if(!viewerSky.value)viewerSky.value=preset.value;
      material.sky=skySelect.value=viewerSky.value || preset.value;
    }
    function showLamps(){
      lighting.value=material.roomPreset;
      customOption.disabled=!material.customLights;
      editRoom.hidden=!optics?.ready;
    }
    const looksKey='xilanPlanets.shards.looks.v1';
    function readLooks() {
      const rows=JSON.parse(window.planetPreferences.getItem(looksKey) || '[]');
      return Array.isArray(rows)?rows.filter(row=>typeof row?.name==='string' && row.settings):[];
    }
    function readSettings(saved) {
      if (!saved || typeof saved!=='object') return;
      if (!flatEdition) {
        material.markCurve=window.MarkLight.readCurve(saved.markCurve);
        const known=window.roomPresets.some(p=>p.id===saved.roomPreset);
        material.roomPreset=saved.lighting===0?'studio':
          known || saved.roomPreset==='custom'?saved.roomPreset:materialDefaults.roomPreset;
        material.roomLights=material.roomPreset==='custom'?window.readRoomLights(saved.roomLights):window.roomPresetLights(material.roomPreset);
        material.customLights=Array.isArray(saved.customLights)?window.readRoomLights(saved.customLights):null;
        if(material.roomPreset==='custom')material.customLights=window.readRoomLights(material.roomLights);
        material.sky=[...skySelect.options].some(o=>o.value===saved.sky)?saved.sky:materialDefaults.sky;

      }
      for (const key of Object.keys(names)) {
        const [min,max]=limits[key] || [0,100], value=saved[key];
        material[key]=Number.isFinite(value) && value>=min && value<=max
          ? (key==='ior'?Number(value.toFixed(2)):Math.round(value)):materialDefaults[key];
      }
    }
    try {
      const draft=JSON.parse(window.planetPreferences.getItem('xilanPlanets.shards.material.v1'));
      if (!workspace && !flatEdition && !draft) {
        const recent=window.planetPreferences.getItem('xilanPainter.crystal.v9');
        const previous=JSON.parse(recent || window.planetPreferences.getItem('xilanPainter.crystal.v8'));
        const backupName=recent?'对数曲线更新前':'上一版参数';
        if (previous) {
          const looks=readLooks();
          if (!looks.some(p=>p.name===backupName)) {
            looks.push({name:backupName,settings:previous});
            window.planetPreferences.setItem(looksKey,JSON.stringify(looks));
          }
          saveDraft();
        }
      }
      readSettings(draft);
      applyViewerSky();
    } catch (e) { /* Offline storage can be disabled. */ }
    if (!flatEdition) {
      skySelect.value=material.sky;
      skySelect.parentNode.hidden=false;
      skySelect.addEventListener('change',function(){
        material.sky=skySelect.value;buildStars();buildLensStars();baseDirty=needRender=true;status.textContent='';saveDraft();
      });
      const presetGroup=document.createElement('optgroup');
      presetGroup.label='布光方案';
      window.roomPresets.forEach(p=>presetGroup.append(new Option(p.name,p.id)));
      var customOption=new Option('自定义方案','custom');presetGroup.append(customOption);
      lighting.append(presetGroup);
      var editRoom=document.getElementById('editRoom');
      roomUI=window.createLightRoom(material,save=>{showLamps();baseDirty=needRender=true;if(save)saveDraft();},()=>{
        if(!editRoom.hidden && !panel.hidden)editRoom.focus();
      });
      editRoom.onclick=()=>roomUI.open();
      showLamps();
      lighting.addEventListener('change',function () {
        roomUI.applyRig(lighting.value);
        showLamps();
        baseDirty=needRender=true;
        status.textContent='';
        saveDraft();
      });
    }

    const numbers={};
    function showValue(key,value,keepTyping=false){
      const slider=sliders[key];
      slider.value=value;
      slider.style.setProperty('--fill',100*(value-slider.min)/(slider.max-slider.min)+'%');
      slider.setAttribute('aria-valuetext',reading(key,value));
      if(!keepTyping)numbers[key].value=key==='ior'?value.toFixed(2):value;
    }
    function sync(key){showValue(key,material[key]);}
    function setValue(key,value,keepTyping=false){
      showValue(key,value,keepTyping);
      if(value===material[key])return;
      material[key]=value;
      if(key==='stars'){buildStars();buildLensStars();}
      baseDirty=needRender=true;status.textContent='';
    }
    function saveDraft() {
      try { window.planetPreferences.setItem('xilanPlanets.shards.material.v1', JSON.stringify(material)); }
      catch (e) { status.textContent = '当前浏览器无法保存草稿，可复制参数留存。'; }
    }
    function setOpen(open) {
      panel.hidden = !open;
      if(!open && roomUI)roomUI.close();
      if(!open)markTestUI?.close();
      document.body.classList.toggle('material-editing', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.classList.toggle('on', open);
      if (W <= 720) resize();
      if (open) {
        const summary = !workspace?.editing && document.querySelector('#viewerSettings > summary');
        (summary || document.querySelector('#crystalSettings > summary')).focus({preventScroll:true});
      } else toggle.focus({preventScroll:true});
    }
    const markGroup=document.getElementById('markSettings');
    markGroup.hidden=flatEdition;
    markGroup.ontoggle=()=>{if(!markGroup.open && markTestUI?.active)markTestUI.close();};
    Object.keys(names).forEach(function (key) {
      var cell = document.createElement('div');
      cell.className = 'material-row';
      var control = document.createElement('input');
      control.type = 'range';
      control.id = 'material-' + key;
      const [min,max]=limits[key] || [0,100];
      control.min=min;control.max=max;
      control.step = key==='ior'?.01:1;
      var label = document.createElement('label');
      label.htmlFor = control.id;
      label.textContent = names[key];
      const field=document.createElement('span'),number=document.createElement('input');
      field.className='material-value';
      number.type='number';number.id=control.id+'-value';number.min=min;number.max=max;number.step=control.step;
      const unit=key==='ior'?'':key==='turnRadius'?'km':key==='turnAngle'?'°':'%';
      number.setAttribute('aria-label',names[key]+(unit?'（'+unit+'）':''));
      number.inputMode=key==='ior'?'decimal':'numeric';
      field.append(number,document.createTextNode(unit));
      cell.append(label,control,field);
      const group=key in markNames?'markRows':['stars','flare','flareSize'].includes(key)?'lightingRows':'crystalRows';
      document.getElementById(group).appendChild(cell);
      sliders[key]=control;numbers[key]=number;sync(key);
      const geometry=key==='turnRadius' || key==='turnAngle';
      control.addEventListener('input',()=>{
        if(geometry)showValue(key,control.valueAsNumber);
        else setValue(key,control.valueAsNumber);
      });
      control.addEventListener('change',()=>{setValue(key,control.valueAsNumber);saveDraft();});
      let original;
      number.addEventListener('focus',()=>{original=material[key];number.select();});
      number.addEventListener('input',()=>{
        if(!number.validity.valid || !Number.isFinite(number.valueAsNumber))return;
        if(geometry)showValue(key,number.valueAsNumber,true);
        else setValue(key,number.valueAsNumber,true);
      });
      number.addEventListener('blur',()=>{
        let value=number.valueAsNumber;
        if(!Number.isFinite(value))value=original ?? material[key];
        value=Math.max(min,Math.min(max,value));
        setValue(key,key==='ior'?Number(value.toFixed(2)):Math.round(value));
        saveDraft();
      });
      number.addEventListener('keydown',e=>{
        if(e.key==='Escape'){number.value=original;e.preventDefault();e.stopPropagation();number.blur();}
        if(e.key==='Enter'){e.preventDefault();number.blur();}
      });
    });
    if(!flatEdition){
      material.markCurve=window.MarkLight.readCurve(material.markCurve);
      markTestUI=window.MarkLight.editor({material,countries:COUNTRIES,allowed:canTestMarks,
        defaultCountry:defaultTestCountry,focusCountry:setCountryView,save:saveDraft,
        changed(){baseDirty=needRender=true;}});
    }
    toggle.addEventListener('click', function () { setOpen(panel.hidden); });
    document.getElementById('closeMaterial').addEventListener('click', function () { setOpen(false); });
    panel.addEventListener('keydown', function (event) {
      event.stopPropagation();
      if (event.key === 'Escape') setOpen(false);
    });
    document.getElementById('resetMaterial').addEventListener('click', function () {
      if(!flatEdition){
        material.markCurve=window.MarkLight.defaults();markTestUI.refresh();
        material.sky=skySelect.value=materialDefaults.sky;buildStars();buildLensStars();
        material.lighting=materialDefaults.lighting;material.roomPreset=materialDefaults.roomPreset;
        material.roomLights=window.roomPresetLights(materialDefaults.roomPreset);showLamps();roomUI.reset();
        baseDirty=needRender=true;
      }
      Object.keys(names).forEach(function (key) { setValue(key, materialDefaults[key]); sync(key); });
      status.textContent = '已恢复初始值'; saveDraft();
    });
    const lookup=document.getElementById('savedLooks'),nameField=document.getElementById('lookName');
    function listLooks() {
      const looks=readLooks();
      lookup.replaceChildren(new Option('载入已存方案…',''),...looks.map(p=>new Option(p.name,p.name)));
      lookup.disabled=!looks.length;
      return looks;
    }
    try { listLooks(); } catch { lookup.disabled=true; }
    document.getElementById('saveLook').onclick=()=>{
      const name=nameField.value.trim();
      if (!name) {status.textContent='先给这组参数起个名字。';nameField.focus();return;}
      try {
        const looks=readLooks();
        if (looks.some(p=>p.name===name)) {status.textContent='已有同名方案，请换个名字保存。';nameField.focus();return;}
        looks.push({name,settings:material});
        window.planetPreferences.setItem(looksKey,JSON.stringify(looks));
        listLooks();nameField.value='';status.textContent='已保存「'+name+'」';
      } catch { status.textContent='浏览器无法保存方案，可以用「复制参数」留存。'; }
    };
    nameField.addEventListener('keydown',e=>{
      if(e.key==='Enter' && !e.isComposing){e.preventDefault();document.getElementById('saveLook').click();}
    });
    lookup.onchange=()=>{
      try {
        const chosen=readLooks().find(p=>p.name===lookup.value);
        if (!chosen) {listLooks();return;}
        readSettings(chosen.settings);markTestUI?.refresh();
        Object.keys(names).forEach(sync);
        if (!flatEdition) {
          skySelect.value=material.sky;
          roomUI.reset();showLamps();
        }
        buildStars();buildLensStars();baseDirty=needRender=true;
        lookup.value='';status.textContent='已载入「'+chosen.name+'」';saveDraft();
      } catch { status.textContent='未能载入这个方案。'; }
    };
    if(workspace){
      const renderIds=['frameLimit','pixelScale','antiAlias','motionScale'];
      function renderValues(){
        return Object.fromEntries(renderIds.map(id=>{
          const el=document.getElementById(id);
          return [id,el.type==='checkbox'?el.checked:el.value];
        }));
      }
      function applyPublished(settings){
        if(!settings)return;
        readSettings(settings.material);
        applyViewerSky();
        markTestUI?.refresh();Object.keys(names).forEach(sync);
        skySelect.value=material.sky;roomUI.reset();showLamps();
        const keepPersonalDisplay=workspace.role==='front' && savedDisplay(settings.render);
        for(const id of keepPersonalDisplay?[]:renderIds){
          const el=document.getElementById(id),value=settings.render?.[id];
          if(value===undefined)continue;
          if(value===(el.type==='checkbox'?el.checked:el.value))continue;
          if(el.type==='checkbox')el.checked=value===true;else el.value=value;
          el.dispatchEvent(new Event('change'));
        }
        buildStars();buildLensStars();baseDirty=needRender=true;
      }
      document.addEventListener('earth-ready',()=>{
        applyPublished(workspace.read('visual'));
        if(workspace.role==='front' && !workspace.editing){
          workspace.watch?.('visual',applyPublished);
          const lightGroup=document.getElementById('lightSettings');
          lightGroup.querySelector('summary').textContent=window.PlanetStudio?'布光与星空':'布光、星空与炫光';lightGroup.open=true;
          bindViewerSections();
        }else{
          document.getElementById('saveLook').textContent='另存方案';
          workspace.saveButton?.(panel.querySelector('footer'),'visual',()=>({material,render:renderValues()}),status);
        }
      },{once:true});
    }
    document.getElementById('copyMaterial').addEventListener('click', async function () {
      var text = Object.keys(names).map(function (key) { return names[key] + ' ' + reading(key); }).join('，');
      if(!flatEdition){
        const settings=material.roomLights.map((l,i)=>{
          const panel=l.shape==='box' || l.shape==='strip';
          return '灯'+(i+1)+' ('+[l.x,l.y,l.z].join(', ')+') '+l.color+' 亮度 '+l.power+'% '+(panel?'长边 ':'直径 ')+l.size/100+
            (l.shape==='round'?'':' '+window.roomShapeName(l.shape))+(panel?' 灯面旋转 '+l.roll+'°':'');
        }).join(' / ') || '房内无灯';
        text+='，标记亮度（自然对数）第 1 次 '+material.markCurve.first+'%，第 2 次 '+material.markCurve.second+'%';
        text+='，星空背景 '+skySelect.selectedOptions[0].textContent+'，光源 '+lighting.selectedOptions[0].textContent+' '+settings;
      }
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = '已复制，可把这组数值发给我。';
      } catch (e) {
        status.textContent = text;
        var selection = window.getSelection(), range = document.createRange();
        range.selectNodeContents(status); selection.removeAllRanges(); selection.addRange(range);
      }
    });
  }

  /* ---------------- 对外调试接口 ---------------- */
  function makeStroke(pts, color, size) {
    var st = { col: color || '#ff5470', aw: Math.max(0.0008, (size || 7) / R), pts: [], n: 0 };
    for (var i = 0; i < pts.length; i++) { st.pts.push(pts[i][0], pts[i][1]); st.n++; }
    return st;
  }

  function expose() {
    window.GP = {
      S: S, C: COUNTRIES,
      satelliteMaterial:()=>({material, palette:PALETTE}),
      satelliteGloss(nx,ny){
        buildGloss();
        const x=Math.max(0,Math.min(511,Math.floor((1+nx)*256))),y=Math.max(0,Math.min(511,Math.floor((1-ny)*256))),i=(512*y+x)*4;
        return glossPixels.subarray(i,i+4);
      },
      satelliteQuality:()=>optics?.ready?optics.moonQuality:null,
      renderSatellite:(atlas,pose,options)=>optics?.ready?optics.renderMoon(atlas,pose,material,options):null,
      musicScene:()=>({width:W,height:H,cx,cy,radius:editableRadius(),zoom:S.zoom,
        order:DRAW_ORDER,countries:COUNTRIES,marks:S.marks}),
      markLight:flatEdition?null:{
        brightnessAt(n){return window.MarkLight.brightness(material.markCurve,n);},
        preview(country,n){
          if(!canTestMarks() || !Number.isSafeInteger(n) || n<0 || n>1000000)return false;
          const ci=typeof country==='string'?COUNTRIES.findIndex(c=>c.name===country || c.cn===country):country;
          if(!Number.isInteger(ci) || !COUNTRIES[ci] || COUNTRIES[ci].unclaimed)return false;
          openMarkTest(ci,n);setCountryView(ci);return true;
        },
        endPreview(){markTestUI?.close();}
      },
      render: function () { baseDirty = true; needRender = true; },
      addStroke: function (pts, color, size) {
        var st = makeStroke(pts, color, size);
        st.id = newStrokeId();
        st.owner = mySid();
        STR_BY_ID[st.id] = st;
        S.strokes.push(st);
        if (HOOKS) {
          if (HOOKS.strokeStart) HOOKS.strokeStart(st);
          if (HOOKS.strokePoint) HOOKS.strokePoint(st);
          if (HOOKS.strokeCommit) HOOKS.strokeCommit(st);
        }
        needRender = true;
      },
      fill: function (nameOrIdx, color) {
        var idx = typeof nameOrIdx === 'number' ? nameOrIdx : -1;
        if (idx < 0) {
          for (var i = 0; i < COUNTRIES.length; i++) {
            if (COUNTRIES[i].name === nameOrIdx || COUNTRIES[i].cn === nameOrIdx) { idx = i; break; }
          }
        }
        if (idx >= 0) {
          var prev = S.fills[idx];
          S.fills[idx] = color || '#ff5470';
          if (HOOKS && HOOKS.fill) HOOKS.fill(idx, S.fills[idx], prev);
          baseDirty = true; needRender = true;
        }
        return idx;
      },
      setView: function (lon, lat, zoom) {
        S.lon = lon; S.lat = lat;
        if (zoom) { S.zoom = zoom; R = baseR * S.zoom; buildGradients(); }
        inertia.on = false;
        drag = null;
        baseDirty = true; needRender = true;
      },
      /* ---- 协作层接口 ---- */
      owner: 'me',
      geoToScreen: function (lon, lat) { return geoScreen(lon, lat); },
      attach: function (h) {
        HOOKS = h || null;markTestUI?.permissions();
        EXT_HIST = !!(h && h.externalHistory);
        undoStack.length = 0;
        redoStack.length = 0;
      },
      syncMarkRole: function(){markTestUI?.permissions();},
      syncHistory: function () {}, // Older collaboration clients call this after history changes.
      toast: function (msg) { if (HOOKS && HOOKS.denied) HOOKS.denied(msg); },
      remote: {
        begin: function (id, col, aw, owner, brushKind) {
          if (!id || STR_BY_ID[id]) return STR_BY_ID[id] || null;
          var st = {
            id: id, owner: owner || '', remote: true, brushKind:brushKind || 'ink',
            col: col || '#ff5470', aw: Math.max(0.0005, Number(aw) || 0.01),
            pts: [], n: 0, pw: []
          };
          STR_BY_ID[id] = st;
          S.strokes.push(st);
          needRender = true;
          return st;
        },
        points: function (id, flat, widths) {
          var st = STR_BY_ID[id];
          if (!st || !flat || !flat.length) return;
          if (!st.pw) st.pw = [];
          var pairs = flat.length >> 1;
          var hasW = widths && widths.length === pairs;
          for (var i = 0; i + 1 < flat.length; i += 2) {
            var lon = Number(flat[i]), lat = Number(flat[i + 1]);
            if (!isFinite(lon) || !isFinite(lat)) { pairs = st.pw.length; continue; }
            st.pts.push(lon, lat);
            st.pw.push(hasW ? Math.max(0, Math.min(255, widths[i >> 1] | 0)) : 255);
            st.n++;
          }
          st._built = false;
          needRender = true;
        },
        remove: function (id) {
          var st = STR_BY_ID[id];
          if (!st) return;
          var i = S.strokes.indexOf(st);
          if (i >= 0) S.strokes.splice(i, 1);
          delete STR_BY_ID[id];
          needRender = true;
        },
        /* 整笔覆盖：一笔画完后用权威数据替换，修掉实时同步的抖动与丢点 */
        replace: function (id, col, aw, owner, pts, widths, brushKind) {
          if (!id || !pts || pts.length < 2) return;
          var st = STR_BY_ID[id];
          if (!st) {
            st = {
              id: id, owner: owner || '', remote: true, brushKind:brushKind || 'ink',
              col: col || '#ff5470', aw: Math.max(0.0005, Number(aw) || 0.01),
              pts: [], n: 0, pw: []
            };
            STR_BY_ID[id] = st;
            S.strokes.push(st);
          }
          if (brushKind) st.brushKind=brushKind;
          var arr = new Array(pts.length);
          for (var k = 0; k < pts.length; k++) arr[k] = +pts[k];
          st.pts = arr;
          st.n = arr.length >> 1;
          if (widths && widths.length === st.n) {
            var w = new Array(widths.length);
            for (var q = 0; q < widths.length; q++) {
              var x = +widths[q];
              w[q] = (isFinite(x) ? Math.max(0, Math.min(255, x | 0)) : 255);
            }
            st.pw = w;
          } else {
            st.pw = null;
          }
          st._built = false;
          needRender = true;
        },
        has: function (id) { return !!STR_BY_ID[id]; },
        fill: function (ci, color) {
          if (color === null || color === undefined) delete S.fills[ci];
          else S.fills[ci] = color;
          baseDirty = true;
          needRender = true;
        },
        label: function (o) {
          if (!o || !o.id || typeof o.text !== 'string' || !o.text) return;
          for (var i = 0; i < S.labels.length; i++) if (S.labels[i].id === o.id) return;
          var lon = Number(o.lon), lat = Number(o.lat);
          if (!isFinite(lon) || !isFinite(lat)) return;
          S.labels.push({
            id: o.id, owner: o.owner || '', lon: lon, lat: lat,
            c: (o.c === undefined || o.c === null) ? -1 : (o.c | 0),
            text: String(o.text), t: Number(o.t) || Date.now()
          });
          needRender = true;
        },
        unlabel: function (id) {
          for (var i = S.labels.length - 1; i >= 0; i--) {
            if (S.labels[i].id !== id) continue;
            S.labels.splice(i, 1);
            break;
          }
          closeLabelPop();
          needRender = true;
        },
        mark: function (c, n, mine, by) {
          if (n > 0) S.marks[c] = n;
          else delete S.marks[c];
          if (Array.isArray(by)) {
            if (by.length) S.marksBy[c] = by.slice();
            else delete S.marksBy[c];
          }
          if (mine === true) S.marksMine[c] = true;
          baseDirty = true;
          needRender = true;
          if (markPopC === c) renderMarkPop();
        },
        wipe: function (scope) {
          if (scope === 'all' || scope === 'marks') {
            S.marks = Object.create(null);
            S.marksBy = Object.create(null);
            S.marksMine = Object.create(null);
            closeMarkPop();
          }
          if (scope === 'all' || scope === 'strokes') {
            S.strokes.length = 0;
            for (var k in STR_BY_ID) delete STR_BY_ID[k];
            S.draft = null;
          }
          if (scope === 'all' || scope === 'labels') {
            S.labels.length = 0;
            closeLabelPop();
          }
          if (scope === 'all') S.fills = Object.create(null);
          baseDirty = true;
          needRender = true;
        },
        reset: function () {
          S.strokes.length = 0;
          for (var k in STR_BY_ID) delete STR_BY_ID[k];
          S.fills = Object.create(null);
          S.labels.length = 0;
          S.marks = Object.create(null);
          S.marksBy = Object.create(null);
          S.marksMine = Object.create(null);
          S.draft = null;
          closeLabelPop();
          closeMarkPop();
          hideLabelInput();
          baseDirty = true;
          needRender = true;
        }
      },
      /* 给外部（自检/演示）用的标注、标记入口 */
      addLabel: function (lon, lat, text, c) {
        var idx = (typeof c === 'number') ? c : -1;
        if (idx < 0) {
          var s = geoScreen(lon, lat);
          if (s) idx = pickCountry(s[0], s[1]);
        }
        if (idx >= 0 && COUNTRIES[idx]) {
          var v = COUNTRIES[idx].labV;
          lat = Math.asin(Math.max(-1, Math.min(1, v[1]))) * R2D;
          lon = Math.atan2(v[2], v[0]) * R2D;
        }
        var l = {
          id: newStrokeId(), owner: mySid(), lon: lon, lat: lat,
          c: idx, text: String(text).slice(0, 120), t: Date.now()
        };
        S.labels.push(l);
        if (HOOKS && HOOKS.labelAdd) HOOKS.labelAdd(l);
        needRender = true;
        return l;
      },
      markCountry: function (nameOrIdx) {
        var idx = typeof nameOrIdx === 'number' ? nameOrIdx : -1;
        if (idx < 0) {
          for (var i = 0; i < COUNTRIES.length; i++) {
            if (COUNTRIES[i].name === nameOrIdx || COUNTRIES[i].cn === nameOrIdx) { idx = i; break; }
          }
        }
        if (idx >= 0) toggleMark(idx);
        return idx;
      },
      labels: function () { return S.labels; },
      marks: function () { return S.marks; }
    };
  }

  /* ---------------- 自动化自检 ---------------- */
  function runTest() {
    var log = [];
    function ok(name, cond, extra) {
      log.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
    }
    var t0 = performance.now();

    S.spin = false; syncChips();
    window.GP.setView(...WORLD_DATA.views.crowd.slice(0, 2), 1.1);
    updateBasis();
    render();

    ok('countries loaded', COUNTRIES.length === WORLD_DATA.countries.length, COUNTRIES.length + ' countries');
    var visCount = 0;
    for (var i = 0; i < COUNTRIES.length; i++) if (COUNTRIES[i].vis) visCount++;
    ok('visible hemisphere', visCount > 10 && visCount < COUNTRIES.length, visCount + ' visible');

    var far = COUNTRIES.filter(co => co.rings.every(r =>
      r.cx * C[0] + r.cy * C[1] + r.cz * C[2] < -r.sinR));
    ok('far side culled', far.every(co => !co.vis), far.length + ' fully hidden regions');

    function fire(type, x, y, id) {
      canvas.dispatchEvent(new PointerEvent(type, {
        clientX: x, clientY: y, pointerId: id || 1, pointerType: 'mouse',
        button: type === 'pointerdown' ? 0 : -1,
        buttons: (type === 'pointerup' || type === 'pointercancel') ? 0 : 1,
        bubbles: true, cancelable: true
      }));
    }

    setTool('brush'); setColor('#ffe066'); setSize(9);
    fire('pointerdown', cx - 120, cy - 40);
    for (var a = 0; a <= 40; a++) {
      var tt = a / 40;
      fire('pointermove', cx - 120 + tt * 240, cy - 40 + Math.sin(tt * Math.PI * 3) * 55);
    }
    fire('pointerup', cx + 120, cy - 40);
    ok('brush stroke', S.strokes.length === 1, S.strokes.length + ' strokes, ' + (S.strokes[0] ? S.strokes[0].n : 0) + ' pts');

    setTool('fill'); setColor('#ff5470');
    var tgt = geoScreen(...WORLD_DATA.views.crowd.slice(0, 2));
    ok('target on land found', !!tgt, tgt ? tgt.map(Math.round).join(',') : 'null');
    if (tgt) {
      fire('pointerdown', tgt[0], tgt[1]);
      fire('pointerup', tgt[0], tgt[1]);
    }
    var nFill = Object.keys(S.fills).length;
    var filledName = '';
    for (var fk in S.fills) filledName += (COUNTRIES[fk].cn || COUNTRIES[fk].name);
    ok('country fill', nFill >= 1, nFill + ' filled: ' + filledName);

    setTool('eraser');
    fire('pointerdown', cx - 120, cy - 40);
    fire('pointermove', cx - 110, cy - 38);
    fire('pointerup', cx - 110, cy - 38);
    ok('eraser', S.strokes.length === 0, S.strokes.length + ' left');

    undo();
    var had = S.strokes.length === 1;
    redo();
    ok('undo/redo', had && S.strokes.length === 0, 'undo=' + (had ? 1 : 0) + ' redo=' + S.strokes.length);

    setTool('hand');
    var lon0 = S.lon;
    fire('pointerdown', cx, cy, 3);
    fire('pointermove', cx + 90, cy + 10, 3);
    fire('pointerup', cx + 90, cy + 10, 3);
    ok('drag rotate', Math.abs(S.lon - lon0) > 5, 'dLon=' + (S.lon - lon0).toFixed(1));

    var z0 = S.zoom;
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, bubbles: true, cancelable: true }));
    ok('wheel zoom', S.zoom > z0, S.zoom.toFixed(2));
    S.zoom = 1.1; R = baseR * S.zoom; buildGradients();

    // 收尾画面
    window.GP.setView(...WORLD_DATA.views.crowd.slice(0, 2), 1.15);
    updateBasis();
    var cols = ['#ff5470', '#ff9f43', '#ffe066', '#7bed9f', '#49d3ff', '#c084fc'];
    for (var c = 0; c < cols.length; c++) {
      var pts = [];
      for (var k = 0; k <= 50; k++) {
        var q = k / 50;
        pts.push([-18 + q * 60, 58 + Math.sin(q * Math.PI * 2.2) * 7 - c * 3]);
      }
      window.GP.addStroke(pts, cols[c], 7);
    }
    var heart = [];
    for (var h = 0; h <= 80; h++) {
      var th = h / 80 * Math.PI * 2;
      heart.push([-2 + 16 * Math.pow(Math.sin(th), 3) * 0.6,
        8 + (13 * Math.cos(th) - 5 * Math.cos(2 * th) - 2 * Math.cos(3 * th) - Math.cos(4 * th)) * 0.6]);
    }
    window.GP.addStroke(heart, '#ff2f6d', 8);
    COUNTRIES.filter(co => co.vis).slice(0, 5).forEach((co, i) => window.GP.fill(co.name, cols[i]));
    baseDirty = true; needRender = true;

    // 渲染性能
    updateBasis();
    render();
    var t1 = performance.now(), FR = 30;
    for (var ff = 0; ff < FR; ff++) { S.lon += 1.5; baseDirty = true; render(); }
    var per = (performance.now() - t1) / FR;
    ok('render speed', per < 30, per.toFixed(1) + ' ms/frame');

    // 悬停提示
    setTool('fill');
    window.GP.setView(...WORLD_DATA.views.crowd.slice(0, 2), 1.15);
    updateBasis(); baseDirty = true; render();
    var tp = geoScreen(...WORLD_DATA.views.crowd.slice(0, 2));
    if (tp) fire('pointermove', tp[0], tp[1], 9);
    ok('hover tooltip', S.hover >= 0 && tipEl.classList.contains('show'),
      (S.hover >= 0 ? (COUNTRIES[S.hover].cn || COUNTRIES[S.hover].name) : 'none') + ' tip=' + tipEl.classList.contains('show'));
    S.hover = -1; tipEl.classList.remove('show');

    // PNG 导出
    var url = pictureCanvas().toDataURL('image/png');
    ok('png export', url.length > 20000 && url.indexOf('data:image/png') === 0, Math.round(url.length / 1024) + ' KB');

    var hitName = '';
    for (var m = 0; m < 48; m++) {
      var ang = m / 48 * TAU, rr = R * 0.4;
      var hn = pickCountry(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr);
      if (hn >= 0) hitName += (COUNTRIES[hn].cn || COUNTRIES[hn].name) + ' ';
    }
    ok('hit test', hitName.length > 0, hitName.slice(0, 70));
    setTool('brush');

    var dur = Math.round(performance.now() - t0);
    log.push('elapsed ' + dur + 'ms');
    console.log('GPTEST ' + JSON.stringify(log));
    var el = document.getElementById('hint');
    if (el) {
      el.innerHTML = log.map(function (s) {
        return '<div style="color:' + (s.indexOf('FAIL') === 0 ? '#ff6b81' : '#6ee7a8') + ';font-family:ui-monospace,monospace;font-size:11px">' + s + '</div>';
      }).join('');
      el.classList.remove('fade');
      el.style.maxWidth = '520px';
    }
  }

  /* ---------------- 演示 (?demo=1) ---------------- */
  function runDemo() {
    S.spin = false; syncChips();
    window.GP.setView(100, 16, 1.12);
    var cols = ['#ff5470', '#ff9f43', '#ffe066', '#7bed9f', '#49d3ff', '#c084fc'];
    for (var c = 0; c < cols.length; c++) {
      var pts = [];
      for (var t = 0; t <= 70; t++) {
        var a = t / 70;
        pts.push([38 + a * 118, 61 + Math.sin(a * Math.PI * 2.6) * 8 - c * 3]);
      }
      window.GP.addStroke(pts, cols[c], 7);
    }
    var heart = [];
    for (var i = 0; i <= 90; i++) {
      var th = i / 90 * Math.PI * 2;
      heart.push([152 + 16 * Math.pow(Math.sin(th), 3) * 0.62,
        2 + (13 * Math.cos(th) - 5 * Math.cos(2 * th) - 2 * Math.cos(3 * th) - Math.cos(4 * th)) * 0.62]);
    }
    window.GP.addStroke(heart, '#ff2f6d', 8);
    updateBasis(); render();
    COUNTRIES.filter(co => co.vis).slice(0, 3).forEach((co, i) => window.GP.fill(co.name, cols[i]));
    baseDirty = true; needRender = true;
  }

  /* ---------------- 启动 ---------------- */
  function debugOverlay() {
    var el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:0;top:0;z-index:99;background:#000;color:#0f0;' +
      'font:11px/1.4 monospace;padding:5px;white-space:pre;pointer-events:none';
    document.body.appendChild(el);
    setTimeout(function () {
      function r(sel) {
        var e = document.querySelector(sel);
        if (!e) return 'missing';
        var b = e.getBoundingClientRect();
        return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)].join(',');
      }
      el.textContent = [
        'innerW=' + window.innerWidth + ' innerH=' + window.innerHeight,
        'docElW=' + document.documentElement.clientWidth,
        'bodyW=' + document.body.scrollWidth + ' scrollH=' + document.body.scrollHeight,
        'chips=' + r('.topright'),
        'dock=' + r('.dock'),
        'cx=' + Math.round(cx) + ' cy=' + Math.round(cy) + ' R=' + Math.round(R)
      ].join('\n');
    }, 400);
  }

  function boot() {
    buildWorld();
    starCv.id = 'crystal-sky';
    canvas.before(starCv);
    function opticsChanged() {
      baseDirty = needRender = true;
      var active = optics && optics.ready;
      canvas.dataset.renderer = active ? 'webgl2' : 'canvas2d';
      canvas.dataset.adapter = active ? optics.adapter || '' : '';
      const adapterLabel=document.getElementById('renderAdapter');
      if(adapterLabel){
        adapterLabel.hidden=false;
        adapterLabel.textContent=active?'渲染设备 · '+(optics.adapter || 'WebGL 2（浏览器未提供型号）'):'渲染设备 · Canvas 2D';
      }
      for(const id of ['antiAlias','motionScale'])document.getElementById(id).disabled=!active;
      var lighting=document.getElementById('material-lighting');
      lighting.parentNode.hidden=!active;
      document.getElementById('editRoom').hidden=!active;
      if(!active && roomUI)roomUI.close();
      ['ior','dispersion','rounding','relief','flare','flareSize'].forEach(function (key) {
        var control = document.getElementById('material-' + key);
        if (control) control.parentNode.hidden = !active;
      });
    }
    if (flatEdition) {
      canvas.dataset.renderer='canvas2d';
    } else {
      compilingOptics=true;
      const prepareOptics=()=>requestAnimationFrame(()=>{
        window.whenCrystalShaderReady(()=>{
        try { optics = window.createCrystalOptics(canvas, opticsChanged, borderCurves, function () { baseDirty = needRender = true; }); }
        catch (e) { console.warn('Crystal renderer unavailable', e); }
        finally {compilingOptics=false;opticsChanged();}
        });
      });
      if(parent.planetOpening)parent.planetOpening.afterFilm(prepareOptics);else prepareOptics();
    }
    buildSwatches();
    syncChips();
    bindUI();
    if (!flatEdition) opticsChanged();
    setSize(7);
    setColor('#ff5470');
    setTool('hand');
    resize();
    expose();
    if(workspace)document.dispatchEvent(new Event('earth-ready'));
    requestAnimationFrame(frame);

    var q = new URLSearchParams(location.search);
    if (q.has('view')) {
      var vv = q.get('view').split(',').map(Number);
      S.spin = false; syncChips();
      window.GP.setView(vv[0] || 0, vv[1] || 0, vv[2] || 1);
    }
    // 延后一点，等协作层挂上钩子（?demo / ?test 也能产生同步笔迹）
    if (q.has('demo') || q.has('test') || q.has('debug')) {
      setTimeout(function () {
        if (q.has('demo')) runDemo();
        if (q.has('test')) runTest();
        if (q.has('debug')) debugOverlay();
      }, 200);
    }
  }

  window.crystalSceneReady = new Promise((resolve, reject) => {
    const initialize = () => {
      try { boot(); resolve(); }
      catch (error) { reject(error); }
    };
    const start = () => {
      if(!flatEdition)try{window.warmCrystalOptics();}catch(error){console.warn('Crystal shader warmup unavailable',error);}
      if (parent.planetOpening) parent.planetOpening.loadCrystal(initialize);
      else initialize();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
    else start();
  });
})();
