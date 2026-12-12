(function(G){
  'use strict';
  const F=G.FC,M=F.M,T=F.Tactics={};
  T.styles={adaptive:'Адаптивный',press:'Высокий прессинг',counter:'Контратаки',compact:'Низкий блок'};
  T.scenarios={match:'Полный матч',comeback:'Камбэк: 0:1, 16 ходов',siege:'Выход из-под прессинга',breakthrough:'Вскрыть низкий блок'};
  T.tempo={patient:{name:'Экономно',speed:0.9,cost:0.7},balanced:{name:'Баланс',speed:1,cost:1},burst:{name:'Рывок',speed:1.13,cost:1.8}};
  T.zones=[
    ['угол',.025,.025],['g',.025,.115],['h',.025,.16],['bench',.035,.24],['e',.105,.16],['a',.19,.16],['e',.19,.075],['fc',.25,.16],['inside',.225,.215],
    ['ближа',.12,.28],['аски',.065,.335],['правый булит',.10,.365],['право',.145,.38],['1st edge',.19,.38],['edge',.19,.50],['z/центр',.29,.50],
    ['левый булит',.105,.63],['лево',.15,.63],['2nd edge',.19,.62],['далька',.12,.735],['месси',.055,.5],['cb',.56,.16]
  ];
  T.major=new Set(['угол','bench','inside','ближа','edge','z/центр','далька','cb']);
  T.zonePoint=(m,z,team=0)=>({x:(team===0?1-z[1]:z[1])*m.L,y:(team===0?1-z[2]:z[2])*m.W});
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
