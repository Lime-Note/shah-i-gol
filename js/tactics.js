(function(G){
  'use strict';
  const F=G.FC,M=F.M,T=F.Tactics={};
  T.styles={adaptive:'Адаптивный',press:'Высокий прессинг',counter:'Контратаки',compact:'Низкий блок'};
  T.scenarios={match:'Полный матч',comeback:'Камбэк: 0:1, 16 ходов',siege:'Выход из-под прессинга',breakthrough:'Вскрыть низкий блок'};
  T.tempo={patient:{name:'Экономно',speed:0.9,cost:0.7},balanced:{name:'Баланс',speed:1,cost:1},burst:{name:'Рывок',speed:1.13,cost:1.8}};
  // ---- Разметка зон из пользовательской схемы.
  // Координаты сняты со схемы в пикселях: линия ворот x=22, линия штрафной x=165, ось ворот y=249,
  // полуширина штрафной 79 px. Зона хранится относительно штрафной: u — глубина от линии ворот
  // в глубинах штрафной (линия штрафной = 1), v — смещение от оси ворот в полуширинах штрафной
  // (край штрафной = ±1, бровка ≈ ±3,1). r, rx, ry — радиусы в глубинах штрафной (px/143).
  // Поэтому зоны встают на те же места относительно линий штрафной в любом режиме.
  const SCH={gx:22,bx:165,cy:249,hw:79};
  const RAW=[
    ['угол',40,22,20],['dsq',238,14,10],['e',162,42,7],['g',35,62,7],['b',30,85,8],['c',97,85,8],['a',162,85,7],['fc',210,85,10],
    ['bench',40,120,15],['inside',192,112,15],['ближа',122,130,13],['',162,130,6],['аски',75,168,6],
    ['правый булит',115,185,9],['право',143,186,9],['1st edge',167,190,9],['месси',75,249,9,80],['edge',165,249,13],['z/центр',243,249,14],
    ['левый булит',115,313,9],['лево',143,312,9],['2nd edge',167,308,9],['далька',115,366,18,12]
  ];
  // безымянные зеркальные круги нижней половины схемы
  const MIRROR=new Set(['угол','e','g','b','c','a','fc','bench','inside','','аски']);
  const mk=(n,x,y,r,ry)=>{
    const z={n,u:(x-SCH.gx)/(SCH.bx-SCH.gx),v:(y-SCH.cy)/SCH.hw};
    if(ry!=null){z.rx=r/(SCH.bx-SCH.gx);z.ry=ry/(SCH.bx-SCH.gx);}else z.r=r/(SCH.bx-SCH.gx);
    Object.defineProperty(z,0,{value:n,enumerable:false}); // старый формат [имя, …]
    return z;
  };
  T.zones=RAW.map(a=>mk(a[0],a[1],a[2],a[3],a[4]));
  for(const a of RAW)if(MIRROR.has(a[0]))T.zones.push(mk('',a[1],2*SCH.cy-a[2],a[0]==='аски'?6:a[3]));
  T.namedZones=T.zones.filter(z=>z.n);
  T.major=new Set(['угол','bench','inside','ближа','edge','z/центр','далька','месси','аски','1st edge','2nd edge']);
  // Штрафная режима (в 4×4 её нет — берём условную).
  T.zoneBox=m=>m.boxD?{d:m.boxD,w:m.boxW}:{d:0.16*m.L,w:0.5*m.W};
  // Боковое смещение от оси ворот в метрах: внутри штрафной — по её ширине, дальше — до бровки.
  const latM=(m,v)=>{
    const b=T.zoneBox(m),hb=b.w/2,a=Math.abs(v);
    const d=a<=1?a*hb:hb+(a-1)/2.1*(m.W/2-hb);
    return Math.sign(v)*Math.min(d,m.W/2-0.3);
  };
  // Центр зоны в мировых координатах у ворот, которые атакует команда team (для team 0 — ворота x=L).
  T.zonePoint=(m,z,team=0)=>{
    const b=T.zoneBox(m),dx=M.clamp(z.u*b.d,0.3,m.L-0.3),dy=latM(m,z.v);
    return team===0?{x:m.L-dx,y:M.clamp(m.W/2-dy,0.3,m.W-0.3)}:{x:dx,y:M.clamp(m.W/2+dy,0.3,m.W-0.3)};
  };
  // Полуоси зоны в метрах [вдоль поля, поперёк]. Круги — по среднему масштабу схемы.
  T.zoneSize=(m,z)=>{
    const b=T.zoneBox(m),kx=b.d,ky=b.w/2*(SCH.bx-SCH.gx)/SCH.hw;
    if(z.rx!=null)return [z.rx*kx,z.ry*ky];
    const r=z.r*Math.sqrt(kx*ky);return [r,r];
  };
  // Рисует зоны у ворот, которые атакует команда пользователя.
  // level: 0 — ничего, 1 — все зоны и подписи основных, 2 — все подписи.
  T.drawZones=function(R,match,level){
    if(!level||!match||!R||!R.ctx)return;
    const g=R.ctx,m=match.m,team=match.userTeam||0,labels=[];
    g.save();
    for(const z of T.zones){
      const p=T.zonePoint(m,z,team),X=R.X(p.x),Y=R.Y(p.y),[ax,ay]=T.zoneSize(m,z);
      const rx=Math.max(5,ax*R.s),ry=Math.max(5,ay*R.s);
      g.beginPath();g.ellipse(X,Y,rx,ry,0,0,Math.PI*2);
      g.fillStyle='rgba(200,40,40,0.25)';g.fill();
      g.lineWidth=1.2;g.strokeStyle='rgba(140,20,20,0.75)';g.stroke();
      if(z.n&&(level>=2||T.major.has(z.n)))labels.push({t:z.n,X,Y,vert:ry>rx*3&&ry*2>40});
    }
    // подписи: ни одна не пропадает — при наложении сдвигаем в ближайшее свободное место
    const placed=[],size=11;
    g.font='700 '+size+'px "Segoe UI", Roboto, Arial, sans-serif';g.textAlign='center';g.textBaseline='middle';
    g.lineJoin='round';
    const hit=(b)=>placed.some(q=>b.x<q.x+q.w+2&&b.x+b.w+2>q.x&&b.y<q.y+q.h+1&&b.y+b.h+1>q.y);
    for(const L of labels){
      if(L.vert){
        g.save();g.translate(L.X,L.Y);g.rotate(-Math.PI/2);
        g.lineWidth=3;g.strokeStyle='rgba(60,10,10,0.85)';g.strokeText(L.t,0,0);g.fillStyle='#fff';g.fillText(L.t,0,0);g.restore();
        const w=size+6,h=g.measureText(L.t).width+6;placed.push({x:L.X-w/2,y:L.Y-h/2,w,h});continue;
      }
      const w=g.measureText(L.t).width+6,h=size+4;
      const offs=[[0,0],[0,-h],[0,h],[w*0.6,0],[-w*0.6,0],[0,-2*h],[0,2*h],[w*0.6,-h],[-w*0.6,-h],[w*0.6,h],[-w*0.6,h],[w,0],[-w,0]];
      let bx=L.X,by=L.Y;
      for(const [dx,dy] of offs){const b={x:L.X+dx-w/2,y:L.Y+dy-h/2,w,h};if(!hit(b)){bx=L.X+dx;by=L.Y+dy;break;}}
      bx=M.clamp(bx,w/2+1,R.cw-w/2-1);by=M.clamp(by,h/2+1,R.ch-h/2-1);
      placed.push({x:bx-w/2,y:by-h/2,w,h});
      g.lineWidth=3;g.strokeStyle='rgba(60,10,10,0.85)';g.strokeText(L.t,bx,by);
      g.fillStyle='#fff';g.fillText(L.t,bx,by);
    }
    g.restore();
  };
  T.activeStyle=function(match,t){
    if(match.duel&&t!==match.userTeam)return match.oppTactics?.defense||'balanced';
    let style=t===match.userTeam?(match.tactics?.defense||'balanced'):(match.cfg.oppStyle||'adaptive');
    if(style==='adaptive'){
      const fatigue=match.players.filter(p=>p.team===t&&!p.gk).reduce((s,p)=>s+(p.stamina??100),0)/(match.m.n-1);
      const behind=match.score[t]<match.score[1-t];
      style=fatigue<45?'compact':behind?'press':match.score[t]>match.score[1-t]?'counter':match.turn%9<3?'press':match.turn%9<6?'counter':'compact';
    }
    return style;
  };
  T.teamTempo=function(match,t){
    if(t===match.userTeam)return match.tactics?.tempo||'balanced';
    if(match.duel)return match.oppTactics?.tempo||'balanced';
    const style=T.activeStyle(match,t);
    const tired=match.players.filter(p=>p.team===t).some(p=>(p.stamina??100)<35);
    return tired?'patient':style==='press'?'burst':'balanced';
  };
  T.initialize=function(match){
    match.tactics={tempo:'balanced',defense:'balanced'};
    match.players.forEach(p=>p.stamina=100);
    const scenario=match.cfg.scenario||'match';
    if(scenario==='comeback'){match.score=[0,1];match.maxTurns=16;}
    if(scenario==='siege'||scenario==='breakthrough'){
      match.restart=null;
      const shift=scenario==='siege'?0.15:0.72;
      for(const p of match.players){
        if(p.gk){p.x=p.team===0?match.m.L*.025:match.m.L*.975;continue;}
        const own=p.team===0;
        p.x=match.m.L*M.clamp(shift+(own?-0.13:0.09)+(p.slot.dA||0)*0.12,.05,.95);
      }
      const c=match.players.findIndex(p=>p.team===0&&!p.gk);
      match.ball={owner:c,x:match.players[c].x,y:match.players[c].y};
    }
  };
  T.decorateWorld=function(match,W){
    W.stamina=Float64Array.from(match.players.map(p=>p.stamina??100));
    W.tempo=[T.teamTempo(match,0),T.teamTempo(match,1)];
    W.styles=[T.activeStyle(match,0),T.activeStyle(match,1)];
    return W;
  };
  T.afterTurn=function(match,W,S){
    for(let i=0;i<W.n;i++){
      const p=match.players[i],distance=Math.hypot(S.ex[i]-S.sx[i],S.ey[i]-S.sy[i]);
      const effort=distance/W.m.moveR,tempo=T.tempo[W.tempo?.[p.team]||'balanced'];
      const cost=effort*4.2*tempo.cost+(W.slide[i]?4:0);
      const recovery=effort<.2?5:effort<.55?2.5:1;
      p.stamina=M.clamp((p.stamina??100)+recovery-cost,15,100);
    }
  };
  T.position=function(W,i,x,y,attacking){
    if(W.gk[i])return [x,y];
    const t=W.team[i],style=W.styles?.[t]||'balanced',dir=t===0?1:-1;
    if(!attacking){
      if(style==='compact'||style==='counter'){x-=dir*W.L*.055;y=W.Wd/2+(y-W.Wd/2)*.82;}
      else if(style==='press')x+=dir*W.L*.045;
    }else if(style==='counter'&&(W.line[i]==='ATT'||W.line[i]==='MID'))x+=dir*W.L*.04;
    return [M.clamp(x,.3,W.L-.3),M.clamp(y,.3,W.Wd-.3)];
  };
  T.defensiveOrders=function(match,style){
    const W=F.Model.makeWorld(match),c=match.ball.owner,t=match.userTeam;
    const px=Float64Array.from(match.players.map(p=>p.x)),py=Float64Array.from(match.players.map(p=>p.y));
    const bx=c>=0?px[c]:match.ball.x,by=c>=0?py[c]:match.ball.y;
    const sx=new Float64Array(W.n),sy=new Float64Array(W.n),orders={};
    F.Model.strategic(W,px,py,t,bx,by,false,sx,sy);
    const own=match.players.map((p,i)=>i).filter(i=>W.team[i]===t&&!W.gk[i]&&i!==c).sort((a,b)=>Math.hypot(px[a]-bx,py[a]-by)-Math.hypot(px[b]-bx,py[b]-by));
    const threats=match.players.map((p,i)=>i).filter(i=>W.team[i]!==t&&!W.gk[i]&&i!==c).sort((a,b)=>F.Model.fx(W,t,px[a])-F.Model.fx(W,t,px[b]));
    const goal=t===0?0:W.L;
    own.forEach((i,k)=>{
      let x=sx[i],y=sy[i];
      if(k===0||(style==='press'&&k===1)){
        const d=Math.hypot(goal-bx,W.Wd/2-by)||1,stand=style==='press'?0:W.m.tackleR*1.1;
        x=bx+(goal-bx)/d*stand;y=by+(W.Wd/2-by)/d*stand;
      }else if(threats.length){
        const j=threats[(k-1)%threats.length];
        x=px[j]+(goal-px[j])*0.06;y=py[j]+(W.Wd/2-py[j])*.08;
      }
      const p=F.AI.clampTo(W,i,px,py,x,y,F.AI.radius(W,i));orders[i]={tx:p[0],ty:p[1]};
    });
    const gi=W.gkIdx[t];
    if(gi>=0&&gi!==c){const p=F.AI.clampTo(W,gi,px,py,sx[gi],sy[gi],F.AI.radius(W,gi));orders[gi]={tx:p[0],ty:p[1]};}
    return orders;
  };
})(typeof window!=='undefined'?window:globalThis);
