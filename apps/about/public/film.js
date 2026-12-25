const $=i=>document.getElementById(i),all=s=>[...document.querySelectorAll(s)]
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),mix=(a,b,f)=>a+(b-a)*f,ease=f=>f*f*(3-2*f),part=(p,a,b)=>clamp((p-a)/(b-a))
const calm=matchMedia('(prefers-reduced-motion: reduce)'),wide=matchMedia('(min-width:700px) and (orientation:landscape)')
// The recorded window is 1200 x 786. Images are 1.4 times that.
const W=1200,H=786,Z=1.4,ALL=[0,0,W,H],TERM=[353,500,843,253],LOW=[53,500,745,250]
const S=['hero',...all('[data-s]').map(e=>e.dataset.s)],boxes=all('[data-s]')
// Camera stops of a scene: [progress, region on wide screens, region on phones]
const VIEW={hero:[[0,ALL,[626,40,570,570]]],
 link:[[0,[300,230,600,393],[372,250,458,270]],[.5,[300,230,600,393],[372,250,458,270]],[.75,ALL,[0,36,640,640]]],
 shell:[[0,TERM,[353,500,660,253]]],
 copilot:[[0,[640,386,560,366],[800,490,400,262]],[.3,[640,386,560,366],[800,490,400,262]],[.38,[640,60,560,366],[800,70,400,400]],[.5,[640,60,560,366],[800,70,400,400]],[.6,[53,62,745,435],[53,62,540,435]],[.74,[53,62,745,435],[53,62,540,435]],[.86,ALL,[53,400,640,350]]],
 build:[[0,LOW,[53,500,560,250]]],
 sim:[[0,[53,68,1142,427],[420,84,520,410]]],
 data:[[0,[53,68,1142,427],[478,86,712,410]]],
 debug:[[0,ALL,[349,60,560,430]],[.55,ALL,[349,60,560,430]],[.68,ALL,[44,40,420,420]]],
 git:[[0,LOW,[53,500,600,250]]],
 gh:[[0,LOW,[53,500,620,250]],[.7,LOW,[53,500,620,250]],[1,ALL,[53,36,745,716]]]}
// Which frame shows at which progress, where even spacing would not do
const PACE={link:[[0,0],[.52,0],[.53,1]],copilot:[[.03,0],[.3,12],[.5,16],[.62,17],[.7,18],[.8,19],[.95,22]],debug:[[.08,0],[.4,8],[.6,9],[.75,10],[.95,11]]}
// Motion that the page draws, so that it runs at the display's rate and not at that of the recorded frames.
// All sizes are in image pixels.
// The later frame of these scenes hides the robot. It drives the circle that drive.drive(2.0, 1.2) makes.
const RING={hero:{x:1282,y:356.5,r:70,from:-.99,rate:1.2},sim:{x:958,y:307.2,r:101.2,from:-1.62,sweep:7.26}}
// The plot of the data scene is one long strip, stitched from the recorded frames, that slides by `far`. The legend stays.
const PLOT={x:725,y:200,w:917,h:470,far:486,strip:25,legend:26,at:[735,210]}
// A scene is film/<name>.webp, its first frame, and film/<name>.json: for each later frame the rectangles
// [x, y, w, h, image] that differ from the first, and those images as base64 WebP.
const FILM=Object.fromEntries(S.map(k=>[k,{n:1,frames:[],pics:[],asked:false}]))
async function load(f,n,src,k){const m=new Image;m.src=src;await m.decode();f.pics[n]=m;if(!n||k===S[at]){dirty=true;wake()}}
async function ask(k){const f=FILM[k];if(f.asked)return;f.asked=true
 try{const data=fetch(`/film/${k}.json`).then(r=>{if(!r.ok)throw Error(r.status);return r.json()})
  await Promise.all([load(f,0,`/film/${k}.webp`,k),data])
  const{frames,imgs}=await data;f.frames=frames;f.n=frames.length+1;let i=0
  // Two at a time, decoded before use, so a scene that loads does not hold up the scroll
  const next=async()=>{while(i<imgs.length){const n=i++;await load(f,n+1,'data:image/webp;base64,'+imgs[n],k)}}
  // Both end before a retry starts
  const bad=(await Promise.allSettled([next(),next()])).find(r=>r.reason);if(bad)throw bad.reason
 }catch{setTimeout(()=>{f.asked=false;wake()},3000)}}
const run=p=>part(p,.04,.92)
function frameOf(k,p){const f=FILM[k],P=PACE[k];if(k==='sim')return+(run(p)>0&&f.n>1);if(!P)return Math.round(run(p)*(f.n-1));let i=0;while(i<P.length-2&&p>=P[i+1][0])i++;return clamp(Math.floor(mix(P[i][1],P[i+1][1],part(p,P[i][0],P[i+1][0]))+.001),0,f.n-1)}
function region(k,p){const V=VIEW[k],c=wide.matches?1:2;let i=0;while(i<V.length-1&&p>=V[i+1][0])i++;const A=V[i],B=V[i+1];return B?A[c].map((n,j)=>mix(n,B[c][j],ease(part(p,A[0],B[0])))):A[c]}
const cv=$('view'),cx=cv.getContext('2d',{alpha:false})
let at=0,vh=1,fw=1,fh=1,dpr=1,spans=[],end=0,cur=-1,rows=[],dirty=true,shown='',began=0
function measure(){vh=innerHeight;dpr=Math.min(devicePixelRatio||1,2);fw=$('frame').clientWidth;fh=$('frame').clientHeight
 const w=Math.round(fw*dpr),h=Math.round(fh*dpr);if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}
 const st=$('stage').offsetHeight;if(!wide.matches)document.documentElement.style.setProperty('--stage',st+'px')
 spans=[[0,0],...boxes.map(e=>{const box=e.firstElementChild,a=e.getBoundingClientRect().top+scrollY-(wide.matches?vh*.15:st);return[a,a+e.offsetHeight-box.offsetHeight]})]
 end=spans.at(-1)[1]+vh;rows=all('.inside li').map(e=>{const r=e.getBoundingClientRect();return[e,r.top+scrollY+r.height/2]});dirty=true;wake()}
function paint(k,n,view,alpha){const f=FILM[k],b=f.pics[0];if(!b)return
 cx.globalAlpha=alpha;cx.setTransform(view.s*dpr/Z,0,0,view.s*dpr/Z,view.x*dpr,view.y*dpr);cx.drawImage(b,0,0)
 // while a frame is still loading, show the closest earlier one
 for(let i=n;i>0;i--){const r=f.frames[i-1]??[];if(r.every(q=>f.pics[q[4]+1])){for(const q of r)cx.drawImage(f.pics[q[4]+1],q[0],q[1]);break}}}
function robot(R,a){cx.translate(R.x,R.y);cx.scale(R.r/70,R.r/70);cx.rotate(-a);cx.translate(70,0)
 cx.lineWidth=4;cx.strokeStyle='#f00';cx.strokeRect(-18.5,-20.5,37,41)
 cx.lineWidth=2.6;cx.strokeStyle='#0f0';cx.beginPath();cx.moveTo(0,-8.5);cx.lineTo(9,9.5);cx.lineTo(-9,9.5);cx.closePath();cx.stroke()}
// Runs after paint and keeps its transform
function move(k,A,q,now){const R=RING[k],{pics}=FILM[k]
 if(R&&A&&pics[1]){if(R.rate)began||=now;robot(R,R.from+(R.rate?(now-began)/1000*R.rate:q*R.sweep))}
 if(k==='data'&&pics[PLOT.strip]&&pics[PLOT.legend]){const{x,y,w,h,far}=PLOT;cx.drawImage(pics[PLOT.strip],q*far,0,w,h,x,y,w,h);cx.drawImage(pics[PLOT.legend],...PLOT.at)}}
function camera(A,B,t){t=ease(t);const fit=r=>Math.min(fw/r[2],fh/r[3]),min=Math.max(fw/W,wide.matches?0:fh/H)
 let s=Math.exp(mix(Math.log(fit(A)),Math.log(fit(B)),t))*(1-.16*Math.sin(Math.PI*t));s=Math.max(s,min)
 const at=(j,view,size)=>{const c=mix(A[j]+A[j+2]/2,B[j]+B[j+2]/2,t);return size*s<=view?(view-size*s)/2:clamp(view/2-c*s,view-size*s,0)}
 return{s,x:at(0,fw,W),y:at(1,fh,H)}}
function draw(y,now){let i=0;while(i<spans.length-1&&y>=spans[i+1][0])i++
 const[a,b]=spans[i];let p=b>a?part(y,a,b):0,g=i<spans.length-1?part(y,b,spans[i+1][0]):0;if(calm.matches){p=i?1:0;g=0}
 at=i;const k=S[i],n=S[i+1]??k;ask(k);if(FILM[k].pics[0]){ask(n);if(i>0)ask(S[i-1])}
 const lap=k==='hero'&&!calm.matches,A=lap&&FILM.hero.pics[1]?1:frameOf(k,p),B=frameOf(n,0),x=FILM[n].pics[0]?ease(part(g,.3,.7)):0
 const v=camera(region(k,p),g?region(n,0):region(k,p),part(g,.08,.92)),key=[k,A,x.toFixed(3),v.s.toFixed(4),v.x.toFixed(1),v.y.toFixed(1),k==='sim'||k==='data'?run(p).toFixed(5):''].join()
 const drives=lap&&A===1,still=key===shown&&!dirty
 if(FILM[k].pics[0]&&(!still||drives)){shown=key;dirty=false;cx.save();cx.setTransform(1,0,0,1,0,0);cx.globalAlpha=1
  // With the camera still, repaint only where the robot drives
  if(still){const z=v.s*dpr/Z,R=RING.hero,e=R.r+32;cx.beginPath();cx.rect(Math.floor(v.x*dpr+(R.x-e)*z),Math.floor(v.y*dpr+(R.y-e)*z),Math.ceil(2*e*z)+1,Math.ceil(2*e*z)+1);cx.clip()}
  cx.fillStyle='#181818';cx.fillRect(0,0,cv.width,cv.height)
  if(x<1){paint(k,A,v,1);move(k,A,run(p),now)}
  if(x>0)paint(n,B,v,x);cx.restore()}
 const m=ease(part(i+g,.15,.8));$('story').style.setProperty('--bg',`rgb(${mix(243,237,m)|0} ${mix(206,241,m)|0} ${mix(98,244,m)|0})`)
 return lap&&g<.7}
let raf=0,prev=0,lit
function wake(){if(!raf){prev=performance.now();raf=requestAnimationFrame(tick)}}
function tick(now){raf=0;const dt=clamp((now-prev)/1000,0,.05),y=Math.min(scrollY,end);prev=now
 if(cur<0||calm.matches)cur=y;else{cur+=(y-cur)*(1-Math.exp(-dt*12));if(Math.abs(y-cur)<.3)cur=y}
 const playing=draw(cur,now)
 const mid=scrollY+vh*.55;let best,d=1e9;for(const[e,c]of rows)if(Math.abs(c-mid)<d){d=Math.abs(c-mid);best=e}
 if(best!==lit){lit?.classList.remove('on');best?.classList.add('on');lit=best}
 if(cur!==y||(playing&&!document.hidden))raf=requestAnimationFrame(tick)}
addEventListener('scroll',wake,{passive:true});addEventListener('resize',measure);document.addEventListener('visibilitychange',wake)
new ResizeObserver(measure).observe($('story'));document.fonts.ready.then(measure);measure()
