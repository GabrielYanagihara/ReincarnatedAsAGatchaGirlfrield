// Sludge hazards: goo pools that slow the hero (Tonic washes them away) and lobbed globs that land where the red circle is.
import * as THREE from 'three'; import {toonMaterial,addOutline} from './toon.js';
const MAXP=26;
const VS=`varying vec2 vP; void main(){ vP=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
const FS=`varying vec2 vP; uniform float uT,uA,uSeed,uHot;
float h(vec2 p){return fract(sin(dot(p,vec2(12.99,78.23)))*43758.5453);} float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
void main(){ float r=length(vP),a=atan(vP.y,vP.x); vec2 d=vec2(cos(a),sin(a)); float edge=.74+.2*n(d*2.2+uSeed)+.05*sin(a*5.+uT*1.3+uSeed); float k=r/(edge*uA+.001); if(k>1.)discard;
 float w=n(vP*4.+vec2(uT*.25,uSeed)); vec3 c=mix(vec3(.018,.05,.032),vec3(.05,.13,.055),step(.52,w)); c=mix(c,vec3(.33,.62,.05),smoothstep(.86,.95,k)*.85);
 vec3 f=mix(vec3(.10,.022,.012),vec3(.95,.17,.02),smoothstep(.42,.62,n(vP*5.+vec2(uSeed,-uT*.9)))); f=mix(f,vec3(1.9,.95,.18),smoothstep(.80,.96,k)); c=mix(c,f,uHot);
 vec2 g=vP*5.+uSeed,ci=floor(g),cf=fract(g)-.5; float s=h(ci),life=fract(uT*.5+s*7.); float b=step(.62,s)*(1.-smoothstep(.0,.05,abs(length(cf)-life*.32)))*(1.-life); c+=mix(vec3(.45,.8,.12),vec3(1.4,.7,.12),uHot)*b;
 gl_FragColor=vec4(c,.93*smoothstep(0.,.25,uA)); }`;
const lump=g=>{ const p=g.attributes.position; for(let i=0;i<p.count;i++){ const x=p.getX(i),y=p.getY(i),z=p.getZ(i),k=1+.13*Math.sin(x*13+y*7)+.1*Math.sin(z*15-y*9); p.setXYZ(i,x*k,y*k,z*k); } g.computeVertexNormals(); return g; };
export function createGoo(G){
  const disc=new THREE.CircleGeometry(1,40).rotateX(-Math.PI/2), ball=lump(new THREE.IcosahedronGeometry(.3,4)), ballMat=toonMaterial({color:0x4a5f35,emissive:0x2c4a08,emissiveIntensity:.35,rim:1.1,rimColor:0xb8ff3a,shade:0x6a5a8a});
  const pools=[],freeP=[],globs=[],freeG=[],freeF=[],fireMat=toonMaterial({color:0xb8301a,emissive:0x8a2408,emissiveIntensity:.55,rim:2.2,rimColor:0xffb030,shade:0x70304a}); let made=0;
  const drop=i=>{ const p=pools[i]; p.m.visible=false; freeP.push(p); pools.splice(i,1); };
  const S={ pools,globs,
    pool(x,z,{r=1.8,time=6,fire=false}={}){ if(Math.hypot(x,z)>27)return; let p=freeP.pop(); if(!p){ if(made>=MAXP){ drop(0); p=freeP.pop(); } else { made++; const mat=new THREE.ShaderMaterial({vertexShader:VS,fragmentShader:FS,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-12,uniforms:{uT:{value:0},uA:{value:0},uSeed:{value:0},uHot:{value:0}}}); p={m:new THREE.Mesh(disc,mat)}; p.m.renderOrder=1; G.scene.add(p.m); } }
      p.fire=fire;p.m.material.uniforms.uHot.value=fire?1:0;p.x=x;p.z=z;p.r=r;p.t=0;p.time=time;p.m.visible=true;p.m.position.set(x,G.world.heightAt(x,z)+.035,z);p.m.scale.set(r,1,r);p.m.material.uniforms.uSeed.value=Math.random()*40;p.m.material.uniforms.uA.value=0; pools.push(p); },
    /** Arcs from `from` to (x,z) in T seconds, telegraphed for the whole flight. */
    lob(from,x,z,{T=1,r=1.9,dmg=50,owner,time=6,poolR=1.8,fire=false}={}){ const F=fire?freeF:freeG; let g=F.pop(); if(!g){g={fire,F,m:new THREE.Mesh(ball,fire?fireMat:ballMat),a:new THREE.Vector3(),b:new THREE.Vector3()};g.m.castShadow=true;G.scene.add(g.m);for(const o of addOutline(g.m,{width:.02,color:fire?0x3a0c06:0x14200c}))g.m.add(o)} const d=Math.hypot(x,z);if(d>25){x*=25/d;z*=25/d} g.a.copy(from);g.b.set(x,0,z);g.t=0;g.T=T;g.r=r;g.dmg=dmg;g.owner=owner;g.time=time;g.poolR=poolR;g.h=1.6+Math.hypot(from.x-x,from.z-z)*.16;g.m.visible=true;g.m.position.copy(from);g.tele=G.vfx.telegraph({shape:'circle',radius:r,duration:T,pos:g.b,color:0xff3b30}); globs.push(g); },
    /** Tonic cleans the canal: pools whose middle is in reach shrink away. */
    wash(c,r){ let n=0; for(const p of pools)if(p.t<p.time-.5&&Math.hypot(p.x-c.x,p.z-c.z)<r+p.r*.5){p.time=p.t+.45;n++} return n; },
    /** 'fire', 'goo' or null */ inside(v){ if(v.y>.25)return null; let r=null; for(const p of pools)if(p.t>.2&&p.t<p.time-.4&&Math.hypot(p.x-v.x,p.z-v.z)<p.r*.82){if(p.fire)return'fire';r='goo'} return r; },
    fade(){ for(const p of pools)p.time=Math.min(p.time,p.t+.6); for(const g of globs){g.dud=true} },
    clear(){ while(pools.length)drop(pools.length-1); for(const g of globs){g.tele?.stop?.();g.m.visible=false;g.dud=false;g.F.push(g)} globs.length=0; },
    update(dt){
      for(let i=pools.length-1;i>=0;i--){ const p=pools[i]; p.t+=dt; if(p.t>=p.time){drop(i);continue} const u=p.m.material.uniforms,k=Math.min(1,p.t/.3); u.uT.value=p.t+u.uSeed.value; u.uA.value=(1-(1-k)*(1-k))*Math.min(1,(p.time-p.t)/.45); }
      for(let i=globs.length-1;i>=0;i--){ const g=globs[i]; g.t+=dt; const k=Math.min(1,g.t/g.T); g.m.position.lerpVectors(g.a,g.b,k); g.m.position.y=g.a.y*(1-k)+.1+Math.sin(k*Math.PI)*g.h; const w=1+.09*Math.sin(g.t*18); g.m.scale.set(w,2-w,w); g.m.rotation.set(g.t*5,g.t*3,0);
        if(k>=1){ const p=G.party.pos; g.tele?.stop?.(); g.m.visible=false; globs.splice(i,1); g.F.push(g); if(g.dud){g.dud=false;continue} G.vfx.slam(g.b,{radius:g.r,element:g.fire?'sun':'phys'}); G.audio.play(g.fire?'explosion':'splash',{vol:g.fire?.4:.7,pitch:g.fire?1.5:.7,pan:G.pan(g.b)}); if(p.y<1.1&&Math.hypot(p.x-g.b.x,p.z-g.b.z)<g.r+.3)G.hurt(g.dmg,g.b,{kb:3,src:g.owner}); S.pool(g.b.x,g.b.z,{r:g.poolR,time:g.time,fire:g.fire}); } } } };
  return S; }
