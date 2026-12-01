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
let player, enemies=[], balls=[], particles=[], splashes=[], barrels=[], smokes=[];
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

// Sun glints, drifting cloud shadows and seagulls: seeded once, so every
// run draws the same sea. Gulls circle their home points near the ports.
const GLINTS=[]; for(let i=0;i<72;i++)GLINTS.push({x:rand()*WORLD.w,y:rand()*WORLD.h,r:1.5+rand()*2.5,ph:rand()*TAU});
const CLOUDS=[]; for(let i=0;i<5;i++)CLOUDS.push({x:rand()*WORLD.w,y:rand()*WORLD.h,rx:180+rand()*160,ry:60+rand()*40,sp:2+rand()*3});
const GULLS=[]; for(let i=0;i<7;i++){const p=PORTS[i%PORTS.length]; GULLS.push({hx:p.x+(rand()-0.5)*500,hy:p.y+(rand()-0.5)*400,r:60+rand()*90,sp:0.12+rand()*0.12,ph:rand()*TAU});}
function seedBarrels(){barrels=[]; for(let i=0;i<5;i++)barrels.push({x:200+rand()*(WORLD.w-400),y:200+rand()*(WORLD.h-400),ph:rand()*TAU});}
seedBarrels();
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
// Three kinds of foe: the common sloop, a fast black-sailed raider and a
// slow, heavy galleon worth far more loot. Kind sets hull, speed, size.
const ENEMY_KINDS={
  sloop:  {hull:[40,60], speed:2.6, turn:1.4, scale:1.2, loot:[25,40], sail:'#4d4d58'},
  raider: {hull:[28,36], speed:3.4, turn:1.9, scale:1.1,  loot:[15,25], sail:'#2a2a33'},
  galleon:{hull:[85,100],speed:2.0, turn:1.0, scale:1.5,  loot:[40,60], sail:'#a83232'},
};
function pickKind(){const r=rand(); return r<0.55?'sloop':r<0.8?'raider':'galleon';}
function spawnEnemy(x,y,kind){
  const k=kind||pickKind(), def=ENEMY_KINDS[k];
  const e={x:x??clamp(player.x+(rand()-0.5)*900,80,WORLD.w-80),
    y:y??clamp(player.y+(rand()-0.5)*700,80,WORLD.h-80),
    angle:rand()*TAU, speed:0, hull:def.hull[0]+Math.floor(rand()*(def.hull[1]-def.hull[0])), cooldown:2+rand()*2,
    fireTimer:3+rand()*3, wobble:rand()*TAU, id:enemies.length+1, kind:k, scale:def.scale, smokeT:0};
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
  // Muzzle flash + a drifting smoke puff at the gunwale
  addParticles(player.x+Math.cos(aim)*40,player.y+Math.sin(aim)*40,6,'#ffb84d');
  addParticles(player.x+Math.cos(aim)*44,player.y+Math.sin(aim)*44,5,'#fff2b0');
  smokes.push({x:player.x+Math.cos(aim)*46,y:player.y+Math.sin(aim)*46,r:9,life:1.4,vx:Math.cos(aim)*14,vy:Math.sin(aim)*14-6});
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
  player=newPlayer(); enemies=[]; balls=[]; particles=[]; splashes=[]; smokes=[]; seedBarrels();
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
    const def=ENEMY_KINDS[e.kind]||ENEMY_KINDS.sloop;
    const d=dist(e.x,e.y,player.x,player.y);
    const want=Math.atan2(player.y-e.y,player.x-e.x);
    e.angle+=clamp(angDiff(want,e.angle),-def.turn*dt,def.turn*dt);
    e.speed+=(def.speed-e.speed)*Math.min(1,dt*0.6);
    e.x+=Math.cos(e.angle)*e.speed*20*dt; e.y+=Math.sin(e.angle)*e.speed*20*dt;
    e.x=clamp(e.x,40,WORLD.w-40); e.y=clamp(e.y,40,WORLD.h-40);
    e.cooldown=Math.max(0,e.cooldown-dt);
    // A burning, low-hull foe trails smoke
    if(e.hull<30){e.smokeT-=dt; if(e.smokeT<=0){e.smokeT=0.4; smokes.push({x:e.x,y:e.y-8,r:8,life:1.2,vx:(Math.random()-0.5)*8,vy:-14});}}
    if(d<360&&e.cooldown<=0){
      e.cooldown=2.6;
      const a=Math.atan2(player.y-e.y,player.x-e.x)+(rand()-0.5)*0.25;
      spawnBall(e.x+Math.cos(a)*30,e.y+Math.sin(a)*30,a,380,'enemy'); sfx.boom();
      smokes.push({x:e.x+Math.cos(a)*32,y:e.y+Math.sin(a)*32,r:8,life:1.2,vx:Math.cos(a)*12,vy:Math.sin(a)*12-6});
    }
  }

  // Cannonballs
  for(let i=balls.length-1;i>=0;i--){
    const b=balls[i]; b.x+=b.vx*dt; b.y+=b.vy*dt; b.life-=dt;
    let dead=b.life<=0||b.x<0||b.x>WORLD.w||b.y<0||b.y>WORLD.h;
    if(!dead&&b.from==='player'){
      for(let j=enemies.length-1;j>=0;j--){
        const e=enemies[j];
        const hr=24*e.scale+8;
        if(dist(b.x,b.y,e.x,e.y)<hr){
          e.hull-=14+Math.floor(rand()*6); dead=true; sfx.hit();
          addParticles(b.x,b.y,8,'#ffcf5c');
          if(e.hull<=0){
            const def=ENEMY_KINDS[e.kind]||ENEMY_KINDS.sloop;
            const loot=def.loot[0]+Math.floor(rand()*(def.loot[1]-def.loot[0]));
            player.gold+=loot; player.score+=100; player.sunk+=1; player.morale=clamp(player.morale+6,0,100);
            toast('☠️ '+(e.kind==='galleon'?'Galleon':e.kind==='raider'?'Raider':'Enemy sloop')+' sunk! +'+loot+'g loot.'); sfx.sink();
            addParticles(e.x,e.y,26,'#ff9a5c'); splashes.push({x:e.x,y:e.y,life:1});
            enemies.splice(j,1);
            if(rand()<0.5){const g=GOODS[Math.floor(rand()*GOODS.length)]; player.cargo[g.id]=(player.cargo[g.id]||0)+1;}
            checkWin();
          }
          break;
        }
      }
    }
    if(!dead&&b.from==='enemy'&&dist(b.x,b.y,player.x,player.y)<32){
      dead=true; player.hull=clamp(player.hull-(6+Math.floor(rand()*5)),0,100);
      player.morale=clamp(player.morale-4,0,100); player.flash=0.15; sfx.hit();
      addParticles(b.x,b.y,8,'#ff6b5c');
      if(player.hull<=0)lose('Your hull gave way under enemy fire.');
    }
    if(dead){splashes.push({x:b.x,y:b.y,life:0.5}); if(Math.random()<0.5)sfx.splash(); balls.splice(i,1);}
  }
  // Salvage barrels: sail over one for gold, sometimes a free good
  for(let i=barrels.length-1;i>=0;i--){
    const b=barrels[i];
    if(dist(player.x,player.y,b.x,b.y)<38){
      player.gold+=5; player.score+=10;
      let extra='';
      if(rand()<0.5){const g=GOODS[Math.floor(rand()*GOODS.length)]; if(cargoTotal()<cargoCap()){player.cargo[g.id]=(player.cargo[g.id]||0)+1; extra=' +1 '+g.name;}}
      toast('🛢️ Salvaged a barrel! +5g'+extra+'.'); sfx.coin();
      addParticles(b.x,b.y,8,'#ffd97a');
      barrels.splice(i,1);
    }
  }
  if(barrels.length<5&&Math.random()<dt*0.02)barrels.push({x:200+Math.random()*(WORLD.w-400),y:200+Math.random()*(WORLD.h-400),ph:Math.random()*TAU});
  for(let i=smokes.length-1;i>=0;i--){const s=smokes[i];s.x+=s.vx*dt;s.y+=s.vy*dt;s.r+=14*dt;s.life-=dt;if(s.life<=0)smokes.splice(i,1);}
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
  // Sea — bright sunlit blue so the ships read at a glance
  const grad=ctx.createLinearGradient(0,0,0,H);
  grad.addColorStop(0,'#12809f'); grad.addColorStop(0.45,'#0d6083'); grad.addColorStop(1,'#0a4666');
  ctx.fillStyle=grad; ctx.fillRect(0,0,W,H);
  // Warm sun glow from the top-left corner of the screen
  const sun=ctx.createRadialGradient(150,-40,10,150,-40,560);
  sun.addColorStop(0,'rgba(255,214,120,0.45)'); sun.addColorStop(1,'rgba(255,214,120,0)');
  ctx.fillStyle=sun; ctx.fillRect(0,0,W,H);
  if(state==='title')drawTitleSun();
  ctx.save(); ctx.translate(-camX,-camY);
  drawCloudShadows(); drawChart(); drawWaves(); drawGlints(); drawIslands(); drawPorts(); drawRocks(); drawBarrels();
  drawCannonArc();
  drawBalls(); drawParticles(); drawSmokes();
  for(const e of enemies)drawShip(e.x,e.y,e.angle,true,e.hull,e.kind,e.scale);
  drawShip(player.x,player.y,player.angle,false,player.hull,'player',1.5);
  drawGulls();
  ctx.restore();
  drawCompass(); drawMinimap();
  if(player.flash>0){ctx.fillStyle='rgba(255,60,40,'+(player.flash*1.2)+')'; ctx.fillRect(0,0,W,H);}
}
function drawTitleSun(){
  // Golden sun with rays, top-right of the cover so the title scene reads sunny at once
  const cx=1055, cy=112;
  const glow=ctx.createRadialGradient(cx,cy,10,cx,cy,190);
  glow.addColorStop(0,'rgba(255,214,120,0.55)'); glow.addColorStop(1,'rgba(255,214,120,0)');
  ctx.fillStyle=glow; ctx.beginPath(); ctx.arc(cx,cy,190,0,TAU); ctx.fill();
  ctx.strokeStyle='rgba(255,220,130,0.75)'; ctx.lineWidth=5; ctx.lineCap='round';
  for(let i=0;i<12;i++){
    const a=i/12*TAU+0.26, r1=64, r2=84+((i%3)*6);
    ctx.beginPath(); ctx.moveTo(cx+Math.cos(a)*r1,cy+Math.sin(a)*r1); ctx.lineTo(cx+Math.cos(a)*r2,cy+Math.sin(a)*r2); ctx.stroke();
  }
  ctx.lineCap='butt';
  const disc=ctx.createRadialGradient(cx-12,cy-12,6,cx,cy,54);
  disc.addColorStop(0,'#fff3c4'); disc.addColorStop(0.55,'#ffd97a'); disc.addColorStop(1,'#ff9a3d');
  ctx.fillStyle=disc; ctx.beginPath(); ctx.arc(cx,cy,54,0,TAU); ctx.fill();
}
function drawCloudShadows(){
  // Big soft shadows drifting slowly across the water
  for(const c of CLOUDS){
    const cx=((c.x+time*c.sp)%(WORLD.w+400))-200, cy=c.y;
    ctx.fillStyle='rgba(3,25,40,0.05)';
    ctx.beginPath(); ctx.ellipse(cx,cy,c.rx,c.ry,0,0,TAU); ctx.fill();
  }
}
function drawGlints(){
  // Sunlight sparkling on the water
  for(const g of GLINTS){
    const tw=0.35+0.3*Math.sin(time*2+g.ph);
    ctx.strokeStyle='rgba(255,240,180,'+tw.toFixed(2)+')'; ctx.lineWidth=1.4;
    const r=g.r+Math.sin(time*2+g.ph)*1.2;
    ctx.beginPath(); ctx.moveTo(g.x-r,g.y); ctx.lineTo(g.x+r,g.y); ctx.moveTo(g.x,g.y-r); ctx.lineTo(g.x,g.y+r); ctx.stroke();
  }
}
function drawGulls(){
  ctx.strokeStyle='rgba(255,255,255,0.9)'; ctx.lineWidth=2; ctx.lineCap='round';
  for(const g of GULLS){
    const gx=g.hx+Math.cos(time*g.sp+g.ph)*g.r, gy=g.hy+Math.sin(time*g.sp*1.7+g.ph)*g.r*0.45;
    const flap=Math.sin(time*6+g.ph)*4;
    ctx.beginPath(); ctx.moveTo(gx-8,gy); ctx.quadraticCurveTo(gx-3,gy-5-flap,gx,gy); ctx.quadraticCurveTo(gx+3,gy-5-flap,gx+8,gy); ctx.stroke();
  }
  ctx.lineCap='butt';
}
function drawBarrels(){
  for(const b of barrels){
    const bob=Math.sin(time*1.6+b.ph)*3;
    ctx.fillStyle='#7a4a22';
    ctx.beginPath(); ctx.ellipse(b.x,b.y+bob,11,13,0,0,TAU); ctx.fill();
    ctx.fillStyle='#9a6232'; ctx.fillRect(b.x-11,b.y+bob-6,22,4); ctx.fillRect(b.x-11,b.y+bob+3,22,4);
    ctx.strokeStyle='#3a2410'; ctx.lineWidth=1.5;
    ctx.beginPath(); ctx.ellipse(b.x,b.y+bob,11,13,0,0,TAU); ctx.stroke();
    ctx.fillStyle='#ffd97a'; ctx.font='bold 11px Georgia'; ctx.textAlign='center';
    ctx.fillText('✦',b.x,b.y+bob-16); ctx.textAlign='left';
  }
}
function drawSmokes(){
  for(const s of smokes){
    ctx.fillStyle='rgba(220,220,215,'+clamp(s.life*0.45,0,0.45).toFixed(2)+')';
    ctx.beginPath(); ctx.arc(s.x,s.y,s.r,0,TAU); ctx.fill();
  }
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
  ctx.lineWidth=2;
  for(let i=0;i<110;i++){
    const wx=((i*173)%WORLD.w), wy=((i*271)%WORLD.h);
    const ph=Math.sin(time*1.4+i)*6;
    ctx.strokeStyle='rgba(255,255,255,'+(0.06+((i*13)%10)/100).toFixed(2)+')';
    ctx.beginPath(); ctx.arc(wx+ph,wy,12+((i*7)%14),Math.PI*0.15,Math.PI*0.85); ctx.stroke();
  }
  // A few bright whitecaps
  ctx.fillStyle='rgba(255,255,255,0.24)';
  for(let i=0;i<36;i++){
    const wx=((i*389)%WORLD.w), wy=((i*557)%WORLD.h);
    ctx.beginPath(); ctx.ellipse(wx+Math.sin(time+i)*8,wy,10+((i*5)%8),3,0,0,TAU); ctx.fill();
  }
}
function drawIslands(){
  // Sandy islets under the ports are drawn by drawPorts; here two green isles
  const isles=[{x:520,y:980,r:56},{x:1950,y:820,r:64}];
  for(const s of isles){
    // Turquoise shallows around the sand
    ctx.fillStyle='rgba(64,199,180,0.28)'; ctx.beginPath(); ctx.arc(s.x,s.y,s.r+22,0,TAU); ctx.fill();
    ctx.fillStyle='#c9b078'; ctx.beginPath(); ctx.arc(s.x,s.y,s.r,0,TAU); ctx.fill();
    ctx.fillStyle='#3f7d4a'; ctx.beginPath(); ctx.arc(s.x-8,s.y-6,s.r*0.62,0,TAU); ctx.fill();
    drawPalm(s.x-14,s.y-10); drawPalm(s.x+16,s.y+4); drawPalm(s.x+2,s.y-20);
    // A fisherman's hut on the isle
    ctx.fillStyle='#8a6a3f'; ctx.fillRect(s.x-26,s.y+18,20,14);
    ctx.fillStyle='#a83c2a'; ctx.beginPath(); ctx.moveTo(s.x-28,s.y+18); ctx.lineTo(s.x-16,s.y+8); ctx.lineTo(s.x-4,s.y+18); ctx.closePath(); ctx.fill();
  }
}
function drawPalm(x,y){
  ctx.strokeStyle='#6b4a26'; ctx.lineWidth=4; ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x+4,y-22); ctx.stroke();
  ctx.strokeStyle='#2f7d3a'; ctx.lineWidth=3;
  for(let i=0;i<5;i++){const a=-Math.PI/2+(i-2)*0.5; ctx.beginPath(); ctx.moveTo(x+4,y-22); ctx.quadraticCurveTo(x+4+Math.cos(a)*16,y-22+Math.sin(a)*10,x+4+Math.cos(a)*26,y-22+Math.sin(a)*18); ctx.stroke();}
}
function drawPorts(){
  for(const p of PORTS){
    // Turquoise shallows, then sand, then green
    ctx.fillStyle='rgba(64,199,180,0.30)'; ctx.beginPath(); ctx.arc(p.x,p.y,96,0,TAU); ctx.fill();
    ctx.fillStyle='#d9c08a'; ctx.beginPath(); ctx.arc(p.x,p.y,72,0,TAU); ctx.fill();
    ctx.fillStyle='#4a7d52'; ctx.beginPath(); ctx.arc(p.x,p.y,50,0,TAU); ctx.fill();
    drawPalm(p.x-20,p.y-14); drawPalm(p.x+22,p.y+10); drawPalm(p.x+4,p.y-24);
    // Two harbour huts with red roofs
    ctx.fillStyle='#8a6a3f'; ctx.fillRect(p.x-30,p.y+16,18,13); ctx.fillRect(p.x+14,p.y+22,18,13);
    ctx.fillStyle='#a83c2a';
    ctx.beginPath(); ctx.moveTo(p.x-32,p.y+16); ctx.lineTo(p.x-21,p.y+7); ctx.lineTo(p.x-10,p.y+16); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(p.x+12,p.y+22); ctx.lineTo(p.x+23,p.y+13); ctx.lineTo(p.x+34,p.y+22); ctx.closePath(); ctx.fill();
    // Wooden pier reaching into the water
    ctx.fillStyle='#8a6a3f'; ctx.fillRect(p.x-8,p.y+34,64,12);
    ctx.fillStyle='#6b4a26';
    for(let i=0;i<5;i++)ctx.fillRect(p.x-4+i*13,p.y+34,3,12);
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
function drawShip(x,y,angle,enemy,hull,kind,scale){
  const s=scale||1;
  const sailColor=enemy?((ENEMY_KINDS[kind]||ENEMY_KINDS.sloop).sail):'#fdf6dd';
  ctx.save(); ctx.translate(x,y); ctx.rotate(angle); ctx.scale(s,s);
  // Wake
  ctx.fillStyle='rgba(255,255,255,0.20)';
  ctx.beginPath(); ctx.ellipse(-34,0,30,11,0,0,TAU); ctx.fill();
  ctx.fillStyle='rgba(255,255,255,0.12)';
  ctx.beginPath(); ctx.ellipse(-48,0,18,7,0,0,TAU); ctx.fill();
  // Hull with gold trim on the player's ship
  ctx.fillStyle=enemy?'#5c1f1f':'#6b4423';
  ctx.beginPath(); ctx.moveTo(34,0); ctx.quadraticCurveTo(18,16,-30,12); ctx.quadraticCurveTo(-40,0,-30,-12); ctx.quadraticCurveTo(18,-16,34,0); ctx.fill();
  ctx.strokeStyle=enemy?'#3a1212':'#c9a86a'; ctx.lineWidth=2.5; ctx.stroke();
  ctx.fillStyle=enemy?'#7a2a2a':'#8a5a2e'; ctx.fillRect(-26,-9,44,18);
  // Deck planks
  ctx.strokeStyle='rgba(0,0,0,0.25)'; ctx.lineWidth=1;
  for(let i=-1;i<=1;i++){ctx.beginPath(); ctx.moveTo(-24,i*6); ctx.lineTo(16,i*6); ctx.stroke();}
  // Cannon ports
  ctx.fillStyle='#1a1a1a';
  for(let i=0;i<3;i++){ctx.beginPath();ctx.arc(-14+i*16,11,3,0,TAU);ctx.fill();ctx.beginPath();ctx.arc(-14+i*16,-11,3,0,TAU);ctx.fill();}
  // Main mast + two sails, with rigging lines
  ctx.strokeStyle='#4a2f16'; ctx.lineWidth=4; ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(0,-52); ctx.stroke();
  ctx.strokeStyle='#4a2f16'; ctx.lineWidth=3; ctx.beginPath(); ctx.moveTo(-2,0); ctx.lineTo(-2,-38); ctx.stroke();
  ctx.fillStyle=sailColor;
  ctx.beginPath(); ctx.moveTo(0,-52); ctx.lineTo(26,-6); ctx.lineTo(0,-6); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(0,-52); ctx.lineTo(-26,-6); ctx.lineTo(0,-6); ctx.closePath(); ctx.fill();
  ctx.fillStyle=enemy?'rgba(0,0,0,0.25)':'rgba(201,168,106,0.55)';
  ctx.beginPath(); ctx.moveTo(-2,-38); ctx.lineTo(16,-8); ctx.lineTo(-2,-8); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-2,-38); ctx.lineTo(-20,-8); ctx.lineTo(-2,-8); ctx.closePath(); ctx.fill();
  ctx.strokeStyle='rgba(60,35,10,0.6)'; ctx.lineWidth=1;
  ctx.beginPath(); ctx.moveTo(0,-52); ctx.lineTo(30,10); ctx.moveTo(0,-52); ctx.lineTo(-30,10); ctx.stroke();
  ctx.strokeStyle=enemy?'#222':'#c9a86a'; ctx.lineWidth=1;
  ctx.beginPath(); ctx.moveTo(0,-52); ctx.lineTo(26,-6); ctx.lineTo(0,-6); ctx.closePath(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0,-52); ctx.lineTo(-26,-6); ctx.lineTo(0,-6); ctx.closePath(); ctx.stroke();
  // Skull on the sail
  ctx.fillStyle=enemy?'#c33':'#1a1a1a';
  ctx.beginPath(); ctx.arc(0,-26,6,0,TAU); ctx.fill();
  ctx.fillRect(-4,-20,8,4);
  ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(-2,-27,1.5,0,TAU); ctx.arc(2,-27,1.5,0,TAU); ctx.fill();
  // Bowsprit jutting from the bow, with a small pennant
  ctx.strokeStyle='#4a2f16'; ctx.lineWidth=3;
  ctx.beginPath(); ctx.moveTo(30,0); ctx.lineTo(52,-5); ctx.stroke();
  ctx.fillStyle=enemy?'#c0392b':'#ffd97a';
  ctx.beginPath(); ctx.moveTo(52,-5); ctx.lineTo(64,-8); ctx.lineTo(52,-1); ctx.closePath(); ctx.fill();
  // Crow's nest on the main mast
  ctx.fillStyle='#4a2f16'; ctx.fillRect(-6,-44,12,5);
  ctx.fillStyle='#2c1c0c'; ctx.fillRect(-4,-50,8,6);
  // Stern lantern glowing at the stern
  ctx.fillStyle='#ffd97a'; ctx.beginPath(); ctx.arc(-36,0,4,0,TAU); ctx.fill();
  ctx.fillStyle='rgba(255,217,122,0.35)'; ctx.beginPath(); ctx.arc(-36,0,9,0,TAU); ctx.fill();
  // Sail seams so the canvas reads stitched, not flat
  ctx.strokeStyle='rgba(60,35,10,0.35)'; ctx.lineWidth=1;
  ctx.beginPath(); ctx.moveTo(0,-38); ctx.lineTo(17,-20); ctx.moveTo(0,-38); ctx.lineTo(-17,-20); ctx.stroke();
  // Flag
  ctx.strokeStyle='#222'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(0,-52); ctx.lineTo(0,-66); ctx.stroke();
  ctx.fillStyle=enemy?'#c0392b':'#111';
  ctx.beginPath(); ctx.moveTo(0,-66); ctx.lineTo(18,-61); ctx.lineTo(0,-56); ctx.closePath(); ctx.fill();
  ctx.restore();
  // Hull bar + label above enemy ships
  if(enemy){
    const maxHull=(ENEMY_KINDS[kind]||ENEMY_KINDS.sloop).hull[1];
    const bw=48*s;
    ctx.fillStyle='rgba(0,0,0,.6)'; ctx.fillRect(x-bw/2,y-58*s, bw,6);
    ctx.fillStyle=hull<30?'#e74c3c':'#ff9a5c'; ctx.fillRect(x-bw/2,y-58*s, bw*clamp(hull/maxHull,0,1),6);
    ctx.fillStyle='#fff'; ctx.font='bold 12px Georgia'; ctx.textAlign='center';
    ctx.fillText(kind==='galleon'?'☠ galleon':kind==='raider'?'☠ raider':'☠ enemy',x,y-64*s); ctx.textAlign='left';
  }
}
function drawCannonArc(){
  if(state!=='playing')return;
  const aim=aimAngle(), range=270;
  ctx.save(); ctx.translate(player.x,player.y);
  // Arc sector on the water — bright gold so it reads even shrunk
  ctx.fillStyle='rgba(255,184,77,0.42)';
  ctx.beginPath(); ctx.moveTo(0,0); ctx.arc(0,0,range,aim-0.32,aim+0.32); ctx.closePath(); ctx.fill();
  ctx.shadowColor='rgba(255,190,80,0.9)'; ctx.shadowBlur=14;
  ctx.strokeStyle='rgba(255,205,110,1)'; ctx.lineWidth=4;
  ctx.beginPath(); ctx.arc(0,0,range,aim-0.32,aim+0.32); ctx.stroke();
  ctx.shadowBlur=0;
  // Inner range ring
  ctx.strokeStyle='rgba(255,205,110,0.65)'; ctx.lineWidth=2; ctx.setLineDash([4,7]);
  ctx.beginPath(); ctx.arc(0,0,range*0.6,aim-0.32,aim+0.32); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(Math.cos(aim-0.32)*range,Math.sin(aim-0.32)*range);
  ctx.moveTo(0,0); ctx.lineTo(Math.cos(aim+0.32)*range,Math.sin(aim+0.32)*range); ctx.stroke();
  // Dotted trajectory
  ctx.fillStyle='#ffe9a8';
  for(let d=50;d<=range;d+=28){ctx.beginPath();ctx.arc(Math.cos(aim)*d,Math.sin(aim)*d,4.5,0,TAU);ctx.fill();}
  // Range label
  ctx.fillStyle='#ffe9a8'; ctx.font='bold 14px Georgia';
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
function freshPlayerStats(){
  // A screenshot stages a fresh game: full hull, starting gold and cargo.
  player.gold=60; player.score=0; player.sunk=0; player.hull=100;
  player.morale=80; player.crew=12; player.cargo={rum:2,sugar:3,spice:0,silk:0}; player.cooldown=0;
}
function stageShot(name){
  // Re-runnable: clear the old scene so a re-stage never duplicates ships.
  enemies=[]; balls=[]; particles=[]; splashes=[]; smokes=[]; barrels=[]; seedBarrels();
  if(name==='title'){
    // Cover: the game world alive behind the title — our ship under full
    // sail bottom-right, an enemy sail top-right, Port Gull at the left.
    camX=120; camY=0; time=2.5;
    player.x=980; player.y=560; player.angle=-0.7; player.sail=3; player.speed=5;
    spawnEnemy(1150,280,'sloop');
    spawnEnemy(200,600,'raider');
    barrels.push({x:820,y:640,ph:1}); barrels.push({x:760,y:150,ph:4});
    return;
  }
  startGame();
  if(name==='sail'){
    // Off Turtle Cay: the port top-right, a palm isle below, two foes in open water
    freshPlayerStats();
    player.x=1900; player.y=660; player.angle=-0.7; player.sail=3; player.speed=5;
    spawnEnemy(2200,735,'sloop'); aimLocked=true; player.aimAngle=Math.atan2(735-player.y,2200-player.x);
    spawnEnemy(2380,860,'raider');
    barrels.push({x:2050,y:850,ph:0}); barrels.push({x:1700,y:900,ph:3});
    toast('Fair wind — Turtle Cay abeam, an enemy sail ahead.');
  }else if(name==='battle'){
    // Fought off Port Gull: the harbour, its palms and a rock all in frame
    freshPlayerStats();
    player.x=520; player.y=480; player.angle=-0.6; player.sail=3; player.speed=5.2; player.cooldown=0;
    const g=spawnEnemy(860,360,'galleon'); g.hull=25;
    const e=spawnEnemy(1010,560,'sloop'); e.hull=48;
    const r=spawnEnemy(770,250,'raider'); r.hull=30;
    aimLocked=true; player.aimAngle=Math.atan2(g.y-player.y,g.x-player.x);
    spawnBall(player.x+Math.cos(player.aimAngle)*120,player.y+Math.sin(player.aimAngle)*120,player.aimAngle,420,'player');
    spawnBall(player.x+Math.cos(player.aimAngle)*180,player.y+Math.sin(player.aimAngle)*180,player.aimAngle,420,'player');
    spawnBall(player.x+Math.cos(player.aimAngle)*240,player.y+Math.sin(player.aimAngle)*240,player.aimAngle+0.05,420,'player');
    smokes.push({x:player.x+Math.cos(player.aimAngle)*46,y:player.y+Math.sin(player.aimAngle)*46,r:10,life:1.4,vx:10,vy:-6});
    smokes.push({x:g.x,y:g.y-10,r:9,life:1.3,vx:-4,vy:-12});
    splashes.push({x:820,y:400,life:0.9});
    addParticles(820,400,10,'#ffb84d');
    barrels.push({x:760,y:700,ph:1}); barrels.push({x:350,y:720,ph:6}); barrels.push({x:1150,y:700,ph:0});
    toast('⚠️ Galleon ahead — aim with the mouse, fire with Space / click.');
  }else if(name==='port'){
    // Docked at Port Gull: our ship visible left of the trade panel, foes at large
    player.x=230; player.y=540; player.angle=0.9; player.sail=0; player.speed=0;
    player.gold=214; player.cargo={rum:4,sugar:6,spice:2,silk:1};
    spawnEnemy(1000,420,'sloop');
    spawnEnemy(1150,560,'raider');
    barrels.push({x:960,y:620,ph:2}); barrels.push({x:900,y:220,ph:5});
    dockedPort=PORTS[0]; state='port'; renderPort(); $('port').classList.remove('hidden');
    $('port-msg').textContent='Welcome to Port Gull — rum is cheap here, spice sells well in Turtle Cay.';
  }else if(name==='chase'){
    player.x=1200; player.y=900; player.angle=-1.1; player.sail=3; player.speed=5.5;
    spawnEnemy(1500,640,'raider'); spawnEnemy(950,620,'sloop');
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
