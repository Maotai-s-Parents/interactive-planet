(() => {
  window.PlanetStudio = parent.PlanetStudio;
  if (parent.document.documentElement.dataset.overviewStyle) document.documentElement.dataset.overviewStyle = 'crystal';
  window.planetPreferences = parent.planetPreferences;
  const editing = window.PlanetStudio?.mode === 'admin';
  if (window.PlanetStudio) {
    document.documentElement.dataset.studio = window.PlanetStudio.mode;
    document.documentElement.dataset.studioStyle = 'crystal';
  }
  const prefix='xilanPlanets.shards.viewer.';
  window.EarthWorkspace={
    role:'front',viewerOnly:true,editing,
    read(){return null;},
    preference(key){
      try{return localStorage.getItem(prefix+key)||'';}catch{return '';}
    },
    choose(key,value){
      try{
        if(value)localStorage.setItem(prefix+key,value);
        else localStorage.removeItem(prefix+key);
      }catch{}
    }
  };
  document.documentElement.dataset.workspace=editing?'visual':'front';
  document.title='水晶星球';
})();
