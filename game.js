const canvas=document.querySelector('canvas'),bar=document.querySelector('progress'),statusLine=document.querySelector('#status'),splash=document.querySelector('#splash');
const full=document.querySelector('#full');let player;
full.disabled=true;
function fail(msg){
 splash.hidden=false;bar.hidden=true;statusLine.textContent='Could not start the game.';
 const error=document.querySelector('#error');error.hidden=false;error.textContent=String(msg).slice(0,200)+' Try reloading in a desktop browser with WebGL 2 enabled.';
}
async function start(){
 const info=await fetch('arena.json').then(r=>r.json());
 let bytes=0;
 const chunks=await Promise.all(info.files.map(async f=>{
 const r=await fetch(f);
 if(!r.ok)throw Error('Download failed for '+f);
 const reader=r.body.getReader(),pieces=[];
 while(true){
 const {done,value}=await reader.read();if(done)break;
 pieces.push(value);bytes+=value.length;
 bar.value=bytes*72/info.size;
 statusLine.textContent='Loading the arena  ·  '+Math.round(bytes/1e6)+' / '+Math.round(info.size/1e6)+' MB';
 }
 return new Blob(pieces);
 }));
 if(bytes!==info.size)throw Error('Incomplete game data.');
 const url=URL.createObjectURL(new Blob(chunks,{type:'application/octet-stream'}));
 try{
 player=await createUnityInstance(canvas,{dataUrl:url,frameworkUrl:'Terrace.framework.js.unityweb',codeUrl:'Terrace.wasm.unityweb',streamingAssetsUrl:'StreamingAssets',companyName:'Sunward',productName:'Party of Two',productVersion:'0.5.0',devicePixelRatio:1,showBanner:(msg,type)=>{if(type==='error')fail(msg)}},p=>{
 bar.value=72+28*p;statusLine.textContent='Starting Unity  ·  '+Math.round(bar.value)+'%';
 });
 }finally{URL.revokeObjectURL(url)}
 splash.hidden=true;full.disabled=false;canvas.focus();
}
canvas.addEventListener('contextmenu',e=>e.preventDefault());
canvas.addEventListener('pointerdown',()=>canvas.focus());
full.onclick=()=>{canvas.focus();player.SetFullscreen(1)};
start().catch(fail);

