// Shared cel shading: 2-tone ramp, warm rim, hit flash, dissolve, skinned inverted-hull outline.
import * as THREE from 'three';
let ramp;
function gradient(){ if(ramp) return ramp; const w=64,d=new Uint8Array(w*4); for(let i=0;i<w;i++){ const x=i/(w-1), s=THREE.MathUtils.smoothstep(x,.44,.53), v=Math.round(255*(.56+.44*s)); d.set([v,v,v,255],i*4);} ramp=new THREE.DataTexture(d,w,1); ramp.minFilter=ramp.magFilter=THREE.LinearFilter; ramp.generateMipmaps=false; ramp.needsUpdate=true; return ramp; }
/** opts: any MeshToonMaterial parameter plus rim (0..1), rimColor, shade (shadow tint). Per-material uniforms at mat.userData.u: uFlash(vec4 rgb,amount) uDissolve uTint(vec4) */
export function toonMaterial({rim=.35,rimColor=0xffe2b0,shade=0xc98f86,...o}={}){
  const m=new THREE.MeshToonMaterial({gradientMap:gradient(),...o});
  const u=m.userData.u={uFlash:{value:new THREE.Vector4(1,1,1,0)},uTint:{value:new THREE.Vector4(1,1,1,0)},uDissolve:{value:0},uDisColor:{value:new THREE.Color(3,1.6,.4)},uRim:{value:rim},uRimColor:{value:new THREE.Color(rimColor)},uShade:{value:new THREE.Color(shade)}};
  m.onBeforeCompile=s=>{ Object.assign(s.uniforms,u);
    s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vTP;').replace('#include <begin_vertex>','#include <begin_vertex>\nvTP=position;');
    s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
varying vec3 vTP; uniform vec4 uFlash,uTint; uniform float uDissolve,uRim; uniform vec3 uDisColor,uRimColor,uShade;
float tH(vec3 p){return fract(sin(dot(p,vec3(12.99,78.23,37.72)))*43758.5453);}
float tN(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(tH(i),tH(i+vec3(1,0,0)),f.x),mix(tH(i+vec3(0,1,0)),tH(i+vec3(1,1,0)),f.x),f.y),mix(mix(tH(i+vec3(0,0,1)),tH(i+vec3(1,0,1)),f.x),mix(tH(i+vec3(0,1,1)),tH(i+vec3(1,1,1)),f.x),f.y),f.z);}`)
    .replace('#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
float dN=tN(vTP*9.)*.7+tN(vTP*23.)*.3; if(uDissolve>0.&&dN<uDissolve*1.05) discard;`)
    .replace('#include <opaque_fragment>',`
float lum=dot(reflectedLight.directDiffuse,vec3(.333))/max(.02,dot(diffuseColor.rgb,vec3(.333)));
outgoingLight=mix(outgoingLight*mix(vec3(1.),uShade*1.25,.55),outgoingLight,smoothstep(.45,.95,lum));
float fr=pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.); outgoingLight+=uRimColor*fr*uRim*(.35+.65*smoothstep(.3,.9,lum));
outgoingLight=mix(outgoingLight,outgoingLight*uTint.rgb+uTint.rgb*fr*.8,uTint.a);
outgoingLight=mix(outgoingLight,uFlash.rgb,uFlash.a);
if(uDissolve>0.) outgoingLight+=uDisColor*(1.-smoothstep(0.,.09,dN-uDissolve*1.05));
#include <opaque_fragment>`); };
  m.customProgramCacheKey=()=>'toon2'; return m;
}
/** Replace every standard material under root by toon materials, keeping maps. Returns the list of new materials. */
export function toonify(root,opts={}){ const done=new Map(); root.traverse(o=>{ if(!o.isMesh||o.userData.outline) return; const f=a=>{ if(!done.has(a)){ const t=toonMaterial({map:a.map||null,color:a.color?.clone()??0xffffff,emissiveMap:a.emissiveMap||null,emissive:a.emissive?.clone()??0,emissiveIntensity:a.emissiveIntensity??1,alphaTest:a.alphaTest||0,transparent:a.transparent,opacity:a.opacity,side:a.side,vertexColors:a.vertexColors,...opts}); t.name=a.name; done.set(a,t);} return done.get(a); }; o.material=Array.isArray(o.material)?o.material.map(f):f(o.material); }); return [...done.values()]; }
/** Inverted-hull outline. width in metres. Works for Mesh and SkinnedMesh. */
export function addOutline(root,{width=.008,color=0x3a1d14}={}){ const list=[]; root.traverse(o=>{ if(o.isMesh&&!o.userData.outline&&!o.userData.noOutline) list.push(o); }); return list.map(o=>{
  const mat=new THREE.MeshBasicMaterial({color,side:THREE.BackSide}); const u=mat.userData.u={uW:{value:width}};
  mat.onBeforeCompile=s=>{ s.uniforms.uW=u.uW; s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nuniform float uW;').replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed+=normalize(normal)*uW;'); }; mat.customProgramCacheKey=()=>'outline2';
  let m; if(o.isSkinnedMesh){ m=new THREE.SkinnedMesh(o.geometry,mat); m.bind(o.skeleton,o.bindMatrix); } else m=new THREE.Mesh(o.geometry,mat);
  m.userData.outline=true; m.castShadow=m.receiveShadow=false; m.frustumCulled=o.frustumCulled; m.name=o.name+'_outline'; m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale); o.parent.add(m); return m; }); }
