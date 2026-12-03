// Portable visual profiles contain the current appearance. Music, named crystal
// bookmarks and browser-specific storage keys stay outside the file format.
(() => {
  const studio = window.PlanetStudio;
  if (!studio || studio.mode !== 'admin') return;
  const {style} = studio;
  const number = Number.isFinite;
  const bool = value => typeof value === 'boolean';
  const text = value => typeof value === 'string' && value.length <= 120;
  const colour = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const fields = (keys, schema) => Object.fromEntries(keys.split(' ').map(key => [key,schema]));
  const form = value => value === 'ring' || value === 'single';
  const satelliteFields = {
    flat:fields('count diameter line names',number),
    particles:fields('amount scatter speed size',number),
    crystal:{...fields('transmission bend polish fire chroma contrast shadow',number), tint:colour}
  };
  const choices = {
    flat:'wire dots equator meridian network',
    particles:'dust spiral pulse clusters',
    crystal:'brilliant emerald rose drop'
  };
  const satellite = {
    ...fields('hidden pin spin spinExplicit matchGrain follow',bool),
    spinRate:{[style]:number}, axis:{[style]:bool},
    styles:{[style]:{
      choice:value => choices[style].split(' ').includes(value),
      profiles:fields(choices[style], satelliteFields[style])
    }}
  };
  const lamp = {...fields('x y z power size roll',number), color:colour, shape:text};
  const material = {
    ...fields('transmission reflection roughness depth tone stars ior dispersion rounding smoothness generalization turnRadius turnAngle panelEast panelNorth panelGap markChroma markEdge relief flare flareSize lighting',number),
    straightCut:bool, sky:text, roomPreset:text, markCurve:fields('first second',number),
    lampColours:[[colour]], roomLights:[lamp], customLights:value => value === null || valid(value,[lamp])
  };
  const orbitProfile = fields('ringDensity density extra ink relief variance drift speed baseWidth',number);
  const groups = {
    display:[style === 'crystal' ? 'xilanPainter.local.display.front' : 'xilanPlanets.grains.display.front',
      {fps:number, scale:number, aa:text, motion:bool, baseline:text}],
    satellite:['xilanPlanets.satellite.studio.v1',satellite],
    form:['xilanPlanets.satellite.front.forms.v1',{[style]:form}]
  };
  if (style === 'crystal') {
    const vector = length => value => Array.isArray(value) && value.length === length && value.every(number);
    const shard = {
      ...fields('angle radius height size yaw pitch speed phaseRate rate phase widthFactor heightFactor',number),
      index:Number.isSafeInteger, id:Number.isSafeInteger, axis:vector(3), variation:vector(8),
      habit:value => Number.isInteger(value) && value >= 0 && value < 6, tint:colour
    };
    const items = value => Array.isArray(value) && value.every(item =>
      valid(item,shard) && ['id','index','axis','variation','habit','tint','angle','radius','height','size','rate','phase']
        .every(key => Object.hasOwn(item,key)) && item.size > 0 && item.radius > 0) &&
      new Set(value.map(item => item.id)).size === value.length;
    groups.collection = ['xilanPlanets.crystal.curated.v1',value => valid(value,{
      items, ringRotation:vector(4), selectedCrystal:id => id === null || Number.isSafeInteger(id), nextId:Number.isSafeInteger,
      ...fields('azimuth elevation orbitPhase orbitRate',number), spinPlaying:bool, orbitPlaying:bool
    }) && Object.hasOwn(value,'items')];
    groups.material = ['xilanPlanets.shards.material.v1',material];
    groups.shards = ['xilanPlanets.crystal.shards',{
      ring:bool, seed:number, params:fields('count size radius width height tilt speed spinScale',number)
    }];
  } else {
    groups.surface = ['xilanPlanets.singleGlobe.firstEffects.v1',{
      ...fields('density drift gather',number), flat:fields('generalization smoothness seam tone stars',number)
    }];
    groups.orbit = ['xilanPlanets.particleOrbitTrial.settings.v1',{
      form, preset:value => ['crest','band','streams'].includes(value), profiles:fields('crest band streams',orbitProfile)
    }];
    groups.orbitSeed = ['xilanPlanets.particleOrbitTrial.seed',value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff];
    if (style === 'particles') groups.effects = ['xilanPlanets.singleGlobe.optionalEffects.v1',{
      ...fields('border ocean wind',bool), ...fields('width power',number)
    }];
  }
  function valid(value, schema) {
    if (typeof schema === 'function') return schema(value);
    if (Array.isArray(schema)) return Array.isArray(value) && value.length <= 64 && value.every(item => valid(item,schema[0]));
    return record(value) && Object.entries(value).every(([key,item]) => Object.hasOwn(schema,key) && valid(item,schema[key]));
  }
  function currentStyleOnly(value) {
    return Object.hasOwn(value,style) ? {[style]:value[style]} : {};
  }
  const format = 'local-planets.visual';
  window.VisualProfile = {
    export(values) {
      const settings = {};
      for (const [name,[key,schema]] of Object.entries(groups)) {
        if (!Object.hasOwn(values,key)) continue;
        let value = JSON.parse(values[key]);
        if (name === 'form') value = currentStyleOnly(value);
        if (name === 'satellite') {
          for (const section of ['styles','axis','spinRate']) if (value[section]) value[section] = currentStyleOnly(value[section]);
        }
        if (!valid(value,schema)) throw new Error('无法导出参数组 ' + name + '，请检查其字段。');
        settings[name] = value;
      }
      return {format,version:1,style,settings};
    },
    import(profile, current) {
      if (!record(profile) || profile.format !== format || profile.version !== 1) throw new Error('文件格式或版本不受支持。');
      if (profile.style !== style) throw new Error('文件风格与当前后台不符。');
      if (!record(profile.settings) || Object.keys(profile).some(k => !['format','version','style','settings'].includes(k))) throw new Error('文件结构有误。');
      const next = {...current};
      for (const [key] of Object.values(groups)) delete next[key];
      for (const [name,value] of Object.entries(profile.settings)) {
        if (!Object.hasOwn(groups,name)) throw new Error('未知的参数组 ' + name);
        const [key,schema] = groups[name];
        if (!valid(value,schema)) throw new Error('参数组 ' + name + ' 含未知字段或无效值。');
        next[key] = JSON.stringify(value);
      }
      return next;
    }
  };
})();
