import * as THREE from 'three';
import { valleyAir } from './valley-air.js';
// World-space phase and bending direction shared by the flowers and the mantle.
export const meadowWind = { waveX:.51, waveZ:.29, frequency:1.35, swayX:.24, swayZ:.09 };
const TAU=Math.PI*2;
const vec=(x,y,z)=>new THREE.Vector3(x,y,z);
const up=vec(0,1,0);

// Each tuft has its own stems, folded leaves and cup-shaped flower heads.
// The middle-distance form uses fixed, bent sprays around several roots.
function plantForm(close,rng){
  const pos=[],ns=[],uv=[],part=[],tri=[];
  function vertex(p,n,u,v,type){
    pos.push(p.x,p.y,p.z);ns.push(n.x,n.y,n.z);uv.push(u,v);part.push(type);return part.length-1;
  }
  function leaf(base,a,h,length,width){
    const across=vec(Math.cos(a),0,Math.sin(a)),dir=vec(-Math.sin(a),0,Math.cos(a));
    const k=part.length;
    for(const [t,w] of [[0,.24],[.57,1],[1,.018]]){
      const p=base.clone().addScaledVector(dir,length*t*t);p.y+=h*(t+.14*Math.sin(Math.PI*t));
      for(const side of [-1,0,1]){
        const v=p.clone().addScaledVector(across,width*w*side);
        if(side===0)v.addScaledVector(dir,-width*w*.3);
        const n=dir.clone().addScaledVector(across,.46*side);n.y=.34+t*.58;n.normalize();
        vertex(v,n,(side+1)*.5,t,0);
      }
    }
    for(let j=0;j<2;j++)for(let i=0;i<2;i++){
      const n=k+3*j+i;tri.push(n,n+1,n+3,n+1,n+4,n+3);
    }
  }
  function stalk(a,b,c,r){
    const k=part.length;
    for(const [p,size] of [[a,r],[b,r*.77],[c,r*.47]])for(let i=0;i<3;i++){
      const angle=TAU*i/3,n=vec(Math.cos(angle),0,Math.sin(angle));
      vertex(p.clone().addScaledVector(n,size),n,i/3,0,1);
    }
    for(let j=0;j<2;j++)for(let i=0;i<3;i++){
      const u=k+3*j+i,v=k+3*j+(i+1)%3;tri.push(u,v,u+3,u+3,v,v+3);
    }
  }
  function head(tip,r,angle,tilt,type){
    const right=vec(Math.cos(angle),0,Math.sin(angle));
    const perp=vec(-Math.sin(angle)*Math.cos(tilt),Math.sin(tilt),Math.cos(angle)*Math.cos(tilt));
    const normal=perp.clone().cross(right).normalize(),k=part.length;
    vertex(tip,normal,.5,.5,type);
    const segments=9;
    for(const t of [.53,1.05])for(let i=0;i<segments;i++){
      const a=TAU*i/segments,x=Math.cos(a)*t,z=Math.sin(a)*t;
      const v=tip.clone().addScaledVector(right,x*r).addScaledVector(perp,z*r);
      v.addScaledVector(normal,r*t*(.24+.095*Math.cos(3*a+angle)));
      const n=normal.clone().addScaledVector(right,-.36*x).addScaledVector(perp,-.36*z).normalize();
      vertex(v,n,.5+.5*x,.5+.5*z,type);
    }
    for(let i=0;i<segments;i++){
      const a=k+1+i,b=k+1+(i+1)%segments;tri.push(k,b,a,a,b,a+segments,a+segments,b,b+segments);
    }
  }
  if(close){
    for(let i=0;i<11;i++){
      const a=TAU*rng(),r=.20*Math.sqrt(rng());
      leaf(vec(Math.cos(a)*r,0,Math.sin(a)*r),a+.7,.15+.30*rng(),.09+.18*rng(),.005+.006*rng());
    }
    for(let j=0;j<6;j++){
      const a=TAU*j/6+.66*rng(),radius=.20*Math.sqrt(rng());
      const base=vec(Math.cos(a)*radius,-.012,Math.sin(a)*radius);
      const h=.24+.34*rng(),dx=(rng()-.5)*.24,dz=(rng()-.5)*.24;
      const fork=base.clone().add(vec(dx*.38,h*.61,dz*.38));
      const tip=base.clone().add(vec(dx,h,dz));stalk(base,fork,tip,.0029);
      leaf(base.clone().lerp(fork,.56),a,.091,.080,.012);
      leaf(fork,a+2.7,.065,.067,.009);
      head(tip,.029+.023*rng(),TAU*rng(),.28+.94*rng(),2+j%3);
      if(j%2===0){
        const off=fork.clone().add(vec(.067*Math.cos(a+.6),h*.30,.067*Math.sin(a+.6)));
        stalk(fork,fork.clone().lerp(off,.53),off,.0021);
        head(off,.020+.008*rng(),a+.4,.68+.53*rng(),2+j%3);
      }
    }
  }else{
    for(let i=0;i<7;i++){
      const a=i*2.39996+.30*rng(),r=.24*Math.sqrt(rng()),h=.30+.27*rng(),w=.21+.12*rng();
      const p=vec(r*Math.cos(a),-.02,r*Math.sin(a));
      const side=vec(Math.cos(a),0,Math.sin(a)),n=vec(-Math.sin(a),.31,Math.cos(a)).normalize();
      const k=part.length;
      for(const t of [0,.5,1])for(const sign of [-1,1]){
        const v=p.clone().addScaledVector(side,(.57+.43*t)*w*sign);
        v.y+=h*t;v.addScaledVector(n,.051*t*t+.029*sign*sign*Math.sin(t*Math.PI));
        vertex(v,n,(sign+1)*.5,t,5+i%4);
      }
      tri.push(k,k+1,k+2,k+2,k+1,k+3,k+2,k+3,k+4,k+4,k+3,k+5);
    }
  }
  const attrs={};
  for(const [k,arr,size] of [['position',pos,3],['normal',ns,3],['uv',uv,2],['part',part,1]])
    attrs[k]=new THREE.Float32BufferAttribute(arr,size);
  return {attrs,index:new THREE.Uint16BufferAttribute(tri,1)};
}

// A continuous understorey of fine folded blades fills the spaces between forbs.
function grassForm(rng){
  const pos=[],ns=[],uv=[],part=[],tri=[];
  // Multiple growing points per instance leave small openings between tussocks.
  for(let clump=0;clump<7;clump++){
    const cx=(rng()-.5)*.49,cz=(rng()-.5)*.49,vigour=.15+.19*rng();
    for(let i=0;i<10;i++){
      const angle=rng()*TAU,c=Math.cos(angle),s=Math.sin(angle);
      const x=cx+(rng()-.5)*.045,z=cz+(rng()-.5)*.045;
      const h=vigour*(.53+.85*rng()),lean=.035+.17*rng(),w=.0031+.0051*rng(),k=part.length;
      for(const [t,side] of [[0,-1],[0,1],[.55,-1],[.55,1],[1,0]]){
        const offset=side*w*(1-.64*t);
        pos.push(x+c*offset-s*lean*t*t,h*t,z+s*offset+c*lean*t*t);
        ns.push(-s+.31*side*c,.30+.62*t,c+.31*side*s);
        uv.push(.5+.5*side,t);part.push(-1);
      }
      tri.push(k,k+1,k+2,k+2,k+1,k+3,k+2,k+3,k+4);
    }
    if(clump%2===0){
      const a=rng()*TAU,c=Math.cos(a),s=Math.sin(a),h=.36+.17*rng(),bend=.09+.07*rng();
      const point=t=>[cx+c*bend*t*t,h*t,cz+s*bend*t*t];
      function ribbon(a,b,w,id){
        const k=part.length;
        for(const [p,side,t] of [[a,-1,0],[a,1,0],[b,1,1],[b,-1,1]]){
          const width=w*(1-.5*t)*side;
          pos.push(p[0]-s*width,p[1],p[2]+c*width);ns.push(c,.56,s);uv.push((side+1)*.5,t);part.push(id);
        }
        tri.push(k,k+1,k+2,k,k+2,k+3);
      }
      ribbon(point(0),point(.58),.0019,-1);ribbon(point(.58),point(1),.0016,-1);
      for(let j=0;j<7;j++){
        const t=.74+.033*j,start=point(t),sign=j%2?1:-1;
        const tip=[start[0]-s*sign*.019,start[1]+.026,start[2]+c*sign*.019];
        ribbon(start,tip,.0031,-2);
      }
    }
  }
  const attrs={};
  for(const [k,arr,size] of [['position',pos,3],['normal',ns,3],['uv',uv,2],['part',part,1]])
    attrs[k]=new THREE.Float32BufferAttribute(arr,size);
  return {attrs,index:new THREE.Uint16BufferAttribute(tri,1)};
}

// Individual blades share a growing point within each knot of wild grass.
function bankForm(rng){
  const pos=[],ns=[],uv=[],part=[],tri=[];
  for(let knot=0;knot<6;knot++){
    const cx=(rng()-.5)*.88,cz=(rng()-.5)*.81,stand=.14+.25*rng();
    for(let i=0;i<6;i++){
      const a=rng()*TAU,c=Math.cos(a),s=Math.sin(a),w=.012+.017*rng(),h=stand*(.66+.57*rng());
      const x=cx+(rng()-.5)*.06,z=cz+(rng()-.5)*.06,lean=.06+.16*rng(),k=part.length;
      for(const [t,side] of [[0,-1],[0,1],[.55,.65],[1,0]]){
        pos.push(x+c*w*side-s*lean*t*t,h*t,z+s*w*side+c*lean*t*t);
        ns.push(-s,.72+t*.36,c);uv.push(.5+.5*side,t);part.push(-3);
      }
      tri.push(k,k+1,k+2,k,k+2,k+3);
    }
  }
  const attrs={};
  for(const [name,data,size] of [['position',pos,3],['normal',ns,3],['uv',uv,2],['part',part,1]])
    attrs[name]=new THREE.Float32BufferAttribute(data,size);
  return {attrs,index:new THREE.Uint16BufferAttribute(tri,1)};
}

export function makeMeadow(scene,heightAt,noise,randomStream,flowerMap,plants,time,sun,shadows,buildings,hill,laneX){
  const group=new THREE.Group();group.name='Flowering meadow';scene.add(group);
  const player={value:new THREE.Vector3()};
  const material=new THREE.ShaderMaterial({
    side:THREE.DoubleSide,alphaToCoverage:true,lights:true,
    uniforms:{...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),time,player,
      sun:{value:sun},flowerMap:{value:flowerMap},plants:{value:plants},canopy:{value:shadows}},
    vertexShader:`
      #include <common>
      #include <shadowmap_pars_vertex>
      attribute vec3 root;attribute vec4 habit;attribute vec2 slope;attribute float part;
      uniform float time;uniform vec3 player,sun;
      varying vec2 tex,shadowUV;varying vec3 meadowWorld;varying float id,species,seed,blade,light,backlight,depth;
      void main(){
        id=part;seed=habit.z;vec3 base=root+modelMatrix[3].xyz;
        vec2 delta=base.xz-player.xz;float distanceToPlayer=length(delta);
        float extent=habit.w;
        float fade=1.-smoothstep(extent*(.72+.12*seed),extent,distanceToPlayer);
        if(extent>29. && extent<55.)fade*=.65+.35*smoothstep(3.,14.,distanceToPlayer);
        if(extent>200.)fade*=smoothstep(8.,18.,distanceToPlayer);
        else if(extent>55.)fade*=smoothstep(20.+seed*9.,39.+seed*9.,distanceToPlayer);
        float c=cos(habit.y),s=sin(habit.y);mat2 turn=mat2(c,s,-s,c);
        vec3 p=position*fade;p.y*=habit.x;p.xz=turn*p.xz*mix(1.,habit.x,.31);
        vec3 n=normal;n.xz=turn*n.xz;n=normalize(n);
        float wave=sin(base.x*${meadowWind.waveX}+base.z*${meadowWind.waveZ}+time*${meadowWind.frequency})+.39*sin(seed*22.+time*2.7);
        p.xz+=vec2(${meadowWind.swayX},${meadowWind.swayZ})*p.y*p.y*wave;
        p.xz+=delta/max(.12,distanceToPlayer)*p.y*.24*(1.-smoothstep(.15,.55,distanceToPlayer));
        p.y+=dot(p.xz,slope);
        vec4 worldPosition=vec4(base+p,1.);
        meadowWorld=worldPosition.xyz;gl_Position=projectionMatrix*viewMatrix*worldPosition;
        vec3 transformedNormal=mat3(viewMatrix)*n;
        #include <shadowmap_vertex>
        depth=gl_Position.w;shadowUV=.5+base.xz/2200.;blade=clamp(position.y/.52,0.,1.);
        light=max(dot(n,sun),0.);
        backlight=pow(max(0.,dot(normalize(worldPosition.xyz-cameraPosition),sun)),3.)*(.45+.55*abs(dot(n,sun)));
        tex=uv;
        float palette=fract(seed*1.25);
        species=palette<.39?0.:palette<.65?1.:palette<.84?3.:2.;
        if(part>2.5 && fract(seed*37.+part*.37)<.21)species=mod(species+1.,4.);
        if(part>4.5){
          float kind=part-5.;
          if(kind<.5 && palette<.53)kind=1.;
          if(kind>1.5 && kind<2.5 && palette<.52)kind=1.;
          tex=(vec2(mod(kind,2.),1.-floor(kind/2.))+uv)*.5;
        }else if(part>1.5){tex=(vec2(mod(species,2.),1.-floor(species/2.))+uv)*.5;}
      }`,
    fragmentShader:`
      #include <common>
      #include <packing>
      #include <shadowmap_pars_fragment>
      uniform bool receiveShadow;
      #include <shadowmask_pars_fragment>
      ${valleyAir}
      uniform sampler2D flowerMap,plants,canopy;
      varying vec2 tex,shadowUV;varying vec3 meadowWorld;varying float id,species,seed,blade,light,backlight,depth;
      void main(){
        vec3 pigment;float alpha=1.;
        if(id>4.5){
          vec4 t=texture2D(plants,tex);pigment=t.rgb;
          alpha=smoothstep(.22,.50,t.a);
        }else if(id>1.5){
          vec4 t=texture2D(flowerMap,tex);pigment=t.rgb;
          alpha=smoothstep(.24,.47,t.a);
        }else{
          pigment=mix(vec3(.032,.068,.017),vec3(.143,.212,.048),seed);
          if(id<.5)pigment*=.79+.24*abs(tex.x-.48)*2.;
          if(id<-.5)pigment=mix(vec3(.037,.096,.028),vec3(.265,.32,.073),.22+.75*seed)*(.82+.34*tex.x);
          if(id< -1.5 && id> -2.5)pigment=vec3(.39,.30,.103)*(.76+.30*seed);
        }
        if(alpha<.012)discard;
        vec2 visibility=texture2D(canopy,shadowUV).rg;float overhead=visibility.r;
        float shadow=depth<32.?getShadowMask():1.;float key=shadow*mix(.27,1.,overhead)*mix(.34,1.,visibility.g);
        vec3 illumination=vec3(.30,.37,.45)+key*(vec3(1.32,.90,.48)*(.16+.86*light)+vec3(.54,.34,.15)*backlight);
        float rootAO=smoothstep(-.17,.73,blade);
        vec3 col=pigment*illumination*mix(.45,1.08,rootAO)*(.82+.35*seed);
        if(id< -2.5){
          vec3 bankLight=vec3(.47,.54,.56)+key*vec3(.65,.47,.25)*(.48+.42*light+.28*backlight);
          col=mix(vec3(.076,.103,.038),vec3(.22,.235,.087),.31+.52*seed+.15*blade)*bankLight;
        }
        if(id>1.5 && id<4.5)col*=vec3(1.30,1.01,1.17);
        gl_FragColor=vec4(valleyMist(col,meadowWorld,depth),alpha);
      }`
  });
  const depthMaterial=new THREE.ShaderMaterial({
    uniforms:material.uniforms,side:THREE.DoubleSide,
    vertexShader:material.vertexShader,
    fragmentShader:`
      #include <packing>
      uniform sampler2D plants;varying vec2 tex;
      void main(){
        if(texture2D(plants,tex).a<.45)discard;
        gl_FragColor=packDepthToRGBA(gl_FragCoord.z);
      }`
  });
  const fine=plantForm(true,randomStream(419)),middle=plantForm(false,randomStream(145)),grass=grassForm(randomStream(315)),bank=bankForm(randomStream(611));
  // Nested fields overlap. Sparse distant sprays remain over the flowering ground texture.
  const bands=[
    {form:grass,size:7,reach:3,density:8.7,range:19,salt:466},
    {form:fine,size:7,reach:3,density:12.0,range:20,salt:273},
    {form:middle,size:13,reach:4,density:4.1,range:50,salt:852},
    {form:middle,size:32,reach:5,density:.48,range:140,salt:920}
  ];
  for(const band of bands){band.tiles=new Map();band.x=Infinity;band.z=Infinity;}
  function paved(x,z){
    if(Math.abs(x-laneX(z))<1.6 && z< -60 && z> -490)return true;
    return buildings.some(o=>{
      const dx=x-o.x,dz=z-o.z;
      if(Math.abs(dx)+Math.abs(dz)>1.55*(o.halfX+o.halfZ))return false;
      const c=Math.cos(o.angle),s=Math.sin(o.angle);
      return Math.abs(c*dx-s*dz)<o.halfX+.30 && Math.abs(s*dx+c*dz)<o.halfZ+.30;
    });
  }
  function tile(b,gx,gz){
    const rng=randomStream(Math.imul(gx+5371,73856093)^Math.imul(gz+31911,19349663)^b.salt);
    const geom=new THREE.InstancedBufferGeometry();
    for(const [name,attr] of Object.entries(b.form.attrs))geom.setAttribute(name,attr.clone());
    geom.setIndex(b.form.index.clone());
    const roots=[],habit=[],slope=[],size=b.size,x0=gx*size,z0=gz*size;
    let lo=Infinity,hi=-Infinity;
    for(let i=0;i<Math.ceil(size*size*b.density);i++){
      const x=rng()*size,z=rng()*size,wx=x0+x,wz=z0+z;
      if(b.form===bank && paved(wx,wz))continue;
      const drift=noise(wx*.18+8,wz*.18+9),y=heightAt(wx,wz)-.016;
      const patch=noise(wx*.115+34,wz*.108+26),chance=rng();
      // Broad colonies split into small thickets with open grass between.
      const colony=THREE.MathUtils.smoothstep(.62*noise(wx*.097+17,wz*.073+8)+.38*drift,.32,.71);
      if(b.form===bank && chance>.10+.86*THREE.MathUtils.smoothstep(patch+.17*(drift-.5),.30,.66))continue;
      const grassOpening=THREE.MathUtils.smoothstep(noise(wx*.19+2.3,wz*.13+71),.39,.70);
      if(b.form!==bank && b.form!==grass && chance>(.12+.88*colony*colony)*(1.-.84*grassOpening))continue;
      const seed=.58*rng()+.42*patch;
      const tall=THREE.MathUtils.smoothstep(noise(wx*.174-5,wz*.14+33),.30,.70);
      const height=b.form===bank?.49+.52*patch+.40*rng():b.form===grass?.78+.38*grassOpening+.49*rng():(.50+.97*tall)*(.77+.49*rng());
      const h=height*(b.range>55 && b.form!==bank?1.07:1.);
      const h0=y+.016;
      slope.push((heightAt(wx+.36,wz)-h0)/.36,(heightAt(wx,wz+.36)-h0)/.36);
      roots.push(x,y,z);habit.push(h,rng()*TAU,seed,b.range);lo=Math.min(lo,y);hi=Math.max(hi,y);
    }
    geom.setAttribute('root',new THREE.InstancedBufferAttribute(new Float32Array(roots),3));
    geom.setAttribute('slope',new THREE.InstancedBufferAttribute(new Float32Array(slope),2));
    geom.setAttribute('habit',new THREE.InstancedBufferAttribute(new Float32Array(habit),4));
    geom.instanceCount=roots.length/3;
    if(!roots.length)lo=hi=0;
    geom.boundingSphere=new THREE.Sphere(vec(size*.5,(lo+hi+1)*.5,size*.5),Math.hypot(size*.5+.8,(hi-lo+2)*.5,size*.5+.8));
    const m=new THREE.Mesh(geom,material);m.name=b.form===bank?'Hillside grasses':b.form===grass?'Meadow grasses':b.form===fine?'Flowering stems':'Mixed meadow sprays';
    m.receiveShadow=true;
    if(b.range===50){m.castShadow=true;m.customDepthMaterial=depthMaterial;}
    m.position.set(x0,0,z0);group.add(m);return m;
  }
  const hillBand={form:bank,size:36,density:.30,range:820,salt:683};
  for(let j=-17;j<=0;j++)for(let i=-6;i<=6;i++){
    const x=(i+.5)*hillBand.size,z=(j+.5)*hillBand.size;
    const bankWidth=110+70*Math.exp(-((z-hill.z)**2)/11000);
    if(Math.abs(x-hill.x*.56)>bankWidth)continue;
    tile(hillBand,i,j);
  }
  return p=>{
    player.value.copy(p);
    for(const b of bands){
      const x=Math.floor(p.x/b.size),z=Math.floor(p.z/b.size);if(x===b.x && z===b.z)continue;
      b.x=x;b.z=z;
      for(const [key,m] of b.tiles){
        if(Math.abs(m.position.x/b.size-x)>b.reach || Math.abs(m.position.z/b.size-z)>b.reach){
          group.remove(m);m.geometry.dispose();b.tiles.delete(key);
        }
      }
      for(let j=z-b.reach;j<=z+b.reach;j++)for(let i=x-b.reach;i<=x+b.reach;i++){
        const key=i+','+j;if(!b.tiles.has(key))b.tiles.set(key,tile(b,i,j));
        const dx=(i-x)*b.size,dz=(j-z)*b.size;
        b.tiles.get(key).visible=Math.hypot(dx,dz)<b.range+1.5*b.size;
      }
    }
  };
}
