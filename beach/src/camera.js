// Third-person orbit camera with soft follow, lock-on, shake, zoom kicks and scripted shots.
import {Vector3,MathUtils as M} from 'three';
const damp=M.damp, wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export function createCameraRig(cam){
  const at=new Vector3(0,1.3,0), want=new Vector3(), off=new Vector3(), p=new Vector3(), l=new Vector3(); let trauma=0,t=0,kick=0,shot=null,blend=0,dist=6.4,idle=0;
  const from=new Vector3(), fromL=new Vector3(), lastL=new Vector3();
  const R={ yaw:0, pitch:.2, dist:6.4, fov:50, lockTarget:null, shakeScale:1,
    shake(k){trauma=Math.min(1,trauma+k)}, punch(k){kick=Math.max(kick,k)},
    /** fn(time)->{pos,look,fov} ; stays until clearShot */ setShot(fn){shot={fn,t:0};blend=1}, clearShot(cut){ if(shot){from.copy(cam.position);fromL.copy(lastL);shot=null;blend=cut?0:1} }, get inShot(){return !!shot},
    snap(pos){at.set(pos.x,pos.y+1.3,pos.z)},
    update(dt,pos,{look,moving=0,moveX=0,manual=false,crowd=0,fast=false}={}){
      t+=dt; if(look&&(look.x||look.y)){R.yaw-=look.x*.0026;R.pitch=M.clamp(R.pitch+look.y*.0022,-.18,1.15);idle=0}else idle+=dt;
      const T=R.lockTarget; if(T){ const y=Math.atan2(T.x-pos.x,T.z-pos.z); R.yaw+=wrap(y+Math.PI-R.yaw)*(1-Math.exp(-5*dt)); R.pitch=damp(R.pitch,.26,3,dt); }
      else if(idle>.7&&moving>.2) R.yaw-=moveX*dt*.95;                       // gentle follow when only moving
      R.dist=damp(R.dist,6.3+crowd*1.7,1.6,dt); dist=damp(dist,R.dist,5,dt);
      want.set(pos.x,Math.max(pos.y*.75,0)+1.32,pos.z); at.x=damp(at.x,want.x,11,dt);at.z=damp(at.z,want.z,11,dt);at.y=damp(at.y,want.y,7,dt);
      const cp=Math.cos(R.pitch); off.set(Math.sin(R.yaw)*cp,Math.sin(R.pitch),Math.cos(R.yaw)*cp).multiplyScalar(dist); p.copy(at).add(off); if(p.y<.45)p.y=.45; l.copy(at);
      let fov=R.fov+(fast?5:0);
      if(shot){ shot.t+=dt; const s=shot.fn(shot.t); p.copy(s.pos); l.copy(s.look); fov=s.fov??42; }
      else if(blend>0){ blend=Math.max(0,blend-dt*2.6); const k=1-M.smootherstep(1-blend,0,1); p.lerp(from,k); l.lerp(fromL,k); }
      kick=damp(kick,0,9,dt); trauma=Math.max(0,trauma-dt*1.9); const s=trauma*trauma*.34*R.shakeScale;
      cam.position.copy(p); cam.up.set(0,1,0); cam.lookAt(l); lastL.copy(l);
      if(s>0){ cam.position.x+=s*Math.sin(t*71.3);cam.position.y+=s*Math.sin(t*83.7+1);cam.rotateZ(s*.16*Math.sin(t*59.1+2)); }
      const f=damp(cam.fov,fov-kick*10,shot?30:10,dt); if(Math.abs(f-cam.fov)>.005||shot){cam.fov=shot?fov:f;cam.updateProjectionMatrix()} } };
  return R;
}
