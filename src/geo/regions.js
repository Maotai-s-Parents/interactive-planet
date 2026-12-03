/* On a unit sphere a small circle of angular radius rho has geodesic
   curvature cot(rho). All distances exposed to the editor use Earth km. */
(function () {
  'use strict';
  const EARTH=6371, RAD=Math.PI/180;
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit=a=>{const n=Math.hypot(...a);return n?a.map(x=>x/n):[0,0,0];};
  const mix=(a,x,b,y)=>[x*a[0]+y*b[0],x*a[1]+y*b[1],x*a[2]+y*b[2]];
  const clamp=x=>Math.min(1,Math.max(-1,x));
  const arcLength=(a,b)=>Math.atan2(Math.hypot(...cross(a,b)),dot(a,b));
  const tangent=(p,q)=>unit(mix(q,1,p,-dot(p,q)));
  const lonlat=p=>[Math.atan2(p[2],p[0])/RAD,Math.asin(clamp(p[1]))/RAD];
  function vector(x,y){
    const c=Math.cos(y*RAD);
    return [c*Math.cos(x*RAD),Math.sin(y*RAD),c*Math.sin(x*RAD)];
  }

  // A chain ends wherever the pair of neighbouring regions changes. Each
  // shared chain is constructed once and read backwards by its other owner.
  function topology(countries){
    const points=new Map(),rings=new Map(),edges=[],islands=new Map(),holes=new Map();
    function vertex(x,y){
      const key=(x===180?-180:x)+':'+y;
      if(!points.has(key))points.set(key,{p:vector(x,y),near:new Map()});
      return points.get(key);
    }
    countries.forEach((country,id)=>country.r.forEach(raw=>{
      const loop=[];
      for(let i=0;i<raw.length;i+=2){
        const v=vertex(raw[i],raw[i+1]);
        if(loop.at(-1)!==v)loop.push(v);
      }
      if(loop[0]===loop.at(-1))loop.pop();
      rings.set(raw,loop);
      loop.forEach((v,i)=>{
        const w=loop[(i+1)%loop.length];
        if(v===w)return;
        let e=v.near.get(w);
        if(!e){e={a:v,b:w,owners:[]};edges.push(e);v.near.set(w,e);w.near.set(v,e);}
        if(!e.owners.includes(id))e.owners.push(id);
      });
    }));
    for(const v of points.values()){
      const sides=[...v.near.values()];
      v.anchor=sides.length!==2 || sides[0].owners.join()!==sides[1].owners.join();
    }
    const chains=[];
    function walk(first,edge){
      const nodes=[first];let v=first,e=edge;
      while(!e.used){
        e.used=true;
        const next=e.a===v?e.b:e.a;
        if(next===first && !first.anchor){chains.push({nodes,closed:true});return;}
        nodes.push(next);
        if(next.anchor)break;
        e=[...next.near.values()].find(other=>other!==e);v=next;
      }
      chains.push({nodes,closed:false});
    }
    for(const v of points.values())if(v.anchor)for(const e of v.near.values())if(!e.used)walk(v,e);
    for(const e of edges)if(!e.used)walk(e.a,e);
    const groups=new Map(),parents=new Map(),faces=new Map();
    const root=r=>{while(parents.has(r))r=parents.get(r);return r;};
    function join(a,b){a=root(a);b=root(b);if(a!==b)parents.set(a,b);}
    for(const country of countries){
      const parents=country.holeParents || {};
      for(const [index,parent] of Object.entries(parents)){
        holes.set(country.r[index],country.r[parent]);
        join(country.r[index],country.r[parent]);
      }
      for(const [i,raw] of country.r.entries()){
        const loop=rings.get(raw);
        loop.forEach((v,j)=>{
          const edge=v.near.get(loop[(j+1)%loop.length]);
          if(!edge || edge.owners.length<2)return;
          if(faces.has(edge))join(raw,faces.get(edge));else faces.set(edge,raw);
        });
        if(i in parents || loop.length<3 ||
           loop.some((v,j)=>v.near.get(loop[(j+1)%loop.length])?.owners.length!==1))continue;
        const area=sphericalArea(loop.map(v=>v.p));
        islands.set(raw,{area,loop});
      }
    }
    for(const [hole,parent] of holes){
      const island=islands.get(parent);
      if(!island)continue;
      const loop=rings.get(hole);
      if(loop.some((v,j)=>v.near.get(loop[(j+1)%loop.length])?.owners.length>1))islands.delete(parent);
      else island.area-=sphericalArea(loop.map(v=>v.p));
    }
    for(const raw of rings.keys()){
      const id=root(raw);
      if(!groups.has(id))groups.set(id,[]);
      groups.get(id).push(raw);
    }
    const divided=[];
    for(const parts of groups.values()){
      if(parts.length<2 || parts.every(raw=>islands.has(raw)||holes.has(raw)))continue;
      const area=parts.reduce((s,r)=>s+(holes.has(r)?-1:1)*sphericalArea(rings.get(r).map(v=>v.p)),0);
      if(area>0 && equalRadius(area)<=100){
        divided.push({parts,size:equalRadius(area)});
        for(const r of parts)islands.delete(r);
      }
    }
    return {countries,rings,chains,islands,holes,divided};
  }

  function corners(nodes,closed,km){
    const last=nodes.length-1;
    return nodes.map((v,i)=>{
      if(!closed && (i===0 || i===last))return {trim:0};
      const p=v.p, prev=nodes[(i+last)%nodes.length].p, next=nodes[(i+1)%nodes.length].p;
      const a=tangent(p,prev), b=tangent(p,next);
      const cosine=clamp(dot(a,b)), sinHalf=Math.sqrt((1-cosine)/2),cosHalf=Math.sqrt((1+cosine)/2);
      if(cosHalf<1e-7)return {trim:0};
      const arg=km/EARTH*cosHalf/Math.max(1e-15,sinHalf);
      return {a,b,sinHalf,trim:arg>=1?Infinity:Math.asin(arg)};
    });
  }
  function conflict(nodes,turns,closed){
    let index=-1,worst=1;
    for(let i=0;i<(closed?nodes.length:nodes.length-1);i++){
      const j=(i+1)%nodes.length;
      const ratio=(turns[i].trim+turns[j].trim)/Math.max(1e-15,arcLength(nodes[i].p,nodes[j].p));
      if(ratio>worst){worst=ratio;index=i;}
    }
    return index;
  }
  function circleArc(p,c,km){
    if(!c.trim)return [p];
    const rho=Math.atan(km/EARTH);
    const h=Math.asin(clamp(Math.sin(rho)/c.sinHalf));
    const axis=mix(p,Math.cos(h),unit(mix(c.a,1,c.b,1)),Math.sin(h));
    const start=mix(p,Math.cos(c.trim),c.a,Math.sin(c.trim));
    const end=mix(p,Math.cos(c.trim),c.b,Math.sin(c.trim));
    const u=tangent(axis,start),v=cross(axis,u);
    const sweep=Math.atan2(dot(end,v),dot(end,u));
    const step=Math.min(.35,2*Math.acos(clamp(1-.10/km)));
    const steps=Math.max(2,Math.ceil(Math.abs(sweep)/step));
    const points=[start];
    for(let i=1;i<steps;i++){
      const t=sweep*i/steps;
      points.push(mix(axis,Math.cos(rho),mix(u,Math.cos(t),v,Math.sin(t)),Math.sin(rho)));
    }
    points.push(end);
    return points;
  }
  function sphericalArea(points){
    let area=0;
    const a=points[0];
    for(let i=1;i+1<points.length;i++){
      const b=points[i],c=points[i+1];
      area+=2*Math.atan2(dot(a,cross(b,c)),1+dot(a,b)+dot(b,c)+dot(c,a));
    }
    return Math.abs(area);
  }
  function equalRadius(area){return 2*EARTH*Math.asin(Math.sqrt(Math.max(0,area)/(4*Math.PI)));}
  // Keep the coastal order and every land junction when a divided island
  // becomes one disk. Internal land chains connect their two coastal anchors.
  function dividedDot(parts,rings,km,turnLimit){
    const coast=new Map();
    for(const raw of parts){
      const loop=rings.get(raw);
      loop.forEach((a,i)=>{
        const b=loop[(i+1)%loop.length];
        if(a.near.get(b)?.owners.length===1){
          if(!coast.has(a))coast.set(a,new Set());
          if(!coast.has(b))coast.set(b,new Set());
          coast.get(a).add(b);coast.get(b).add(a);
        }
      });
    }
    const walked=[],index=new Map(),distance=[0];
    let v=coast.keys().next().value,prev;
    while(v && !index.has(v)){
      index.set(v,walked.length);walked.push(v);
      const next=[...coast.get(v)].find(p=>p!==prev);
      distance.push(distance.at(-1)+arcLength(v.p,next.p));
      prev=v;v=next;
    }
    const perimeter=distance.at(-1);
    const polygon=turnLimit?regularIsland(walked,km,turnLimit):null;
    let phase=0;
    if(polygon){
      // Anchor the perimeter parameter at the closest point to the first
      // original coastal vertex. Both countries reuse the same mapped anchor.
      let best=Infinity;
      polygon.vertices.forEach((p,i)=>{
        const q=polygon.vertices[(i+1)%polygon.vertices.length],delta=mix(q,1,p,-1);
        const f=Math.max(0,Math.min(1,dot(mix(walked[0].p,1,p,-1),delta)/dot(delta,delta)));
        const err=arcLength(walked[0].p,unit(mix(p,1-f,q,f)));
        if(err<best){best=err;phase=i+f;}
      });
    }
    const centre=unit(walked.reduce((s,v,i)=>mix(s,1,v.p,distance[i+1]-distance[i]),[0,0,0]));
    const u=tangent(centre,walked[0].p),normal=cross(centre,u);
    const orientation=Math.sign(walked.reduce((s,v,i)=>s+dot(centre,cross(v.p,walked[(i+1)%walked.length].p)),0));
    const rho=km/EARTH;
    const circle=t=>{
      if(!polygon)return mix(centre,Math.cos(rho),mix(u,Math.cos(t),normal,orientation*Math.sin(t)),Math.sin(rho));
      const pts=polygon.vertices,n=pts.length,k=phase+t*n/(2*Math.PI),j=Math.floor(k),f=k-j;
      return unit(mix(pts[(j%n+n)%n],1-f,pts[((j+1)%n+n)%n],f));
    };
    const angle=v=>2*Math.PI*distance[index.get(v)]/perimeter;
    const mapped=new Map();
    for(const raw of parts){
      const loop=rings.get(raw),path=[];
      const start=loop.findIndex(v=>index.has(v));
      if(start<0){mapped.set(raw,[]);continue;}
      for(let k=0;k<loop.length;k++){
        const a=loop[(start+k)%loop.length],b=loop[(start+k+1)%loop.length];
        if(!index.has(a))continue;
        const from=angle(a);path.push(circle(from));
        if(!coast.get(a)?.has(b))continue;
        const sweep=(index.get(a)+1)%walked.length===index.get(b)
          ? (angle(b)-from+2*Math.PI)%(2*Math.PI)
          : -((from-angle(b)+2*Math.PI)%(2*Math.PI));
        if(polygon){
          const n=polygon.vertices.length,begin=phase+from*n/(2*Math.PI),end=begin+sweep*n/(2*Math.PI);
          const dir=Math.sign(sweep);
          for(let j=dir>0?Math.floor(begin+1e-9)+1:Math.ceil(begin-1e-9)-1;dir*(end-j)>1e-9;j+=dir)
            path.push(polygon.vertices[(j%n+n)%n]);
          continue;
        }
        const steps=Math.max(1,Math.ceil(Math.abs(sweep)/(2*Math.acos(clamp(1-.05/km)))));
        for(let i=1;i<steps;i++)path.push(circle(from+sweep*i/steps));
      }
      mapped.set(raw,samplePath(path,true));
    }
    return mapped;
  }
  // An area-weighted spherical centre is independent of coastline sample density.
  function islandCentre(loop){
    const origin=loop[0].p;
    let centre=[0,0,0];
    for(let i=1;i+1<loop.length;i++){
      const b=loop[i].p,c=loop[i+1].p;
      const area=2*Math.atan2(dot(origin,cross(b,c)),1+dot(origin,b)+dot(b,c)+dot(c,origin));
      centre=mix(centre,1,unit(mix(mix(origin,1,b,1),1,c,1)),area);
    }
    const direction=dot(centre,origin)<0?-1:1;
    centre=unit(centre);
    if(direction<0)centre=centre.map(x=>-x);
    return {centre,direction};
  }
  function islandDot(loop,km){
    const {centre,direction}=islandCentre(loop);
    const u=tangent(centre,Math.abs(centre[1])<.9?[0,1,0]:[1,0,0]),v=cross(centre,u);
    const rho=km/EARTH,flat=[];
    const steps=Math.max(24,Math.ceil(Math.PI/Math.acos(clamp(1-.05/km))));
    for(let i=0;i<steps;i++){
      const a=direction*i*2*Math.PI/steps;
      flat.push(...lonlat(mix(centre,Math.cos(rho),mix(u,Math.cos(a),v,Math.sin(a)),Math.sin(rho))));
    }
    return {flat,centre};
  }
  function regularIsland(loop,km,limit){
    const n=Math.max(3,Math.ceil(2*Math.PI/limit-1e-9)),sector=2*Math.PI/n;
    const {centre}=islandCentre(loop);
    const axis=tangent(centre,Math.abs(centre[1])<.9?[0,1,0]:[1,0,0]),perpendicular=cross(centre,axis);
    const sign=Math.sign(loop.reduce((s,v,i)=>s+dot(centre,cross(v.p,loop[(i+1)%loop.length].p)),0)) || 1;
    // Fit a rotated polygon's apothem to length-weighted samples of the
    // original shoreline. Each sample's support is its nearest side distance.
    const samples=[];
    loop.forEach(({p},i)=>{
      const q=loop[(i+1)%loop.length].p,weight=arcLength(p,q);
      for(const f of [.15,.5,.85]){
        const v=unit(mix(p,1-f,q,f)),x=dot(v,axis),y=dot(v,perpendicular);
        samples.push([Math.atan2(y,x),Math.hypot(x,y),weight]);
      }
    });
    let angle=0,best=Infinity;
    for(let i=0;i<120;i++){
      const a=i*sector/120;let total=0,sum=0,squares=0;
      for(const [bearing,r,w] of samples){
        const d=bearing-a-sector/2,h=r*Math.cos(d-sector*Math.round(d/sector));
        total+=w;sum+=w*h;squares+=w*h*h;
      }
      const error=squares-sum*sum/Math.max(total,1e-20);
      if(error<best){best=error;angle=a;}
    }
    const rho=Math.max(km/EARTH*Math.sqrt(sector/Math.sin(sector)),Math.asin(Math.sin(km/(2*EARTH))/Math.sin(sector/2)));
    function verticesAt(at,scale){
      const u=tangent(at,axis),v=cross(at,u);
      return Array.from({length:n},(_,i)=>{
        const a=angle+sign*i*sector;
        return mix(at,Math.cos(rho*scale),mix(u,Math.cos(a),v,Math.sin(a)),Math.sin(rho*scale));
      });
    }
    const vertices=verticesAt(centre,1);
    return {centre,vertices,flat:samplePath(vertices,true),at:(p,scale)=>samplePath(verticesAt(p,scale),true)};
  }
  // For an island above the cutoff, round a reduced convex hull with a
  // radius-R cutter. Pick its scale from the area of an offset polygon.
  function roundedIsland(loop,area,km){
    const disk=islandDot(loop,equalRadius(area)),c=disk.centre;
    const u=tangent(c,Math.abs(c[1])<.9?[0,1,0]:[1,0,0]),v=cross(c,u);
    const points=loop.map(({p})=>[EARTH*dot(p,u),EARTH*dot(p,v)]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    function half(points){
      const h=[];
      for(const p of points){
        while(h.length>1){
          const a=h.at(-2),b=h.at(-1);
          if((b[0]-a[0])*(p[1]-a[1])>(b[1]-a[1])*(p[0]-a[0]))break;
          h.pop();
        }
        h.push(p);
      }
      return h.slice(0,-1);
    }
    const hull=half(points).concat(half(points.reverse()));
    if(hull.length<3)return disk;
    let hullArea=0,perimeter=0;
    const normals=hull.map(([x,y],i)=>{
      const [X,Y]=hull[(i+1)%hull.length];
      hullArea+=(x*Y-X*y)/2;perimeter+=Math.hypot(X-x,Y-y);
      return Math.atan2(x-X,Y-y);
    });
    const remaining=area*EARTH*EARTH-Math.PI*km*km;
    if(remaining<=0)return disk;
    const pr=perimeter*km,scale=2*remaining/(pr+Math.sqrt(pr*pr+4*hullArea*remaining));
    const outline=[],rho=Math.atan(km/EARTH);
    hull.forEach(([x,y],i)=>{
      const axis=unit(mix(c,1,mix(u,x,v,y),scale/EARTH));
      const start=normals[(i+hull.length-1)%hull.length];
      const arc=(normals[i]-start+2*Math.PI)%(2*Math.PI);
      const steps=Math.max(1,Math.ceil(arc/(2*Math.acos(clamp(1-.05/km)))));
      for(let k=0;k<=steps;k++){
        const angle=start+arc*k/steps;
        const dir=mix(u,Math.cos(angle),v,Math.sin(angle));
        outline.push(mix(axis,Math.cos(rho),tangent(axis,dir),Math.sin(rho)));
      }
    });
    return {centre:c,flat:samplePath(outline,true),rounded:true};
  }
  // A full disk can reach another island or a mainland shore. In a narrow
  // channel use a narrow crystal insert of the requested length.
  function placeMarkers(graph,markers,lines,km,stats){
    const bins=new Map(),placed=[];
    const wrap=x=>x-360*Math.round(x/360);
    function binsFor(w,e,s,n,visit){
      for(let x=Math.floor(w);x<=Math.floor(e);x++)for(let y=Math.floor(s);y<=Math.floor(n);y++)
        visit(((x+540)%360)*181+y+90);
    }
    function insert(flat){
      for(let i=0;i<flat.length;i+=2){
        const j=(i+2)%flat.length,x=flat[i],y=flat[i+1],X=x+wrap(flat[j]-x),Y=flat[j+1];
        const segment=[x,y,X,Y];
        binsFor(Math.min(x,X),Math.max(x,X),Math.min(y,Y),Math.max(y,Y),key=>{
          if(!bins.has(key))bins.set(key,[]);
          bins.get(key).push(segment);
        });
      }
    }
    function local(flat,lon){
      const p=[];
      for(let i=0;i<flat.length;i+=2)p.push([lon+wrap(flat[i]-lon),flat[i+1]]);
      return p;
    }
    function contains(poly,x,y){
      let inside=false;
      for(let i=0,j=poly.length-1;i<poly.length;j=i++){
        const [a,b]=poly[i],[c,d]=poly[j];
        if((b>y)!==(d>y) && x<(c-a)*(y-b)/(d-b)+a)inside=!inside;
      }
      return inside;
    }
    function clear(flat,centre){
      const [lon,lat]=lonlat(centre),poly=local(flat,lon);
      if(placed.some(p=>contains(p.ring,p.lon+wrap(lon-p.lon),lat)))return false;
      const xs=poly.map(p=>p[0]),ys=poly.map(p=>p[1]),near=new Set();
      binsFor(Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys),
        key=>{for(const s of bins.get(key)||[])near.add(s);});
      for(const [a,b,c,d] of near){
        const x=lon+wrap(a-lon),dx=c-a,dy=d-b;
        if(contains(poly,x,b))return false;
        for(let i=0;i<poly.length;i++){
          const [u,v]=poly[i],[U,V]=poly[(i+1)%poly.length],du=U-u,dv=V-v;
          const den=dx*dv-dy*du;
          if(Math.abs(den)<1e-14)continue;
          const t=((u-x)*dv-(v-b)*du)/den,s=((u-x)*dy-(v-b)*dx)/den;
          if(t>=0 && t<=1 && s>=0 && s<=1)return false;
        }
      }
      return true;
    }
    function stroke(centre,u,v,angle){
      const along=mix(u,Math.cos(angle),v,Math.sin(angle)),across=cross(centre,along),flat=[];
      for(let i=0;i<32;i++){
        const a=2*Math.PI*i/32;
        flat.push(...lonlat(unit(mix(mix(centre,1,along,Math.tan(km/(2*EARTH))*Math.cos(a)),
          1,across,.035*km/EARTH*Math.sin(a)))));
      }
      return flat;
    }
    for(const [raw,flat] of lines)if(!markers.has(raw))insert(flat);
    const land=window.createBorderAtlas(graph.countries,r=>markers.has(r)?[]:lines.get(r),true);
    const wet=p=>{
      const [x,y]=lonlat(p),d=.00001;
      return !land.atlas(0,[x-d,y+d,2*d,2*d],1,1).ids[0];
    };
    for(const [raw,marker] of markers){
      const {centre,flat,loop}=marker;
      let chosen=flat,at=centre;
      if(!clear(flat,centre)||!wet(centre)){
        const far=loop.reduce((a,b)=>dot(a.p,centre)<dot(b.p,centre)?a:b);
        const u=tangent(centre,far.p),v=cross(centre,u);
        const originalLon=lonlat(centre)[0],footprint=local(raw,originalLon);
        let found=false;
        if(marker.at){
          // Preserve the fitted orientation and regularity in narrow channels.
          // Prefer the full-size piece, then reduce its size locally.
          search:for(const scale of [1,.8,.6,.4,.25,.12,.05])
            for(const shift of [0,.25,.5,.8,1.2,1.6,2])for(let j=0;j<(shift?16:1);j++){
              const dir=mix(u,Math.cos(j*Math.PI/8),v,Math.sin(j*Math.PI/8));
              at=unit(mix(centre,1,dir,Math.tan(shift*km/EARTH)));
              const [x,y]=lonlat(at);
              if(shift && !contains(footprint,originalLon+wrap(x-originalLon),y))continue;
              const poly=marker.at(at,scale);
              if(clear(poly,at) && wet(at)){chosen=poly;found=true;if(scale<1)stats.compact++;break search;}
            }
          if(!found){
            // The mainland may have expanded over the entire original island.
            // Try adjacent water before dropping a piece that cannot fit.
            searchWater:for(const shift of [.2,.5,1,1.5,1.75,2,2.25,2.5])for(let j=0;j<32;j++){
              const dir=mix(u,Math.cos(j*Math.PI/16),v,Math.sin(j*Math.PI/16));
              at=unit(mix(centre,1,dir,Math.tan(shift*km/EARTH)));
              if(!wet(at))continue;
              for(const scale of [.6,.3,.1,.05]){
                const poly=marker.at(at,scale);
                if(clear(poly,at)){found=true;chosen=poly;stats.compact++;break searchWater;}
              }
            }
            if(!found){lines.set(raw,[]);stats.dots--;stats.removed++;continue;}
          }
        }else{
        for(const shift of [0,.18,.36,.55,.8,1,1.4,2]){
          for(let j=0;j<(shift?12:1)&&!found;j++){
            const dir=mix(u,Math.cos(j*Math.PI/6),v,Math.sin(j*Math.PI/6));
            at=unit(mix(centre,1,dir,Math.tan(shift*km/EARTH)));
            const [x,y]=lonlat(at);
            if(shift && !contains(footprint,originalLon+wrap(x-originalLon),y))continue;
            if(!wet(at))continue;
            const axis=tangent(at,unit(mix(at,1,u,1))),side=cross(at,axis);
            for(let k=0;k<12&&!found;k++){
              const line=stroke(at,axis,side,k*Math.PI/12);
              if(clear(line,at)){chosen=line;found=true;}
            }
          }
          if(found)break;
        }
        if(found){if(!marker.rounded)stats.dots--;stats.strokes++;}
        else at=centre;
        }
      }
      lines.set(raw,chosen);insert(chosen);
      const lon=lonlat(at)[0];
      placed.push({lon,ring:local(chosen,lon)});
    }
  }
  // A narrow peninsula or divided island can have just two fixed junctions.
  // If both sides reduce to their chord, retain a circular bow on the coast.
  function retainBow(chain,km,records){
    const nodes=chain.nodes,a=nodes[0].p,b=nodes.at(-1).p;
    if(nodes.length<3 || nodes[0]===nodes.at(-1))return false;
    const mid=unit(mix(a,1,b,1)),side=unit(cross(a,b)),half=arcLength(a,b)/2;
    if(half<1e-8)return false;
    let offset=0;
    for(const v of nodes.slice(1,-1)){
      const d=Math.asin(clamp(dot(v.p,side)));
      if(Math.abs(d)>Math.abs(offset))offset=d;
    }
    if(Math.abs(offset)<1e-10)return false;
    const sag=Math.min(half,Math.abs(offset));
    // Small-circle axis equidistant from both ends and the desired midpoint.
    const tilt=Math.atan2(2*Math.sin((half+sag)/2)*Math.sin((half-sag)/2),Math.sin(sag));
    const minTilt=Math.acos(clamp(Math.cos(Math.atan(km/EARTH))/Math.cos(half)));
    const angle=Math.max(tilt,minTilt);
    const axis=mix(mid,Math.cos(angle),side,-Math.sign(offset)*Math.sin(angle));
    const u=tangent(axis,a),v=cross(axis,u),cr=clamp(dot(axis,a)),sr=Math.sqrt(1-cr*cr);
    let sweep=Math.atan2(dot(b,v),dot(b,u));
    if(Math.abs(Math.abs(sweep)-Math.PI)<1e-8)sweep=Math.sign(offset*dot(side,v))*Math.PI;
    const steps=Math.max(2,Math.ceil(Math.abs(sweep)/Math.min(.25,2*Math.acos(clamp(1-.05/(EARTH*sr))))));
    const samples=[];
    for(let i=1;i<steps;i++){
      const t=sweep*i/steps;
      samples.push(unit(mix(axis,cr,mix(u,Math.cos(t),v,Math.sin(t)),sr)));
    }
    for(const n of nodes.slice(1,-1))records.set(n,{samples:[]});
    records.set(nodes[1],{previous:nodes[0],samples});
    return true;
  }
  function fit(chain,radius,replacements,stats,preferReverse=false){
    const {closed}=chain,original=chain.nodes,nodes=original.slice();
    const loop=closed || nodes[0]===nodes.at(-1);
    const minimum=closed?3:loop?4:2;
    function markOnly(){
      for(const v of original)if(!v.anchor)replacements.set(v,{samples:[],mark:true});
      stats.limited++;
    }
    // A closed curve with this curvature bound needs at least a radius-r
    // disk's area. The assembled ring determines the final fallback shape.
    if(loop && sphericalArea(nodes.map(v=>v.p))<2*Math.PI*(1-Math.cos(Math.atan(radius/EARTH)))){
      markOnly();return;
    }
    let turns=corners(nodes,closed,radius);
    let index;
    while((index=conflict(nodes,turns,closed))>=0){
      const options=[index,(index+1)%nodes.length].filter(i=>closed || (i>0 && i<nodes.length-1));
      if(nodes.length<=minimum || !options.length){
        markOnly();return;
      }
      function cost(i){
        const a=nodes[(i+nodes.length-1)%nodes.length].p,b=nodes[(i+1)%nodes.length].p;
        return arcLength(a,nodes[i].p)+arcLength(nodes[i].p,b)-arcLength(a,b);
      }
      const drop=options.length===2 && (cost(options[1])<cost(options[0]))!==preferReverse?options[1]:options[0];
      replacements.set(nodes[drop],{samples:[]});
      nodes.splice(drop,1);
      turns=corners(nodes,closed,radius);
    }
    const previous=new Map(original.map((v,i)=>[v,original[(i+original.length-1)%original.length]]));
    nodes.forEach((v,i)=>{
      if(v.anchor)return;
      replacements.set(v,{previous:previous.get(v),samples:circleArc(v.p,turns[i],radius)});
    });
  }
  // In a tangent plane an oblique straight border needs no special bearing.
  // Build a sharp bend out of equal-length chords, sharing the deflection
  // between their entry, intermediate joints and exit.
  // Seek a closed series of legal chords in coastline order. Every endpoint is
  // on the original coast. Penalise long detours away from the skipped shore.
  function coastChords(loop,length,maxTurn){
    const per=[0],n=48;
    for(let i=0;i<loop.length;i++)per.push(per[i]+arcLength(loop[i].p,loop[(i+1)%loop.length].p));
    const spacing=per.at(-1)/n,points=[];
    for(let i=0,j=0;i<n;i++){
      const d=i*spacing;
      while(j+1<loop.length && per[j+1]<=d)j++;
      const f=(d-per[j])/(per[j+1]-per[j]);
      points.push(unit(mix(loop[j].p,1-f,loop[(j+1)%loop.length].p,f)));
    }
    const centre=islandCentre(loop).centre,u=tangent(centre,points[0]),v=cross(centre,u);
    const xy=points.map(p=>[dot(p,u),dot(p,v)]);
    const edges=points.map((p,i)=>{
      const out=[];
      for(let step=1;step<n/2;step++){
        const j=(i+step)%n,q=points[j];
        if(arcLength(p,q)<length)continue;
        const [ax,ay]=xy[i],dx=xy[j][0]-ax,dy=xy[j][1]-ay,den=dx*dx+dy*dy;
        let cost=0;
        for(let k=1;k<step;k++){
          const b=xy[(i+k)%n],x=b[0]-ax,y=b[1]-ay,t=Math.max(0,Math.min(1,(x*dx+y*dy)/den));
          cost+=(x-dx*t)**2+(y-dy*t)**2;
        }
        out.push({step,cost,start:tangent(p,q),end:tangent(q,p)});
      }
      return out;
    });
    let best=null,score=Infinity;
    const legal=(a,b)=>-dot(a,b)>=Math.cos(maxTurn)-1e-12;
    for(let start=0;start<n;start+=6){
      const beams=Array.from({length:n+1},()=>[]);
      beams[0].push({cost:0,path:[points[start]]});
      for(let i=0;i<n;i++){
        const states=beams[i].sort((a,b)=>a.cost-b.cost).slice(0,12);
        for(const e of edges[(start+i)%n]){
          const j=i+e.step;if(j>n)break;
          for(const state of states){
            const cost=state.cost+e.cost;
            if(cost>=score || (state.end && !legal(state.end,e.start)))continue;
            if(j===n){
              if(state.path.length>=3 && legal(e.end,state.first)){best=state.path;score=cost;}
            }else{
              beams[j].push({path:state.path.concat([points[(start+j)%n]]),cost,end:e.end,first:state.first||e.start});
            }
            break;
          }
        }
      }
    }
    return best;
  }
  // Some narrow countries have just two junctions. Preserve the long coastal
  // detour between them even when their direct endpoint distance is short.
  function openShore(loop,length,maxTurn,built){
    if(loop.length<4 || !length)return null;
    const cumulative=[0];
    for(let i=1;i<loop.length;i++)cumulative.push(cumulative.at(-1)+arcLength(loop[i-1].p,loop[i].p));
    const total=cumulative.at(-1);
    if(total<2*length || total>55*length)return null;
    const count=Math.min(64,Math.max(16,Math.ceil(total/length*4))),p=[];
    for(let i=0,k=1;i<=count;i++){
      const d=total*i/count;
      while(k<loop.length-1 && cumulative[k]<d)k++;
      const f=(d-cumulative[k-1])/(cumulative[k]-cumulative[k-1] || 1);
      p.push(unit(mix(loop[k-1].p,1-f,loop[k].p,f)));
    }
    p[0]=loop[0].p;p[count]=loop.at(-1).p;
    function error(q,a,b){
      const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2];
      const dx=q[0]-a[0],dy=q[1]-a[1],dz=q[2]-a[2];
      const t=Math.min(1,Math.max(0,(x*dx+y*dy+z*dz)/(x*x+y*y+z*z || 1)));
      return (dx-x*t)**2+(dy-y*t)**2+(dz-z*t)**2;
    }
    function cost(path){
      return p.reduce((sum,q)=>sum+Math.min(...path.slice(1).map((b,i)=>error(q,path[i],b))),0);
    }
    const baseline=cost(built);
    if(baseline < count*(length*.22)**2)return null;
    // A state retains the preceding chord; that heading determines whether
    // the next chord is permitted. Its cheapest predecessor suffices.
    const states=Array.from({length:count+1},()=>[]);
    states[0].push({loss:0});
    const cos=Math.cos(maxTurn);
    for(let i=0;i<count;i++){
      if(!states[i].length)continue;
      states[i].sort((a,b)=>a.loss-b.loss);
      for(let j=i+1;j<=count;j++){
        if(arcLength(p[i],p[j])<length)continue;
        const out=tangent(p[i],p[j]);
        const prev=states[i].find(s=>!s.back || -dot(s.back,out)>=cos-1e-12);
        if(!prev)continue;
        let loss=prev.loss;
        for(let k=i+1;k<j;k++)loss+=error(p[k],p[i],p[j]);
        states[j].push({loss,i:j,parent:prev,back:tangent(p[j],p[i])});
      }
    }
    let state=states[count].sort((a,b)=>a.loss-b.loss)[0];
    if(!state || state.loss>=baseline*.83)return null;
    const path=[];
    while(state.parent){path.push(p[state.i]);state=state.parent;}
    path.push(p[0]);
    return path.reverse();
  }
  // Compare occupied area on a common local tangent grid, including bays
  // that an equal-area convex substitute would fill in.
  function coastOverlap(loop,candidate){
    const c=islandCentre(loop).centre,u=tangent(c,loop[0].p),v=cross(c,u);
    const project=p=>[dot(p,u),dot(p,v)];
    const a=loop.map(n=>project(n.p)),b=candidate.map(project);
    const both=a.concat(b),xs=both.map(p=>p[0]),ys=both.map(p=>p[1]);
    const x0=Math.min(...xs),y0=Math.min(...ys),dx=(Math.max(...xs)-x0)/64,dy=(Math.max(...ys)-y0)/64;
    function spans(poly,y){
      const cuts=[];
      for(let i=0,j=poly.length-1;i<poly.length;j=i++){
        const p=poly[i],q=poly[j];
        if((p[1]>y)!==(q[1]>y))cuts.push(p[0]+(y-p[1])*(q[0]-p[0])/(q[1]-p[1]));
      }
      return cuts.sort((p,q)=>p-q);
    }
    let common=0,union=0;
    for(let row=0;row<64;row++){
      const y=y0+(row+.5)*dy,left=spans(a,y),right=spans(b,y);
      let j=0,k=0;
      for(let col=0;col<64;col++){
        const x=x0+(col+.5)*dx;
        while(j<left.length && left[j]<x)j++;
        while(k<right.length && right[k]<x)k++;
        if((j|k)&1)union++;
        if((j&k)&1)common++;
      }
    }
    return common/Math.max(1,union);
  }
  // For long islands narrower than one legal cut, fit the long axis first.
  // Stretch two opposite sides of an even regular polygon to retain the ends.
  function elongatedCoast(loop,length,maxTurn){
    const c=islandCentre(loop).centre,u=tangent(c,loop[0].p),v=cross(c,u);
    const pts=loop.map(({p})=>[dot(p,u)/dot(c,p),dot(p,v)/dot(c,p)]);
    let xx=0,yy=0,xy=0;
    for(let i=0;i<pts.length;i++){
      const [x,y]=pts[i],[a,b]=pts[(i+1)%pts.length],w=Math.hypot(a-x,b-y);
      xx+=w*(x*x+x*a+a*a)/3;yy+=w*(y*y+y*b+b*b)/3;
      xy+=w*(2*x*y+x*b+a*y+2*a*b)/6;
    }
    const t=.5*Math.atan2(2*xy,xx-yy),long=mix(u,Math.cos(t),v,Math.sin(t)),side=cross(c,long);
    const xs=loop.map(({p})=>dot(p,long)/dot(c,p)),ys=loop.map(({p})=>dot(p,side)/dot(c,p));
    const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
    const n=Math.max(4,2*Math.ceil(Math.PI/maxTurn-1e-10)),a=Math.PI/n;
    if(x1-x0<1.4*(y1-y0))return null;
    const r=Math.max((y1-y0)/(2*Math.cos(a)),1.005*Math.tan(length)/(2*Math.sin(a)));
    const span=Math.max(0,(x1-x0)/2-r),sign=Math.sign(loop.reduce((s,p,i)=>s+dot(c,cross(p.p,loop[(i+1)%loop.length].p)),0));
    const arc=Array.from({length:n},(_,i)=>{
      const phi=Math.PI/2+(2*i+1)*a,x=r*Math.cos(phi),y=r*Math.sin(phi);
      return unit(mix(mix(c,1,long,(x0+x1)/2+x+Math.sign(x)*span),1,side,(y0+y1)/2+y));
    });
    if(sign<0)arc.reverse();
    return arc.every((p,i)=>{
      const prev=arc[(i+n-1)%n],next=arc[(i+1)%n];
      return arcLength(p,next)>=length && -dot(tangent(p,prev),tangent(p,next))>=Math.cos(maxTurn)-1e-12;
    })?arc:null;
  }
  // Pick working vertices directly from the uncut survey for this setting.
  // Keep all survey points separately for area, coast scoring and shared anchors.
  function surveyVertices(source,closed,km){
    if(source.length<16)return source.slice();
    const end=closed?source.length:source.length-1;
    const guide=i=>source[i%source.length].p;
    const keep=new Set([0,end]),stack=[[0,end]];
    const tolerance=(Math.max(.15,km*.045)/EARTH)**2;
    while(stack.length){
      const [a,b]=stack.pop(),p=guide(a),q=guide(b);
      const dx=q[0]-p[0],dy=q[1]-p[1],dz=q[2]-p[2],den=dx*dx+dy*dy+dz*dz;
      let far=-1,best=tolerance;
      for(let i=a+1;i<b;i++){
        const v=guide(i),x=v[0]-p[0],y=v[1]-p[1],z=v[2]-p[2];
        const t=den?Math.min(1,Math.max(0,(x*dx+y*dy+z*dz)/den)):0;
        const d=(x-t*dx)**2+(y-t*dy)**2+(z-t*dz)**2;
        if(d>best){best=d;far=i;}
      }
      if(far>=0){keep.add(far);stack.push([a,far],[far,b]);}
    }
    const out=source.filter((_,i)=>keep.has(i));
    return closed && out.length<3?source.slice():out;
  }
  function straightFit(chain,km,records,stats,reverse=false,compact=false,maxTurn=Math.PI/3){
    const original=chain.nodes, closed=chain.closed;
    const loop=closed || original[0]===original.at(-1);
    const length=km/EARTH;
    const previous=new Map(original.map((v,i)=>[v,original[(i+original.length-1)%original.length]]));
    const nodes=surveyVertices(original,closed,km);
    if(reverse)nodes.reverse();
    function loss(i){
      const a=nodes[(i+nodes.length-1)%nodes.length].p,b=nodes[(i+1)%nodes.length].p;
      return arcLength(a,nodes[i].p)+arcLength(nodes[i].p,b)-arcLength(a,b);
    }
    function cut(i,run){
      const p=nodes[i].p;
      if(!closed && (i===0 || i===nodes.length-1))return {trim:0,points:[p]};
      const a=tangent(p,nodes[(i+nodes.length-1)%nodes.length].p);
      const b=tangent(p,nodes[(i+1)%nodes.length].p);
      const angle=Math.acos(clamp(-dot(a,b)));
      if(angle<=maxTurn)return {trim:0,points:[p]};
      const count=Math.ceil(angle/(maxTurn-.001))-1,step=angle/(count+1);
      const lateral=unit(mix(b,1,a,Math.cos(angle)));
      const leg=Math.tan(Math.max(run,1e-9))*1.002;
      const reach=leg*Math.sin(count*step/2)/(2*Math.sin(step/2)*Math.max(1e-10,Math.cos(angle/2)));
      const trim=Math.atan(reach);
      let t=mix(a,reach,b,0);
      const points=[unit(mix(p,1,t,1))];
      for(let j=1;j<count;j++){
        t=mix(t,1,mix(a,-Math.cos(step*j),lateral,Math.sin(step*j)),leg);
        points.push(unit(mix(p,1,t,1)));
      }
      points.push(unit(mix(p,1,b,reach)));
      return {trim,points};
    }
    const minNodes=closed?3:loop?4:2;
    // First eliminate survey detail. Otherwise bevels on two tiny neighbouring
    // survey edges can consume a whole peninsula before its outline is fitted.
    if(km){
      while(nodes.length>minNodes){
        let drop=-1,least=Infinity;
        for(let i=closed?0:1;i<nodes.length-(closed?0:1);i++){
          const a=nodes[(i+nodes.length-1)%nodes.length].p,p=nodes[i].p,b=nodes[(i+1)%nodes.length].p;
          const ab=arcLength(a,b),ap=arcLength(a,p),pb=arcLength(p,b);
          if(Math.min(ap,pb)>=length || ab<1e-12)continue;
          const cost=ap+pb-ab;
          if(cost<least){least=cost;drop=i;}
        }
        if(drop<0)break;
        nodes.splice(drop,1);
      }
    }
    let run=Math.max(length,.02/EARTH),cuts;
    for(;;){
      cuts=nodes.map((_,i)=>cut(i,run));
      let worst=0,edge=-1;
      for(let i=0;i<nodes.length-(closed?0:1);i++){
        const j=(i+1)%nodes.length,dist=arcLength(nodes[i].p,nodes[j].p);
        const deficit=cuts[i].trim+cuts[j].trim+run-dist;
        if(deficit>worst+1e-12){worst=deficit;edge=i;}
      }
      if(edge<0)break;
      const candidates=[edge,(edge+1)%nodes.length].filter(i=>closed || (i>0 && i<nodes.length-1));
      if(nodes.length>minNodes && candidates.length){
        const drop=candidates.reduce((a,b)=>loss(a)<=loss(b)?a:b);
        nodes.splice(drop,1);continue;
      }
      // Fixed endpoints and very small enclaves can be closer than one run.
      // Keep their topology and use the longest run that fits locally.
      if(!stats.shortChains)stats.shortChains=new Set();
      stats.shortChains.add(chain);
      if(nodes.length===2)break;
      run*=.78;
      if(run<1e-9){run=0;cuts=nodes.map((_,i)=>cut(i,run));break;}
    }
    // Drop collinear survey points as well, but retain real changes of bearing.
    for(let i=nodes.length-1;i>=0 && nodes.length>minNodes;i--){
      if(!closed && (i===0 || i===nodes.length-1))continue;
      if(cuts[i].points.length>1 || loss(i)>1e-12)continue;
      cuts.splice(i,1);nodes.splice(i,1);
    }
    for(const v of original)if(!v.anchor)records.set(v,{samples:[]});
    if(!closed && !compact && km && original.length>2){
      const ordered=cuts.flatMap(c=>c.points);
      const shore=openShore(original,length,maxTurn,reverse?ordered.reverse():ordered);
      if(shore){
        records.set(original[1],{previous:original[0],samples:shore.slice(1,-1)});
        return;
      }
    }
    if(closed && km){
      const area=sphericalArea(original.map(v=>v.p)),built=sphericalArea(cuts.flatMap(c=>c.points));
      function preserveCoast(candidate){
        if(compact || equalRadius(area)<km || equalRadius(area)>2000)return candidate;
        let fit=coastOverlap(original,candidate);
        if(fit>=.85)return candidate;
        const shore=coastChords(original,length,maxTurn);
        if(shore){
          const score=coastOverlap(original,shore);
          if(score>fit+.01){candidate=shore;fit=score;}
        }
        if(fit<.65){
          const elongated=elongatedCoast(original,length,maxTurn);
          if(elongated && coastOverlap(original,elongated)>fit+.01)return elongated;
        }
        return candidate;
      }
      if((built<area*.70 && (compact || equalRadius(area)<4*km)) || stats.shortChains?.has(chain)){
        // Fit support lines to the island's own silhouette and orientation.
        // Isolated short edges can otherwise erode a small island to one tip.
        const centre=islandDot(original,km).centre;
        const far=original.reduce((a,b)=>dot(a.p,centre)<dot(b.p,centre)?a:b);
        const x=tangent(centre,compact?nodes[0].p:far.p),y=cross(centre,x);
        const sign=Math.sign(original.reduce((s,v,i)=>s+dot(centre,cross(v.p,original[(i+1)%original.length].p)),0));
        const minimum=Math.ceil(2*Math.PI/maxTurn-1e-10);
        const sides=compact?minimum:Math.max(minimum,Math.min(16,Math.floor(2*Math.sqrt(Math.PI*area)/(length*1.18))));
        const angle=2*Math.PI/sides,cs=Math.cos(angle),sn=Math.sin(angle);
        const regular=Math.sqrt(area/(sides*Math.tan(angle/2)));
        const dirs=Array.from({length:sides},(_,i)=>mix(x,Math.cos(i*angle),y,sign*Math.sin(i*angle)));
        const distances=dirs.map(n=>Math.max(...original.map(v=>dot(v.p,n)/Math.max(.01,dot(v.p,centre)))));
        let points;
        for(const shape of (compact?[0]:[1,.8,.6,.4,.2,0])){
          const support=distances.map(h=>shape*h+(1-shape)*regular);
          const corners=dirs.map((n,i)=>{
            const along=mix(dirs[(i+1)%sides],1/sn,n,-cs/sn);
            return mix(n,support[i],along,(support[(i+1)%sides]-cs*support[i])/sn);
          });
          const planeArea=Math.abs(corners.reduce((s,v,i)=>s+dot(centre,cross(v,corners[(i+1)%sides])),0))/2;
          if(planeArea<1e-20)continue;
          const scale=Math.sqrt(area/planeArea);
          points=corners.map(v=>unit(mix(centre,1,v,scale)));
          if(points.every((p,i)=>{
            const next=points[(i+1)%sides],prev=points[(i+sides-1)%sides];
            return arcLength(p,next)>=length && -dot(tangent(p,prev),tangent(p,next))>=Math.cos(maxTurn);
          }))break;
        }
        points=preserveCoast(points);
        if(arcLength(points[0],points[1])<length){
          if(!stats.shortChains)stats.shortChains=new Set();
          stats.shortChains.add(chain);
        }else stats.shortChains?.delete(chain);
        records.set(original[0],{previous:original.at(-1),samples:points});
        return;
      }
      const candidate=cuts.flatMap(c=>c.points),shore=preserveCoast(candidate);
      if(shore!==candidate){
        records.set(original[0],{previous:original.at(-1),samples:shore});
        return;
      }
    }
    nodes.forEach((v,i)=>{
      if(!v.anchor)records.set(v,{previous:previous.get(v),samples:reverse?cuts[i].points.slice().reverse():cuts[i].points});
    });
  }
  function samplePath(path,closed){
    const flat=[];
    for(let i=0;i<path.length;i++){
      const a=path[i],b=path[(i+1)%path.length];
      flat.push(...lonlat(a));
      if(!closed && i===path.length-1)break;
      const dist=arcLength(a,b),steps=Math.ceil(dist/(.6*RAD));
      for(let j=1;j<steps;j++)flat.push(...lonlat(unit(mix(a,Math.sin(dist*(1-j/steps)),b,Math.sin(dist*j/steps)))));
    }
    return flat;
  }
  // Check the actual sampled cuts against nearby cuts. At a crowded junction
  // the opposite choice of guide point can leave room for the same radius.
  function resolveCrossings(chains,records,radius,fitter=fit,turnLimit=Math.PI/3){
    const grid=new Map(),byChain=new Map();
    function segments(chain,recs){
      const path=[];
      for(const v of chain.nodes){
        const rec=recs.get(v);
        if(rec && !rec.mark)path.push(...rec.samples);else path.push(v.p);
      }
      const line=samplePath(path,chain.closed),out=[];
      for(let i=0;i<line.length-(chain.closed?0:2);i+=2){
        const j=(i+2)%line.length,x=line[i],y=line[i+1],dy=line[j+1]-y;
        const dx=line[j]-x-360*Math.round((line[j]-x)/360);
        if(!dx && !dy)continue;
        const bins=[];
        for(let h=Math.floor(Math.min(x,x+dx));h<=Math.floor(Math.max(x,x+dx));h++)
          for(let k=Math.floor(Math.min(y,y+dy));k<=Math.floor(Math.max(y,y+dy));k++)
            bins.push(((h+540)%360)*181+k+90);
        out.push({x,y,dx,dy,bins,chain});
      }
      return out;
    }
    function index(segs,add){
      for(const s of segs)for(const key of s.bins){
        let bin=grid.get(key);
        if(!bin){grid.set(key,bin=new Set());}
        if(add)bin.add(s);else bin.delete(s);
      }
    }
    function count(segs){
      let n=0;
      for(const s of segs)for(const key of s.bins)for(const b of grid.get(key)||[]){
        if(s===b)continue;
        const den=s.dx*b.dy-s.dy*b.dx;
        if(Math.abs(den)<1e-12)continue;
        const x=b.x-s.x-360*Math.round((b.x-s.x)/360),y=b.y-s.y;
        const t=(x*b.dy-y*b.dx)/den,u=(x*s.dy-y*s.dx)/den;
        if(t>1e-7 && t<1-1e-7 && u>1e-7 && u<1-1e-7)n++;
      }
      return n;
    }
    for(const chain of chains){
      const segs=segments(chain,records);
      byChain.set(chain,segs);index(segs,true);
    }
    const passes=fitter===straightFit?2:1;
    for(let pass=0;pass<passes;pass++)for(const [chain,old] of byChain){
      let best=count(old);
      if(!best)continue;
      index(old,false);
      let choice=old,result=null;
      const trials=[[1,true],[1.15,false],[1.5,true],[2,false]];
      if(fitter===straightFit)trials.push([1.05,false],[1.3,true],[1.7,false],[2.5,true],[3,false],[4,true],[6,false],[.85,true],[.65,false],[.4,true],[.2,false],[.08,true],[8,true],[12,false],[20,true]);
      if(fitter===straightFit && chain.closed)trials.push(...trials.map(([k,r])=>[k,r,true]));
      for(const [factor,reverse,compact] of trials){
        const recs=new Map(),stats={limited:0};
        fitter(chain,(radius || 4)*factor,recs,stats,reverse,compact,turnLimit);
        if(stats.limited)continue;
        const candidate=segments(chain,recs);
        index(candidate,true);
        const score=count(candidate);
        index(candidate,false);
        if(score<best){best=score;choice=candidate;result=recs;}
        if(!best)break;
      }
      if(best && fitter===straightFit && radius<5){
        // Some source shorelines already intersect at zero simplification.
        // Allow shorter chords around these bends when the length floor is zero.
        for(const clearance of [2,8,20,45,75,120]){
          const recs=new Map(),report={limited:0};
          fit(chain,clearance,recs,report);
          if(report.limited)continue;
          for(const rec of recs.values()){
            if(rec.samples.length<=4)continue;
            const pts=rec.samples,last=pts.length-1;
            rec.samples=[pts[0],pts[Math.round(last/3)],pts[Math.round(last*2/3)],pts[last]];
          }
          const path=chain.nodes.flatMap(v=>recs.get(v)?.samples ?? [v.p]);
          if(path.some((p,i)=>(chain.closed || (i>0 && i+1<path.length)) &&
            -dot(tangent(p,path[(i+path.length-1)%path.length]),tangent(p,path[(i+1)%path.length]))<Math.cos(turnLimit)-1e-10))continue;
          const candidate=segments(chain,recs);
          index(candidate,true);const score=count(candidate);index(candidate,false);
          if(score<best){best=score;choice=candidate;result=recs;}
          if(!best)break;
        }
      }
      if(result){
        byChain.set(chain,choice);
        for(const [v,rec] of result)records.set(v,rec);
      }
      index(choice,true);
    }
    if(fitter===straightFit){
      // Two opposing shores may have to change together to open a strait.
      // Trying either shore in isolation can leave the crossing count unchanged.
      const blocked=[...byChain].filter(([,segs])=>count(segs));
      if(blocked.length){
        let best=blocked.reduce((s,[,segs])=>s+count(segs),0),winning=null;
        for(const [,segs] of blocked)index(segs,false);
        for(const scale of [1,1.12,1.32,1.6,2,3,.9,.72,.5,.3,.12,.05,5,9,16]){
          for(const reverse of [false,true]){
            const candidates=blocked.map(([chain])=>{
              const recs=new Map();
              straightFit(chain,(radius || 5)*scale,recs,{},reverse,false,turnLimit);
              return {chain,recs,segs:segments(chain,recs)};
            });
            for(const c of candidates)index(c.segs,true);
            const score=candidates.reduce((s,c)=>s+count(c.segs),0);
            for(const c of candidates)index(c.segs,false);
            if(score<best){best=score;winning=candidates;}
            if(!best)break;
          }
          if(!best)break;
        }
        if(winning)for(const c of winning){
          byChain.set(c.chain,c.segs);index(c.segs,true);
          for(const [v,rec] of c.recs)records.set(v,rec);
        }else for(const [,segs] of blocked)index(segs,true);
      }
    }
    if(fitter===straightFit){
      // A small rigid displacement can separate two neighbouring closed coasts
      // without shortening a single run or changing any manufacturing angle.
      for(const [chain,old] of byChain){
        if(!chain.closed || !count(old))continue;
        const centre=unit(chain.nodes.reduce((s,v)=>mix(s,1,v.p,1),[0,0,0]));
        const east=tangent(centre,Math.abs(centre[1])<.9?[0,1,0]:[1,0,0]),north=cross(centre,east);
        const extent=chain.nodes.reduce((s,v)=>Math.max(s,arcLength(centre,v.p)*EARTH),0);
        index(old,false);
        let chosen=old;
        coast:for(const km of [.25,1,2,4,8,12,18,26,36]){
          if(km>extent*(radius>=5 ? .15 : 1.5))break;
          for(let i=0;i<12;i++){
            const axis=mix(east,Math.cos(i*Math.PI/6),north,Math.sin(i*Math.PI/6));
            const c=Math.cos(km/EARTH),s=Math.sin(km/EARTH);
            const moved=new Map();
            for(const v of chain.nodes){
              const rec=records.get(v) || {samples:[v.p]};
              moved.set(v,{...rec,samples:rec.samples.map(p=>mix(mix(p,c,cross(axis,p),s),1,axis,dot(axis,p)*(1-c)))});
            }
            const candidate=segments(chain,moved);
            index(candidate,true);const hits=count(candidate);index(candidate,false);
            if(!hits){
              for(const [v,rec] of moved)records.set(v,rec);
              chosen=candidate;break coast;
            }
          }
        }
        index(chosen,true);byChain.set(chain,chosen);
      }
    }
    if(fitter===straightFit){
      // At fine settings the source dataset exposes overlapping river banks
      // and islands. Nudge only the local cut, leaving both junctions pinned.
      for(let pass=0;pass<5;pass++){
        let improved=false;
        for(const [chain,old] of byChain){
          const hit=old.find(s=>count([s]));
          if(!hit)continue;
          const tip=vector(hit.x+hit.dx/2,hit.y+hit.dy/2),east=tangent(tip,[0,1,0]),north=cross(tip,east);
          const best=count(old);index(old,false);let chosen=old;
          const before=chain.nodes.flatMap(v=>records.get(v)?.samples ?? [v.p]);
          local:for(const km of [2,6,15,30])for(let i=0;i<8;i++){
            const drift=mix(east,Math.cos(i*Math.PI/4),north,Math.sin(i*Math.PI/4));
            const recs=new Map();
            for(const v of chain.nodes){
              if(v.anchor)continue;
              const rec=records.get(v) || {samples:[v.p]};
              recs.set(v,{...rec,samples:rec.samples.map(p=>{
                const dist=arcLength(tip,p)*EARTH;
                const weight=Math.exp(-((dist/(30+km*3))**2));
                return unit(mix(p,1,drift,km*weight/EARTH));
              })});
            }
            const pts=chain.nodes.flatMap(v=>recs.get(v)?.samples ?? [v.p]);
            if(pts.some((p,j)=>(chain.closed || j+1<pts.length) &&
              arcLength(p,pts[(j+1)%pts.length])+1e-10<Math.min(radius/EARTH,arcLength(before[j],before[(j+1)%pts.length]))))continue;
            if(pts.some((p,j)=>(chain.closed || (j>0 && j+1<pts.length)) &&
              -dot(tangent(p,pts[(j+pts.length-1)%pts.length]),tangent(p,pts[(j+1)%pts.length]))<Math.cos(turnLimit)-1e-10))continue;
            const candidate=segments(chain,recs);
            index(candidate,true);const score=count(candidate);index(candidate,false);
            if(score<best){
              for(const [v,rec] of recs)records.set(v,rec);
              chosen=candidate;improved=true;break local;
            }
          }
          index(chosen,true);byChain.set(chain,chosen);
        }
        if(!improved)break;
      }
    }
    let crowded=0;
    for(const segs of byChain.values())if(count(segs))crowded++;
    return crowded;
  }
  function buildCurves(graph,radius,straight=false,turnLimit=Math.PI/3){
    const lines=new Map(),replacements=new Map(),markers=new Map(),stats={limited:0,crowded:0,dots:0,strokes:0,removed:0,compact:0};
    if(straight)stats.shortChains=new Set();
    const replaced=new Set();
    if(radius){
      for(const [raw,{area,loop}] of graph.islands){
        const size=equalRadius(area);
        if(size>=radius)continue;
        const remove=size<radius/2,marker=remove?null:straight?regularIsland(loop,radius,turnLimit):islandDot(loop,radius),flat=marker?.flat||[];
        if(marker)markers.set(raw,{...marker,loop});
        if(remove)stats.removed++;else stats.dots++;
        lines.set(raw,flat);
        loop.forEach(v=>replaced.add(v));
      }
      for(const {parts,size} of graph.divided){
        if(size>=radius)continue;
        const remove=size<radius/2,marker=remove?null:dividedDot(parts,graph.rings,radius,straight?turnLimit:0);
        if(remove)stats.removed++;else stats.dots++;
        for(const raw of parts){
          const flat=remove?[]:marker.get(raw);
          lines.set(raw,flat);
          graph.rings.get(raw).forEach(v=>replaced.add(v));
        }
      }
      for(const [hole,parent] of graph.holes)if(lines.has(parent)){
        lines.set(hole,[]);
        graph.rings.get(hole).forEach(v=>replaced.add(v));
      }
    }
    if(radius || straight){
      const active=graph.chains.filter(chain=>!chain.nodes.every(v=>replaced.has(v)));
      const fitter=straight?straightFit:fit;
      for(const chain of active){
        fitter(chain,radius,replacements,stats,false,false,turnLimit);
        if(chain.closed && replacements.get(chain.nodes[0])?.mark){
          const retry=new Map(),report={limited:0};
          fit(chain,radius,retry,report,true);
          if(!report.limited){
            for(const [v,rec] of retry)replacements.set(v,rec);
            stats.limited--;
          }
        }
      }
      if(!straight)stats.crowded=resolveCrossings(active,replacements,radius,fitter,turnLimit);
      const chainAt=new Map();
      for(const chain of active)for(const v of chain.nodes)if(!v.anchor)chainAt.set(v,chain);
      for(const [raw,loop] of graph.rings){
        if(lines.has(raw) || loop.filter(v=>v.anchor).length!==2 ||
           loop.some(v=>replacements.get(v)?.samples.length))continue;
        const choices=[...new Set(loop.map(v=>chainAt.get(v)).filter(Boolean))];
        choices.sort((a,b)=>a.nodes[0].near.get(a.nodes[1]).owners.length-b.nodes[0].near.get(b.nodes[1]).owners.length);
        if(straight){
          for(const chain of choices){
            if(chain.nodes.length<3)continue;
            const a=chain.nodes[0].p,b=chain.nodes.at(-1).p,normal=unit(cross(a,b));
            const far=chain.nodes.slice(1,-1).reduce((u,v)=>Math.abs(dot(u.p,normal))>Math.abs(dot(v.p,normal))?u:v);
            const half=arcLength(a,b)/2,offset=Math.asin(clamp(dot(far.p,normal)));
            if(half<1e-10 || Math.abs(offset)<1e-12)continue;
            const sag=Math.sign(offset)*Math.min(Math.abs(offset),Math.atan(Math.sin(half)*Math.tan(turnLimit/2)));
            const middle=unit(mix(unit(mix(a,1,b,1)),1,normal,Math.tan(sag)));
            replacements.set(far,{samples:[middle]});
            if(arcLength(a,middle)*EARTH<radius)stats.shortChains.add(chain);
            break;
          }
        }else choices.some(chain=>retainBow(chain,radius,replacements));
      }
      // Rescue two-junction outlines before checking the final straight cuts.
      if(straight)stats.crowded=resolveCrossings(active,replacements,radius,fitter,turnLimit);
      if(straight){
        // Audit manufacturing vertices before tessellating their great circles
        // for the display. Shared junctions are the endpoints of each cut.
        let shortChains=0,maxTurn=0;
        for(const chain of active){
          const points=chain.nodes.flatMap(v=>replacements.get(v)?.samples ?? [v.p]);
          let short=false;
          for(let i=0;i<points.length;i++){
            const prev=points[(i+points.length-1)%points.length],p=points[i],next=points[(i+1)%points.length];
            if((chain.closed || i+1<points.length) && arcLength(p,next)*EARTH<radius-1e-5)short=true;
            if(chain.closed || (i>0 && i+1<points.length))
              maxTurn=Math.max(maxTurn,Math.acos(clamp(-dot(tangent(p,prev),tangent(p,next))))/RAD);
          }
          if(short)shortChains++;
        }
        stats.shortChains=shortChains;stats.maxTurn=maxTurn;
      }
    }
    for(const [raw,loop] of graph.rings){
      if(lines.has(raw))continue;
      if((!radius && !straight) || loop.length<3){lines.set(raw,raw);continue;}
      const path=[];
      loop.forEach((v,i)=>{
        const record=replacements.get(v);
        if(!record || (record.mark && !graph.islands.has(raw))){path.push(v.p);return;}
        const prev=loop[(i+loop.length-1)%loop.length];
        const samples=record.samples;
        if(prev===record.previous)path.push(...samples);
        else for(let j=samples.length-1;j>=0;j--)path.push(samples[j]);
      });
      if(path.length<3 || sphericalArea(path)<1e-13){
        const island=graph.islands.get(raw);
        if(island){
          // Retain an above-threshold island when tight bends exhaust its outline.
          const marker=straight?regularIsland(loop,Math.max(radius,equalRadius(island.area)),turnLimit):roundedIsland(loop,island.area,radius);
          markers.set(raw,{...marker,loop});
          lines.set(raw,marker.flat);
          if(!marker.rounded)stats.dots++;
          for(const [hole,parent] of graph.holes)if(parent===raw)lines.set(hole,[]);
        }else lines.set(raw,[]);
        continue;
      }
      lines.set(raw,samplePath(path,true));
    }
    if(markers.size)placeMarkers(graph,markers,lines,radius,stats);
    return {lines,stats};
  }
  window.prepareCrystalBoundaries=function(countries){
    const source=new Map(),data=window.CRYSTAL_TOPOLOGY;
    const canonical=countries.map(country=>{
      const patch=data?.patches[country.n] || {};
      const r=country.r.map((raw,i)=>{
        const line=patch[i] || raw;
        source.set(raw,line);
        return line;
      });
      return {...country,r,holeParents:data?.holes[country.n]};
    });
    const graph=topology(canonical);
    let current=-1,model,atlas,straightMode,currentAngle;
    const lastCut=new Map();
    const ring=raw=>model.lines.get(source.get(raw));
    return {ring,setRadius(km,straight=false,degrees=60){
      if(km!==current || straight!==straightMode || currentAngle!==degrees){
        let cut=lastCut.get(straight);
        if(!cut || cut.km!==km || cut.degrees!==degrees){
          const next=buildCurves(graph,km,straight,degrees*RAD);
          cut={km,degrees,model:next,atlas:window.createBorderAtlas(canonical,r=>next.lines.get(r))};
          lastCut.set(straight,cut);
        }
        model=cut.model;atlas=cut.atlas;
        current=km;straightMode=straight;currentAngle=degrees;
      }
      return model.stats;
    },atlas(value,box,w,h){
      return atlas.atlas(value,box,w,h);
    },worldIds(w,h){
      return atlas.atlas(current,[-180,90,360,180],w,h).ids;
    }};
  };
})();
