(() => {
  'use strict';
  const tau = Math.PI * 2;
  const key = 'xilanPlanets.particleOrbitTrial.settings.v1';
  const seedKey = 'xilanPlanets.particleOrbitTrial.seed';
  const presets = {
    crest: {label:'起伏环', density:105, extra:245, ink:95, relief:135, drift:45, speed:80, variance:100},
    band: {label:'平面宽带', density:115, baseWidth:6, extra:245, ink:95, relief:100, drift:45, speed:80, variance:100},
    streams: {label:'分流细环', density:100, extra:245, ink:95, relief:100, drift:45, speed:80, variance:100}
  };
  const sliders = [
    ['ringDensity','星环密度',20,200],
    ['density','底环密度',35,140], ['extra','晶簇粒子增量',0,320], ['ink','姓名亮度',0,120],
    ['relief','晶簇处起伏',0,160], ['variance','晶簇速度差',0,100],
    ['drift','飘散强度',0,180], ['speed','飘散速度',0,180]
  ];
  function slidersFor(id) {
    const fields = window.PlanetAssets.names.length ? sliders : sliders.filter(([key]) => key !== 'ink');
    return id === 'band' ? [['baseWidth','基础带宽',1,14], ...fields] : fields;
  }
  let saved = {}, seed = 4817;
  try {
    saved = JSON.parse(window.planetPreferences.getItem(key)) || {};
    seed = Number(window.planetPreferences.getItem(seedKey) ?? seed) >>> 0;
  } catch {}
  let form = saved.form === 'single' ? 'single' : 'ring';
  let preset = Object.hasOwn(presets,saved.preset) ? saved.preset : 'crest';
  const profiles = {};
  for (const [id, defaults] of Object.entries(presets)) {
    profiles[id] = {};
    for (const [field,,min,max] of slidersFor(id)) {
      const n = saved.profiles?.[id]?.[field];
      profiles[id][field] = Number.isFinite(n) ? Math.min(max,Math.max(min,n)) : (defaults[field] ?? 100);
    }
  }
  function save() {
    try { window.planetPreferences.setItem(key, JSON.stringify({form,preset,profiles})); } catch {}
  }

  let particles = [], anchors = [], seconds = 0, lastElapsed = 0, motionSeconds = 0;
  const driftVector = new Float32Array(3);
  function destination(index, interval) {
    let bits = Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(interval + 1, 0x85ebca6b);
    bits = Math.imul(bits ^ bits >>> 16, 0x7feb352d);
    bits = Math.imul(bits ^ bits >>> 15, 0x846ca68b);
    return ((bits ^ bits >>> 16) >>> 0) / 2147483648 - 1;
  }
  function updatePositions(phase, time, emissionTime) {
    const reach = .82 * tau / anchors.length;
    for (const [i,anchor] of anchors.entries()) {
      // Independent, overlapping travel ranges allow pairs to cross while keeping the whole orbit populated.
      const clock = time / (22 + 5 * anchor.rate) + (i * .618034 % 1);
      const interval = Math.floor(clock), t = clock - interval;
      const blend = t*t*(3 - 2*t);
      const from = destination(i,interval), to = destination(i,interval + 1);
      anchor.position = (tau + anchor.angle + phase + reach * (from + (to - from) * blend)) % tau;
      // Each source sheds a different amount every few seconds, even while its orbit is locally steady.
      const cycle = emissionTime / (2.9 + .7 * anchor.rate) + i * .381966;
      const period = Math.floor(cycle), u = cycle - period;
      const strength = destination(i + 43,period);
      anchor.emission = .83 + .62 * (strength + (destination(i + 43,period + 1) - strength) * u*u*(3 - 2*u));
    }
  }
  const envelope = new Float32Array(512);
  // Add each person's footprint around the orbit, including across the angular seam.
  function updateEnvelope() {
    envelope.fill(0);
    const binsPerRadian = envelope.length / tau;
    for (const anchor of anchors) {
      const centre = anchor.position * binsPerRadian;
      const span = .29 * binsPerRadian;
      for (let i = Math.ceil(centre - span); i <= centre + span; i++) {
        const t = (i - centre) / span;
        envelope[(i + envelope.length) % envelope.length] += anchor.weight * anchor.emission * (1 - t*t) ** 3;
      }
    }
  }
  function localWidth(angle) {
    const slot = ((angle / tau % 1 + 1) % 1) * envelope.length;
    const i = Math.floor(slot), t = slot - i;
    return envelope[i % envelope.length] * (1 - t) + envelope[(i + 1) % envelope.length] * t;
  }
  function distribute(count) {
    let state = seed;
    function sample() {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    }
    const centered = () => (sample() + sample() + sample() - 1.5) / 1.5;
    // The names travel with their ridges. Shuffling changes the grains, not the roster.
    anchors = Array.from({length:count}, (_,i) => ({
      angle: tau * (i + .34) / count, weight:.80 + sample() * .34,
      // Fixed to the name, independent of the seed used to shuffle the dust.
      rate: 1.45 * (((i * .618034 + .83) % 1) - .5),
      position: 0
    }));
    const baseCount = 2800;
    const bankSize = baseCount + count * 320;
    particles = Array.from({length:2 * bankSize}, (_,i) => {
      const index = i % bankSize - baseCount;
      const owner = index < 0 ? -1 : index % count;
      const angle = owner < 0 ? tau * sample() : centered() * .31;
      const peak = owner < 0 ? 0 : anchors[owner].weight * Math.exp(-.5 * (angle / .095) ** 2);
      const strand = Math.floor(sample() * 4);
      return {
        angle, peak, owner, strand, rank:Math.floor(index / count), ridge:centered(), density:sample(),
        coverage:Math.floor(i / bankSize) + ((i + .5) * .61803398875 % 1),
        radius:1 + (strand - 1.5) * .012 + centered() * .022 + .007 * Math.sin(angle * 3 + strand),
        height: centered() * .009,
        size:.75 + 1.32 * sample() ** 2, energy:.62 + .64 * sample(),
        dust: sample() < .18 + peak * .16, seed:sample(), rate:sample(), jitter:sample()
      };
    });
  }
  function mount(panel, refresh, profileOnly = false) {
    const section = document.createElement('div');
    if (profileOnly) {
      panel.querySelector('label:has([data-form])').after(section);
    } else {
      panel.querySelector('header').after(section);
      section.innerHTML = '<label class="moon-choice">卫星形态<select data-form><option value="single">单颗卫星</option><option value="ring">粒子轨道环</option></select></label>';
      const select = section.querySelector('[data-form]');
      select.value = form;
      select.onchange = () => { form = select.value; save(); refresh(); };
      if (form === 'single') return;
    }
    const controls = document.createElement('div');
    section.append(controls);
    controls.innerHTML = '<label class="moon-choice">轨道环预设<select data-orbit-preset></select></label>';
    const styles = controls.querySelector('select');
    for (const [id,def] of Object.entries(presets)) styles.add(new Option(def.label,id));
    styles.value = preset;
    styles.onchange = () => {preset = styles.value; save(); refresh(); panel.querySelector('[data-orbit-preset]').focus();};
    const profile = profiles[preset];
    for (const [id,standardLabel,min,max] of slidersFor(preset)) {
      const shapeLabel = {crest:'晶簇处起伏',band:'向外加宽',streams:'外侧分流间距'};
      const label = id === 'relief' ? shapeLabel[preset] : standardLabel;
      const row = document.createElement('label'); row.className = 'moon-slider';
      row.innerHTML = '<span></span><input type="range"><output></output>';
      row.firstChild.textContent = label;
      const input = row.querySelector('input'), output = row.lastChild;
      input.setAttribute('aria-label',label);
      const format = n => id === 'extra' ? n + ' 粒' : id === 'variance' && n === 0 ? '匀速' : n + '%';
      Object.assign(input,{min,max,value:profile[id]}); output.value = format(profile[id]);
      input.oninput = () => {profile[id] = Number(input.value); output.value = format(profile[id]);};
      input.onchange = save;
      controls.append(row);
    }
    const shuffle = document.createElement('button');
    shuffle.type = 'button'; shuffle.textContent = '换一组星尘分布';
    shuffle.onclick = () => {
      seed = crypto.getRandomValues(new Uint32Array(1))[0];
      try {window.planetPreferences.setItem(seedKey,String(seed));} catch {}
      if (anchors.length) distribute(anchors.length);
    };
    controls.append(shuffle);
    panel.querySelector('[data-reset]').onclick = () => {
      for (const [id] of slidersFor(preset)) profile[id] = presets[preset][id] ?? 100;
      save(); refresh(); panel.querySelector('[data-reset]').focus();
    };
  }
  // Convert the projected orbit point back into the globe shader's camera coordinates.
  function sunlightAt(pos,m,radius,height) {
    const nx = (pos.x - m.cx) / (pos.scale * radius);
    const ny = (m.cy - pos.y) / (pos.scale * radius) - height / radius;
    const nz = pos.z / radius;
    return grainField.sunlight(nx,ny,nz) / Math.hypot(nx,ny,nz);
  }
  function draw(ctx,front,m,radius,elapsed,project,earthPower,names) {
    const ridgeCount = names.length || 20;
    if (anchors.length !== ridgeCount) distribute(ridgeCount);
    const cfg = profiles[preset], relief = cfg.relief / 100;
    const dt = Math.max(0, elapsed - lastElapsed);
    seconds += Math.min(100,dt) * cfg.speed / 100000;
    motionSeconds += dt * .001 * cfg.variance / 100;
    lastElapsed = elapsed;
    const phase = elapsed * .000048, zoom = grainField.zoomScale(m.R);
    updatePositions(phase,motionSeconds,seconds);
    if (preset !== 'crest') updateEnvelope();
    const wind = earthPower * cfg.drift / 100, density = cfg.density / 140;
    const coverage = cfg.ringDensity / 100;
    const limit = coverage <= 1 ? particles.length / 2 : particles.length;
    for (let i = 0; i < limit; i++) {
      const p = particles[i];
      if (p.coverage >= coverage) continue;
      if (p.owner < 0 ? p.density > density : p.rank >= cfg.extra) continue;
      const angle = p.angle + (p.owner < 0 ? phase : anchors[p.owner].position);
      if ((Math.sin(angle) >= 0) !== front) continue;
      const source = anchors[p.owner];
      const ridge = source ? relief * p.peak * source.emission : 0;
      let orbitRadius = p.radius + ridge * (.025 + p.ridge * .026);
      let altitude = p.height + ridge * (-.035 + .030 * p.ridge);
      if (preset !== 'crest') {
        const load = localWidth(angle) * cfg.extra / 245;
        const opening = relief * .27 * (Math.sqrt(1 + load) - 1);
        altitude = 0;
        if (preset === 'band') {
          const baseWidth = cfg.baseWidth / 100;
          orbitRadius = 1 + (source ? baseWidth * .72 + p.jitter * (baseWidth * .28 + opening * 1.45) : p.jitter * baseWidth);
        } else {
          const lane = Math.max(0,p.strand - 1);
          orbitRadius = 1 + lane * opening * .72 + (.5 + p.ridge * .5) * .007;
        }
      }
      const pos = project(angle,m,radius * orbitRadius);
      let x = pos.x, y = pos.y + altitude * radius * pos.scale;
      let alpha = front ? .93 : .62;
      if (source) {
        alpha *= Math.min(1,Math.max(0,(source.emission / 1.45 - p.density) * 5 + .5));
      }
      if (source && wind > 0) {
        const age = (p.seed + seconds / (2.8 + 2.1 * p.rate)) % 1;
        const release = .60 - .28 * p.jitter;
        const flight = Math.max(0,(age - release) / (1 - release));
        const distance = m.R * wind * (.25 + .38 * p.jitter) * flight * (.55 + .45 * flight);
        x += distance;
        y += distance * grainField.slope(Math.sin(angle),p.jitter,flight);
        const fade = Math.min(1,age / .10) * (1 - flight*flight*(3 - 2*flight));
        alpha *= 1 + Math.min(1,wind * 5) * (fade - 1);
      } else if (!source && p.dust && preset !== 'band' && wind > 0) {
        // Each local crest sheds grains into the globe's wind field. The phase is fixed per grain.
        grainField.drift(.74 + .24 * p.jitter, Math.sin(angle), p.seed, p.rate, p.jitter, seconds, wind, driftVector);
        const reach = m.R * (.55 + .52 * p.peak);
        x += driftVector[0] * reach;
        y += driftVector[1] * reach;
        alpha *= driftVector[2];
      }
      const sun = sunlightAt(pos,m,radius * orbitRadius,altitude * radius);
      ctx.globalAlpha = alpha;
      grainField.dot(ctx,x,y,p.size * zoom * pos.scale,p.energy * (.27 + 1.26 * sun));
    }
    if (!cfg.ink || !names.length) return;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const [i,anchor] of anchors.entries()) {
      const angle = anchor.position;
      if ((Math.sin(angle) >= 0) !== front) continue;
      const ridge = preset === 'crest' ? relief * anchor.weight * anchor.emission : 0, r = radius * (1 + ridge * .025);
      const pos = project(angle,m,r), before = project(angle - .02,m,r), after = project(angle + .02,m,r);
      let tilt = Math.atan2(after.y - before.y, after.x - before.x);
      const flipped = Math.abs(tilt) > Math.PI / 2;
      if (tilt > Math.PI / 2) tilt -= Math.PI;
      if (tilt < -Math.PI / 2) tilt += Math.PI;
      const size = Math.max(10,Math.min(15, m.R * .042)) * Math.min(1.13,pos.scale);
      const y = pos.y - ridge * .035 * radius * pos.scale;
      ctx.save();
      ctx.translate(pos.x,y); ctx.rotate(tilt);
      ctx.font = (i >= names.length - 4 ? '600 ' : '500 ') + size + 'px "Microsoft YaHei",sans-serif';
      // Only the lettering moves aside at a crossing. The two dust clouds pass through.
      let gap = tau, neighbour = anchor;
      for (const other of anchors) {
        if (other === anchor) continue;
        const distance = Math.abs(other.position - angle);
        const arc = Math.min(distance,tau - distance);
        if (arc < gap) {gap = arc; neighbour = other;}
      }
      const spacing = Math.hypot(after.x - before.x,after.y - before.y) / .04 * gap;
      const width = ctx.measureText(names[i]).width;
      if (spacing < width + 4) {
        const side = (anchor.rate > neighbour.rate ? 1 : -1) * (flipped ? -1 : 1);
        ctx.translate(0,side * Math.min(size * .95,(width + 4 - spacing) * .65));
        ctx.scale(Math.max(.8,(spacing - 2) / width),1);
      }
      const labelLight = .65 + .35 * sunlightAt(pos,m,r,-ridge * .035 * radius);
      ctx.globalAlpha = Math.min(1,(front ? .94 : .60) * cfg.ink / 100 * labelLight);
      ctx.strokeStyle = '#090908'; ctx.lineWidth = Math.max(2,size * .21);
      ctx.strokeText(names[i],0,0); ctx.fillStyle = '#fff6e5'; ctx.fillText(names[i],0,0);
      ctx.restore();
    }
  }
  if (!window.PlanetStudio) window.addEventListener('storage',e=>{
    if(e.key===seedKey && e.newValue!==null){seed=Number(e.newValue)>>>0;if(anchors.length)distribute(anchors.length);}
    if(e.key!==key || !e.newValue)return;
    try{const data=JSON.parse(e.newValue);if(Object.hasOwn(presets,data.preset))preset=data.preset;
      for(const id of Object.keys(profiles))for(const [field,,min,max] of slidersFor(id)){const n=data.profiles?.[id]?.[field];if(Number.isFinite(n))profiles[id][field]=Math.max(min,Math.min(max,n));}
    }catch{}
  });
  window.particleOrbit = {get active() {return form === 'ring';},
    setForm(value){if(value==='ring'||value==='single'){form=value;save();}},mount,draw};
})();
