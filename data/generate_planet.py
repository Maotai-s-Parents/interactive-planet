"""Build the fictional tidally named world from a seed, without geographic inputs.

NumPy is used only when regenerating the GeoJSON. The exported globe is offline.
"""
import argparse
import json
from collections import defaultdict
from math import cos, radians, sin
from pathlib import Path

import numpy as np

SEED = 81473
PALETTE_SIZE = 18


def noise(x, y, span, key):
    # Smooth lattice noise. Never reseed by tile, so coast and border detail
    # agree on either side of a mesh edge.
    rng = np.random.default_rng(SEED + key)
    grid = rng.uniform(-1, 1, (256, 256))
    a, b = x/span, y/span
    i, j = np.floor(a).astype(int), np.floor(b).astype(int)
    u, v = a-i, b-j
    u, v = u*u*(3-2*u), v*v*(3-2*v)
    return ((1-u)*((1-v)*grid[i%256,j%256]+v*grid[i%256,(j+1)%256])
            + u*((1-v)*grid[(i+1)%256,j%256]+v*grid[(i+1)%256,(j+1)%256]))


def signed_margin(x,y,outline):
    """Signed distance to a shelf outline in its reconstructed local map."""
    inside=np.zeros(x.shape,dtype=bool)
    distance=np.full(x.shape,np.inf)
    for (u,v),(a,b) in zip(outline,outline[1:]+outline[:1]):
        dx,dy=a-u,b-v
        t=np.clip(((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy),0,1)
        distance=np.minimum(distance,(x-u-t*dx)**2+(y-v-t*dy)**2)
        if dy:
            inside^=((v>y)!=(b>y)) & (x<u+(y-v)*dx/dy)
    return np.sqrt(distance)*np.where(inside,1,-1)


def polar_shore(lon):
    # A periodic circumpolar coast: recesses and long promontories stay
    # continuous across the antimeridian. Longitude shrinks towards the pole.
    t=np.radians(lon)
    return (-73.6+4.6*np.cos(t-2.8)+3.3*np.sin(2*t+.2)
            +2.6*np.cos(3*t-.6)+1.5*np.sin(6*t+.9)+.8*np.cos(11*t)
            +8*np.exp(20*(np.cos(t+2)-1))-4*np.exp(13*(np.cos(t+1.3)-1))
            +1.1*noise(49*np.cos(t),49*np.sin(t),3,86))


def relief(x, y):
    # Reconstruct four pieces in one parent shelf frame. Each inverse Euler
    # rotation takes present-day sample points back to the same rift geometry.
    # The opposing passive margins therefore inherit the same large bends.
    outline=[(-88,31),(-78,42),(-65,38),(-48,49),(-35,47),(-19,57),
             (-5,56),(6,48),(21,52),(30,65),(44,62),(53,51),(71,55),
             (89,48),(99,35),(85,26),(91,21),(105,16),(109,3),(99,-2),
             (88,2),(75,12),(69,8),(76,-3),(71,-18),(61,-25),(56,-21),
             (58,-9),(47,-7),(46,-26),(35,-42),(25,-48),(11,-42),
             (4,-53),(-9,-58),(-21,-47),(-19,-30),(-31,-24),(-40,-30),
             (-54,-37),(-68,-32),(-78,-20),(-67,-8),(-66,1),(-81,4),
             (-92,16),(-83,20)]
    present=sphere(x,y)
    height=np.full(x.shape,-200.)
    for part,(pole_lon,pole_lat,degrees) in enumerate([
            (0,90,16),(-98,60,-38),(145,35,31),(40,-70,54)]):
        pole=sphere([pole_lon],[pole_lat])[0]
        angle=radians(-degrees)
        paleo=(present*cos(angle)+np.cross(pole,present)*sin(angle)+
               np.outer(present@pole,pole)*(1-cos(angle)))
        a=np.degrees(np.arctan2(paleo[:,1],paleo[:,0]))
        b=np.degrees(np.arcsin(np.clip(paleo[:,2],-1,1)))
        u=a+3.8*noise(a,b,18,1)+1.2*noise(a,b,7,2)
        v=b+3.0*noise(a,b,21,3)+1.3*noise(a,b,8,4)
        shelf=signed_margin(u,v,outline)
        # Flood a few broad embayments in the ancestral shelf. Their mouths
        # communicate with the outer margin rather than punching inland holes.
        for cx,cy,rx,ry,slope in [(75,19,19,5,-.65),(-74,39,16,6,.7),
                                   (51,56,9,13,-.35),(-68,-14,14,6,.45)]:
            bay=np.hypot((u-cx+(v-cy)*slope)/rx,(v-cy)/ry)
            shelf=np.minimum(shelf,(bay-1)*min(rx,ry))
        seam=u-(-29+.31*v+9*np.sin(np.radians(4*v+18))+2*noise(u,v,10,5))
        south=v-(-9+.12*u+4*np.sin(np.radians(u*4)))
        spur=u-(24+.39*v+3*np.sin(np.radians(4*v)))
        if part==0:block=np.minimum(seam,south)
        elif part==1:block=-seam
        elif part==2:block=np.minimum.reduce([seam,-south,spur])
        else:block=np.minimum.reduce([seam,-south,-spur])
        height=np.maximum(height,np.minimum(shelf,block))
    # A continental shelf reaches the northern ocean from one side, and its
    # fractured opposing shelf supports several high-latitude islands.
    ax=x+4*noise(x,y,9,32);ay=y+2*noise(x,y,8,33)
    shelf=[(12,48),(57,43),(102,50),(120,64),(104,74),(83,70),
           (72,79),(50,80),(39,74),(48,68),(34,66),(22,71),(12,65),(26,57)]
    height=np.maximum(height,signed_margin(ax,ay,shelf))
    west_shelf=[(-131,66),(-117,60),(-105,61),(-101,47),(-86,46),(-83,60),
                (-65,65),(-51,71),(-52,78),(-38,80),(-40,84),(-65,83),
                (-77,77),(-82,82),(-104,80),(-111,73),(-131,75)]
    height=np.maximum(height,signed_margin(ax,ay,west_shelf)+3.8)
    outer_shelf=[(93,64),(114,60),(131,66),(145,72),(143,78),(122,81),
                 (107,78),(115,73),(100,72)]
    height=np.maximum(height,signed_margin(ax,ay,outer_shelf)+3.2)
    for cx,cy,rx,ry,lean in [(-72,69,8,9,-.34),(-97,76,5,6,.22),(-47,73,3.2,4.8,.35),
                             (-146,72,9.2,7.2,-.1),(-57,81,2.4,2,.5),(135,71,2.2,4.1,-.2),
                             (4,76,6.8,7.5,-.5),(24,81,3.8,4,.3)]:
        dx=(ax-cx)*cos(radians(cy))+(ay-cy)*lean
        height=np.maximum(height,(1-np.hypot(dx/rx,(ay-cy)/ry))*min(rx,ry))
    # Two isolated shelf remnants, and a small far-ocean hotspot. Most volcanic
    # chains are restricted to the eastern active margin and the back-arc sea.
    for cx,cy,rx,ry,lean in [(-84,-57,13,10,-.55),(139,22,3,10,-.34),
                             (145,41,4,8,-.36),(103,5,4.9,2.8,-.6),
                             (114,3,3.7,5.2,.65),(108,-2,1.9,2.5,-.3),(-149,-27,1.3,1.5,.35),
                             (166,-48,1.1,1.8,.1),(-164,37,.9,1.2,-.3)]:
        dx=(x-cx)*cos(radians(cy))+(y-cy)*lean
        height=np.maximum(height,(1-np.hypot(dx/rx,(y-cy)/ry))*min(rx,ry))
    for key,(span,amp) in enumerate([(18,4.5),(7,2.9),(3,1.7),(1.4,.91),(.7,.46)]):
        height+=amp*noise(x,y,span,10+key)
    height/=13
    rng=np.random.default_rng(SEED+71)
    arcs=[(136,13,67,13,27),(144,40,78,11,14),(118,-8,-29,14,17),
          (71,-28,-39,6,11),(-43,54,20,8,10),(-87,-46,66,8,12),
          (-120,-13,-33,3,5),(-149,-27,20,3,5)]
    for cx,cy,heading,length,count in arcs:
        angle=radians(heading)
        for _ in range(count):
            t=rng.uniform(-length,length)
            w=2.6*sin(t/5)+rng.normal(0,1.4)
            lon=cx+(t*cos(angle)-w*sin(angle))/cos(radians(cy))
            lat=cy+t*sin(angle)+w*cos(angle)
            size=rng.uniform(.35,1.4)*(1.8 if rng.random()<.15 else 1)
            local=(abs(y-lat)<size*3.6)&(abs(x-lon)<size*7)
            dx=(x[local]-lon)*cos(radians(cy));dy=y[local]-lat
            extent=np.hypot((dx*cos(angle)+dy*sin(angle))/(1.65*size),
                            (dy*cos(angle)-dx*sin(angle))/size)
            peak=.8-extent+.24*noise(x[local],y[local],1.2,22)
            height[local]=np.maximum(height[local],peak)
    # Separated edifices on the outer arc. The wider spacing leaves channels
    # even at coarse zoom, with a mix of large islands and smaller neighbours.
    for cx,cy,heading,length,spread in [(147,5,78,13,1.9),(89,-40,-18,9,1.2),(-104,46,31,7,2.8)]:
        angle=radians(heading)
        for t in np.linspace(-length,length,9)+rng.uniform(-1.3,1.3,9):
            off=4*np.cos(t/length*1.7)+rng.normal(0,spread)
            lon=cx+(t*cos(angle)-off*sin(angle))/cos(radians(cy))
            lat=cy+t*sin(angle)+off*cos(angle)
            size=rng.uniform(.5,1.4)
            local=(abs(x-lon)<4)&(abs(y-lat)<3)
            dx=(x[local]-lon)*cos(radians(cy));dy=y[local]-lat
            peak=1-np.hypot(dx/(1.22*size),dy/size)+.12*noise(x[local],y[local],1,23)
            height[local]=np.maximum(height[local],peak)
    # Leave a deep ocean across the map cut and at the two poles.
    height -= (np.maximum(abs(x)-158,0)/12)**2 + (np.maximum(abs(y)-84,0)/4)**2
    height=np.minimum(height,(y-polar_shore(x)-3)/5)
    # A handful of isolated oceanic summits interrupts long sailing distances
    # while leaving the open-ocean hemisphere almost completely uninterrupted.
    for lon,lat,rx,ry in [(-157,20,1.1,.6),(-158.3,21.2,.48,.37),
                          (-150,-26,1.25,.65),(158,-45,.65,.93)]:
        dx=(x-lon)*cos(radians(lat));dy=y-lat
        height=np.maximum(height,.9-np.hypot((dx+.5*dy)/rx,dy/ry))
    return height


def sphere(x,y):
    a,b=np.radians(x),np.radians(y)
    return np.column_stack((np.cos(a)*np.cos(b),np.sin(a)*np.cos(b),np.sin(b)))


def ownership(x,y,land,rng):
    lat=y[land]
    density=np.full(lat.shape,.12)
    for cx,cy,r,amplitude in [(45,15,14,3),(-78,35,10,3.4),(-30,-29,11,2.8),
                                (115,0,12,1.8),(105,-43,11,.65),(-112,16,15,.8)]:
        density += amplitude*np.exp(-(((x[land]-cx)*cos(radians(cy)))**2+(lat-cy)**2)/(2*r*r))
    weights=density*np.cos(np.radians(lat))
    sample=rng.choice(np.flatnonzero(land), 8000, replace=True,p=weights/weights.sum())
    warped=sphere(x+3*noise(x,y,11,42)+1.3*noise(x,y,4,43)+.5*noise(x,y,1.6,47),
                  y+2.8*noise(x,y,9,44)+1.1*noise(x,y,4,45)+.4*noise(x,y,1.4,46))
    # Large contiguous states occupy the sparsely partitioned interiors.
    # Some closely spaced city and island states anchor the other end of the
    # size distribution. Remaining centres are sampled from the density field.
    seeds=[];reserved=[]
    for lon,lat,span in [(81,43,26),(32,48,19),(-99,23,24),(-70,-11,18),
                         (46,-43,21),(-40,-51,22),(12,13,16),(111,8,14)]:
        target=sphere([lon],[lat])[0]
        i=np.flatnonzero(land)[np.argmax(warped[land]@target)]
        seeds.append(i);reserved.append(cos(radians(span)))
    shield=warped[seeds].copy()
    for lon,lat in [(10,-17),(144,-17),(-145,-36),(62,-49),(-43,44),(43,16),(-31,-28)]:
        target=sphere([lon],[lat])[0]
        points=np.flatnonzero(land & ((warped@target)>cos(radians(7))))
        rng.shuffle(points)
        for i in points[:6]:
            if max(warped[seeds]@warped[i])<cos(radians(.85)):seeds.append(i)
    for i in sample:
        if np.all(shield@warped[i]<reserved) and np.max(warped[seeds]@warped[i])<cos(radians(1.15)):
            seeds.append(i)
        if len(seeds)==183:
            break
    centers=warped[seeds]
    # Spherical power diagram: the largest states have a broader reach.
    # Cap each bias below the cost of the nearest other capital.
    bias=np.zeros(len(seeds))
    for i in range(len(shield)):
        nearest=np.max(np.delete(centers@centers[i],i))
        bias[i]=.76*(1-nearest)
    labels=np.full(len(x),-1)
    for chunk in np.array_split(np.flatnonzero(land),64):
        # Explicit dot product avoids threaded BLAS overhead in small batches.
        labels[chunk]=(np.einsum('ij,kj->ik',warped[chunk],centers)+bias).argmax(axis=1)
    return labels,warped,centers,bias


def island_states(rings,count,rng):
    # Choose whole offshore polygons by their enclosed area. Never transfer an
    # enclave, a shared land boundary or an owner's last piece of territory.
    vertices=defaultdict(int)
    for loops in rings.values():
        for loop in loops:
            for p in loop:vertices[tuple(p)]+=1
    candidates=[]
    for owner,loops in rings.items():
        for polygon in polygons(loops):
            loop=polygon[0]
            area=abs(signed_area(loop))*111.2**2*cos(radians(np.mean([p[1] for p in loop])))
            if (3500<area<22000 and len(polygon)==1 and
                all(vertices[tuple(p)]==1 for p in loop)):
                candidates.append((owner,loop))
    rng.shuffle(candidates)
    first=len(rings)
    for owner,r in candidates:
        if sum(signed_area(o)>0 for o in rings[owner])<2:continue
        rings[owner].remove(r)
        rings[len(rings)]=[r]
        if len(rings)==first+count:return
    raise ValueError("Too few independent island sites")


def polygonize(x,y,height,labels,warped,centers,bias,width):
    """Trace shared boundaries on one triangular mesh, CCW around each owner."""
    coordinates={}
    outgoing=defaultdict(dict)
    adjacent=defaultdict(set)
    def edge(a,b):
        a,b=sorted((int(a),int(b)))
        key=(a,b)
        if key not in coordinates:
            la,lb=labels[a],labels[b]
            if min(la,lb)<0:
                t=height[a]/(height[a]-height[b])
            else:
                delta=centers[la]-centers[lb]
                offset=bias[la]-bias[lb]
                z,w=warped[a]@delta+offset,warped[b]@delta+offset
                t=z/(z-w)
            t=np.clip(t,.001,.999)
            coordinates[key]=[round(x[a]+(x[b]-x[a])*t,6),round(y[a]+(y[b]-y[a])*t,6)]
        return key
    def segment(left,right,a,b):
        if left>=0:outgoing[left][a]=b
        if right>=0:outgoing[right][b]=a
        if min(left,right)>=0:
            adjacent[left].add(right)
            adjacent[right].add(left)
    base=np.arange(len(x)).reshape(-1,width)[:-1,:-1].ravel()
    for triangle in [(0,1,width+1),(0,width+1,width)]:
        abc=base[:,None]+np.array(triangle)
        abc=abc[np.any(labels[abc]!=labels[abc[:,:1]],axis=1)]
        for corners in abc:
            cuts=[]
            for i,v in enumerate(corners):
                w=corners[(i+1)%3]
                if labels[v]!=labels[w]:
                    cuts.append((edge(v,w),labels[v],labels[w]))
            if len(cuts)==2:
                (a,l,r),(b,_,_)=cuts
                segment(l,r,a,b)
            else:
                mid=tuple(sorted(corners))
                coordinates[mid]=np.mean([coordinates[c[0]] for c in cuts],axis=0).round(6).tolist()
                for a,l,r in cuts:segment(l,r,a,mid)
    rings={}
    for owner,links in outgoing.items():
        loops=[]
        while links:
            first=next(iter(links));key=first;points=[]
            while True:
                points.append(coordinates[key]);key=links.pop(key)
                if key==first:break
            assert len(points)>=3
            loops.append(points)
        rings[owner]=loops
    return rings,adjacent


def signed_area(r):
    return sum(x*v-u*y for (x,y),(u,v) in zip(r,r[1:]+r[:1]))/2


def inside(p,ring):
    x,y=p
    return sum((b>y)!=(d>y) and x<a+(y-b)*(c-a)/(d-b)
               for (a,b),(c,d) in zip(ring,ring[1:]+ring[:1]))%2


def polygons(rings):
    outer=[[r] for r in rings if signed_area(r)>0]
    for r in rings:
        if signed_area(r)>=0:continue
        choices=[p for p in outer if inside(r[0],p[0])]
        min(choices,key=lambda p:signed_area(p[0])).append(r)
    return outer


# Stable display names by XL identifier, shared with the first fictional map.
NAMES=(
    "珀崖 弦洛 翎诺 榆汀 璞岬 霁岐 榆洄 梨峪 绛岬 暮岐 沁洛 榆岑 砾迦 梨涟 璞浦 苍涟 "
    "瑛港 绛塔 铂港 梨翡 榆岭 榆涟 琥崖 苍崖 澄斐 霁洛 苍瑟 汐瑟 沁峪 葵岬 翎珂 砾珊 "
    "璞砾 汐漪 澄瑟 岚峪 铂迦 暮屿 铂崖 雁迦 铂翡 汐斐 琥珊 暮斐 澄汀 铂岭 绛港 岚弥 "
    "翎翡 暮弥 岚翡 梨诺 沁岑 汐砾 绛涟 葵洄 琥洄 岚诺 珀汀 雁岬 绛洄 璞岐 苍迦 梨岑 "
    "璞洄 瑛涟 绛斐 苍岬 绛崖 曜汀 澜岑 梨斐 琥诺 暮崖 沁涟 霁崖 霁珂 璞弥 汐岑 葵瑟 "
    "霁砾 葵岭 苔迦 珀漪 雁珊 曜涟 雁岭 砾峪 岚珂 苔岭 榆岬 雁峪 翎崖 砾崖 澜浦 暮珊 "
    "澜瑟 曜珂 曜岬 梨岐 苔诺 澄弥 汐岬 绯洛 岚浦 苍港 沁迦 梨珂 铂诺 沁浦 榆斐 葵漪 "
    "珀洄 霁岬 梨瑟 沁翡 梨漪 翎浦 澜岭 绯浦 葵港 绛瑟 琥塔 苍峪 璞涟 翎屿 砾诺 砾汀 "
    "砾岬 梨港 弦岭 葵珊 琥弥 榆迦 砾岑 沁斐 曜岭 翎珊 沁岭 岚洛 绯翡 雁洄 苍屿 绯斐 "
    "翎洛 暮岭 珀岐 绯崖 珀弥 绯洄 澄洛 璞岭 苍洛 梨塔 葵峪 琥瑟 苔涟 岚洄 澜港 苍翡 "
    "苔弥 汐港 砾塔 铂砾 沁诺 翎洄 璞塔 绛迦 绛翡 曜岐 曜诺 珀珊 翎迦 琥港 梨汀 绛砾 "
    "瑛珊 绯诺 汐屿 葵诺 岚珊 绯塔 璞崖 霁塔 琥岑 璞洛 澜弥 弦弥 暮瑟 翎砾 翎港 苔峪 "
    "绛岭 榆翡 曜峪 葵岑 "
).split()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Destination GeoJSON file")
    dest = parser.parse_args().output
    rng=np.random.default_rng(SEED)
    step=.5
    xx,yy=np.meshgrid(np.arange(-180,180+step,step),np.arange(-90,90+step,step))
    x,y=xx.ravel(),yy.ravel()
    h=relief(x,y)
    area=np.cos(np.radians(y))
    order=np.argsort(h)
    cap=y<=polar_shore(x)
    sea_quantile=.708+area[cap].sum()/area.sum()
    h-=h[order[np.searchsorted(np.cumsum(area[order]),area.sum()*sea_quantile)]]
    land=h>0
    assert not land.reshape(xx.shape)[[0,-1],:].any() and not land.reshape(xx.shape)[:,[0,-1]].any()
    labels,warped,centers,bias=ownership(x,y,land,rng)
    rings,adjacent=polygonize(x,y,h,labels,warped,centers,bias,xx.shape[1])
    island_states(rings,12,rng)
    assert set(rings)==set(range(len(NAMES)-1)) and not (land & cap).any()
    colors={}
    for n in sorted(rings,key=lambda k:-len(adjacent[k])):
        used={colors[k] for k in adjacent[n] if k in colors}
        colors[n]=int(rng.choice([i for i in range(PALETTE_SIZE) if i not in used]))
    features=[]
    for n in sorted(rings):
        polys=polygons(rings[n]);name=NAMES[n]
        rid=f"XL-{n+1:03d}"
        coords=[[r+[r[0]] for r in p] for p in polys]
        features.append(dict(type="Feature",id=rid,properties=dict(name=name,code=rid,color=colors[n]),
                             geometry=dict(type="MultiPolygon",coordinates=coords)))
    # A spherical ring closes on the actual coast; GeoJSON's planar chart
    # also needs both copies of the dateline and the south edge of the chart.
    lon=np.linspace(180,-180,721)
    coast=np.round(np.column_stack((lon,polar_shore(lon))),6).tolist()
    chart=coast+[[-180,float(v)] for v in np.arange(coast[-1][1]-1,-90,-1)]
    chart += [[-180,-90],[0,-90],[180,-90]]+[[180,float(v)] for v in np.arange(-89,coast[0][1],1)]+[coast[0]]
    rid=f"XL-{len(NAMES):03d}";name=NAMES[-1];color=12
    features.append(dict(type="Feature",id=rid,properties=dict(name=name,code=rid,color=color),
                         geometry=dict(type="MultiPolygon",coordinates=[[chart]])))
    featureset=dict(type="FeatureCollection",name="茅台星",features=features)
    dest.write_text(json.dumps(featureset,ensure_ascii=False,separators=(",",":")),encoding="utf8")
    print("Land",round(area[land|cap].sum()/area.sum()*100,2),"%  countries",len(features),
          " shared pairs",sum(map(len,adjacent.values()))//2)


if __name__=="__main__":
    main()
