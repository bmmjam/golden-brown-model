import * as THREE from 'three';
import { valleyAir } from './valley-air.js';

function treeMaterial(source, kind, time, hillside, crownLight, sun) {
  const material=source.clone();
  const leaves=kind!=='Wood', layered=kind==='Crown';
  if(leaves){
    material.transparent=false;material.depthWrite=true;material.alphaTest=layered?.025:.29;
    material.alphaToCoverage=true;material.side=THREE.DoubleSide;material.roughness=.91;
    material.color.setRGB(.86,.95,.78);
  }
  material.onBeforeCompile=shader=>{
    shader.uniforms.windTime=time;
    shader.uniforms.hillside={value:hillside};shader.uniforms.crownLight={value:crownLight};shader.uniforms.treeSun={value:sun};
    const vary='varying vec3 treeWorld,canopyUVW,slabNormal;varying vec2 canopySun;varying float treeSeed;\n';
    shader.vertexShader='uniform float windTime;uniform vec3 treeSun;'+vary+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 origin=instanceMatrix[3].xyz;
      float seed=fract(sin(dot(origin.xz,vec2(.73,.41)))*8457.);treeSeed=seed;
      float crown=smoothstep(.15,1.,position.y);
      transformed.xz*=mix(1.,.79+.41*seed,crown);
      transformed.x+=(seed-.5)*.24*crown*crown;
      transformed.xz+=vec2(.006,.003)*crown*crown*sin(windTime*1.35+origin.x*.17+position.y*4.);
      treeWorld=(instanceMatrix*vec4(transformed,1.)).xyz;
      canopyUVW=(position+vec3(.38,.035,.38))/vec3(.82,1.12,1.10);
      canopySun=vec2(dot(normalize(instanceMatrix[0].xyz),treeSun),dot(normalize(instanceMatrix[2].xyz),treeSun));
      slabNormal=normalize(mat3(instanceMatrix)*normal);`);
    shader.fragmentShader=vary+'uniform sampler2D hillside;uniform highp sampler3D crownLight;uniform vec3 treeSun;\n'+valleyAir+shader.fragmentShader;
    if(layered)shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',`
      // Composite the optical density by view direction across the three axes.
      float angle=abs(dot(normalize(slabNormal),normalize(cameraPosition-treeWorld)));
      diffuseColor.a=1.-pow(max(.0001,1.-diffuseColor.a),(.48+2.7*angle)*angle);
      if(diffuseColor.a<.025)discard;`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec4 field=texture(crownLight,clamp(canopyUVW,.001,.999));
      float vis=texture2D(hillside,.5+treeWorld.xz/2200.).g;
      float through=clamp(field.a+.65*dot(field.rb*2.-1.,canopySun),.018,1.);
      ${leaves?`
        float forward=pow(max(0.,dot(normalize(treeWorld-cameraPosition),treeSun)),4.);
        vec3 ambient=vec3(.23,.32,.38)*(.29+.94*field.g);
        vec3 beam=vec3(1.43,1.06,.62)*through*vis;
        vec3 rim=vec3(.55,.38,.13)*forward*through*through*vis;
        outgoingLight=diffuseColor.rgb*(ambient+beam+rim)*mix(vec3(.84,1.04,.84),vec3(1.14,.96,.72),treeSeed);
      `:`outgoingLight*=mix(vec3(.44,.55,.65),vec3(1.),vis)*(.62+.38*field.g);`}
      #include <opaque_fragment>`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <fog_fragment>','gl_FragColor.rgb=valleyMist(gl_FragColor.rgb,treeWorld,vViewPosition.z);');
  };
  material.customProgramCacheKey=()=>kind;
  return material;
}

export function makeWoodland(scene,records,model,time,hillside,crown,crownLight,sun) {
  const layout=new THREE.Object3D(), chunks=new Map(),cellSize=72;
  for (const [x,y,z,w,h,seed,type] of records) {
    layout.position.set(x,y+.13,z);
    layout.rotation.y=seed*2*Math.PI;
    const spread=type?.69+.20*seed:.90+.62*seed;
    layout.scale.set(h*spread,h*(.85+.22*seed),h*(.76+w/h*.40));layout.updateMatrix();
    const key=Math.floor(x/cellSize)+','+Math.floor(z/cellSize);
    if(!chunks.has(key))chunks.set(key,{trees:[],box:new THREE.Box3()});
    const chunk=chunks.get(key);
    chunk.trees.push({x,z,seed,matrix:layout.matrix.clone()});chunk.box.expandByPoint(layout.position);
  }
  for(const chunk of chunks.values())chunk.sphere=chunk.box.expandByScalar(17).getBoundingSphere(new THREE.Sphere());

  const batches=[[],[],[]],materials=new Map();
  for(let lod=0;lod<3;lod++)for(const kind of (lod===2?['Crown']:['Wood','Leaves'])){
    const plant=kind==='Crown'?crown:model.getObjectByName(kind+lod);
    plant.traverse(node=>{
      if(!node.isMesh)return;
      if(!materials.has(node.material))materials.set(node.material,treeMaterial(node.material,kind,time,hillside,crownLight,sun));
      const mesh=new THREE.InstancedMesh(node.geometry,materials.get(node.material),records.length);
      mesh.name='Valley '+kind+' '+lod;mesh.frustumCulled=false;mesh.count=0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);batches[lod].push(mesh);scene.add(mesh);
    });
  }
  const lastRotation=new THREE.Quaternion(),frustum=new THREE.Frustum(),vp=new THREE.Matrix4(),sphere=new THREE.Sphere();
  let lastX=Infinity,lastZ=Infinity,lastAspect=0,lastFov=0;
  return (p,camera)=>{
    if(Math.hypot(p.x-lastX,p.z-lastZ)<4 && lastRotation.angleTo(camera.quaternion)<.055 &&
       Math.abs(camera.fov-lastFov)<1 && camera.aspect===lastAspect)return;
    camera.updateMatrixWorld();lastRotation.copy(camera.quaternion);lastAspect=camera.aspect;lastFov=camera.fov;
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    lastX=p.x;lastZ=p.z;
    for(const level of batches)for(const mesh of level)mesh.count=0;
    for(const chunk of chunks.values()){
      sphere.copy(chunk.sphere);sphere.radius+=8+.065*camera.position.distanceTo(sphere.center);
      if(!frustum.intersectsSphere(sphere))continue;
      for(const tree of chunk.trees){
        const dist=Math.hypot(tree.x-p.x,tree.z-p.z)*(1+.12*tree.seed);
        if(dist>1750)continue;
        const level=batches[dist<42?0:dist<156?1:2];
        for(const mesh of level)mesh.setMatrixAt(mesh.count++,tree.matrix);
      }
    }
    for(const level of batches)for(const mesh of level)mesh.instanceMatrix.needsUpdate=true;
  };
}
