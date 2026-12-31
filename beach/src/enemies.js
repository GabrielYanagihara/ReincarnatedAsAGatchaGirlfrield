// Crab brains: spawning, movement, attack tokens, telegraphs, projectiles, boss patterns. Visuals live in crabs.js.
import {Vector3,MathUtils as M} from 'three'; import {createGoo} from './goo.js';
export const TYPES={
  scuttler:{hp:260,speed:3.6,poise:1,energy:.5,score:1}, spitter:{hp:210,speed:2.6,poise:1,energy:.6,score:1}, popper:{hp:130,speed:4.6,poise:1,energy:.4,score:1},
  bruiser:{hp:900,speed:2.0,poise:3.4,energy:2,score:3,armor:.5}, boss:{hp:8800,speed:2.4,poise:99,energy:6,score:20,boss:true,name:'The Big Pinch'},
  // Ala Wai Canal sludge (looks live in sludge.js, goo pools and globs in goo.js)
  gloop:{hp:235,speed:3.3,poise:1,energy:.5,score:1,goo:true}, gunkfish:{hp:230,speed:2.4,poise:1,energy:.6,score:1,goo:true}, stinkpuff:{hp:150,speed:4.1,poise:1,energy:.4,score:1,goo:true},
  cartbrute:{hp:860,speed:2.0,poise:3.4,energy:2,score:3,armor:.5,heavy:true,goo:true,breakText:'CART SMASHED'}, muckking:{hp:8600,speed:2.2,poise:99,energy:6,score:20,boss:true,goo:true,name:'The Muck King'} };
TYPES.bruiser.heavy=true;
export const SLUDGE=['gloop','gunkfish','stinkpuff','cartbrute','muckking'];
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a)), V=()=>new Vector3(), tmp=V(), tmp2=V(), UP=1.0; let ids=0;
class Enemy{
  constructor(type,vis){ this.id=++ids; this.type=type; this.def=TYPES[type]; this.vis=vis; this.pos=V(); this.vel=V(); this.kb=V(); this.dir=V(); this.reset(); }
  reset(){ Object.assign(this,{alive:true,dead:0,yaw:0,state:'spawn',t:0,cd:1+Math.random()*1.4,soakT:0,bloomCd:0,stun:0,flinch:0,flinchN:0,armorOn:!!this.def.armor,enraged:false,token:false,strafe:Math.random()<.5?1:-1,strafeT:0,tele:null,fired:false,burnT:0,n:0,y:0,airV:0,last:'',slowT:0,hidden:false,hpShown:0}); this.kb.set(0,0,0); this.vel.set(0,0,0); }
  get r(){return this.vis.radius} get h(){return this.vis.height}
}
export function createEnemies(G){
  const list=[], free={}, shots=[], waves=[]; let tokens=0; const goo=createGoo(G);
  const S={list,shots,goo,
    /** pops enemy bubbles near a point (bursts do this) */ popShots(p,r){ for(let i=shots.length-1;i>=0;i--)if(shots[i].pos.distanceTo(p)<r){shots[i].fx.stop();shots.splice(i,1)} },
    alive:()=>list.reduce((n,e)=>n+(e.alive?1:0),0),
    spawn(type,x,z){ const pool=free[type]||=[]; let e=pool.pop(); if(!e)e=new Enemy(type,G.crabs.create(type)); else{e.id=++ids;e.vis.reset()} e.reset(); G.scene.add(e.vis.root); e.vis.root.visible=true;
      const n=G.wave; e.maxHp=e.hp=TYPES[type].hp*(TYPES[type].boss?1+1.15*Math.max(0,n/5-1):Math.pow(1.155,Math.max(0,n-1))); e.dmg=1.25*Math.pow(1.115,Math.max(0,n-1)); e.speedMul=Math.min(1.35,1+n*.015); e.pos.set(x,0,z); G.world.clampToArena(e.pos,e.r); const p=G.party.pos; e.yaw=Math.atan2(p.x-e.pos.x,p.z-e.pos.z); e.state='spawn'; e.t=0; list.push(e); G.vfx.spawnMark(e.pos); G.audio.play('emerge',{vol:TYPES[type].boss?1:.35,pan:G.pan(e.pos)}); return e; },
    clear(){ for(const e of list){e.tele?.stop?.();e.vis.root.visible=false;G.scene.remove(e.vis.root);(free[e.type]||=[]).push(e)} list.length=0; for(const s of shots)s.fx.stop(); shots.length=0; waves.length=0; tokens=0; goo.clear(); },
    kill(e,how){ if(!e.alive)return; e.alive=false; e.dead=0; e.hp=0; e.tele?.stop?.(); e.tele=null; if(e.token){tokens--;e.token=false} G.onKill(e,how); },
    stagger(e,power,dir){ if(!e.alive)return; const d=e.def; e.kb.addScaledVector(dir,power*3.4/Math.max(1,d.poise)); if(e.state==='spawn'||e.state==='stun')return;
      if(power>=d.poise&&!(e.state==='act'&&e.flinchN>3)){ e.flinch=.2+.08*power; e.flinchN++; if(e.state==='act')end(e,.45); } },
    stunFor(e,t){ if(!e.alive)return; end(e,0); e.state='stun'; e.t=0; e.stun=t; },
    launch(e,v){ if(e.def.boss||e.def.heavy)return; e.airV=Math.max(e.airV,v); },
    update(dt,real){ goo.update(dt); for(let i=list.length-1;i>=0;i--){ const e=list[i]; if(!e.alive){ e.dead+=dt; const D=e.def.boss?1.8:.75; e.vis.pose('die',Math.min(1,e.dead/(D*.6))); e.vis.dissolve(M.clamp((e.dead-D*.3)/(D*.7),0,1)); e.vis.update(dt,0,0); if(e.dead>=D){ e.vis.root.visible=false; G.scene.remove(e.vis.root); list.splice(i,1); (free[e.type]||=[]).push(e); } continue; } think(e,dt); }
      separate(); for(const e of list){ const r=e.vis.root; r.position.set(e.pos.x,G.world.heightAt(e.pos.x,e.pos.z)+e.y,e.pos.z); r.rotation.y=e.yaw; }
      for(let i=shots.length-1;i>=0;i--){ const s=shots[i]; s.t+=dt; s.pos.addScaledVector(s.vel,dt); s.pos.y=s.y0+Math.sin(s.t*3)*.12; if(s.t<1.4&&s.home){ tmp.subVectors(G.party.pos,s.pos).setY(0).normalize(); const sp=s.vel.length(); s.vel.addScaledVector(tmp,dt*s.home).setLength(sp); } s.fx.setPosition(s.pos);
        const p=G.party.pos; const hit=Math.hypot(p.x-s.pos.x,p.z-s.pos.z)<s.r+.35&&Math.abs(p.y+.9-s.pos.y)<1.1; if(hit&&G.hurt(s.dmg,s.pos,{kb:2,src:s.owner})){s.fx.pop();G.audio.play('bubble_pop',{pan:G.pan(s.pos)});shots.splice(i,1);continue} if(s.t>s.life){s.fx.pop();shots.splice(i,1)} }
      for(let i=waves.length-1;i>=0;i--){ const w=waves[i]; const r0=w.r; w.r+=w.speed*dt; const p=G.party.pos,d=Math.hypot(p.x-w.x,p.z-w.z); if(!w.done&&d<=w.r+.3&&d>=r0-.5&&p.y<.45){w.done=true;tmp.set(w.x,0,w.z);G.hurt(w.dmg,tmp,{kb:5,src:w.owner})} if(w.r>=w.max)waves.splice(i,1) } } };
  const pdist=e=>Math.hypot(G.party.pos.x-e.pos.x,G.party.pos.z-e.pos.z);
  const faceP=(e,dt,k=7)=>{ const a=Math.atan2(G.party.pos.x-e.pos.x,G.party.pos.z-e.pos.z); e.yaw+=wrap(a-e.yaw)*(1-Math.exp(-k*dt)) };
  const fwd=(e,o=e.dir)=>o.set(Math.sin(e.yaw),0,Math.cos(e.yaw));
  function begin(e,name,dur){ e.state='act'; e.act=name; e.t=0; e.dur=dur; e.fired=0; if(!e.token){e.token=true;tokens++} }
  function end(e,cd){ e.tele?.stop?.(); e.tele=null; e.state='move'; e.act=null; e.t=0; e.cd=cd; if(e.token){e.token=false;tokens--} e.vis.pose('none',0); }
  const off=e=>G.onScreen(e.pos)?1:1.3;                       // attackers you cannot see wait longer
  const shoot=(e,ang,o={})=>{ const from=V(); e.vis.muzzle.getWorldPosition(from); const a=e.yaw+ang, sp=o.speed||6.2; shots.push({pos:from,y0:Math.max(.7,Math.min(1.1,from.y)),vel:V().set(Math.sin(a)*sp,0,Math.cos(a)*sp),t:0,life:o.life||3,r:o.r||.42,dmg:(o.dmg||40)*e.dmg,home:o.home??1.6,fx:G.vfx.bubble(from),owner:e}); };
  const ring=(e,max,speed,dmg)=>{ waves.push({x:e.pos.x,z:e.pos.z,r:.6,max,speed,dmg:dmg*e.dmg,owner:e}); G.vfx.shockwave(e.pos,{radius:max,duration:max/speed}); };
  const reach=(e,R,arc,dmg,kb)=>{ const p=G.party.pos,dx=p.x-e.pos.x,dz=p.z-e.pos.z,d=Math.hypot(dx,dz); if(d>R+.35||p.y>1.5+e.h*.3)return false; if(Math.abs(wrap(Math.atan2(dx,dz)-e.yaw))>arc/2&&d>e.r+.3)return false; return G.hurt(dmg*e.dmg,e.pos,{kb,src:e}); };
  function tele(e,o){ e.tele?.stop?.(); e.tele=G.vfx.telegraph({color:0xff3b30,pos:e.pos,...o}); }

  function think(e,dt){ const d=e.def,p=G.party.pos,v=e.vis; e.t+=dt; e.cd-=dt; e.flinch-=dt; e.bloomCd-=dt; if(e.flinchN>0&&e.state==='move')e.flinchN=Math.max(0,e.flinchN-dt*.8);
    if(e.soakT>0){e.soakT-=dt;v.setSoak(Math.min(1,e.soakT*2))} else if(e.soakShown){v.setSoak(0)} e.soakShown=e.soakT>0; if(e.slowT>0){e.slowT-=dt;dt*=.55}
    e.pos.addScaledVector(e.kb,dt); e.kb.multiplyScalar(Math.exp(-7*dt)); if(e.airV||e.y>0){ e.airV-=22*dt; e.y+=e.airV*dt; if(e.y<=0){e.y=0;e.airV=0} } else e.y=0;
    let mv=0,ang=0; const dist=pdist(e);
    if(e.state==='spawn'){ const T=d.boss?2.0:.8; v.pose('spawn',Math.min(1,e.t/T)); if(d.boss&&!e.fired&&e.t>1.1){e.fired=1;G.vfx.sandBurst(e.pos,3);G.shake(.7);G.audio.play('boss_roar',{vol:1});G.audio.voice('gabe','boss')} if(e.t>=T){e.state='move';v.pose('none',0);e.t=0} }
    else if(e.state==='stun'){ v.pose('stun',(e.t*1.2)%1); if(e.t>e.stun){e.state='move';v.pose('none',0);e.t=0;e.cd=.6} }
    else if(e.state==='act'){ if(e.flinch<=0||d.poise>3)ACT[e.act](e,dt,dist); }
    else if(e.flinch>0){ v.pose('stun',.25); e.wasF=true }
    else { if(e.wasF){v.pose('none',0);e.wasF=false}
      const r=BRAIN[e.type](e,dt,dist); if(r){ mv=r.sp*e.speedMul*(e.enraged?1.25:1); ang=r.ang; e.vel.set(Math.sin(ang)*mv,0,Math.cos(ang)*mv); e.pos.addScaledVector(e.vel,dt); } }
    G.world.clampToArena(e.pos,e.r*.8); v.update(dt,mv,wrap(ang-e.yaw)); }

  const toP=e=>Math.atan2(G.party.pos.x-e.pos.x,G.party.pos.z-e.pos.z);
  function orbitMove(e,dt,dist,near,far){ faceP(e,dt); e.strafeT-=dt; if(e.strafeT<=0){e.strafeT=1+Math.random()*1.8;if(Math.random()<.45)e.strafe*=-1} const a=toP(e); if(dist>far)return{sp:e.def.speed,ang:a+e.strafe*.35}; if(dist<near)return{sp:e.def.speed*.8,ang:a+Math.PI-e.strafe*.6}; return{sp:e.def.speed*.55,ang:a+e.strafe*1.5}; }
  const can=e=>e.cd<=0&&tokens<G.maxAttackers&&G.party.alive;
  const BRAIN={
    scuttler(e,dt,d){ if(d<2.5+e.r&&can(e)){begin(e,'pinch',1.25*1);return} return can(e)?{sp:e.def.speed*1.15,ang:(faceP(e,dt),toP(e)+Math.sin(e.t*2+e.id)*.45)}:orbitMove(e,dt,d,3.2,4.6); },
    spitter(e,dt,d){ if(d<13&&can(e)){begin(e,'spit',1.7);return} return orbitMove(e,dt,d,7.5,10.5); },
    popper(e,dt,d){ faceP(e,dt); if(d<2.0+e.r){begin(e,'fuse',.9);return} return{sp:e.def.speed,ang:toP(e)+Math.sin(e.t*5+e.id)*.6}; },
    bruiser(e,dt,d){ if(can(e)){ if(d>5.5&&d<14){begin(e,'charge',2.6);return} if(d<3.4){begin(e,'slam',1.9);return} } return d<2.4?orbitMove(e,dt,d,2.4,3.4):{sp:e.def.speed,ang:(faceP(e,dt,4),toP(e))}; },
    boss(e,dt,d){ if(!e.enraged&&e.hp<e.maxHp*.4){e.enraged=true;e.vis.setEnrage(1);G.vfx.enrage(e.pos);G.audio.play('boss_roar',{pitch:1.1});G.shake(.8);begin(e,'roar',1.2);return}
      if(e.cd<=0&&G.party.alive){ const opts=d<5?['sweep','slams','sweep','fan']:d<11?['slams','fan','burrow','charge']:['burrow','charge','fan']; const o=opts.filter(x=>x!==e.last); e.last=o[Math.floor(Math.random()*o.length)]; begin(e,e.last,{sweep:1.9,slams:e.enraged?3.3:2.7,fan:2.2,burrow:3.2,charge:3}[e.last]); return } return d<3?orbitMove(e,dt,d,2.6,4):{sp:e.def.speed,ang:(faceP(e,dt,3.5),toP(e))}; } };
  // ---- sludge brains
  BRAIN.gloop=(e,dt,d)=>{ if(d>1.6&&d<5.6+e.r&&can(e)){begin(e,'lunge',1.7);return} return can(e)?{sp:e.def.speed*1.1,ang:(faceP(e,dt),toP(e)+Math.sin(e.t*2+e.id)*.4)}:orbitMove(e,dt,d,3.4,5.4); };
  BRAIN.gunkfish=(e,dt,d)=>{ if(d<14&&can(e)){begin(e,'lob',1.9);return} return orbitMove(e,dt,d,7,10.5); };
  BRAIN.stinkpuff=BRAIN.popper; BRAIN.cartbrute=BRAIN.bruiser;
  BRAIN.muckking=(e,dt,d)=>{ if(!e.enraged&&e.hp<e.maxHp*.4){e.enraged=true;e.vis.setEnrage(1);G.vfx.enrage(e.pos);G.audio.play('boss_roar',{pitch:.8});G.shake(.8);begin(e,'roar',1.2);return}
    if(e.cd<=0&&G.party.alive){ const opts=d<5?['sweep','slams','rain','sweep']:d<11?['rain','slams','charge','burrow']:['burrow','charge','rain']; if(S.alive()<7)opts.push('summon'); const o=opts.filter(x=>x!==e.last); e.last=o[Math.floor(Math.random()*o.length)]; begin(e,e.last,3); return } return d<3?orbitMove(e,dt,d,2.6,4):{sp:e.def.speed,ang:(faceP(e,dt,3.5),toP(e))}; };
  const once=(e,i,cond)=>{ if(cond&&e.fired===i){e.fired=i+1;return true} return false };
  const ACT={
    // coils, then hops onto the spot it marked
    lunge(e,dt){ const w=.62*off(e),A=.42; if(e.t<w){ if(e.t<w*.65)faceP(e,dt,9); if(once(e,0,e.t>=w*.3)){ e.lx=e.pos.x;e.lz=e.pos.z; const D=Math.min(5.2,Math.max(1.2,pdist(e)-.3)); const a=toP(e); e.yaw=a; e.tx=e.pos.x+Math.sin(a)*D; e.tz=e.pos.z+Math.cos(a)*D; tele(e,{shape:'circle',pos:tmp.set(e.tx,0,e.tz),radius:1.7,duration:w*.7+A}); } e.vis.pose('windup',e.t/w); e.lx=e.pos.x;e.lz=e.pos.z; }
      else{ const k=(e.t-w)/A; if(k<1){ e.pos.x=e.lx+(e.tx-e.lx)*k; e.pos.z=e.lz+(e.tz-e.lz)*k; e.y=Math.sin(k*Math.PI)*1.3; e.airV=0; e.vis.pose('strike',k*.21); } else { if(once(e,1,true)){ e.y=0;e.airV=0; G.vfx.splash?.(e.pos,{radius:.01}); G.vfx.dust(e.pos,null,1); G.audio.play('splash',{vol:.5,pitch:.75,pan:G.pan(e.pos)}); reach(e,1.7,7,46,3); if(Math.random()<.35)goo.pool(e.pos.x,e.pos.z,{r:1.2,time:4}); } e.vis.pose('strike',Math.min(1,.21+(e.t-w-A)/.6*.79)); if(e.t>w+A+.7)end(e,1.4+Math.random()*1.5); } } },
    lob(e,dt){ const w=.7*off(e),n=G.wave>=8?2:1; faceP(e,dt,6); if(e.t<w)e.vis.pose('spit',e.t/w*.4); else{ e.vis.pose('spit',Math.min(1,.4+(e.t-w)/.8*.6)); for(let i=0;i<n;i++)if(once(e,i,e.t>w+.05+i*.28)){ const p=G.party,from=V(); e.vis.muzzle.getWorldPosition(from); const lead=i?.75:.35; goo.lob(from,p.pos.x+p.vel.x*lead,p.pos.z+p.vel.z*lead,{T:1,dmg:52*e.dmg,owner:e}); G.audio.play('spit',{pitch:.7,pan:G.pan(e.pos)}); } if(e.t>w+1.1)end(e,2.6+Math.random()*1.6) } },
    // boss: volleys of muck around the hero, with gaps to stand in
    rain(e,dt){ const w=.8,R=e.enraged?4:3; faceP(e,dt,3); if(e.t<w)e.vis.pose('spit',e.t/w*.4); else{ const u=(e.t-w)/.62; e.vis.pose('spit',Math.min(1,.4+.35*Math.min(1,u)+.1*Math.sin(e.t*9)*(u<R?1:0))); for(let i=0;i<R;i++)if(once(e,i,u>i)){ const p=G.party,from=V(); e.vis.muzzle.getWorldPosition(from); const a0=Math.random()*6.28; for(let j=0;j<4;j++){ const q=j?3.9:0,a=a0+j*2.09; goo.lob(from,p.pos.x+p.vel.x*.4+Math.sin(a)*q,p.pos.z+p.vel.z*.4+Math.cos(a)*q,{T:1.15,r:1.8,dmg:62*e.dmg,owner:e,time:5}); } G.audio.play('spit',{pitch:.55}); G.shake(.15); } if(u>R+.7)end(e,e.enraged?.8:1.5) } },
    summon(e,dt){ e.vis.pose('stun',Math.min(.6,e.t)); if(once(e,0,true)){G.audio.play('boss_roar',{pitch:.7,vol:.8});G.shake(.4)} if(once(e,1,e.t>.7)){ const n=e.enraged?3:2; for(let i=0;i<n;i++){ const a=e.yaw+(i-(n-1)/2)*1.1; S.spawn('gloop',e.pos.x+Math.sin(a)*4,e.pos.z+Math.cos(a)*4); } } if(e.t>1.4)end(e,.9) },
    pinch(e,dt,d){ const w=.55*off(e); if(e.t<w){ faceP(e,dt,e.t<w*.7?9:1); e.vis.pose('windup',e.t/w); if(once(e,0,true))tele(e,{shape:'cone',dir:fwd(e),radius:2.5+e.r*.4,angle:1.5,duration:w}); }
      else{ const k=(e.t-w)/.2; e.vis.pose('strike',Math.min(1,k)); if(k<1)e.pos.addScaledVector(fwd(e),dt*5.5); if(once(e,1,k>.35)){G.audio.play('crab_attack',{pan:G.pan(e.pos)});reach(e,2.2+e.r*.4,1.7,45,3)} if(k>4)end(e,1.3+Math.random()*1.5) } },
    spit(e,dt){ const w=.6*off(e); faceP(e,dt,6); if(e.t<w)e.vis.pose('spit',e.t/w*.5); else{ const k=(e.t-w)/.75; e.vis.pose('spit',.5+.5*Math.min(1,k)); for(let i=0;i<3;i++)if(once(e,i,k>i*.33)){shoot(e,(i-1)*.16);G.audio.play('spit',{pan:G.pan(e.pos)})} if(k>1.4)end(e,2.4+Math.random()*1.6) } },
    fuse(e,dt){ const T=.9; if(once(e,0,true)){tele(e,{shape:'circle',radius:2.6,duration:T});G.audio.play('fuse',{pan:G.pan(e.pos)})} e.vis.pose('charge',e.t/T); if((e.t*10|0)%2)e.vis.flash(0xffa040,.05); if(e.t>=T){ G.vfx.slam(e.pos,{radius:2.6,element:e.def.goo?'phys':'sun'}); G.audio.play('explosion',{vol:.8,pan:G.pan(e.pos)}); G.shake(.3); reach(e,2.6,7,110,6); if(e.def.goo)goo.pool(e.pos.x,e.pos.z,{r:2.7,time:7}); for(const o of list)if(o!==e&&o.alive&&o.pos.distanceTo(e.pos)<2.6+o.r)G.hit(o,{raw:220*e.dmg,element:'phys',power:2,from:e.pos}); S.kill(e,'pop') } },
    slam(e,dt,d){ const w=.95*off(e); if(e.t<w){ if(e.t<w*.6)faceP(e,dt,4); if(once(e,0,true))tele(e,{shape:'circle',radius:3.6,duration:w}); e.vis.pose('slam',e.t/w*.6) } else{ e.vis.pose('slam',Math.min(1,.6+(e.t-w)/.25*.4)); if(once(e,1,e.t>w+.08)){G.vfx.slam(e.pos,{radius:3.6,element:'phys'});G.audio.play('boss_slam',{vol:.7,pan:G.pan(e.pos)});G.shake(.4);reach(e,3.6,7,110,6)} if(e.t>w+.9)end(e,2+Math.random()*1.5) } },
    charge(e,dt){ const boss=e.def.boss,w=(boss?.95:1.05)*off(e),L=boss?15:12; if(e.t<w){ if(e.t<w*.75)faceP(e,dt,8); else if(once(e,1,true)){} if(once(e,0,true)||(e.t<w*.75&&e.tele)){ if(!e.tele||e.t<.02)tele(e,{shape:'line',dir:fwd(e),length:L,width:e.r*2+.4,duration:w}); else e.tele.setDirection?.(fwd(e),e.pos) } e.vis.pose('charge',e.t/w*.5) } else { const k=(e.t-w)/.62; e.vis.pose('charge',Math.min(1,.5+k*.5)); if(k<1){ e.pos.addScaledVector(fwd(e),dt*L/.62*.95); if((e.dustT=(e.dustT||0)-dt)<0){e.dustT=.05;G.vfx.dust(e.pos,fwd(e,tmp2),1.4)} if(e.def.goo&&(e.gooT=(e.gooT||0)-dt)<0){e.gooT=.13;goo.pool(e.pos.x,e.pos.z,{r:boss?1.9:1.4,time:4.5})} if(!e.rammed&&pdist(e)<e.r+.9){ if(G.hurt((boss?150:130)*e.dmg,e.pos,{kb:9,src:e}))e.rammed=true } } else e.rammed=false; if(k>1.9)end(e,2.2+Math.random()*1.4) } },
    roar(e,dt){ e.vis.pose('stun',Math.min(1,e.t/.5)); if(e.t>1.1)end(e,.3) },
    sweep(e,dt){ const w=.75; if(e.t<w){ faceP(e,dt,e.t<w*.7?6:0); if(once(e,0,true))tele(e,{shape:'cone',dir:fwd(e),radius:6.2,angle:2.5,duration:w}); else if(e.t<w*.7)e.tele?.setDirection?.(fwd(e),e.pos); e.vis.pose('windup',e.t/w) } else{ e.vis.pose('strike',Math.min(1,(e.t-w)/.3)); if(once(e,1,e.t>w+.1)){ fwd(e,tmp2); G.vfx.slash(tmp.copy(e.pos).setY(.9),tmp2,{radius:6,arc:2.5,element:'phys',life:.4}); G.audio.play('swing_big',{vol:1,pitch:.7});G.shake(.35);reach(e,6.2,2.5,120,8)} if(e.t>w+.9)end(e,e.enraged?.6:1.3) } },
    slams(e,dt){ const N=3,gap=e.enraged?.72:.62,w=.7; for(let i=0;i<N;i++){ const t0=w+i*gap; if(once(e,i*2,e.t>t0-w*.95))tele(e,{shape:'circle',radius:3.4,duration:w*.9}); if(once(e,i*2+1,e.t>=t0)){G.vfx.slam(e.pos,{radius:3.4,element:'phys'});ring(e,14,10.5,80);G.audio.play('boss_slam');G.shake(.55);reach(e,3.4,7,120,7)} } const k=e.t<w?e.t/w*.6:.6+.4*Math.abs(Math.cos((e.t-w)/gap*Math.PI)); e.vis.pose('slam',Math.min(1,k)); if(e.t<w*.6)faceP(e,dt,3); if(e.t>w+(N-1)*gap+.8)end(e,e.enraged?.9:1.7) },
    fan(e,dt){ const w=.7; faceP(e,dt,3); if(e.t<w)e.vis.pose('spit',e.t/w*.5); else{ e.vis.pose('spit',.75); const R=e.enraged?3:2,n=e.enraged?9:7; for(let i=0;i<R;i++)if(once(e,i,e.t>w+i*.42)){ for(let j=0;j<n;j++)shoot(e,(j-(n-1)/2)*.24+(i%2)*.12,{speed:7,home:0,life:3.2,dmg:50,r:.5}); G.audio.play('spit',{pitch:.7}) } if(e.t>w+R*.42+.5)end(e,1.2) } },
    burrow(e,dt){ if(e.t<.8){ e.vis.pose('burrow',e.t/.8); if(once(e,0,true)){G.audio.play('burrow');G.vfx.sandBurst(e.pos,2.4)} } else if(e.t<2.1){ e.hidden=true; if(e.t<1.75){ const k=1-Math.exp(-4*dt); e.pos.x+=(G.party.pos.x-e.pos.x)*k; e.pos.z+=(G.party.pos.z-e.pos.z)*k; if((e.dustT=(e.dustT||0)-dt)<0){e.dustT=.09;G.vfx.dust(e.pos,fwd(e,tmp2),1.6)} } if(once(e,1,e.t>1.35))tele(e,{shape:'circle',radius:4.2,duration:.78}); if(e.t<1.75)e.tele?.setPosition?.(e.pos); e.vis.pose('burrow',1) } else { e.hidden=false; e.vis.pose('emerge',Math.min(1,(e.t-2.1)/.45)); if(once(e,2,true)){G.vfx.sandBurst(e.pos,3.4);G.vfx.slam(e.pos,{radius:4.2,element:'phys'});G.audio.play('emerge');G.audio.play('boss_slam');G.shake(.8);reach(e,4.2,7,140,9)} if(e.t>3.2)end(e,1.2) } } };
  function separate(){ for(let i=0;i<list.length;i++){ const a=list[i]; if(!a.alive||a.hidden)continue; for(let j=i+1;j<list.length;j++){ const b=list[j]; if(!b.alive||b.hidden)continue; const dx=b.pos.x-a.pos.x,dz=b.pos.z-a.pos.z,m=(a.r+b.r)*.92,q=dx*dx+dz*dz; if(q<m*m&&q>1e-6){ const d=Math.sqrt(q),o=(m-d)/d*.5,wa=a.def.poise>3?.1:1,wb=b.def.poise>3?.1:1,s=2/(wa+wb); a.pos.x-=dx*o*wa*s*.5;a.pos.z-=dz*o*wa*s*.5;b.pos.x+=dx*o*wb*s*.5;b.pos.z+=dz*o*wb*s*.5; } }
      const p=G.party.pos; if(p.y<a.h*.8&&!(a.state==='act'&&a.act==='charge')){ const dx=p.x-a.pos.x,dz=p.z-a.pos.z,m=a.r*.85+.3,q=dx*dx+dz*dz; if(q<m*m&&q>1e-6){const d=Math.sqrt(q),o=(m-d)/d; if(a.def.poise>3&&!G.party.dashing){p.x+=dx*o;p.z+=dz*o}else if(a.def.poise<=3){a.pos.x-=dx*o;a.pos.z-=dz*o} } } } }
  S.endAct=end; return S;
}
