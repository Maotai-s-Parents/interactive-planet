// Both views use fragments of index.html so file:// loads share a storage origin.
(() => {
  const browser = {
    getItem(key) { return localStorage.getItem(key); },
    setItem(key, value) { localStorage.setItem(key, value); },
    removeItem(key) { localStorage.removeItem(key); }
  };
  window.planetPreferences = browser;
  const overviewStyle = document.documentElement.dataset.overviewStyle;
  const route = /^#(flat|crystal|particles)\/(front|admin)$/.exec(
    overviewStyle ? '#' + overviewStyle + '/front' : location.hash
  );
  if (!route) return;
  const [, style, mode] = route;
  const prefix = 'xilanPlanets.studio.v1.' + style + '.';
  const draft = prefix + 'draft', published = prefix + 'published';
  // Before per-style publishing, these exact appearance keys lived at the root.
  // Read them only when no published profile exists; an intentionally empty
  // published profile means factory defaults.
  function legacyAppearance(){
    const keys=['xilanPlanets.satellite.studio.v1','xilanPlanets.satellite.front.forms.v1'];
    if(style==='crystal')keys.push('xilanPainter.local.display.front','xilanPlanets.shards.material.v1','xilanPlanets.crystal.shards','xilanPlanets.crystal.curated.v1');
    else keys.push('xilanPlanets.grains.display.front','xilanPlanets.singleGlobe.firstEffects.v1');
    if(style==='particles')keys.push('xilanPlanets.singleGlobe.optionalEffects.v1','xilanPlanets.particleOrbitTrial.settings.v1','xilanPlanets.particleOrbitTrial.seed');
    const fallback=Object.entries(window.bundledPlanetLooks?.[style] || {}).map(([key,value])=>[key,JSON.stringify(value)]);
    return Object.fromEntries([...fallback,...keys.map(key=>[key,browser.getItem(key)]).filter(([,value])=>value!==null)]);
  }
  function current(){return (mode==='admin' && read(draft)) || read(published) || legacyAppearance();}
  function read(key) {
    const json = browser.getItem(key);
    return json === null ? null : JSON.parse(json);
  }
  function write(key, value) {
    browser.setItem(key, JSON.stringify(value));
  }
  let values = {};
  try { values = current(); }
  catch { /* Viewing still works with local persistence disabled. */ }
  function edit(key, value) {
    if (mode === 'admin') values = current();
    if (value === null) delete values[key]; else values[key] = String(value);
    if (mode === 'admin') write(draft, values);
  }
  window.planetPreferences = {
    getItem(key) { return Object.hasOwn(values, key) ? values[key] : null; },
    setItem(key, value) { edit(key, value); },
    removeItem(key) { edit(key, null); }
  };
  window.PlanetStudio = {
    style, mode,
    exportProfile() { return window.VisualProfile.export(current()); },
    importProfile(profile) {
      if (mode !== 'admin') return;
      const next = window.VisualProfile.import(profile, current());
      write(draft, next);
      values = next;
    },
    publish() { if (mode === 'admin') write(published, read(draft) || values); },
    restore() { if (mode === 'admin') write(draft, read(published) || legacyAppearance()); }
  };
  document.documentElement.dataset.studio = mode;
  document.documentElement.dataset.studioStyle = style;
  if (mode === 'front' && !overviewStyle) {
    window.addEventListener('storage', event => {
      if (event.key === published) location.reload();
    });
  }
})();
