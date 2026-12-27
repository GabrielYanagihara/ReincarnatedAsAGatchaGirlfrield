// Combat effects. A handful of GPU-driven instanced pools, one shared noise texture, no assets.
// Every instance stores its birth time and the vertex shader ages it, so spawning is the only CPU cost.
// Blending is premultiplied everywhere: rgb = colour*alpha, a = alpha*(1-add). add 1 = pure glow, 0 = paint (reads on bright sand).
import * as THREE from 'three';

const TAU = Math.PI * 2, rnd = Math.random, R = (a, b) => a + (b - a) * rnd(), S = v => (rnd() * 2 - 1) * v;
const lin = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
// per element: ink, deep, mid, main, hot
const PAL = [
  { ink: lin(0x1c0709), deep: lin(0xe0245e, 1.15), mid: lin(0xff6a12, 1.2), main: lin(0xffb41c, 1.3), hot: lin(0xffeeb0, 1.55) },
  { ink: lin(0x032a22), deep: lin(0x0a7a5a, 1.0), mid: lin(0x14c27a, 1.1), main: lin(0x5cffa6, 1.1), hot: lin(0xd8ffe8, 1.4) },
  { ink: lin(0x3a2114), deep: lin(0xa8744a, 0.9), mid: lin(0xd9a873, 1.0), main: lin(0xf6dcae, 1.05), hot: lin(0xfff6e2, 1.3) },
  { ink: lin(0x230a26), deep: lin(0x8a1f6a, 1.0), mid: lin(0xf0344e, 1.15), main: lin(0xff7d6a, 1.2), hot: lin(0xffe4da, 1.45) },
  { ink: lin(0x2a0f0a), deep: lin(0xb52a22, 1.05), mid: lin(0xff4f38, 1.15), main: lin(0xffac78, 1.15), hot: lin(0xfff0dc, 1.45) },
];
const EL = { sun: 0, tonic: 1, neutral: 2, sand: 2, enemy: 3, crab: 3, phys: 4 };
const el = e => typeof e === 'number' ? e : (EL[e] ?? 0);
const LIGHT = [0xffa840, 0x58ffa8, 0xffe0b0, 0xff6a70, 0xff8a60];
const SAND0 = lin(0xf7e0b4), SAND1 = lin(0xd0a074), SANDD = lin(0x8d5f3f), MIST0 = lin(0xb8ffd8, 1.1), MIST1 = lin(0x3fcf94);

const D = { RING: 0, CRACK: 1, BRUSH: 2, SUN: 3, TONIC: 4, GLOW: 5, EMBLEM: 6, SPAWN: 7, PUDDLE: 8, T_CIRCLE: 10, T_RING: 11, T_LINE: 12, T_CONE: 13 };
const SH = { SLASH: 0, CROWN: 1, PILLAR: 2, DOME: 3, HELIX: 4 };
const SP = { STAR: 0, ORB: 1, BUBBLE: 2, SHIELD: 3, ENERGY: 4, FLOWER: 5, GLOW: 6, RING: 7, RAYS: 8, CUT: 9, EMBLEM: 10 };
const PT = { GLOW: 0, SPARK: 1, INK: 2, PETAL: 3, BUBBLE: 4, DROP: 5, PUFF: 6, STAR: 7, CHUNK: 8, SHARD: 9 };
const M = { FLY: 0, PULL: 1, SWIRL: 2, FALL: 3 };

// R soft fbm, G horizontal brush streaks, B cell edges (F2-F1), A second fbm. Tiles.
function noiseTexture() {
  const n = 256, d = new Uint8Array(n * n * 4), lat = new Float32Array(65536); let s = 1234567;
  for (let i = 0; i < 65536; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; lat[i] = s / 4294967296; }
  const h = (x, y, k) => lat[(x * 73 + y * 1259 + k * 7919) & 65535];
  const vn = (u, v, px, py, k) => { const x = u * px, y = v * py, x0 = Math.floor(x), y0 = Math.floor(y); let fx = x - x0, fy = y - y0; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = h(x0 % px, y0 % py, k), b = h((x0 + 1) % px, y0 % py, k), c = h(x0 % px, (y0 + 1) % py, k), e = h((x0 + 1) % px, (y0 + 1) % py, k); return (a + (b - a) * fx) * (1 - fy) + (c + (e - c) * fx) * fy; };
  const con = x => Math.max(0, Math.min(255, (x - 0.5) * 1.55 * 255 + 127.5)), C = 7;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, i = (y * n + x) * 4;
    d[i] = con(vn(u, v, 4, 4, 1) * .45 + vn(u, v, 8, 8, 2) * .28 + vn(u, v, 16, 16, 3) * .17 + vn(u, v, 32, 32, 4) * .1);
    d[i + 1] = con(vn(u, v, 2, 12, 5) * .34 + vn(u, v, 3, 30, 6) * .36 + vn(u, v, 6, 64, 7) * .3);
    let f1 = 9, f2 = 9; const cx = Math.floor(u * C), cy = Math.floor(v * C);
    for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) { const gx = (cx + k + C) % C, gy = (cy + j + C) % C, dx = cx + k + h(gx, gy, 8) - u * C, dy = cy + j + h(gx, gy, 9) - v * C, q = Math.sqrt(dx * dx + dy * dy); if (q < f1) { f2 = f1; f1 = q; } else if (q < f2) f2 = q; }
    d[i + 2] = Math.min(255, (f2 - f1) * 255);
    d[i + 3] = con(vn(u, v, 6, 6, 10) * .5 + vn(u, v, 13, 13, 11) * .3 + vn(u, v, 40, 40, 12) * .2);
  }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

const COMMON = /* glsl */`
#define TAU 6.2831853
uniform float uT, uPx, uCalm; uniform sampler2D uN, uH; uniform vec3 uPal[25];
float gh(vec2 p){ return textureLod(uH, p/64.+.5, 0.).r; }
vec4 N(vec2 u){ return textureLod(uN,u,0.); }
float h1(float n){ return fract(sin(n*127.1+3.7)*43758.5453); }
float sat(float x){ return clamp(x,0.,1.); }
float eo(float x){ x=1.-sat(x); return 1.-x*x*x; }
float ex(float x){ return 1.-exp2(-9.*sat(x)); }
vec3 pal(int e,int i){ return uPal[e*5+i]; }
// 0 ink .. .25 deep .. .5 mid .. .75 main .. 1 hot, with slightly stepped bands
vec3 ramp(int e,float x){ x=sat(x)*4.; float f=min(floor(x),3.), g=smoothstep(.2,.8,x-f); int i=int(f); return mix(pal(e,i),pal(e,i+1),g); }
`;
const OUT = /* glsl */`
  a=sat(a); if(a<.003) discard; col=clamp(col,0.,uCalm<.9?1.:9.); gl_FragColor=vec4(col*a, a*(1.-add));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
const FRAG = /* glsl */`
varying float vAge,vK,vLf,vSeed,vPix; varying vec4 vP3,vP4; varying vec3 vW; varying float vG; flat varying int vS,vE;
`;
const INST = /* glsl */`
attribute vec4 a0,a1,a2,a3,a4;
${FRAG}
bool head(){ vAge=uT-a0.w; vLf=a2.x; vK=vAge/max(a2.x,1e-4); vS=int(a2.y+.5); vE=int(a2.z+.5); vSeed=a2.w; vP3=a3; vP4=a4; if(vAge<0.||vAge>=a2.x){ gl_Position=vec4(0.,0.,9.,1.); return false; } return true; }
`;

/* ---------- decals ---------- */
const DECAL_V = COMMON + INST + /* glsl */`
varying vec2 vP;
void main(){ if(!head()) return; vP=position.xy; float c=cos(a1.x), s=sin(a1.x); vec2 q=vP*a3.xy; // local y = forward
  vec3 w=vec3(a0.x+q.x*c+q.y*s, 0., a0.z-q.x*s+q.y*c); w.y=gh(w.xz)+a0.y+.03; vW=w; vG=w.y;
  vec4 mv=viewMatrix*vec4(w,1.); float L=max(.5,length(mv.xyz)); vPix=L*uPx*clamp(sqrt(L/max(.1,cameraPosition.y-w.y)),1.,3.); mv.xyz*=1.-(.03+.004*L)/L; gl_Position=projectionMatrix*mv; }`;
const DECAL_F = COMMON + FRAG + /* glsl */`
varying vec2 vP;
float ln(float d,float w,float px){ return 1.-smoothstep(w-px,w+px,abs(d)); }
void main(){
  vec2 p=vP; float r=length(p), an=atan(p.x,p.y+1e-6), k=vK, px=vPix/vP3.x, a=0., add=0.; vec3 col=vec3(0.); float left=vLf-vAge;
  float ua=an/TAU+.5;
  if(vS==0){ // shock ring: vP3.z thickness, vP3.w start radius, vP4.x 0 = constant speed (gameplay shockwave)
    bool cs=vP4.x<.5; float e=cs?k:ex(k), kk=cs?k*.45:k; float rr=mix(vP3.w,.94,e); float wob=(N(vec2(ua*3.,vSeed)).r-.5)*.02; float d=r-rr-wob; float th=vP3.z*(1.-.75*kk);
    float body=smoothstep(-th,0.,d)*smoothstep(px+.006,-px,d); float br=N(vec2(ua*4.+vSeed,r*2.2-k*.6)).r;
    float cut=smoothstep(kk*1.25-.32,kk*1.25-.12,br*.75+body*.45); float x=.35+.65*smoothstep(-th*.55,-.004,d);
    x*=1.-(cs?.0:.62*sqrt(kk)); if(vE>2) x=min(x,mix(.70,.56,kk)); if(vE==2) x=min(x,.72); col=ramp(vE,x); a=pow(body,1.4)*cut*smoothstep(1.,cs?.9:.7,k); add=vE==2?0.:(cs?.1:.35);
    float ink=smoothstep(.03,.0,abs(d-.012))*.5*smoothstep(.5,.0,kk)*step(0.,d); if(vE!=2){ col=mix(col,pal(vE,0),ink*(1.-body)); a=max(a,ink*.55); }
  } else if(vS==1){ // ground crack
    float open=eo(vAge/.09), best=0., hot=0.; float n=11.; float s=ua*n+vSeed*7.;
    for(float o=-1.;o<=1.;o++){ float id=mod(floor(s)+o,n); float len=.45+.52*h1(id+vSeed*13.); len*=open; float c0=floor(s)+o+.5+(h1(id+vSeed*3.)-.5)*.6; float wv=(N(vec2(r*.9+id*.31,id*.17+vSeed)).r-.5)*1.1+(N(vec2(r*2.2,id*.23)).a-.5)*.22; float d=abs(s-c0-wv*smoothstep(.02,.4,r))*TAU/n*max(r,.04);
      float w=.042*pow(max(0.,1.-r/max(len,.01)),.8)*(.55+.6*h1(id*3.1)); best=max(best,smoothstep(w+px,w-px*.5,d)*step(r,len)); hot=max(hot,exp(-d*22.)*max(0.,1.-r/max(len,.01))); }
    float plate=smoothstep(.15,.04,N(p*.36+vSeed).b)*smoothstep(.55,.15,r)*open; best=max(best,plate*.9);
    float cool=exp(-vAge*3.6); col=mix(pal(vE,0)*.8,ramp(vE,.35+.65*cool),sat(cool*1.3)); a=best*.82*smoothstep(1.,.72,k); add=cool*.35;
    float glow=hot*cool*.8+exp(-r*5.)*cool*.7; float shade=smoothstep(.62,.0,r)*.3*smoothstep(1.,.5,k);
    vec3 gc=ramp(vE,.5+.3*cool); float ga=sat(glow)*.75; col=mix(mix(vec3(.12,.05,.03),gc,sat(cool*1.6)),col,best); a=max(a,max(ga,shade));
  } else if(vS==2){ // radial brush strokes
    float n=vP3.z; float s=ua*n+vSeed*5.; float id=floor(s), f=fract(s)-.5; float h=h1(id+vSeed*11.), h2=h1(id*2.3+vSeed*5.); f+=(h2-.5)*.35;
    float go=ex(k*1.1); float r1=mix(.2,.62+.36*h,go), r0=mix(.08,r1*.93,pow(sat(k*1.25),1.6)); float t=(r-r0)/max(.001,r1-r0);
    float w=(.1+.17*h2)*pow(sat(t),.55)*sqrt(sat(1.02-t))*1.7; float br=N(vec2(r*.35+id*.37,f*.9+id*.13)).r; float e=smoothstep(w,w*.7-.01,abs(f)+(.5-br)*.12)*step(0.,t)*step(t,1.);
    e*=smoothstep(k*1.1-.3,k*1.1,N(vec2(r*.8+id*.37,f*.5+id*.13)).r+.12); float inky=step(.68,h1(id*4.7+vSeed)); col=mix(ramp(vE,.45+.5*t*(1.-k*.6)),pal(vE,0),inky); a=e; add=mix(.25,0.,inky);
  } else if(vS==3||vS==4){ // element fields
    float open=1.-pow(1.-sat(vAge/.45),3.)*(1.+1.2*sat(vAge/.45)); float out1=sat(left/.55); r/=max(.02,open); px/=max(.02,open); float t=vAge;
    if(r>1.02) discard; float L=0.; vec2 q=p/max(.02,open); float P=max(px,.0012);
    if(vS==3){
      L=max(L,ln(r-.925,.010,P)); L=max(L,ln(r-.885,.0035,P)*.8); L=max(L,ln(r-.50,.005,P)); L=max(L,ln(r-.215,.006,P));
      float a2=an+t*.16, sg=TAU/16.; float id=floor(a2/sg); float f=(fract(a2/sg)-.5)*sg*r; float lg=mod(id,2.)<.5?1.:.62; float y=(r-.535)/(.32*lg);
      float curl=.018*sin(y*6.)*(1.-lg)*2.; float ray=step(0.,y)*step(y,1.)*smoothstep(P,-P,abs(f-curl)-.052*(1.-y)*lg); float hol=smoothstep(P,-P,abs(f-curl)-.030*(.72-y)*lg)*step(.05,y)*step(.9,lg); L=max(L,ray*(1.-hol*.85));
      float a3=an-t*.22; for(float i=0.;i<3.;i++){ float wv=.29+i*.058+.017*sin(a3*9.+i*1.1)+.006*sin(a3*18.+t*2.); L=max(L,ln(r-wv,.0045+.002*(1.-i),P)*(1.-i*.2)); }
      float dn=48.; float df=(fract(a2/TAU*dn)-.5)*TAU/dn*r; L=max(L,smoothstep(P,-P,length(vec2(df,r-.963))-.0065)*.9);
      float core=smoothstep(P,-P,r-.075-.02*sin(an*8.+t)); L=max(L,core*.9);
      vec2 fw=vec2(N(q*.5+t*.05).r,N(q*.5-t*.04+.4).r)*.22; float ce=N(q*.62+fw+vec2(t*.02,-t*.05)+vSeed).b; float ca=smoothstep(.16,.02,ce); float pu=(r-fract(t*.85)*1.15)*9.; float pulse=exp(-pu*pu);
      float lick=N(vec2(ua*5.+t*.05,r*1.3-t*.55)).r; float rim=smoothstep(.72,.95,r+lick*.18-.06);
      col=mix(pal(0,1)*.9,pal(0,2),smoothstep(.1,.8,r*.55+ca*.35+lick*.2)); a=.20+.24*rim+.15*ca+.14*pulse; col+=pal(0,3)*(ca*.40*(.4+lick)+pulse*.35);
      a*=smoothstep(1.0,.955,r+(lick-.5)*.05); add=.18;
      float lk=.75+.25*sin(t*3.+r*8.)+pulse*.9; col=mix(col,pal(0,3)*lk+pal(0,4)*pulse*.4,L); a=max(a,L*.95);
    } else {
      float sc=.925+.014*sin(an*20.+t*1.4); L=max(L,ln(r-sc,.009,P)); L=max(L,ln(r-.865-.006*sin(an*20.-t),.003,P)*.8); L=max(L,ln(r-.47,.0045,P)*.9); L=max(L,ln(r-.18,.005,P));
      for(float i=0.;i<2.;i++){ float n=6.; float s=an*n/TAU+(r-.47)*(1.5+i*.45)+t*.07*(1.+i)+i*.5; float f=(fract(s)-.5)/n*TAU*r; float y=(r-.49)/(.35-.10*i); float w=.030*(1.-y)*(1.-.45*i); L=max(L,step(0.,y)*step(y,1.)*smoothstep(P,-P,abs(f)-w)*(1.-i*.35)); }
      { float n=6.; float s=(an-t*.12)/TAU*n; vec2 b=vec2((fract(s)-.5)/n*TAU*.33,r-.315); float dr=length(b)-.040; float tp=max(abs(b.x)-(.095-b.y)*.52,-b.y); float dd=min(dr,b.y>.018?tp:1.); L=max(L,ln(dd,.0045,P)); L=max(L,smoothstep(P,-P,length(b-vec2(.010,-.006))-.012)*.8); }
      vec2 fw=vec2(N(q*.45+t*.03).r,N(q*.45-t*.035+.4).r)*.3; float ce=N(q*.55+fw+vec2(-t*.02,t*.03)+vSeed).b; float ca=smoothstep(.13,.02,ce); float pu=(r-fract(t*.55)*1.15)*11.; float pulse=exp(-pu*pu);
      float rim=smoothstep(.6,.95,r); col=mix(pal(1,1),pal(1,2),smoothstep(.0,.9,r*.55+ca*.55)); a=.34+.22*rim+.12*ca+.10*pulse; col+=pal(1,3)*(ca*.34+pulse*.3); a*=smoothstep(P*2.,-P*2.,r-sc-.012); add=.10;
      float lk=.8+.2*sin(t*2.+r*7.)+pulse*.8; col=mix(col,pal(1,3)*lk*1.05,L); a=max(a,L*.80);
    }
    if(out1<1.){ float m=N(q*.8+vSeed).r*.85+.12-(1.-out1); col=mix(pal(vE,3),col,smoothstep(0.,.10,m)); a*=smoothstep(-.02,.04,m); }
    col+=pal(vE,3)*exp(-vAge*7.)*.7*uCalm;
  } else if(vS==5){ // light spill
    float g=pow(sat(1.-r),2.); col=ramp(vE,vP3.z); a=g*vP3.w*smoothstep(1.,.0,k)*smoothstep(0.,.02,vAge+.012); add=.75;
  } else if(vS==6){ // swap emblem on the ground
    float o=ex(k*1.3); float q=r/mix(.35,1.,o); float P=px*1.2; float L=ln(q-.9,.022*(1.-k)+.004,P); L=max(L,ln(q-.79,.006,P)); float a2=an+(1.-o)*2.2;
    float n=vE==1?8.:12.; float f=(fract(a2/TAU*n)-.5)/n*TAU*q; float y=(q-.52)/.24; float w=vE==1?.055*sin(3.14*sat(y)):.075*(1.-y); L=max(L,step(0.,y)*step(y,1.)*smoothstep(P,-P,abs(f)-w)); L=max(L,ln(q-.44,.014,P));
    float fill=smoothstep(.95,.3,q)*.35; float br=N(vec2(ua*2.+vSeed,q)).r; float ds=smoothstep(k*1.3-.45,k*1.3-.2,br); col=mix(ramp(vE,.35),ramp(vE,.95-.45*k),L); a=max(L,fill*step(q,.9))*ds; add=.25;
  } else if(vS==7){ // something is about to dig out here
    float sp=an*3.+r*7.+vAge*9.; float br=N(vec2(ua*2.,r*1.2+vAge*.9)).r; float arm=smoothstep(.15,.75,sin(sp)*.5+.5+(br-.5)*.7); float in1=eo(vAge/.25)*smoothstep(1.,.85,k); float edge=smoothstep(.95,.7,r+(br-.5)*.25);
    float hole=smoothstep(.42*k+.1,.05,r); col=mix(vec3(.30,.16,.09),vec3(.95,.76,.5),arm*.55*(1.-hole)); a=edge*in1*(.35+.4*(1.-arm))+hole*in1*.6; float rg=ln(r-.86,.018,px)*in1; col=mix(col,pal(3,2),rg); a=max(a,rg*.9);
  } else if(vS==8){ // wet splash
    float br=N(p*.38+vSeed).r*.6+N(vec2(ua*3.,vSeed)).a*.4; float g=ex(vAge/.25); float e=(.52+.42*br)*g; float d=r-e; float dry=smoothstep(.35,1.,k); float m=smoothstep(px,-px*2.,d+dry*.6*N(p*.9).r); float rim=smoothstep(-.07,-.01,d)*m; float sp=smoothstep(.62,.72,N(p*.6+vAge*.03).r);
    col=mix(pal(vE,1)*1.1,pal(vE,2),.35+rim*.6+.25*sp); col+=pal(vE,3)*rim*.5*(1.-dry); a=m*(.62+.3*rim)*(1.-dry*.6); add=0.;
  } else { // telegraphs, metric distance d (<0 inside), f = fill coordinate 0..1
    vec2 m=p*vP3.xy; float rm=length(m), W=vPix, d, f; float R0=vP3.z, B=vP3.w;
    if(vS==10){ d=rm-R0; f=rm/R0; } else if(vS==11){ d=max(rm-R0,(R0-B)-rm); f=(rm-R0+B)/B; }
    else if(vS==12){ vec2 q=abs(m)-vec2(B*.5,R0*.5); d=max(q.x,q.y); f=m.y/R0+.5; }
    else { float ha=B*.5; vec2 q=vec2(abs(m.x),m.y); float sd=dot(q,vec2(cos(ha),-sin(ha))); d=max(rm-R0,sd); f=rm/R0; }
    float in1=eo(vAge/.14), fin=smoothstep(.11,.0,left), fo=sat(left/.05); vec3 C=vP4.rgb; vec3 dark=C*C*.16; float lw=max(.055,W*1.6);
    float inside=smoothstep(W,-W,d); float edge=smoothstep(W,-W,abs(d+lw)-lw); float ot=smoothstep(W,-W,abs(d-lw*.45)-lw*.75)*(1.-inside);
    float g=k; float fillm=smoothstep(W*1.5/R0,-W*1.5/R0,f-g)*inside; float front=(1.-smoothstep(0.,max(.05,2.*W)/R0*1.4,abs(f-g)))*inside;
    float st=vS==12?abs(fract((m.y-abs(m.x)*.8)*.55-vAge*1.1)-.5)*2.:abs(fract(f*3.-vAge*.9)-.5)*2.; float str=smoothstep(.72,.86,st)*(1.-fillm);
    col=C; a=inside*(.36+.12*smoothstep(.75,1.,1.+d/max(.4,R0*.4)))+str*inside*.14; a=mix(a,.74,fillm); col=mix(col,C*1.12+vec3(.06,.01,.01),fillm);
    col=mix(col,vec3(1.35,1.2,1.05),front*.85); a=max(a,front*.85); col=mix(col,vec3(1.25,1.1,1.),edge); a=max(a,edge*.97); col=mix(col,dark,ot); a=max(a,ot*.7);
    col=mix(col,C*1.5+vec3(.35,.22,.12),fin*inside*.85*uCalm); a=max(a,fin*inside*.8); a*=in1*fo; add=0.;
  }
  ${OUT} }`;

/* ---------- shells: one grid bent into crescents, crowns, pillars, domes, helices ---------- */
const SHELL_V = COMMON + INST + /* glsl */`
varying vec2 vU; varying float vF,vC;
vec3 qr(vec4 q,vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
void main(){ if(!head()) return; float u=position.x, v=position.y, k=vK; vU=vec2(u,v); vec3 p, n; float A=u*TAU;
  if(vS==0){ float w=pow(max(0.,sin(3.14159*u)),.75); float W=a3.z*w; float R0=a3.x*(.9+.12*eo(k)); float an=(u-.5)*a3.y*a4.x; float r=R0*(1.-W*(1.-v)); p=vec3(sin(an)*r,(v-1.)*W*R0*.55,cos(an)*r); n=vec3(0.,1.,0.); }
  else if(vS==1){ float g=ex(vAge/.32); float e=eo(vAge/.16)*(1.-.55*k*k); float r=a3.x*mix(.25,1.,g)*(.62+.38*pow(v,1.6)+.10*k*v); p=vec3(sin(A)*r,v*a3.y*e,cos(A)*r); n=normalize(vec3(sin(A),-.5,cos(A))); }
  else if(vS==2){ float r=a3.x*(1.+a3.z*v)*mix(.4,1.,ex(k*2.))*(1.-.7*smoothstep(.35,1.,k)); p=vec3(sin(A)*r,v*a3.y*eo(vAge/.1+.2),cos(A)*r); n=vec3(sin(A),0.,cos(A)); }
  else if(vS==3){ float r=a3.x*mix(.2,1.,ex(k)); float B=v*1.5708; n=vec3(sin(A)*cos(B),sin(B),cos(A)*cos(B)); p=n*r*vec3(1.,a3.y,1.); }
  else { float an=u*TAU*a3.z+a4.x*TAU+vAge*a4.y; float r=a3.x*(1.-.45*u*a4.z); p=vec3(sin(an)*r,(u*a3.y)+(v-.5)*a3.w*sin(3.14159*u),cos(an)*r); n=vec3(sin(an),0.,cos(an)); }
  vec3 w=a0.xyz+qr(a1,p); n=qr(a1,n); vC=1.; if(vS==4||(vS==2&&a4.x<.5)){ float fr=dot(normalize(cameraPosition.xz-a0.xz+1e-4),p.xz)/max(.05,length(p.xz)); vC=mix(1.,smoothstep(.10,-.45,fr),smoothstep(.25,.6,p.y)); } if(vS==1&&a3.x>2.){ float fr=dot(normalize(cameraPosition.xz-a0.xz+1e-4),p.xz)/max(.05,length(p.xz)); vC=mix(1.,smoothstep(.35,-.25,fr),smoothstep(.15,.6,p.y)); } vW=w; vG=w.y-gh(w.xz); vec4 mv=viewMatrix*vec4(w,1.); vPix=-mv.z*uPx; vF=abs(dot(normalize(cameraPosition-w),n)); gl_Position=projectionMatrix*mv; }`;
const SHELL_F = COMMON + FRAG + /* glsl */`
varying vec2 vU; varying float vF,vC;
void main(){ float u=vU.x,v=vU.y,k=vK,a=0.,add=.3; vec3 col=vec3(0.); float gs=smoothstep(.0,.22,vG);
  if(vS==0){ // crescent. vP3.w style: 0 blade, 1 ink outline
    float life=vLf, sw=min(.085,life*.32); float tu=vAge-(u*.8+(1.-v)*(1.-v)*.3)*sw; if(tu<0.) discard; float au=sat(tu/(life-sw)); float fr=exp(-tu*42.);
    vec2 q=vec2(u*1.15-vAge*1.5+vSeed,v*.72+vSeed*3.); float n=N(q).g*.72+N(q*vec2(1.9,2.3)).g*.28; float tip=smoothstep(0.,.10,u)*smoothstep(0.,.06,1.-u);
    if(vP3.w<.5){ float e=v*.80+(n-.5)*.95+.10-(1.-tip)*.5; float th=mix(-.12,1.32,pow(au,1.25)); float m=e-th; a=smoothstep(0.,.07,m);
      float x=.24+.30*smoothstep(.05,.75,m*.5+v*.55)+.30*smoothstep(.42,.86,v+(n-.5)*.5); col=ramp(vE,min(x,.80)); float inkm=smoothstep(.36,.28,n)*smoothstep(.92,.5,v); col=mix(col,pal(vE,0),inkm*.82);
      float edge=smoothstep(.84,.95,v)*(1.-smoothstep(.25,.75,au)); col=mix(col,pal(vE,4),edge); col=mix(col,pal(vE,4)*1.2,fr*fr*uCalm*smoothstep(.1,.6,v)); a=max(a,edge*tip); a*=mix(.65,1.,smoothstep(.0,.5,v)); add=.05+.25*edge; }
    else { float th=mix(-.1,1.,pow(au,.8)); a=smoothstep(th,th+.12,n)*tip*smoothstep(0.,.3,v)*smoothstep(1.,.7,v)*.92; col=mix(pal(vE,0),pal(vE,4),fr); add=0.; }
    gs=smoothstep(-.02,.1,vG);
  } else if(vS==1){ // liquid / sand crown
    float n1=N(vec2(u+vSeed,vSeed*.7+k*.05)).r, n2=N(vec2(u*2.+vSeed,.3+vSeed)).r; float top=.18+.80*smoothstep(.15,.95,n1*.7+n2*.3); if(vE==1){ float tg=.5+.5*sin(u*TAU*9.+n1*9.+vSeed*40.); top=.20+.38*n1+.42*tg*sqrt(tg)*(.35+n2); } top*=mix(1.,.62,k); float d=top-v; if(d<0.) discard;
    float br=vE==2?N(vec2(v*.45-vAge*.9+vSeed,u)).g:N(vec2(u*2.+vSeed,v*.5-vAge*1.2)).r*.6+N(vec2(v*.3-vAge*.8+vSeed,u)).g*.4; float rim=smoothstep(.10,.03,d); float hole=smoothstep(k*1.35-.45,k*1.35-.25,br*.8+(1.-v)*.12);
    if(vE==2){ col=mix(pal(2,1),pal(2,3),smoothstep(.25,.75,br+rim*.25)); a=(.72+.2*rim)*hole*smoothstep(1.,.55,k); add=0.; }
    else { float sp=smoothstep(.62,.70,br); col=mix(ramp(vE,.30),ramp(vE,.55),smoothstep(.2,.7,br+v*.3)); col=mix(col,ramp(vE,.86),max(rim,sp*.55)); a=(.55+.18*(1.-vF)+.4*rim+.15*sp)*hole*smoothstep(1.,.6,k); add=.12; }
    a*=vP4.w; gs=smoothstep(0.,.05,vG);
  } else if(vS==2){ // light pillar
    float br=N(vec2(v*.35-vAge*1.6+vSeed,u*2.)).g; float body=pow(vF,1.6); float up=pow(max(0.,1.-v),1.3); float fl=.8+.2*sin(vAge*55.); a=body*up*(.45+.75*smoothstep(.35,.75,br))*smoothstep(1.,.35,k)*vP3.w*fl; float hc=body*smoothstep(.55,.0,k)*smoothstep(.35,.7,br); col=ramp(vE,.36+.36*body+.24*hc); add=.35; gs=1.;
  } else if(vS==3){ // shock dome
    float fz=pow(max(0.,1.-vF),2.6); float br=N(vec2(u*4.,v*1.2-k*.5)).r; a=fz*smoothstep(1.,.2,k)*vP3.z*smoothstep(k*.9-.2,k*.9+.1,br+.1); col=ramp(vE,.80-.42*k); add=.4;
  } else { float t=smoothstep(0.,.25,k)*smoothstep(1.,.6,k); float br=N(vec2(u*1.8-vAge*1.6,v*.5+vSeed)).g; float ed=sin(3.14159*v); float wv=smoothstep(.0,.25,u)*smoothstep(1.,.55,u); a=smoothstep(.42,.62,br*.6+ed*.45)*wv*t*vP4.w; col=ramp(vE,.5+.45*ed*br+.1); add=.4; gs=1.; }
  if(vS!=0) a*=smoothstep(.6,2.6,vPix/uPx); a*=gs*vC; ${OUT} }`;

/* ---------- sprites: big camera-facing shapes ---------- */
const SPRITE_V = COMMON + INST + /* glsl */`
varying vec2 vP; varying vec3 vR,vUp,vFw;
void main(){ if(!head()) return; vP=position.xy; float c=cos(a1.x),s=sin(a1.x); vec2 q=vec2(vP.x*c-vP.y*s,vP.x*s+vP.y*c)*a3.xy; vec4 mv=viewMatrix*vec4(a0.xyz,1.); mv.xy+=q; vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
  vR=rt; vUp=up; vFw=cross(rt,up); vW=a0.xyz+rt*q.x+up*q.y; vG=vW.y-gh(vW.xz); vPix=-mv.z*uPx; float pull=min(a1.y,-mv.z*.5); mv.xyz*=1.-pull/max(.1,length(mv.xyz)); gl_Position=projectionMatrix*mv; }`;
const SPRITE_F = COMMON + FRAG + /* glsl */`
varying vec2 vP; varying vec3 vR,vUp,vFw;
float ast(vec2 p,vec2 s){ p=abs(p)/max(s,vec2(.001)); return sqrt(p.x)+sqrt(p.y); }
vec2 rot(vec2 p,float a){ float c=cos(a),s=sin(a); return vec2(p.x*c-p.y*s,p.x*s+p.y*c); }
void main(){ vec2 p=vP; float r=length(p),k=vK,a=0.,add=.4,px=vPix/vP3.x; vec3 col=vec3(0.); float an=atan(p.y,p.x+1e-6), left=vLf-vAge, gs=smoothstep(-.02,.12,vG);
  if(vS==0){ // impact flash: overexposed disc for ~2 frames, then a star that thins out
    float z=1.-pow(k,.7); float w=mix(.62,.16,ex(k*1.4)), lg=.55+.45*ex(k*3.); float s1=ast(p,vec2(.98*lg,w*z+.01)), s2=ast(p,vec2(w*z*.9+.01,.72*lg)), s3=ast(rot(p,.785),vec2(.5*z,.5*z)); float e=1.-min(min(s1,s2),s3);
    float disc=smoothstep(.34,.26,r+k*3.2)*uCalm; float body=smoothstep(.0,.05,e); col=ramp(vE,.36+.75*smoothstep(.0,.42,e)); col=mix(col,pal(vE,4)*1.3,max(disc,smoothstep(.3,.6,e))); a=max(body,disc)*smoothstep(1.,.75,k);
    float ol=smoothstep(-.10,.0,e)*(1.-body)*smoothstep(1.,.3,k)*.6; col=mix(col,pal(vE,0),step(.001,ol)*(1.-max(body,disc))); float halo=exp(-r*5.)*(1.-k)*.35*smoothstep(1.,.8,r); if(body+disc+ol<.02) col=ramp(vE,.55); a=max(max(a,ol),halo); add=.25;
  } else if(vS==1){ // blazing sun. radius of the ball in quad units: vP3.z, surface detail vP3.w
    float B=vP3.z, t=vAge, q=r/B, ua=an/TAU+.5;
    float f1=N(vec2(ua*3.+t*.05,q*.42-t*.75+vSeed)).r, f2=N(vec2(ua*6.-t*.08,q*.7-t*1.25)).a; float fl=f1*.65+f2*.35; float h=(q-1.)*B/(1.-B); // 0 at surface, 1 at quad edge
    float tong=fl-.18-h*1.25; float fo=smoothstep(0.,.05,tong)*step(1.,q); float halo=pow(sat(1.-h),3.)*.38*step(1.,q);
    col=mix(ramp(0,.52),ramp(0,.30+.62*smoothstep(.0,.42,tong)),fo); a=max(fo*.96,halo); add=mix(.7,.15,fo);
    if(q<1.){ float z=sqrt(max(0.,1.-q*q)); vec3 n=vR*p.x/B+vUp*p.y/B+vFw*z; float c=cos(t*1.3),s=sin(t*1.3); n.xz=mat2(c,-s,s,c)*n.xz; vec2 uv=n.xy*.33+n.z*vec2(.21,.13)+vSeed; vec2 wq=vec2(N(uv*.8+t*.06).r,N(uv*.8+.37-t*.05).r)*.32; float ce=N(uv*vP3.w+wq).b, nn=N(uv*1.4+wq-t*.07).r;
      float ve=smoothstep(.20,.0,ce); col=ramp(0,.50+.20*z-.34*(1.-nn)*(1.-z*.3)+.42*ve); col=mix(col,pal(0,3),smoothstep(.5,.0,z)*.8); float ink=smoothstep(.36,.28,nn)*smoothstep(.15,.45,z)*(1.-ve); col=mix(col,mix(pal(0,1),pal(0,0),.65),ink*.8); a=1.; add=0.; }
    a*=smoothstep(0.,.05,left); gs=smoothstep(-.07,.05,vG);
  } else if(vS==2||vS==3){ // bubble projectile / shield
    float B=vP3.z, q=r/B, t=vAge; float ip=smoothstep(px/B,-px/B,q-1.); float z=sqrt(max(0.,1.-q*q)); vec2 n=p/B; vec2 nd=n/max(length(n),1e-3); float sw=N(n*.28+vec2(t*.05,-t*.12)+z*.12).r;
    float fz=pow(max(0.,1.-z),vS==2?1.6:2.4);
    if(vS==2){ col=mix(ramp(vE,.30),ramp(vE,.62),smoothstep(.35,.7,sw+fz*.3)); a=.52+.45*fz; float rim=smoothstep(.86,.90,q)*smoothstep(1.,.97,q); col=mix(col,ramp(vE,.80),rim*.9); float ol=smoothstep(.955,.975,q); col=mix(col,pal(vE,0),ol*.9); a=max(a,ol*.9);
      float hl=smoothstep(.20,.16,length((n-vec2(-.42,.46))*vec2(1.,1.5)))+smoothstep(.08,.05,length(n-vec2(-.12,.66)))+.55*smoothstep(.05,.0,abs(length(n)-.74))*smoothstep(.5,.9,dot(nd,vec2(.6,-.8))); col=mix(col,vec3(1.8,1.7,1.7),sat(hl)); a=max(a,sat(hl)*.95); a*=ip; add=0.;
      float halo=exp(-max(0.,q-1.)*6.)*.35*smoothstep(1.,.8,r); if(ip<.5){ col=ramp(vE,.5); a=max(a,halo); add=.3; } }
    else { float in1=eo(t/.25), o=sat(left/.35); float wv=smoothstep(.06,.0,abs(fract(n.y*2.2+.16*sin(n.x*5.+t*1.6)+t*.18)-.5)-.02)*.45; float rim=smoothstep(.80,.97,q); float fl=exp(-t*6.); col=mix(ramp(vE,.5),ramp(vE,.82),rim); a=(fz*.62+wv*(.25+fz)*.55+fl*.35)*ip; float gl=smoothstep(.5,.95,dot(nd,vec2(-.6,.8)))*smoothstep(.80,.84,q)*smoothstep(.93,.89,q); col=mix(col,vec3(1.9,1.9,1.7),gl); a=max(a,gl*.8*ip); a*=in1*smoothstep(1.-o,1.-o+.15,sw+.1)*mix(.42,1.,exp(-max(0.,t-.2)*7.)); add=.25; gs=smoothstep(-.05,.3,vG); }
  } else if(vS==4){ // energy orb
    float c=smoothstep(.17,.05,length(p-vec2(-.05,.06))); vec2 rp=rot(p,vAge*2.); float st=smoothstep(.0,.12,1.-min(ast(rp,vec2(.62,.09)),ast(rp,vec2(.09,.62)))); float ol=smoothstep(.27,.24,r); col=mix(ramp(vE,.5),ramp(vE,.36),ol); a=max(exp(-r*4.2)*.6*smoothstep(1.,.7,r),ol*.95); col=mix(col,pal(vE,3),smoothstep(.235,.205,r)); col=mix(col,pal(vE,4),max(c,st)); a=max(a,st); add=.3; gs=1.;
  } else if(vS==5){ // FULL BLOOM flower opening
    float o=ex(k*1.5); float an3=an+(1.-o)*1.3; float g=smoothstep(.12,.55,k);
    for(float i=0.;i<2.;i++){ float n=8.; float sc=(i<.5?.96:.60)*o; float f=(fract(an3/TAU*n+i*.5)-.5)/n*TAU; float y=r/max(.01,sc); float w=.66*pow(max(0.,sin(3.14159*pow(sat(y),1.35))),.8); float d=abs(f)*min(1.,y*1.6+.1)*2.2-w; float m=smoothstep(.02,-.03,d)*step(y,1.); float edge=smoothstep(-.12,-.02,d)*m; float vein=smoothstep(.035,.0,abs(f)*y*1.6)*smoothstep(.95,.3,y)*m; float br=N(vec2(y*.8+i*.3+vSeed,f*2.)).g; float dis=smoothstep(k*1.3-.45,k*1.3-.28,br*.7+(1.-abs(y-.6))*.3);
      vec3 c=mix(ramp(1,.38+.34*y+i*.18),ramp(0,.52+.30*y+i*.12),sat(g*1.4+y*.5-.35)); c=mix(c,mix(pal(1,4),pal(0,4),g),max(edge*.85,vein*.6)); float ma=m*dis*(.80+.20*edge); col=mix(col,c,ma); a=max(a,ma); }
    float cr=smoothstep(.12*o,.09*o,r)*(1.-smoothstep(.5,.9,k)); col=mix(col,mix(pal(0,3),pal(0,4),.5),cr); a=max(a,cr); float fl=exp(-vAge*30.)*smoothstep(.75,.0,r)*uCalm; col=mix(col,pal(1,4),fl); a=max(a,fl); a*=smoothstep(1.,.7,k); add=.12;
  } else if(vS==6){ col=ramp(vE,vP3.z); a=pow(sat(1.-r),2.2)*vP3.w*smoothstep(1.,0.,k); add=.8; gs=1.;
  } else if(vS==7){ float rr=mix(.15,.92,ex(k*1.1)); float d=r-rr; float th=.20*(1.-k)*(1.-k)+.012; float br=N(vec2(an/TAU*3.+vSeed,r-k)).r; a=smoothstep(-th,0.,d)*smoothstep(px*1.5+.006,0.,d); a=pow(a,1.5)*smoothstep(k*1.2-.35,k*1.2-.15,br)*smoothstep(1.,.7,k); col=ramp(vE,.45+.55*smoothstep(-th*.4,0.,d)); add=.35;
  } else if(vS==8){ // sun rays burst
    float s=an/TAU*18.+vAge*.35; float id=mod(floor(s),18.), f=abs(fract(s)-.5); float len=(.45+.5*h1(id+vSeed*7.))*ex(k*2.)+.01; float w=.46*(1.-r/len)*(.4+.6*h1(id*3.)); float m=smoothstep(w,w-.12,f)*step(r,len); a=m*(1.-r/len)*.75*smoothstep(1.,.3,k)*vP3.w; col=ramp(vE,.95-.5*r-.3*k); a=max(a,exp(-r*7.)*(1.-k)*.8*vP3.w); add=.55; gs=1.;
  } else if(vS==9){ // crit cut
    float o=ex(k*3.)+.01; float w=.085*(1.-k)*(1.-k)+.004; float f=1.-(pow(abs(p.x)/o,1.6)+abs(p.y)/w); a=smoothstep(0.,.25,f); float ol=smoothstep(-.5,-.1,f)*(1.-a)*(1.-k)*.7*step(abs(p.x),o*.9); col=mix(pal(vE,0),mix(ramp(vE,.3),pal(vE,4)*1.15,smoothstep(.12,.45,f)),a); a=max(a,ol); add=.2; gs=1.;
  } else { // billboard emblem
    float o=ex(k*1.6), z=mix(.3,1.,o); float q=r/z; float P=px*1.5; float L=1.-smoothstep(.02*(1.-k),.02*(1.-k)+P+.004,abs(q-.88)); float S0=0.;
    if(vE==1){ vec2 b=p/z; float dr=length(b-vec2(0.,-.14))-.33; float tip=(b.y>.02&&b.y<.62)?(abs(b.x)-(.62-b.y)*.5)*.9:1.; S0=smoothstep(P,-P,min(dr,tip)); float wv=b.y+.14+.05*sin(b.x*9.+vAge*8.); S0*=1.-.75*smoothstep(P,-P,abs(wv)-.025); S0*=1.-.8*smoothstep(P,-P,length(b-vec2(.10,-.30))-.06); }
    else { S0=smoothstep(P,-P,q-.27); float f=(fract((an+k*.8)/TAU*10.)-.5)/10.*TAU*q; float y=(q-.36)/.34; S0=max(S0,step(0.,y)*step(y,1.)*smoothstep(P,-P,abs(f)-.085*(1.-y))); }
    L=max(L,S0); a=L*smoothstep(k*1.4-.6,k*1.4-.4,N(p*.4+vSeed).r)*smoothstep(0.,.04,vAge+.02); col=ramp(vE,1.-.45*smoothstep(.0,.6,k)); add=.3; gs=1.; }
  float dc=vPix/uPx; a*=gs*(vS==1?smoothstep(.3,1.2,dc):vS==3?smoothstep(2.2,4.2,dc):vS==2||vS==4?1.:smoothstep(.9,3.2,dc)); ${OUT} }`;

/* ---------- particles ---------- */
const PART_V = COMMON + /* glsl */`
attribute vec4 b0,b1,b2,b3,b4,b5; varying vec2 vP; varying float vK,vAdd,vSd,vG,vD; varying vec3 vC0,vC1; flat varying int vS;
void main(){ float age=uT-b0.w; float L=b1.w; if(age<0.||age>=L){ gl_Position=vec4(0.,0.,9.,1.); return; } float k=age/L; vK=k; vP=position.xy; vC0=b3.rgb; vC1=b4.rgb; vAdd=b3.w; vS=int(b4.w+.5); vSd=b5.x; int m=int(b5.w+.5);
  vec3 p=b0.xyz,v; float d=max(b2.z,.05),g=b2.w;
  if(m==1){ p+=b1.xyz*k*k; v=b1.xyz*2.*k/L; } else if(m==2){ float A=b5.x+age*2.2; p+=vec3(sin(A)*b1.x,b1.y*age,cos(A)*b1.x); v=vec3(cos(A)*b1.x*2.2,b1.y,-sin(A)*b1.x*2.2); }
  else { float E=exp(-d*age); vec3 gg=vec3(0.,g/d,0.); p+=(b1.xyz+gg)*(1.-E)/d-gg*age; v=(b1.xyz+gg)*E-gg; }
  float gy=gh(p.xz); float size=mix(b2.x,b2.y,1.-(1.-k)*(1.-k)); if(m==3&&p.y<gy+size*.4){ p.y=gy+size*.4; v=vec3(0.); }
  vec4 mv=viewMatrix*vec4(p,1.); vD=-mv.z; vec2 q; if(b5.z>0.){ vec3 vv=mat3(viewMatrix)*v; float l=length(vv.xy); vec2 dr=l>1e-3?vv.xy/l:vec2(0.,1.); q=dr*vP.y*(size+l*b5.z)+vec2(-dr.y,dr.x)*vP.x*size; } else { float A=b5.x+b5.y*age, c=cos(A), s=sin(A); q=vec2(vP.x*c-vP.y*s,vP.x*s+vP.y*c)*size; }
  mv.xy+=q; vG=(p.y-gy)+(transpose(mat3(viewMatrix))*vec3(q,0.)).y; gl_Position=projectionMatrix*mv; }`;
const PART_F = COMMON + /* glsl */`
varying vec2 vP; varying float vK,vAdd,vSd,vG,vD; varying vec3 vC0,vC1; flat varying int vS;
void main(){ vec2 p=vP; float r=length(p),k=vK,a=0.,add=vAdd; vec3 col=mix(vC0,vC1,smoothstep(.1,.85,k)); float fade=smoothstep(1.,.65,k)*smoothstep(0.,.05,k+.03);
  if(vS==0){ a=pow(sat(1.-r),2.)*fade; a+=smoothstep(.34,.2,r)*fade; }
  else if(vS==1){ float t=p.y*.5+.5; float w=.75*pow(max(t,0.),1.4)*smoothstep(1.,.86,t)+.02; float d=abs(p.x)/w; a=smoothstep(1.,.55,d)*(1.-k*k*k); col=mix(col,vC0*1.5,smoothstep(.6,.1,d)*(1.-k)); }
  else if(vS==2){ float t=p.y*.5+.5; float b=N(vec2(p.y*.22+vSd,p.x*.09+vSd*.7)).g; float w=.85*pow(sat(t),.6)*sqrt(sat(1.-t))*1.9; a=smoothstep(w,w-.22,abs(p.x)+(.5-b)*.7)*smoothstep(k*1.15-.2,k*1.15,b+.15); }
  else if(vS==3){ float w=.52*sin(3.14159*pow(sat(p.y*.5+.5),1.35)); float fl=.35+.65*abs(cos(vSd*3.+k*11.)); float d=abs(p.x)/fl-w; a=smoothstep(.03,-.03,d)*fade; col*=.78+.5*smoothstep(-.25,-.02,d)+.25*step(0.,p.x); }
  else if(vS==4){ float hl=length(p-vec2(-.34,.36)); a=smoothstep(.10,.03,abs(r-.82))*.95+smoothstep(.85,.0,r)*.14+smoothstep(.17,.10,hl); a*=fade*step(k,.97); col=mix(col,vec3(1.7),smoothstep(.2,.1,hl)); }
  else if(vS==5){ float t=sat(p.y*.5+.5); float d=abs(p.x)-.93*t*sqrt(1.-t)*1.6; a=smoothstep(.05,-.06,d)*fade; col*=1.-.35*smoothstep(-.2,.0,d); col=mix(col,vC0*1.35,smoothstep(.22,.1,length(p-vec2(-.12,.42)))); }
  else if(vS==6){ vec2 u=p*.30+vSd*3.1; float n=N(u+vec2(0.,-k*.10)).r*.65+N(u*2.3).a*.35; float d=r+(.5-n)*.85+k*k*.55; a=smoothstep(.86,.62,d)*smoothstep(1.,.55,k)*vAdd*smoothstep(1.,.85,r); float lit=smoothstep(-.18,.12,dot(p,vec2(-.35,.8))+(n-.5)*1.5); col=mix(vC1,vC0,lit); add=0.; a*=smoothstep(-.02,.28,vG)*smoothstep(1.2,3.6,vD); }
  else if(vS==7){ vec2 q=abs(p); float f=1.-(sqrt(q.x)+sqrt(q.y)); float tw=.55+.45*sin(k*22.+vSd*9.); a=smoothstep(0.,.14,f)*fade*tw; col=mix(col,vC0*1.6,smoothstep(.2,.5,f)); }
  else if(vS==8){ float an=atan(p.y,p.x+1e-6); float e=.72+.14*sin(an*3.+vSd*5.)+.10*sin(an*5.-vSd*3.); a=smoothstep(.04,-.04,r-e)*smoothstep(1.,.8,k); col=mix(vC1,vC0,step(0.,p.y*.8-p.x*.5+.1*sin(vSd*9.))); }
  else { vec2 q=vec2(p.x,p.y+.2); float d=max(abs(q.x)*1.3+q.y*.6-.55,-q.y-.42); float gl=pow(abs(sin(vSd*4.+k*17.)),6.); a=smoothstep(.04,-.04,d)*fade*(.55+.45*gl); col=mix(col,vec3(2.6),sat(gl*.8+.4*smoothstep(-.12,-.02,d))); }
  ${OUT} }`;

export function createVFX(ctx) {
  const root = new THREE.Group(); root.name = 'vfx'; root.matrixAutoUpdate = false; ctx.scene.add(root);
  let T = 0;
  const hd = new Uint16Array(64 * 64), hTex = new THREE.DataTexture(hd, 64, 64, THREE.RedFormat, THREE.HalfFloatType); hTex.minFilter = hTex.magFilter = THREE.LinearFilter; hTex.needsUpdate = true;
  const palU = []; for (const p of PAL) for (const c of [p.ink, p.deep, p.mid, p.main, p.hot]) palU.push(new THREE.Vector3(...c));
  const U = { uT: { value: 0 }, uPx: { value: .001 }, uCalm: { value: 1 }, uN: { value: noiseTexture() }, uH: { value: hTex }, uPal: { value: palU } };
  let heightFn = null;
  /** Bake the terrain height so decals, dust and debris follow it. fn(x,z) -> y */
  function setGround(fn) { heightFn = fn; for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) hd[j * 64 + i] = THREE.DataUtils.toHalfFloat(fn ? THREE.MathUtils.clamp(fn(i + .5 - 32, j + .5 - 32) || 0, -8, 8) : 0); hTex.needsUpdate = true; }
  const gy = (x, z) => heightFn ? heightFn(x, z) || 0 : 0;
  const BL = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
  const mat = (vertexShader, fragmentShader, extra) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...U, ...extra }, side: THREE.DoubleSide, ...BL });
  const nop = () => {};
  const addMesh = (g, m, order) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; o.matrixAutoUpdate = false; o.userData.noOutline = true; o.raycast = nop; root.add(o); return o; };
  const grid = (nx, ny, x0, y0, x1, y1) => { const g = new THREE.InstancedBufferGeometry(), p = [], ix = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) p.push(x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny, 0); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; ix.push(a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1); } g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); return g; };

  /** Slot pool: 5 vec4 per instance. A handle packs slot + generation into one number, so stale handles are harmless. */
  let quiet = -1, own = false; // during a burst close-up only the burst's own effects may start
  class Pool {
    constructor(cap, geo, m, order) { this.cap = cap; this.d = new Float32Array(cap * 20); this.end = new Float64Array(cap).fill(-1); this.gen = new Uint32Array(cap); this.buf = new THREE.InstancedInterleavedBuffer(this.d, 20); this.buf.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < 5; i++) geo.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)); geo.instanceCount = 0; this.geo = geo; this.mesh = addMesh(geo, m, order); this.mesh.visible = false; }
    add(shape, e, x, y, z, life, sx, sy, p0 = 0, p1 = 0, o = null, delay = 0) {
      if (quiet > T && !own && life < 100) life = delay = 0;
      let s = 0, best = Infinity; for (let i = 0; i < this.cap; i++) { if (this.end[i] <= T) { s = i; break; } if (this.end[i] < best) { best = this.end[i]; s = i; } }
      const d = this.d, i = s * 20; d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = T + delay; d[i + 4] = d[i + 5] = d[i + 6] = 0; d[i + 7] = 1; d[i + 8] = life; d[i + 9] = shape; d[i + 10] = e; d[i + 11] = rnd(); d[i + 12] = sx; d[i + 13] = sy; d[i + 14] = p0; d[i + 15] = p1; d[i + 16] = d[i + 17] = d[i + 18] = d[i + 19] = 1; if (o) for (let j = 0; j < o.length; j++) d[i + 16 + j] = o[j];
      this.end[s] = T + delay + life; this.gen[s]++; this.buf.needsUpdate = true; return s + this.gen[s] * 256;
    }
    ok(h) { const s = h & 255; return this.gen[s] === (h - s) / 256 && this.end[s] > T; }
    rot(h, x, y = 0, z = 0, w = 1) { if (!this.ok(h)) return h; const i = (h & 255) * 20 + 4; this.d[i] = x; this.d[i + 1] = y; this.d[i + 2] = z; this.d[i + 3] = w; this.buf.needsUpdate = true; return h; }
    move(h, x, y, z) { if (!this.ok(h)) return; const i = (h & 255) * 20; this.d[i] = x; this.d[i + 1] = y; this.d[i + 2] = z; this.buf.needsUpdate = true; }
    set(h, o, v) { if (!this.ok(h)) return; this.d[(h & 255) * 20 + o] = v; this.buf.needsUpdate = true; }
    fade(h, sec) { if (!this.ok(h)) return; const s = h & 255, i = s * 20; if (this.end[s] <= T + sec) return; this.d[i + 8] = Math.max(.001, T - this.d[i + 3]) + sec; this.end[s] = T + sec; this.buf.needsUpdate = true; }
    kill(h) { if (this.ok(h)) { const s = h & 255; this.end[s] = -1; this.d[s * 20 + 8] = 0; this.buf.needsUpdate = true; } }
    tick() { let n = 0; for (let i = this.cap - 1; i >= 0; i--) if (this.end[i] > T) { n = i + 1; break; } this.geo.instanceCount = n; this.mesh.visible = n > 0; }
    clear() { this.end.fill(-1); this.d.fill(0); this.buf.needsUpdate = true; this.tick(); }
  }
  const decals = new Pool(72, grid(16, 16, -1, -1, 1, 1), mat(DECAL_V, DECAL_F), 10);
  const teles = new Pool(40, grid(16, 16, -1, -1, 1, 1), decals.mesh.material, 12); // warnings always draw over fields
  const shells = new Pool(56, grid(64, 10, 0, 0, 1, 1), mat(SHELL_V, SHELL_F), 14);
  const sprites = new Pool(96, grid(1, 1, -1, -1, 1, 1), mat(SPRITE_V, SPRITE_F), 18);

  // ---- particles: ring buffer. The dirty range survives until it has really been drawn.
  const PC = 3072, pd = new Float32Array(PC * 24), pbuf = new THREE.InstancedInterleavedBuffer(pd, 24); pbuf.setUsage(THREE.DynamicDrawUsage);
  const pg = grid(1, 1, -1, -1, 1, 1); for (let i = 0; i < 6; i++) pg.setAttribute('b' + i, new THREE.InterleavedBufferAttribute(pbuf, 4, i * 4)); pg.instanceCount = 0;
  const pm = addMesh(pg, mat(PART_V, PART_F), 16); let ph = 0, pMax = 0, pEnd = -1, dirtyLo = PC, dirtyHi = -1; pm.visible = false;
  pm.onAfterRender = () => { dirtyLo = PC; dirtyHi = -1; };
  function part(shape, x, y, z, vx, vy, vz, life, s0, s1, c0, c1, add, drag = 1, grav = 0, stretch = 0, spin = 0, mode = 0, delay = 0) { if (quiet > T && !own) return;
    const i = ph * 24; if (ph < dirtyLo) dirtyLo = ph; if (ph > dirtyHi) dirtyHi = ph; ph++; if (ph > pMax) pMax = ph; if (ph === PC) ph = 0;
    pd[i] = x; pd[i + 1] = y; pd[i + 2] = z; pd[i + 3] = T + delay; pd[i + 4] = vx; pd[i + 5] = vy; pd[i + 6] = vz; pd[i + 7] = life; pd[i + 8] = s0; pd[i + 9] = s1; pd[i + 10] = drag; pd[i + 11] = grav;
    pd[i + 12] = c0[0]; pd[i + 13] = c0[1]; pd[i + 14] = c0[2]; pd[i + 15] = add; pd[i + 16] = c1[0]; pd[i + 17] = c1[1]; pd[i + 18] = c1[2]; pd[i + 19] = shape; pd[i + 20] = rnd() * TAU; pd[i + 21] = spin; pd[i + 22] = stretch; pd[i + 23] = mode;
    if (T + delay + life > pEnd) pEnd = T + delay + life;
  }
  const cnt = n => ctx.quality === 'low' ? Math.ceil(n * .5) : n;

  // ---- ribbons: every trail lives in one buffer
  const RT = 24, RN = 26, rv = RT * RN * 2, rp = new Float32Array(rv * 3), rc = new Float32Array(rv * 4), ru = new Float32Array(rv * 2), rgeo = new THREE.BufferGeometry(), ri = [];
  for (let t = 0; t < RT; t++) for (let i = 0; i < RN - 1; i++) { const a = (t * RN + i) * 2; ri.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const rpa = new THREE.BufferAttribute(rp, 3).setUsage(THREE.DynamicDrawUsage), rca = new THREE.BufferAttribute(rc, 4).setUsage(THREE.DynamicDrawUsage), rua = new THREE.BufferAttribute(ru, 2).setUsage(THREE.DynamicDrawUsage);
  rgeo.setAttribute('position', rpa); rgeo.setAttribute('aC', rca); rgeo.setAttribute('aU', rua); rgeo.setIndex(ri);
  const rmesh = addMesh(rgeo, mat(COMMON + `attribute vec4 aC; attribute vec2 aU; varying vec4 vC; varying vec2 vU; varying float vG,vD; void main(){ vC=aC; vU=aU; vG=position.y-gh(position.xz); vec4 mv=viewMatrix*vec4(position,1.); vD=-mv.z; gl_Position=projectionMatrix*mv; }`,
    COMMON + `varying vec4 vC; varying vec2 vU; varying float vG,vD; void main(){ float t=vU.x, v=abs(vU.y*2.-1.); float b=N(vec2(t*.8-uT*1.1,vU.y*.45+vC.a)).g; float e=1.-v-t*.55+(b-.5)*.9*smoothstep(0.,.4,t+.1); float a=smoothstep(.0,.16,e)*smoothstep(1.,.55,t); vec3 col=vC.rgb*(.55+.6*smoothstep(.0,.6,e)); col=mix(col,vC.rgb*1.2+vec3(.9),smoothstep(.45,.8,e)*smoothstep(.55,.0,t)); float add=.25; a*=smoothstep(-.02,.08,vG)*smoothstep(1.,3.2,vD); ${OUT} }`), 15);
  rmesh.visible = false;
  const trails = []; for (let i = 0; i < RT; i++) trails.push({ on: false, dying: false, id: i, gen: 0, n: 0, obj: null, p: new THREE.Vector3(), pts: new Float32Array(RN * 4), w: .1, life: .3, c: null });
  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), cam = new THREE.Vector3(), q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), YY = new THREE.Vector3(0, 1, 0), ZZ = new THREE.Vector3(0, 0, 1), XX = new THREE.Vector3(1, 0, 0), tc = new THREE.Color();
  /** Safe wrapper: a trail slot that has been recycled ignores its old owner. */
  function ribbon(obj, pos, c, w, life) {
    const t = trails.find(t => !t.on) || trails.find(t => t.dying); if (!t) return { at: nop, width: nop, stop: nop };
    t.on = true; t.dying = false; t.n = 0; t.obj = obj; t.w = w; t.life = life; t.c = c; if (obj) obj.getWorldPosition(t.p); else t.p.copy(pos); const g = ++t.gen;
    return { at(x, y, z) { if (t.gen === g) t.p.set(x, y, z); }, width(n) { if (t.gen === g) t.w = n; }, stop() { if (t.gen === g) t.dying = true; } };
  }
  function tickTrails(dt) {
    let any = false; ctx.camera.getWorldPosition(cam);
    for (const t of trails) {
      const base = t.id * RN * 2; if (!t.on) { if (t.n !== -1) { t.n = -1; for (let i = base * 3; i < (base + RN * 2) * 3; i++) rp[i] = 0; } continue; } any = true;
      if (t.obj && !t.dying) t.obj.getWorldPosition(t.p);
      const P = t.pts; for (let i = 0; i < t.n; i++) P[i * 4 + 3] += dt;
      if (!t.dying) {
        const far = t.n < 2 || Math.hypot(P[4] - t.p.x, P[5] - t.p.y, P[6] - t.p.z) > .11 || P[7] > t.life / (RN - 4);
        if (far) { for (let i = Math.min(t.n, RN - 1); i > 0; i--) for (let j = 0; j < 4; j++) P[i * 4 + j] = P[i * 4 - 4 + j]; t.n = Math.min(RN, t.n + 1); }
        P[0] = t.p.x; P[1] = t.p.y; P[2] = t.p.z; P[3] = 0;
      }
      while (t.n > 0 && P[t.n * 4 - 1] > t.life) t.n--; if (t.dying && t.n < 2) { t.on = false; t.n = 0; }
      for (let i = 0; i < RN; i++) {
        const j = Math.min(i, Math.max(0, t.n - 1)), a = Math.max(0, j - 1), b = Math.min(Math.max(0, t.n - 1), j + 1), x = P[j * 4], y = P[j * 4 + 1], z = P[j * 4 + 2];
        v0.set(P[a * 4] - P[b * 4], P[a * 4 + 1] - P[b * 4 + 1], P[a * 4 + 2] - P[b * 4 + 2]); v1.set(cam.x - x, cam.y - y, cam.z - z); v2.crossVectors(v0, v1); const l = v2.length(), ag = Math.min(1, P[j * 4 + 3] / t.life), w = t.n < 2 || i >= t.n || l < 1e-6 ? 0 : t.w * (1 - ag * .75) / l, k = base + i * 2;
        rp[k * 3] = x + v2.x * w; rp[k * 3 + 1] = y + v2.y * w; rp[k * 3 + 2] = z + v2.z * w; rp[k * 3 + 3] = x - v2.x * w; rp[k * 3 + 4] = y - v2.y * w; rp[k * 3 + 5] = z - v2.z * w;
        for (let s = 0; s < 2; s++) { const m = (k + s) * 4; rc[m] = t.c[0]; rc[m + 1] = t.c[1]; rc[m + 2] = t.c[2]; rc[m + 3] = t.id * .137; ru[(k + s) * 2] = ag; ru[(k + s) * 2 + 1] = s; }
      }
    }
    rmesh.visible = any; if (any) { rpa.needsUpdate = rca.needsUpdate = rua.needsUpdate = true; }
  }

  // ---- flasks: one instanced lathe
  const prof = [[0, -.5], [.30, -.5], [.44, -.42], [.47, -.28], [.40, -.08], [.24, .12], [.14, .24], [.13, .42], [.18, .44], [.18, .50], [.115, .50], [.115, .47], [.115, .62], [.09, .66], [0, .66]].map(p => new THREE.Vector2(p[0], p[1]));
  const FN = 12, fgeo = new THREE.LatheGeometry(prof, 14), fmat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: `varying vec3 vN2,vV,vL; void main(){ vL=position; vec4 mv=modelViewMatrix*instanceMatrix*vec4(position,1.); vN2=normalize(mat3(modelViewMatrix)*mat3(instanceMatrix)*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: COMMON + `varying vec3 vN2,vV,vL; void main(){ vec3 n=normalize(vN2); float f=1.-abs(dot(n,normalize(vV))); float liq=smoothstep(.02,-.02,vL.y-.05-.05*sin(vL.x*9.+uT*14.)); vec3 col=mix(vec3(.30,.62,.50),mix(pal(1,2),pal(1,3)*1.1,smoothstep(.25,.75,N(vL.xy*.7+uT*.2).r)),liq); float cork=step(.485,vL.y); col=mix(col,vec3(.50,.27,.12),cork); float l=dot(n,normalize(vec3(-.5,.75,.45))); col*=.72+.38*smoothstep(-.05,.05,l); col=mix(col,vec3(1.9,2.,1.8),smoothstep(.86,.90,l)*(1.-cork)); col=mix(col,pal(1,0)*1.2,smoothstep(.70,.80,f)); gl_FragColor=vec4(col,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }` });
  const flasks = new THREE.InstancedMesh(fgeo, fmat, FN); flasks.frustumCulled = false; flasks.visible = false; flasks.matrixAutoUpdate = false; flasks.raycast = nop; flasks.userData.noOutline = true; root.add(flasks); const fUse = new Array(FN).fill(null), m4 = new THREE.Matrix4(), sc = new THREE.Vector3();
  const hideFlask = i => { m4.makeScale(0, 0, 0); flasks.setMatrixAt(i, m4); flasks.instanceMatrix.needsUpdate = true; }; for (let i = 0; i < FN; i++) hideFlask(i);

  // ---- body afterimages: snapshots of whatever meshes hang under the object
  const ghostSets = new WeakMap(), ghostAll = [];
  const ghostMat = () => new THREE.ShaderMaterial({ uniforms: { ...U, uC: { value: new THREE.Vector3() }, uC2: { value: new THREE.Vector3() }, uA: { value: 0 } }, ...BL,
    vertexShader: `#include <common>
    #include <skinning_pars_vertex>
    varying float vF; varying vec3 vW; void main(){ vec3 objectNormal=normal;
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    vec3 transformed=position;
    #include <skinning_vertex>
    vec4 w=modelMatrix*vec4(transformed,1.); vW=w.xyz; vec4 mv=viewMatrix*w; vec3 n=normalize(normalMatrix*objectNormal); vF=1.-abs(dot(n,normalize(mv.xyz))); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: COMMON + `uniform vec3 uC,uC2; uniform float uA; varying float vF; varying vec3 vW; void main(){ float n=N(vW.xy*.5+vW.z*.3).r; float a=(.34+.75*pow(max(0.,vF),1.6))*uA*smoothstep(1.-uA-.25,1.-uA+.1,n+.2); vec3 col=mix(uC2,uC,vF); float add=.45; ${OUT} }` });
  function snap(obj, e, life) {
    let set = ghostSets.get(obj);
    if (!set) { set = { next: 0, src: [], g: [] }; obj.traverse(o => { if (o.isMesh && !o.userData.outline && !o.userData.noOutline && !o.isInstancedMesh && !(o.material && o.material.isShaderMaterial) && set.src.length < 6) set.src.push(o); });
      for (let i = 0; i < 3; i++) { const material = ghostMat(), ms = set.src.map(s => { let m; if (s.isSkinnedMesh) { m = new THREE.SkinnedMesh(s.geometry, material); const sk = new THREE.Skeleton(s.skeleton.bones, s.skeleton.boneInverses); sk.update = nop; sk.computeBoneTexture(); m.bind(sk, s.bindMatrix); } else m = new THREE.Mesh(s.geometry, material); m.updateMatrixWorld = m.updateWorldMatrix = nop; m.matrixAutoUpdate = false; m.frustumCulled = false; m.visible = false; m.renderOrder = 13; m.userData.noOutline = m.userData.outline = true; m.raycast = nop; root.add(m); return m; }); const g = { material, ms, end: -1, life: 1 }; set.g.push(g); ghostAll.push(g); } ghostSets.set(obj, set); }
    const g = set.g[set.next++ % 3]; obj.getWorldPosition(v1); g.obj = obj; g.px = v1.x; g.pz = v1.z; g.end = T + life; g.life = life; g.material.uniforms.uC.value.fromArray(PAL[e].main); g.material.uniforms.uC2.value.fromArray(PAL[e].deep);
    for (let i = 0; i < g.ms.length; i++) { const s = set.src[i], m = g.ms[i]; m.matrixWorld.copy(s.matrixWorld); m.visible = s.visible; if (s.isSkinnedMesh) { s.skeleton.update(); m.bindMatrix.copy(s.bindMatrix); m.bindMatrixInverse.copy(s.bindMatrixInverse); const a = m.skeleton.boneMatrices, b = s.skeleton.boneMatrices; for (let j = Math.min(a.length, b.length); j--;) a[j] = b[j]; m.skeleton.boneTexture.needsUpdate = true; } }
  }

  // ---- screen-edge speed lines (drawn straight in clip space, always in front of the camera)
  const lineU = { uK: { value: 0 }, uAsp: { value: 1.78 } }; let lineT = 0;
  const lines = addMesh(new THREE.PlaneGeometry(2, 2), mat(`varying vec2 vP; void main(){ vP=position.xy; gl_Position=vec4(position.xy,0.,1.); }`, COMMON + `uniform float uK,uAsp; varying vec2 vP; void main(){ vec2 p=vec2(vP.x*uAsp,vP.y+1e-5); float r=length(vP*vec2(1.,.92)); float an=atan(p.y,p.x)/TAU*110.; float tk=floor(uT*22.); float id=floor(an); float h=h1(id+tk*17.), f=abs(fract(an)-.5); float st=1.02-.42*uK*h; float t=(r-st)/.55; float a=step(.62,h1(id*3.+tk))*smoothstep(.5*sat(t),.5*sat(t)-.18,f)*step(0.,t)*uK*.7; vec3 col=mix(vec3(1.25,1.15,.95),vec3(1.4,.95,.35),h); float add=.2; ${OUT} }`, lineU), 40); lines.material.depthTest = false; lines.visible = false;

  const light = new THREE.PointLight(0xffb060, 0, 14, 1.6); light.castShadow = false; if (ctx.quality !== 'low') ctx.scene.add(light); let lI = 0, lE = -1, lL = 1;
  function flash(x, y, z, e, power, life) { if (quiet > T && !own) return; if (T < lE && power < lI * (lE - T) / lL) return; light.position.set(x, y + .8, z); light.color.setHex(LIGHT[e]); lI = power * (ctx.reduceFlash ? .12 : .3); lE = T + life; lL = life; }

  // ---- running tasks (emitters, followers). fn returns true to keep running
  const tasks = []; const task = fn => { const t = { fn, t: 0, a: 0, dead: false }; tasks.push(t); return t; };

  /* ================= helpers ================= */
  /** Light that belongs behind a body as the camera sees it, so faces are rimmed, not flooded. */
  const camYaw = p => { const E = ctx.camera.matrixWorld.elements; return Math.atan2(E[12] - p.x, E[14] - p.z); };
  function backFlash(p, e, power, life) { const a = camYaw(p); flash(p.x - Math.sin(a) * 1.5, p.y - .3, p.z - Math.cos(a) * 1.5, e, power, life); }
  const yaw = d => Math.atan2(d.x, d.z);
  function dustRing(x, y, z, r, n, size, life = .7) { n = cnt(n); for (let i = 0; i < n; i++) { const a = (i + rnd() * .8) / n * TAU, sp = r * R(3.2, 4.6), cx = Math.sin(a), cz = Math.cos(a); part(PT.PUFF, x + cx * r * .18, y + size * .35, z + cz * r * .18, cx * sp, R(.3, 1.1), cz * sp, life * R(.75, 1.15), size * .45, size * R(1, 1.5), SAND0, SAND1, .8, 4.6, -.4, 0, S(1)); } }
  function debris(x, y, z, n, sp, size, up = 5) { n = cnt(n); for (let i = 0; i < n; i++) { const a = rnd() * TAU, s = sp * R(.35, 1), z0 = size * R(.5, 1.4); part(PT.CHUNK, x, y + .05, z, Math.sin(a) * s, up * R(.5, 1.15), Math.cos(a) * s, R(.55, .95), z0, z0 * .8, SAND0, SANDD, 0, .5, 15, 0, S(12), M.FALL); } }

  /* ================= effects ================= */
  const fx = {};
  fx.slash = (pos, dir, { radius = 2.4, arc = 2.6, tilt = 0, element = 'sun', life = .34, flip = false } = {}) => {
    const e = el(element), P = PAL[e], f = flip ? -1 : 1; q0.setFromAxisAngle(YY, yaw(dir)); q1.setFromAxisAngle(ZZ, tilt); q0.multiply(q1); q1.setFromAxisAngle(XX, -.10); q0.multiply(q1);
    let h = shells.add(SH.SLASH, e, pos.x, pos.y, pos.z, life, radius, arc, .56, 0, [f]); shells.rot(h, q0.x, q0.y, q0.z, q0.w);
    h = shells.add(SH.SLASH, e, pos.x, pos.y + .03, pos.z, life * .8, radius * 1.09, arc * .86, .06, 1, [f], .015); shells.rot(h, q0.x, q0.y, q0.z, q0.w);
    const n = cnt(12); for (let i = 0; i < n; i++) { const u = (i + rnd()) / n, a = (u - .5) * arc * f, r = radius * R(.86, 1.02), ink = i % 4 === 3; v1.set(Math.sin(a) * r, 0, Math.cos(a) * r).applyQuaternion(q0); v2.set(Math.cos(a) * f, .05, -Math.sin(a) * f).applyQuaternion(q0); const s = R(2.5, 7); part(ink ? PT.INK : PT.SPARK, pos.x + v1.x, pos.y + v1.y, pos.z + v1.z, v2.x * s + v1.x * .9, v2.y * s + R(0, 1.2), v2.z * s + v1.z * .9, R(.16, .34), ink ? .07 : .045, .01, ink ? P.ink : P.hot, ink ? P.ink : P.mid, ink ? 0 : .5, 4, 3, .05, 0, 0, u * .08); }
  };
  fx.hit = (pos, { element = 'sun', power = 1, crit = false } = {}) => {
    const e = el(element), P = PAL[e], k = .75 + .35 * power + (crit ? .3 : 0), x = pos.x, y = pos.y, z = pos.z;
    let h = sprites.add(SP.STAR, e, x, y, z, .20 + .04 * power, 1.3 * k, 1.3 * k); sprites.rot(h, S(.5), .7);
    h = sprites.add(SP.RING, e, x, y, z, .26, .95 * k, .95 * k, 0, 0, null, .02); sprites.rot(h, 0, .6);
    if (crit) { h = sprites.add(SP.CUT, e, x, y, z, .24, 2.3 * k, 1.5 * k); sprites.rot(h, R(.35, .8) * (rnd() < .5 ? -1 : 1), .9); }
    const E = ctx.camera.matrixWorld.elements; v1.set(E[0], 0, E[2]);
    const n = cnt(Math.round(9 + 6 * power + (crit ? 6 : 0))); for (let i = 0; i < n; i++) { const a = (i + R(-.35, .35)) / n * TAU, s = R(5, 11) * k, c = Math.cos(a) * s, up = Math.sin(a) * s, ink = i % 5 === 4; part(ink ? PT.INK : PT.SPARK, x + v1.x * c * .03, y + up * .03, z + v1.z * c * .03, v1.x * c + S(1.5), up + .8, v1.z * c + S(1.5), R(.14, .30), (ink ? .085 : .05) * k, .012, ink ? P.ink : P.hot, ink ? P.ink : P.mid, ink ? 0 : .45, 6.5, 5, .055); }
    for (let i = cnt((e === 4 ? 7 : 3) + power * 2 | 0); i--;) { const a = rnd() * TAU, s = R(1.5, 4); part(e === 1 ? PT.DROP : PT.CHUNK, x, y, z, Math.sin(a) * s, R(1.5, 4.5), Math.cos(a) * s, R(.35, .6), R(.03, .055), .02, e === 4 ? SAND0 : P.main, e === 4 ? SANDD : P.deep, e === 4 ? 0 : .1, .8, 14, 0, S(9), M.FALL); }
    flash(x, y, z, e, 9 + 9 * power, .14);
  };
  // At most 3 full flowers per 0.15 s; the rest of a mass reaction only adds a few petals.
  let blT = -9, blN = 0;
  fx.bloom = (pos, { radius = 3 } = {}) => {
    if (T - blT > .15) { blT = T; blN = 0; }
    if (++blN > 3) { if (blN < 13) for (let i = cnt(6); i--;) part(PT.PETAL, pos.x, pos.y + .5, pos.z, S(4), R(2, 5), S(4), R(.5, .9), R(.11, .18), .08, PAL[1].main, PAL[0].main, .05, 2.6, 4.2, 0, S(9)); return; }
    const lead = blN === 1;
    const q = radius / 3, x = pos.x, z = pos.z, g = gy(x, z), y = Math.max(pos.y, g + .7), G = PAL[1], O = PAL[0];
    const h = sprites.add(SP.FLOWER, 1, x, y + .25, z, .62, 2.35 * q, 2.35 * q); sprites.rot(h, rnd() * TAU, 1);
    decals.add(D.RING, 1, x, 0, z, .5, 3.3 * q, 3.3 * q, .34, .1); decals.add(D.RING, 0, x, 0, z, .55, 3.7 * q, 3.7 * q, .16, .1, null, .09); if (lead) decals.add(D.GLOW, 0, x, 0, z, .6, 3.6 * q, 3.6 * q, .62, .5);
    if (lead) { shells.add(SH.PILLAR, 1, x, g, z, .34, .75, 5, .25, .75); shells.add(SH.PILLAR, 0, x, g, z, .5, .5, 6.5, .1, .9, null, .08); }
    const n = cnt(26); for (let i = 0; i < n; i++) { const a = i / n * TAU + S(.2), s = R(3.2, 7.5) * q; part(PT.PETAL, x, y, z, Math.sin(a) * s, R(1.6, 5.2), Math.cos(a) * s, R(.6, 1.05), R(.11, .19), .08, i % 3 ? G.main : G.mid, O.main, .1, 2.6, 4.2, 0, S(9)); }
    for (let i = cnt(12); i--;) part(PT.BUBBLE, x + S(.5), y + S(.4), z + S(.5), S(3.4), R(.8, 3), S(3.4), R(.5, 1), .05, R(.1, .2), G.hot, O.main, .2, 3, -1.2);
    for (let i = cnt(12); i--;) { const a = rnd() * TAU, s = R(6, 11) * q; part(PT.SPARK, x, y, z, Math.sin(a) * s, R(0, 5), Math.cos(a) * s, R(.2, .4), .05, .01, G.hot, O.mid, .5, 5, 3, .05); }
    for (let i = cnt(7); i--;) part(PT.STAR, x + S(1.6 * q), y + S(.9), z + S(1.6 * q), 0, .5, 0, R(.3, .6), R(.16, .3), .05, O.hot, O.main, .6, 1, 0, 0, 0, 0, R(.12, .4));
    flash(x, y, z, 1, 30, .3);
  };
  fx.trail = (obj, { color = 0xffc629, width = .12, life = .3 } = {}) => { tc.set(color); return ribbon(obj, null, [tc.r * 1.7, tc.g * 1.7, tc.b * 1.7], width, life); };

  const BR = .46, BG = .52; // ball radius inside its quad
  fx.orbShot = (from, { size = 1 } = {}) => {
    const p = from.clone(), P = PAL[0], q = .3 * size / BR, h = sprites.add(SP.ORB, 0, p.x, p.y, p.z, 1e5, q, q, BR, 1.05), a = ribbon(null, p, P.mid, .34 * size, .30), b = ribbon(null, p, P.main, .15 * size, .42), glow = decals.add(D.GLOW, 0, p.x, 0, p.z, 1e5, 1.7 * size, 1.7 * size, .6, .45); let live = true;
    task((dt, t) => { if (!live) return false; t.a += dt * cnt(46); while (t.a > 1) { t.a--; const ink = rnd() < .16, o = .16 * size; part(ink ? PT.INK : PT.SPARK, p.x + S(o), p.y + S(o), p.z + S(o), S(1.1), S(1.1) + .4, S(1.1), R(.2, .42), (ink ? .07 : .045) * size, .01, ink ? P.ink : P.hot, ink ? P.ink : P.deep, ink ? 0 : .4, 2, -1, .07); } return true; });
    const stop = () => { if (!live) return; live = false; sprites.kill(h); decals.kill(glow); a.stop(); b.stop(); };
    return { setPosition(v) { if (!live) return; p.copy(v); sprites.move(h, v.x, v.y, v.z); decals.move(glow, v.x, 0, v.z); a.at(v.x, v.y, v.z); b.at(v.x, v.y, v.z); }, stop,
      burst() { if (!live) return; stop(); fx.hit(p, { element: 'sun', power: 1.6 * Math.min(1.5, size) }); decals.add(D.RING, 0, p.x, 0, p.z, .4, 1.8 * size, 1.8 * size, .3, .1); } };
  };
  fx.flask = (from, { size = 1 } = {}) => {
    const p = from.clone(), G = PAL[1], i = fUse.indexOf(null), me = {}, tr = ribbon(null, p, G.mid, .13 * size, .28), ax = new THREE.Vector3(S(.3), S(.2), 1).normalize(), ph0 = rnd() * TAU, s = .36 * size; if (i >= 0) fUse[i] = me; let live = true;
    task((dt, t) => { if (!live) return false; if (i >= 0) { q0.setFromAxisAngle(ax, ph0 + t.t * 15); m4.compose(p, q0, sc.set(s, s, s)); flasks.setMatrixAt(i, m4); flasks.instanceMatrix.needsUpdate = true; } t.a += dt * cnt(30); while (t.a > 1) { t.a--; if (rnd() < .3) part(PT.BUBBLE, p.x, p.y, p.z, S(.6), R(.1, .8), S(.6), R(.3, .55), .03, R(.05, .08), G.hot, G.main, .2, 2, -.6); else part(PT.DROP, p.x + S(.06), p.y - .05, p.z + S(.06), S(.7), S(.4), S(.7), R(.3, .5), R(.03, .05), .02, G.main, G.mid, .1, .6, 9, .03); } return true; });
    const stop = () => { if (!live) return; live = false; if (i >= 0 && fUse[i] === me) { fUse[i] = null; hideFlask(i); } tr.stop(); };
    return { setPosition(v) { if (!live) return; p.copy(v); tr.at(v.x, v.y, v.z); }, burst() { if (!live) return; stop(); fx.splash(p, { radius: 1.5 * size }); }, stop };
  };
  fx.splash = (pos, { radius = 1.5, big = false } = {}) => {
    const x = pos.x, z = pos.z, g = gy(x, z), G = PAL[1], n = big ? 1.5 : 1, y = Math.max(pos.y, g + .1), low = y < g + 1.2, rs = Math.min(radius, 2.6);
    const h = sprites.add(SP.STAR, 1, x, y + .3, z, .2, rs * .8, rs * .8); sprites.rot(h, S(.6), radius > 4 ? -.8 : .5);
    const wide = radius > 4; // Happy Hour: knee-high see-through rim, never a wall
    if (low) { shells.add(SH.CROWN, 1, x, g - .02, z, wide ? .42 : .5, radius * .85, wide ? .75 : rs * .85, 0, 0, [1, 1, 1, wide ? .5 : .9]); shells.add(SH.CROWN, 1, x, g - .02, z, wide ? .34 : .4, radius * .5, wide ? .9 : rs * 1.1, 0, 0, [1, 1, 1, wide ? .4 : .85], .03); decals.add(D.PUDDLE, 1, x, 0, z, 1.5, radius * .95, radius * .95); decals.add(D.RING, 1, x, 0, z, .42, radius * 1.25, radius * 1.25, .22, .15); }
    for (let i = cnt(18 * n | 0); i--;) { const a = rnd() * TAU, s = radius * R(1, 3.2); part(PT.DROP, x + Math.sin(a) * .2, y + .15, z + Math.cos(a) * .2, Math.sin(a) * s, R(2.5, 6), Math.cos(a) * s, R(.4, .75), R(.05, .11), .03, G.main, G.mid, .1, .9, 14, .035, 0, M.FALL); }
    for (let i = cnt(9 * n | 0); i--;) { const a = rnd() * TAU, s = R(2, 5.5); part(PT.SHARD, x, y + .25, z, Math.sin(a) * s, R(1.5, 5), Math.cos(a) * s, R(.35, .65), R(.05, .10), .04, G.hot, G.main, .3, 1.2, 12, 0, S(16)); }
    if (wide) for (let i = cnt(12); i--;) { const a = rnd() * TAU, d = radius * R(.35, .85); part(PT.PUFF, x + Math.sin(a) * d, g + .12, z + Math.cos(a) * d, Math.sin(a) * 1.6, .05, Math.cos(a) * 1.6, R(.5, .8), .25, R(.4, .6), MIST0, MIST1, .16, 2, 0, 0, S(.5)); }
    else for (let i = cnt(5 * n | 0); i--;) { const a = rnd() * TAU, s = radius * R(.6, 1.8); part(PT.PUFF, x + Math.sin(a) * radius * .3, y + .15, z + Math.cos(a) * radius * .3, Math.sin(a) * s, R(.2, .6), Math.cos(a) * s, R(.45, .75), rs * .2, rs * .42, MIST0, MIST1, .24, 3, -.3, 0, S(.8)); }
    for (let i = cnt(7 * n | 0); i--;) part(PT.BUBBLE, x + S(radius * .6), y + R(.1, .4), z + S(radius * .6), S(.8), R(.6, 1.8), S(.8), R(.5, .95), .04, R(.07, .14), G.hot, G.main, .15, 2, -.8);
    if (radius > 2.6) backFlash(pos, 1, 12, .2); else flash(x, y, z, 1, 12 * n, .2);
  };
  let blastT = -9;
  fx.slam = (pos, { radius = 3.5, element = 'sun' } = {}) => {
    if (radius > 6 && T - blastT < .15) return;
    const e = el(element), P = PAL[e], x = pos.x, z = pos.z, g = gy(x, z), r = radius; let h = decals.add(D.CRACK, e, x, 0, z, 2.4, r * .95, r * .95); decals.rot(h, rnd() * TAU);
    decals.add(D.RING, e, x, 0, z, .46, r * 1.22, r * 1.22, .30, .12); decals.add(D.BRUSH, e, x, 0, z, .36, r * 1.12, r * 1.12, 15); decals.add(D.GLOW, e, x, 0, z, .4, r * 1.2, r * 1.2, .7, .7);
    h = sprites.add(SP.STAR, e, x, g + .6, z, .22, r * .95, r * .75); sprites.rot(h, 0, .8);
    shells.add(SH.CROWN, 2, x, g - .05, z, .55, r * .62, r * .34, 0, 0, null, .02); shells.add(SH.PILLAR, e, x, g, z, .30, r * .26, r * 1.5, .35, 1); shells.add(SH.DOME, e, x, g, z, .3, r * .85, .55, .75);
    dustRing(x, g, z, r, 16, r * .19, .75); debris(x, g, z, 18, r * 1.4, .04 + r * .014, 4 + r * .7);
    for (let i = cnt(12); i--;) { const a = rnd() * TAU, s = r * R(2, 4.2), ink = i % 4 === 0; part(ink ? PT.INK : PT.SPARK, x, g + .2, z, Math.sin(a) * s, R(1, 6), Math.cos(a) * s, R(.2, .42), ink ? .1 : .055, .012, ink ? P.ink : P.hot, ink ? P.ink : P.mid, ink ? 0 : .45, 4, 7, .05); }
    backFlash(pos, e, 16 + r * 4, .28);
  };
  fx.field = (pos, { radius = 5, element = 'tonic', duration = 9, follow = null } = {}) => {
    const e = el(element), sun = e !== 1, P = PAL[e], p = new THREE.Vector3().copy(pos), w = new THREE.Vector3(), end = T + duration; let live = true;
    const h = decals.add(sun ? D.SUN : D.TONIC, sun ? 0 : 1, p.x, 0, p.z, duration + .5, radius * 1.03, radius * 1.03);
    decals.add(D.RING, e, p.x, 0, p.z, .5, radius * 1.15, radius * 1.15, .16, .1);
    task((dt, t) => { if (!live || T > end) return false; if (follow) { follow.getWorldPosition(w); p.x = w.x; p.z = w.z; decals.move(h, p.x, 0, p.z); } t.a += dt * cnt(sun ? 5 : 4) * radius; while (t.a > 1) { t.a--; const a = rnd() * TAU, rr = Math.sqrt(rnd()) * radius * .93, x = p.x + Math.sin(a) * rr, z = p.z + Math.cos(a) * rr, y = gy(x, z) + .05, c = rnd();
      if (sun) { if (c < .62) part(PT.SPARK, x, y, z, S(.3), R(1.1, 2.6), S(.3), R(.5, .95), R(.03, .05), .01, P.hot, P.deep, .4, .7, -1, .07); else if (c < .85) part(PT.GLOW, x, y, z, .12, R(.5, 1.2), 0, R(.7, 1.3), R(.035, .07), .01, P.main, P.deep, .5, 1, 0, 0, 0, M.SWIRL); else part(PT.INK, x, y, z, S(.4), R(.8, 1.6), S(.4), R(.4, .7), .05, .01, P.ink, P.deep, 0, .8, -.5, .09); }
      else if (c < .5) part(PT.BUBBLE, x, y, z, R(.05, .14), R(.45, 1.1), 0, R(.9, 1.7), R(.03, .05), R(.05, .12), P.hot, P.main, .15, 1, 0, 0, 0, M.SWIRL); else if (c < .82) part(PT.GLOW, x, y, z, .14, R(.6, 1.4), 0, R(.8, 1.4), R(.03, .055), .01, P.main, P.mid, .4, 1, 0, 0, 0, M.SWIRL); else part(PT.PUFF, x, y + .15, z, S(.35), R(.15, .3), S(.35), R(1.2, 1.9), .25, R(.5, .85), MIST0, MIST1, .2, 1, 0, 0, S(.4)); } return true; });
    return { stop() { if (!live) return; live = false; decals.fade(h, .55); }, setPosition(v) { if (!live) return; p.copy(v); decals.move(h, v.x, 0, v.z); } };
  };
  fx.giantOrb = (pos, radius = 1.6) => {
    const p = new THREE.Vector3().copy(pos), P = PAL[0]; let r = radius, live = true; const q = r / BG, h = sprites.add(SP.ORB, 0, p.x, p.y, p.z, 1e5, q, q, BG, 1.5), halo = sprites.add(SP.GLOW, 0, p.x, p.y, p.z, 1e5, r * 2.8, r * 2.8, .5, .34), spill = decals.add(D.GLOW, 0, p.x, 0, p.z, 1e5, r * 3.6, r * 3.6, .6, .7), tr = ribbon(null, p, P.mid, r * .5, .26);
    task((dt, t) => { if (!live) return false; backFlash(p, 0, 9, .2); t.a += dt * cnt(60); while (t.a > 1) { t.a--; const a = rnd() * TAU, y = S(1), c = Math.sqrt(1 - y * y), nx = Math.sin(a) * c, nz = Math.cos(a) * c, k = rnd();
      if (k < .5) { const d = R(1.6, 2.6) * r, m = d - r * .9; part(PT.SPARK, p.x + nx * d, p.y + y * d, p.z + nz * d, -nx * m, -y * m, -nz * m, R(.28, .5), .05 * r, .02, P.main, P.hot, .4, 1, 0, .07, 0, M.PULL); }
      else if (k < .85) part(PT.SPARK, p.x + nx * r, p.y + y * r, p.z + nz * r, nx * 3 * r, y * 3 * r + 1, nz * 3 * r, R(.25, .5), .055 * r, .01, P.hot, P.deep, .4, 2.5, -2, .06); else part(PT.INK, p.x + nx * r * 1.1, p.y + y * r * 1.1, p.z + nz * r * 1.1, -nz * 4 * r, S(1), nx * 4 * r, R(.2, .4), .10 * r, .02, P.ink, P.ink, 0, 2, 0, .07); } return true; });
    const stop = () => { if (!live) return; live = false; sprites.kill(h); sprites.kill(halo); decals.kill(spill); tr.stop(); };
    return { stop, setPosition(v) { if (!live) return; p.copy(v); sprites.move(h, v.x, v.y, v.z); sprites.move(halo, v.x, v.y, v.z); decals.move(spill, v.x, 0, v.z); tr.at(v.x, v.y, v.z); },
      setRadius(n) { if (!live) return; r = n; for (let i = 12; i < 14; i++) { sprites.set(h, i, n / BG); sprites.set(halo, i, n * 2.8); decals.set(spill, i, n * 3.6); } tr.width(n * .5); },
      explode() { if (!live) return; stop(); blastT = T; const x = p.x, z = p.z, g = gy(x, z), E = Math.max(6, r * 5.5);
        let s = sprites.add(SP.RAYS, 0, x, g + 1.4, z, .55, E * 1.05, E * 1.05, 0, ctx.reduceFlash ? .4 : 1); sprites.rot(s, rnd(), 1); s = sprites.add(SP.STAR, 0, x, g + 1.5, z, .26, E * .8, E * .5); sprites.rot(s, 0, 1.2);
        s = decals.add(D.CRACK, 0, x, 0, z, 3.2, E * .8, E * .8); decals.rot(s, rnd() * TAU); decals.add(D.RING, 0, x, 0, z, .65, E * 1.15, E * 1.15, .26, .1); decals.add(D.RING, 0, x, 0, z, .7, E * 1.3, E * 1.3, .10, .1, null, .10); decals.add(D.BRUSH, 0, x, 0, z, .5, E * 1.1, E * 1.1, 22); decals.add(D.GLOW, 0, x, 0, z, .9, E * 1.3, E * 1.3, .66, .85);
        shells.add(SH.DOME, 0, x, g, z, .42, E * .8, .7, .95); shells.add(SH.DOME, 0, x, g, z, .5, E, .4, .6, 0, null, .07); shells.add(SH.PILLAR, 0, x, g, z, .55, E * .16, E * 1.5, .3, .95); shells.add(SH.PILLAR, 0, x, g, z, .4, E * .3, E * .9, .6, .5); shells.add(SH.CROWN, 2, x, g - .05, z, .8, E * .55, E * .26, 0, 0, null, .04);
        dustRing(x, g, z, E, 26, E * .13, 1.05); debris(x, g, z, 34, E * 1.25, .13, 9);
        for (let i = cnt(34); i--;) { const a = rnd() * TAU, v = E * R(1.4, 3.4), ink = i % 5 === 0; part(ink ? PT.INK : PT.SPARK, x, g + .5, z, Math.sin(a) * v, R(2, 13), Math.cos(a) * v, R(.35, .8), ink ? .17 : .09, .02, ink ? P.ink : P.hot, ink ? P.ink : P.deep, ink ? 0 : .45, 3, 7, .05); }
        for (let i = cnt(20); i--;) { const a = rnd() * TAU, d = R(1, E * .8); part(PT.GLOW, x + Math.sin(a) * d, g + .2, z + Math.cos(a) * d, .25, R(1, 2.6), 0, R(1, 1.9), R(.05, .10), .02, P.main, P.deep, .5, 1, 0, 0, 0, M.SWIRL, R(.1, .4)); }
        flash(x, g + 1, z, 0, 60, .4); } };
  };
  // Filmed from about 2 m in front of the face: streaks, helices and flare all stay beside, behind and below the body.
  /** Quickly fades every short-lived effect, so a burst close-up is not washed out. Fields and shields stay. */
  fx.hush = (sec = .1) => { for (const pool of [decals, shells, sprites]) for (let s = 0; s < pool.cap; s++) if (pool.end[s] > T && pool.end[s] < T + 100) pool.fade(s + pool.gen[s] * 256, sec); lE = Math.min(lE, T + sec); };
  fx.closeUp = (sec) => { fx.hush(.1); quiet = T + sec; };
  fx.burstCharge = (target, element = 'sun', seconds = 1.4) => {
    own = true;
    const e = el(element), P = PAL[e], p = new THREE.Vector3(), dim = e === 1 ? .6 : .85; target.getWorldPosition(p); const g0 = gy(p.x, p.z);
    const em = decals.add(D.EMBLEM, e, p.x, 0, p.z, seconds * .95, 2.3, 2.3), gl = decals.add(D.GLOW, e, p.x, 0, p.z, seconds, 3.2, 3.2, .5, .5 * dim), h1 = shells.add(SH.HELIX, e, p.x, g0, p.z, seconds, 1.3, 2.4, 1.5, .42, [0, 7, .6, .85 * dim]), h2 = shells.add(SH.HELIX, e, p.x, g0, p.z, seconds, 1.3, 2.4, 1.5, .42, [.5, 7, .6, .85 * dim]); let rel = false;
    own = false;
    task((dt, t) => { own = true; try { target.getWorldPosition(p); const g = gy(p.x, p.z), ca = camYaw(p); decals.move(em, p.x, 0, p.z); decals.move(gl, p.x, 0, p.z); shells.move(h1, p.x, p.y, p.z); shells.move(h2, p.x, p.y, p.z);
      if (t.t < seconds * .72) { t.a += dt * cnt(56); while (t.a > 1) { t.a--; const a = ca + Math.PI + S(1.95), sx = Math.sin(a), sz = Math.cos(a), d = R(2.2, 4), y = R(-.6, 2.2), ink = rnd() < .14, m = d - .45; part(ink ? PT.INK : PT.SPARK, p.x + sx * d, p.y + 1.1 + y, p.z + sz * d, -sx * m, -y, -sz * m, R(.32, .55), ink ? .07 : .04, .012, ink ? P.ink : P.main, ink ? P.ink : e === 1 ? P.main : P.hot, ink ? 0 : .35, 1, 0, .06, 0, M.PULL); if (rnd() < .35) { const q = ca + Math.PI + S(2.3), w = R(.7, 1.6); part(e === 1 ? PT.BUBBLE : PT.GLOW, p.x + Math.sin(q) * w, g + .05, p.z + Math.cos(q) * w, .1, R(1.6, 3.4), 0, R(.4, .8), .04, .02, P.hot, P.mid, .3, 1, 0, 0, 0, M.SWIRL); } } }
      else if (!rel) { rel = true; shells.add(SH.PILLAR, e, p.x, g, p.z, seconds * .3 + .15, 1.1, 7, .1, .55 * dim, [0]); const s = sprites.add(SP.STAR, e, p.x, p.y + 1.15, p.z, .24, 2.2, 1.5); sprites.rot(s, 0, -1); decals.add(D.RING, e, p.x, 0, p.z, .45, 3.6, 3.6, .2, .16); backFlash(p, e, 22 * dim, .3); }
      return t.t < seconds; } finally { own = false; } });
  };
  const TC = [1, 1, 1];
  fx.telegraph = ({ shape = 'circle', pos, dir, radius, length, width, angle, duration = .8, color = 0xff3a2e } = {}) => {
    tc.set(color); TC[0] = tc.r; TC[1] = tc.g; TC[2] = tc.b; const m = .35, line = shape === 'line', L = length ?? radius ?? 8; let yw = dir ? yaw(dir) : 0, x = pos.x, z = pos.z, h;
    if (line) { const w = width ?? 1.6; h = teles.add(D.T_LINE, 3, x, .01, z, duration, w / 2 + m, L / 2 + m, L, w, TC); }
    else if (shape === 'cone') { const r = radius ?? length ?? 4; let a = angle ?? 1.6; if (a > TAU) a *= Math.PI / 180; h = teles.add(D.T_CONE, 3, x, .01, z, duration, r + m, r + m, r, a, TC); }
    else if (shape === 'ring') { const r = radius ?? 4; h = teles.add(D.T_RING, 3, x, .01, z, duration, r + m, r + m, r, Math.min(width ?? 1.2, r), TC); }
    else { const r = radius ?? 2.5; h = teles.add(D.T_CIRCLE, 3, x, .01, z, duration, r + m, r + m, r, 0, TC); }
    const place = () => { const o = line ? L / 2 : 0; teles.move(h, x + Math.sin(yw) * o, .01, z + Math.cos(yw) * o); teles.rot(h, yw); }; place();
    return { stop() { teles.fade(h, .05); }, setPosition(v) { x = v.x; z = v.z; place(); }, setDirection(d, v) { yw = yaw(d); if (v) { x = v.x; z = v.z; } place(); } };
  };
  fx.bubble = from => {
    const p = from.clone(), P = PAL[3], h = sprites.add(SP.BUBBLE, 3, p.x, p.y, p.z, 1e5, .56, .56, .72), sh = teles.add(D.T_CIRCLE, 3, p.x, .01, p.z, 1e5, .5, .5, .3, 0, [.55, .06, .10]); let live = true;
    task((dt, t) => { if (!live) return false; const w = 1 + .07 * Math.sin(t.t * 11); sprites.set(h, 12, .56 * w); sprites.set(h, 13, .56 / w); t.a += dt * cnt(9); while (t.a > 1) { t.a--; part(PT.BUBBLE, p.x + S(.15), p.y + S(.15), p.z + S(.15), S(.3), S(.3), S(.3), R(.3, .6), .03, R(.05, .08), P.hot, P.main, .1, 1, -.3); } return true; });
    const stop = () => { if (!live) return; live = false; sprites.kill(h); teles.kill(sh); };
    return { setPosition(v) { if (!live) return; p.copy(v); sprites.move(h, v.x, v.y, v.z); teles.move(sh, v.x, .01, v.z); }, stop, pop() { if (!live) return; stop(); const s = sprites.add(SP.RING, 3, p.x, p.y, p.z, .24, .85, .85); sprites.rot(s, 0, .3); for (let i = cnt(10); i--;) { const a = i / 10 * TAU; part(i % 2 ? PT.DROP : PT.BUBBLE, p.x + Math.sin(a) * .2, p.y, p.z + Math.cos(a) * .2, Math.sin(a) * R(2, 4), R(.5, 3), Math.cos(a) * R(2, 4), R(.25, .45), .05, .04, P.hot, P.mid, .1, 2.5, 7, 0, S(5)); } } };
  };
  /** The front moves at constant speed, so it can be jumped: at time t its radius is start + radius * t / duration. */
  fx.shockwave = (pos, { radius = 8, duration = .8, friendly = false, start = .6 } = {}) => {
    const x = pos.x, z = pos.z, g = gy(x, z), r = (radius + start) / .94, c = friendly ? 0 : 3; decals.add(D.RING, 2, x, 0, z, duration, r, r, 1.5 / r, start / r, [0]); decals.add(D.RING, c, x, 0, z, duration, r, r, .8 / r, start / r, [0]); shells.add(SH.CROWN, 2, x, g - .05, z, .5, radius * .25, .9);
    const h = decals.add(D.CRACK, c, x, 0, z, 1.6, radius * .4, radius * .4); decals.rot(h, rnd() * TAU); debris(x, g, z, 12, radius * .6, .09, 5);
    task((dt, t) => { const rr = start + radius * t.t / duration; t.a += dt * cnt(70); while (t.a > 1) { t.a--; const a = rnd() * TAU, cx = Math.sin(a), cz = Math.cos(a), px = x + cx * rr, pz = z + cz * rr; const ch = rnd() < .4; part(ch ? PT.CHUNK : PT.PUFF, px, gy(px, pz) + .15, pz, cx * 2, R(1, 2.6), cz * 2, R(.3, .5), .08, ch ? .06 : .42, SAND0, ch ? SANDD : SAND1, ch ? 0 : .75, 2.5, 6, 0, S(4)); } return t.t < duration * .92; });
  };
  fx.sandBurst = (pos, size = 1) => {
    const x = pos.x, z = pos.z, g = gy(x, z), s = size; shells.add(SH.CROWN, 2, x, g - .05, z, .5, s * .8, s); shells.add(SH.CROWN, 2, x, g - .05, z, .42, s * .45, s * 1.5, 0, 0, null, .03); decals.add(D.RING, 2, x, 0, z, .45, s * 1.6, s * 1.6, .35, .15); dustRing(x, g, z, s * .95, 9, s * .3, .7); debris(x, g, z, 14, s * 2.4, .05 * Math.sqrt(s) + .02, 4 + s * 1.6);
    for (let i = cnt(4); i--;) part(PT.PUFF, x + S(s * .3), g + s * .3, z + S(s * .3), S(.6), R(1.5, 3) * Math.sqrt(s), S(.6), R(.45, .75), s * .22, s * .55, SAND0, SAND1, .7, 3, 1.5, 0, S(1));
  };
  fx.dust = (pos, dir, size = .3) => { const dx = dir ? dir.x : 0, dz = dir ? dir.z : 0, big = size > .5; for (let i = Math.max(1, cnt(big ? 7 : 3)); i--;) { const s = R(.6, 2.2) * (big ? 2 : 1); part(PT.PUFF, pos.x + S(.1), pos.y + size * .35, pos.z + S(.1), -dx * s + S(.5), R(.3, .9), -dz * s + S(.5), R(.3, .55), size * .35, size * R(.7, 1.1), SAND0, SAND1, .62, 3.5, -.2, 0, S(1)); } if (size > .4) for (let i = cnt(4); i--;) part(PT.CHUNK, pos.x, pos.y + .05, pos.z, -dx * R(1, 3) + S(.8), R(1, 2.6), -dz * R(1, 3) + S(.8), .4, .028, .02, SAND0, SANDD, 0, .6, 13, 0, S(9), M.FALL); };
  fx.dashGhost = (obj, element = 'sun') => {
    const e = el(element), P = PAL[e], p = new THREE.Vector3(), l = new THREE.Vector3(), Y = [1.2, .75, .35]; obj.updateWorldMatrix(true, true); obj.getWorldPosition(p); l.copy(p); snap(obj, e, .30); let n = 1; const tr = Y.map((y, i) => ribbon(null, v2.set(p.x, p.y + y, p.z), [P.main, P.mid, P.deep][i], [.05, .09, .05][i], .25));
    task((dt, t) => { obj.getWorldPosition(p); if (n < 3 && t.t > n * .075) { n++; snap(obj, e, .28); } for (let i = 0; i < 3; i++) tr[i].at(p.x, p.y + Y[i], p.z); t.a += dt * cnt(40); const mv = l.distanceToSquared(p) > 1e-5; while (t.a > 1) { t.a--; if (mv) part(PT.SPARK, p.x + S(.3), p.y + R(.2, 1.4), p.z + S(.3), (l.x - p.x) * 12, 0, (l.z - p.z) * 12, R(.14, .26), .028, .008, P.hot, P.mid, .4, 3, 0, .09); } l.copy(p); if (t.t < .26) return true; for (let i = 0; i < 3; i++) tr[i].stop(); return false; });
  };
  fx.swapFlash = (pos, element = 'sun') => {
    const e = el(element), P = PAL[e], x = pos.x, z = pos.z, g = gy(x, z); decals.add(D.EMBLEM, e, x, 0, z, .62, 1.9, 1.9); decals.add(D.GLOW, e, x, 0, z, .4, 2.6, 2.6, .65, .6); let h = sprites.add(SP.EMBLEM, e, x, pos.y + 1.15, z, .42, .85, .85); sprites.rot(h, 0, -.7); h = sprites.add(SP.STAR, e, x, pos.y + 1.1, z, .2, 1.7, 1.3); sprites.rot(h, 0, -.6); shells.add(SH.PILLAR, e, x, g, z, .32, .8, 3.6, .1, .5, [0]);
    for (let i = cnt(14); i--;) { const a = i / 14 * TAU, ink = e !== 1 && i % 4 === 0, bub = e === 1 && i % 2; part(bub ? PT.BUBBLE : e === 1 ? PT.DROP : ink ? PT.INK : PT.SPARK, x + Math.sin(a) * .5, g + .2, z + Math.cos(a) * .5, Math.sin(a) * 2.6, R(2, 5), Math.cos(a) * 2.6, R(.3, .55), .055, .015, ink ? P.ink : P.hot, ink ? P.ink : P.mid, ink ? 0 : .3, 2.5, 3, bub ? 0 : .05); } dustRing(x, g, z, 1.1, 7, .26, .5); backFlash(pos, e, 16, .2);
  };
  fx.heal = obj => {
    const G = PAL[1], p = new THREE.Vector3(); obj.getWorldPosition(p); const h = shells.add(SH.HELIX, 1, p.x, p.y, p.z, .8, .68, 1.9, 1.25, .36, [rnd(), 6, .4, .85]), r = decals.add(D.RING, 1, p.x, 0, p.z, .5, 1.2, 1.2, .3, .2);
    task((dt, t) => { obj.getWorldPosition(p); shells.move(h, p.x, p.y, p.z); decals.move(r, p.x, 0, p.z); t.a += dt * cnt(26); while (t.a > 1) { t.a--; const a = rnd() * TAU; part(rnd() < .5 ? PT.STAR : PT.BUBBLE, p.x + Math.sin(a) * .5, p.y + R(.1, 1), p.z + Math.cos(a) * .5, .1, R(.7, 1.5), 0, R(.5, .8), R(.05, .10), .03, G.hot, G.main, .3, 1, 0, 0, 0, M.SWIRL); } return t.t < .55; });
  };
  const shieldOf = new Map();
  fx.shield = (obj, on = true) => {
    const cur = shieldOf.get(obj); if (!on) { if (cur) { sprites.fade(cur.h, .35); cur.on = false; shieldOf.delete(obj); } return; } if (cur) return;
    const p = new THREE.Vector3(); obj.getWorldPosition(p); const s = { on: true, h: sprites.add(SP.SHIELD, 1, p.x, p.y + .95, p.z, 1e5, .94, .94, .92) }; shieldOf.set(obj, s); task(() => { obj.getWorldPosition(p); sprites.move(s.h, p.x, p.y + .95, p.z); return s.on || sprites.ok(s.h); });
  };
  let orbsUp = 0;
  fx.energyOrb = (from, target, element = 'sun', onArrive) => {
    if (orbsUp >= 20 || quiet > T) { if (onArrive) onArrive(); return; } orbsUp++;
    const e = el(element), P = PAL[e], p = new THREE.Vector3().copy(from), v = new THREE.Vector3(S(3.2), R(3.5, 5.5), S(3.2)), q = new THREE.Vector3(), h = sprites.add(SP.ENERGY, e, p.x, p.y, p.z, 1e5, .34, .34), tr = ribbon(null, p, P.main, .06, .26);
    task((dt, t) => { if (quiet > T) { orbsUp--; sprites.kill(h); tr.stop(); if (onArrive) onArrive(); return false; } if (dt <= 0) return true; target.getWorldPosition(q); q.y += 1; const ho = Math.min(1, Math.max(0, (t.t - .32) * 2.2)); v.y -= 9 * dt * (1 - ho); v.multiplyScalar(Math.exp(-dt * (1.6 + ho * 3))); q.sub(p); const d = q.length(); if (ho > 0) v.addScaledVector(q, dt * ho * 90 / Math.max(.6, d)); p.addScaledVector(v, dt); const f = gy(p.x, p.z) + .2; if (p.y < f) { p.y = f; v.y = Math.abs(v.y) * .5; } sprites.move(h, p.x, p.y, p.z); tr.at(p.x, p.y, p.z);
      if (!((ho > 0 && d < .45) || t.t > 3)) return true;
      orbsUp--; sprites.kill(h); tr.stop(); const s = sprites.add(SP.RING, e, p.x, p.y, p.z, .22, .5, .5); sprites.rot(s, 0, .4); for (let i = cnt(5); i--;) part(PT.STAR, p.x + S(.3), p.y + S(.3), p.z + S(.3), 0, .8, 0, R(.25, .4), .10, .02, P.hot, P.main, .4, 1); if (onArrive) onArrive(); return false; });
  };
  fx.levelUp = pos => { const x = pos.x, z = pos.z, g = gy(x, z), P = PAL[0]; decals.add(D.EMBLEM, 0, x, 0, z, 1.1, 2.4, 2.4); decals.add(D.RING, 0, x, 0, z, .7, 3.4, 3.4, .22, .1); decals.add(D.GLOW, 0, x, 0, z, 1, 3.4, 3.4, .66, .6); shells.add(SH.PILLAR, 0, x, g, z, .9, 1.1, 6, .1, .5, [0]); shells.add(SH.HELIX, 0, x, g, z, 1.1, 1, 2.8, 1.5, .34, [0, 6, .5, .9]); shells.add(SH.HELIX, 0, x, g, z, 1.1, 1, 2.8, 1.5, .34, [.5, 6, .5, .9]); for (let i = cnt(22); i--;) { const a = rnd() * TAU, d = R(.4, 1.5); part(i % 3 ? PT.GLOW : PT.STAR, x + Math.sin(a) * d, g + .1, z + Math.cos(a) * d, .15, R(1.4, 3.2), 0, R(.7, 1.3), i % 3 ? .05 : .14, .02, P.hot, P.mid, .4, 1, 0, 0, 0, M.SWIRL, rnd() * .35); } backFlash(pos, 0, 20, .5); };
  fx.spawnMark = pos => { const x = pos.x, z = pos.z, g = gy(x, z); decals.add(D.SPAWN, 2, x, 0, z, .9, 1.15, 1.15); for (let i = cnt(8); i--;) { const a = rnd() * TAU; part(PT.CHUNK, x + Math.sin(a) * .7, g + .02, z + Math.cos(a) * .7, S(.4), R(1, 2.4), S(.4), .45, .035, .025, SAND0, SANDD, 0, .6, 12, 0, S(8), M.FALL, rnd() * .6); } };
  fx.enrage = pos => { const x = pos.x, z = pos.z, g = gy(x, z), P = PAL[3]; decals.add(D.RING, 3, x, 0, z, .6, 5, 5, .3, .1); decals.add(D.BRUSH, 3, x, 0, z, .45, 4.4, 4.4, 18); decals.add(D.GLOW, 3, x, 0, z, .8, 4.6, 4.6, .5, .7); shells.add(SH.PILLAR, 3, x, g, z, .55, 1.5, 5, .35, .7); shells.add(SH.DOME, 3, x, g, z, .45, 3.4, .9, .8); for (let i = cnt(28); i--;) { const a = rnd() * TAU, ink = i % 3 === 0; part(ink ? PT.INK : PT.SPARK, x + Math.sin(a) * 1.2, g + R(.2, 2), z + Math.cos(a) * 1.2, Math.sin(a) * R(2, 7), R(2, 7), Math.cos(a) * R(2, 7), R(.35, .75), ink ? .14 : .06, .015, ink ? P.ink : P.hot, ink ? P.ink : P.mid, ink ? 0 : .4, 3, 0, .06); } flash(x, g + 2, z, 3, 40, .4); };
  fx.ko = pos => { const x = pos.x, z = pos.z, g = gy(x, z), P = PAL[3]; decals.add(D.RING, 3, x, 0, z, .7, 2.6, 2.6, .24, .1); decals.add(D.GLOW, 3, x, 0, z, .9, 2.4, 2.4, .35, .6); const h = sprites.add(SP.STAR, 3, x, g + 1, z, .28, 1.9, 1.2); sprites.rot(h, 0, .8); dustRing(x, g, z, 1.3, 9, .34, .8); for (let i = cnt(16); i--;) { const ink = i % 3 === 0; part(ink ? PT.INK : PT.PETAL, x + S(.4), g + R(.4, 1.5), z + S(.4), S(1.6), R(1, 3.2), S(1.6), R(.8, 1.5), .09, .04, ink ? P.ink : P.main, ink ? P.ink : P.deep, .05, 1.8, 1.6, 0, S(5)); } };
  let emb = false, embA = 0; fx.embers = on => { emb = !!on; };
  fx.speedLines = k => { lineT = Math.max(0, Math.min(1, k || 0)); };

  function update(dt) {
    T += dt; U.uT.value = T; U.uCalm.value = ctx.reduceFlash ? .3 : 1; const c = ctx.camera, h = ctx.renderer.domElement.height || 1080; U.uPx.value = 2 * Math.tan((c.fov || 50) * Math.PI / 360) / h;
    for (let i = tasks.length - 1; i >= 0; i--) { const t = tasks[i]; t.t += dt; if (!t.fn(dt, t)) { const j = tasks.indexOf(t); if (j >= 0) { tasks[j] = tasks[tasks.length - 1]; tasks.pop(); } } }
    if (emb && dt > 0) { embA += dt * cnt(9); c.getWorldPosition(cam); c.getWorldDirection(v1); while (embA > 1) { embA--; const d = R(3, 13), a = S(1.1), sx = Math.sin(a), cx = Math.cos(a), x = cam.x + (v1.x * cx - v1.z * sx) * d, z = cam.z + (v1.z * cx + v1.x * sx) * d; part(PT.GLOW, x, gy(x, z) + R(.1, 2.4), z, R(.15, .5), R(.08, .3), 0, R(2.5, 4.5), R(.012, .028), .008, PAL[0].main, PAL[0].mid, .6, 1, 0, 0, 0, M.SWIRL); } }
    decals.tick(); teles.tick(); shells.tick(); sprites.tick(); tickTrails(dt);
    if (dirtyHi >= 0) { pbuf.clearUpdateRanges(); pbuf.addUpdateRange(dirtyLo * 24, (dirtyHi - dirtyLo + 1) * 24); pbuf.needsUpdate = true; }
    if (pEnd <= T) { pg.instanceCount = 0; pm.visible = false; ph = pMax = 0; } else { pg.instanceCount = pMax; pm.visible = true; }
    let f = 0; for (let i = 0; i < FN; i++) if (fUse[i]) f = i + 1; flasks.count = f; flasks.visible = f > 0;
    for (const g of ghostAll) { const k = (g.end - T) / g.life; let far = 1; if (g.obj) { g.obj.getWorldPosition(v1); far = Math.min(1, Math.max(0, (Math.hypot(v1.x - g.px, v1.z - g.pz) - .45) / .7)); } g.material.uniforms.uA.value = k > 0 ? Math.min(1, k * 1.15) * far * .8 : 0; /* never tints the live body */ if (k <= 0 && g.end >= 0) { g.end = -1; for (const m of g.ms) m.visible = false; } }
    light.intensity = T < lE ? lI * Math.pow((lE - T) / lL, 1.5) : 0;
    const lk = lineU.uK.value; lineU.uK.value = Math.abs(lk - lineT) < .01 ? lineT : lk + (lineT - lk) * Math.min(1, (dt || .016) * 14); lines.visible = lineU.uK.value > .01; lineU.uAsp.value = c.aspect || 1.78;
  }
  function clear() { quiet = -1; orbsUp = 0; tasks.length = 0; blastT = blT = -9; decals.clear(); teles.clear(); shells.clear(); sprites.clear(); pEnd = -1; ph = pMax = 0; dirtyLo = PC; dirtyHi = -1; pg.instanceCount = 0; pm.visible = false; for (const t of trails) { t.on = t.dying = false; t.gen++; t.n = 0; } rmesh.visible = false; for (let i = 0; i < FN; i++) { fUse[i] = null; hideFlask(i); } shieldOf.clear(); for (const g of ghostAll) { g.end = -1; for (const m of g.ms) m.visible = false; } lE = -1; light.intensity = 0; lineT = lineU.uK.value = 0; lines.visible = false; }
  setGround(ctx.heightAt || null);
  /** Call once while loading. Draws every effect material (body ghosts included) into a small HalfFloat target,
   *  through the real scene: programs are keyed by target type and light counts, so anything else would miss. Add lights first. */
  let warmed = null;
  function warm() {
    if (warmed) return; const r = ctx.renderer, tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3)); tri.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(9), 3)); tri.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12), 4)); tri.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(12), 4));
    const bone = new THREE.Bone(), sk = new THREE.SkinnedMesh(tri, ghostMat()), pl = new THREE.Mesh(tri, ghostMat()); sk.add(bone); sk.bind(new THREE.Skeleton([bone])); sk.frustumCulled = pl.frustumCulled = false; root.add(sk, pl); warmed = [sk.material, pl.material]; // kept so the programs stay cached
    const o = [decals.mesh, teles.mesh, shells.mesh, sprites.mesh, pm, rmesh, flasks, lines], v = o.map(m => m.visible), n = o.map(m => m.geometry.instanceCount), fc = flasks.count; for (const m of o) { m.visible = true; if (m.geometry.instanceCount === 0) m.geometry.instanceCount = 1; } flasks.count = Math.max(1, fc);
    const rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType }), old = r.getRenderTarget(); r.setRenderTarget(rt); r.render(ctx.scene, ctx.camera); r.setRenderTarget(old); rt.dispose();
    o.forEach((m, i) => { m.visible = v[i]; if (m.geometry.isInstancedBufferGeometry) m.geometry.instanceCount = n[i]; }); flasks.count = fc; root.remove(sk, pl); tri.dispose(); sk.skeleton.dispose();
  }
  return { group: root, update, clear, setGround, warm, ...fx, stats: () => ({ decals: decals.geo.instanceCount, teles: teles.geo.instanceCount, shells: shells.geo.instanceCount, sprites: sprites.geo.instanceCount, particles: pg.instanceCount, tasks: tasks.length }) };
}
