'use strict';
/* Record the same composed globe as PNG export, including the separate WebGL layer. */
window.bindCapture=function({canvas,savePng,paintPicture,orbitSeconds,getLimit,longitude,rotate,prepare}){
  const el=id=>document.getElementById(id);
  const panel=el('capturePanel'),open=el('btnSave'),start=el('captureStart'),stop=el('captureStop');
  const seconds=el('captureSeconds'),status=el('captureStatus'),download=el('captureDownload');
  const available=typeof MediaRecorder==='function' && typeof canvas.captureStream==='function';
  let session=null,previousUrl='';
  const mode=el('captureMode'),rate=el('captureFps');
  const durations={orbit:Number(orbitSeconds.toFixed(2)),live:12};
  seconds.value=durations.orbit;
  seconds.oninput=()=>{if(seconds.validity.valid && seconds.value)durations[mode.value]=seconds.valueAsNumber;};
  mode.onchange=()=>{seconds.value=durations[mode.value];};

  function show(){
    if(!panel.open)panel.showModal();
  }
  function finish(){
    if(session?.recorder.state==='recording'){
      session.recorder.stop();
      stop.disabled=true;
    }
  }
  open.onclick=show;
  el('captureClose').onclick=()=>panel.close();
  el('capturePng').onclick=()=>{panel.close();savePng();};
  panel.onkeydown=e=>e.stopPropagation();
  stop.onclick=finish;
  if(!available){start.disabled=true;status.textContent='此浏览器不支持录制，可使用 PNG 截图。';}

  start.onclick=()=>{
    if(session || !seconds.reportValidity() || !seconds.value)return;
    const duration=seconds.valueAsNumber*1000,orbit=el('captureMode').value==='orbit';
    const target=document.createElement('canvas');
    // Keep the initial aspect and dimensions throughout a phone rotation or resize.
    const scale=Math.min(1,1920/Math.max(canvas.width,canvas.height),1080/Math.min(canvas.width,canvas.height));
    target.width=Math.max(2,2*Math.floor(canvas.width*scale/2));
    target.height=Math.max(2,2*Math.floor(canvas.height*scale/2));
    const fps=Math.min(+rate.value,getLimit());
    let stream;
    try{
      const g=target.getContext('2d',{alpha:false});
      prepare();
      stream=target.captureStream(fps);
      const mimeType=['video/mp4;codecs=avc1','video/webm;codecs=vp9','video/webm;codecs=vp8','video/mp4','video/webm']
        .find(type=>MediaRecorder.isTypeSupported(type));
      const options={videoBitsPerSecond:Math.min(18000000,Math.max(2000000,target.width*target.height*fps*.22))};
      if(mimeType)options.mimeType=mimeType;
      const recorder=new MediaRecorder(stream,options),chunks=[];
      const current={recorder,g,orbit,lon:longitude(),duration,start:0,nextSample:0,fps};
      let error='';
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      recorder.onerror=e=>{error=e.error?.message || '视频编码失败';finish();};
      recorder.onstop=()=>{
        stream.getTracks().forEach(t=>t.stop());
        session=null;stop.hidden=true;stop.disabled=false;start.disabled=false;
        canvas.classList.remove('orbit-recording');
        if(current.orbit)rotate(current.lon);
        if(chunks.length){
          const type=recorder.mimeType || chunks[0].type;
          const video=new Blob(chunks,{type});
          if(previousUrl)URL.revokeObjectURL(previousUrl);
          previousUrl=URL.createObjectURL(video);
          download.href=previousUrl;
          download.download='水晶星球-'+(orbit?'环绕':'实录')+'-'+Date.now()+(/mp4/i.test(type)?'.mp4':'.webm');
          download.hidden=false;
          status.textContent=(error?'录制中断，已保留片段':'录制完成')+' · '+target.width+' × '+target.height;
          download.click();
        }else status.textContent=error || '未收到视频画面，请重新录制。';
        show();
      };
      recorder.start(1000);
      session=current;current.start=performance.now();current.nextSample=current.start;
      paintPicture(g);
      start.disabled=true;stop.hidden=false;stop.textContent='停止并保存 · 0 秒';
      canvas.classList.toggle('orbit-recording',orbit);
      panel.close();
    }catch(e){
      if(session){finish();}else stream?.getTracks().forEach(t=>t.stop());
      status.textContent='无法开始录制。'+e.message;
    }
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden)finish();});
  return {
    get fps(){return session?.fps;},
    get orbit(){return !!session?.orbit;},
    advance(now){
      if(!session?.orbit)return false;
      const fraction=Math.max(0,Math.min(1,(now-session.start)/session.duration));
      rotate(session.lon+360*fraction);
      return true;
    },
    sample(now){
      if(!session || session.recorder.state!=='recording')return;
      const elapsed=Math.max(0,now-session.start),done=elapsed>=session.duration;
      if(now+.1<session.nextSample && !done)return;
      paintPicture(session.g);
      const interval=1000/session.fps;
      session.nextSample=now+interval-Math.max(0,now-session.nextSample)%interval;
      stop.textContent='停止并保存 · '+Math.floor(elapsed/1000)+' 秒';
      if(done)finish();
    }
  };
};
