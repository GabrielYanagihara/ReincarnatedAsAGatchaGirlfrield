const $=s=>document.querySelector(s);
const chapters=[...document.querySelectorAll('#chapters details')];
chapters.forEach((step,i)=>step.addEventListener('toggle',()=>{
 if(!step.open)return;
 chapters.forEach(s=>{if(s!==step)s.open=false});
 $('#still').src=step.dataset.img;
 $('#still').alt=step.dataset.alt;
 $('#caption').textContent='0'+(i+1)+'   /   '+step.dataset.alt;
}));
$('.trailer').onclick=()=>{const v=$('video');v.play().catch(()=>{});};
const form=$('#maker'), out=$('textarea'), copy=$('#copy');
form.onsubmit=e=>{
 e.preventDefault();
 const [a,t,b,u]=[...form.querySelectorAll('input')].map(x=>x.value.trim()||x.placeholder);
 out.value=[
 'Design a pair of original playable heroes for a third-person, single-player fantasy game. Use only reference photos we have permission to use.',
 'Hero 1 — '+a+'. A recognizable trait is “'+t+'”. Build their stance, outfit and signature move around it.',
 'Hero 2 — '+b+'. A recognizable trait is “'+u+'”. Give them a contrasting silhouette and a skill that helps their partner.',
 'Pitch a team combo where one hero leaves an effect in the arena and the other transforms it when they swap in. Explain how their two traits make the move work. Give each hero a walk, a light attack, a heavy attack and an ultimate.',
 'Art direction — painted anime portraits, warm rim light and complementary palettes. Make a separate full-body A-pose sheet for each hero, showing front, side and back at the same scale with clear hands and feet. No labels or scenery.',
 'Prototype — use Unity, a shared camera, WASD movement, J to attack, E for skills, and 1 / 2 to switch in place. Keep existing effects alive through a swap. Test the combo against one training dummy first.'
 ].join('\n\n');
 $('#save').href='data:text/plain;charset=utf-8,'+encodeURIComponent(out.value);
 $('#brief').hidden=false;copy.textContent='Copy prompt';out.focus();out.scrollIntoView({block:'nearest'});
};
copy.onclick=async()=>{try{await navigator.clipboard.writeText(out.value);copy.textContent='Copied!'}catch{out.select();copy.textContent='Press Ctrl/Cmd + C'}};
form.addEventListener('input',()=>{document.querySelector('#brief').hidden=true});
