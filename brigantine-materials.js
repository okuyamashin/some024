/* Local CC0 surface maps: provenance and hashes are in assets/textures/SOURCES.json. */
function createShipMaterials(THREE,renderer){
 const loader=new THREE.TextureLoader(),anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
 const load=(name,type,onLoad)=>{
  const texture=loader.load('assets/textures/'+name+'-'+type+'.jpg',t=>{
   const image=t.image;
   if(!THREE.MathUtils.isPowerOfTwo(image.width)||!THREE.MathUtils.isPowerOfTwo(image.height)){
    const c=document.createElement('canvas');c.width=THREE.MathUtils.floorPowerOfTwo(image.width);c.height=THREE.MathUtils.floorPowerOfTwo(image.height);c.getContext('2d').drawImage(image,0,0,c.width,c.height);t.image=c;t.needsUpdate=true;
   }
   if(onLoad)onLoad(t);
  },undefined,()=>console.warn('Texture unavailable: '+name+'-'+type));
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.anisotropy=anisotropy;return texture;
 };
 const wood={map:load('wooden_planks','color'),normalMap:load('wooden_planks','normal'),roughnessMap:load('wooden_planks','roughness')};
 const deck={map:load('wood_planks_grey','color'),normalMap:load('wood_planks_grey','normal'),roughnessMap:load('wood_planks_grey','roughness')};
 const linenNormal=load('rough_linen','normal'),linenRough=load('rough_linen','roughness');
 const canvasTexture=canvas=>{const t=new THREE.CanvasTexture(canvas);t.anisotropy=anisotropy;return t};
 function drawCanvas(canvas,cloth,crest){
  canvas.width=canvas.height=1024;const x=canvas.getContext('2d');
  x.fillStyle='#e8ddc4';x.fillRect(0,0,1024,1024);
  if(cloth){x.save();x.globalAlpha=.2;x.globalCompositeOperation='multiply';x.filter='grayscale(1) contrast(1.3)';for(let u=0;u<4;u++)for(let v=0;v<4;v++)x.drawImage(cloth,u*256,v*256,256,256);x.restore()}
  // Seeded wear stays identical across reloads and does not consume the game's shot randomness.
  let seed=84121;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
  for(let i=0;i<150;i++){x.fillStyle='rgba(103,76,36,'+(.008+rand()*.02)+')';x.beginPath();x.ellipse(rand()*1024,rand()*1024,12+rand()*90,8+rand()*45,rand(),0,Math.PI*2);x.fill()}
  for(let i=0;i<=8;i++){
   const u=i*128;x.fillStyle='rgba(109,85,50,.13)';x.fillRect(u-5,0,10,1024);
   x.strokeStyle='rgba(106,80,43,.42)';x.lineWidth=1.2;x.setLineDash([4,5]);
   for(const offset of[-3,3]){x.beginPath();x.moveTo(u+offset,0);x.lineTo(u+offset,1024);x.stroke()}
  }
  for(const [u,v,w,h]of[[115,205,100,115],[770,700,110,75],[320,850,85,65]]){
   x.fillStyle='rgba(193,170,128,.38)';x.fillRect(u,v,w,h);x.strokeStyle='rgba(94,75,43,.6)';x.lineWidth=2;x.setLineDash([5,5]);x.strokeRect(u+4,v+4,w-8,h-8);
  }
  x.setLineDash([]);x.strokeStyle='rgba(118,91,50,.3)';x.lineWidth=12;x.strokeRect(6,6,1012,1012);
  if(crest){
   x.save();x.translate(512,490);x.strokeStyle=crest;x.fillStyle=crest;x.globalAlpha=.78;x.lineWidth=9;
   x.beginPath();x.arc(0,0,100,0,Math.PI*2);x.stroke();
   x.beginPath();for(let i=0;i<16;i++){const a=-Math.PI/2+i*Math.PI/8,r=i%2?32:(i%4===0?142:104);const u=Math.cos(a)*r,v=Math.sin(a)*r;i?x.lineTo(u,v):x.moveTo(u,v)}x.closePath();x.fill();
   x.fillStyle='#dfd1ac';x.beginPath();x.arc(0,0,17,0,Math.PI*2);x.fill();x.restore();
  }
 }
 const designs=[null,'#245b7e','#94372f'];
 const sailTextures=designs.map(color=>{const c=document.createElement('canvas');drawCanvas(c,null,color);return canvasTexture(c)});
 load('rough_linen','color',texture=>{sailTextures.forEach((t,i)=>{drawCanvas(t.image,texture.image,designs[i]);t.needsUpdate=true})});
 function sailMaterial(map){
  const material=new THREE.MeshStandardMaterial({map,normalMap:linenNormal,normalScale:new THREE.Vector2(.18,.18),roughnessMap:linenRough,roughness:.95,side:THREE.DoubleSide});
  // Keep microscopic weave separate from the full-sail seams and crest UVs.
  material.onBeforeCompile=shader=>{
   shader.fragmentShader=shader.fragmentShader.replace(/texture2D\(\s*normalMap,\s*vUv\s*\)/g,'texture2D(normalMap,vUv*vec2(40.,28.))').replace(/texture2D\(\s*roughnessMap,\s*vUv\s*\)/g,'texture2D(roughnessMap,vUv*vec2(40.,28.))');
  };
  material.customProgramCacheKey=()=> 'ship-sail-weave-v1';return material;
 }
 const hullMaterial=new THREE.MeshStandardMaterial({vertexColors:true,...wood,normalScale:new THREE.Vector2(.35,.35),roughness:.85,side:THREE.DoubleSide});
 const deckMaterial=new THREE.MeshStandardMaterial({...deck,normalScale:new THREE.Vector2(.35,.35),roughness:.95,side:THREE.DoubleSide});deckMaterial.color.setRGB(1.55,1.4,1.18);
 function timberMaterial(color,roughness=.75,metalness=0){return new THREE.MeshStandardMaterial({color,roughness,metalness,...wood,normalScale:new THREE.Vector2(.2,.2)})}
 return{hull:hullMaterial,deck:deckMaterial,wood,timberMaterial,sail:sailMaterial(sailTextures[0]),blueSail:sailMaterial(sailTextures[1]),redSail:sailMaterial(sailTextures[2])};
}
