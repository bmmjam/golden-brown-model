import * as THREE from 'three';
import { meadowWind } from './meadow-detail.js';

const windLength = Math.hypot(meadowWind.swayX, meadowWind.swayZ);
const windX = meadowWind.swayX / windLength, windZ = meadowWind.swayZ / windLength;
const columns = 8, rows = 14;
const width = .72, shoulder = 1.43, length = 1.18;
const smooth = THREE.MathUtils.smoothstep, clamp = THREE.MathUtils.clamp;

// A repeat of interlaced warp and weft. Mipmaps filter the threads into the
// cloth's grazing sheen as the camera moves away from its surface.
function weave() {
  const size = 64, period = 16, data = new Uint8Array(size * size * 4);
  function height(x, y) {
    const sx = Math.cos(2 * Math.PI * x / period), sy = Math.cos(2 * Math.PI * y / period);
    const over = Math.cos(Math.PI * x / period) * Math.cos(Math.PI * y / period);
    return .5 * (sx + sy) + .36 * over * (sx - sy);
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = .33 * (height(x-1,y) - height(x+1,y)), ny = .33 * (height(x,y-1) - height(x,y+1));
    const k = 1 / Math.hypot(nx,ny,1), i = 4 * (y*size+x);
    data[i] = 128+127*nx*k; data[i+1] = 128+127*ny*k; data[i+2] = 128+127*k; data[i+3] = 255;
  }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter; map.magFilter = THREE.LinearFilter;
  map.channel = 1; map.needsUpdate = true;
  return map;
}

// Fit a short chain of overlapping volumes to each piece of leg armour.
// Centres follow the posed metal, including the ankle tilt applied on a slope.
function armourContacts(mesh, model) {
  const local=new THREE.Matrix4().copy(model.matrixWorld).invert();
  const toModel=new THREE.Matrix4().multiplyMatrices(local,mesh.matrixWorld);
  const a=mesh.geometry.attributes, sections=new Map(), sample=new THREE.Vector3();
  for(let i=0;i<a.position.count;i++){
    const bone=mesh.skeleton.bones[a.skinIndex.getX(i)];
    if(!/^(Left|Right)(UpLeg|Leg|Foot|Poleyn)$/.test(bone.name))continue;
    mesh.getVertexPosition(i,sample).applyMatrix4(toModel);
    const key=bone.name+Math.floor(sample.y/.065);
    if(!sections.has(key))sections.set(key,{bone,points:[],bounds:new THREE.Box3()});
    const section=sections.get(key);
    section.bounds.expandByPoint(sample);section.points.push(sample.clone());
  }
  const spheres=[];
  for(const {bone,points,bounds} of sections.values()){
    const centre=bounds.getCenter(new THREE.Vector3());
    let radius=0;
    for(const point of points)radius=Math.max(radius,point.distanceTo(centre));
    const socket=bone.worldToLocal(centre.clone().applyMatrix4(model.matrixWorld));
    spheres.push({bone,socket,centre,radius:radius+.012});
  }
  const bands=Array.from({length:20},()=>[]);
  return invModel=>{
    for(const band of bands)band.length=0;
    for(const sphere of spheres){
      const {centre,socket,bone,radius}=sphere;
      centre.copy(socket).applyMatrix4(bone.matrixWorld).applyMatrix4(invModel);
      const lo=Math.max(0,Math.floor((centre.y-radius)/.065));
      const hi=Math.min(bands.length-1,Math.floor((centre.y+radius)/.065));
      for(let j=lo;j<=hi;j++)bands[j].push(sphere);
    }
    return bands;
  };
}

export function makeMantle(source, model, armour) {
  const { position, normal, skinIndex, skinWeight } = source.geometry.attributes;
  const count = position.count, sk = source.skeleton;
  const material = source.material;
  material.normalMap = weave(); material.normalScale.set(.88,.88);
  material.sheen = .59; material.sheenRoughness = .71;
  material.sheenColor.setRGB(.42,.31,.34);
  material.specularIntensity = .23; material.roughness = .69;
  // Lift the darkest baked dye values so folds retain colour in the valley's backlight.
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      float dye = dot(diffuseColor.rgb, vec3(.2126,.7152,.0722));
      diffuseColor.rgb *= mix(1.48,1.,smoothstep(.008,.13,dye));
      diffuseColor.rgb += vec3(.033,.023,.029);`);
  };
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(source.geometry.index); geometry.setAttribute('uv', source.geometry.attributes.uv);
  const pts = new Float32Array(count*3), ns = new Float32Array(count*3), grain = new Float32Array(count*2);
  geometry.setAttribute('position', new THREE.BufferAttribute(pts,3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal', new THREE.BufferAttribute(ns,3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv1', new THREE.BufferAttribute(grain,2));
  const fabric = new THREE.Mesh(geometry,material);
  fabric.name = 'Silk mantle'; fabric.frustumCulled = false; fabric.castShadow = fabric.receiveShadow = true;
  model.add(fabric); source.visible = false;

  // Work in the model's metre coordinate system after skinning. The collar
  // follows exactly the same joints as the original garment and armour.
  const indices = new Uint16Array(count*4), weights = new Float32Array(count*4);
  const rest = new Float32Array(count*3), normals = new Float32Array(count*3);
  const free = new Float32Array(count), cell = new Uint16Array(count), blend = new Float32Array(count*4);
  const pleats=new Float32Array(count*3);
  const joints = new Map(), palette = [];
  for (let i=0; i<count; i++) {
    const x=position.getX(i), y=position.getY(i), z=position.getZ(i);
    rest.set([x,y,z],i*3); normals.set([normal.getX(i),normal.getY(i),normal.getZ(i)],i*3);
    const u=clamp(x/width+.5,0,.99999)*(columns-1), v=clamp((shoulder-y)/length,0,.99999)*(rows-1);
    const col=Math.floor(u), row=Math.floor(v), a=u-col, b=v-row;
    cell[i]=row*columns+col; blend.set([(1-a)*(1-b),a*(1-b),(1-a)*b,a*b],i*4);
    grain.set([(x+.34*z*Math.tanh(x*7))/.0036,y/.0036],i*2);
    // Broad hanging folds give the dense cloth depth at playing distance.
    // Store their slopes as well as their displacement for continuous shading.
    const drop=clamp((shoulder-y)/length,0,1), fall=drop*(2-drop);
    const angle=26*x+.56*Math.sin(2.4*y)+.26*Math.sin(8*x-1.6*y);
    const relief=.011*Math.sin(angle);
    pleats.set([fall*relief,fall*.011*Math.cos(angle)*(26+2.08*Math.cos(8*x-1.6*y)),
      fall*.011*Math.cos(angle)*(1.344*Math.cos(2.4*y)-.416*Math.cos(8*x-1.6*y))
      -2*(1-drop)*relief/length],i*3);
    let loose=0;
    for(let k=0;k<4;k++){
      const weight=skinWeight.getComponent(i,k);if(!weight)continue;
      const j=skinIndex.getComponent(i,k);
      if(!joints.has(j)){ joints.set(j,palette.length); palette.push(new THREE.Matrix4()); }
      indices[i*4+k]=joints.get(j);weights[i*4+k]=weight;
      if(sk.bones[j].name.endsWith('Cape'))loose+=weight;
    }
    free[i]=smooth(loose,0,.8);
  }
  const lattice = Array.from({length:rows*columns},()=>({
    p:new THREE.Vector3(),v:new THREE.Vector3(),drive:new THREE.Vector3(),
    dx:new THREE.Vector3(),dy:new THREE.Vector3(),travelX:0,travelZ:0,
  }));
  const base = new THREE.Matrix4(), worldToModel = new THREE.Matrix4(), temp = new THREE.Vector3();
  const updateContacts=armourContacts(armour,model);
  // Use the standing drape as the reference for the two animated cape joints.
  // Some movement from the walk clip is useful where the legs press the cloth.
  const hang=new Map();
  for(const joint of joints.keys()){
    const bone=sk.bones[joint];
    if(bone.name.endsWith('Cape'))hang.set(joint,bone.quaternion.clone());
  }
  const capePose=new THREE.Matrix4(), capeRotation=new THREE.Quaternion();
  let lastX,lastZ,lastYaw;
  const strideX=width/(columns-1), strideY=length/(rows-1);
  function advance(dt,t,player) {
    if(dt<=0)return;
    const yaw=player.yaw,cs=Math.cos(yaw),sn=Math.sin(yaw);
    const dx=player.pos.x-(lastX??player.pos.x),dz=player.pos.z-(lastZ??player.pos.z);
    const angle=yaw-(lastYaw??yaw),dyaw=Math.atan2(Math.sin(angle),Math.cos(angle));
    lastX=player.pos.x;lastZ=player.pos.z;lastYaw=yaw;
    // The hem carries momentum through a turn. Transport particle velocities
    // in the knight's rotating frame, using the displacement after collisions.
    const warp=Math.hypot(dx,dz)>.28+3*dt || Math.abs(dyaw)>1.3;
    if(warp)for(const node of lattice){node.p.set(0,0,0);node.v.set(0,0,0);}
    const invTime=warp?0:1/dt;
    const bodyX=(dx*cs-dz*sn)*invTime/model.scale.x,bodyZ=(dx*sn+dz*cs)*invTime/model.scale.z;
    const spin=dyaw*invTime;
    const phase=player.pos.x*meadowWind.waveX+player.pos.z*meadowWind.waveZ+t*meadowWind.frequency;
    const crosswind=windX*cs-windZ*sn,headwind=windX*sn+windZ*cs;
    for(let row=1;row<rows;row++)for(let col=0;col<columns;col++){
      const h=row/(rows-1),u=col/(columns-1)-.5;
      const gust=Math.sin(phase-1.6*h+.6*u),fold=Math.sin(.82*t-2.9*h+4.4*u);
      lattice[row*columns+col].drive.set(
        h*h*(crosswind*(.004+.013*gust)+.004*fold),0,
        -h*h*(.027+.008*fold-.006*headwind*gust)
      );
    }
    const steps=Math.max(1,Math.ceil(dt*120)),step=dt/steps;
    const turnCos=Math.cos(spin*step),turnSin=Math.sin(spin*step);
    for(let j=0;j<steps;j++){
      for(let row=1;row<rows;row++){
        const h=row/(rows-1),mobility=h*h*(.89-.24*h),restZ=-.10-.09*h;
        for(let col=0;col<columns;col++){
          const i=row*columns+col,node=lattice[i],p=node.p,v=node.v;
          const above=lattice[i-columns].p,below=lattice[row===rows-1?i:i+columns].p;
          const left=lattice[col===0?i:i-1].p,right=lattice[col===columns-1?i:i+1].p;
          const restX=width*(col/(columns-1)-.5);
          const carryX=mobility*(bodyX+spin*restZ)+spin*p.z;
          const carryZ=mobility*(bodyZ-spin*restX)-spin*p.x;
          const vx=turnCos*v.x-turnSin*v.z,vz=turnSin*v.x+turnCos*v.z;
          const bendX=125*(above.x+below.x-2*p.x)+68*(left.x+right.x-2*p.x);
          const bendZ=125*(above.z+below.z-2*p.z)+68*(left.z+right.z-2*p.z);
          // Gravity restores the hanging shape. Damping against the moving
          // garment lets the hem catch up without continually sailing behind.
          const stiffness=46-19*h,damping=9.4-2.7*h;
          v.x=vx+step*(stiffness*(node.drive.x-p.x)+bendX-damping*(vx-.84*carryX));
          v.z=vz+step*(stiffness*(node.drive.z-p.z)+bendZ-damping*(vz-.84*carryZ));
          node.travelX=v.x-carryX;node.travelZ=v.z-carryZ;
        }
      }
      for(let row=1;row<rows;row++){
        const h=row/(rows-1);
        for(let col=0;col<columns;col++){
          const node=lattice[row*columns+col],p=node.p;
          const x=p.x+node.travelX*step,z=p.z+node.travelZ*step;
          // The lined panel can bend sideways, but cannot pull a strip farther
          // from its hanging shape than the slack available below the clasp.
          p.x=clamp(x,-.145*h,.145*h);p.z=clamp(z,-.123*h,.013*h);
          if(p.x!==x)node.v.x-=node.travelX;
          if(p.z!==z)node.v.z-=node.travelZ;
        }
      }
    }
    for(let row=1;row<rows;row++)for(let col=0;col<columns;col++){
      const i=row*columns+col,p=lattice[i].p,above=lattice[i-columns].p;
      // Preserve the hanging length of each strip as the wind raises its hem.
      const bend=(p.x-above.x)**2+(p.z-above.z)**2;
      p.y=above.y+strideY-Math.sqrt(Math.max(.12*strideY*strideY,strideY*strideY-bend));
    }
    for(let row=0;row<rows;row++)for(let col=0;col<columns;col++){
      const i=row*columns+col,node=lattice[i];
      const l=Math.max(0,col-1),r=Math.min(columns-1,col+1),top=Math.max(0,row-1),bottom=Math.min(rows-1,row+1);
      node.dx.subVectors(lattice[row*columns+r].p,lattice[row*columns+l].p).multiplyScalar(1/((r-l)*strideX));
      node.dy.subVectors(lattice[top*columns+col].p,lattice[bottom*columns+col].p).multiplyScalar(1/((bottom-top)*strideY));
    }
  }

  return (dt,t,player)=>{
    advance(dt,t,player);
    model.updateWorldMatrix(true,true);
    worldToModel.copy(model.matrixWorld).invert();
    base.multiplyMatrices(worldToModel,source.matrixWorld).multiply(source.bindMatrixInverse);
    for(const [joint,index] of joints){
      const bone=sk.bones[joint],resting=hang.get(joint);
      let pose=bone.matrixWorld;
      if(resting){
        capeRotation.copy(resting).slerp(bone.quaternion,.28);
        pose=capePose.compose(bone.position,capeRotation,bone.scale).premultiply(bone.parent.matrixWorld);
      }
      palette[index].multiplyMatrices(base,pose)
        .multiply(sk.boneInverses[joint]).multiply(source.bindMatrix);
    }
    const contacts=updateContacts(worldToModel);
    for(let i=0;i<count;i++){
      const k=i*3,j=i*4,x=rest[k],y=rest[k+1],z=rest[k+2],nx=normals[k],ny=normals[k+1],nz=normals[k+2];
      let px=0,py=0,pz=0,sx=0,sy=0,sz=0;
      for(let n=0;n<4;n++){
        const weight=weights[j+n];if(!weight)continue;
        const m=palette[indices[j+n]].elements;
        px+=weight*(m[0]*x+m[4]*y+m[8]*z+m[12]);py+=weight*(m[1]*x+m[5]*y+m[9]*z+m[13]);pz+=weight*(m[2]*x+m[6]*y+m[10]*z+m[14]);
        sx+=weight*(m[0]*nx+m[4]*ny+m[8]*nz);sy+=weight*(m[1]*nx+m[5]*ny+m[9]*nz);sz+=weight*(m[2]*nx+m[6]*ny+m[10]*nz);
      }
      const loose=free[i],first=cell[i];
      pz+=loose*pleats[k];
      let dax=loose*sz*pleats[k+1],day=loose*sz*pleats[k+2];
      for(let n=0;n<4;n++){
        const node=lattice[first+(n&1)+(n>>1)*columns],w=blend[j+n]*loose;
        px+=w*node.p.x;py+=w*node.p.y;pz+=w*node.p.z;
        dax+=w*(sx*node.dx.x+sy*node.dx.y+sz*node.dx.z);
        day+=w*(sx*node.dy.x+sy*node.dy.y+sz*node.dy.z);
      }
      if(loose>.5 && py>=0 && py<1.17){
        for(const {centre,radius} of contacts[Math.floor(py/.065)]){
          const dx=px-centre.x,dy=py-centre.y;
          const depth=radius*radius-dx*dx-dy*dy;
          if(depth>0)pz=Math.min(pz,centre.z-Math.sqrt(depth)-.004);
        }
      }
      pts[k]=px;pts[k+1]=py;pts[k+2]=pz;
      temp.set(sx-dax,sy-day,sz).normalize();
      ns[k]=temp.x;ns[k+1]=temp.y;ns[k+2]=temp.z;
    }
    geometry.attributes.position.needsUpdate=true;geometry.attributes.normal.needsUpdate=true;
  };
}
