// Keyboard + mouse, gamepad and touch, merged into buffered actions.
const KEYS={KeyJ:'attack',KeyE:'skill',KeyQ:'burst',Digit1:'swap1',Digit2:'swap2',Tab:'swap',KeyC:'swap',ShiftLeft:'dash',ShiftRight:'dash',KeyK:'dash',Space:'jump',KeyF:'lock',Escape:'pause',KeyH:'pause',KeyM:'mute',KeyB:'flash'};
const MOVE={KeyW:[0,1],KeyS:[0,-1],KeyA:[-1,0],KeyD:[1,0]}, LOOK={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
const PAD=[['jump',0],['dash',1],['attack',2],['skill',3],['swap',4],['swap',5],['burst',6],['dash',7],['pause',9],['lock',11]];
export function createInput(el){
  const down=new Set(), held={}, at={}, touch={x:0,y:0}, padPrev={}; let clock=0, lx=0, ly=0, enabled=false, lastDevice='kb';
  const I={ move:{x:0,y:0}, look:{x:0,y:0}, sens:1, invertY:false, virtual:null, get device(){return lastDevice},
    set enabled(v){enabled=v; if(!v){for(const k in held)held[k]=false; down.clear(); touch.x=touch.y=0; for(const k in at)delete at[k];}}, get enabled(){return enabled},
    press(a){at[a]=clock; held[a]=true;}, release(a){held[a]=false;}, held:a=>!!held[a],
    /** true if the action was pressed in the last `w` seconds and not consumed yet */
    buffered(a,w=.18){return at[a]!==undefined&&clock-at[a]<=w}, consume(a){delete at[a]}, take(a,w){ if(I.buffered(a,w)){delete at[a];return true} return false },
    feed(e){ if(e.move||e.look||matchMedia('(pointer: coarse)').matches)lastDevice='touch'; if(e.move){touch.x=e.move[0];touch.y=e.move[1]} if(e.look){lx+=e.look[0]*1.6;ly+=e.look[1]*1.6} if(e.press)I.press(e.press==='swap'&&e.who?(e.who==='gabe'?'swap2':'swap1'):e.press); if(e.release)I.release(e.release); },
    lock(){ if(!matchMedia('(pointer: coarse)').matches) el.requestPointerLock?.()?.catch?.(()=>{}); }, unlock(){ if(document.pointerLockElement)document.exitPointerLock(); },
    update(dt){ clock+=dt; let x=touch.x,y=touch.y; for(const c of down){ const m=MOVE[c]; if(m){x+=m[0];y+=m[1]} const l=LOOK[c]; if(l){lx+=l[0]*dt*620;ly+=l[1]*dt*380} }
      const gp=navigator.getGamepads?.().find?.(g=>g?.connected); if(gp){ const dz=v=>Math.abs(v)<.16?0:v; const gx=dz(gp.axes[0]),gy=-dz(gp.axes[1]); if(gx||gy)lastDevice='pad'; x+=gx;y+=gy; lx+=dz(gp.axes[2])*dt*900; ly+=dz(gp.axes[3])*dt*560;
        for(const[a,b]of PAD){ const p=!!gp.buttons[b]?.pressed, k=a+b; if(p&&!padPrev[k]){lastDevice='pad'; a==='pause'?I.onPause?.():I.press(a)} if(!p&&padPrev[k])I.release(a); padPrev[k]=p; } }
      if(I.virtual){x+=I.virtual.x;y+=I.virtual.y}
      const n=Math.hypot(x,y); if(n>1){x/=n;y/=n} I.move.x=enabled?x:0; I.move.y=enabled?y:0; I.look.x=enabled?lx*I.sens:0; I.look.y=enabled?ly*I.sens*(I.invertY?-1:1):0; lx=ly=0; } };
  addEventListener('keydown',e=>{ if(e.target.closest?.('input,select,textarea'))return; if(e.code.startsWith('Alt')&&enabled){ e.preventDefault(); if(!e.repeat){I.free=true;I.unlock()} return } /* hold Alt: mouse pointer without pausing */ const a=KEYS[e.code]; if(a==='pause'){ if(!e.repeat)I.onPause?.(); return } if(a==='mute'){ if(!e.repeat)I.onMute?.(); return } if(a==='flash'){ if(!e.repeat)I.onFlash?.(); return }
    if(!enabled)return; if(a||MOVE[e.code]||LOOK[e.code])e.preventDefault(); if(e.repeat)return; lastDevice='kb'; down.add(e.code); if(a)I.press(a); });
  addEventListener('keyup',e=>{ if(e.code.startsWith('Alt')&&I.free){ e.preventDefault(); I.free=false; if(enabled)I.lock(); } down.delete(e.code); if(KEYS[e.code])I.release(KEYS[e.code]); });
  addEventListener('blur',()=>{I.free=false;down.clear(); for(const k in held)held[k]=false;});
  el.addEventListener('mousedown',e=>{ if(!enabled||lastDevice==='touch')return; if(!document.pointerLockElement){I.lock(); if(document.pointerLockElement===null&&e.button!==0)return} lastDevice='kb'; I.press(['attack','lock','dash'][e.button]||'x'); });
  addEventListener('mouseup',e=>I.release(['attack','lock','dash'][e.button]||'x'));
  addEventListener('mousemove',e=>{ if(document.pointerLockElement===el&&enabled){lx+=e.movementX;ly+=e.movementY} });
  addEventListener('contextmenu',e=>e.preventDefault());
  document.addEventListener('pointerlockchange',()=>{ if(!document.pointerLockElement&&enabled&&!I.free&&lastDevice==='kb')I.onUnlock?.(); });
  return I;
}
