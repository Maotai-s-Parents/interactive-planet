// Crystal has an offline film; particles use the live renderer for their opening.
(() => {
  if(location.hash==='#music')return;
  const initial=window.PlanetStudio?.style ||
    (location.hash==='#crystal-admin' || new URLSearchParams(location.search).get('view')==='crystal'?'crystal':'particles');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const labels={crystal:'水晶星球',particles:'粒子星球'};
  let host,style,elapsed,lastFrame,lamp,mask,film;
  function dismiss(){
    if(film){
      const old=film;
      film=null;
      clearTimeout(old.watchdog);
      old.release();
      window.removeEventListener('resize',placeFilm);
      old.input?.abort();
      old.video.pause();
    }
    host?.remove();host=null;lamp=null;mask=null;
  }
  function placeFilm(){
    if(!film)return;
    const {video,zoom}=film;
    const frame=window.crystalFraming();
    // Both masters use a 632 CSS-pixel crop and a 309.43 CSS-pixel base radius.
    video.style.width=(frame.baseRadius*zoom*632/309.43)+'px';
    video.style.left=frame.cx+'px';
    video.style.top=frame.cy+'px';
  }
  function revealFilm(){
    if(!film || !film.finished || !film.scene || film.exiting)return;
    const current=film;
    // Fade into the first interactive frame while optical assets finish loading.
    if(!current.input){
      current.video.parentElement.classList.add('sky-visible');
      const doc=document.getElementById('crystalView')?.contentDocument;
      current.input=new AbortController();
      for(const event of ['pointerdown','wheel','keydown']){
        doc?.addEventListener(event,dismiss,{capture:true,passive:true,signal:current.input.signal});
      }
    }
    current.exiting=true;
    clearTimeout(current.watchdog);
    if(reduced.matches){dismiss();return;}
    const transition=host.animate([{opacity:1},{opacity:0}],{duration:550,easing:'ease-in-out',fill:'forwards'});
    transition.onfinish=()=>{if(film===current)dismiss();};
  }
  function playFilm(shadow,template){
    const video=template.content.querySelector('video').cloneNode(true);
    video.muted=true;video.playsInline=true;
    let release;
    const playbackDone=new Promise(resolve=>{release=resolve;});
    const current=film={video,zoom:window.GP?.S.zoom ?? 1,playbackDone,release,finished:reduced.matches,exiting:false};
    shadow.innerHTML='<style>:host{position:fixed;inset:0;z-index:1000;visibility:visible!important;overflow:hidden;pointer-events:none}section{position:absolute;inset:0;background:#000;transition:background-color .55s ease-out}section.sky-visible{background:transparent}video{position:absolute;height:auto;aspect-ratio:1;transform:translate(-50%,-50%);display:block}.sky-visible video{clip-path:circle(49.2%)}@media(prefers-reduced-motion:reduce){section{transition:none}}</style><section></section>';
    shadow.querySelector('section').append(video);
    placeFilm();window.addEventListener('resize',placeFilm);
    function finish(){
      if(film!==current)return;
      clearTimeout(current.watchdog);
      current.finished=true;release();revealFilm();
    }
    function watch(){
      clearTimeout(current.watchdog);
      if(!current.finished)current.watchdog=setTimeout(finish,2400);
    }
    video.addEventListener('ended',finish,{once:true});
    video.addEventListener('error',finish,{once:true});
    video.addEventListener('timeupdate',watch);
    if(reduced.matches){release();return;}
    function play(){
      if(film!==current || current.finished)return;
      watch();
      video.play().catch(finish);
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>requestAnimationFrame(play),{once:true});
    else play();
  }
  function loadCrystal(load){
    if(!film){load();return;}
    // Prepare an interactive first frame while the recorded globe is on screen.
    setTimeout(load,0);
  }
  function start(next){
    if(host && style===next)return;
    dismiss();style=next;elapsed=0;lastFrame=null;
    if(next==='flat')return;
    host=document.createElement('planet-opening');host.id='planetOpening';
    host.style.setProperty('visibility','visible','important');
    host.setAttribute('role','status');host.setAttribute('aria-label','正在打开'+labels[next]);
    const shadow=host.attachShadow({mode:'open'});
    const template=document.getElementById('crystalOpeningMedia');
    if(next==='crystal' && template){
      document.body.append(host);playFilm(shadow,template);return;
    }
    shadow.innerHTML='<style>:host{position:fixed;inset:0;z-index:1000;pointer-events:none}aside{position:absolute;inset:0;background:#05070a;display:grid;place-items:center;color:#98a5b2;font:13px system-ui}span{animation:appear .4s .45s both}@keyframes appear{from{opacity:0}to{opacity:1}}</style><aside><span></span></aside>';
    shadow.querySelector('span').textContent=host.getAttribute('aria-label')+'…';
    document.body.append(host);
  }
  function sample(next,now,available){
    if(!host || next!==style || !available)return null;
    if(film)return null;
    if(lastFrame!==null)elapsed+=Math.max(0,now-lastFrame);
    lastFrame=now;
    const t=reduced.matches?1:Math.min(1,elapsed/(style==='crystal'?3200:2600));
    if(t===1){lamp=null;return null;}
    const ease=t*t*(3-2*t),angle=Math.PI*(ease-.5);
    // A softbox sweeps from camera-left to camera-right through the near hemisphere.
    // Crossfade its contribution into the user's actual lighting near the end.
    const tail=Math.min(1,Math.max(0,(t-.60)/.40));
    lamp=[3.4*Math.sin(angle),.78+.26*Math.cos(angle),3.4*Math.cos(angle),1-tail*tail*(3-2*tail)];
    return lamp;
  }
  function painted(next){
    if(film && next===style){
      film.scene=true;
      revealFilm();
      return;
    }
    if(!host || style!==next || lastFrame===null)return;
    if(!lamp){dismiss();return;}
    host.shadowRoot.querySelector('aside')?.remove();
  }
  function shadeCanvas(ctx,cx,cy,r,light){
    if(!light)return;
    // Sample the same moving lamp on a sphere for the flat, particle and
    // compatibility renderers. Multiplication preserves black seas and fine points.
    const size=144;
    if(!mask){
      const c=document.createElement('canvas');c.width=c.height=size;
      const g=c.getContext('2d'),image=g.createImageData(size,size),z=new Float32Array(size*size);
      for(let j=0;j<size;j++)for(let i=0;i<size;i++){
        const x=(i+.5)*2/size-1,y=1-(j+.5)*2/size;
        z[j*size+i]=Math.sqrt(Math.max(0,1-x*x-y*y));
      }
      mask={c,g,image,z};
    }
    const [lx,ly,lz,power]=light,{image,z}=mask,d=image.data;
    for(let j=0;j<size;j++)for(let i=0;i<size;i++){
      const k=j*size+i,x=(i+.5)*2/size-1,y=1-(j+.5)*2/size;
      const nx=lx-x,ny=ly-y,nz=lz-z[k];
      const cosine=Math.max(0,(x*nx+y*ny+z[k]*nz)/Math.sqrt(nx*nx+ny*ny+nz*nz));
      d[4*k]=d[4*k+1]=d[4*k+2]=255*(1-power*(.72-.72*cosine));d[4*k+3]=255;
    }
    mask.g.putImageData(image,0,0);
    ctx.save();ctx.beginPath();ctx.arc(cx,cy,r,0,2*Math.PI);ctx.clip();
    ctx.globalCompositeOperation='multiply';ctx.drawImage(mask.c,cx-r,cy-r,2*r,2*r);ctx.restore();
  }
  window.planetOpening={get style(){return style;},start,dismiss,loadCrystal,
    afterFilm(fn){if(film)film.playbackDone.then(fn);else fn();},sample,painted,shadeCanvas};
  document.addEventListener('visibilitychange',()=>{if(host)lastFrame=null;});
  start(initial);
})();
