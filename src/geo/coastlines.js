/* Tangent circular fillets on coastlines and shared land borders. Junctions
   stay anchored; adjacent countries reuse the same arc in reverse order. */
(function () {
  'use strict';
  const wrap = x => x - 360 * Math.floor((x + 180) / 360);
  const key = (x,y) => Math.round(wrap(x)*100) + ':' + Math.round(y*100);

  function prepare(countries) {
    const nodes = new Map(), rings = new Map();
    countries.forEach((country,id) => country.r.forEach(ring => {
      for(let i=0;i<ring.length;i+=2){
        const j=(i+ring.length-2)%ring.length, k=(i+2)%ring.length;
        const x=ring[i], y=ring[i+1], here=key(x,y);
        const prev=key(ring[j],ring[j+1]), next=key(ring[k],ring[k+1]);
        const node=nodes.get(here);
        if(!node){
          nodes.set(here,{id,prev,next,x,y,ax:ring[j],ay:ring[j+1],bx:ring[k],by:ring[k+1],small:ring.length<=16,other:-1});
        } else if(id!==node.id && node.other===-1 &&
            ((node.prev===prev && node.next===next)||(node.prev===next && node.next===prev))){
          node.other=id;
        } else node.ambiguous=true;
      }
    }));
    for(const node of nodes.values()){
      if(node.ambiguous || Math.abs(node.x)>=179.99 || Math.abs(node.y)>89)continue;
      const {x,y}=node, cos=Math.cos(y*Math.PI/180);
      const ax=wrap(node.ax-x)*cos, ay=node.ay-y, bx=wrap(node.bx-x)*cos, by=node.by-y;
      const la=Math.hypot(ax,ay), lb=Math.hypot(bx,by);
      if(!la || !lb || cos<.05)continue;
      const cosine=Math.max(-1,Math.min(1,(ax*bx+ay*by)/(la*lb)));
      const fraction=(node.small && node.other<0) ? .22 : .48;
      const weight=Math.sqrt((1-cosine)/2), trim=Math.min(4,fraction*la,fraction*lb);
      if(weight<.10 || trim*Math.sqrt((1+cosine)/2)/(1+weight)<.012)continue;
      const a=[trim*ax/(la*cos),trim*ay/la], b=[trim*bx/(lb*cos),trim*by/lb];
      const count=2*Math.max(2,Math.ceil(Math.acos(weight)*Math.sqrt(trim/.0015)/2));
      node.arc=[];
      for(let i=0;i<=count;i++){
        const t=i/count, p=(1-t)*(1-t), q=t*t, den=p+2*weight*t*(1-t)+q;
        const cx=(p*a[0]+q*b[0])/den, cy=(p*a[1]+q*b[1])/den;
        node.arc.push([cx,cy]);
      }
    }
    for(const country of countries)for(const ring of country.r){
      const corners=[];
      for(let i=0;i<ring.length;i+=2){
        const node=nodes.get(key(ring[i],ring[i+1]));
        if(!node.arc)continue;
        const j=(i+ring.length-2)%ring.length;
        corners.push({i,arc:node.prev===key(ring[j],ring[j+1])?node.arc:node.arc.slice().reverse()});
      }
      if(corners.length)rings.set(ring,corners);
    }
    function roundedRing(ring,amount){
      const corners=rings.get(ring);
      if(!amount || !corners)return ring;
      const result=[];
      let prev=0;
      for(const {i,arc} of corners){
        for(;prev<i;prev++)result.push(ring[prev]);
        for(const [dx,dy] of arc)result.push(wrap(ring[i]+dx*amount),ring[i+1]+dy*amount);
        prev=i+2;
      }
      for(;prev<ring.length;prev++)result.push(ring[prev]);
      return result;
    }
    return makeAtlas(countries,roundedRing);
  }
  function makeAtlas(countries,roundedRing,ownershipOnly=false){
    let cachedAmount=-1, outlines=[],segments=[];
    function prepareOutlines(amount){
      if(cachedAmount===amount)return;
      outlines=[];const edges=new Map();
      const priority=i=>countries[i].n===window.planetMapProfile.priority?2:Number(Boolean(countries[i].u));
      const order=countries.map((_,i)=>i).sort((a,b)=>priority(a)-priority(b));
      for(const id of order){
        const polygons=[];
        for(const raw of countries[id].r){
          const line=roundedRing(raw,amount),pts=[];
          if(line.length<6)continue;
          let x=line[0],min=x,max=x,south=90,north=-90;
          for(let i=0;i<line.length;i+=2){
            const j=(i+2)%line.length,lon=line[i],lat=line[i+1],dy=line[j+1]-lat,dx=wrap(line[j]-lon);
            pts.push(x,lat);min=Math.min(min,x);max=Math.max(max,x);
            south=Math.min(south,lat);north=Math.max(north,lat);
            if(!ownershipOnly){
              const a=Math.round(wrap(lon)*1e6)+','+Math.round(lat*1e6);
              const b=Math.round(wrap(line[j])*1e6)+','+Math.round(line[j+1]*1e6);
              const k=a<b?a+';'+b:b+';'+a;
              const edge=edges.get(k);
              if(edge && edge[4]!==id+1)edge[5]=id+1;
              else if(!edge && a!==b)edges.set(k,[lon,lat,dx,dy,id+1,0]);
            }
            x+=dx;
          }
          // Close a polar ring along the pole in this unwrapped chart.
          if(Math.abs(x-line[0])>270){
            const pole=line[1]<0?-90:90;
            pts.push(x,line[1],x,pole,line[0],pole);
            min=Math.min(min,x);max=Math.max(max,x);south=Math.min(south,pole);north=Math.max(north,pole);
          }
          polygons.push({pts,min,max,south,north});
        }
        outlines.push({id,polygons});
      }
      segments=Array.from(edges.values());cachedAmount=amount;
    }
    // Build only the angular window requested by the renderer. All visual
    // effects and picking use the same rounded rings, including polygon holes.
    function atlas(amount,box,w,h){
      prepareOutlines(amount);
      const [west,north,spanX,spanY]=box,east=west+spanX,south=north-spanY;
      const ids=new Uint8Array(w*h),vertices=[];
      for(const {id,polygons} of outlines){
        const rows=new Map();
        for(const ring of polygons){
          if(ring.south>north || ring.north<south)continue;
          const pts=ring.pts;
          for(let shift=360*Math.ceil((west-ring.max)/360);ring.min+shift<=east;shift+=360){
            for(let i=0;i<pts.length;i+=2){
              const j=(i+2)%pts.length;
              const x0=(pts[i]+shift-west)*w/spanX,x1=(pts[j]+shift-west)*w/spanX;
              const y0=(north-pts[i+1])*h/spanY,y1=(north-pts[j+1])*h/spanY;
              const lo=Math.max(0,Math.ceil(Math.min(y0,y1)-.5)),hi=Math.min(h,Math.ceil(Math.max(y0,y1)-.5));
              for(let y=lo;y<hi;y++){
                let row=rows.get(y);if(!row){row=[];rows.set(y,row);}
                row.push(x0+(x1-x0)*(y+.5-y0)/(y1-y0));
              }
            }
          }
        }
        for(const [y,row] of rows){
          row.sort((a,b)=>a-b);
          for(let i=1;i<row.length;i+=2){
            const left=Math.max(0,Math.ceil(row[i-1]-.5)),right=Math.min(w,Math.ceil(row[i]-.5));
            if(left<right)ids.fill(id+1,y*w+left,y*w+right);
          }
        }
      }
      for(const [lon,lat,dx,dy,id,other] of segments){
        if(Math.min(lat,lat+dy)>north+2 || Math.max(lat,lat+dy)<south-2)continue;
        const pad=2/Math.max(.06,Math.cos((lat+dy*.5)*Math.PI/180));
        const min=Math.min(lon,lon+dx)-pad,max=Math.max(lon,lon+dx)+pad;
        for(let shift=360*Math.ceil((west-max)/360);min+shift<=east;shift+=360)
          vertices.push(lon+shift,lat,dx,dy,id,other);
      }
      return {ids,segments:new Float32Array(vertices)};
    }
    return {ring:roundedRing,atlas};
  }
  window.prepareBorderCurves=function(countries,initialGeneralization=0){
    const levels=new Map();
    const ranks=window.BORDER_DETAIL || {};
    for(const country of countries)for(const ring of country.r){
      const cuts=new Uint8Array(ring.length/2);
      for(let i=0;i<ring.length;i+=2){
        const key=(Math.round(ring[i]*100)+18000)*18001+Math.round(ring[i+1]*100)+9000;
        cuts[i/2]=ranks[key] || 0;
      }
      if(cuts.some(Boolean))levels.set(ring,cuts);
    }
    let strength=-1, simplified=new Map(), curves;
    function setGeneralization(value){
      if(strength===value)return;
      simplified=new Map();
      for(const [ring,cuts] of levels){
        const line=[];
        for(let k=0;k<cuts.length;k++){
          if(!cuts[k] || cuts[k]>value)line.push(ring[2*k],ring[2*k+1]);
        }
        if(line.length!==ring.length)simplified.set(ring,line);
      }
      curves=prepare(countries.map(country=>({...country,r:country.r.map(ring=>simplified.get(ring)||ring)})));
      strength=value;
    }
    setGeneralization(initialGeneralization);
    return {setGeneralization,
      ring(raw,amount){return curves.ring(simplified.get(raw)||raw,amount);},
      atlas(amount,box,w,h){return curves.atlas(amount,box,w,h);}
    };
  };
  window.createBorderAtlas=makeAtlas;
})();
