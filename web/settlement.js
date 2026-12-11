import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// All dimensions use the same metre scale as the knight. Batch the fixed
// masonry, roofs and window reveals so a whole elevation takes few draw calls.
export function makeSettlement(scene, hill, heightAt, obstacles, residence) {
  const batches = new Map();
  const surface = (color, roughness = .91) => new THREE.MeshStandardMaterial({ color, roughness, side: THREE.DoubleSide });
  const stone = surface(0xcbb49c), trim = surface(0xe4cdb0), base = surface(0x9a8572);
  const slate = surface(0x515161, .72), clay = surface(0x9e6551);
  const bronze = surface(0xa88755), lime = surface(0xe0c6a9);
  const textures = new THREE.TextureLoader();
  for(const [mat,name] of [[stone,'stone'],[slate,'slate'],[clay,'clay'],[lime,'plaster']]){
    mat.map=textures.load('./assets/'+name+'.webp');
    mat.map.colorSpace=THREE.SRGBColorSpace;mat.map.wrapS=mat.map.wrapT=THREE.RepeatWrapping;
    mat.map.anisotropy=4;
  }
  base.map=trim.map=stone.map;
  trim.color.set(0xddcfbd);
  slate.color.set(0xa6a7b3);clay.color.set(0xc9a88b);
  const timber=surface(0x624735),doorWood=surface(0x826348),glass=surface(0x3e4748,.38),reveal=surface(0x605448);
  for(const mat of [stone,base,trim,slate,lime,clay]){mat.bumpMap=mat.map;mat.bumpScale=mat===stone||mat===base?.046:.022;}
  let bearing=-.16;
  let ox = hill.x, oz = hill.z, oy = heightAt(ox, oz);

  function add(g, mat, x, y, z, turn = 0) {
    g.rotateY(turn);g.translate(x,y,z);
    // Flat normals survive batching and keep the roof facets legible at distance.
    const flat = g.index ? g.toNonIndexed() : g;
    if(mat.map){
      const ps=flat.attributes.position,ns=flat.attributes.normal,uv=[];
      for(let i=0;i<ps.count;i++){
        const sx=ps.getX(i),sy=ps.getY(i),sz=ps.getZ(i);
        const horizontal=Math.abs(ns.getX(i))>Math.abs(ns.getZ(i))?sz:sx;
        const span=mat===stone||mat===base?4.3:2.4;
        const top=Math.abs(ns.getY(i))>Math.max(Math.abs(ns.getX(i)),Math.abs(ns.getZ(i)));
        uv.push((top?sx:horizontal)/span,(top?sz:sy)/span);
      }
      flat.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    }else flat.deleteAttribute('uv');
    flat.rotateY(bearing);flat.translate(ox,oy,oz);
    if (!batches.has(mat)) batches.set(mat, []);
    batches.get(mat).push(flat);
    if (flat !== g) g.dispose();
  }
  function box(x, y, z, w, h, d, mat = stone, turn = 0) {
    add(new THREE.BoxGeometry(w, h, d), mat, x, y + h/2, z, turn);
  }
  function hipRoof(x,y,z,w,d,h,mat, ridge = .62) {
    const a=w/2, b=d/2, r=a*ridge;
    const corners=[[-a,0,b],[a,0,b],[a,0,-b],[-a,0,-b],[-r,h,0],[r,h,0]];
    const triangles=[0,1,5,0,5,4,1,2,5,2,3,4,2,4,5,3,0,4];
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(triangles.flatMap(i=>corners[i]),3));
    g.computeVertexNormals();add(g,mat,x,y,z);
  }
  function frontGable(x,y,z,w,d,h,roof,wall) {
    const a=w/2,b=d/2;
    const profile=new THREE.Shape();
    profile.moveTo(-a,0);profile.lineTo(a,0);profile.lineTo(0,h);profile.closePath();
    add(new THREE.ExtrudeGeometry(profile,{depth:d,bevelEnabled:false}),wall,x,y,z-b);
    for(const side of [-1,1]){
      const normal=new THREE.Vector3(side*h,a,0).normalize();
      const pitch=new THREE.BoxGeometry(Math.hypot(a,h)+.13,.12,d+.19);
      pitch.rotateZ(-side*Math.atan2(h,a));
      add(pitch,roof,x+side*a*.5+normal.x*.06,y+h*.5+.06,z+.035);
    }
  }
  function beam(a,b,w,d,mat){
    const from=new THREE.Vector3(...a),to=new THREE.Vector3(...b),dir=to.clone().sub(from);
    const g=new THREE.BoxGeometry(w,dir.length(),d);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize()));
    const c=from.lerp(to,.5);add(g,mat,c.x,c.y,c.z);
  }
  const settlement=new THREE.Group();settlement.name="Castle and villages";scene.add(settlement);
  const residenceScale=1.085;
  const castleFinishes={
    'Castle stone':stone.clone(),'Castle slate':slate.clone(),'Castle bank':surface(0x717051)
  };
  castleFinishes['Castle stone'].color.set(0xecdfc8);
  castleFinishes['Castle slate'].color.set(0x9295a3);
  residence.traverse(node=>{
    if(!node.isMesh || node.material.name==='Court shrubs')return;
    const finish=castleFinishes[node.material.name];
    finish.vertexColors=true;
    const geometry=node.geometry;
    geometry.translate(0,-3.15,0);geometry.scale(residenceScale,residenceScale,residenceScale);
    geometry.rotateY(bearing);geometry.translate(ox,oy,oz);
    const mesh=new THREE.Mesh(geometry,finish);
    mesh.castShadow=mesh.receiveShadow=true;mesh.name=node.material.name;settlement.add(mesh);
  });
  // The curtains and flank towers surrounding the keep are part of the imported model.
  const extentX=24*residenceScale,extentZ=10.4*residenceScale,offset=3.55*residenceScale;
  obstacles.push({x:ox+Math.cos(bearing)*offset,z:oz-Math.sin(bearing)*offset,halfX:extentX,halfZ:extentZ,angle:bearing});

  const villages=[[-86,-238,5],[126,-287,5],[-226,-460,6],[201,-163,4],[-118,134,3]];
  const plots=[];
  for(const [vx,vz,count] of villages){
    for(let i=0;i<count;i++){
      const anchorX=vx+(i%3)*13+4*Math.sin(i*2.7),anchorZ=vz+Math.floor(i/3)*14+5*Math.cos(i*1.4);
      let x=anchorX,z=anchorZ,best=Infinity;
      for(let j=0;j<90;j++){
        const a=j*2.39996,r=2.3*Math.sqrt(j),px=anchorX+r*Math.cos(a),pz=anchorZ+r*Math.sin(a);
        if(plots.some(o=>Math.hypot(o.x-px,o.z-pz)<9))continue;
        const gx=(heightAt(px+3,pz)-heightAt(px-3,pz))/6;
        const gz=(heightAt(px,pz+3)-heightAt(px,pz-3))/6;
        const score=Math.hypot(gx,gz)+r*.007;
        if(score<best){best=score;x=px;z=pz;}
      }
      plots.push({x,z});ox=x;oz=z;bearing=.19+.83*Math.sin(i*2.43+vx);
      const w=5.8+(i%3)*.65,d=4.8,h=3.45+(i%2)*.7;
      oy=heightAt(x+Math.sin(bearing)*d*.5,z+Math.cos(bearing)*d*.5)-.08;
      const c=Math.cos(bearing),s=Math.sin(bearing);
      let bottom=-.45;
      for(const vx of [-w*.52,w*.85])for(const vz of [-d*.52,d*.52])
        bottom=Math.min(bottom,heightAt(x+c*vx+s*vz,z-s*vx+c*vz)-oy-.28);
      box(0,bottom,0,w+.12,.20-bottom,d+.12,base);
      const roof=i%3===0?slate:clay, roofHeight=2.2+.34*(i%3);
      box(0,.15,0,w,h-.15,d,lime);
      box(0,h-.19,0,w+.22,.25,d+.22,timber);
      hipRoof(0,h,0,w+.95,d+.94,roofHeight,roof,i%3===2?.68:.96);
      box(0,h+roofHeight-.06,0,w*(i%3===2?.68:.96),.15,.22,roof);
      box(w*.27,h+.37,-.65,.66,2.9,.76,base);box(w*.27,h+3.16,-.65,.84,.21,.92,trim);
      const front=d/2;
      for(const face of [-1,1])for(const px of [-w*.30,w*.30]){
        const z=face*front;
        box(px,1.01,z+.02*face,1.08,1.26,.12,timber);
        box(px,1.12,z+.085*face,.87,1.02,.08,glass);
        box(px,1.12,z+.15*face,.07,1.03,.08,timber);
        box(px,1.65,z+.15*face,.88,.082,.08,timber);
        box(px,.94,z+.15*face,1.18,.12,.34,base);
        for(const side of [-1,1])box(px+side*.66,1.08,z+.09*face,.26,1.13,.12,doorWood);
      }
      for(const end of [-1,1]){
        const x=end*w/2;
        for(const pz of [-.95,.95]){
          box(x,1.03,pz,.14,1.22,.92,timber);
          box(x+end*.08,1.14,pz,.10,1,.71,glass);
          box(x+end*.14,1.64,pz,.08,.08,.74,timber);
          box(x+end*.12,.97,pz,.32,.11,1.06,base);
        }
      }
      box(0,.03,front+.04,1.19,2.13,.18,timber);box(0,.055,front+.15,.93,1.94,.09,doorWood);
      for(const dx of [-.30,-.10,.10,.30])box(dx,.08,front+.195,.014,1.88,.022,timber);
      for(const y of [.42,1.53])box(-.17,y,front+.21,.46,.057,.044,reveal);
      box(.29,.98,front+.23,.09,.13,.08,bronze);
      box(0,-.22,front+.45,1.66,.31,.89,base);
      if(i%2===0){
        for(const side of [-1,1]){
          box(side*.87,-.10,front+1.10,.14,2.28,.14,timber);
          beam([side*.87,1.65,front+1.1],[side*.48,2.13,front+1.1],.1,.13,timber);
        }
        hipRoof(0,2.12,front+.52,2.38,1.92,.76,roof,.6);
      }else{
        box(0,h*.68,0,w+.12,.16,d+.12,timber);
        for(const dx of [-.49,-.13,.13,.49])box(dx*w,.20,front+.075,.14,h-.24,.16,timber);
        for(const side of [-1,1])beam([side*w*.48,h-.14,front+.08],[side*w*.15,h*.69,front+.08],.12,.14,timber);
      }
      if(i%3!==2){
        const dx=-w*.24,dz=1.44,frontZ=dz+.68;
        box(dx,h+.26,dz,1.26,1.08,1.36,lime);
        frontGable(dx,h+1.34,dz,1.53,1.48,.78,roof,lime);
        box(dx,h+.53,frontZ+.025,.76,.77,.12,timber);
        box(dx,h+.60,frontZ+.10,.60,.63,.08,glass);
        box(dx,h+.60,frontZ+.145,.064,.63,.07,timber);
        box(dx,h+.48,frontZ+.14,.9,.09,.23,base);
      }
      if(i%2===0){
        box(w*.59,bottom,-.7,2.16,.19-bottom,2.86,base);
        box(w*.59,.15,-.7,2.1,h*.69-.15,2.8,lime);
        hipRoof(w*.59,h*.69,-.7,2.7,3.4,1.4,slate);
      }
      obstacles.push({x,z,halfX:w/2,halfZ:d/2,angle:bearing});
    }
  }
  for(const [mat,parts] of batches){
    const geometry=mergeGeometries(parts);
    const mesh=new THREE.Mesh(geometry,mat);
    mesh.castShadow=mesh.receiveShadow=true;
    mesh.name='Valley masonry';settlement.add(mesh);
    parts.forEach(g=>g.dispose());
  }
  return settlement;
}
