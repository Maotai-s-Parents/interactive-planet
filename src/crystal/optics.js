/* Refractive glass sphere with solid-colour geographic inlays. All distances are
   in globe radii. The political regions and bevel distances are baked by build_optics.py. */
(function () {
  'use strict';
  const vertex = `#version 300 es
  void main(){
    vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    gl_Position=vec4(p*2.-1.,0.,1.);
  }`;
  const sharedRoomLight=`
  #ifdef RECORDED_OPENING
  const vec4 orbitLamp=vec4(0.);
  #else
  uniform vec4 orbitLamp;
  #endif
  float openingExposure(vec3 point,vec3 normal){
    if(orbitLamp.w==0.)return 1.;
    vec3 L=normalize(orbitLamp.xyz-roomOrigin(point));
    float facing=max(0.,dot(transpose(basis)*normal,L));
    return mix(1.,.23+.77*facing,orbitLamp.w);
  }
  vec2 uv(vec3 p){
    p=normalize(p);
    return vec2(.5+atan(p.z,p.x)/(2.*PI),.5-asin(clamp(p.y,-1.,1.))/PI);
  }
  vec3 roomField(vec3 point,vec3 direction,float blur){
    vec3 origin=roomOrigin(point), result=vec3(0.);
    for(int i=0;i<roomCount;i++){
      vec3 delta=roomPose[i].xyz-origin;
      float d2=max(.0001,dot(delta,delta));
      float chord=length(delta*inversesqrt(d2)-direction);
      float spread=clamp(roomPose[i].w*inversesqrt(d2),.018,.97);
      float aperture=1.-smoothstep(.68*spread,spread+.012+.012*blur,chord);
      float bounce=.11+.65*exp(-chord*chord/(.08+4.*spread*spread));
      float kind=roomAcross[i].w;
      if(kind>2.5){
        aperture=1.65*(1.-smoothstep(.87*spread,spread+.004,chord));
        bounce*=.19;
      }else if(kind>.5){
        // Intersect the outgoing ray with the physical, inward-facing lamp plane.
        vec3 u=roomAcross[i].xyz,v=roomAlong[i].xyz,n=cross(u,v);
        float facing=dot(direction,n),distanceToPlane=dot(delta,n);
        vec3 offset=direction*(distanceToPlane/max(.001,facing))-delta;
        vec2 extents=roomPose[i].w*vec2(roomAlong[i].w,1.);
        vec2 coords=vec2(dot(offset,u),dot(offset,v))/extents;
        float edge=max(abs(coords.x),abs(coords.y));
        float feather=kind<1.5?.30:.09;
        aperture=step(.001,facing)*step(.001,distanceToPlane)*(1.-smoothstep(1.-feather,1.+feather,edge));
        if(kind<1.5)aperture*=mix(.4,1.,smoothstep(-1.,.72,coords.x));
        bounce*=kind<1.5?.85:.35;
      }
      result+=roomColour[i].rgb*roomColour[i].a*(bounce+9.*aperture)/(1.+.19*d2);
    }
    return result;
  }
  vec3 env(vec3 d,float blur,vec3 point){
    vec3 l=transpose(basis)*d;
    vec3 field=roomField(point,l,blur);
    if(orbitLamp.w>0.){
      vec3 delta=orbitLamp.xyz-roomOrigin(point);
      float distance2=max(.01,dot(delta,delta));
      float miss=length(l-normalize(delta))*sqrt(distance2);
      float softbox=1.-smoothstep(.24,.69+.04*blur,miss);
      field+=vec3(1.,.92,.80)*(4.8*softbox+.55*exp(-1.4*miss*miss))*orbitLamp.w;
    }
    return field;
  }
  vec3 lightField(vec3 d,vec3 point){
    return env(d,1.6+rough*4.,point);
  }
`;
  const fragment = `#version 300 es
  precision highp float;
  precision highp int;
  layout(location=0) out vec4 pixel;
  layout(location=1) out vec4 highlight;
  uniform sampler2D atlas, palette, sky;
  uniform highp sampler2D borderField, borderNormals, ownership;
  uniform vec4 geoBox;
  uniform bool straightCut;
  uniform vec3 panelPose; // east, north and backing distance in local coordinates
  uniform bool collectHighlights;
  uniform vec2 markLook; // colour concentration, polished edge
  uniform int roomCount;
  uniform vec4 roomPose[6],roomColour[6],roomAcross[6],roomAlong[6];
  uniform float wavelength,relief;
  uniform mat3 basis;
  uniform vec2 size, centre, skySize, skyCentre;
  uniform float radius, skyRadius, ior, dispersion, depth, reflection, rough, tone, water, rounding;
  const float PI=3.14159265;
  
  vec3 roomOrigin(vec3 point){return transpose(basis)*point;}
  ${sharedRoomLight}
  ivec2 texelAt(vec2 q,ivec2 size){
    return ivec2(fract(q.x)*float(size.x),clamp(q.y,0.,.999999)*float(size.y));
  }
  vec2 tileUV(vec2 q){
    return vec2(mod(q.x*360.-180.-geoBox.x,360.)/geoBox.z,(geoBox.y-90.+q.y*180.)/geoBox.w);
  }
  bool inTile(vec2 t){return t.x<=1. && t.y>=0. && t.y<=1.;}
  int country(vec2 q){
    vec2 t=tileUV(q);
    if(!inTile(t))return int(floor(texelFetch(atlas,texelAt(q,textureSize(atlas,0)),0).r*255.+.5));
    return int(floor(textureLod(ownership,t,0.).r*255.+.5));
  }
  vec2 farEdge(vec2 q){
    vec2 px=1./vec2(textureSize(atlas,0));
    float id=textureLod(atlas,q,0.).r;
    return vec2(float(textureLod(atlas,q+vec2(px.x,0),0.).r!=id)-float(textureLod(atlas,q-vec2(px.x,0),0.).r!=id),
                float(textureLod(atlas,q-vec2(0,px.y),0.).r!=id)-float(textureLod(atlas,q+vec2(0,px.y),0.).r!=id));
  }
  float edgeDistance(vec2 q){
    vec2 t=tileUV(q);
    if(!inTile(t))return length(farEdge(q))>0.?PI/float(textureSize(atlas,0).x):radians(1.94);
    vec4 field=textureLod(borderField,t,0.);
    // Interpolate unsigned magnitudes. Adjacent nearest segments may have
    // different owner order even when both texels lie in the same country.
    return field.b*radians(2.);
  }
  vec3 dye(int id){
    vec3 s=texelFetch(palette,ivec2(id,0),0).rgb;
    return mix(s/12.92,pow((s+.055)/1.055,vec3(2.4)),step(vec3(.04045),s));
  }
  float fresnel(float cosine,float n1,float n2){
    float f=(n1-n2)/(n1+n2);f*=f;
    return f+(1.-f)*pow(1.-clamp(cosine,0.,1.),5.);
  }
  vec3 axisEast(vec3 p){return normalize(vec3(-p.z,.00001,p.x));}
  vec3 bevelNormal(vec3 p,vec2 q){
    vec2 grad=vec2(0);
    vec3 n=normalize(p),e=axisEast(n);
    vec2 t=tileUV(q);
    if(inTile(t)){
      ivec2 pixel=clamp(ivec2(t*vec2(textureSize(borderField,0))),ivec2(0),textureSize(borderField,0)-1);
      vec4 field=straightCut?texelFetch(borderField,pixel,0):textureLod(borderField,t,0.);
      if(field.a>0.){
        vec2 inward=(straightCut?texelFetch(borderNormals,pixel,0):textureLod(borderNormals,t,0.)).rg*2.-1.;
        grad=mix(grad,country(q)==int(field.r*255.+.5)?-inward:inward,field.a);
      }
    }else grad=farEdge(q);
    return normalize(n+1.05*(e*grad.x+cross(e,n)*grad.y));
  }
  vec3 atSky(vec3 p,vec3 d){
    vec3 o=transpose(basis)*p, v=transpose(basis)*d;
    vec2 at=o.xy+v.xy*clamp((-2.6-o.z)/min(-.12,v.z),0.,8.);
    vec2 q=(skyCentre+at*vec2(1.,-1.)*skyRadius)/skySize;
    return texture(sky,fract(q)).rgb;
  }
  const float SHELL=1.;
  float crownRadius(){return SHELL+relief;}
  vec3 srgb(vec3 v){
    return mix(12.92*v,1.055*pow(max(v,vec3(0)),vec3(1./2.4))-.055,step(vec3(.0031308),v));
  }
  vec3 countryColour(int id){
    return clamp(srgb(dye(id))*tone,0.,1.);
  }
  float markPower(int id){
return texelFetch(palette,ivec2(id,0),0).a;
}
  vec3 glowTint(int id){
    vec3 face=texelFetch(palette,ivec2(id,0),0).rgb;
    float peak=max(face.r,max(face.g,face.b));
    if(peak<.00001)return vec3(0.);
    vec3 unit=face/peak;
    float saturation=1.-min(unit.r,min(unit.g,unit.b));
    return vec3(1.)-(1.-unit)*min(markLook.x,1./max(.00001,saturation));
  }
  vec3 litFace(vec3 face,int id,float radiance){
    // The studio illuminates the surface. The light inside takes the pigment
    // from the country palette (including paint fills), independent of the studio.
    float amount=.92*(1.-exp(-radiance));
    return mix(face,glowTint(id),amount);
  }
  // Integrate a diffuse backing panel on the inner shell. Every emitter sample
  // and its receiving ray segment must belong to the same country.
  float panelLight(vec3 point,int id,vec4 bounds){
    vec3 n=normalize(point),east=axisEast(n),north=normalize(cross(east,n));
    vec3 centre=normalize(bounds.xyz),east0=axisEast(centre),north0=normalize(cross(east0,centre));
    float lampRadius=1.-depth*.76-depth*panelPose.z;
    float gap=max(.0004,length(point)-lampRadius);
    float spread=gap*.94;
    float irradiance=0.;
    for(int j=0;j<7;j++){
      float angle=float(j)*1.04719755;
      vec3 tangent=(east*cos(angle)+north*sin(angle))*(j==6?0.:spread);
      vec3 emitter=normalize(n+tangent/lampRadius);
      if(country(uv(emitter))!=id)continue;
      vec3 delta=point-emitter*lampRadius;
      float distance2=max(.00000001,dot(delta,delta));
      float cosine=max(0.,dot(emitter,delta)*inversesqrt(distance2));
      vec3 offset=(emitter-centre)/max(bounds.w,.012);
      vec2 local=vec2(dot(offset,east0),dot(offset,north0))-panelPose.xy;
      vec2 scaled=local*vec2(.82,1.15);
      float facePower=.45+2.8*exp(-2.*dot(scaled,scaled));
      // Fixed emitting area relative to thickness keeps the backing-distance
      // control effective even when the quadrature footprint grows.
      float area=depth*depth*.24;
      irradiance+=facePower*cosine*area/(distance2+area)*(j==6?.28:.12);
    }
    return irradiance;
  }

  const vec3 facetAxis=vec3(.36,-.48,.80);
  // Height in log-radius, followed by its derivatives across and along the
  // bevel. Intersection tests and surface normals use the same planes.
  vec3 bevelProfile(float run,float width,vec3 n){
    if(run<=0.)return vec3(0.);
    float period=max(width*5.8,.0001);
    float phase=fract(dot(n,facetAxis)/period);
    float diagonal=abs(phase-.5)*period*.82;
    float flank=min(run,width-run);
    if(diagonal<flank)return vec3(run+.66*diagonal,1.,.66*.82*sign(phase-.5));
    return vec3(run+.66*flank,run<width*.5?1.66:.34,0.);
  }
  vec4 section(vec3 n,vec2 q){
    float base=1.-depth*.76;
    float width=rounding*min(.008,depth*.32);
    vec3 profile=bevelProfile(max(0.,width-edgeDistance(q)),width,n);
    return vec4(base*exp(profile.x),crownRadius()*exp(-profile.x),profile.yz);
  }
  float faceGap(vec3 p,vec2 q){
    float r=length(p);
    vec4 profile=section(p/r,q);
    return min(r-profile.x,profile.y-r);
  }
  vec3 faceNormal(vec3 p,vec2 q,out bool top){
    float r=length(p);
    vec3 n=p/r;
    vec4 profile=section(n,q);
    top=profile.y-r<r-profile.x;
    vec3 radial=top?n:-n;
    if(profile.z<=0.)return normalize(radial);
    vec3 bevel=bevelNormal(n,q);
    vec3 tangent=bevel-n*dot(n,bevel);
    tangent/=max(.0001,length(tangent));
    return normalize(radial+tangent*profile.z+(facetAxis-n*dot(n,facetAxis))*profile.w);
  }
  vec3 sideNormal(vec3 p,vec3 ray){
    vec3 n=normalize(p),b=bevelNormal(p,uv(p));
    vec3 t=b-n*dot(b,n);
    if(dot(t,t)<.002)t=ray-n*dot(ray,n);
    return normalize(straightCut?t:t+.025*n);
  }
  // The white card and paired long strip lamps are fixed in the studio.
  // Their images move across the cuts as the globe turns.
  // Integrate only the far-side annulus. Clip each radial interval to the
  // local top and bottom bevels; oceans have unit transmittance.
  vec3 rearScene(vec3 origin,vec3 ray,vec3 exitPoint,vec3 outgoing,float host){
    float b=dot(origin,ray),impact=max(0.,dot(origin,origin)-b*b);
    float inner=SHELL-depth*.76,outer=crownRadius();
    float start=max(0.,-b+sqrt(max(0.,inner*inner-impact)));
    float end=-b+sqrt(max(0.,outer*outer-impact));
    vec3 pass=vec3(1.),fill=vec3(0.);
    int last=0;vec3 lastPoint=exitPoint;
    if(b<0. && end>.12 && end>start){
      float stride=(end-start)/4.;
      for(int j=0;j<4;j++){
        float lo=start+float(j)*stride;
        vec3 probe=origin+ray*(lo+.5*stride);
        vec3 n=normalize(probe);vec2 q=uv(n);
        int id=country(q);
        if(id==0)continue;
        vec4 profile=section(n,q);
        if(profile.y*profile.y<=impact)continue;
        float nearT=max(lo,-b+sqrt(max(0.,profile.x*profile.x-impact)));
        float farT=min(lo+stride,-b+sqrt(max(0.,profile.y*profile.y-impact)));
        if(farT<=nearT)continue;
        vec3 tint=max(dye(id),vec3(.008));
        vec3 attenuation=exp(log(tint)*(farT-nearT)*11.);
        vec3 body=.46*countryColour(id);
        fill+=pass*(1.-attenuation)*body;
        pass*=attenuation;last=id;lastPoint=origin+ray*nearT;
      }
    }
    if(last>0){
      float gem=2.02+.028*wavelength*dispersion;
      vec3 inside=refract(ray,-normalize(lastPoint),host/gem);
      float B=dot(lastPoint,inside);
      float t=-B+sqrt(max(0.,B*B+outer*outer-dot(lastPoint,lastPoint)));
      vec3 outPoint=lastPoint+inside*max(t,0.);
      vec3 bent=refract(inside,-normalize(outPoint),gem);
      if(dot(bent,bent)<.001)return fill+pass*.20*lightField(reflect(inside,normalize(outPoint)),outPoint);
      outgoing=bent;exitPoint=outPoint;
    }
    // The sky canvas contains display RGB; apply Beer-Lambert loss in linear light.
    vec3 skyRGB=atSky(exitPoint,outgoing);
    vec3 linearSky=mix(skyRGB/12.92,pow((skyRGB+.055)/1.055,vec3(2.4)),step(vec3(.04045),skyRGB));
    return fill+srgb(linearSky*pass);
  }
  vec3 throughHost(vec3 p,vec3 ray,float host){
    float b=dot(p,ray);
    if(dot(p,p)>SHELL*SHELL && (b>=0. || b*b+SHELL*SHELL-dot(p,p)<0.))
      return lightField(ray,p)*.76+water*atSky(p,ray)*.8;
    float t=-b+sqrt(max(0.,b*b+SHELL*SHELL-dot(p,p)));
    vec3 exitPoint=p+max(.00001,t)*ray;
    vec3 n=normalize(exitPoint),outgoing=refract(ray,-n,host);
    if(dot(outgoing,outgoing)<.001){
      ray=reflect(ray,n);p=exitPoint;
      exitPoint+=ray*(-2.*dot(exitPoint,ray));
      outgoing=refract(ray,-normalize(exitPoint),host);
      if(dot(outgoing,outgoing)<.001)return lightField(ray,exitPoint)*.35;
    }
    return lightField(outgoing,exitPoint)*.76+water*.8*rearScene(p,ray,exitPoint,outgoing,host);
  }
  // End the search at the first bounding sphere the ray leaves.
  float searchLimit(vec3 p,vec3 ray,float inset){
    float b=dot(p,ray),r2=dot(p,p);
    float core=1.-inset*.76-.0001;
    float disc=b*b+core*core-r2;
    if(b<0. && disc>=0.)return max(.0001,-b-sqrt(disc));
    return max(.0001,-b+sqrt(max(0.,b*b+crownRadius()*crownRadius()-r2))+.0001);
  }
  bool containsInsert(vec3 p,int id){
    vec2 q=uv(p);
    return country(q)==id && faceGap(p,q)>=0.;
  }
  float nextInterface(vec3 p,vec3 ray,int id,out vec3 normal,out bool top){
    float limit=searchLimit(p,ray,depth),lo=0.,hi=limit;
    for(int j=1;j<=8;j++){
      float probe=limit*float(j)/8.;
      if(!containsInsert(p+ray*probe,id)){hi=probe;break;}
      lo=probe;
    }
    for(int j=0;j<7;j++){
      float m=(lo+hi)*.5;
      if(containsInsert(p+ray*m,id))lo=m;else hi=m;
    }
    vec3 hit=p+ray*lo;
    if(country(uv(p+ray*hi))!=id){normal=sideNormal(hit,ray);top=false;}
    else normal=faceNormal(hit,uv(hit),top);
    if(dot(normal,ray)>0.)normal=-normal;
    return hi;
  }
  vec3 insertRay(vec3 entry,vec3 incident,vec3 front,int id,float entryMedium,float host,float gem,out float emitted){
    emitted=0.;
    vec3 ray=refract(incident,front,entryMedium/gem);
    if(dot(ray,ray)<.001)ray=reflect(incident,front);
    vec3 tint=max(dye(id),vec3(.008));
    vec3 sigma=-log(tint)*11.;
    float source=markPower(id);
    vec4 bounds=texelFetch(palette,ivec2(id,1),0);
    vec3 p=entry+ray*.00016;
    float f=fresnel(-dot(incident,front),entryMedium,gem);
    vec3 result=f*lightField(reflect(incident,front),entry)*(.25+reflection);
    vec3 weight=vec3(1.-f);
    for(int bounce=0;bounce<3;bounce++){
      vec3 normal;bool top;
      float t=nextInterface(p,ray,id,normal,top);
      vec3 hit=p+ray*t;
      vec3 attenuation=exp(-sigma*t);
      // Integrate radiance over the actual distance in the glass, including internal bounces.
      if(source>0.){
        vec3 path=mix((1.-attenuation)/max(sigma,vec3(.001)),vec3(t),lessThan(sigma*t,vec3(.0001)));
        emitted+=dot(weight*path,vec3(.2126,.7152,.0722))*source*24.*panelLight(p+ray*(.5*t),id,bounds);
      }
      weight*=attenuation;
      // The polished back and sides are separated by a microscopic air gap.
      bool exposed=relief>0. && length(hit)>SHELL+.00001;
      float target=exposed?1.:top?host:1.;
      vec3 outgoing=refract(ray,normal,gem/target);
      float keep=1.;
      if(dot(outgoing,outgoing)>.001){
        keep=fresnel(-dot(ray,normal),gem,target);
        vec3 toHost=top?outgoing:refract(outgoing,normal,1./host);
        vec3 origin=hit;
        if(exposed){
          float b=dot(hit,outgoing),disc=b*b+SHELL*SHELL-dot(hit,hit);
          if(b<0. && disc>0.){
            origin=hit+outgoing*(-b-sqrt(disc));toHost=refract(outgoing,normalize(origin),1./host);
          }else toHost=outgoing;
        }
        result+=weight*(1.-keep)*throughHost(origin,toHost,host);
      }
      weight*=keep;
      if(max(weight.r,max(weight.g,weight.b))<.018)break;
      ray=reflect(ray,normal);p=hit+ray*.00020;
    }
    result+=weight*lightField(ray,p)*tint;
    return result;
  }
  vec3 crystalColour(vec3 p,vec3 incident,vec3 n,int id,float medium,out float emitted){
    // One absorption spectrum per country. The RGB rays follow slightly
    // different paths through the same material and the same cut geometry.
    float shift=wavelength*dispersion;
    vec3 light=insertRay(p,incident,n,id,medium,ior+.021*shift,2.02+.028*shift,emitted);
    if(collectHighlights)highlight.rgb=light/(1.+light);
    vec3 dyeLight=dye(id)*.055;
    vec3 v=max(vec3(0),light+dyeLight)*tone*1.26;
    vec3 displayLight=v/(.68+v);
    if(emitted>0.){
      float cut=1.-abs(dot(n,normalize(p)));
      float grazing=1.-abs(dot(n,incident));
      // Light escapes most strongly near cut edges. Retain transmission in the crown.
      vec3 radial=normalize(p);
      vec2 q=uv(radial);
      float dist=edgeDistance(q);
      float edge=exp(-dist/radians(.40));
      emitted*=tone*(1.05+markLook.y*(.12*edge+.48*cut)+.22*grazing*grazing);
      // The polished lip turns toward the sidewall. Different parts of that arc
      // reflect different lamps as the globe moves through the room.
      float width=max(1.25/skyRadius,rounding*.012);
      float lip=1.-smoothstep(0.,width,dist);
      if(lip>0. && reflection>0. && markLook.y>0.){
        vec3 border=bevelNormal(radial,q);
        vec3 outward=border-radial*dot(border,radial);
        float angle=lip*1.22;
        vec3 curved=radial*cos(angle)+outward/max(.0001,length(outward))*sin(angle);
        vec3 polish=normalize(.80*curved+.20*n);
        vec3 reflected=lightField(reflect(incident,polish),p);
        vec3 glass=reflected/(1.7+reflected);
        float strength=texelFetch(palette,ivec2(id,0),0).a;
        emitted+=dot(glass,vec3(.2126,.7152,.0722))*min(1.,reflection*markLook.y)*lip*sqrt(strength);
      }
    }
    return srgb(displayLight);
  }
  int entryAt(vec3 p){
    vec2 q=uv(p);
    int id=country(q);
    return id>0 && faceGap(p,q)>=-.000001?id:0;
  }
  int firstInsert(vec3 crown,vec3 ray,float limit,out vec3 hit,out vec3 normal){
    hit=crown;
    bool top;
    int id=entryAt(crown);
    if(id>0){normal=faceNormal(crown,uv(crown),top);return id;}
    float lo=0.;
    for(int j=1;j<=12;j++){
      float hi=limit*float(j)/12.;
      id=entryAt(crown+ray*hi);
      if(id>0){
        for(int k=0;k<7;k++){
          float mid=.5*(lo+hi);
          if(entryAt(crown+ray*mid)==id)hi=mid;else lo=mid;
        }
        hit=crown+ray*hi;
        if(country(uv(crown+ray*lo))==id)normal=faceNormal(hit,uv(hit),top);
        else normal=sideNormal(hit,ray);
        if(dot(ray,normal)>0.)normal=-normal;
        return id;
      }
      lo=hi;
    }
    return 0;
  }
  vec3 oceanRay(vec3 p,vec3 incident,float glass){
    vec3 n=normalize(p), d=refract(incident,n,1./glass);
    float b=dot(p,d);
    vec3 exitPoint=p-2.*b*d; // second intersection with the spherical glass shell
    vec3 exitNormal=normalize(exitPoint);
    vec3 outgoing=refract(d,-exitNormal,glass);
    if(dot(outgoing,outgoing)<.01)outgoing=reflect(d,exitNormal);
    vec3 background=rearScene(p,d,exitPoint,outgoing,glass);
    vec3 body=mix(vec3(.09,.16,.23),background,water);
    vec3 reflectDir=reflect(incident,n);
    vec3 studioLight=env(reflectDir,2.7+rough*3.,p);
    // Soft shoulder for the studio highlights; retain a hairline at grazing angles.
    vec3 card=studioLight/(vec3(1.)+studioLight*.62);
    float f=fresnel(-dot(incident,n),1.,glass);
    if(collectHighlights){
      vec3 shine=sqrt(f)*reflection*(studioLight*.64);
      highlight.rgb=shine/(1.+shine);
    }
    vec3 glassLight=card*(.08+.65*reflection)+vec3(.13,.16,.20);
    return (1.-f)*body+sqrt(f)*(glassLight*.62)
        +f*f*vec3(.24,.30,.39);
  }
  vec3 inlay(vec3 surface,vec3 entry,vec3 incident,vec3 n,int id,float medium){
    float emitted;
    vec3 top=crystalColour(entry,incident,n,id,medium,emitted);
    // The continuous outer polish adds a reflection across the coloured glass.
    vec3 coat=env(reflect(-basis[2],surface),2.+rough*4.,entry);
    if(collectHighlights){
      vec3 shine=coat*fresnel(dot(surface,basis[2]),1.,ior)*reflection;
      highlight.rgb=max(highlight.rgb,shine/(1.+shine));
    }
    top+=coat/(.8+coat)*fresnel(dot(surface,basis[2]),1.,ior)*reflection*.62;
    vec3 face=min(top,vec3(1));
    return emitted>0.?litFace(face,id,emitted):face;
  }
  void main(){
    highlight=vec4(0.,0.,0.,1.);
    vec2 xy=(vec2(gl_FragCoord.x,size.y-gl_FragCoord.y)-centre)/radius;
    xy.y=-xy.y;float rr=dot(xy,xy);
    float crown=crownRadius();
    if(rr>=crown*crown){pixel=vec4(0.);return;}
    float host=ior+.021*wavelength*dispersion;
    vec3 incident=-basis[2],entry,n,viewRay=incident;
    float shellZ=sqrt(max(0.,SHELL*SHELL-rr));
    vec3 p=basis*vec3(xy,shellZ),surface=p;
    float medium=1.,silhouette=SHELL;
    int id=0;
    if(relief>0.){
      float topZ=sqrt(max(0.,crown*crown-rr));
      vec3 start=basis*vec3(xy,topZ);
      float interval=rr<SHELL*SHELL?topZ-shellZ:2.*topZ;
      id=firstInsert(start,incident,interval,entry,n);
      if(id>0){surface=normalize(entry);silhouette=crown;}
    }
    if(id==0){
      if(rr>=SHELL*SHELL){pixel=vec4(0.);return;}
      viewRay=refract(incident,normalize(p),1./host);medium=host;
      id=firstInsert(p,viewRay,searchLimit(p,viewRay,depth),entry,n);
    }
    if(id>0){
      float a=clamp((silhouette-sqrt(rr))*radius,0.,1.);
      vec3 colour=inlay(surface,entry,viewRay,n,id,medium);
      colour*=openingExposure(entry,n);
      pixel=vec4(colour*a,a);return;
    }
    vec3 colour=oceanRay(p,incident,host);
    colour*=openingExposure(p,normalize(p));
    float a=clamp((SHELL-sqrt(rr))*radius,0.,1.);
    pixel=vec4(clamp(colour,0.,1.)*a,a);
  }`;

  const bareCrystalFragment=`#version 300 es
precision highp float;
uniform vec4 planes[168];
uniform int planeCount, dome;
uniform mat3 basis;
uniform vec2 centre;
uniform float radius,ior,water,reflection,dispersion,moonChroma;
uniform vec3 stoneTint;
uniform float contrast,shadow;
uniform bool glints;
uniform sampler2D moonBackdrop;
uniform int roomCount;
uniform vec4 roomPose[6],roomColour[6],roomAcross[6],roomAlong[6],moonPlacement;
uniform float rough;
const float PI=3.14159265;
vec3 roomOrigin(vec3 point){return moonPlacement.xyz+moonPlacement.w*(transpose(basis)*point);}
// A finite light source casts a soft, partially transmitting shadow through the globe.
float visibility(vec3 origin, vec3 delta,float size){
  float t=clamp(-dot(origin,delta)/max(dot(delta,delta),.0001),0.,1.);
  float clearance=length(origin+t*delta);
  float width=.025+size*t;
  return mix(1.,.15+.85*smoothstep(1.-width,1.+width,clearance),shadow);
}
${sharedRoomLight.replace('roomColour[i].a*(bounce','roomColour[i].a*visibility(origin,delta,roomPose[i].w)*(bounce')}
layout(location=0) out vec4 pixel;
layout(location=1) out vec4 peak;
vec3 facetLight(vec3 point,vec3 normal){
  vec3 origin=roomOrigin(point),N=normalize(transpose(basis)*normal);
  vec3 sum=vec3(0.);
  for(int i=0;i<roomCount;i++){
    vec3 delta=roomPose[i].xyz-origin;
    float d=max(length(delta),.001);
    vec3 L=delta/d;
    float size=roomPose[i].w;
    float emit=1.;
    if(roomAcross[i].w>.5 && roomAcross[i].w<2.5){
      vec3 axis=cross(roomAcross[i].xyz,roomAlong[i].xyz);
      emit=max(0.,dot(L,axis));
    }
    float wrap=clamp(size/d,.02,.65);
    float incident=max(0.,(dot(N,L)+wrap)/(1.+wrap));
    sum+=roomColour[i].rgb*roomColour[i].a*emit*visibility(origin,delta,size)*incident/(.24+.58*d*d);
  }
  return sum;
}

// Clip a ray against every supporting plane. Its two endpoints lie on the same uncoated solid.
bool segment(vec3 p,vec3 d,out float nearT,out float farT,out vec3 nearN,out vec3 farN){
  nearT=-100.;farT=100.;nearN=vec3(0.);farN=vec3(0.);
  if(dome==1){
    float b=dot(p,d),q=b*b-dot(p,p)+1.;if(q<0.)return false;
    nearT=-b-sqrt(q);farT=-b+sqrt(q);nearN=normalize(p+nearT*d);farN=normalize(p+farT*d);return true;
  }
  for(int i=0;i<168;i++){
    if(i==planeCount)break;
    vec3 n=planes[i].xyz;float slope=dot(d,n),dist=planes[i].w-dot(n,p);
    if(abs(slope)<.00001){if(dist<0.)return false;continue;}
    float t=dist/slope;
    if(slope<0. && t>nearT){nearT=t;nearN=n;}
    if(slope>0. && t<farT){farT=t;farN=n;}
    if(nearT>farT)return false;
  }
  return farT>=nearT;
}
vec3 sceneAt(vec2 p){return texture(moonBackdrop,clamp(.5+p*vec2(1.,-1.)/3.4,0.,1.)).rgb;}
void main(){
  peak=vec4(0.);
  vec2 xy=(gl_FragCoord.xy-centre)/radius;
  vec3 origin=basis*vec3(xy,2.5),incident=-basis[2],n,bn;float a,b;
  if(!segment(origin,incident,a,b,n,bn)){pixel=vec4(0.);return;}
  vec3 hit=origin+a*incident,inside=refract(incident,n,1./ior);
  vec3 unused,back;float enter,exitT;
  segment(hit+.0002*inside,inside,enter,exitT,unused,back);
  vec3 leave=hit+inside*max(exitT,0.);
  vec3 outRay=refract(inside,-back,ior);
  vec3 pathDir=inside;
  for(int j=0;j<5;j++){
    if(dot(outRay,outRay)>.01)break;
    pathDir=reflect(pathDir,back);
    vec3 start=leave+.0002*pathDir;float t;vec3 normal;
    if(!segment(start,pathDir,enter,t,unused,normal))break;
    leave=start+max(t,0.)*pathDir;back=normal;
    outRay=refract(pathDir,-normal,ior);
  }
  bool escaped=dot(outRay,outRay)>.01;
  vec3 exitView=transpose(basis)*leave,d=transpose(basis)*outRay;
  vec2 refracted=exitView.xy+.36*d.xy/(.65+abs(d.z));
  vec2 lookup=mix(xy,refracted,.42),shift=lookup-xy;
  vec3 background=sceneAt(lookup);
  if(dispersion>.001){background.r=sceneAt(lookup+shift*.025*dispersion).r;background.b=sceneAt(lookup-shift*.025*dispersion).b;}
  float cosine=max(dot(n,basis[2]),0.),f=.035+.75*pow(1.-cosine,3.);
  float bulk=clamp((b-a)*.52,.04,1.);
  vec3 hue=stoneTint/max(stoneTint.r,max(stoneTint.g,stoneTint.b));
  vec3 filterColour=exp(-(.08+1.-hue)*bulk*moonChroma*1.12);
  vec3 surface=lightField(reflect(incident,n),hit),fill=lightField(n,hit);
  vec3 rear=escaped?lightField(outRay,leave):vec3(0.);
  vec3 body=hue*(fill/(1.+fill))*.52*moonChroma;
  float trans=clamp(water,0.,1.);
  vec3 diffuse=body*(.37+(1.-.74*trans)*bulk);
  vec3 skyLinear=mix(background/12.92,pow((background+.055)/1.055,vec3(2.4)),step(vec3(.04045),background));
  vec3 specular=(.36+.52*f)*surface;
  if(escaped)specular+=.24*trans*filterColour*rear;
  vec3 direct=facetLight(hit,n);
  vec3 directional=direct*filterColour*(.22+.16*bulk);
  vec3 lit=(mix(diffuse,directional,contrast)+reflection*specular)*openingExposure(hit,n);
  if(glints){
    vec3 energy=reflection*specular;
    peak=vec4(energy/(1.+energy),1.);
  }
  vec3 linear=lit/(1.+lit);
  if(escaped)linear+=skyLinear*filterColour*trans;
  vec3 display=mix(12.92*linear,1.055*pow(max(linear,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),linear));
  pixel=vec4(clamp(display,0.,1.),1.);
}`;
  function prepareContext() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {alpha:true,antialias:false,depth:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});
    if (!gl) return null;
    const parallel=gl.getExtension('KHR_parallel_shader_compile');
    function compile(kind, code) {
      const shader=gl.createShader(kind);
      gl.shaderSource(shader,code); gl.compileShader(shader);
      return shader;
    }
    function submit(v,f){
      const p=gl.createProgram();
      const vs=compile(gl.VERTEX_SHADER,v),fs=compile(gl.FRAGMENT_SHADER,f);
      gl.attachShader(p,vs);gl.attachShader(p,fs);
      gl.linkProgram(p);
      gl.deleteShader(vs);gl.deleteShader(fs);
      return p;
    }
    // A recorded opening never uses the moving studio lamp. Avoid compiling
    // its lighting path into every reflection and refraction in the live scene.
    const recorded=!!parent.document.getElementById('crystalOpeningMedia');
    const lightingSource=source=>recorded?source.replace('#version 300 es','#version 300 es\n#define RECORDED_OPENING'):source;
    const globe=submit(vertex,lightingSource(fragment)),moon=submit(vertex,lightingSource(bareCrystalFragment));
    gl.flush();
    return {canvas,gl,parallel,submit,globe,moon};
  }
  let prepared;
  window.warmCrystalOptics=()=>{
    if(prepared===undefined)prepared=prepareContext();
  };
  window.whenCrystalShaderReady=initialize=>{
    const state=prepared;
    if(!state?.parallel){initialize();return;}
    function check(){
      if(state.gl.isContextLost() || state.gl.getProgramParameter(state.globe,state.parallel.COMPLETION_STATUS_KHR))initialize();
      else setTimeout(check,32);
    }
    check();
  };
  function createRenderer(stage, onChange, borderCurves, invalidate) {
    window.warmCrystalOptics();
    if(!prepared)return null;
    const {canvas,gl,parallel,submit,globe:program,moon}=prepared;
    const info=gl.getExtension('WEBGL_debug_renderer_info');
    const adapter=info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):null;
    function checked(p){
      if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p)||'Crystal shader link failed');
      return p;
    }
    function link(v,f){return checked(submit(v,f));}
    checked(program);
    const darkLamp=[0,0,0,0];
    let orbitLamp=darkLamp;
    let moonPass=null,globeMaterialKey=null,moonQuality=null,materialRevision=0;
    function renderMoon(jewel,pose,m,opts){
  if(!ready || globeMaterialKey===null)return null;
  if(!moonPass){
    if(parallel && !gl.getProgramParameter(moon,parallel.COMPLETION_STATUS_KHR))return null;
    const p=checked(moon);
    const locs={};
    for(let j=0;j<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);j++){
      const u=gl.getActiveUniform(p,j),name=u.name.replace(/\[0\]$/,'');
      locs[name]=gl.getUniformLocation(p,u.name);
    }
    const out=document.createElement('canvas');
    moonPass={p,u:locs,ctx:out.getContext('2d'),target:target(14),peaks:target(14),resolved:target(14),backdrop:gl.createTexture(),cut:null};
    gl.useProgram(p);
    gl.uniform1i(locs.moonBackdrop,15);
  }
  const p=moonPass,u=p.u;
  if(p.firstDrawFence){
    const status=gl.clientWaitSync(p.firstDrawFence,0,0);
    if(status===gl.TIMEOUT_EXPIRED)return null;
    gl.deleteSync(p.firstDrawFence);p.firstDrawFence=null;
  }
  gl.useProgram(p.p);
  if(u.orbitLamp)gl.uniform4fv(u.orbitLamp,orbitLamp);
  if(p.lightRevision!==materialRevision){
    gl.uniform1f(u.rough,m.roughness/100);
    const lamps=m.roomLights;
    gl.uniform1i(u.roomCount,lamps.length);
    if(lamps.length){
      gl.uniform4fv(u.roomPose,lamps.flatMap(l=>[l.x,l.y,l.z,l.size*.005]));
      gl.uniform4fv(u.roomColour,lamps.flatMap(l=>[...linearColour(l.color),l.power*.01]));
      uploadLampAxes(lamps,u);
    }
    p.lightRevision=materialRevision;
  }
  gl.uniform4fv(u.moonPlacement,pose.placement);
  if(p.cut!==jewel.cut || p.planes!==jewel.planes || p.tint!==jewel.tint){
    gl.uniform1i(u.dome,jewel.smooth?1:0);
    gl.uniform1i(u.planeCount,jewel.smooth?0:jewel.planes.length/4);
    if(!jewel.smooth)gl.uniform4fv(u.planes,jewel.planes);
    gl.uniform3f(u.stoneTint,...[1,3,5].map(i=>parseInt(jewel.tint.slice(i,i+2),16)/255));
    p.cut=jewel.cut;p.planes=jewel.planes;p.tint=jewel.tint;
  }
  gl.activeTexture(gl.TEXTURE15);gl.bindTexture(gl.TEXTURE_2D,p.backdrop);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,pose.backdrop);
  gl.uniform1f(u.ior,opts.follow?m.ior:1+.82*opts.bend/100);
  gl.uniform1f(u.water,(opts.follow?m.transmission:opts.transmission)/100);
  gl.uniform1f(u.dispersion,(opts.follow?m.dispersion:opts.fire)/100);
  gl.uniform1f(u.reflection,(opts.follow?m.reflection:opts.polish)/100);
  const n=Math.min(deviceLimit,4096,Math.ceil(2*pose.r*moonQuality.output)+2);
  const rawSize=Math.min(deviceLimit,4096,Math.max(n,Math.ceil(n*moonQuality.samples/moonQuality.output)));
  if(!p.image||p.image.width!==n){p.ctx.canvas.width=p.ctx.canvas.height=n;p.image=p.ctx.createImageData(n,n);p.bytes=new Uint8Array(p.image.data.buffer);}
  resizeTarget(p.target,rawSize,rawSize);gl.bindFramebuffer(gl.FRAMEBUFFER,p.target.framebuffer);
  gl.viewport(0,0,rawSize,rawSize);gl.uniformMatrix3fv(u.basis,false,pose.basis);
  gl.uniform2f(u.centre,rawSize/2,rawSize/2);gl.uniform1f(u.radius,(n/2-1)*rawSize/n);
  gl.uniform1f(u.moonChroma,opts.chroma/100);
  gl.uniform1f(u.contrast,opts.contrast/100);gl.uniform1f(u.shadow,opts.shadow/100);
  gl.uniform1i(u.glints,m.flare>0);
  if(m.flare>0)resizeTarget(p.peaks,rawSize,rawSize);
  gl.bindFramebuffer(gl.FRAMEBUFFER,p.target.framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.TEXTURE_2D,m.flare>0?p.peaks.texture:null,0);
  gl.drawBuffers(m.flare>0?[gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]:[gl.COLOR_ATTACHMENT0]);
  p.ctx.canvas.glint=null;
  try{
    gl.colorMask(true,true,true,true);gl.drawArrays(gl.TRIANGLES,0,3);
    // Some drivers finish translating the shader at the first actual draw.
    // Never make the interface wait for that draw in a synchronous readPixels.
    if(!p.started){
      p.started=true;p.firstDrawFence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
      gl.flush();if(p.firstDrawFence)return null;
    }
    if(m.flare>0){
      if(p.mask?.length!==rawSize*rawSize*4)p.mask=new Uint8Array(rawSize*rawSize*4);
      gl.readBuffer(gl.COLOR_ATTACHMENT1);gl.readPixels(0,0,rawSize,rawSize,gl.RGBA,gl.UNSIGNED_BYTE,p.mask);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      let best=.38;
      for(let k=0;k<p.mask.length;k+=4){
        const score=(.2126*p.mask[k]+.7152*p.mask[k+1]+.0722*p.mask[k+2])/255;
        if(score<=best)continue;
        best=score;
        p.ctx.canvas.glint={x:((k/4%rawSize+.5)/rawSize-.5)*2,y:(.5-(Math.floor(k/4/rawSize)+.5)/rawSize)*2,
          strength:Math.min(1,(score-.38)/.45)**1.5};
      }
    }
    if(moonQuality.aa!=='off'){
      resizeTarget(p.resolved,n,n);gl.bindFramebuffer(gl.FRAMEBUFFER,p.resolved.framebuffer);
      gl.colorMask(true,true,true,true);gl.viewport(0,0,n,n);gl.useProgram(resolveProgram);
      gl.activeTexture(gl.TEXTURE14);gl.bindTexture(gl.TEXTURE_2D,p.target.texture);
      const source=gl.getUniformLocation(resolveProgram,'source');gl.uniform1i(source,14);
      gl.uniform2f(resolveSize,n,n);gl.uniform1i(useFxaa,moonQuality.aa==='fxaa');gl.drawArrays(gl.TRIANGLES,0,3);
      gl.uniform1i(source,12);
    }
    gl.readPixels(0,0,n,n,gl.RGBA,gl.UNSIGNED_BYTE,p.bytes);
  }finally{
    gl.colorMask(true,true,true,true);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,canvas.width,canvas.height);gl.useProgram(program);
  }
  p.ctx.putImageData(p.image,0,0);return p.ctx.canvas;
}
    // Reduce current-frame optical highlights without losing the winning texel.
    // Each tile stores an integer offset and a 16-bit score in RGBA8.
    const scoreGLSL=`
      float highlightScore(vec3 optical,vec4 visible){
        vec3 weights=vec3(.2126,.7152,.0722);
        float energy=dot(optical,weights);
        return energy*smoothstep(.39,.80,energy)*visible.a*smoothstep(.48,.82,dot(visible.rgb,weights));
      }`;
    const tileGLSL=`
      vec4 recordPeak(ivec2 offset,int score){
        return vec4(offset,score/256,score%256)/255.;
      }
      int scoreOf(ivec4 packedValue){return packedValue.b*256+packedValue.a;}`;
    const brightProgram=link(vertex,`#version 300 es
      precision highp float;
      precision highp int;
      uniform highp sampler2D opticalLight,scene;
      out vec4 pixel;
      ${scoreGLSL}
      ${tileGLSL}
      void main(){
        ivec2 start=ivec2(gl_FragCoord.xy)*4,size=textureSize(scene,0),winner=ivec2(0);
        int best=0;
        for(int y=0;y<4;y++)for(int x=0;x<4;x++){
          ivec2 offset=ivec2(x,y),pos=start+offset;if(any(greaterThanEqual(pos,size)))continue;
          float s=highlightScore(texelFetch(opticalLight,pos,0).rgb,texelFetch(scene,pos,0));
          int score=int(round(s*65535.));
          if(score>best){best=score;winner=offset;}
        }
        pixel=recordPeak(winner,best);
      }`);
    const tileProgram=link(vertex,`#version 300 es
      precision highp float;
      precision highp int;
      uniform highp sampler2D highlights;
      out vec4 pixel;
      ${tileGLSL}
      void main(){
        ivec2 start=ivec2(gl_FragCoord.xy)*12,size=textureSize(highlights,0),winner=ivec2(0);
        int best=0;
        for(int y=0;y<12;y++)for(int x=0;x<12;x++){
          ivec2 offset=ivec2(x,y),pos=start+offset;if(any(greaterThanEqual(pos,size)))continue;
          ivec4 entry=ivec4(round(texelFetch(highlights,pos,0)*255.));
          int score=scoreOf(entry);
          if(score>best){best=score;winner=offset*4+entry.rg;}
        }
        pixel=recordPeak(winner,best);
      }`);
    const sourceProgram=link(vertex,`#version 300 es
      precision highp float;
      precision highp int;
      uniform highp sampler2D peaks;
      out vec4 pixel;
      ${tileGLSL}
      void main(){
        ivec2 size=textureSize(peaks,0),winner=ivec2(0);int best=0;
        for(int y=0;y<size.y;y++)for(int x=0;x<size.x;x++){
          ivec2 tile=ivec2(x,y);
          ivec4 entry=ivec4(round(texelFetch(peaks,tile,0)*255.));
          int score=scoreOf(entry);
          if(score>best){best=score;winner=tile*48+entry.rg;}
        }
        pixel=vec4(winner%256,winner/256)/255.;
      }`);
    const flareProgram=link(vertex,`#version 300 es
      precision highp float;
      precision highp int;
      uniform highp sampler2D scene,opticalLight,source;
      ${scoreGLSL}
      uniform vec2 outputSize;
      uniform float strength,pixelScale,extent;
      out vec4 pixel;
      void main(){
        vec4 base=texelFetch(scene,ivec2(gl_FragCoord.xy),0);
        ivec4 coords=ivec4(round(texelFetch(source,ivec2(0),0)*255.));
        ivec2 origin=coords.rg+256*coords.ba;
        float footprint=clamp(min(outputSize.x,outputSize.y)/pixelScale/680.,.45,1.);
        vec2 delta=(gl_FragCoord.xy-(vec2(origin)+.5))/(pixelScale*footprint);
        float r=length(delta);
        if(r>=30.*extent){pixel=base;return;}
        vec3 tint=texelFetch(opticalLight,origin,0).rgb;
        float glint=smoothstep(.08,.60,highlightScore(tint,texelFetch(scene,origin,0)));
        tint=mix(vec3(1.,.94,.94),tint/max(.02,max(tint.r,max(tint.g,tint.b))),.23);
        vec3 star=vec3(1.,.98,.96)*exp(-r*r/4.5)+.17*tint*exp(-r/3.5);
        for(int i=0;i<3;i++){
          float k=float(i),angle=.25+k*1.0472;
          vec2 dir=vec2(cos(angle),sin(angle));
          float along=abs(dot(delta,dir)),across=abs(dot(delta,vec2(-dir.y,dir.x)));
          float span=i==1?11.:i==0?7.:4.5;
          star+=tint*.54*exp(-along/(span*extent)-across/(.48+.012*along/extent));
        }
        vec3 glow=strength*glint*star*(1.-smoothstep(16.,30.,r/extent));
        float a=max(glow.r,max(glow.g,glow.b));
        pixel=vec4(min(vec3(1.),base.rgb+glow),min(1.,base.a+(1.-base.a)*a));
      }`);
    const resolveProgram=link(vertex,`#version 300 es
      precision highp float;
      uniform sampler2D source;
      uniform vec2 outputSize;
      uniform bool fxaa;
      out vec4 pixel;
      float luma(vec4 c){return dot(c.rgb,vec3(.299,.587,.114))+.15*c.a;}
      void main(){
        vec2 uv=gl_FragCoord.xy/outputSize,texel=1./vec2(textureSize(source,0));
        vec4 centre=texture(source,uv);
        // At 2x per axis a linear sample lands at the centre of four ray samples.
        if(!fxaa){pixel=centre;return;}
        float nw=luma(texture(source,uv-texel)),se=luma(texture(source,uv+texel));
        float ne=luma(texture(source,uv+texel*vec2(1.,-1.))),sw=luma(texture(source,uv+texel*vec2(-1.,1.)));
        float mid=luma(centre),lo=min(mid,min(min(nw,ne),min(sw,se))),hi=max(mid,max(max(nw,ne),max(sw,se)));
        if(hi-lo<max(.025,hi*.10)){pixel=centre;return;}
        vec2 dir=vec2(sw+se-nw-ne,nw+sw-ne-se);
        float reduce=max(.008,(nw+ne+sw+se)*.03125);
        dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+reduce),vec2(-8.),vec2(8.))*texel;
        vec4 inner=.5*(texture(source,uv-dir/6.)+texture(source,uv+dir/6.));
        vec4 outer=.5*inner+.25*(texture(source,uv-.5*dir)+texture(source,uv+.5*dir));
        float val=luma(outer);pixel=val<lo||val>hi?inner:outer;
      }`);
    gl.useProgram(resolveProgram);
    gl.uniform1i(gl.getUniformLocation(resolveProgram,'source'),12);
    const resolveSize=gl.getUniformLocation(resolveProgram,'outputSize'),useFxaa=gl.getUniformLocation(resolveProgram,'fxaa');
    const flareUniforms=Object.fromEntries(['outputSize','strength','pixelScale','extent','source'].map(k=>[k,gl.getUniformLocation(flareProgram,k)]));
    gl.useProgram(brightProgram);gl.uniform1i(gl.getUniformLocation(brightProgram,'opticalLight'),10);
    gl.uniform1i(gl.getUniformLocation(brightProgram,'scene'),6);
    gl.useProgram(tileProgram);gl.uniform1i(gl.getUniformLocation(tileProgram,'highlights'),7);
    gl.useProgram(sourceProgram);gl.uniform1i(gl.getUniformLocation(sourceProgram,'peaks'),11);
    gl.useProgram(flareProgram);gl.uniform1i(gl.getUniformLocation(flareProgram,'scene'),6);gl.uniform1i(gl.getUniformLocation(flareProgram,'opticalLight'),10);
    function target(unit){
      const framebuffer=gl.createFramebuffer(),texture=gl.createTexture();
      gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      return {framebuffer,texture,unit,w:0,h:0};
    }
    const sceneTarget=target(6),brightTarget=target(7),sourceTarget=target(9);
    const opticalTarget=target(10),peaksTarget=target(11),resolveTarget=target(12);
    gl.bindFramebuffer(gl.FRAMEBUFFER,sceneTarget.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.TEXTURE_2D,opticalTarget.texture,0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    function resizeTarget(t,w,h){
      if(t.w===w && t.h===h)return;
      gl.activeTexture(gl.TEXTURE0+t.unit);gl.bindTexture(gl.TEXTURE_2D,t.texture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      t.w=w;t.h=h;
    }
    function showFlare(w,h,scale,m,destination){
      gl.disable(gl.DITHER);
      const bw=Math.max(1,Math.ceil(w/4)),bh=Math.max(1,Math.ceil(h/4));
      resizeTarget(brightTarget,bw,bh);
      gl.bindFramebuffer(gl.FRAMEBUFFER,brightTarget.framebuffer);gl.viewport(0,0,bw,bh);
      gl.useProgram(brightProgram);gl.drawArrays(gl.TRIANGLES,0,3);
      const tw=Math.ceil(bw/12),th=Math.ceil(bh/12);
      resizeTarget(peaksTarget,tw,th);gl.bindFramebuffer(gl.FRAMEBUFFER,peaksTarget.framebuffer);
      gl.viewport(0,0,tw,th);gl.useProgram(tileProgram);gl.drawArrays(gl.TRIANGLES,0,3);
      resizeTarget(sourceTarget,1,1);gl.bindFramebuffer(gl.FRAMEBUFFER,sourceTarget.framebuffer);
      gl.viewport(0,0,1,1);gl.useProgram(sourceProgram);gl.drawArrays(gl.TRIANGLES,0,3);
      gl.enable(gl.DITHER);
      gl.bindFramebuffer(gl.FRAMEBUFFER,destination);
      gl.viewport(0,0,w,h);gl.useProgram(flareProgram);
      gl.uniform2f(flareUniforms.outputSize,w,h);
      gl.uniform1i(flareUniforms.source,sourceTarget.unit);
      gl.uniform1f(flareUniforms.strength,m.flare*.01);gl.uniform1f(flareUniforms.extent,m.flareSize*.01);
      gl.uniform1f(flareUniforms.pixelScale,scale);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    // Resolve the nearest point on the *finished* geographic outline. Both
    // pieces receive the same distance; the stored inward normal changes sign
    // across it. Coasts and third-country edges participate in depth testing.
    const arcProgram=link(`#version 300 es
      layout(location=0) in vec2 start;
      layout(location=1) in vec2 delta;
      layout(location=2) in vec2 ids;
      uniform vec4 geoBox;
      uniform float reach;
      out vec2 local;
      flat out vec2 segment;
      flat out ivec2 owners;
      void main(){
        float cosLat=max(.06,cos(radians(start.y+.5*delta.y)));
        owners=ivec2(ids);segment=delta*vec2(cosLat,1.);
        vec2 corner=vec2(gl_VertexID==1||gl_VertexID==3?1.:0.,gl_VertexID>=2?1.:0.);
        local=mix(min(segment,vec2(0))-reach,max(segment,vec2(0))+reach,corner);
        vec2 geo=start+local/vec2(cosLat,1.);
        vec2 tile=(geo-geoBox.xy)/vec2(geoBox.z,-geoBox.w);
        gl_Position=vec4(tile*2.-1.,0.,1.);
      }`,`#version 300 es
      precision highp float;
      precision highp int;
      uniform highp sampler2D ownership;
      uniform bool planarSides;
      in vec2 local;
      flat in vec2 segment;
      flat in ivec2 owners;
      layout(location=0) out vec4 field;
      layout(location=1) out vec4 normal;
      void main(){
        int id=int(texelFetch(ownership,ivec2(gl_FragCoord.xy),0).r*255.+.5);
        if(id!=owners.x && id!=owners.y)discard;
        float u=clamp(dot(local,segment)/max(.000000001,dot(segment,segment)),0.,1.);
        vec2 v=local-u*segment;
        float dist=length(v);
        if(dist>=1.94)discard;
        gl_FragDepth=dist/2.;
        int inside=min(owners.x,owners.y),outside=max(owners.x,owners.y);
        float side=id==inside?1.:-1.;
        vec2 inward=side*v/max(.000001,dist);
        if(planarSides){
          // First owner's face runs clockwise in east/north map coordinates.
          // Keep one normal across a facet, including its endpoint pixels.
          vec2 outward=normalize(vec2(-segment.y,segment.x));
          inward=owners.x==inside?-outward:outward;
        }
        field=vec4(float(inside)/255.,float(outside)/255.,dist/2.,1.);
        normal=vec4(.5+.5*inward,0.,1.);
      }`);
    const arcVAO=gl.createVertexArray(),segmentBuffer=gl.createBuffer();
    gl.bindVertexArray(arcVAO);gl.bindBuffer(gl.ARRAY_BUFFER,segmentBuffer);
    for(let attr=0;attr<3;attr++){
      gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,24,attr*8);
      gl.vertexAttribDivisor(attr,1);
    }
    gl.bindVertexArray(null);
    const ownership=gl.getUniformLocation(arcProgram,'ownership');
    const arcBox=gl.getUniformLocation(arcProgram,'geoBox');
    const arcReach=gl.getUniformLocation(arcProgram,'reach');
    const planarSides=gl.getUniformLocation(arcProgram,'planarSides');
    const ownerTexture=gl.createTexture();
    const loc={};
    loc.orbitLamp=gl.getUniformLocation(program,'orbitLamp');
    for(const name of 'atlas palette sky borderField borderNormals ownership geoBox straightCut panelPose markLook collectHighlights wavelength relief basis size centre skySize skyCentre radius skyRadius ior dispersion depth reflection rough tone water rounding'.split(' ')) loc[name]=gl.getUniformLocation(program,name);
    const textures=[], paletteData=new Float32Array(256*2*4);
    loc.roomCount=gl.getUniformLocation(program,'roomCount');
    loc.roomPose=gl.getUniformLocation(program,'roomPose[0]');loc.roomColour=gl.getUniformLocation(program,'roomColour[0]');
    loc.roomAcross=gl.getUniformLocation(program,'roomAcross[0]');loc.roomAlong=gl.getUniformLocation(program,'roomAlong[0]');
    function uploadLampAxes(lamps,uniforms=loc){
      const across=[],along=[];
      for(const l of lamps){
        const len=Math.hypot(l.x,l.y,l.z),n=len?[l.x/len,l.y/len,l.z/len]:[0,0,1];
        const h=Math.hypot(n[0],n[2]),u=h?[n[2]/h,0,-n[0]/h]:[1,0,0];
        const v=[n[1]*u[2],n[2]*u[0]-n[0]*u[2],-n[1]*u[0]];
        const angle=l.roll*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
        across.push(...u.map((x,i)=>c*x+s*v[i]),['round','box','strip','pin'].indexOf(l.shape));
        along.push(...v.map((x,i)=>c*x-s*u[i]),l.shape==='strip'?.16:.72);
      }
      gl.uniform4fv(uniforms.roomAcross,across);gl.uniform4fv(uniforms.roomAlong,along);
    }
    let lastRoom='';
    let ready=true, previousColours='', lastSky=null, frameKey='', nextRow=0;
    function linearColour(hex){
      return [1,3,5].map(i=>{
        const c=parseInt(hex.slice(i,i+2),16)/255;
        return c<=.04045?c/12.92:Math.pow((c+.055)/1.055,2.4);
      });
    }
    canvas.id='crystal-optics';
    canvas.setAttribute('aria-hidden','true');
    stage.before(canvas);
    gl.useProgram(program);
    for(const [unit,name] of [[0,'atlas'],[2,'palette'],[3,'sky'],[4,'borderField'],[5,'borderNormals']]){
      const tex=gl.createTexture();textures[unit]=tex;
      gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,unit<2||unit>=4?gl.REPEAT:gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,unit===0||unit===2?gl.NEAREST:gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,unit===0||unit===2?gl.NEAREST:gl.LINEAR);
      gl.uniform1i(loc[name],unit);
    }
    function bind(unit){
      gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,textures[unit]);
    }
    const arcFBO=gl.createFramebuffer();
    const depthBuffer=gl.createRenderbuffer();
    const precise=!!gl.getExtension('EXT_color_buffer_float');
    const deviceLimit=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
    const tileLimit=Math.min(3072,deviceLimit);
    let previousRadius=-1, tile=null, cachedReach=0;
    function detailWindow(v){
      const degrees=180/Math.PI;
      const screenRadius=Math.hypot(Math.max(v.x,v.w-v.x),Math.max(v.y,v.h-v.y));
      const cap=Math.asin(Math.min(1,screenRadius/v.r))*degrees;
      if(v.zoom<2.6 || cap>=82)return {box:[-180,90,360,180],w:tileLimit,h:Math.floor(tileLimit/2),world:true};
      const lon=v.lon,lat=v.lat,spanLat=Math.min(90,cap+2.2);
      const spanLon=spanLat+Math.abs(lat)>=90?180:
        Math.asin(Math.min(1,Math.sin(spanLat/degrees)/Math.cos(lat/degrees)))*degrees;
      const pxPerDeg=v.r/degrees*Math.max(1.7,v.dpr);
      const oldLon=tile?((lon-tile.box[0])%360+360)%360:0;
      if(tile && !tile.world && pxPerDeg>=tile.density*.65 && pxPerDeg<=tile.density*1.28 &&
          (tile.box[2]===360 || (oldLon>=spanLon && oldLon+spanLon<=tile.box[2])) &&
          tile.box[1]>=Math.min(90,lat+spanLat) && tile.box[1]-tile.box[3]<=Math.max(-90,lat-spanLat))return tile;
      const width=Math.min(360,spanLon*2.65),north=Math.min(90,lat+spanLat*1.33);
      const height=north-Math.max(-90,lat-spanLat*1.33);
      const pixels=n=>Math.max(128,Math.min(tileLimit,Math.ceil(n/64)*64));
      return {box:[lon-width/2,north,width,height],w:pixels(width*Math.max(.15,Math.cos(lat/degrees))*pxPerDeg),
        h:pixels(height*pxPerDeg),density:pxPerDeg,world:false};
    }
    function updateBorderField(v){
      const value=v.material.turnRadius, geometryKey=value+':'+v.material.turnAngle, next=detailWindow(v);
      const rim=Math.min(.025,(.004+v.material.depth*.00094)*.68)*v.material.rounding/100;
      const reach=Math.min(1.94,Math.max(rim,2/v.r)*180/Math.PI+.20);
      if(tile && previousRadius===geometryKey &&
          cachedReach>=reach && (next===tile || (next.world && tile.world)))return;
      const resized=!tile || tile.w!==next.w || tile.h!==next.h;
      tile=next;
      const {box,w,h}=tile;
      const geometry=borderCurves.atlas(value,box,w,h);
      if(previousRadius!==geometryKey){
        bind(0);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,1024,512,0,gl.RED,gl.UNSIGNED_BYTE,borderCurves.worldIds(1024,512));
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,arcFBO);
      if(resized){
        for(const unit of [4,5]){
          bind(unit);
          const fp=unit===4 && precise;
          gl.texImage2D(gl.TEXTURE_2D,0,fp?gl.RGBA16F:gl.RGBA8,w,h,0,gl.RGBA,fp?gl.HALF_FLOAT:gl.UNSIGNED_BYTE,null);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
          gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+unit-4,gl.TEXTURE_2D,textures[unit],0);
        }
        gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);
        gl.bindRenderbuffer(gl.RENDERBUFFER,depthBuffer);
        gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depthBuffer);
      }
      gl.activeTexture(gl.TEXTURE8);gl.bindTexture(gl.TEXTURE_2D,ownerTexture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,w,h,0,gl.RED,gl.UNSIGNED_BYTE,geometry.ids);
      gl.bindBuffer(gl.ARRAY_BUFFER,segmentBuffer);gl.bufferData(gl.ARRAY_BUFFER,geometry.segments,gl.DYNAMIC_DRAW);
      gl.viewport(0,0,w,h);gl.disable(gl.DITHER);gl.enable(gl.DEPTH_TEST);
      gl.clearBufferfv(gl.COLOR,0,[0,0,.97,0]);gl.clearBufferfv(gl.COLOR,1,[.5,.5,0,0]);
      gl.clearBufferfv(gl.DEPTH,0,[1]);gl.useProgram(arcProgram);gl.bindVertexArray(arcVAO);
      gl.uniform1i(ownership,8);gl.uniform4fv(arcBox,box);gl.uniform1f(arcReach,reach);
      gl.uniform1i(planarSides,v.material.straightCut);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,geometry.segments.length/6);
      gl.bindVertexArray(null);gl.disable(gl.DEPTH_TEST);gl.enable(gl.DITHER);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.useProgram(program);
      gl.uniform1i(loc.ownership,8);gl.uniform4fv(loc.geoBox,box);
      canvas.dataset.detail=tile.world?'world':'local';
      canvas.dataset.texelDegrees=(box[3]/h).toFixed(5);
      previousRadius=geometryKey;cachedReach=reach;
    }
    canvas.addEventListener('webglcontextlost',e=>{
      e.preventDefault();ready=false;canvas.hidden=true;onChange();
    });
    return {
      get ready(){return ready;},get moonQuality(){return moonQuality;},canvas,adapter,renderMoon,
      draw(v){
        const m=v.material;
        const nextLamp=v.openingLamp||darkLamp;
        if((nextLamp===darkLamp)!==(orbitLamp===darkLamp))materialRevision++;
        orbitLamp=nextLamp;
        // Keep the sampling grid fixed when the user toggles the local glint.
        const pad=v.r*(1+m.relief*.00045)+92, left=Math.max(0,Math.floor(v.x-pad)), top=Math.max(0,Math.floor(v.y-pad));
        const width=Math.min(v.w-left,Math.ceil(v.x+pad)-left), height=Math.min(v.h-top,Math.ceil(v.y+pad)-top);
        const quick=v.gesture || v.spinning;
        const stillScale=v.fixedScale?v.dpr:Math.min(2.5,Math.max(1.6,v.dpr));
        const desired=quick && v.motionScale?Math.min(1,v.dpr):stillScale;
        const limit=Math.min(deviceLimit/Math.max(width,height),Math.sqrt(16777216/(width*height)));
        const outScale=Math.min(desired,limit),aa=v.antiAlias!=='off';
        const outputW=Math.max(1,Math.round(width*outScale)),outputH=Math.max(1,Math.round(height*outScale));
        const scale=Math.min(outScale*(v.antiAlias==='ssaa'?2:1),limit);
        const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
        if(canvas.width!==outputW||canvas.height!==outputH){canvas.width=outputW;canvas.height=outputH;}
        Object.assign(canvas.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
        this.bounds=[left,top,width,height];
        updateBorderField(v);
        gl.viewport(0,0,w,h);gl.useProgram(program);
        gl.uniform4fv(loc.orbitLamp,orbitLamp);
        const colours=v.countries.map((c,i)=>c.unclaimed?'#92939f':v.fills[i]||v.palette[c.colorIdx%v.palette.length]);
        const powers=v.countries.map((c,i)=>!c.unclaimed?v.markPowerAt(i):0);
        const key=colours.join('')+powers.join(',');
        if(key!==previousColours){
          colours.forEach((c,i)=>{let hex=c.slice(1);if(hex.length===3)hex=hex.split('').map(k=>k+k).join('');
            const n=parseInt(hex,16),offset=(i+1)*4;
            paletteData.set([(n>>16)/255,((n>>8)&255)/255,(n&255)/255,powers[i]],offset);
            const country=v.countries[i];
            paletteData.set([...country.labV,Math.sin(Math.min(1.4,country.labRad))],256*4+offset);
          });
          bind(2);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,256,2,0,gl.RGBA,gl.FLOAT,paletteData);previousColours=key;
        }
        if(lastSky!==v.skyVersion){
          bind(3);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,v.sky);lastSky=v.skyVersion;
        }
        gl.uniformMatrix3fv(loc.basis,false,v.right.concat(v.up,v.front));
        gl.uniform2f(loc.size,w,h);gl.uniform2f(loc.centre,(v.x-left)*scale,(v.y-top)*scale);
        gl.uniform2f(loc.skySize,v.w,v.h);gl.uniform2f(loc.skyCentre,v.x,v.y);
        gl.uniform1f(loc.radius,v.r*scale);gl.uniform1f(loc.skyRadius,v.r);
        gl.uniform1f(loc.ior,v.shellIor);
        gl.uniform1f(loc.relief,m.relief*.00045);
        gl.uniform1f(loc.dispersion,m.dispersion*.01);
        gl.uniform1f(loc.depth,.004+m.depth*.00094);
        gl.uniform1f(loc.reflection,m.reflection*.01);gl.uniform1f(loc.rough,m.roughness*.01);
        gl.uniform1f(loc.tone,.69+m.tone*.0062);gl.uniform1f(loc.water,m.transmission*.01);
        gl.uniform1f(loc.rounding,m.rounding*.01);
        gl.uniform1i(loc.straightCut,m.straightCut);
        const roomKey=JSON.stringify(m.roomLights);
        if(roomKey!==lastRoom){
          const lamps=m.roomLights;
          gl.uniform1i(loc.roomCount,lamps.length);
          if(lamps.length){
            gl.uniform4fv(loc.roomPose,lamps.flatMap(l=>[l.x,l.y,l.z,l.size*.005]));
            gl.uniform4fv(loc.roomColour,lamps.flatMap(l=>[...linearColour(l.color),l.power*.01]));
            uploadLampAxes(lamps);
          }
          lastRoom=roomKey;
        }
        const progressive=v.zoom>=2.6 && !quick && !v.exporting && !v.openingLamp;
        const signature=[v.lon,v.lat,v.r,v.x,v.y,w,h,outputW,outputH,v.antiAlias,v.skyVersion,key,roomKey,...Object.values(m)].join('/');
        if(progressive && frameKey===signature && nextRow>=h)return;
        gl.uniform3f(loc.panelPose,m.panelEast/100,m.panelNorth/100,m.panelGap/100);
        gl.uniform2f(loc.markLook,m.markChroma/100,m.markEdge/100);
        gl.uniform1i(loc.collectHighlights,m.flare>0);
        if(aa)resizeTarget(resolveTarget,w,h);
        if(aa && !m.flare)gl.bindFramebuffer(gl.FRAMEBUFFER,resolveTarget.framebuffer);
        if(m.flare){resizeTarget(sceneTarget,w,h);resizeTarget(opticalTarget,w,h);gl.bindFramebuffer(gl.FRAMEBUFFER,sceneTarget.framebuffer);}
        if(!progressive || frameKey!==signature){
          frameKey=progressive?signature:'';nextRow=0;
          if(progressive){
            gl.uniform1f(loc.wavelength,0);
            gl.drawArrays(gl.TRIANGLES,0,3);
          }
        }
        if(progressive){
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(0,nextRow,w,Math.min(160,h-nextRow));
        }
        if(m.dispersion===0){
          gl.uniform1f(loc.wavelength,0);gl.drawArrays(gl.TRIANGLES,0,3);
        }else{
          for(let channel=0;channel<3;channel++){
            gl.colorMask(channel===0,channel===1,channel===2,true);
            gl.uniform1f(loc.wavelength,channel-1);
            gl.drawArrays(gl.TRIANGLES,0,3);
          }
          gl.colorMask(true,true,true,true);
        }
        if(progressive){
          gl.disable(gl.SCISSOR_TEST);nextRow+=160;
          if(nextRow<h)requestAnimationFrame(invalidate);
        }
        if(m.flare)showFlare(w,h,scale,m,aa?resolveTarget.framebuffer:null);
        if(aa){
          gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,outputW,outputH);
          gl.useProgram(resolveProgram);gl.uniform2f(resolveSize,outputW,outputH);
          gl.uniform1i(useFxaa,v.antiAlias==='fxaa');gl.drawArrays(gl.TRIANGLES,0,3);
        }
        const nextMaterial=JSON.stringify(m);
        if(nextMaterial!==globeMaterialKey){materialRevision++;globeMaterialKey=nextMaterial;}
        moonQuality={output:outScale,samples:scale,aa:v.antiAlias,revision:materialRevision};
        canvas.dataset.antiAlias=v.antiAlias;
        canvas.dataset.quality=quick?'moving':progressive && nextRow<h?'refining':'full';
      }
    };
  }
  window.createCrystalOptics=createRenderer;
})();
