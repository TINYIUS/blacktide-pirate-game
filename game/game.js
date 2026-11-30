/* Blacktide — an original pirate game.
   All art is drawn on canvas in code; all sounds are synthesised with WebAudio.
   No external files, fonts, images or network requests. Plays offline. */
'use strict';

// ---------- helpers ----------
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const rand = mulberry32(20261130);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const TAU=Math.PI*2;
function angDiff(a,b){let d=(a-b)%TAU;if(d>Math.PI)d-=TAU;if(d<-Math.PI)d+=TAU;return d;}
function dist(ax,ay,bx,by){return Math.hypot(ax-bx,ay-by);}
const $=id=>document.getElementById(id);

// ---------- constants ----------
const WORLD={w:2600,h:1800};
const GOODS=[
  {id:'rum',  name:'🍷 Rum',   base:14},
  {id:'sugar',name:'🍬 Sugar', base:9},
  {id:'spice',name:'🌶 Spice', base:22},
  {id:'silk', name:'🧵 Silk',  base:30},
];
const PORTS=[
  {name:'Port Gull',   x:300,  y:320,  prices:{rum:10, sugar:7,  spice:26, silk:34}},
  {name:'Turtle Cay',  x:2280, y:420,  prices:{rum:18, sugar:12, spice:18, silk:26}},
  {name:'Coral Haven', x:1250, y:1520, prices:{rum:13, sugar:6,  spice:24, silk:28}},
];
const ROCKS=[{x:900,y:800,r:70},{x:1800,y:1100,r:90},{x:600,y:1300,r:60},{x:2050,y:1500,r:75}];
const WIN_GOLD=600, WIN_SUNK=3;

// ---------- state ----------
let canvas, ctx, compass, cctx, minimap, mctx;
let W=1280, H=720, scale=1, camX=0, camY=0;
let state='title'; // title | playing | paused | port | won | lost
let time=0, day=1, clockMin=8*60, elapsed=0;
let wind={angle:-Math.PI/4, speed:8}; // blowing toward NE
let windTimer=0;
let player, enemies=[], balls=[], particles=[], splashes=[];
let mouse={x:640,y:360,wx:0,wy:0,down:false};
let keys={};
let aimLocked=false;
let muted=false;
let audioCtx=null;
let dockedPort=null;
let toastTimer=0;
let spawnTimer=18;

function newPlayer(){
  return {x:1300,y:900,angle:-Math.PI/2,speed:0,sail:2,hull:100,crew:12,morale:80,
    gold:60,score:0,sunk:0,cargo:{rum:2,sugar:3,spice:0,silk:0},cooldown:0,flash:0};
}
player=newPlayer();

function cargoTotal(){return GOODS.reduce((s,g)=>s+(player.cargo[g.id]||0),0);}
function cargoCap(){return 18+player.crew;}
function cargoValue(){let v=0;for(const g of GOODS)v+=(player.cargo[g.id]||0)*g.base;return v;}

// ---------- sound (WebAudio, synthesised only) ----------
function ac(){if(!audioCtx){try{audioCtx=new (window.AudioContext||window.webkitAudioContext)();}catch(e){audioCtx=null;}}if(audioCtx&&audioCtx.state==='suspended')audioCtx.resume();return audioCtx;}
function tone(freq,dur,type,vol,slide){
  if(muted)return; const c=ac(); if(!c)return;
  const o=c.createOscillator(), g=c.createGain();
  o.type=type||'sine'; o.frequency.setValueAtTime(freq,c.currentTime);
  if(slide)o.frequency.exponentialRampToValueAtTime(Math.max(20,slide),c.currentTime+dur);
  g.gain.setValueAtTime(vol||0.15,c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001,c.currentTime+dur);
  o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime+dur);
}
function noise(dur,vol,low){
  if(muted)return; const c=ac(); if(!c)return;
  const len=Math.floor(c.sampleRate*dur), buf=c.createBuffer(1,len,c.sampleRate), d=buf.getChannelData(0);
  for(let i=0;i<len;i++)d[i]=(Math.random()*2-1)*(1-i/len);
  const s=c.createBufferSource(); s.buffer=buf;
  const f=c.createBiquadFilter(); f.type='lowpass'; f.frequency.value=low||800;
  const g=c.createGain(); g.gain.value=vol||0.3;
  s.connect(f).connect(g).connect(c.destination); s.start();
}
const sfx={
  boom(){noise(0.5,0.5,400); tone(70,0.4,'sine',0.4,40);},
  splash(){noise(0.25,0.2,1200);},
  hit(){tone(180,0.15,'square',0.12,90); noise(0.15,0.2,900);},
  coin(){tone(880,0.09,'sine',0.14); setTimeout(()=>tone(1320,0.12,'sine',0.12),70);},
  click(){tone(600,0.05,'square',0.06);},
  sink(){tone(220,0.7,'sine',0.2,50); noise(0.6,0.25,500);},
  horn(){tone(196,0.4,'triangle',0.18); setTimeout(()=>tone(262,0.4,'triangle',0.15),160);},
};

// ---------- enemies ----------
function spawnEnemy(x,y){
  const e={x:x??clamp(player.x+(rand()-0.5)*900,80,WORLD.w-80),
    y:y??clamp(player.y+(rand()-0.5)*700,80,WORLD.h-80),
    angle:rand()*TAU, speed:0, hull:40+Math.floor(rand()*20), cooldown:2+rand()*2,
    fireTimer:3+rand()*3, wobble:rand()*TAU, id:enemies.length+1};
  enemies.push(e); return e;
}
function spawnBall(x,y,angle,speed,from){
  balls.push({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life:1.6,from});
}

// ---------- input ----------
function setupInput(){
  window.addEventListener('keydown',e=>{
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key))e.preventDefault();
    keys[e.key.toLowerCase()]=true;
    if(e.key===' '||e.key==='Spacebar')fireCannon();
    if(e.key.toLowerCase()==='p'&&(state==='playing'||state==='paused'))togglePause();
    if(e.key.toLowerCase()==='m'){muted=!muted; toast(muted?'🔇 Sound off':'🔊 Sound on');}
    if(e.key.toLowerCase()==='e'&&state==='playing')tryDock();
    if(e.key.toLowerCase()==='r'&&(state==='won'||state==='lost'))restart();
    if((e.key==='Enter')&&state==='title')startGame();
  });
  window.addEventListener('keyup',e=>{keys[e.key.toLowerCase()]=false;});
  canvas.addEventListener('mousemove',e=>{
    const r=canvas.getBoundingClientRect();
    mouse.x=(e.clientX-r.left)*(canvas.width/r.width);
    mouse.y=(e.clientY-r.top)*(canvas.height/r.height);
  });
  canvas.addEventListener('mousedown',e=>{
    if(state!=='playing')return; ac(); mouse.down=true;
    const r=canvas.getBoundingClientRect();
    mouse.x=(e.clientX-r.left)*(canvas.width/r.width);
    mouse.y=(e.clientY-r.top)*(canvas.height/r.height);
    mouse.wx=mouse.x+camX; mouse.wy=mouse.y+camY;
    // Click far away = steer toward it; click near the ship = fire at the aim point.
    if(dist(mouse.wx,mouse.wy,player.x,player.y)>220){
      player.targetAngle=Math.atan2(mouse.wy-player.y,mouse.wx-player.x);
    }
    fireCannon();
  });
  window.addEventListener('mouseup',()=>{mouse.down=false;});
  $('start-btn').addEventListener('click',()=>{ac(); sfx.horn(); startGame();});
  $('again-btn').addEventListener('click',()=>restart());
  $('sail-btn').addEventListener('click',()=>{sfx.click(); closePort();});
  $('hire-btn').addEventListener('click',hireCrew);
  $('repair-btn').addEventListener('click',repairHull);
  document.querySelectorAll('#trade-table tbody')[0]; // table body filled by renderPort()
}

function fireCannon(){
  if(state!=='playing'||player.cooldown>0)return;
  const aim=aimAngle();
  const reload=Math.max(0.6,1.5-player.crew*0.03);
  player.cooldown=reload;
  spawnBall(player.x+Math.cos(aim)*34,player.y+Math.sin(aim)*34,aim,420,'player');
  spawnBall(player.x+Math.cos(aim)*34,player.y+Math.sin(aim)*34,aim+(rand()-0.5)*0.08,400,'player');
  sfx.boom(); player.flash=0.12;
  addParticles(player.x+Math.cos(aim)*40,player.y+Math.sin(aim)*40,6,'#ffb84d');
}
function aimAngle(){
  if(aimLocked&&player.aimAngle!==undefined)return player.aimAngle;
  return Math.atan2(mouse.wy-player.y,mouse.wx-player.x);
}
function togglePause(){
  if(state==='playing'){state='paused'; $('paused').classList.remove('hidden');}
  else if(state==='paused'){state='playing'; $('paused').classList.add('hidden');}
}
function toast(msg){$('toast').textContent=msg; toastTimer=3;}
function addParticles(x,y,n,color){
  for(let i=0;i<n;i++)particles.push({x,y,vx:(Math.random()-0.5)*120,vy:(Math.random()-0.5)*120,life:0.6+Math.random()*0.4,color});
}

// ---------- port / trade ----------
function nearestPort(){
  for(const p of PORTS)if(dist(player.x,player.y,p.x,p.y)<110)return p;
  return null;
}
function tryDock(){
  const p=nearestPort();
  if(!p){toast('No port in range — sail closer to a harbour.');return;}
  if(player.speed>1.6){toast('Slow down to dock (lower your sails).');return;}
  dockedPort=p; state='port'; renderPort(); $('port').classList.remove('hidden'); sfx.coin();
}
function closePort(){dockedPort=null; $('port').classList.add('hidden'); state='playing'; updateHUD();}
function renderPort(){
  if(!dockedPort)return;
  $('port-title').textContent='⚓ '+dockedPort.name;
  const tb=document.querySelector('#trade-table tbody'); tb.innerHTML='';
  for(const g of GOODS){
    const price=dockedPort.prices[g.id], held=player.cargo[g.id]||0;
    const tr=document.createElement('tr');
    tr.innerHTML='<td>'+g.name+'</td><td>'+price+'g</td><td>'+held+'</td><td></td>';
    const td=tr.children[3];
    const buy=document.createElement('button'); buy.textContent='Buy'; buy.style.padding='5px 10px'; buy.style.fontSize='13px';
    buy.disabled=player.gold<price||cargoTotal()>=cargoCap();
    buy.onclick=()=>{if(player.gold>=price&&cargoTotal()<cargoCap()){player.gold-=price;player.cargo[g.id]=held+1;sfx.coin();renderPort();updateHUD();}};
    const sell=document.createElement('button'); sell.textContent='Sell'; sell.style.padding='5px 10px'; sell.style.fontSize='13px'; sell.style.marginLeft='6px';
    sell.disabled=held<=0;
    sell.onclick=()=>{player.cargo[g.id]=held-1;player.gold+=price;player.score+=price;sfx.coin();$('port-msg').textContent='Sold 1 '+g.name+' for '+price+'g.';renderPort();updateHUD();checkWin();};
    td.appendChild(buy); td.appendChild(sell); tb.appendChild(tr);
  }
  $('hire-btn').disabled=player.gold<10||player.crew>=24;
  $('repair-btn').disabled=player.gold<1||player.hull>=100;
}
function hireCrew(){
  if(player.gold<10||player.crew>=24)return;
  player.gold-=10; player.crew+=1; player.morale=clamp(player.morale+2,0,100);
  $('port-msg').textContent='A sailor joins the crew! Crew '+player.crew+'.'; sfx.horn(); renderPort(); updateHUD();
}
function repairHull(){
  if(player.gold<1||player.hull>=100)return;
  const need=Math.ceil((100-player.hull)/2), cost=Math.min(player.gold,need);
  player.gold-=cost; player.hull=clamp(player.hull+cost*2,0,100);
  $('port-msg').textContent='Hull patched +'+(cost*2)+' HP.'; sfx.click(); renderPort(); updateHUD();
}

// ---------- flow ----------
function startGame(){
  $('title').classList.add('hidden');
  $('hud').classList.remove('hidden'); $('panel').classList.remove('hidden');
  $('minimap').classList.remove('hidden'); $('hint').classList.remove('hidden');
  state='playing'; updateHUD();
}
function restart(){
  player=newPlayer(); enemies=[]; balls=[]; particles=[]; splashes=[];
  day=1; clockMin=8*60; elapsed=0; spawnTimer=18; wind={angle:-Math.PI/4,speed:8};
  $('end').classList.add('hidden'); $('port').classList.add('hidden'); $('paused').classList.add('hidden');
  state='playing'; updateHUD();
}
function checkWin(){
  if(state!=='playing')return;
  if(player.gold>=WIN_GOLD&&player.sunk>=WIN_SUNK){
    state='won'; player.score+=500;
    $('end-title').textContent='🏴‍☠️ Pirate Legend!';
    $('end-text').textContent='You hold '+player.gold+' gold and sent '+player.sunk+' enemy ships to the deep. The Blacktide is yours — score '+player.score+'.';
    $('end').classList.remove('hidden'); sfx.horn();
  }
}
function lose(reason){
  if(state!=='playing')return;
  state='lost';
  $('end-title').textContent='💀 Lost at Sea';
  $('end-text').textContent=reason+' Final score '+player.score+' — gold '+player.gold+', ships sunk '+player.sunk+'. Press Play Again to try once more.';
  $('end').classList.remove('hidden'); sfx.sink();
}

// ---------- update ----------
function update(dt){
  time+=dt; elapsed+=dt;
  clockMin+=dt*2; // game clock runs fast: a day is ~12 real minutes
  if(clockMin>=24*60){clockMin-=24*60; day++;
    // Daily wages: crew costs 1g per 5 crew, morale dips if broke
    const wage=Math.floor(player.crew/5);
    if(player.gold>=wage){player.gold-=wage; toast('Day '+day+' — paid '+wage+'g crew wages.');}
    else {player.morale=clamp(player.morale-8,0,100); toast('Day '+day+' — no gold for wages! Morale falls.');}
  }
  // Wind drifts slowly
  windTimer-=dt;
  if(windTimer<=0){windTimer=18+rand()*10; wind.angle+=(rand()-0.5)*0.9; wind.speed=clamp(wind.speed+(rand()-0.5)*4,4,14);}

  // Steering
  const turn=1.9*dt*(0.5+player.speed/6);
  if(keys['arrowleft']||keys['a'])player.angle-=turn;
  if(keys['arrowright']||keys['d'])player.angle+=turn;
  if(player.targetAngle!==undefined){
    const d=angDiff(player.targetAngle,player.angle);
    player.angle+=clamp(d,-turn,turn);
    if(Math.abs(d)<0.05)player.targetAngle=undefined;
  }
  if(keys['arrowup']||keys['w'])player.sail=clamp(player.sail+dt*0.7,0,3);
  if(keys['arrowdown']||keys['s'])player.sail=clamp(player.sail-dt*0.9,0,3);

  // Wind factor: sailing with the wind is fast, into it is slow
  const windDiff=angDiff(player.angle,wind.angle);
  const windFactor=0.3+0.7*(1+Math.cos(windDiff))/2;
  const crewFactor=0.75+player.crew*0.02;
  const moraleFactor=0.85+player.morale/100*0.3;
  const targetSpeed=player.sail*2.1*windFactor*crewFactor*moraleFactor;
  player.speed+=(targetSpeed-player.speed)*Math.min(1,dt*0.8);
  player.x+=Math.cos(player.angle)*player.speed*22*dt;
  player.y+=Math.sin(player.angle)*player.speed*22*dt;
  player.x=clamp(player.x,40,WORLD.w-40); player.y=clamp(player.y,40,WORLD.h-40);
  if(player.x<=40||player.x>=WORLD.w-40||player.y<=40||player.y>=WORLD.h-40)player.speed*=0.5;
  player.cooldown=Math.max(0,player.cooldown-dt);
  player.flash=Math.max(0,player.flash-dt);
  mouse.wx=mouse.x+camX; mouse.wy=mouse.y+camY;

  // Rocks: bounce off
  for(const r of ROCKS){
    const d=dist(player.x,player.y,r.x,r.y);
    if(d<r.r+26){player.x+=(player.x-r.x)/d*(r.r+26-d); player.y+=(player.y-r.y)/d*(r.r+26-d); player.speed*=0.6; player.hull=clamp(player.hull-0.4,0,100);}
  }

  // Enemy spawns
  spawnTimer-=dt;
  if(spawnTimer<=0&&enemies.length<3){spawnTimer=22+rand()*10; spawnEnemy(); toast('⚠️ Enemy sail on the horizon!'); sfx.horn();}
  for(const e of enemies){
    e.wobble+=dt;
    const d=dist(e.x,e.y,player.x,player.y);
    const want=Math.atan2(player.y-e.y,player.x-e.x);
    e.angle+=clamp(angDiff(want,e.angle),-1.4*dt,1.4*dt);
    e.speed+=(2.6-e.speed)*Math.min(1,dt*0.6);
    e.x+=Math.cos(e.angle)*e.speed*20*dt; e.y+=Math.sin(e.angle)*e.speed*20*dt;
    e.x=clamp(e.x,40,WORLD.w-40); e.y=clamp(e.y,40,WORLD.h-40);
    e.cooldown=Math.max(0,e.cooldown-dt);
    if(d<360&&e.cooldown<=0){
      e.cooldown=2.6;
      const a=Math.atan2(player.y-e.y,player.x-e.x)+(rand()-0.5)*0.25;
      spawnBall(e.x+Math.cos(a)*30,e.y+Math.sin(a)*30,a,380,'enemy'); sfx.boom();
    }
  }

  // Cannonballs
  for(let i=balls.length-1;i>=0;i--){
    const b=balls[i]; b.x+=b.vx*dt; b.y+=b.vy*dt; b.life-=dt;
    let dead=b.life<=0||b.x<0||b.x>WORLD.w||b.y<0||b.y>WORLD.h;
    if(!dead&&b.from==='player'){
      for(let j=enemies.length-1;j>=0;j--){
        const e=enemies[j];
        if(dist(b.x,b.y,e.x,e.y)<30){
          e.hull-=14+Math.floor(rand()*6); dead=true; sfx.hit();
          addParticles(b.x,b.y,8,'#ffcf5c');
          if(e.hull<=0){
            const loot=25+Math.floor(rand()*16);
            player.gold+=loot; player.score+=100; player.sunk+=1; player.morale=clamp(player.morale+6,0,100);
            toast('☠️ Enemy sunk! +'+loot+'g loot.'); sfx.sink();
            addParticles(e.x,e.y,26,'#ff9a5c'); splashes.push({x:e.x,y:e.y,life:1});
            enemies.splice(j,1);
            if(rand()<0.5){const g=GOODS[Math.floor(rand()*GOODS.length)]; player.cargo[g.id]=(player.cargo[g.id]||0)+1;}
            checkWin();
          }
          break;
        }
      }
    }
    if(!dead&&b.from==='enemy'&&dist(b.x,b.y,player.x,player.y)<28){
      dead=true; player.hull=clamp(player.hull-(6+Math.floor(rand()*5)),0,100);
      player.morale=clamp(player.morale-4,0,100); player.flash=0.15; sfx.hit();
      addParticles(b.x,b.y,8,'#ff6b5c');
      if(player.hull<=0)lose('Your hull gave way under enemy fire.');
    }
    if(dead){splashes.push({x:b.x,y:b.y,life:0.5}); if(Math.random()<0.5)sfx.splash(); balls.splice(i,1);}
  }
  for(let i=particles.length-1;i>=0;i--){const p=particles[i];p.x+=p.vx*dt;p.y+=p.vy*dt;p.life-=dt;if(p.life<=0)particles.splice(i,1);}
  for(let i=splashes.length-1;i>=0;i--){splashes[i].life-=dt;if(splashes[i].life<=0)splashes.splice(i,1);}
  if(toastTimer>0){toastTimer-=dt; if(toastTimer<=0)$('toast').textContent='';}
  if(player.crew<=0)lose('Your crew has abandoned ship.');
  if(player.morale<=0)player.morale=0;

  // Camera follows the player
  camX=clamp(player.x-W/2,0,WORLD.w-W); camY=clamp(player.y-H/2,0,WORLD.h-H);
  updateHUD();
}

// ---------- HUD ----------
function updateHUD(){
  $('hull-fill').style.width=player.hull+'%';
  $('hull-num').textContent=Math.round(player.hull);
  $('morale-fill').style.width=player.morale+'%';
  $('morale-num').textContent=Math.round(player.morale);
  const cd=player.cooldown;
  $('cannon-fill').style.width=(cd<=0?100:Math.max(0,100-cd/1.5*100))+'%';
  $('cannon-num').textContent=cd<=0?'READY':cd.toFixed(1)+'s';
  $('gold').textContent=player.gold;
  $('score').textContent=player.score;
  $('sunk').textContent=player.sunk;
  $('hud-day').textContent='Day '+day;
  const hh=Math.floor(clockMin/60), mm=Math.floor(clockMin%60);
  $('clock').textContent=String(hh).padStart(2,'0')+':'+String(mm).padStart(2,'0');
  $('crew-num').textContent=player.crew+' / 24';
  $('cargo-num').textContent=cargoTotal()+' / '+cargoCap();
  $('cargo-list').innerHTML=GOODS.map(g=>'<div>'+g.name+' <b>×'+(player.cargo[g.id]||0)+'</b></div>').join('');
  const dirs=['N','NE','E','SE','S','SW','W','NW'];
  const deg=((wind.angle*180/Math.PI)%360+360)%360;
  const dir=dirs[Math.round(deg/45)%8];
  $('wind-label').textContent='Wind '+dir+' · '+Math.round(wind.speed)+' kn · Sail '+Math.floor(player.sail)+'/3';
  const p=nearestPort();
  if(state==='playing'&&p){$('dock-prompt').classList.remove('hidden'); $('dock-name').textContent=p.name;}
  else $('dock-prompt').classList.add('hidden');
}

// ---------- drawing ----------
function draw(){
  ctx.clearRect(0,0,W,H);
  // Sea
  const grad=ctx.createLinearGradient(0,0,0,H);
  grad.addColorStop(0,'#0d5a7d'); grad.addColorStop(0.5,'#0a4a68'); grad.addColorStop(1,'#083a54');
  ctx.fillStyle=grad; ctx.fillRect(0,0,W,H);
  ctx.save(); ctx.translate(-camX,-camY);
  drawChart(); drawWaves(); drawIslands(); drawPorts(); drawRocks();
  drawCannonArc();
  drawBalls(); drawParticles();
  for(const e of enemies)drawShip(e.x,e.y,e.angle,true,e.hull);
  drawShip(player.x,player.y,player.angle,false,player.hull);
  ctx.restore();
  drawCompass(); drawMinimap();
  if(player.flash>0){ctx.fillStyle='rgba(255,60,40,'+(player.flash*1.2)+')'; ctx.fillRect(0,0,W,H);}
}
function drawChart(){
  ctx.strokeStyle='rgba(255,255,255,0.07)'; ctx.lineWidth=1;
  for(let x=0;x<=WORLD.w;x+=130){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,WORLD.h);ctx.stroke();}
  for(let y=0;y<=WORLD.h;y+=130){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(WORLD.w,y);ctx.stroke();}
  // Compass rose at world centre
  ctx.save(); ctx.translate(1300,900); ctx.globalAlpha=0.12; ctx.strokeStyle='#fff'; ctx.lineWidth=2;
  ctx.beginPath(); ctx.arc(0,0,90,0,TAU); ctx.stroke();
  for(let i=0;i<8;i++){const a=i*Math.PI/4; ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(Math.cos(a)*90,Math.sin(a)*90); ctx.stroke();}
  ctx.restore(); ctx.globalAlpha=1;
  ctx.fillStyle='rgba(255,255,255,0.25)'; ctx.font='italic 13px Georgia'; ctx.fillText('— charted sea · Blacktide waters —',40,40);
}
function drawWaves(){
  ctx.strokeStyle='rgba(255,255,255,0.10)'; ctx.lineWidth=2;
  for(let i=0;i<70;i++){
    const wx=((i*173)%WORLD.w), wy=((i*271)%WORLD.h);
    const ph=Math.sin(time*1.4+i)*6;
    ctx.beginPath(); ctx.arc(wx+ph,wy,14+((i*7)%10),Math.PI*0.15,Math.PI*0.85); ctx.stroke();
  }
}
function drawIslands(){
  // Sandy islets under the ports are drawn by drawPorts; here two green isles
  const isles=[{x:520,y:980,r:56},{x:1950,y:820,r:64}];
  for(const s of isles){
    ctx.fillStyle='#c9b078'; ctx.beginPath(); ctx.arc(s.x,s.y,s.r,0,TAU); ctx.fill();
    ctx.fillStyle='#3f7d4a'; ctx.beginPath(); ctx.arc(s.x-8,s.y-6,s.r*0.62,0,TAU); ctx.fill();
    drawPalm(s.x-14,s.y-10); drawPalm(s.x+16,s.y+4);
  }
}
function drawPalm(x,y){
  ctx.strokeStyle='#6b4a26'; ctx.lineWidth=4; ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x+4,y-22); ctx.stroke();
  ctx.strokeStyle='#2f7d3a'; ctx.lineWidth=3;
  for(let i=0;i<5;i++){const a=-Math.PI/2+(i-2)*0.5; ctx.beginPath(); ctx.moveTo(x+4,y-22); ctx.quadraticCurveTo(x+4+Math.cos(a)*16,y-22+Math.sin(a)*10,x+4+Math.cos(a)*26,y-22+Math.sin(a)*18); ctx.stroke();}
}
function drawPorts(){
  for(const p of PORTS){
    ctx.fillStyle='#d9c08a'; ctx.beginPath(); ctx.arc(p.x,p.y,72,0,TAU); ctx.fill();
    ctx.fillStyle='#4a7d52'; ctx.beginPath(); ctx.arc(p.x,p.y,50,0,TAU); ctx.fill();
    drawPalm(p.x-20,p.y-14); drawPalm(p.x+22,p.y+10);
    ctx.fillStyle='#8a6a3f'; ctx.fillRect(p.x-8,p.y+34,64,12);
    ctx.fillStyle='#fff'; ctx.font='bold 15px Georgia'; ctx.textAlign='center';
    ctx.fillText('⚓ '+p.name,p.x+10,p.y-82); ctx.textAlign='left';
    ctx.strokeStyle='rgba(255,217,122,0.9)'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.arc(p.x,p.y,110,0,TAU); ctx.setLineDash([6,6]); ctx.stroke(); ctx.setLineDash([]);
  }
}
function drawRocks(){
  for(const r of ROCKS){
    // Jagged dark rock, not a smooth disc
    ctx.fillStyle='#46545e'; ctx.beginPath();
    for(let i=0;i<9;i++){const a=i/9*TAU, rr=r.r*(0.72+((i*37)%23)/100); const px=r.x+Math.cos(a)*rr, py=r.y+Math.sin(a)*rr; if(i===0)ctx.moveTo(px,py); else ctx.lineTo(px,py);}
    ctx.closePath(); ctx.fill();
    ctx.fillStyle='#6b7d88'; ctx.beginPath();
    ctx.moveTo(r.x-r.r*0.4,r.y-r.r*0.3); ctx.lineTo(r.x,r.y-r.r*0.55); ctx.lineTo(r.x+r.r*0.35,r.y-r.r*0.2); ctx.lineTo(r.x+r.r*0.1,r.y+r.r*0.25); ctx.lineTo(r.x-r.r*0.35,r.y+r.r*0.15); ctx.closePath(); ctx.fill();
    ctx.fillStyle='#d8ecf3'; ctx.font='13px Georgia'; ctx.fillText('☠ rocks',r.x-22,r.y+r.r+16);
  }
}
function drawShip(x,y,angle,enemy,hull){
  ctx.save(); ctx.translate(x,y); ctx.rotate(angle);
  // Wake
  ctx.fillStyle='rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.ellipse(-34,0,26,10,0,0,TAU); ctx.fill();
  // Hull
  ctx.fillStyle=enemy?'#5c1f1f':'#6b4423';
  ctx.beginPath(); ctx.moveTo(34,0); ctx.quadraticCurveTo(18,16,-30,12); ctx.quadraticCurveTo(-40,0,-30,-12); ctx.quadraticCurveTo(18,-16,34,0); ctx.fill();
  ctx.strokeStyle='#2e1c0c'; ctx.lineWidth=2; ctx.stroke();
  ctx.fillStyle=enemy?'#7a2a2a':'#8a5a2e'; ctx.fillRect(-26,-9,44,18);
  // Cannon ports
  ctx.fillStyle='#1a1a1a';
  for(let i=0;i<3;i++){ctx.beginPath();ctx.arc(-14+i*16,11,3,0,TAU);ctx.fill();ctx.beginPath();ctx.arc(-14+i*16,-11,3,0,TAU);ctx.fill();}
  // Mast + sails
  ctx.strokeStyle='#4a2f16'; ctx.lineWidth=4; ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(0,-52); ctx.stroke();
  ctx.fillStyle=enemy?'#3a3a3a':'#fdf6dd';
  ctx.beginPath(); ctx.moveTo(0,-52); ctx.lineTo(26,-6); ctx.lineTo(0,-6); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(0,-52); ctx.lineTo(-26,-6); ctx.lineTo(0,-6); ctx.closePath(); ctx.fill();
  ctx.strokeStyle=enemy?'#222':'#c9a86a'; ctx.lineWidth=1; ctx.stroke();
  // Skull on the sail
  ctx.fillStyle=enemy?'#c33':'#1a1a1a';
  ctx.beginPath(); ctx.arc(0,-26,6,0,TAU); ctx.fill();
  ctx.fillRect(-4,-20,8,4);
  ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(-2,-27,1.5,0,TAU); ctx.arc(2,-27,1.5,0,TAU); ctx.fill();
  // Flag
  ctx.strokeStyle='#222'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(0,-52); ctx.lineTo(0,-66); ctx.stroke();
  ctx.fillStyle=enemy?'#c0392b':'#111';
  ctx.beginPath(); ctx.moveTo(0,-66); ctx.lineTo(18,-61); ctx.lineTo(0,-56); ctx.closePath(); ctx.fill();
  ctx.restore();
  // Hull bar above enemy ships
  if(enemy){
    ctx.fillStyle='rgba(0,0,0,.6)'; ctx.fillRect(x-24,y-58,48,6);
    ctx.fillStyle='#e74c3c'; ctx.fillRect(x-24,y-58,48*clamp(hull/60,0,1),6);
    ctx.fillStyle='#fff'; ctx.font='bold 12px Georgia'; ctx.textAlign='center';
    ctx.fillText('☠ enemy',x,y-64); ctx.textAlign='left';
  }
}
function drawCannonArc(){
  if(state!=='playing')return;
  const aim=aimAngle(), range=270;
  ctx.save(); ctx.translate(player.x,player.y);
  // Arc sector on the water
  ctx.fillStyle='rgba(255,184,77,0.20)';
  ctx.beginPath(); ctx.moveTo(0,0); ctx.arc(0,0,range,aim-0.32,aim+0.32); ctx.closePath(); ctx.fill();
  ctx.strokeStyle='rgba(255,184,77,0.85)'; ctx.lineWidth=2;
  ctx.beginPath(); ctx.arc(0,0,range,aim-0.32,aim+0.32); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(Math.cos(aim-0.32)*range,Math.sin(aim-0.32)*range);
  ctx.moveTo(0,0); ctx.lineTo(Math.cos(aim+0.32)*range,Math.sin(aim+0.32)*range); ctx.stroke();
  // Dotted trajectory
  ctx.fillStyle='#ffd97a';
  for(let d=50;d<=range;d+=28){ctx.beginPath();ctx.arc(Math.cos(aim)*d,Math.sin(aim)*d,3.2,0,TAU);ctx.fill();}
  // Range label
  ctx.fillStyle='#ffd97a'; ctx.font='bold 13px Georgia';
  ctx.save(); ctx.rotate(aim); ctx.fillText('CANNON  ·  '+Math.round(range)+' yd',range*0.42,-10); ctx.restore();
  ctx.restore();
}
function drawBalls(){
  for(const b of balls){
    ctx.fillStyle='#111'; ctx.beginPath(); ctx.arc(b.x,b.y,6,0,TAU); ctx.fill();
    ctx.strokeStyle='rgba(255,200,100,0.7)'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.moveTo(b.x-b.vx*0.04,b.y-b.vy*0.04); ctx.lineTo(b.x,b.y); ctx.stroke();
  }
  for(const s of splashes){
    ctx.strokeStyle='rgba(255,255,255,'+clamp(s.life*1.6,0,1)+')'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.arc(s.x,s.y,(1-s.life)*26+6,0,TAU); ctx.stroke();
  }
}
function drawParticles(){
  for(const p of particles){ctx.globalAlpha=clamp(p.life,0,1); ctx.fillStyle=p.color; ctx.beginPath(); ctx.arc(p.x,p.y,3,0,TAU); ctx.fill();}
  ctx.globalAlpha=1;
}
function drawCompass(){
  const c=cctx; c.clearRect(0,0,92,92);
  c.fillStyle='rgba(6,40,59,.85)'; c.beginPath(); c.arc(46,46,44,0,TAU); c.fill();
  c.strokeStyle='#c9a86a'; c.lineWidth=2; c.beginPath(); c.arc(46,46,44,0,TAU); c.stroke();
  c.fillStyle='#fff'; c.font='bold 11px Georgia'; c.textAlign='center';
  c.fillText('N',46,16); c.fillText('S',46,82); c.fillText('W',10,50); c.fillText('E',82,50); c.textAlign='left';
  // Wind arrow (direction the wind blows toward)
  c.save(); c.translate(46,46); c.rotate(wind.angle);
  c.strokeStyle='#ffd97a'; c.lineWidth=3; c.beginPath(); c.moveTo(-26,0); c.lineTo(26,0); c.stroke();
  c.fillStyle='#ffd97a'; c.beginPath(); c.moveTo(34,0); c.lineTo(22,-7); c.lineTo(22,7); c.closePath(); c.fill();
  c.restore();
  // Player heading tick
  c.save(); c.translate(46,46); c.rotate(player.angle);
  c.fillStyle='#57c785'; c.beginPath(); c.moveTo(40,0); c.lineTo(30,-4); c.lineTo(30,4); c.closePath(); c.fill(); c.restore();
}
function drawMinimap(){
  mctx.clearRect(0,0,180,124);
  mctx.fillStyle='#0a4a68'; mctx.fillRect(0,0,180,124);
  const sx=180/WORLD.w, sy=124/WORLD.h;
  mctx.fillStyle='#c9b078';
  for(const p of PORTS){mctx.beginPath();mctx.arc(p.x*sx,p.y*sy,4,0,TAU);mctx.fill();}
  mctx.fillStyle='#ff5c5c';
  for(const e of enemies){mctx.beginPath();mctx.arc(e.x*sx,e.y*sy,3,0,TAU);mctx.fill();}
  mctx.fillStyle='#ffd97a'; mctx.beginPath(); mctx.arc(player.x*sx,player.y*sy,4,0,TAU); mctx.fill();
  mctx.strokeStyle='rgba(255,255,255,.5)'; mctx.strokeRect(camX*sx,camY*sy,W*sx,H*sy);
}

// ---------- staging for real screenshots ----------
// ?shot=title | sail | battle | port | chase  — deterministic scenes through the real game.
function stageShot(name){
  if(name==='title')return;
  startGame();
  if(name==='sail'){
    player.x=1300; player.y=900; player.angle=-0.7; player.sail=3; player.speed=5;
    spawnEnemy(1650,620); aimLocked=true; player.aimAngle=Math.atan2(620-player.y,1650-player.x);
  }else if(name==='battle'){
    player.x=760; player.y=760; player.angle=-0.6; player.sail=3; player.speed=5.2; player.cooldown=0;
    const e=spawnEnemy(1080,520); e.hull=48;
    aimLocked=true; player.aimAngle=Math.atan2(e.y-player.y,e.x-player.x);
    spawnBall(player.x+Math.cos(player.aimAngle)*120,player.y+Math.sin(player.aimAngle)*120,player.aimAngle,420,'player');
    spawnBall(player.x+Math.cos(player.aimAngle)*180,player.y+Math.sin(player.aimAngle)*180,player.aimAngle,420,'player');
    addParticles(1020,560,10,'#ffb84d');
    toast('⚠️ Enemy closing — aim with the mouse, fire with Space / click.');
  }else if(name==='port'){
    player.x=PORTS[0].x+40; player.y=PORTS[0].y+60; player.angle=0.4; player.sail=0; player.speed=0;
    player.gold=214; player.cargo={rum:4,sugar:6,spice:2,silk:1};
    spawnEnemy(1900,500);
    dockedPort=PORTS[0]; state='port'; renderPort(); $('port').classList.remove('hidden');
    $('port-msg').textContent='Welcome to Port Gull — rum is cheap here, spice sells well in Turtle Cay.';
  }else if(name==='chase'){
    player.x=1200; player.y=900; player.angle=-1.1; player.sail=3; player.speed=5.5;
    spawnEnemy(1500,640); spawnEnemy(950,620);
    aimLocked=true; player.aimAngle=Math.atan2(640-player.y,1500-player.x);
  }
  updateHUD();
}

// ---------- main loop / init ----------
let last=0;
function loop(ts){
  requestAnimationFrame(loop);
  const dt=Math.min(0.05,(ts-last)/1000||0.016); last=ts;
  if(state==='playing')update(dt);
  else if(state==='port'){/* keep the sea alive behind the port panel */ time+=dt;}
  resize();
  draw();
}
function resize(){
  const w=window.innerWidth, h=window.innerHeight;
  if(canvas.width!==w||canvas.height!==h){canvas.width=w; canvas.height=h;}
  W=w; H=h;
  const dpr=Math.min(2,window.devicePixelRatio||1);
  // Keep the canvas bitmap at CSS size for crisp, deterministic screenshots.
  void dpr;
}
function init(){
  canvas=$('sea'); ctx=canvas.getContext('2d');
  compass=$('compass'); cctx=compass.getContext('2d');
  minimap=$('minimap'); mctx=minimap.getContext('2d');
  setupInput(); resize(); updateHUD();
  const params=new URLSearchParams(location.search);
  const shot=params.get('shot');
  if(shot)stageShot(shot);
  // Expose a tiny staging hook for screenshot runs (real game state, no cheating in play).
  window.__blacktide={stageShot, get state(){return state;}, get player(){return player;}};
  requestAnimationFrame(loop);
  window.addEventListener('error',e=>{document.title='ERROR: '+e.message;});
}
document.addEventListener('DOMContentLoaded',init);
