// 目標すごろく（1：毎日の「できた」　2：満月と新月）　作成：2026-12-31　指示者：島袋悠
// このファイルは GitHub で公開される。名前・記録・旅行の日付・目標の文はここに書かない（スプレッドシートから届く）
(function(){
'use strict';
const $=i=>document.getElementById(i),calm=matchMedia('(prefers-reduced-motion:reduce)').matches,esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const load=k=>{try{return localStorage.getItem(k)||''}catch{return ''}},keep=(k,v)=>{try{localStorage.setItem(k,v)}catch{}};
const START=Core.SUGO_START,plus=Core.addDays,jp=Core.dateLabel,today=()=>window.TECHOU_NOW||Core.now().date,num=k=>Number(k.slice(8)),gap=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/864e5);
// 道。[id, 名前, 色, 横の位置]
const L=[['rp','ロープレ','#d3341f',42],['ap','アプリ','#1d2b57',118],['ai','院内AI','#137a8a',282],['ob','おばあちゃん','#8b5e3c',356],['yk','整える','#6b4fa0',200]];
const T=[['rp','ロープレした',0],['apo','アポが取れた',0],['ap','アプリを進めた',1],['ob','',3,'#d6246e'],['o2','',3,'#8ac926'],['hi','昼に整えた',4],['ne','23時に布団',4]];
const OC={ob:'#d6246e',o2:'#8ac926'},W={rp:'一歩ずつ、着実に！',apo:'旗が立った！',ap:'アプリの道が光った！',ob:'ピョンと3マス！今日はもう、ひと休みしても大丈夫。',o2:'ピョンと3マス！会えたね。今日はもう、ひと休みしても大丈夫。',hi:'チーン。休めたことが、いちばんの一歩。',ne:'おやすみのお月さまがついた！'};
let data={days:{},items:[],moons:{},rests:[],set:{}},ready=false,now=today(),shownOlder=0,old={},snd=load('techou.sugoSound')!=='off',ac,reopen=null,loadedAt=0;

/* ---------- GAS を呼ぶ（つなぎ先は手帳と同じ場所に入っている） ---------- */
const send=b=>window.TECHOU_TRANSPORT?window.TECHOU_TRANSPORT(JSON.stringify(b)):fetch(load('techou.gasUrl'),{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(b),redirect:'follow',credentials:'omit'}).then(r=>r.json());
const ask=(action,d)=>send({...d,action,token:load('techou.token')}).then(r=>{if(!r.ok)throw new Error(/知らない命令/.test(r.error)?'Google 側のプログラムが古いままです。更新してから開き直してください':r.error);return r});
const why=e=>e instanceof TypeError||e instanceof SyntaxError?'通信できませんでした。電波を確かめてください':e.message;
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);

/* ---------- 「できた」を送る ----------
 * 押した結果は、届くまで端末に控えておく（日付と項目だけ）。届かなかったら画面に出し、もう一度送れるようにする */
const PKEY='techou.sugoPending';let pend={},chain={};const failed={};
try{pend=JSON.parse(load(PKEY)||'{}')||{}}catch{pend={}}
Object.keys(pend).forEach(k=>failed[k]=1);          // 前に開いたとき、届いたかわからないまま閉じた分
const put=(d,k,on)=>{const v=data.days[d]=data.days[d]||{};if(on)v[k]=true;else delete v[k]};
const showFail=()=>{const n=Object.keys(failed).length;$('failBox').hidden=!n;if(n)$('failText').textContent=`まだ保存していない「できた」が${n}つあります：${Object.keys(failed).map(x=>{const[d,k]=x.split('|');return jp(d).replace(/（.*/,'')+' '+nameOf(k)+(pend[x]?'':'の取り消し')}).join('、')}`};
const push=x=>{const[d,k]=x.split('|');chain[x]=(chain[x]||Promise.resolve()).then(()=>{if(!(x in pend))return;const on=pend[x];return ask('setSugoDay',{date:d,key:k,on}).then(()=>{if(pend[x]===on){delete pend[x];delete failed[x];keep(PKEY,JSON.stringify(pend))}},e=>{if(pend[x]===on){failed[x]=1;$('msg').textContent='保存できませんでした：'+why(e)}})}).then(()=>{showFail();draw();if(reopen)reopen()})};
const resend=()=>{const a=Object.keys(failed);if(!a.length)return;a.forEach(x=>delete failed[x]);$('msg').textContent='もう一度送っています…';showFail();a.forEach(push);Promise.all(a.map(x=>chain[x])).then(()=>{if(!Object.keys(failed).length)$('msg').textContent='保存できました。'})};
$('retry').onclick=resend;window.addEventListener('online',()=>{if(ready)resend()});

/* ---------- 音 ---------- */
const tone=(h,d,v)=>{if(!snd)return;try{ac??=new AudioContext();ac.resume();const t=ac.currentTime;[1,1.007,2.76].forEach((m,i)=>{const o=ac.createOscillator(),g=ac.createGain();o.frequency.value=h*m;g.gain.setValueAtTime(v/(i===2?4:1),t);g.gain.exponentialRampToValueAtTime(.0001,t+d/(i===2?2:1));o.connect(g).connect(ac.destination);o.start();o.stop(t+d)})}catch{}},chin=()=>tone(2100,3.2,.14);
/* ---------- 絵（見本のまま） ---------- */
const die=i=>{const O=[[[50,50]],[[30,30],[70,70]],[[27,27],[50,50],[73,73]],[[30,30],[70,30],[30,70],[70,70]],[[28,28],[72,28],[50,50],[28,72],[72,72]],[[30,25],[70,25],[30,50],[70,50],[30,75],[70,75]]];return `<svg viewBox="0 0 100 106" aria-hidden="true"><rect y="6" width="100" height="100" rx="22" fill="#c9c9c4"/><rect width="100" height="100" rx="22" fill="#f4f4f1"/>${O[i].map(o=>`<circle cx="${o[0]}" cy="${o[1]}" r="${i?9:17}" fill="${i?'#1d2b57':'#ee7a22'}"/>`).join('')}</svg>`};
const tree=(x,y,k=1)=>`<g transform="translate(${x} ${y}) scale(${k})"><path d="M0 0V-16" stroke="#6b4a2a" stroke-width="6"/><circle cy="-26" r="16" fill="#3f7f45"/><circle cx="-5" cy="-31" r="7" fill="#5a9c57"/></g>`,
palm=(x,y,k=1)=>`<g transform="translate(${x} ${y}) scale(${k})"><path d="M0 0Q-5-20 3-40" fill="none" stroke="#7a522c" stroke-width="6"/><path d="M3-40Q-16-52-26-34Q-10-42 3-40Q-8-60 14-60Q8-48 3-40Q24-54 32-34Q16-42 3-40" fill="#3f7f45"/></g>`,
home=(x,y,c,k=1)=>`<g transform="translate(${x} ${y}) scale(${k})"><rect x="-22" y="-26" width="44" height="26" fill="#fff"/><path d="M-30-24L0-48L30-24Z" fill="${c}"/><rect x="-5" y="-16" width="11" height="16" fill="#6b4a2a"/></g>`,
band=(y,c,a,H)=>`<path d="M0 ${y}Q100 ${y-a} 200 ${y}T400 ${y}V${H}H0Z" fill="${c}"/>`,
star=(x,y,r,c='#fff',k='tw')=>`<path class="${k}" transform="translate(${x} ${y}) scale(${r})" fill="${c}" d="M0-10L2.5-2.5L10 0L2.5 2.5L0 10L-2.5 2.5L-10 0L-2.5-2.5Z"/>`,
ship='<path d="M-11 2H11L8 8H-8Z" fill="#1d2b57"/><path d="M-6 2V-4H5V2M0-4V-9" fill="none" stroke="#1d2b57" stroke-width="2.5"/>',
kid=c=>`<ellipse cy="1" rx="11" ry="3.5" opacity=".3"/><path d="M-11 0Q-9-20 0-20T11 0Z" fill="${c}" stroke="#fff" stroke-width="2"/><circle cy="-26" r="10" fill="#ffd9b0" stroke="#fff" stroke-width="2"/><path d="M-10-27Q-9-38 0-38T10-27Q3-33-10-27Z" fill="#17181c"/><circle cx="-3.5" cy="-24.5" r="1.4"/><circle cx="3.5" cy="-24.5" r="1.4"/><path d="M-2.5-21Q0-18.500 2.500-21" fill="none" stroke="#17181c" stroke-width="1.4"/>`;
const wrap=s=>{const c=[...s],a=[];for(let i=0;i<c.length&&a.length<4;i+=6)a.push(c.slice(i,i+6).join(''));if(c.length>24)a[3]=a[3].slice(0,5)+'…';return a};
/* ---------- 地図 ---------- */
const nameOf=k=>k==='ob'?(data.set.ob||'家のおばあちゃん'):k==='o2'?(data.set.o2||'ごはん便のおばあちゃん'):{rp:'ロープレ',apo:'アポ',ap:'アプリ',hi:'昼の整え',ne:'23時に布団'}[k];
const label=t=>t[1]||nameOf(t[0])+'と話せた';
const resting=d=>data.rests.find(r=>d>=r.from&&d<=r.to);
const sun='<circle r="5" fill="#ee7a22"/><path d="M0-10V-7.5M0 10V7.5M-10 0H-7.5M10 0H7.5M-7-7l1.7 1.7M7 7l-1.7-1.7M-7 7l1.7-1.7M7-7l-1.7 1.7" stroke="#ee7a22" stroke-width="2" stroke-linecap="round"/>',mn='<path d="M3-9A9.5 9.5 0 1 0 9 4A8 8 0 0 1 3-9" fill="#6b4fa0"/>';
const sp=(x,y,r,a,l,fill,str,inner)=>`<g class="sp" tabindex="0" role="button" data-a="${esc(a)}" aria-label="${esc(l)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><circle r="24" fill="transparent"/><circle cy="3" r="${r}" opacity=".25"/><circle class="o" r="${r}" fill="${fill}" stroke="${str}" stroke-width="3"/>${inner}</g>`;
const glow=(x,y)=>star(x-15,y-13,.8)+star(x+15,y+12,.55,'#fff','tw b');
let ST=[];
const drawStage=(si,pos)=>{const s=ST[si],cur=si===ST.length-1,day=data.days,inS=d=>d>=s.from&&d<=s.end;
const its=data.items.filter(v=>!v.drop&&(v.done?inS(v.done):cur)).sort((a,b)=>(a.done?0:1)-(b.done?0:1)||a.done.localeCompare(b.done));
const who=[...s.days,s.end].flatMap(d=>['ob','o2'].filter(o=>day[d]?.[o])),jump=who.length,nob=Math.max(s.days.length<10?3:6,jump*3+3);
const top=104,h=Math.max(s.days.length*50,its.length*104,nob*34),bot=top+h,H=bot+190,my=bot+88,wx=(l,y)=>L[l][3]+7*Math.sin(y/58+l*1.7);
const dy=s.days.map((_,i)=>top+(i+.5)*h/s.days.length),iy=its.map((_,i)=>top+(i+.4)*h/Math.max(its.length,1)),oy=[...Array(nob)].map((_,i)=>top+(i+.5)*h/nob);
const roads=L.map((l,j)=>{let d=`M200 -6C200 40 ${l[3]} 40 ${wx(j,top-8)} ${top-8}`;for(let y=top;y<=bot;y+=12)d+=`L${wx(j,y).toFixed(1)} ${y}`;return d+`C${wx(j,bot)} ${bot+44} 200 ${bot+20} 200 ${my}`});
const bg=[()=>`<rect width="400" height="${H}" fill="#f7c62f"/>${band(150,'#fbd968',30,H)}${home(81,150,'#a83a24',.55)}${home(322,150,'#1d2b57',.55)}${band(top+h*.42,'#45a9b8',12,H)}${palm(20,top+h*.42,.8)}`,
()=>`<rect width="400" height="${H}" fill="#a9cf84"/>${band(230,'#8fc071',30,H)}${band(460,'#77b065',30,H)}${tree(18,240,.8)}${tree(385,480,.8)}<g transform="translate(322 ${bot-34}) scale(.6)"><ellipse rx="26" ry="14" fill="#fff"/><circle cx="24" cy="-8" r="9"/><path d="M-14 10v12M12 10v12" stroke="#17181c" stroke-width="5"/><circle cx="-6" cy="-3" r="6"/></g>`,
()=>`<rect width="400" height="${H}" fill="#1d2b57"/><path d="M-10 420L80 190L150 330L240 170L330 340L400 240V${H}H-10Z" fill="#31447e"/><path d="M200 330Q170 480 205 600T190 ${H}" fill="none" stroke="#6fc3d6" stroke-width="18"/>${[[30,140],[110,200],[300,130],[385,190],[195,90]].map((a,i)=>star(...a,.5,'#f7c62f',i%2?'tw':'tw b')).join('')}`][si%3]();
let c='';
['rp','ap'].forEach((k,j)=>s.days.forEach((d,i)=>{const v=day[d]||{},on=v[k],x=wx(j,dy[i]),r=!on&&resting(d),miss=!on&&!r&&d<now;
c+=sp(x,dy[i],17,'d:'+d,`${jp(d)} ${L[j][1]} ${on?'できた':r?r.name:miss?'お休み':''}`,on?'#ffd84a':r?'#e4f5f8':miss?'#c6c7c9':'#fff',d===now?'#ee7a22':on?'#c98a10':miss?'#a5a6aa':L[j][2],r&&/船|クルーズ/.test(r.name)?ship:`<text class="in" y="5">${r?'休':num(d)}</text>`)+(on?glow(x,dy[i]):'')+(k==='rp'&&v.apo?`<path d="M${x+11} ${dy[i]-6}v-20l15 6l-14 7" fill="#ee7a22" stroke="#17181c" stroke-width="2"/>`:'')}));
s.days.forEach((d,i)=>{const v=day[d]||{},n=!!v.hi+!!v.ne,x=wx(4,dy[i]);
c+=sp(x,dy[i],17,'d:'+d,`${jp(d)} 整える ${v.hi?'昼に整えた':''} ${v.ne?'23時に布団':''}`,n?'#ffd84a':'#efe8fb',d===now?'#ee7a22':n?'#c98a10':'#6b4fa0',n===2?`<g transform="translate(-7 -5) scale(.65)">${sun}</g><g transform="translate(6 5) scale(.75)">${mn}</g>`:v.hi?sun:v.ne?mn:`<text class="in" y="5">${num(d)}</text>`)+(n?glow(x,dy[i]):'')});
its.forEach((v,i)=>{const x=wx(2,iy[i]);c+=sp(x,iy[i],15,'i:'+v.id,v.name+(v.done?' できた':''),v.done?'#ffd84a':'#fff',v.done?'#c98a10':L[2][2],v.done?'<path d="M-6 0L-1 5L7-5" fill="none" stroke="#17181c" stroke-width="3"/>':'')+wrap(v.name).map((t,n)=>`<text x="${x}" y="${iy[i]+31+n*15}">${esc(t)}</text>`).join('')+(v.done?star(x+15,iy[i]-12,.8):'')});
oy.forEach((y,i)=>{const x=wx(3,y),big=i%3===2,on=i<jump*3,oc=OC[who[Math.floor(i/3)]];c+=big?sp(x,y,20,'o:','おばあちゃんのスペシャルマス',on?oc:'#f6ead9',on?'#fff':L[3][2],`<path d="M0-11L3-3.5L11-3L5 2L7 10L0 5.5L-7 10L-5 2L-11-3L-3-3.5Z" fill="${on?(oc==='#8ac926'?'#24400a':'#fff'):L[3][2]}"/>`)+(on?star(x-19,y-14,1)+star(x+19,y+13,.7,'#fff','tw b'):''):`<circle cx="${x}" cy="${y}" r="8" fill="${on?oc:'#fff'}" stroke="${on?'#fff':L[3][2]}" stroke-width="2.5"/>`});
const nm=s.full,face=nm?'#17181c':'#fff';
c+=`<g class="sp" tabindex="0" role="button" data-a="m:${si}" aria-label="${jp(s.end)} ${nm?'満月':'新月'}" transform="translate(200 ${my})"><circle r="58" fill="#1d2b57"/><circle class="o" r="46" fill="${nm?'#ffe58a':'#31447e'}" stroke="#ffe58a" stroke-width="4"/>${nm?'':'<path d="M18-34A39 39 0 1 0 18 34A44 44 0 0 1 18-34" fill="#ffe58a" opacity=".9"/>'}<g transform="scale(1.5)" fill="${face}"><circle cx="-7" cy="-3" r="1.9"/><circle cx="7" cy="-3" r="1.9"/><path d="M-6 4Q0 10 6 4" fill="none" stroke="${face}" stroke-width="2" stroke-linecap="round"/></g><text y="76">${nm?'満月':'新月'} ${Number(s.end.slice(5,7))}/${num(s.end)}　お休みの日</text>${data.set.goalDate===s.end&&data.set.goal?`<text y="92">目標の日：${esc(data.set.goal)}</text>`:''}</g>`;
const pre=now<START;
if(cur)L.forEach((l,j)=>{let x=wx(j,top-8),y=top-6;
if(now===s.end){x=200+[-78,-104,104,78,0][j];y=my+[-14,34,34,-14,-42][j]}else if(!pre){if(j<2||j===4){const i=s.days.indexOf(now);y=dy[i]-9;x=wx(j,dy[i])}
else if(j===2){const i=its.filter(e=>e.done).length-1;if(i>=0){y=iy[i]-9;x=wx(j,iy[i])}}
else{const i=Math.min(jump*3,nob)-1;if(i>=0){y=oy[i]-9;x=wx(j,oy[i])}}}
pos[l[0]]=[x,y,si]});
return `<section class="b${si%3}" aria-label="${si+1}枚目の地図 ${jp(s.from)}から${jp(s.end)}"><svg viewBox="0 0 400 ${H}">${bg}${roads.map((d,j)=>`<path d="${d}" fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${L[j][2]}" stroke-width="3" stroke-dasharray="1 9" stroke-linecap="round" opacity=".7"/>`).join('')}${c}${L.map((l,j)=>`<text x="${l[3]}" y="${cur&&(pre||j===2||j===3)?48:78}" style="fill:${l[2]}">${l[1]}</text>`).join('')}${cur?L.map(l=>`<g transform="translate(${pos[l[0]][0]} ${pos[l[0]][1]})"><g class="pc" data-p="${l[0]}">${kid(l[2])}</g></g>`).join(''):''}</svg></section>`};
const draw=()=>{now=today();ST=Core.sugoStages(now);const cur=ST.length-1,pos={},pre=now<START,s=ST[cur],moonDay=!pre&&now===s.end,r=resting(now);
let h='';for(let i=cur;i>=Math.max(0,cur-shownOlder);i--)h+=drawStage(i,pos);$('map').innerHTML=h;$('older').hidden=cur-shownOlder<=0;
document.querySelectorAll('.pc').forEach(e=>{const k=e.dataset.p,a=old[k],b=pos[k];if(a&&!calm&&a[2]===b[2]&&(a[0]!==b[0]||a[1]!==b[1]))e.animate([{transform:`translate(${a[0]-b[0]}px,${a[1]-b[1]}px)`},{transform:`translate(${(a[0]-b[0])/2}px,${(a[1]-b[1])/2-50}px) scale(1.3)`},{transform:'none'}],{duration:700,easing:'ease-in-out'})});old=pos;
const n=Core.sugoCount(data,START,now),act=Core.sugoActive(data);
$('n').innerHTML=act?'<span>これまで</span>'+[['rp','日'],['apo','日'],['ap','日'],['ob','回'],['o2','回'],['hi','回'],['ne','回']].map(([k,u])=>`<span>${esc(nameOf(k))} ${n[k]}${u}</span>`).join(''):'';
$('rt').textContent=`何か1つでもできた日に、1人増えます。いま${5+act}人。`;ring(5+act);
$('td').textContent=pre?'出発は1月1日':jp(now);
$('ts').textContent=pre?'5人のコマがスタートで待っています。今日は練習。押しても記録には残りません。':moonDay?`今日は${s.full?'満月':'新月'}。全員あつまってお休みの日です。押したい時は押せます。`:r?`${r.name}の日。何も押さなくても灰色になりません。`:`次の${s.full?'満月':'新月'}まで、あと${gap(now,s.end)}日。`;
$('tb').innerHTML=(moonDay?`<button class="t" style="--c:#ee7a22" data-m="${cur}" ${ready?'':'disabled'}>${s.full?'🌕':'🌑'} お月さまと話す</button>`:'')+btns(now,t=>t[0]!=='ne')+(pre||plus(now,-1)>=START?btns(pre?now:plus(now,-1),t=>t[0]==='ne','ゆうべ'):'');
$('add').disabled=$('thanks').disabled=!ready;
const li=(id,v)=>{$(id).innerHTML=String(v||'').split('\n').filter(x=>x.trim()).map(x=>`<li>${esc(x)}</li>`).join('')};li('route',data.set.route);li('view',data.set.view);$('far').hidden=!(data.set.route||data.set.view)};
const btns=(d,only,head='')=>T.filter(only||(()=>true)).map(t=>{const x=d+'|'+t[0];return `<button class="t" style="--c:${t[3]||L[t[2]][2]}" data-k="${t[0]}" data-d="${d}" aria-pressed="${!!data.days[d]?.[t[0]]}" ${ready?'':'disabled'}>${head}${esc(label(t))}${failed[x]?'<span class="w">まだ保存していません</span>':''}</button>`}).join('');
const hit=b=>{const k=b.dataset.k,d=b.dataset.d;if(!ready)return;if(d<START){chin();$('msg').textContent='（練習）'+W[k];return}
const on=!data.days[d]?.[k],x=d+'|'+k;put(d,k,on);pend[x]=on;delete failed[x];keep(PKEY,JSON.stringify(pend));showFail();draw();
if(on){if(k[0]==='o')[0,130,260].forEach((t,i)=>setTimeout(()=>tone(620+i*160,.25,.08),t));setTimeout(chin,k[0]==='o'?420:0);const p=document.querySelector(`.pc[data-p="${L[T.find(t=>t[0]===k)[2]][0]}"]`);if(p&&k[0]!=='o')p.classList.add('hop');$('msg').textContent=W[k]}else $('msg').textContent='取り消しました。';
push(x);if(reopen)reopen();else if($('nt'))again()};

/* ---------- 下の札 ---------- */
const drafts={};                                      // 書いたけれど、まだ届いていない文章（この画面を開いている間だけ）
const sheet=(h,re,foot)=>{$('sh').innerHTML=h+(foot||'<div class="r"><button class="p s" data-x>とじる</button></div>');if(!$('sh').open){$('sh').showModal();$('sh').focus();$('sh').scrollTop=0}reopen=re||null};
const shut=()=>$('sh').close();
$('sh').addEventListener('close',()=>{reopen=null;const e=$('nt');if(e)saveNote(e.dataset.e,e.value)});
const err=t=>{const e=document.querySelector('#sh .err');if(e)e.textContent=t;else $('msg').textContent=t};
const work=(b,p)=>{b.disabled=true;return p.finally(()=>{b.disabled=false})};
const shDay=d=>{const r=resting(d);sheet(`<small>${r?esc(r.name)+'（お休み）':d<now?'過ぎた日も、あとから直せます':''}</small><h2>${jp(d)}</h2>${d>now||d<START?'<p style="margin-top:8px">まだ先のマスです。その日になったら押せます。</p>':`<div class="g">${btns(d)}</div>`}`,()=>shDay(d))};
const shItem=id=>{const v=data.items.find(x=>x.id===id);if(!v)return;const full=now===ST.at(-1).end&&ST.at(-1).full;
sheet(`<small>院内AIのちびマス</small><h2>${esc(v.name)}</h2><p style="margin-top:6px">${v.done?jp(v.done)+'にできた！':'日付はなし。終わるまで、次の地図へ持ち越します。'}</p><p class="err" role="alert"></p><div class="r"><button class="p" data-done="${esc(id)}" ${now<START?'disabled':''}>${v.done?'まだだった':'できた！'}</button></div>${v.done||full?'':'<p style="margin-top:8px;font-size:14px">手放すかどうかは、満月の日に決められます。</p>'}`)};
const range=(a,b)=>`${Number(a.slice(5,7))}/${num(a)}〜${Number(b.slice(5,7))}/${num(b)}`;
const shMoon=si=>{const s=ST[si],full=s.full,m=data.moons[s.end]||{},nm=full?'満月':'新月',on=now===s.end;
if(now<s.end){sheet(`<small>${jp(s.end)}</small><h2>${nm}まで、あと${gap(now<START?START:now,s.end)}日${now<START?'（1月1日から）':''}</h2><p style="margin-top:6px">この日は全員あつまってお休み。${full?'手放すもの':'始めるもの'}を聞きます。</p>`);return}
const mf=Core.sugoMonthFrom(ST,si),a=Core.sugoCount(data,s.from,s.end),b=full&&mf!==s.from?Core.sugoCount(data,mf,s.end):null;
const row=(k,t,u)=>`<tr><th scope="row">${esc(t)}</th><td>${a[k]}${u}</td>${b?`<td>${b[k]}${u}</td>`:''}</tr>`;
const left=data.items.filter(v=>!v.done&&!v.drop),gone=data.items.filter(v=>v.drop),goal=data.set.goalDate===s.end&&data.items.some(v=>v.done)&&!left.length?`<p style="margin-top:8px;font-weight:700">🎉 ${esc(data.set.goal)}！</p>`:'';
const note=drafts[s.end]??m.note??'';
sheet(`<small>${jp(s.end)}　${nm}</small><h2>${full?'何か手放すものはありますか？':'何か新しく始めるものはありますか？'}</h2>
<table><thead><tr><th></th><th scope="col">この道<br>${range(s.from,s.end)}</th>${b?`<th scope="col">ひと月<br>${range(mf,s.end)}</th>`:''}</tr></thead><tbody>${row('rp','ロープレした日','日')}${row('apo','アポが取れた日','日')}${row('ap','アプリを進めた日','日')}${row('hi','昼の整え','回')}${row('ne','23時に布団','回')}${row('ob',nameOf('ob'),'回')}${row('o2',nameOf('o2'),'回')}${row('item','終わったちびマス','個')}</tbody></table>${goal}
<label for="nt">書いておきたいこと</label><p class="ask">・${full?'手放すもの':'始めるもの'}は？<br>・心と体は、どう感じていた？<br>・次は、どんな状態で行きたい？<br>1行だけでも、書かなくても大丈夫です。</p><textarea id="nt" rows="4" maxlength="2000" data-e="${s.end}">${esc(note)}</textarea>
${on&&full&&left.length?`<p style="margin-top:12px;font-weight:700">まだのちびマス（そのままなら次の道へ持ち越し）</p><div class="r">${left.map(v=>`<button class="p s" data-drop="${esc(v.id)}">「${esc(v.name)}」を手放す</button>`).join('')}</div>`:''}
${on&&!full&&gone.length?`<p style="margin-top:12px;font-weight:700">手放したちびマス</p><div class="r">${gone.map(v=>`<button class="p s" data-un="${esc(v.id)}">「${esc(v.name)}」を復活</button>`).join('')}</div>`:''}
<div class="dc"><button id="dd" data-e="${s.end}" data-si="${si}" aria-label="ごほうびのサイコロを振る" ${m.dice?'disabled':''}>${die(m.dice?Number(m.dice[0])-1:0)}</button><p><b>${m.dice?esc(m.dice.slice(2)):'ごほうびのサイコロ'}</b><br>${m.dice?'やってもやらなくてもいい、参考の案です。':'1回だけ振れます。'}</p></div>
<details style="margin-top:12px"><summary>この日の「できた」を押す・直す</summary><div class="g">${btns(s.end)}</div></details><p class="err" role="alert"></p>`,null,'<div class="r"><button class="p" data-x>残してとじる</button></div>')};
const again=()=>{const e=$('nt');if(e){const op=document.querySelector('#sh details').open;drafts[e.dataset.e]=e.value;e.removeAttribute('id');shMoon(ST.findIndex(s=>s.end===e.dataset.e));document.querySelector('#sh details').open=op}};   // 書きかけを残したまま、札を書き直す
const saveNote=(d,v)=>{v=v.trim();const s=ST.find(x=>x.end===d);if(!s||v===(data.moons[d]?.note||'')){delete drafts[d];return}
drafts[d]=v;$('msg').textContent='書いたことを保存しています…';
ask('saveSugoMoon',{date:d,moon:s.full?'full':'new',note:v}).then(r=>{data.moons[d]=r.moon;if(drafts[d]===v)delete drafts[d];$('msg').textContent='書いたことを残しました。'},e=>{$('msg').textContent=`書いたことを、まだ保存していません：${why(e)}。月のマスを開いて「残してとじる」を押すと、もう一度送ります。`})};
window.addEventListener('beforeunload',e=>{if(Object.keys(drafts).length||$('nt')&&$('sh').open&&$('nt').value.trim()!==(data.moons[$('nt').dataset.e]?.note||''))e.preventDefault()});
const saveItem=(b,o,after)=>work(b,ask('saveSugoItem',o)).then(r=>{const i=data.items.findIndex(x=>x.id===r.item.id);if(i<0)data.items.push(r.item);else data.items[i]=r.item;draw();after()},e=>err('保存できませんでした：'+why(e)));
const shAdd=()=>{sheet('<h2>AIのちびマスを足す</h2><label for="nw">何ができたら1マス？</label><input id="nw" maxlength="40" autocomplete="off" placeholder="例：使っていいAIを一覧にする"><p class="err" role="alert"></p>',null,'<div class="r"><button class="p" data-new>足す</button><button class="p s" data-x>やめる</button></div>');$('nw').focus()};
const f=(k,t,type)=>`<label for="s_${k}">${t}</label>${type==='area'?`<textarea id="s_${k}" rows="3" maxlength="1000">${esc(data.set[k])}</textarea>`:`<input id="s_${k}" ${type==='date'?'type="date"':'maxlength="60" autocomplete="off"'} value="${esc(data.set[k])}">`}`;
const shSet=()=>sheet(`<h2>すごろくの設定</h2><label>お休みの期間（灰色になりません）</label>${data.rests.map(r=>`<p style="display:flex;align-items:center;gap:8px;margin-top:6px"><span style="flex:1">${esc(r.name)}　${range(r.from,r.to)}</span><button class="p s" data-rd="${esc(r.id)}">消す</button></p>`).join('')||'<p>ありません</p>'}
<div class="pair"><div><label for="rf">始まり</label><input id="rf" type="date"></div><div><label for="rt2">終わり</label><input id="rt2" type="date"></div></div><label for="rn">名前</label><input id="rn" maxlength="20" autocomplete="off" placeholder="例：旅行"><div class="r"><button class="p s" data-ra>お休みを足す</button></div>
<h2 style="margin-top:24px">名前と文</h2>${f('ob','おばあちゃん（ピンク）の呼び名')}${f('o2','おばあちゃん（黄緑）の呼び名')}${[1,2,3,4,5,6].map(i=>f('d'+i,'サイコロの'+i)).join('')}${f('goal','院内AIの目標')}${f('goalDate','目標の日','date')}${f('route','霧の向こうのルート（1行に1つ）','area')}${f('view','道の先に見える景色（1行に1つ）','area')}<p class="err" role="alert"></p>`,null,'<div class="r"><button class="p" data-save>保存</button><button class="p s" data-x>とじる</button></div>');

/* ---------- 役立ち記録。手帳と同じ場所に入る。数や点数は出さず、マスや人の輪にも数えない ---------- */
let thId='';
const shThanks=()=>{thId=newId()+newId();sheet(`<h2>🤝 役立ち記録</h2><fieldset class="kinds"><legend>種類</legend><label><input type="radio" name="hk" value="self" checked> 自分の記録</label><label><input type="radio" name="hk" value="words"> もらった言葉</label></fieldset>
<label for="hw">何が助かったか・役に立ったか</label><textarea id="hw" rows="2" maxlength="300"></textarea><label for="ho">誰が（名前か役割）</label><input id="ho" maxlength="60" autocomplete="off"><p class="ask">患者さんの情報は入れないでください。</p><p class="err" role="alert"></p><p id="hl" class="ask" style="white-space:pre-line">今日の記録を読んでいます…</p>`,null,'<div class="r"><button class="p" data-th>記録する</button><button class="p s" data-x>とじる</button><button class="p s" data-past>これまでを見る</button></div>');
const d=Core.now().date;ask('listThanks',{from:d,to:d}).then(r=>{if($('hl'))$('hl').textContent=r.items.length?'今日の記録\n'+r.items.map(x=>'・'+x.what+(x.who?'（'+x.who+'）':'')).join('\n'):''},()=>{if($('hl'))$('hl').textContent='今日の記録を読めませんでした。書くことはできます。'})};
const putThanks=b=>{const what=$('hw').value.trim();if(!what)return $('hw').focus();
work(b,ask('addThanks',{id:thId,date:Core.now().date,kind:document.querySelector('[name=hk]:checked').value,who:$('ho').value.trim(),what,how:'now'})).then(()=>{chin();shut();$('msg').textContent='役立ち記録を残しました。'},e=>err('保存できませんでした：'+why(e)))};

/* ---------- 操作 ---------- */
const act=a=>{if(!ready)return;const k=a[0],id=a.slice(2);k==='d'?shDay(id):k==='i'?shItem(id):k==='m'?shMoon(+id):sheet('<small>スペシャルマス</small><h2>おばあちゃんと話せたら、ピョンと3マス</h2><p style="margin-top:6px">日付はなし。話せた日に、上のボタンを押してね。2人と話せたら6マス進みます。</p>')};
document.addEventListener('keydown',v=>{const g=v.target.closest?.('.sp');if(g&&(v.key==='Enter'||v.key===' ')){v.preventDefault();act(g.dataset.a)}});
document.addEventListener('click',v=>{const g=v.target.closest('.sp');if(g)return act(g.dataset.a);const b=v.target.closest('button');if(!b||b.disabled)return;const D=b.dataset;
if(D.k)return hit(b);if(D.m!=null)return shMoon(+D.m);if('x'in D)return shut();if(!ready)return;
if('th'in D)return putThanks(b);if('past'in D){location.href='./?open=thanks';return}
if(D.done){const o=data.items.find(x=>x.id===D.done),was=o.done;return saveItem(b,{id:o.id,done:was?'':now},()=>{shut();if(!was){chin();$('msg').textContent='ちびマスを1つ通過！'}else $('msg').textContent='「まだ」に戻しました。'})}
if(D.drop)return saveItem(b,{id:D.drop,drop:now},()=>{again();$('msg').textContent='手放しました。おつかれさま。'});
if(D.un)return saveItem(b,{id:D.un,drop:''},()=>{again();$('msg').textContent='復活しました。'});
if('new'in D){const t=$('nw').value.trim();if(!t)return $('nw').focus();return saveItem(b,{id:b.dataset.id||(b.dataset.id='c'+newId()),name:t},()=>{shut();$('msg').textContent='ちびマスを足しました。'})}
if('ra'in D){const o={id:'r'+newId(),from:$('rf').value,to:$('rt2').value,name:$('rn').value.trim()};if(!o.from||!o.to)return err('始まりと終わりの日を選んでください');return work(b,ask('addSugoRest',o)).then(()=>read()).then(shSet,e=>err('保存できませんでした：'+why(e)))}
if(D.rd)return work(b,ask('removeSugoRest',{id:D.rd})).then(()=>read()).then(shSet,e=>err('消せませんでした：'+why(e)));
if('save'in D){const set={};['ob','o2','d1','d2','d3','d4','d5','d6','goal','goalDate','route','view'].forEach(k=>set[k]=$('s_'+k).value);return work(b,ask('saveSugoSet',{set})).then(()=>{data.set=set;draw();shut();$('msg').textContent='設定を保存しました。'},e=>err('保存できませんでした：'+why(e)))}
if(b.id==='dd'){const d=D.e,si=+D.si,n=Math.floor(Math.random()*6)+1;b.classList.add('go');tone(300,.15,.06);return work(b,Promise.all([ask('saveSugoMoon',{date:d,moon:ST[si].full?'full':'new',dice:n}),new Promise(r=>setTimeout(r,calm?0:700))])).then(([r])=>{data.moons[d]={...r.moon,note:data.moons[d]?.note??r.moon.note};if($('nt')?.dataset.e===d&&$('sh').open)again();chin()},e=>{b.classList.remove('go');err('サイコロを保存できませんでした：'+why(e))})}});
$('add').onclick=()=>{if(ready)shAdd()};$('thanks').onclick=()=>{if(ready)shThanks()};$('gear').onclick=()=>{if(ready)shSet()};
const sound=()=>{$('snd').textContent='音：'+(snd?'あり':'なし');$('snd').setAttribute('aria-pressed',snd)};sound();
$('snd').onclick=()=>{snd=!snd;keep('techou.sugoSound',snd?'on':'off');sound()};
$('older').onclick=()=>{shownOlder++;draw()};
$('back').onclick=e=>{let same=false;try{same=!!document.referrer&&new URL(document.referrer).origin===location.origin}catch{}if(same&&history.length>1){e.preventDefault();history.back()}};

/* ---------- 人の輪。内側がうまると、外に大きな輪が広がる ---------- */
const ring=N=>{const P=[],E=[];let left=N;for(let w=0;left>0||w<2;w++){const cap=[5,13][w]??23+(w-2)*10,rx=[105,265][w]??450+(w-2)*190,ry=[38,100][w]??170+(w-2)*70,h=[74,84][w]??96,m=Math.min(cap,left);left-=m;E.push([rx+(w?55:60),ry+(w?26:26)]);const a=[];
for(let i=0;i<m;i++){const t=(i+(w%2?.5:.25))/cap*Math.PI*2+(w?Math.PI/2:0),y=Math.sin(t);a.push({x:500+rx*Math.cos(t),y:232+ry*y,s:h*(1+.2*y)})}
a.forEach((p,i)=>{const f=m===cap,o=[f||i<m-1?a[(i+1)%m]:0,f||i?a[(i+m-1)%m]:0];p.h=o.map((z,j)=>z?[(p.x+z.x)/2,(p.y+z.y)/2-(p.s+z.s)/2*.4]:[p.x+(j?1:-1)*(p.y>232?1:-1)*p.s*.32,p.y-p.s*.95]);P.push(p)})}
P.sort((a,b)=>a.y-b.y);const[RX,RY]=E.at(-1);$('ring').setAttribute('viewBox',`${490-RX} ${142-RY} ${RX*2+20} ${RY*2+110}`);
$('ring').innerHTML=E.map(([x,y],i)=>[x,y,['#ee7a22','#f7c62f','#fbd968'][i%3]]).reverse().map(([x,y,c])=>`<ellipse cx="500" cy="232" rx="${x}" ry="${y}" fill="${c}"/>`).join('')+P.map(({x,y,s,h})=>{const f=(a,b)=>(x+a*s).toFixed(1)+' '+(y-b*s).toFixed(1);
return `<g fill="#17181c" stroke="#17181c" stroke-linecap="round" stroke-linejoin="round"><circle cx="${x}" cy="${y-s*.88}" r="${s*.105}" stroke="none"/><path stroke="none" d="M${f(-.13,.73)}Q${f(0,.78)} ${f(.13,.73)}L${f(.1,.4)}L${f(.12,0)}L${f(.03,0)}L${f(0,.34)}L${f(-.03,0)}L${f(-.12,0)}L${f(-.1,.4)}Z"/>${h.map(k=>`<path fill="none" stroke-width="${s*.06}" d="M${f(k[0]>x?.1:-.1,.69)}L${k[0].toFixed(1)} ${k[1].toFixed(1)}"/>`).join('')}</g>`}).join('')};

/* ---------- 読み込み ---------- */
const read=()=>ask('getSugo',{}).then(r=>{data={days:r.days,items:r.items,moons:r.moons,rests:r.rests,set:r.set};Object.entries(pend).forEach(([x,on])=>put(...x.split('|'),on));loadedAt=Date.now();ready=true;$('testMark').hidden=!r.test;$('reload').hidden=true;showFail();draw()});
const start=()=>{$('reload').hidden=true;$('msg').textContent='読み込み中…';return read().then(()=>{$('msg').textContent='';const s=ST.at(-1);
if(now===s.end&&now>=START&&(load('techou.moonDay')!==now||/[?&]moon=1\b/.test(location.search))&&!$('sh').open){keep('techou.moonDay',now);shMoon(ST.length-1)}},e=>{$('msg').textContent='記録を読めませんでした：'+why(e);$('reload').hidden=false})};
$('reload').onclick=start;
draw();
if(window.TECHOU_TRANSPORT||load('techou.gasUrl')&&load('techou.token'))start();else $('msg').textContent='先に、手帳の画面で「つなぎ先」を入れてください。';
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&ready&&!$('sh').open&&!Object.keys(pend).length&&Date.now()-loadedAt>60000)read().catch(()=>{})});
setInterval(()=>{if(today()!==now){draw();if(reopen)reopen()}},30000);
})();
