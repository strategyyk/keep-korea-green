const http=require('http'),fs=require('fs'),crypto=require('crypto');
const PORT=process.env.PORT||3000,W=32,H=18,PIN=process.env.PIN||crypto.randomBytes(4).toString('hex');
const ROUND=+process.env.ROUND||180,BREAK=+process.env.BREAK||12,MAXT=12;
const TS=+process.env.TS||1,TK=['pine','zel','cherry','sap'],TREE={pine:{t:20*TS,p:1},zel:{t:35*TS,p:2},cherry:{t:50*TS,p:4},sap:{t:10*TS,p:1}};
const html=fs.readFileSync(__dirname+'/index.html');
const srv=http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});r.end(html)});
const clients=new Set(),rnd=n=>Math.floor(Math.random()*n);
let G;
function reset(){G={phase:'lobby',round:0,time:0,wins:[0,0,0,0],score:[0,0,0,0],trees:[],helps:[],gold:null,rain:0,nextDis:0,ev:[],players:G?G.players:Object.create(null),champs:[],total:[0,0,0,0],last:-1}}
reset();
const ev=o=>G.ev.push(o);
srv.on('upgrade',(req,s)=>{
 const k=req.headers['sec-websocket-key'];if(!k)return s.destroy();
 s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+crypto.createHash('sha1').update(k+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
 const c={s,buf:Buffer.alloc(0),p:null,last:Date.now()};clients.add(c);
 s.on('data',d=>{c.last=Date.now();c.buf=Buffer.concat([c.buf,d]);let m;while((m=parse(c))!==null){if(m===false){s.destroy();return}if(m)try{onMsg(c,JSON.parse(m))}catch(e){}}});
 s.on('close',()=>drop(c));s.on('error',()=>s.destroy());
});
function parse(c){const b=c.buf;if(b.length<2)return null;const op=b[0]&15;let l=b[1]&127,o=2;
 if(l==126){if(b.length<4)return null;l=b.readUInt16BE(2);o=4}else if(l==127)return false;
 if(b.length<o+4+l)return null;const mk=b.slice(o,o+4),p=Buffer.alloc(l);for(let i=0;i<l;i++)p[i]=b[o+4+i]^mk[i&3];
 c.buf=b.slice(o+4+l);if(op==8)return false;if(op!=1)return '';return p.toString()}
function send(c,o){const p=Buffer.from(JSON.stringify(o));let h;if(p.length<126)h=Buffer.from([0x81,p.length]);else if(p.length<65536){h=Buffer.alloc(4);h[0]=0x81;h[1]=126;h.writeUInt16BE(p.length,2)}else{h=Buffer.alloc(10);h[0]=0x81;h[1]=127;h.writeBigUInt64BE(BigInt(p.length),2)}try{c.s.write(Buffer.concat([h,p]))}catch(e){}}
const SP=[[4,4],[W-5,4],[4,H-5],[W-5,H-5],[W/2,H/2]];
function drop(c){clients.delete(c);if(c.p&&c.p.c===c){c.p.c=null;c.p.dx=c.p.dy=0}try{c.s.destroy()}catch(e){}}
const live=()=>Object.values(G.players).filter(p=>p.c);
function onMsg(c,m){
 if(m.t=='join'){
  const name=String(m.name||'').trim().slice(0,12),team=+m.team;
  if(!name||!SP[team])return send(c,{t:'err',m:'이름/팀 오류'});
  let p=G.players[name];
  if(p&&p.c&&p.c!==c){if(Date.now()-p.c.last<8000)return send(c,{t:'err',m:'이미 사용 중인 이름'});drop(p.c)}
  if(team==4){if(m.pin!==PIN)return send(c,{t:'err',m:'비밀번호 오류'});
   if(live().some(q=>q.team==4&&q!==p))return send(c,{t:'err',m:'관리자는 1명만 가능'})}
  else if(live().filter(q=>q.team==team).length>=MAXT&&!(p&&p.team==team))return send(c,{t:'err',m:'팀 정원 초과'});
  if(!p)p=G.players[name]={name,team,x:SP[team][0],y:SP[team][1],dx:0,dy:0,k:0,lp:0,la:0,lh:0};
  p.team=team;p.c=c;c.p=p;return send(c,{t:'joined',name,team});
 }
 const p=c.p;if(!p)return;const now=Date.now();
 if(m.t=='mv'){const l=Math.hypot(m.dx,m.dy)||1,f=Math.min(1,l);p.dx=m.dx/l*f||0;p.dy=m.dy/l*f||0}
 else if(m.t=='kind'){if(TK[+m.k])p.k=+m.k}
 else if(m.t=='plant'&&p.team<4&&G.phase=='play'&&now-p.lp>800){
  const x=Math.round(p.x),y=Math.round(p.y);
  if(G.trees.some(t=>t.x==x&&t.y==y))return;if(p.k==3){if(!(p.inv>0))return;p.inv--}p.lp=now;
  let gold=0;if(G.gold&&Math.hypot(G.gold.x-x,G.gold.y-y)<2){gold=1;G.gold=null}
  G.trees.push({x,y,team:p.team,k:TK[p.k],g:0,gold,done:0});ev({t:'plant',x,y,team:p.team,gold,name:p.name,k:p.k});
 }
 else if(m.t=='help'&&p.team<4&&G.phase=='play'&&now-p.lh>15000){p.lh=now;
  G.helps.push({x:Math.round(p.x),y:Math.round(p.y),team:p.team,exp:now+30000});ev({t:'help',team:p.team,name:p.name})}
 else if(p.team==4&&G.phase=='play'&&(m.t=='water'||m.t=='fert')){
  const w=m.t=='water',ck=w?'la':'lf';if(now-(p[ck]||0)<(w?1500:4000))return;p[ck]=now;
  const R=w?3:2,amt=w?6:15;let n=0;
  for(const t of G.trees)if(!t.done&&Math.hypot(t.x-p.x,t.y-p.y)<=R){t.g+=amt*(t.gold?2:1);t.prot=now+10000;n++}
  G.helps=G.helps.filter(h=>Math.hypot(h.x-p.x,h.y-p.y)>R);ev({t:m.t,x:p.x,y:p.y,n});
 }
 else if(m.t=='dig'&&p.team<4&&G.phase=='play'&&now-(p.ld||0)>10000){
  let best=null,bd=1.6;for(const t of G.trees){if(t.done||t.team==p.team||(t.prot||0)>now)continue;const d=Math.hypot(t.x-p.x,t.y-p.y);if(d<bd){bd=d;best=t}}
  if(!best)return;p.ld=now;G.trees.splice(G.trees.indexOf(best),1);p.inv=(p.inv||0)+1;ev({t:'dig',x:best.x,y:best.y,team:p.team,victim:best.team,name:p.name});
 }
 else if(p.team==4&&m.t=='start'&&(G.phase=='lobby'||G.phase=='over')){if(G.phase=='over'){G.wins=[0,0,0,0];G.total=[0,0,0,0];G.round=0;G.champs=[]}startRound()}
 else if(p.team==4&&m.t=='reset'){reset();ev({t:'reset'})}
}
function startRound(){G.round++;for(const p of Object.values(G.players))p.inv=0;G.trees=[];G.helps=[];G.gold=null;G.rain=0;G.score=[0,0,0,0];G.time=ROUND;G.phase='play';G.nextDis=Date.now()+Math.min(30000,ROUND*100);ev({t:'start',round:G.round})}
const tops=(a,ids)=>{const m=Math.max(...ids.map(i=>a[i]));return ids.filter(i=>a[i]==m)};
function endRound(){G.score.forEach((v,i)=>G.total[i]+=v);
 const ld=tops(G.score,[0,1,2,3]),w=G.score[ld[0]]>0?ld:[];w.forEach(i=>G.wins[i]++);G.last=w;ev({t:'end',w});
 if(Math.max(...G.wins)>=2||G.round>=3){G.phase='over';let c=tops(G.wins,[0,1,2,3]);if(c.length>1)c=tops(G.total,c);if(G.total.every(v=>v==0))c=[];G.champs=c;ev({t:'over',w:c})}else{G.phase='break';G.time=BREAK}}
function disaster(){const now=Date.now();
 if(Math.random()<.5){const zx=rnd(W-9),zy=rnd(H-6);G.trees=G.trees.filter(t=>t.done||!(t.x>=zx&&t.x<zx+9&&t.y>=zy&&t.y<zy+6));ev({t:'fire',x:zx,y:zy})}
 else{G.rain=now+15000;ev({t:'rain'})}}
setInterval(()=>{const dt=.2,now=Date.now();
 for(const c of clients)if(now-c.last>20000)drop(c);
 if(G.phase=='play'){G.time-=dt;
  for(const p of Object.values(G.players))if(p.c){p.x=Math.max(0,Math.min(W-1,p.x+p.dx*5*dt*(p.team==4?1.6:1)));p.y=Math.max(0,Math.min(H-1,p.y+p.dy*5*dt*(p.team==4?1.6:1)))}
  const gr=G.rain>now?1.5:1;
  for(const t of G.trees)if(!t.done){t.g+=dt*gr;if(t.g>=TREE[t.k].t){t.done=1;G.score[t.team]+=TREE[t.k].p*(t.gold?2:1);ev({t:t.gold?'gold':'done',x:t.x,y:t.y,team:t.team})}}
  G.helps=G.helps.filter(h=>h.exp>now);
  if(G.gold&&G.gold.exp<now)G.gold=null;
  if(!G.gold&&Math.random()<.015){G.gold={x:rnd(W),y:rnd(H),exp:now+12000};ev({t:'goldseed'})}
  if(now>G.nextDis){disaster();G.nextDis=now+(Math.min(45,ROUND*.15)+Math.random()*Math.min(30,ROUND*.1))*1000}
  if(G.time<=0)endRound();
 }else if(G.phase=='break'){G.time-=dt;if(G.time<=0)startRound()}
 else for(const p of Object.values(G.players))if(p.c){p.x=Math.max(0,Math.min(W-1,p.x+p.dx*5*dt));p.y=Math.max(0,Math.min(H-1,p.y+p.dy*5*dt))}
 const cnt=[0,0,0,0,0];for(const p of live())cnt[p.team]++;
 const base={t:'s',phase:G.phase,round:G.round,time:Math.max(0,Math.ceil(G.time)),wins:G.wins,score:G.score,total:G.total,champs:G.champs,last:G.last,cnt,
  trees:G.trees.map(t=>[t.x,t.y,t.team,TK.indexOf(t.k),+(t.g/TREE[t.k].t).toFixed(2),t.gold,t.done,(t.prot||0)>now?1:0]),
  pl:live().map(p=>[p.name,p.team,+p.x.toFixed(2),+p.y.toFixed(2),p.inv||0]),gold:G.gold,helps:G.helps.map(h=>[h.x,h.y,h.team]),rain:G.rain>now?1:0,ev:G.ev};
 G.ev=[];for(const c of clients)send(c,base);
},200);
srv.listen(PORT,()=>{console.log('Keep Korea Green on :'+PORT);if(!process.env.PIN)console.log('PIN not set. Host password for this run: '+PIN)});
