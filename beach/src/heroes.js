// Heroes: model + clips + separate parts (ponytail, ribbons, buckle, halo, orb, flask) + spring-bone secondary motion.
import * as THREE from 'three';
import { toonify, addOutline, toonMaterial } from './toon.js';
const DIR=new URL('../assets/heroes/',import.meta.url).href, V=()=>new THREE.Vector3(), LOOP=new Set(['idle','run','sprint','fall']);
const clamp=THREE.MathUtils.clamp, damp=(a,b,l,dt)=>a+(b-a)*(1-Math.exp(-l*dt));
const _a=V(),_b=V(),_c=V(),_d=V(),_q=new THREE.Quaternion(),_q2=new THREE.Quaternion(),_q3=new THREE.Quaternion(),_m=new THREE.Matrix4();

/** Verlet chain driving real bones. Fixed 120 Hz sub-steps, so the look does not depend on frame rate; dt 0 only re-attaches. */
class Chain {
  constructor(bones,tip,{stiff=.02,root=.25,drag=.05,gravity=9,wind=1,radius=.03,carry=.5}={}){
    Object.assign(this,{bones,stiff,rootStiff:root,drag,gravity,wind,radius,carry});
    const pts=bones.length+1; this.n=pts; this.p=Array.from({length:pts},V); this.o=Array.from({length:pts},V); this.rest=bones.map(b=>b.quaternion.clone());
    this.tip=tip; this.len=bones.map((b,i)=>i<bones.length-1?bones[i+1].position.length():tip.length()); this.dir=bones.map((b,i)=>(i<bones.length-1?bones[i+1].position:tip).clone().normalize());
    this.acc=0; this.ready=false; this.t=Math.random()*9; this.lastRoot=V(); this.prevRoot=V();
  }
  pose(out){ // rest pose in world space from the current parent
    const P=this.bones[0].parent; P.getWorldQuaternion(_q); _a.setFromMatrixPosition(this.bones[0].matrixWorld); out[0].copy(_a);
    for(let i=0;i<this.bones.length;i++){ _q.multiply(this.rest[i]); out[i+1].copy(this.dir[i]).applyQuaternion(_q).multiplyScalar(this.len[i]).add(out[i]); } }
  update(dt,cols,sway){
    const p=this.p,o=this.o,n=this.n; if(!this.target) this.target=Array.from({length:n},V);
    this.pose(this.target); const T=this.target;
    if(!this.ready||T[0].distanceToSquared(p[0])>2.2){ for(let i=0;i<n;i++){ p[i].copy(T[i]); o[i].copy(T[i]); } this.ready=true; }
    const H=1/120; this.acc=Math.min(this.acc+dt,H*8); const steps=Math.floor(this.acc/H+1e-6); this.acc-=steps*H; this.lastRoot.copy(p[0]);
    if(!steps){ _b.subVectors(T[0],p[0]); if(_b.lengthSq()>0) for(let i=0;i<n;i++){ p[i].add(_b); o[i].add(_b); } }
    for(let s=1;s<=steps;s++){ this.t+=H; _c.copy(p[0]); p[0].lerpVectors(this.lastRoot,T[0],s/steps); o[0].copy(p[0]); _c.subVectors(p[0],_c).multiplyScalar(this.carry); for(let i=1;i<n;i++){ p[i].add(_c); o[i].add(_c); }
      const w=this.wind*(Math.sin(this.t*2.1)+.6*Math.sin(this.t*3.7+1));
      for(let i=1;i<n;i++){ _a.subVectors(p[i],o[i]).multiplyScalar(1-this.drag); const m=_a.length(); if(m>.04) _a.multiplyScalar(.04/m); o[i].copy(p[i]); p[i].add(_a);
        const k=i/n; p[i].y-=this.gravity*H*H; p[i].x+=(sway.x+.35*w)*k*H*H; p[i].z+=(sway.z+.2*w)*k*H*H;
        _b.subVectors(T[i],T[0]).add(p[0]); p[i].lerp(_b,i===1?this.rootStiff:this.stiff*(1-k*.8)); }
      for(let it=0;it<3;it++){ for(let i=1;i<n;i++){
          for(const c of cols){ _a.subVectors(p[i],c.w); const r=c.r+this.radius,d=_a.length(); if(d<r&&d>1e-5) p[i].addScaledVector(_a,(r-d)/d); }
          _a.subVectors(p[i],p[i-1]); const L=this.len[i-1],d=_a.length()||1e-5; if(i===1) p[i].copy(p[0]).addScaledVector(_a,L/d); else { const f=(d-L)/d; p[i].addScaledVector(_a,-f*.75); p[i-1].addScaledVector(_a,f*.25); } } }
      for(let i=1;i<n;i++){ _a.subVectors(p[i],p[i-1]); p[i].copy(p[i-1]).addScaledVector(_a,this.len[i-1]/(_a.length()||1e-5)); if(p[i].y<.03) p[i].y=.03; }
    }
    // points -> bone rotations
    this.bones[0].parent.getWorldQuaternion(_q);
    for(let i=0;i<this.bones.length;i++){ const b=this.bones[i]; _q2.copy(_q).multiply(this.rest[i]); _a.copy(this.dir[i]).applyQuaternion(_q2); _b.subVectors(p[i+1],p[i]).normalize(); _q3.setFromUnitVectors(_a,_b).multiply(_q2); b.quaternion.copy(_q).invert().multiply(_q3); _q.copy(_q3); }
  }
  reset(){ this.ready=false; }
}

function flaskProp(){
  const g=new THREE.Group(), pts=[[0,-.062],[.03,-.06],[.052,-.04],[.058,-.012],[.05,.018],[.03,.04],[.017,.052],[.015,.082],[.021,.086],[.021,.093],[0,.093]].map(p=>new THREE.Vector2(...p));
  const body=new THREE.Mesh(new THREE.LatheGeometry(pts,20),toonMaterial({color:0x2fe38c,emissive:0x18c27a,emissiveIntensity:.75,rim:1,rimColor:0xd8fff0}));
  const cork=new THREE.Mesh(new THREE.CylinderGeometry(.017,.014,.03,10),toonMaterial({color:0xb98348})); cork.position.y=.104;
  const band=new THREE.Mesh(new THREE.TorusGeometry(.019,.005,6,16),toonMaterial({color:0xf2b632})); band.rotation.x=Math.PI/2; band.position.y=.06;
  const shine=new THREE.Mesh(new THREE.SphereGeometry(.011,8,6),new THREE.MeshBasicMaterial({color:0xf2fff8})); shine.position.set(.026,.018,.04); shine.scale.y=1.7; shine.userData.noOutline=true;
  g.add(body,cork,band,shine); return g;
}

class Hero {
  constructor(id,gltf,meta,quality){
    this.id=id; this.meta=meta; this.root=new THREE.Group(); this.root.name=id; this.model=gltf.scene; this.root.add(this.model); this.height=id==='kyla'?1.72:1.88;
    this.b={}; this.model.traverse(o=>{ if(o.isBone) this.b[o.name]=o; if(o.isMesh){ o.frustumCulled=false; o.castShadow=true; o.receiveShadow=false; } });
    this.mats=[]; this.skin(this.model,{rim:.24,shade:0xd89c8a},id==='kyla'?.0044:.0050);
    this.mixer=new THREE.AnimationMixer(this.model); this.clips={}; for(const c of gltf.animations) this.clips[c.name]=c;
    this.pool={}; this.live=[]; this.current=null; this.cur=null;
    this.sockets={}; const s=(k,b,x=0,y=0,z=0)=>{ const o=new THREE.Object3D(); o.name='socket_'+k; o.position.set(x,y,z); this.b[b].add(o); this.sockets[k]=o; };
    const palm=meta.palm||{R:[0,.09,0],L:[0,.09,0]}; s('handR','RightHand',...palm.R); s('handL','LeftHand',...palm.L); s('chest','Spine2',0,.05,.0); s('head','Head',0,.1,.02); s('hip','Hips');
    this.fl={hex:new THREE.Color(1,1,1),t:0,T:1,a:1}; this.chains=[]; this.cols=[]; this.sway=V(); this.vel=V(); this.lastPos=V(); this.first=true; this.opacity=1; this.time=0; this.extras=[];
    this.col('Head',0,.09,0,.105); this.col('Spine2',0,.02,-.0,.135); this.col('Spine1',0,0,0,.115); this.col('Hips',0,0,-.02,.165); 
  }
  /** toon materials + outline for a subtree, registered for flash / opacity */
  skin(o,opts={},outline=.005){ const face=new Set(); for(const m of toonify(o,opts)) this.mats.push(m); o.traverse(c=>{ if(c.isMesh&&c.material.name==='Face') face.add(c.geometry); });
    if(outline) for(const m of addOutline(o,{width:outline})){ this.mats.push(m.material); m.material.userData.isOutline=true; if(face.has(m.geometry)) m.material.userData.u.uW.value=outline*.45; } }
  col(bone,x,y,z,r){ this.cols.push({b:this.b[bone],l:new THREE.Vector3(x,y,z),r,w:V()}); }
  has(c){ return !!this.clips[c]; }
  duration(c){ return this.clips[c]?.duration||0; }
  get clipTime(){ return this.cur?this.cur.a.time:0; }
  play(name,{fade=.12,speed=1,loop,startAt=0,onEnd}={}){
    if(!this.clips[name]) name={sprint:'run'}[name]&&this.clips.run?'run':'idle'; const lp=loop??LOOP.has(name);
    if(lp&&this.current===name&&this.cur){ this.cur.speed=speed; this.cur.onEnd=onEnd; return this; }
    const pool=this.pool[name]??=[]; let e=pool.find(e=>!this.live.includes(e)); if(!e){ e={name,a:this.mixer.clipAction(pool.length?this.clips[name].clone():this.clips[name])}; pool.push(e); }
    e.a.reset(); e.a.setLoop(lp?THREE.LoopRepeat:THREE.LoopOnce,Infinity); e.a.clampWhenFinished=true; e.a.time=clamp(startAt,0,e.a.getClip().duration); e.speed=speed; e.loop=lp; e.onEnd=onEnd; e.w=(fade>0&&this.live.length)?0:1; e.fade=fade; e.done=false;
    if(e.w===1){ for(const o of this.live) o.a.stop(); this.live.length=0; } e.a.play(); this.live.push(e); this.cur=e; this.current=name; this.thrown=0; return this;
  }
  step(dt,speed){
    const c=this.cur; if(!c) return; const N=this.live;
    for(const o of N) if(o.w<1) o.w=Math.min(1,o.w+(o.fade>0?dt/o.fade:1));
    if(c.w>=1&&N.length>1){ for(const o of N) if(o!==c) o.a.stop(); N.length=0; N.push(c); }
    let rest=1; for(let i=N.length-1;i>=0;i--){ const o=N[i], k=i===0?1:o.w*o.w*(3-2*o.w); o.a.setEffectiveWeight(rest*k); rest*=1-k;
      const ref=this.meta.speeds?.[o.name]; o.a.setEffectiveTimeScale(o.speed*(ref&&speed>.3&&o===c?clamp(speed/ref,.6,1.5):1)); }
    this.mixer.update(dt);
    if(!c.loop&&!c.done&&c.a.time>=c.a.getClip().duration-1e-3){ c.done=true; const f=c.onEnd; c.onEnd=null; f&&f(this); }
  }
  update(dt,{speed=0,grounded=true}={}){
    this.time+=dt; this.step(dt,speed); this.root.updateWorldMatrix(true,false); this.model.updateMatrixWorld(true);
    _a.setFromMatrixPosition(this.root.matrixWorld); if(this.first){ this.lastPos.copy(_a); this.first=false; }
    if(dt>1e-5){ _b.subVectors(_a,this.lastPos).divideScalar(dt); if(_b.lengthSq()>900) _b.set(0,0,0); this.vel.lerp(_b,1-Math.exp(-14*dt)); this.lastPos.copy(_a); }
    this.sway.copy(this.vel).multiplyScalar(-1.1); this.sway.y=0;
    for(const c of this.cols) c.w.copy(c.l).applyMatrix4(c.b.matrixWorld);
    for(const c of this.chains) c.update(dt,this.cols,this.sway);
    for(const f of this.extras) f(dt);
    if(this.fl.t>0){ this.fl.t=Math.max(0,this.fl.t-dt); this.setFlash(this.fl.a*Math.min(1,this.fl.t/this.fl.T*1.4)); }
  }
  setFlash(a){ const c=this.fl.hex; for(const m of this.mats){ const u=m.userData.u?.uFlash; if(u) u.value.set(c.r,c.g,c.b,a); } }
  flash(hex=0xffffff,sec=.1,amount=.5){ this.fl.hex.set(hex); this.fl.t=this.fl.T=Math.max(.001,sec); this.fl.a=amount; this.setFlash(amount); }
  setOpacity(k){ k=clamp(k,0,1); if(k===this.opacity) return; this.opacity=k; const tr=k<.995; for(const m of this.mats){ if(m.userData.baseT===undefined) m.userData.baseT=m.transparent; const t=tr||m.userData.baseT; if(m.transparent!==t){ m.transparent=t; m.needsUpdate=true; } m.opacity=m.userData.isOutline?k*k*k:k; } this.root.visible=k>.01; }
  resetPhysics(){ for(const c of this.chains) c.reset(); this.first=true; this.vel.set(0,0,0); }
}

const chainBones=(root,prefix)=>{ const l=[]; root.traverse(o=>{ if(o.isBone&&(!prefix||o.name.startsWith(prefix))) l.push(o); }); return l; };
export async function loadHeroes(ctx){
  const L=ctx.gltf, get=f=>L.loadAsync(DIR+f), opt=f=>get(f).catch(()=>null);
  const [meta,kG,gG,pony,halo,buckle,rl,rs,orbG]=await Promise.all([fetch(DIR+'clips.json').then(r=>r.json()),get('kyla.glb'),get('gabe.glb'),opt('ponytail.glb'),get('kyla_sun_halo.glb'),get('kyla_sun_buckle.glb'),get('kyla_ribbon_long.glb'),get('kyla_ribbon_short.glb'),get('energy_orb.glb')]);
  const kyla=new Hero('kyla',kG,meta.kyla||{},ctx.quality), gabe=new Hero('gabe',gG,meta.gabe||{},ctx.quality);
  const mc=ctx.renderer?.capabilities?.getMaxAnisotropy?.()||1; for(const h of [kyla,gabe]) for(const m of h.mats) if(m.map) m.map.anisotropy=Math.min(8,mc);
  // --- Kyla: separate parts -------------------------------------------------
  const B=kyla.b, strip=o=>{ const r=[]; o.traverse(c=>{ if(c.isMesh&&/Icosphere/.test(c.name)) r.push(c); }); r.forEach(c=>c.removeFromParent()); o.traverse(c=>{ if(c.isMesh){ c.frustumCulled=false; c.castShadow=true; } }); return o; };
  const A=kyla.meta.attach||{};
  const place=(o,bone,a,dflt)=>{ a=a||dflt; o.position.set(...a.p); if(a.r) o.rotation.set(...a.r); if(a.s) o.scale.setScalar(a.s); B[bone].add(o); return o; };
  if(pony){ const o=strip(pony.scene); kyla.skin(o,{rim:.25},.004); place(o,'Head',A.pony,{p:[0,.24,-.12]}); const bs=chainBones(o); kyla.ponytail=o; kyla.chains.push(new Chain(bs,new THREE.Vector3(0,-bs[1].position.length(),0),{stiff:.012,root:.10,drag:.045,gravity:13,wind:1.1,radius:.045,carry:.62})); }
  const hip=new THREE.Group(); place(hip,'Hips',A.ribbon,{p:[.180,.005,.0],r:[0,1.6,0]}); kyla.buckle=strip(buckle.scene); kyla.skin(kyla.buckle,{rim:.6,emissive:0x5a2c00},.003); hip.add(kyla.buckle); kyla.ribbons=[];
  [[rl,.014,-.10,.9],[rs,-.016,.16,.86]].forEach(([g,x,rz,s],i)=>{ const o=strip(g.scene); kyla.skin(o,{side:THREE.DoubleSide,rim:.2},.0025); o.position.set(x,-.012,-.012-.008*i); o.rotation.z=rz; o.scale.setScalar(s); hip.add(o); const bs=chainBones(o); kyla.ribbons.push(o);
    kyla.chains.push(new Chain(bs,bs[1].position.clone(),{stiff:.004,root:.05,drag:.055,gravity:7,wind:2.2+i*.6,radius:.03,carry:.5})); });
  // thigh spheres sit toward the midline and are a little fat, so the ribbons always slide to the outside of the leg
  kyla.root.updateMatrixWorld(true); { const q=B.LeftUpLeg.getWorldQuaternion(new THREE.Quaternion()).invert(), m=new THREE.Vector3(-1,0,0).applyQuaternion(q); for(const [y,o,r] of [[.10,.05,.14],[.2,.05,.135],[.3,.045,.125],[.4,.035,.105]]) kyla.col('LeftUpLeg',m.x*o,y,m.z*o,r); kyla.col('LeftLeg',m.x*.02,.12,m.z*.02,.085); }
  // halo: floats behind the shoulders
  const hs=new THREE.Group(), hi=strip(halo.scene); kyla.skin(hi,{rim:.5},0); hi.traverse(o=>{ if(o.isMesh) o.castShadow=false; }); for(const m of kyla.mats) if(m.name==='SunGlow'){ m.emissive.set(0xffa21a); m.emissiveIntensity=1.15; m.color.set(0xffd060); }
  hs.add(hi); hs.scale.setScalar(.80); kyla.root.add(hs); kyla.halo=hs; const hp=V(), hq=new THREE.Quaternion(); let hInit=false;
  kyla.extras.push(dt=>{ // follow the chest softly in the hero's own space so it never lags behind the run
    _a.set(0,.14,0).applyMatrix4(B.Spine2.matrixWorld); kyla.root.worldToLocal(_a); B.Spine2.getWorldQuaternion(_q); kyla.root.getWorldQuaternion(_q2); _q.premultiply(_q2.invert()); _q3.copy(kyla.chestRest).invert(); _q.multiply(_q3);
    _b.set(0,.02+.018*Math.sin(kyla.time*1.7),-.27).applyQuaternion(_q).add(_a); if(!hInit){ hp.copy(_b); hq.copy(_q); hInit=true; } hp.lerp(_b,1-Math.exp(-16*dt)); hp.y+=(_b.y-hp.y)*(1-Math.exp(-40*dt)); hq.slerp(_q,1-Math.exp(-11*dt)); hs.position.copy(hp); hs.quaternion.copy(hq); hi.rotation.z+=dt*.45; });
  kyla.root.updateMatrixWorld(true); kyla.chestRest=B.Spine2.getWorldQuaternion(new THREE.Quaternion());
  // orb: orbits the body; combat can take it with orbMode('hidden')
  const orb=new THREE.Group(), oi=strip(orbG.scene); kyla.skin(oi,{emissiveIntensity:1.1,rim:.8},.004); orb.add(oi); kyla.root.add(orb); kyla.orb=orb; orb.position.set(.6,1.1,0); let ang=0,mode='orbit',ok=1; kyla.orbSpin=oi;
  kyla.orbMode=m=>{ mode=m; if(m==='hidden'){ ok=0; orb.visible=false; } };
  kyla.extras.push(dt=>{ const m=kyla.meta.clips?.[kyla.current], tr=m?.orb, t=kyla.clipTime; ang+=dt*1.9; if(mode==='orbit'){ orb.visible=true; ok=Math.min(1,ok+dt*4); } orb.scale.setScalar(Math.max(.001,ok));
    if(tr&&t<tr.at(-1)[0]){ let i=0; while(i<tr.length-2&&t>tr[i+1][0]) i++; const a=tr[i],b=tr[i+1],k=clamp((t-a[0])/(b[0]-a[0]),0,1); _a.set(a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k,a[3]+(b[3]-a[3])*k); }
    else { const r=.62; _a.set(Math.cos(ang)*r,1.12+.09*Math.sin(kyla.time*2.3),Math.sin(ang)*r*.9); }
    const l=tr?42:9; orb.position.set(damp(orb.position.x,_a.x,l,dt),damp(orb.position.y,_a.y,l,dt),damp(orb.position.z,_a.z,l,dt)); oi.rotation.y+=dt*2.6; oi.rotation.x+=dt*(tr?9:.9); });
  // --- Gabe: flask in the right hand, vanishes at the throw and pops back ---
  const B2=gabe.b, fl=flaskProp(); gabe.flask=fl; gabe.skin(fl,{},.0035); const fa=gabe.meta.flask||{p:[0,0,0],r:[0,0,0]}; fl.position.set(...fa.p); if(fa.q) fl.quaternion.set(...fa.q); B2.RightHand.add(fl); gabe.flaskVisible=true; let fk=1;
  gabe.extras.push(dt=>{ const m=gabe.meta.clips?.[gabe.current], t=gabe.clipTime; const gone=m?.throws&&t>=m.throws[0]&&t<(m.throws[1]??9)||!gabe.flaskVisible; fk=gone?0:Math.min(1,fk+dt*6); fl.visible=fk>.01; const s=fk*(2-fk)*(m?.big?1.6:1.2); fl.scale.setScalar(Math.max(.001,s)); });
  for(const h of [kyla,gabe]){ h.play('idle',{fade:0}); h.update(0,{}); }
  return {kyla,gabe};
}
