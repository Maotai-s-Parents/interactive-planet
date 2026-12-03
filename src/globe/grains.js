const grainField=(()=>{
  const sun = [-.62,.52,.62];
  const sunLength = Math.hypot(...sun);
  function sunlight(x,y,z) {
    return Math.max(0,(sun[0]*x + sun[1]*y + sun[2]*z) / sunLength);
  }
  const run=.53, rise=-.115, opening=.075, duration=5.6;
  const smooth=(a,b,x)=>{const u=Math.max(0,Math.min(1,(x-a)/(b-a)));return u*u*(3-2*u);};
  const slope=(y,jitter,flight)=>rise+opening*(jitter-.5)+.025*Math.sin(y*3+flight*2);
  function drift(x,y,seed,rate,jitter,time,power,out){
    const exposure=smooth(-.10,.86,x+rise*y);
    const cycle=(time/(duration+rate*2.3)+seed)%1;
    const release=.96-.32*exposure;
    const flight=Math.max(0,(cycle-release)/(1-release));
    const distance=power*run*exposure*(.54+.46*jitter)*flight*(.42+.58*flight);
    out[0]=distance;
    out[1]=distance*slope(y,jitter,flight);
    out[2]=1-smooth(0,.08,power*exposure)*(1-smooth(0,.035,cycle)*(1-smooth(.38,1,flight)));
    return out;
  }
  const grainGL=`
    vec3 localDrift(vec2 xy,vec3 noise,float seconds,float power){
      float exposure=smoothstep(-.10,.86,xy.x+${rise}*xy.y);
      float cycle=fract(seconds/(${duration}+noise.y*2.3)+noise.x);
      float release=.96-.32*exposure;
      float flight=max(0.,(cycle-release)/(1.-release));
      float distance=power*${run}*exposure*(.54+.46*noise.z)*flight*(.42+.58*flight);
      return vec3(distance,distance*(${rise}+${opening}*(noise.z-.5)+.025*sin(xy.y*3.+flight*2.)),
        1.-smoothstep(0.,.08,power*exposure)*(1.-smoothstep(0.,.035,cycle)*(1.-smoothstep(.38,1.,flight))));
    }`;
  const atlas=document.createElement('canvas');atlas.width=32*24;atlas.height=24;
  const ctx=atlas.getContext('2d'),pixels=ctx.createImageData(atlas.width,24);
  for(let k=0;k<32;k++)for(let y=0;y<24;y++)for(let x=0;x<24;x++){
    const e=(k/31)*2, at=((y*atlas.width)+24*k+x)*4;
    const radius=Math.hypot((x+.5)/24-.5,(y+.5)/24-.5);
    [.99,.955,.89].forEach((v,ch)=>pixels.data[at+ch]=255*v*e*1.30);
    pixels.data[at+3]=255*(1-smooth(.08,.51,radius));
  }
  ctx.putImageData(pixels,0,0);
  const zoomScale=r=>Math.max(.80,Math.min(2.6,Math.sqrt(r/320)));
  function dot(g,x,y,size,energy){const k=Math.max(0,Math.min(31,Math.round(energy*15.5)));const width=Math.max(1.7,size),alpha=g.globalAlpha;g.globalAlpha=alpha*(size/width)**2;g.drawImage(atlas,24*k,0,24,24,x-width*.5,y-width*.5,width,width);g.globalAlpha=alpha;}
  return {sun,sunlight,drift,slope,grainGL,dot,zoomScale,coverageGL:"float tentIntegral(float x){\n  float a=clamp(x+1.,0.,1.),b=clamp(1.-x,0.,1.);\n  return x<0.?.5*a*a:1.-.5*b*b;\n}\nfloat grainCoverage(vec2 offset,float diameter){\n  float spread=max(.83,diameter*.61);\n  vec2 hi=(offset+.5)/spread,lo=(offset-.5)/spread;\n  return min(1.,diameter*diameter*.32*(tentIntegral(hi.x)-tentIntegral(lo.x))*(tentIntegral(hi.y)-tentIntegral(lo.y)));\n}"};
})();
