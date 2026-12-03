/* All three entries resolve to the same local document. The fragment selects
   the view, so its browser storage and storage events are shared. */
(() => {
  const role=location.hash==='#music' ? 'music' : 'front';
  const prefix='xilanPlanets.grains.published.v1.';
  const readers=new Map();
  function read(section){
    try{return JSON.parse(localStorage.getItem(prefix+section));}catch{return null;}
  }
  function watch(section,fn){
    if(!readers.has(section))readers.set(section,[]);
    readers.get(section).push(fn);
  }
  window.addEventListener('storage',e=>{
    if(!e.key?.startsWith(prefix))return;
    const section=e.key.slice(prefix.length),saved=read(section);
    if(saved)for(const fn of readers.get(section)||[])fn(saved);
  });
  window.addEventListener('hashchange',()=>location.reload());
  function saveButton(parent,section,snapshot,status){
    const button=document.createElement('button');
    button.type='button';button.id='publish-'+section;button.textContent='保存到前台';
    button.onclick=()=>{
      try{
        localStorage.setItem(prefix+section,JSON.stringify(snapshot()));
        status.textContent='已保存到本地前台';
      }catch{status.textContent='保存失败，请检查浏览器的本地存储权限。';}
    };
    parent.prepend(button);
  }
  window.EarthWorkspace={role,read,watch,saveButton};
  document.documentElement.dataset.workspace=role;
  document.title=role==='music'?'配乐合成器':'可交互星球 · 粒子星球';
})();
