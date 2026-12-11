import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { makeSettlement } from './settlement.js';
import { makeMeadow } from './meadow-detail.js';
import { makeWoodland } from './woodland.js';
import { valleyAir } from './valley-air.js';

export const hill = {x: 48, z: -454};
export const sunDirection = new THREE.Vector3(.43,.156,-.89).normalize();
export const walkRadius = 790;
const clamp = THREE.MathUtils.clamp;
const smooth = (a,b,x) => THREE.MathUtils.smoothstep(x,a,b);
const tau = Math.PI*2;
const mix = THREE.MathUtils.lerp;

function hash(x,z){
  const n=Math.sin(x*127.1+z*311.7)*43758.5453;
  return n-Math.floor(n);
}
function noise(x,z){
  const ix=Math.floor(x),iz=Math.floor(z);
  const a=smooth(0,1,x-ix),b=smooth(0,1,z-iz);
  return mix(mix(hash(ix,iz),hash(ix+1,iz),a),mix(hash(ix,iz+1),hash(ix+1,iz+1),a),b);
}
function randomStream(seed){
  return () => {seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
}
const bell = x => Math.exp(-x*x);
// Terrain Tiles / Mapzen elevation samples from the Torridon massif (metres).
const elevationFile=await fetch(new URL('./assets/highland-relief.i16',import.meta.url));
if(!elevationFile.ok)throw new Error('Не удалось загрузить рельеф долины');
const elevation=new Int16Array(await elevationFile.arrayBuffer());
function outerHeight(x,z){
  const u=clamp(448+x/20.5,0,894.999),v=clamp(448+z/20.5,0,894.999);
  const i=Math.floor(u),j=Math.floor(v),offset=i+j*896;
  const a=mix(elevation[offset],elevation[offset+1],u-i);
  const b=mix(elevation[offset+896],elevation[offset+897],u-i);
  return mix(a,b,v-j);
}
function relief(x,z){
  const large=noise(x*.0024+17,z*.0028+5)-.5;
  const warp=2*noise(x*.007+9,z*.009)-1;
  let y=-41+large*51+14*warp+4*(noise(x*.026,z*.026)-.5);
  // Long spurs follow the valley obliquely. Their saddles open views of the
  // next ridge, and winding drainage cuts into their flanks.
  const brow=7-.23*x+11*Math.sin(x*.021);
  y+=113*bell((z-brow)/142)*bell((x+22)/242);
  const mid=-183-.38*x+22*Math.sin(x*.014);
  y+=(27+24*bell((x+107)/83))*bell((z-mid)/39)*(.50+.50*bell((x+80)/193));
  const castleRidge=hill.z+12+.22*(x-hill.x)+22*Math.sin((x-hill.x)*.016);
  y+=(56+18*bell((x-55)/112)+16*Math.cos((x-70)*.013))*bell((z-castleRidge)/92)*bell((x-18)/384);
  y+=17*bell((z-castleRidge-89-.19*x)/51)*bell((x-132)/161);
  y-=23*bell((z-hill.z-57)/48)*bell((x-hill.x)/137);
  y+=20*bell((z+193+.37*x)/55)*bell((x+94)/180);
  y+=34*bell((z+322+.39*x)/44)*bell((x+160)/131);
  const creek=67+42*Math.sin((z+240)*.013)+.11*(z+240);
  y-=18*bell((x-creek)/26)*bell((z+243)/131);
  const folds=.20+.80*smooth(38,134,Math.hypot(x,z));
  y+=folds*(8*Math.sin(.023*x+.028*z+1.6*warp)+5*Math.sin(.046*x-.021*z+.7*warp));
  y+=75*bell((z+643-.16*x+42*Math.sin(x*.008))/107)*(.64+.36*noise(x*.008,2));
  const dx=x-hill.x,dz=z-hill.z,dist=Math.hypot(x,z);
  const across=dx*Math.cos(-.16)-dz*Math.sin(-.16),front=dx*Math.sin(-.16)+dz*Math.cos(-.16);
  const apron=Math.hypot(Math.max(0,Math.abs(across)-35),Math.max(0,Math.abs(front)-14));
  // Shallow drainage channels between the spurs below the castle walls.
  const skirt=bell((front-70)/80);
  y+=skirt*(12*bell((across+.32*front+37)/22)-13*bell((across+.41*front-9)/15)
           +9*bell((across-.20*front-47)/25));
  const skirtSoil=2.7*bell((front-12)/7)*bell((across+2)/32);
  const terrace=52+skirtSoil-6.7*smooth(17,37,front);
  const basin=mix(terrace,y,smooth(0,60,apron));
  if(dist<560)return basin;
  // The foothills use a smaller section of the same measured valley, with
  // its own valleys and rocky spurs. Register the ground cover to each scale.
  const shank=bell((z+1120+.26*x-45*Math.sin(x*.006))/230)*bell(x/1240);
  const fold=noise(x*.0083+51,z*.0076-27);
  const channel=1-Math.abs(2*noise(x*.013+.45*warp,z*.0089+fold)-1);
  const midland=36+.179*outerHeight(x*3.65-540,z*3.65+1070)+shank*14
               +18*(fold-.5)-13*channel*channel*channel;
  const massif=outerHeight(x,z)*.76-61;
  const distant=mix(midland,massif,smooth(1150,2100,dist));
  return mix(basin,distant,smooth(560,930,dist));
}

// Sample the triangles used for rendering, including their diagonal. Footfalls,
// tree trunks and grass roots thus stay on the same surface on distant slopes.
const half=310,axis=[];
for(let i=-half;i<=half;i++)axis.push(i*1.65+.000266*i*i*i);
const n=axis.length, heights=new Float32Array(n*n);
for(let z=0;z<n;z++)for(let x=0;x<n;x++)heights[z*n+x]=relief(axis[x],axis[z]);
function cell(v){
  let a=0,b=n-1;
  while(b-a>1){const mid=(a+b)>>1;if(axis[mid]>v)b=mid;else a=mid;}
  return a;
}
export function heightAt(x,z){
  const i=cell(x),j=cell(z),k=j*n+i;
  const u=clamp((x-axis[i])/(axis[i+1]-axis[i]),0,1),v=clamp((z-axis[j])/(axis[j+1]-axis[j]),0,1);
  if(u+v<=1)return heights[k]+u*(heights[k+1]-heights[k])+v*(heights[k+n]-heights[k]);
  return heights[k+n+1]+(1-u)*(heights[k+n]-heights[k+n+1])+(1-v)*(heights[k+1]-heights[k+n+1]);
}
const laneX = z => -49+31*Math.sin((z+120)*.016)+.15*(z+145);
const coverScale=660;
function canopySampler(image){
  const c=document.createElement('canvas'),res=256;c.width=c.height=res;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,res,res);
  const bytes=ctx.getImageData(0,0,res,res).data;
  function mirrored(v){
    const t=THREE.MathUtils.euclideanModulo(v,2);
    return Math.min(res-1,Math.floor((t>1?2-t:t)*res));
  }
  return (x,z)=>{
    const i=4*(mirrored(.53+x/coverScale)+res*mirrored(.50+(z+340)/coverScale));
    const luminance=.32*bytes[i]+.59*bytes[i+1]+.09*bytes[i+2];
    return 1-smooth(53,101,luminance);
  };
}
function sunVisibility(x,y,z){
  let horizon=-2;
  for(const d of [9,20,43,82,150,275,480,780,1220,1850,2860,4100]){
    horizon=Math.max(horizon,(heightAt(x+sunDirection.x*d,z+sunDirection.z*d)-y-.30)/d);
  }
  return 1-smooth(sunDirection.y-.023,sunDirection.y+.025,horizon);
}
function makeTerrain(scene, texture, scans, farms, shadows, canopy, sky, flowers){
  const p=[],col=[],uv=[],tri=[],flowersInField=[],sunlight=[];
  const pasture=new THREE.Color(0x788d63), straw=new THREE.Color(0xbaaa73);
  const hedge=new THREE.Color(0x344c39),track=new THREE.Color(0xaa9370),c=new THREE.Color();
  // Trace the low sun past the next ridge. Interpolate visibility across the
  // shared grid so a mountain casts a continuous shadow onto its neighbour.
  const stride=3,coarse=Math.ceil((n-1)/stride)+1,light=new Float32Array(coarse*coarse);
  for(let j=0;j<coarse;j++)for(let i=0;i<coarse;i++){
    const ix=Math.min(i*stride,n-1),iz=Math.min(j*stride,n-1);
    light[j*coarse+i]=sunVisibility(axis[ix],heights[iz*n+ix],axis[iz]);
  }
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=axis[i],z=axis[j],y=heights[j*n+i],d=Math.hypot(x,z);
    const big=noise(x*.013+7,z*.015+7),fine=noise(x*.05,z*.052);
    c.copy(pasture).lerp(straw,.15+.59*big+.16*fine).lerp(hedge,(1-smooth(680,1000,d))*.32*canopy(x,z));
    c.lerp(track,(1-smooth(1.3,4,Math.abs(x-laneX(z))))*smooth(60,125,-z)*(1-smooth(480,600,d))*.88);
    const band=.62*noise(x*.097+17,z*.073+8)+.38*noise(x*.18+8,z*.18+9);
    flowersInField.push(smooth(.39,.73,band)*(1-.83*canopy(x,z)));
    const u=i/stride,v=j/stride,ix=Math.min(Math.floor(u),coarse-2),iz=Math.min(Math.floor(v),coarse-2),k=iz*coarse+ix;
    sunlight.push(mix(mix(light[k],light[k+1],u-ix),mix(light[k+coarse],light[k+coarse+1],u-ix),v-iz));
    p.push(x,y,z); col.push(c.r,c.g,c.b);uv.push(x*.56,z*.56);
    if(i<n-1 && j<n-1){const a=j*n+i;tri.push(a,a+n,a+1,a+1,a+n,a+n+1);}
  }
  const mat=new THREE.MeshStandardMaterial({map:texture,vertexColors:true,roughness:.96});
  mat.onBeforeCompile=sh=>{
    for(const [name,value] of Object.entries({...scans,canopy:shadows,farms,flowers,skyPlate:sky,sun:sunDirection}))sh.uniforms[name]={value};
    const vary='varying float bloomDrift,landSun;varying vec3 land,landNormal;\n';
    sh.vertexShader='attribute float bloomCover,horizonLight;'+vary+sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n landNormal=normal;land=position;bloomDrift=bloomCover;landSun=horizonLight;');
    sh.fragmentShader=vary+'uniform sampler2D canopy,farms,flowers,moorColour,moorNormal,cragColour,cragNormal,massif;\n'+skyShader+valleyAir+sh.fragmentShader;
    sh.fragmentShader=sh.fragmentShader.replace('#include <fog_fragment>','gl_FragColor.rgb=valleyMist(gl_FragColor.rgb,land,vViewPosition.z);\n gl_FragColor.rgb=mix(gl_FragColor.rgb,skyRadiance(normalize(land-cameraPosition)),smoothstep(7350.,8180.,max(abs(land.x),abs(land.z))));');
    sh.fragmentShader=sh.fragmentShader.replace('#include <map_fragment>',`
      vec2 xz=land.xz;
      vec3 up=normalize(landNormal);
      float reach=length(xz),dist=length(land-cameraPosition);
      vec2 bend=vec2(sin(xz.y*.025+xz.x*.013),sin(xz.x*.019-xz.y*.021));
      vec2 peatUV=xz*.14+.18*bend;
      vec2 rockUV=vec2(xz.x*.83+xz.y*.55,land.y*.86+xz.y*.52-xz.x*.34)*.043;
      vec3 low=texture2D(moorColour,peatUV).rgb;
      vec3 broad=texture2D(moorColour,xz*.014+.11*bend).rgb;
      float heath=dot(broad,vec3(.30,.58,.12));
      float escarpment=smoothstep(.12,.45,1.-up.y+heath*.26)*smoothstep(190.,710.,reach);
      float stone=max(escarpment,.72*smoothstep(220.,470.,land.y)*smoothstep(.055,.185,heath));
      vec3 rock=texture2D(cragColour,rockUV).rgb;
      float strata=dot(rock,vec3(.30,.57,.13));
      vec3 roughStone=(vec3(.085,.096,.11)+strata*vec3(.94,.92,.89))*(.78+1.65*texture2D(cragColour,rockUV*.19+.32).r);
      vec3 pasture=texture2D(farms,vec2(.53+xz.x/${coverScale}.,.50-(xz.y+340.)/${coverScale}.)).rgb;
      vec3 managed=mix(vec3(1.),vec3(.62)+pasture*1.95,.68*(1.-smoothstep(610.,1000.,reach)));
      vec3 fern=(.37+3.4*low)*vec3(.83,1.10,1.25)*(.67+2.35*heath)*managed;
      vec3 nearTurf=mix(texture2D(map,vMapUv).rgb,texture2D(flowers,xz*.326+bend*.10).rgb,.73);
      vec3 turf=mix(.14+3.1*nearTurf,fern,smoothstep(7.,54.,dist));
      turf+=bloomDrift*vec3(.082,.017,.041)*smoothstep(18.,65.,dist)*(1.-smoothstep(85.,190.,dist));
      diffuseColor.rgb=mix(diffuseColor.rgb*turf,roughStone,stone);
      // Georeferenced ten-metre land cover keeps scree, wet gullies and
      // exposed rock registered to the relief beyond the playable pasture.
      vec2 nativeUV=vec2(1.,-1.)/18368.;
      vec3 farCover=texture2D(massif,.5+xz*nativeUV).rgb;
      vec3 nearCover=texture2D(massif,.5+(xz*3.65+vec2(-540.,1070.))*nativeUV).rgb;
      vec3 cover=mix(nearCover,farCover,smoothstep(1150.,2100.,reach));
      float native=smoothstep(630.,945.,reach);
      float coverL=dot(cover,vec3(.27,.58,.15));
      vec3 upland=mix(vec3(.016,.022,.021),vec3(.55,.505,.465),clamp(pow(coverL,.78)*3.7,0.,1.));
      upland+=cover*vec3(.61,.63,.74);
      diffuseColor.rgb=mix(diffuseColor.rgb,upland*(.71+.53*heath+.56*texture2D(moorColour,xz*.040+bend*.16).r),native);
      vec3 detail=mix(texture2D(moorNormal,peatUV).xyz,texture2D(cragNormal,rockUV).xyz,stone)*2.-1.;
      vec3 tangent=normalize(vec3(1.,-up.x/max(up.y,.05),0.));
      vec3 across=normalize(cross(tangent,up));
      vec3 groundNormal=normalize(up*max(.40,detail.z)+.68*(tangent*detail.x+across*detail.y));
      float canopyShade=mix(texture2D(canopy,.5+xz/2200.).r,1.,smoothstep(930.,1090.,max(abs(xz.x),abs(xz.y))));
    `);
    sh.fragmentShader=sh.fragmentShader.replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n normal=normalize(mat3(viewMatrix)*normalize(mix(groundNormal,up,smoothstep(90.,330.,dist)*.92)));');
    sh.fragmentShader=sh.fragmentShader.replace('#include <lights_fragment_end>',`
      #include <lights_fragment_end>
      float sunlight=landSun*canopyShade;
      reflectedLight.directDiffuse*=sunlight;
      reflectedLight.directSpecular*=sunlight;
      // Even a backlit face sees a different portion of the open sky.
      float aspect=dot(up,normalize(vec3(-.72,.42,.55)));
      reflectedLight.indirectDiffuse*=mix(1.,.51+.50*aspect+.41*up.y,native);
      reflectedLight.indirectDiffuse*=mix(vec3(.35,.48,.59),vec3(1.),canopyShade);
    `);
  };
  const ground=new THREE.Group();ground.name='Valley ground';scene.add(ground);
  // Preserve the shared grid normals at tile boundaries; cull entire unobserved slopes.
  const source=new THREE.BufferGeometry();
  const positions=new THREE.Float32BufferAttribute(p,3);
  source.setAttribute('position',positions);source.setIndex(tri);source.computeVertexNormals();
  const normals=source.attributes.normal.array,tileSize=64;
  for(let j=0;j<n-1;j+=tileSize)for(let i=0;i<n-1;i+=tileSize){
    const width=Math.min(n-i,tileSize+1),height=Math.min(n-j,tileSize+1);
    const local=[],colors=[],texcoords=[],slopes=[],bloom=[],horizon=[],indices=[];
    for(let dz=0;dz<height;dz++)for(let dx=0;dx<width;dx++){
      const index=(j+dz)*n+i+dx,k=dz*width+dx;
      for(let d=0;d<3;d++){
        local.push(p[3*index+d]);colors.push(col[3*index+d]);slopes.push(normals[3*index+d]);
      }
      texcoords.push(uv[2*index],uv[2*index+1]);bloom.push(flowersInField[index]);horizon.push(sunlight[index]);
      if(dx+1<width && dz+1<height)indices.push(k,k+width,k+1,k+1,k+width,k+width+1);
    }
    const geometry=new THREE.BufferGeometry();
    for(const [name,data,size] of [['position',local,3],['normal',slopes,3],['color',colors,3],['uv',texcoords,2],['bloomCover',bloom,1],['horizonLight',horizon,1]])
      geometry.setAttribute(name,new THREE.Float32BufferAttribute(data,size));
    geometry.setIndex(indices);geometry.computeBoundingSphere();
    const tile=new THREE.Mesh(geometry,mat);tile.receiveShadow=true;ground.add(tile);
  }
  source.dispose();
}
const skyShader=`uniform sampler2D skyPlate;uniform vec3 sun;
  vec3 skyRadiance(vec3 ray){
        float yaw=atan(ray.x,-ray.z), elevation=asin(clamp(ray.y,-1.,1.));
        float u=fract(.627+(yaw-.45+.70*sin(yaw-.45))/6.2831853);
        float v=clamp(.454+(elevation-.027)/1.30,.423,.985);
        // Overlap the two photographic edges. Both sides of the wrap sample
        // the same interior column; explicit LOD also avoids a wrap derivative.
        float x=.12+.88*u;
        vec3 color=mix(textureLod(skyPlate,vec2(x,v),0.).rgb,
                       textureLod(skyPlate,vec2(x-.88,v),0.).rgb,smoothstep(.864,1.,u));
        color=mix(color,vec3(dot(color,vec3(.28,.56,.16))),.18);
        float angle=length(ray-sun);
        color=mix(color,vec3(.25,.235,.30),smoothstep(.61,1.45,elevation)*.85);
        color+=vec3(.62,.255,.065)*exp(-9.*angle)+vec3(1.,.51,.18)*.44*exp(-48.*angle);
        color+=vec3(3.2,2.4,1.52)*(1.-smoothstep(.007,.011,angle))+vec3(.6,.41,.19)*exp(-68.*angle);
    return color*1.53;
  }\n`;
function makeSky(scene,map){
  const mat=new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false, uniforms:{skyPlate:{value:map},sun:{value:sunDirection}},
    vertexShader:`varying vec3 dir;void main(){ dir=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}`,
    fragmentShader:skyShader+`varying vec3 dir;void main(){gl_FragColor=vec4(skyRadiance(normalize(dir)),1.);}`
  });
  const sky=new THREE.Mesh(new THREE.SphereGeometry(1600,72,48),mat);
  sky.name='Distant ridges and evening sky';sky.frustumCulled=false;sky.renderOrder=-5;scene.add(sky);
}

function placeGroves(obstacles,canopy){
  const rng=randomStream(94432),records=[],buildings=obstacles.slice(),occupied=new Map();
  function tree(x,z,h){
    if(Math.hypot(x,z)<13 || buildings.some(o=>Math.abs(x-o.x)<o.halfX+2 && Math.abs(z-o.z)<o.halfZ+2))return;
    const gx=Math.floor(x/5),gz=Math.floor(z/5);
    for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
      const other=occupied.get((gx+dx)+','+(gz+dz));
      if(other && Math.hypot(other[0]-x,other[1]-z)<3.15)return;
    }
    const key=gx+','+gz;if(occupied.has(key))return;
    occupied.set(key,[x,z]);
    const type=rng()<.24?1:0;
    records.push([x,heightAt(x,z)-.23,z,h*(type?.61:.82),h,rng(),type]);
    if(Math.hypot(x,z)<walkRadius+15)obstacles.push({x,z,r:.19+h*.019});
  }
  function copse(x,z,rx,rz,count,base){
    for(let i=0;i<count;i++){
      const a=rng()*tau,d=Math.sqrt(rng()),ox=Math.cos(a)*rx*d;
      tree(x+ox,z+Math.sin(a)*rz*d+.26*ox,base*(.55+.67*rng()));
    }
  }
  for(let i=0;i<23500;i++){
    const x=(rng()-.5)*2080,z=(rng()-.5)*2100,clear=smooth(62,110,Math.hypot(x,z));
    const density=canopy(x,z)*(.29+.78*noise(x*.012+14,z*.012))*clear;
    if(rng()<density*.65 && Math.abs(x-laneX(z))>5)tree(x,z,6+rng()*8.5);
  }
  // Mixed woods collect in gullies and on the lee side of the castle ridge.
  for(const [x,z,rx,rz,k,h] of [
    [-63,-84,47,19,88,10],[85,-96,37,29,89,12],[-172,-176,63,29,143,12],
    [110,-206,62,20,147,10],[-87,-273,78,19,119,10],[120,-370,69,32,120,10],
    [-111,-400,92,32,130,13],[-25,-415,43,17,50,10],[84,-426,30,17,51,9],
    [-69,61,44,31,77,11],[95,47,35,24,46,9],[-250,138,80,40,130,11],
    [-83,-207,40,13,49,7],[-16,-222,22,10,19,6],[66,-251,26,13,29,7],
    [-76,-343,28,12,35,7],[32,-355,46,15,51,7],[123,-323,32,14,46,8],
    [-145,-96,53,22,75,10],[188,-335,54,23,70,11],[-34,-25,11,8,7,9],[36,-22,13,6,9,8],[21,37,8,11,8,9]
  ])copse(x,z,rx,rz,k,h);
  for(const o of buildings.filter(o=>o.halfX<10))copse(o.x+8,o.z-7,11,8,6,5.6);
  // Connected woodland on the lower slopes breaks into individual trees
  // at the exposed crests. The open meadows and the gate remain visible.
  for(const [x,z,rx,rz,k,h] of [
    [-104,-477,88,37,240,12],[138,-501,79,42,235,12],[-233,-548,98,55,225,13],
    [209,-710,158,78,410,13],[-200,-837,151,72,360,13],[-370,-991,160,79,435,14],
    [300,-1060,145,79,340,14],[-140,-620,94,34,170,10],[89,-690,68,31,115,9]
  ])copse(x,z,rx,rz,k,h);
  // Trees rooted on the modelled courtyard floor and on the two outside banks.
  const orchard=randomStream(55823),courtFloor=heightAt(hill.x,hill.z)+4.40;
  for(const [cx,cz,rx,rz,count,base,inside] of [
    [-30,-5,9,5,16,6,0],[32,-4,5,4,9,5,0],[-13,-18,11,4,11,7,0],
    [16,-19,10,5,9,6,0],[8,5,5,1.7,7,3.8,1],[-12,14,9,1.5,12,2.4,0],[24,12,4,2,7,3.0,0]
  ])for(let i=0;i<count;i++){
    const r=Math.sqrt(orchard()),a=orchard()*tau;
    const dx=1.085*(cx+rx*r*Math.cos(a)),dz=1.085*(cz+rz*r*Math.sin(a));
    const x=hill.x+.98723*dx-.15932*dz,z=hill.z+.15932*dx+.98723*dz;
    const h=base*(.63+.66*orchard());
    records.push([x,inside?courtFloor:heightAt(x,z)-.1,z,h*.83,h,orchard(),0]);
    if(!inside)obstacles.push({x,z,r:.15+h*.018});
  }
  return records;
}

function canopyShadows(trees,buildings) {
  const size=2048,span=2200,c=document.createElement('canvas');c.width=c.height=size;
  const ctx=c.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,size,size);
  // Project broad, soft tree and building shadows onto the same world-space
  // terrain UVs. Their scale stays constant when the player crosses a tile.
  const scale=size/span, angle=Math.atan2(-sunDirection.z,-sunDirection.x);
  function shadow(x,z,len,w,alpha){
    ctx.save();ctx.translate(size*.5+x*scale,size*.5+z*scale);ctx.rotate(angle);
    ctx.scale(len*scale,w*scale);
    const grad=ctx.createRadialGradient(0,0,0,0,0,1);
    grad.addColorStop(0,'rgba(0,0,0,'+alpha+')');grad.addColorStop(.64,'rgba(0,0,0,'+(alpha*.8)+')');
    grad.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=grad;ctx.fillRect(-1,-1,2,2);
    ctx.restore();
  }
  for(const [x,y,z,w,h] of trees){
    let last=0,ray=0;
    for(const upper of [2,5,10,17,26,38,53,73,98]){
      ray=upper;
      if(heightAt(x-sunDirection.x*ray,z-sunDirection.z*ray)>=y+.63*h-sunDirection.y*ray){
        for(let i=0;i<4;i++){
          const mid=(last+ray)*.5;
          if(heightAt(x-sunDirection.x*mid,z-sunDirection.z*mid)>=y+.63*h-sunDirection.y*mid)ray=mid;
          else last=mid;
        }
        break;
      }
      last=upper;
    }
    shadow(x,z,Math.max(1,w*.50),Math.max(1,w*.43),.57);
    shadow(x-sunDirection.x*ray,z-sunDirection.z*ray,Math.min(22,w*.47+ray*.30),w*.54,.76);
  }
  for(const o of buildings)shadow(o.x-sunDirection.x*o.halfX,o.z-sunDirection.z*o.halfX,o.halfX*2.15,o.halfZ*1.12,.55);
  // Red stores crown shadows. Green stores direct visibility of the sunset
  // over the land, also sampled by leaves, grass and distant masonry.
  const fine=ctx.getImageData(0,0,size,size),coarse=256,sunlight=new Uint8Array(coarse*coarse);
  for(let j=0;j<coarse;j++)for(let i=0;i<coarse;i++){
    const x=((i+.5)/coarse-.5)*span,z=((j+.5)/coarse-.5)*span;
    sunlight[j*coarse+i]=Math.round(255*sunVisibility(x,heightAt(x,z)+3,z));
  }
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    fine.data[(j*size+i)*4+1]=sunlight[(j>>3)*coarse+(i>>3)];
  }
  ctx.putImageData(fine,0,0);
  const texture=new THREE.CanvasTexture(c);texture.flipY=false;return texture;
}
function makeOutcrops(scene,obstacles,rng,model){
  const shapes=model.children.map(o=>{
    const g=o.geometry.clone();g.computeBoundingBox();
    const size=g.boundingBox.getSize(new THREE.Vector3()),c=g.boundingBox.getCenter(new THREE.Vector3());
    // Each scan keeps its natural aspect and its own fractured outline.
    g.translate(-c.x,-g.boundingBox.min.y,-c.z);
    const unit=1/Math.max(size.x,size.z);g.scale(unit,unit,unit);
    return {geometry:g,material:o.material,width:size.x*unit,depth:size.z*unit,height:size.y*unit,placements:[]};
  });
  const matrix=new THREE.Object3D();
  function cluster(x,z,size,n){
    const direction=rng()*tau;
    for(let i=0;i<n;i++){
      const along=(rng()-.5)*size*4,across=(rng()-.5)*size*2;
      const px=x+Math.cos(direction)*along-Math.sin(direction)*across,pz=z+Math.sin(direction)*along+Math.cos(direction)*across;
      if(Math.hypot(px,pz)<2.8)continue;
      const shape=shapes[Math.floor(rng()*shapes.length)],width=size*(.64+rng()*1.14);
      const yaw=direction+rng()*tau,h=shape.height*width;
      const gx=(heightAt(px+.4,pz)-heightAt(px-.4,pz))/.8,gz=(heightAt(px,pz+.4)-heightAt(px,pz-.4))/.8;
      matrix.position.set(px,heightAt(px,pz)-h*(.15+.16*rng()),pz);
      matrix.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(-gx,1,-gz).normalize());
      matrix.rotateY(yaw);matrix.scale.setScalar(width);matrix.updateMatrix();
      shape.placements.push(matrix.matrix.clone());
      if(h>.35 && Math.hypot(px,pz)<walkRadius)obstacles.push({x:px,z:pz,halfX:width*shape.width*.38,halfZ:width*shape.depth*.38,angle:yaw});
    }
  }
  for(const entry of [[-4,-3,.65,4],[5,-8,.6,3],[-13,-16,1.3,7],[20,-37,1.5,8],[-44,29,1,7],[-62,-247,2.3,14],[9,-350,2.1,13],[78,-340,2.6,14],[-118,-412,2.7,16],[123,-436,1.7,12]])cluster(...entry);
  for(const s of shapes){
    const m=new THREE.InstancedMesh(s.geometry,s.material,s.placements.length);
    s.placements.forEach((v,i)=>m.setMatrixAt(i,v));m.castShadow=m.receiveShadow=true;m.name='Weathered outcrops';scene.add(m);
  }
}

function makePollen(scene, time){
  const count=140,root=[],phase=[],rng=randomStream(993);
  for(let i=0;i<count;i++){root.push((rng()-.5)*18,rng()*2.9,(rng()-.5)*18);phase.push(rng()*tau);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(root,3));
  g.setAttribute('phase',new THREE.Float32BufferAttribute(phase,1));
  const centre={value:new THREE.Vector3()};
  const m=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{time,centre},
    vertexShader:`uniform float time;uniform vec3 centre;attribute float phase;varying float strength;void main(){
      vec3 p=position;p.xz+=.37*vec2(sin(time*.25+phase),cos(time*.22+phase));
      p.xz=centre.xz+mod(p.xz-centre.xz+9.,18.)-9.;p.y+=centre.y+sin(time*.35+phase)*.15;
      vec4 mv=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
      gl_PointSize=clamp(7./max(1.,-mv.z),1.,2.8);
      strength=(.25+.75*pow(max(0.,sin(time*.48+phase)),3.))*(1.-smoothstep(4.,8.,length(p.xz-centre.xz)));
    }`,
    fragmentShader:`varying float strength;void main(){float a=1.-smoothstep(.02,.5,length(gl_PointCoord-.5));gl_FragColor=vec4(vec3(1.,.72,.35)*1.6,strength*a);}`});
  const obj=new THREE.Points(g,m);obj.frustumCulled=false;scene.add(obj);return centre;
}
// A step only needs trunks and walls in the same part of the valley.
function collisionGrid(obstacles) {
  const size = 32, padding = .34, cells = new Map();
  const cell = coordinate => Math.floor(coordinate / size);
  for (const obstacle of obstacles) {
    const {x, z, r, halfX, halfZ, angle} = obstacle;
    const extent = (r ?? Math.hypot(halfX, halfZ)) + padding;
    if (angle !== undefined) {
      obstacle.cos = Math.cos(angle);
      obstacle.sin = Math.sin(angle);
    }
    for (let j = cell(z - extent); j <= cell(z + extent); j++) {
      for (let i = cell(x - extent); i <= cell(x + extent); i++) {
        const key = i + ',' + j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(obstacle);
      }
    }
  }
  return p => {
    const nearby = cells.get(cell(p.x) + ',' + cell(p.z));
    if (!nearby) return;
    for (const o of nearby) {
      const dx = p.x - o.x, dz = p.z - o.z;
      if (o.r !== undefined) {
        const d = Math.hypot(dx, dz), limit = o.r + padding;
        if (d >= limit) continue;
        p.x = o.x + (d ? dx / d : 1) * limit;
        p.z = o.z + (d ? dz / d : 0) * limit;
        continue;
      }
      const x = o.cos * dx - o.sin * dz, z = o.sin * dx + o.cos * dz;
      const roomX = o.halfX + padding - Math.abs(x), roomZ = o.halfZ + padding - Math.abs(z);
      if (roomX <= 0 || roomZ <= 0) continue;
      if (roomX < roomZ) {
        const correction = (Math.sign(x) || 1) * roomX;
        p.x += o.cos * correction;
        p.z -= o.sin * correction;
      } else {
        const correction = (Math.sign(z) || 1) * roomZ;
        p.x += o.sin * correction;
        p.z += o.cos * correction;
      }
    }
  };
}
export async function createLandscape(scene,renderer,camera){
  const loader=new THREE.TextureLoader();
  function texture(name,repeat=false,colour=true){
    const t=loader.load('./assets/'+name+'.webp');if(colour)t.colorSpace=THREE.SRGBColorSpace;
    if(repeat)t.wrapS=t.wrapT=THREE.RepeatWrapping;
    t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());return t;
  }
  scene.fog=new THREE.FogExp2(new THREE.Color(0xc49b8d),.00112);
  const sky=texture('dusk');sky.wrapS=THREE.RepeatWrapping;makeSky(scene,sky);
  const sun=new THREE.DirectionalLight(new THREE.Color(1,.74,.46),3.12);
  sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
  const s=sun.shadow.camera;s.left=s.bottom=-17;s.right=s.top=17;s.near=1;s.far=118;
  sun.shadow.bias=-.0002;sun.shadow.normalBias=.023;scene.add(sun,sun.target);
  scene.add(new THREE.HemisphereLight(new THREE.Color(.81,.87,1),new THREE.Color(.27,.26,.18),1.02));
  const obstacles=[];
  const models=new GLTFLoader();
  const [farms,rocks,treesModel,residence,crown,lightData]=await Promise.all([loader.loadAsync('./assets/farmland.webp'),
    models.loadAsync('./assets/moss-stones.glb'),models.loadAsync('./assets/valley-tree.glb'),
    models.loadAsync('./assets/hill-castle.glb'),models.loadAsync('./assets/canopy-slices.glb'),
    fetch('./assets/crown-light.rgba').then(r=>{if(!r.ok)throw Error('Не загрузилось освещение деревьев');return r.arrayBuffer();})]);
  const crownLight=new THREE.Data3DTexture(new Uint8Array(lightData),48,48,48);
  crownLight.format=THREE.RGBAFormat;crownLight.minFilter=crownLight.magFilter=THREE.LinearFilter;crownLight.needsUpdate=true;
  const buildingsGroup=makeSettlement(scene,hill,heightAt,obstacles,residence.scene);
  farms.colorSpace=THREE.SRGBColorSpace;farms.wrapS=farms.wrapT=THREE.MirroredRepeatWrapping;
  farms.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const canopy=canopySampler(farms.image);
  const buildings=obstacles.slice();
  const trees=placeGroves(obstacles,canopy);
  makeOutcrops(scene,obstacles,randomStream(73123),rocks.scene);
  const time={value:0};
  const shadows=canopyShadows(trees,buildings);
  for(const mesh of buildingsGroup.children){
    mesh.material.onBeforeCompile=sh=>{
      sh.uniforms.lightMap={value:shadows};
      sh.vertexShader='varying vec3 site;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nsite=position;');
      sh.fragmentShader='varying vec3 site;uniform sampler2D lightMap;\n'+valleyAir+sh.fragmentShader;
      sh.fragmentShader=sh.fragmentShader.replace('#include <opaque_fragment>',
        'outgoingLight*=mix(vec3(.48,.57,.67),vec3(1.),texture2D(lightMap,.5+site.xz/2200.).g);\n#include <opaque_fragment>');
      sh.fragmentShader=sh.fragmentShader.replace('#include <fog_fragment>','gl_FragColor.rgb=valleyMist(gl_FragColor.rgb,site,vViewPosition.z);');
    };
  }
  const updateTrees=makeWoodland(scene,trees,treesModel.scene,time,shadows,crown.scene,crownLight,sunDirection);
  makeTerrain(scene,texture('sward',true),{massif:texture('highland-colour'),moorColour:texture('moor-colour',true),moorNormal:texture('moor-normal',true,false),cragColour:texture('crag-colour',true),cragNormal:texture('crag-normal',true,false)},farms,shadows,canopy,sky,texture('flower-sward',true));
  const updateMeadow=makeMeadow(scene,heightAt,noise,randomStream,texture('blossoms'),texture('wildflowers'),time,sunDirection,shadows,buildings,hill,laneX);
  const pollen=makePollen(scene,time);
  return {
    collide:collisionGrid(obstacles),
    update(position,t){
      time.value=t;updateMeadow(position);updateTrees(position,camera);
      sun.position.copy(position).addScaledVector(sunDirection,54);sun.target.position.copy(position);pollen.value.copy(position);
    }
  };
}
