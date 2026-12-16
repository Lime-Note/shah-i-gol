/* MatchLab · Presentation only. Match state stays in the engine. */
(function (FC) {
  'use strict';
  const $ = id => document.getElementById(id);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const view = FC.Presentation = {};
  // Блок слева в главном меню — витрина гениальных ходов игроков (js/social.js).
  view.guide = function () {
    const box = $('mlGuide');
    $('mlLearn').onclick = () => box.scrollIntoView({block:'nearest'});
    if (FC.Social && FC.Social.showcase) FC.Social.showcase(box);
  };

  const expanded = new Set([0]);
  view.setup = function (root) {
    const sections = [...root.querySelectorAll('.setup-sec')];
    const intro = sections[0]?.querySelector('p');
    const groups = [
      ['Кем играть', ['control','train','mode']],
      ['Соперник и сценарий', ['level','scenario','oppStyle']],
      ['Команда и правила', ['formation','idle','rules','stage','length']]
    ];
    groups.forEach(([title,keys],i) => {
      const list = keys.map(k=>sections.find(s=>s.querySelector('[data-g="'+k+'"]'))).filter(Boolean);
      const group = document.createElement('details'), head = document.createElement('summary');
      group.className = 'ml-group';
      group.open = expanded.has(i);
      group.ontoggle = () => { if(group.isConnected) group.open ? expanded.add(i) : expanded.delete(i); };
      const label = document.createElement('small');
      label.textContent = list.map(s=>s.querySelector('.sel .t')?.textContent.trim()).filter(Boolean).join('  ·  ');
      head.append(title,label); group.append(head,...list); root.append(group);
    });
    if(intro) {
      const more = document.createElement('details');
      more.innerHTML = '<summary>Как рассчитывается результат хода?</summary>';
      more.append(intro); root.append(more);
    }
    root.querySelectorAll('.opt').forEach(b=>b.setAttribute('aria-pressed',String(b.classList.contains('sel'))));
  };

  view.actions = function (ui,i,only,select) {
    const m=ui.match, p=ui.plan, b=p?.ball, c=m.ball.owner, root=$('actions');
    if(ui.state!=='play' || ui.viewPrev || !p) return;
    const owner=m.players[c], player=m.players[i];
    const mine=owner?.team===m.userTeam;
    const n=j=>'№'+m.players[j]?.num;
    const name=b?.kind==='pass' ? FC.PASS_TYPES[b.type].name+' → '+n(b.to)
      : b?.kind==='shot' ? FC.SHOT_TYPES[b.type].name
      : b?.kind==='dribble' ? FC.DRIBBLE_TYPES[b.dtype].name
      : p.air ? 'Второй этаж' : p.dive ? 'Прыжок' : p.slide ? 'Подкат' : p.stay ? 'На месте' : p.move ? 'Забег' : '';
    let hint = !player ? 'Выберите своего игрока.'
      : p.mode==='recv' && p.recvPick ? (FC.RECV_TYPES[p.recvPick].pick==='mate'?'Укажите партнёра или точку на поле.':FC.RECV_TYPES[p.recvPick].desc)
      : p.mode==='aimShot' ? 'Укажите точку в воротах. Потяните от игрока для ведения перед ударом.'
      : p.mode==='pickPassPoint' ? 'Укажите точку, куда должен прийти мяч.'
      : b?.kind==='pass' && b.type==='ground' ? 'Потяните кружок на линии паса, чтобы закрутить мяч.'
      : p.air ? 'Накройте голубым кругом точку приёма навеса.'
      : (p.dive||p.slide)&&!p.move ? 'Потяните от игрока в сторону '+(p.dive?'прыжка.':'подката.')
      : name ? 'Проверьте стрелки и нажмите «Сделать ход».'
      : c===i && only ? 'Сначала нажмите на партнёра и выберите пас.'
      : c===i ? 'Нажмите на партнёра для паса или потяните от игрока для ведения.'
      : !owner ? 'Потяните от игрока к свободному мячу.'
      : mine ? 'Потяните от игрока в свободную зону.'
      : 'Нажмите на соперника для опеки или прессинга.';
    const tip=document.createElement('div');
    tip.className='ml-tip'; tip.setAttribute('role','status');
    const title=document.createElement('strong');
    title.textContent=(player?n(i)+' · '+FC.ROLES[player.role].name:'Команда')+(name?' · '+name:'');
    tip.append(title,hint);
    if(mine && c!==i && m.control==='team') {
      const back=document.createElement('button');
      back.textContent='К мячу · '+n(c); back.onclick=()=>select(c); tip.append(back);
    }
    root.prepend(tip);
    const chips=root.querySelector('.pchips');
    if(chips) tip.after(chips);
    for(const b of root.querySelectorAll('[data-dt],[data-st],[data-rv],[data-rvj],.pchip')) {
      b.setAttribute('aria-pressed',String(b.matches('.sel,.on')));
    }
  };

  // All lengths below are in player radii. The same renderer runs in the settings preview.
  const themes = {
    flame: ['Мираж', '#ff177e', '#ff78e6', '#fff2ff'],
    arc: ['Разряд', '#216aff', '#48eeff', '#edffff'],
    brush: ['Тушь', '#261834', '#ffab35', '#fff6c4'],
    clean: ['Без следа']
  };
  const tau = 2*Math.PI;
  const smooth = t => { t=Math.min(1,Math.max(0,t)); return t*t*(3-2*t); };
  function plume(g, style, time, length, width, phase) {
    const [,edge,mid,hot] = themes[style];
    const count=48, wave=time*13+phase;
    // Tapered ribbons move away from the turn. No frame-dependent random particles.
    const curve = u => style==='arc' ? .46*Math.sin(Math.floor(u*8)*11+wave)*u
      : style==='brush' ? .38*u*u*Math.cos(phase) :
      Math.min(1,length/2)*u*(.25*Math.sin(8*u-wave)+.08*Math.sin(16*u-wave*1.25));
    function layer(color, size) {
      g.beginPath();
      for(const sign of [1,-1]) for(let j=0;j<=count;j++) {
        const u=(sign===1?j:count-j)/count;
        const w=width*size*(1-u)*(.87+.22*Math.cos(15*u-wave));
        g.lineTo(-length*u,curve(u)+sign*w);
      }
      g.closePath();
      const fade=g.createLinearGradient(0,0,-length,0);
      fade.addColorStop(0,color);
      fade.addColorStop(.38,color);
      fade.addColorStop(1,color+'00');
      g.fillStyle=fade;g.fill();
    }
    layer(edge,1.22); layer(mid,1); layer(hot,.32);
  }
  function echo(g,style,t,num,tempo,angle) {
    const [,edge,mid,hot]=themes[style];
    const fade=(.7+.3*smooth(t/.12))*(.8+.2*smooth((1-t)/.1));
    g.save(); g.globalAlpha=fade*.88;
    g.save(); g.rotate(angle);
    for(let i=-1;i<=1;i++) {
      g.save(); g.translate(0,i*.43);
      g.rotate(-i*.04);
      plume(g,style,t*tempo,(i===0?4.45:3.5)*smooth(t/.48),style==='arc' ? .25 : .48,i*2.7);
      g.restore();
    }
    g.restore();

    g.shadowColor=edge; g.shadowBlur=10;
    g.beginPath(); g.arc(0,0,.98,0,tau);
    g.fillStyle=mid; g.fill(); g.strokeStyle=edge; g.lineWidth=.11; g.stroke();
    g.shadowBlur=0; g.strokeStyle=hot; g.lineWidth=.075;
    g.beginPath(); g.arc(0,0,.87,-2.1,1.3); g.stroke();
    g.fillStyle=hot; g.font='bold 100px sans-serif'; g.textAlign='center'; g.textBaseline='middle';
    g.scale(.01,.01); g.fillText(String(num),0,4); g.restore();
  }

  function dribble(R,player,c,kind,style,t,x,y,dx,dy,pos,attached) {
    const len=Math.hypot(dx,dy);
    if(!len || t<=0 || t>=1) return;
    const g=R.ctx,r=R.pr,unit=r/R.s;
    const key=(c+1)*137+(+player.num||0)*31+(player.team||0)*13;
    const foot=(key%7<3?-1:1), rhythm=1.65+(key%17)*.082, reach=.75+(key%11)*.047;
    const pulse=Math.sin(Math.PI*t), beat=t*tau*rhythm+.38*Math.sin(t*tau);
    const double=kind==='longFeint', spin=kind==='roulette', lob=kind==='rainbow';
    const fake=double||spin||kind==='feint'||kind==='elastico';
    const phase=t*tau*(double?2:1), sway=Math.sin(phase);
    let forward=1.18+reach*.34*Math.sin(beat), side=.62*reach*Math.sin(beat*.5);
    if(kind==='knock') forward=1+Math.min(len/unit*.55,3.8)*Math.sin(Math.PI*Math.pow(t,.69));
    if(kind==='feint') side=1.63*reach*Math.sin(phase+.42);
    if(double) side=1.62*reach*sway;
    if(kind==='elastico') side=1.84*reach*Math.tanh(3.2*Math.sin(phase+.25));
    if(spin) { forward=1.48*Math.cos(phase); side=1.48*Math.sin(phase); }
    if(lob) { forward=-1.42*Math.cos(t*Math.PI); side=.3*reach; }
    const envelope=smooth(t/.18)*smooth((1-t)/.22);
    forward*=envelope; side*=foot*envelope;
    if(attached) {
      pos.x+=unit*(dx*forward-dy*side)/len;
      pos.y+=unit*(dy*forward+dx*side)/len;
      if(lob) pos.lift=unit*3.8*pulse;
    }
    if(style==='clean') return;
    const [,edge,mid,hot]=themes[style];
    g.save(); g.translate(R.X(x),R.Y(y)); g.rotate(Math.atan2(dy,dx)); g.scale(r,r);

    g.globalAlpha=.9*envelope; g.lineCap='round';
    if(spin || lob) {
      g.save(); g.scale(lob?1.9:1.55,lob ? .63:1.55);
      const angle=foot*phase;
      for(const [w,color] of [[.22,edge],[.14,mid],[.045,hot]]) {
        g.strokeStyle=color; g.lineWidth=w; g.beginPath();
        g.arc(0,0,1,angle-foot*3.9,angle,foot<0);g.stroke();
      }
      g.restore();
    } else {
      for(const sign of [-1,1]) {
        g.save();g.translate(-.32,sign*.91);
        g.rotate(sign*(.12+.05*Math.sin(beat)));
        plume(g,style,t,kind==='knock'?3.2:fake?1.9:1.05,.11,sign);
        g.restore();
      }
    }
    g.restore();
  }

  // Styles change the material. The shape identifies the technique in every palette.
  const kicks = {
    pass: {
      ground:'line', through:'arrows', driven:'rails', lofted:'feather', long:'comet',
      chip:'pearls', feint:'split', backheel:'hook',
      first:'flash', firstLoft:'wings', dummy:'gaps'
    },
    shot: Object.fromEntries(Object.keys(FC.SHOT_TYPES).map(type=>[type,type]))
  };

  function flight(R,style,kind,type,u,start,end,pos,loft,high) {
    const shape=kicks[kind]?.[type];
    if(!shape || u<=0 || u>=1) return;
    const g=R.ctx,r=R.pr, dx=end.x-start.x,dy=end.y-start.y;
    const dist=Math.hypot(dx,dy), pixels=dist*R.s;
    if(pixels<1) return;
    const arc=FC.flightHeight(dist,high,start.y,end.y);
    const height=loft ? arc : 0;
    const curve=({trivela:-1.58,placed:.48,sidefoot:1.04,hook:-.62})[shape]||0;
    const offset=Math.sign(curve)*Math.min(pixels*.1,Math.abs(curve)*r);
    const path=v=>{
      const bow=4*v*(1-v);
      return [R.X(start.x+dx*v+(end.bowX||0)*bow)-dy/dist*offset*bow,
              R.Y(start.y+dy*v+(end.bowY||0)*bow)+dx/dist*offset*bow-height*R.s*bow];
    };
    const [X,Y]=path(u);
    pos.x=start.x+dx*u+(end.bowX||0)*4*u*(1-u)-dy/dist*offset*4*u*(1-u)/R.s;
    pos.y=start.y+dy*u+(end.bowY||0)*4*u*(1-u)+dx/dist*offset*4*u*(1-u)/R.s;
    pos.lift=height*4*u*(1-u);
    if(style==='clean') return;
    const [,edge,mid,hot]=themes[style];
    // Each strand is sampled along the actual curve, including its changing normal.
    const shot=kind==='shot', heavy=shape==='power', twist=shape==='trivela';
    const length=({line:3.2,comet:7,hook:4,rails:6,through:5,power:8.4,toe:3.6,
      trivela:7.5,placed:6,sidefoot:5,feintShot:6.5,chip:5.8})[shape]||5;
    const span=Math.min(u,length*r/pixels),phase=tau*u;
    const prev=path(u-span*.06),angle=Math.atan2(Y-prev[1],X-prev[0]);
    const energy=heavy?1.5:shot?1.12:.84;
    const alpha=smooth(u*20)*smooth((1-u)*16);
    g.save();g.lineJoin='round';g.lineCap='round';
    g.globalAlpha=alpha;
    const samples=[];
    for(let i=0;i<=32;i++) {
      const f=i/32,v=u-f*span,[x,y]=path(v),[nx,ny]=path(v+.002);
      const a=Math.atan2(ny-y,nx-x);
      const wave=style==='arc' ? .19*Math.sin(Math.floor(i/2)*15+phase*3) :
        style==='flame' ? .12*Math.sin(f*13-phase*2)+.04*Math.sin(f*24-phase) :
        .045*Math.sin(f*6+phase);
      samples.push({f,x,y,s:Math.sin(a),c:Math.cos(a),j:wave*f});
    }
    function strand(width,shift,color,opacity=1,noise=0,from=0,to=32) {
      g.globalAlpha=alpha*opacity;
      g.beginPath();
      for(const sign of [-1,1]) for(let k=from;k<=to;k++) {
        const {f,x,y,s,c,j}=samples[sign<0?k:to+from-k];
        const tail=Math.pow(1-(k-from)/(to-from),.74);
        const w=sign*width*(sign<0?tail:Math.pow((k-from)/(to-from),.74));
        const d=r*(shift(f)+j*noise+w);
        g.lineTo(x-s*d,y+c*d);
      }
      g.closePath();g.fillStyle=color;g.fill();
    }
    const zero=()=>0;
    const wide=({power:.47,toe:.16,sidefoot:.28,trivela:.26,placed:.12,chip:.21,rails:.18})[shape]||.16;
    if(shape!=='gaps') {
      g.shadowColor=edge;g.shadowBlur=r*.45;
      strand(wide*1.35,zero,edge,.91,1);
      g.shadowBlur=0;strand(wide,zero,mid,1,.7);
      strand(wide*.47,zero,hot,1,.35);
    } else for(let j=0;j<4;j++) strand(.14,zero,hot,.88,0,j*8,j*8+5);
    for(const sign of [-1,1]) {
      const arch=f=>sign*Math.sin(Math.PI*f);
      if(twist) {
        const spiral=f=>sign*.55*Math.sin(f*10-phase*2);
        strand(.125,spiral,mid,.98,.2);
        strand(.048,spiral,hot);
      } else if(heavy || shape==='comet') {
        strand(.19,f=>arch(f)*.54,mid,.9,1.8);
        strand(.06,f=>arch(f)*.6,hot,.9,1.6);
      } else if(shape==='rails'||shape==='placed') {
        strand(.065,f=>sign*(shape==='placed' ? .55*f:.32),hot);
      } else if(shape==='feather'||shape==='chip'||shape==='wings') {
        strand(.12,f=>arch(f)*.55,mid,.95,.6);
        strand(.05,f=>arch(f)*.61,hot);
      } else if(shape==='split'||shape==='feintShot'||shape==='toe') {
        strand(.12,f=>sign*f*(shape==='toe' ? .85:1.04),mid,.85,1);
        strand(.05,f=>sign*f*(shape==='toe' ? .85:1.04),hot,.9,.4);
      }
    }
    if(shape==='sidefoot'||shape==='hook') {
      strand(.22,f=>-.64*Math.sin(Math.PI*f),mid);
      strand(.08,f=>-.74*Math.sin(Math.PI*f),hot);
    }
    // Debris peels off the tail, using stable phases so paused replays do not flicker.
    for(let j=0;j<(shot?15:7);j++) {
      const f=(j*.618+u*1.8)%1;
      const {x,y,s,c}=samples[Math.floor(f*32)];
      const d=(j%2?1:-1)*r*energy*(.18+f*(.36+.44*Math.sin(j*51)**2));
      const size=r*(.055+.065*Math.sin(j*18)**2);
      g.globalAlpha=alpha*Math.sin(f*Math.PI)*.89;
      g.fillStyle=j%3?mid:hot;g.save();g.translate(x-s*d,y+c*d);g.rotate(angle);
      if(style==='arc')g.rotate(Math.PI/4);
      g.fillRect(-size,-size*.5,size*(style==='brush'?4:1.7),size);
      g.restore();
    }
    g.globalAlpha=alpha;
    g.save();g.translate(X,Y);g.rotate(angle);g.scale(r,r);
    function flare(x,y,size) {
      g.beginPath();
      for(let j=0;j<8;j++){
        const a=j*tau/8,h=size*(j%2 ? .28:1);
        g.lineTo(x+Math.cos(a)*h,y+Math.sin(a)*h);
      }
      g.fillStyle=hot;g.fill();
    }
    if(shape==='arrows'||shape==='flash'||shape==='pairs') {
      const count=shape==='arrows'?3:shape==='pairs'?2:1;
      for(let j=1;j<=count;j++) {
        const x=-span*pixels/r*j/(count+1);
        if(shape==='pairs') flare(x,0,.4);
        else {g.strokeStyle=hot;g.lineWidth=.11;g.beginPath();g.moveTo(x-.36,-.32);g.lineTo(x,0);g.lineTo(x-.36,.32);g.stroke();}
      }
    }
    if(shape==='pearls'||shape==='chip') {
      for(let j=1;j<=5;j++) {
        const p=samples[6*j],dx=(p.x-X)/r,dy=(p.y-Y)/r;
        flare(dx*Math.cos(angle)+dy*Math.sin(angle),dy*Math.cos(angle)-dx*Math.sin(angle),.32-j*.026);
      }
    }
    if(shot) {
      g.shadowBlur=.55*r;g.shadowColor=mid;
      g.strokeStyle=hot;g.lineWidth=.094;
      g.beginPath();g.arc(0,0,.57+.045*Math.sin(phase*3),-1.92,1.92);g.stroke();
      if(heavy||shape==='toe') {
        g.scale(.55,1);g.beginPath();g.arc(-1.35,0,heavy?1.12:.82,-1.45,1.45);g.stroke();
      }
      if(shape==='placed')flare(.46,-.36,.42);
    }
    g.restore();
    // A brief spray at the contact point, expanding only after the actual kick.
    if(u<.36) {
      const v=u/.36;
      g.translate(R.X(start.x),R.Y(start.y));g.rotate(Math.atan2(dy,dx));
      g.globalAlpha=(1-v)*.92;
      for(let j=0;j<(shot?12:6);j++) {
        const a=j*2.4,dist=r*(.85+v*energy*(1.4+Math.sin(j)**2));
        g.strokeStyle=j%2?mid:hot;g.lineWidth=r*.11;
        g.beginPath();g.moveTo(Math.cos(a)*dist,Math.sin(a)*dist);
        g.lineTo(Math.cos(a)*dist*1.38,Math.sin(a)*dist*1.38);g.stroke();
      }
    }
    g.restore();
  }


  // Follow the recorded flight only up to the first impact. A rebound is not a second kick.
  function kickSegment(R,style,a,t,pos,act,via) {
    const frames=a.ball;
    let i=1;
    while(i<frames.length && (frames[i].att!=null ||
      (frames[i].x===frames[i-1].x && frames[i].y===frames[i-1].y))) i++;
    if(i>=frames.length) return;
    let type=act.type;
    const second=t>frames[i].t;
    if(second) {
      if(!via || !frames[i+1]) return;
      type=frames[i].touch!=null ? (frames[i+1].loft?'firstLoft':'first') : via==='onetouchHigh' ? 'firstLoft' : via==='onetouch' ? (FC.PASS_TYPES[type]?.loft?'firstLoft':'first') :
        via==='dummy'?'dummy':null;
      if(!type) return;
      i++;
      while(i+1<frames.length && t>frames[i].t) {
        i++;
        type=frames[i].loft?'firstLoft':'first';
      }
    }
    const start=frames[i-1],end=frames[i];
    if(t<=start.t||t>=end.t) return;
    const extra=second && type==='firstLoft';
    flight(R,style,act.kind,type,(t-start.t)/(end.t-start.t),start,end,pos,
      end.loft||extra||(act.kind==='shot'&&type==='chip'),end.high||extra);
  }
  // A decoy follows a different forward lane. Never modify the engine coordinates.
  function decoy(R,style,p,t,start,end,pos,field) {
    if(t<=0 || t>=1 || style==='clean') return false;
    const dx=end.x-start.x,dy=end.y-start.y,len=Math.hypot(dx,dy);
    if(!len) return false;
    const unit=R.pr/R.s, spread=Math.min(4*unit,Math.max(2.4*unit,len*.52));
    let best=-Infinity, target;
    for(const sign of [1,-1]) {
      const x=Math.max(0,Math.min(field.L,end.x-sign*dy/len*spread));
      const y=Math.max(0,Math.min(field.W,end.y+sign*dx/len*spread));
      const score=Math.hypot(x-end.x,y-end.y);
      if(score>best) { best=score;target={x,y}; }
    }
    const a=Math.atan2(target.y-start.y,target.x-start.x);
    const x=start.x+(target.x-start.x)*t,y=start.y+(target.y-start.y)*t;
    const g=R.ctx;
    g.save();g.translate(R.X(x),R.Y(y));g.scale(R.pr,R.pr);
    echo(g,style,t,p.num,1+(p.num%5)*.09,a);
    g.restore();
    const lead=unit*1.35*smooth(t/.12);
    pos.x=Math.max(0,Math.min(field.L,x+lead*Math.cos(a)));
    pos.y=Math.max(0,Math.min(field.W,y+lead*Math.sin(a)));
    pos.lift=0;
    return true;
  }
  const rewards=[[1250,'Пасы и удары'],[1300,'Ведение и защита'],[1350,'Двойник'],[1400,'Разряд'],[1500,'Тушь']];
  const required={flame:1250,clean:1250,arc:1400,brush:1500};
  const peak=p=>Math.max(p.elo||0,p.bestFxElo||0);
  function chosen(p) {
    return Object.hasOwn(required,p.fxStyle)&&peak(p)>=required[p.fxStyle]?p.fxStyle:'flame';
  }
  // Only the cosmetic tier and chosen material travel with a submitted order.
  view.share = function() {
    const p=FC.Profile.cur(),level=peak(p);
    if(!p.fxEnabled || p.fxPrivate || level<1250 || reduced.matches) return;
    return {style:chosen(p),tier:level>=1350?3:level>=1300?2:1};
  };
  view.readShare = function(value) {
    if(!value || !Object.hasOwn(required,value.style) || typeof value.style!=='string' ||
      ![1,2,3].includes(value.tier)) return;
    return {style:value.style,tier:value.tier};
  };
  // Оценки повторов независимы от стороны, выбранной в панели разбора.
  view.highlights = function(turn,userIdx) {
    const marks=[];
    const add=(i,cls)=>{
      if (Number.isInteger(i) && i>=0 && (cls==='great'||cls==='brilliant'))
        marks.push([i,cls==='brilliant'?2:1]);
    };
    if (turn.eval?.items) for (const it of turn.eval.items) add(it.i,it.ev?.cls);
    else add(userIdx,turn.eval?.cls);
    for (const it of turn.foe?.eval?.items || []) add(it.i,it.ev?.cls);
    return marks;
  };
  view.replayMarks = function(R, marks, t, x, y, hidden=-1) {
    if (!marks?.length || t<=.06 || t>=1) return;
    const g=R.ctx, r=R.pr, still=reduced.matches;
    const u=(t-.06)/.94, fade=still?1:smooth(u/.15)*smooth((1-u)/.2);
    for(const [i,tier] of marks){
      if(i===hidden || !Number.isFinite(x[i]) || !Number.isFinite(y[i])) continue;
      const gem=tier===2, cls=gem?'brilliant':'great';
      const X=R.X(x[i]), Y=R.Y(y[i]), color=gem?'#5fffe3':'#95cdff';
      g.save(); g.globalAlpha=fade;
      if(!still) {
        g.save(); g.translate(X,Y);
        const pulse=Math.sin(Math.PI*u), size=r*(1.17+.12*pulse);
        g.rotate((gem?1:-1)*u*2.4);
        g.strokeStyle=color; g.shadowColor=color; g.shadowBlur=r*.42;
        g.lineWidth=Math.max(1.5,r*.12); g.lineCap='round';
        const n=gem?4:2;
        for(let j=0;j<n;j++){
          g.rotate(tau/n);
          g.beginPath(); g.arc(0,0,size,.1,tau/n-.2); g.stroke();
          if(gem){
            const a=r*(1.36+.32*pulse), b=r*.18*pulse;
            g.beginPath();g.moveTo(a-b,0);g.lineTo(a,-2*b);g.lineTo(a+b,0);g.lineTo(a,2*b);
            g.closePath();g.fillStyle='#edfffa';g.fill();
          }
        }
        g.restore();
      }
      const scale=still?1:.75+.25*smooth(u/.12)+.24*Math.sin(Math.PI*Math.min(1,u/.28));
      R.badge(x[i],y[i],cls,scale);
      g.restore();
    }
  };
  function effect(ui,i) {
    const turn=ui.lastTurn, p=FC.Profile.cur();
    const remote=ui.match.duel && ui.match.players[i]?.team!==ui.match.userTeam;
    if(remote) {
      const fx=view.readShare(turn.shared);
      if(!fx || !turn.sharedPlayers?.includes(i)) return;
      return {style:fx.style,level:1200+fx.tier*50};
    }
    const cls=turn.team?(turn.localGrades || turn.eval?.items)?.find(it=>it.i===i)?.ev?.cls:
      i===ui.match.userIdx?turn.eval?.cls:null;
    if((cls==='great'||cls==='brilliant') && p.fxEnabled && peak(p)>=1250)
      return {style:chosen(p),level:peak(p)};
  }

  view.actionFx = function(ui, f) {
    if(reduced.matches) return false;
    if (['poke','pokeLine','air','wall'].includes(f.kind)) return classicOn();
    const defensive=f.kind==='dive'||f.kind==='slide';
    const i=defensive||f.kind==='header'||f.kind==='volley'?f.i:ui.lastTurn?.before?.ball?.owner;
    if(!(i>=0)) return false;
    const fx=effect(ui,i);
    if (!fx) return classicOn() && ['slide','dive','header','volley','stun','feint'].includes(f.kind);
    return fx.style!=='clean' && (fx.level>=1300||['header','volley','post','net'].includes(f.kind));
  };
  function illusion(kind) {
    return ['feint','roulette','longFeint','elastico'].includes(kind);
  }

  view.stylePicker = function() {
    const p=FC.Profile.cur(), level=peak(p);
    const row=document.createElement('div');
    row.innerHTML='<div class="form-row"><label><input id="mlClassic" type="checkbox"> Анимации обычных ходов</label></div>'+
      '<small class="note">Бег, ведение, передачи, удары и игра в защите. Видны на этом устройстве, в том числе в повторе.</small>'+
      '<div class="form-row"><label><input id="mlEnable" type="checkbox"> Эффекты на ходах ! и !!</label></div>'+
      '<div class="form-row"><label><input id="mlPrivate" type="checkbox"> Показывать только мне</label></div>'+
      '<small class="note">В дуэли соперник видит ваши эффекты, если эта галочка снята.</small>'+
      '<p class="note">Рекорд Эло · '+level+'<br>'+rewards.map(([n,name])=>(level>=n?'✓ ':'🔒 ')+n+' · '+name).join('<br>')+'</p>'+
      '<div class="form-row"><label for="mlStyle">Стиль</label><select id="mlStyle"></select></div>'+
      '<div class="form-row"><label for="mlMove">Пример</label><select id="mlMove"></select></div>'+
      '<canvas width="720" height="210" style="display:block;width:100%;border-radius:12px" aria-label="Предпросмотр приёма"></canvas>'+
      '<div class="form-row"><small class="note">Открытые эффекты остаются при снижении Эло.</small><button id="mlDemo">Повторить</button></div>';
    $('mlRewards').replaceChildren(row);
    const master=$('mlEnable'),select=$('mlStyle'),move=$('mlMove'),canvas=row.querySelector('canvas'),g=canvas.getContext('2d');
    $('mlClassic').checked=classicOn();
    $('mlClassic').disabled=reduced.matches;
    $('mlClassic').onchange=e=>{FC.Profile.settings().classicMotion=e.target.checked; FC.Profile.save();};
    $('mlPrivate').checked=!!p.fxPrivate;
    $('mlPrivate').onchange=e=>{p.fxPrivate=e.target.checked; FC.Profile.save();};
    master.disabled=level<1250;
    master.checked=!master.disabled && !!p.fxEnabled;
    for(const [id,[name]] of Object.entries(themes)) {
      const o=new Option(name,id);o.disabled=level<required[id];select.add(o);
    }
    select.value=chosen(p);
    if(level>=1350) move.add(new Option('Обманный финт','dribble:feint'));
    if(level>=1300) move.add(new Option('Ведение','dribble:carry'));
    for(const type of Object.keys(kicks.pass)) move.add(new Option(FC.PASS_TYPES[type].name,'pass:'+type));
    for(const type of Object.keys(kicks.shot)) move.add(new Option('Удар · '+FC.SHOT_TYPES[type].name,'shot:'+type));
    move.onchange=()=>preview(true);
    const R={ctx:g,X:x=>x,Y:y=>y,s:1,pr:29};
    let frame;
    function paint(t) {
      for(let i=0;i<10;i++){g.fillStyle=i%2?'#146257':'#145c51';g.fillRect(72*i,0,72,210);}
      g.strokeStyle='#ffffff48';g.lineWidth=3;g.beginPath();g.moveTo(360,0);g.lineTo(360,210);g.stroke();
      g.beginPath();g.arc(360,105,87,0,tau);g.stroke();
      const [kind,type]=move.value.split(':');
      if(kind==='pass'||kind==='shot') {
        const info=(kind==='pass'?FC.PASS_TYPES:FC.SHOT_TYPES)[type], loft=info.loft||info.chip, y=loft?158:105, p={x:8+56*t,y:y/10};
        const field={ctx:g,X:x=>10*x,Y:y=>10*y,s:10,pr:24};
        flight(field,select.value,kind,type,t,{x:8,y:p.y},{x:64,y:p.y},p,loft,info.high===true);
        FC.Renderer.prototype.player.call(R,{num:9,team:0},80,y,{});
        if(kind==='pass') FC.Renderer.prototype.player.call(R,{num:7,team:0},640,y,{});
        else {g.strokeStyle='#fff';g.lineWidth=5;g.strokeRect(638,y-45,46,90);}
        FC.Renderer.prototype.ball.call(field,p.x,p.y,p.lift);
        return;
      }
      const p={num:9,team:0},x=120+450*t,y=105-48*t,pos={x,y};
      const hidden=type==='feint' && decoy(R,select.value,p,t,{x:120,y:105},{x:570,y:57},pos,{L:720,W:210});
      if(!hidden) {
        dribble(R,p,2,type,select.value,t,x,y,450,-48,pos,true);
        FC.Renderer.prototype.player.call(R,p,x,y,{});
        if(t===1) pos.x+=30;
      }
      FC.Renderer.prototype.ball.call(R,pos.x,pos.y,0);
    }
    function preview(play) {
      cancelAnimationFrame(frame);
      select.disabled=move.disabled=!master.checked;
      canvas.style.display=master.checked?'block':'none';
      $('mlDemo').disabled=!master.checked||reduced.matches;
      if(!master.checked) return;
      if(!play||reduced.matches) return paint(.46);
      const start=performance.now();
      function tick(now) {
        if(!row.isConnected||$('screen-settings').classList.contains('hidden')) return;
        const t=Math.max(0,(now-start)/1550);
        paint(smooth(t));
        if(t<1) frame=requestAnimationFrame(tick);
      }
      frame=requestAnimationFrame(tick);
    }
    select.onchange=()=>{p.fxStyle=select.value;FC.Profile.save();preview(true);};
    master.onchange=()=>{p.fxEnabled=master.checked;FC.Profile.save();preview(master.checked);};
    $('mlDemo').onclick=()=>preview(true);
    preview(false);
  };
  // Обычные движения используют только экранные координаты текущего кадра.
  const classicOn = () => !reduced.matches && FC.Profile.settings().classicMotion !== false;
  view.classicOn = classicOn;
  // Both mitts and the ball use the same contact point and recovery curve.
  view.keeperPose = function(ui,R,f,t,x,y) {
    const i=f.i, dir=ui.match.players[i].team===0?1:-1, r=R.pr;
    const reach=smooth(1+(t-f.t)/Math.max(.01,Math.min(.29,f.t)));
    const u=Math.max(0,Math.min(1,(t-f.t)/Math.max(.01,Math.min(.46,1-f.t))));
    const stretch=reach*(1-smooth(u)), recoil=Math.sin(Math.PI*u)*(1-u);
    const dx=(f.x-x[i])*R.s, dy=(f.y-y[i])*R.s;
    const len=Math.max(.01,Math.hypot(dx,dy)), arm=Math.min(1.38,r*1.32/len);
    const ox=(dx-dx*arm)*stretch-dir*r*.25*recoil;
    const oy=(dy-dy*arm)*stretch+dy/len*r*.26*recoil;
    const hx=dir*r*.82*(1-stretch)+dx*stretch-dir*r*.52*recoil;
    const hy=-r*.35*(1-stretch)+dy*stretch+dy/len*r*.26*recoil;
    const ang=Math.atan2(hy-oy,hx-ox), parry=f.kind==='parry';
    const hands={d:Math.hypot(hx-ox,hy-oy), alpha:reach*(1-smooth((u-.68)/.32)),
      gap:.86-.32*reach+Math.max(0,5/r-.42)+(parry ? .4:-.13)*recoil, impact:1-smooth(Math.abs(t-f.t)/.115)};
    return {ball:{x:x[i]+hx/R.s,y:y[i]+hy/R.s,lift:0},
      body:{ox,oy,ang,hands,sx:1+.16*stretch-.2*recoil,sy:1-.1*stretch+.12*recoil,rot:dir*dy/len*.36*stretch}};
  };
  function classic(ui, R, a, t, x, y, pos, pl, c, act, premium, sample) {
    const g=R.ctx, r=R.pr, frames=a.ball || [];
    const pose=i=>pl[i] || (pl[i]={});
    g.save();
    g.lineCap='round';
    for(let i=0;i<x.length;i++) {
      if(pl[i]?.sx || pl[i]?.rot || (i===c && premium)) continue;
      const dx=x[i]-a.from.x[i], dy=y[i]-a.from.y[i];
      const dist=Math.hypot(dx,dy)*R.s/r;
      const left=Math.hypot(a.to.x[i]-x[i],a.to.y[i]-y[i])*R.s/r;
      const run=smooth(dist/.6)*smooth(left/.7);
      if(run<.01) continue;
      const angle=Math.atan2(dy,dx), phase=dist*2.7+i*1.73;
      const stride=Math.sin(phase), f=pose(i);
      f.ang=angle; f.sx=1+.046*run; f.sy=1-.025*run;
      f.ox=(f.ox||0)-Math.sin(angle)*r*.065*stride*run;
      f.oy=(f.oy||0)+Math.cos(angle)*r*.065*stride*run;
      f.scale=(f.scale||1)*(1+.035*Math.abs(stride)*run);
      // Поочерёдные касания газона под левую и правую ногу.
      g.save(); g.translate(R.X(x[i]),R.Y(y[i]));
      g.globalAlpha=.24*run; g.fillStyle='#132620';
      g.beginPath(); g.ellipse(0,r*.32,r*.94,r*.86,0,0,tau); g.fill();
      g.rotate(angle);
      for(const foot of [-1,1]) {
        const push=.5+.5*foot*stride;
        g.globalAlpha=run*(.12+.32*push);
        g.strokeStyle='#e2f5af'; g.lineWidth=Math.max(1,r*.105);
        g.beginPath(); g.moveTo(-r*.82,r*.49*foot);
        g.lineTo(-r*(.94+.72*push),r*.57*foot); g.stroke();
      }
      g.restore();
    }
    g.restore();
    if(premium || !frames.length) return;
    const j=frames.findIndex(k=>k.t>=t);
    if(j<1) return;
    const from=frames[j-1], to=frames[j], span=to.t-from.t;
    if(span<=0) return;
    const u=(t-from.t)/span, dx=to.x-from.x,dy=to.y-from.y;
    const len=Math.hypot(dx,dy);
    if(len<.02) return;
    const angle=Math.atan2(dy,dx), unit=r/R.s;
    const sign=dx<0?-1:1;
    pos.spin=sign*(len/unit)*u*1.65;
    if(from.att!=null && to.att===from.att) {
      const i=from.att, p=ui.match.players[i];
      if(!p) return;
      if(p.gk && ui.lastTurn.before.ball.hands) {
        pos.x+=Math.cos(angle)*unit*.8; pos.y+=Math.sin(angle)*unit*.8;
      } else if(act?.dtype!=='rainbow') {
        dribble(R,p,i,act?.dtype||'carry','clean',u,x[i],y[i],dx,dy,pos,true);
        const f=pose(i), lean=illusion(act?.dtype)? .21 : .08;
        f.rot=(f.rot||0)+lean*Math.sin(u*tau)*Math.sin(u*Math.PI);
      }
      return;
    }
    if(from.att!=null || to.att!=null) return;
    const strike=act?.kind==='shot'||a.fx?.some(f=>['volley','header'].includes(f.kind)&&Math.abs(f.t-from.t)<.03);
    const loft=!!to.loft;
    const speed=strike?1.5:act?.type==='driven'?1.25:1;
    const power=u<.28 ? Math.sin(Math.PI*u/.28) : 0;
    const kicker=from.touch ?? c;
    if(kicker>=0 && power>0 && Math.hypot(from.x-x[kicker],from.y-y[kicker])<unit*2) {
      const f=pose(kicker), recoil=r*(strike ? .34:.17)*power;
      f.ox=-Math.cos(angle)*recoil; f.oy=-Math.sin(angle)*recoil;
      f.ang=angle; f.sx=1-.11*power; f.sy=1+.08*power;
    }
    // Короткий след повторяет дугу мяча, включая навесы и передачи в касание.
    const tail=Math.min(.27,unit*3.2*speed/len,u);
    g.save();
    const fade=smooth(u/.1)*smooth((1-u)/.15);
    g.strokeStyle=strike?'#fff1c2':loft?'#dcf8ff':'#fff';
    let prev=pos;
    for(let k=1;k<=8;k++) {
      const q=sample(a,t-span*tail*k/8,x,y);
      if(!q) break;
      g.lineWidth=r*(strike ? .42 : .29)*(1-k/10);
      g.globalAlpha=fade*(1-k/9)*.74;
      g.beginPath(); g.moveTo(R.X(prev.x),R.Y(prev.y)-(prev.lift||0)*R.s);
      g.lineTo(R.X(q.x),R.Y(q.y)-(q.lift||0)*R.s); g.stroke(); prev=q;
    }
    if(power>.01) {
      g.translate(R.X(from.x),R.Y(from.y)); g.rotate(angle);
      g.globalAlpha=.72*power; g.lineWidth=r*.11;
      g.beginPath(); g.arc(0,0,r*(1+u*3*speed),-.85,.85); g.stroke();
    }
    g.restore();
    if(a.owner>=0 && j===frames.length-1 && u>.77 && Math.hypot(to.x-a.to.x[a.owner],to.y-a.to.y[a.owner])<unit*1.6) {
      const f=pose(a.owner), touch=Math.sin(Math.PI*(u-.77)/.23);
      f.scale=(f.scale||1)*(1+.105*touch);
      f.ox=(f.ox||0)+Math.cos(angle)*r*.15*touch;
      f.oy=(f.oy||0)+Math.sin(angle)*r*.15*touch;
    }
  }
  view.motion = function (ui,R,a,t,x,y,pos,pl,sample) {
    if(reduced.matches || !pos || t<=0 || t>=1) return;
    const turn=ui.lastTurn, c=turn?.before?.ball?.owner;
    const orders=turn?.team ? {...turn.foe?.orders,...turn.other,...turn.orders} : {[ui.match.userIdx]:turn?.ua};
    const action=turn?.motion || ui.anim?.act;
    const ball=action?.kind ? action : orders[c]?.ball, g=R.ctx, r=R.pr;
    const carrierFx=c>=0?effect(ui,c):null;
    if(classicOn() && pl && sample) classic(ui,R,a,t,x,y,pos,pl,c,ball,carrierFx,sample);
    for(const [key,order] of Object.entries(orders)) {
      if(!order?.slide && !order?.dive) continue;
      const fx=effect(ui,+key);
      if(!fx || fx.level<1300 || fx.style==='clean') continue;
      const style=fx.style;
      const i=+key, dx=R.X(x[i])-R.X(a.from.x[i]), dy=R.Y(y[i])-R.Y(a.from.y[i]);
      if(Math.hypot(dx,dy)<1) continue;
      g.save(); g.translate(R.X(x[i]),R.Y(y[i])); g.rotate(Math.atan2(dy,dx));
      g.globalAlpha=Math.sin(Math.PI*t); g.lineCap='round';
      g.strokeStyle=themes[style][2]; g.lineWidth=r*.32;
      for(const sign of [-1,1]) {
        g.beginPath(); g.moveTo(-r*.45,sign*r*.56);
        g.lineTo(order.dive?r*1.6:-r*2.2,sign*r*(order.dive ? .85 : .44)); g.stroke();
      }
      g.restore();
    }
    if(!(c>=0) || !ball) return;
    const fx=carrierFx;
    if(!fx) return;
    const {style,level}=fx;
    const pass=ball.kind==='pass';
    if(pass||ball.kind==='shot') kickSegment(R,style,a,t,pos,ball,ball.via);
    if(level<1300 || (ball.kind!=='dribble' && !(pass && ball.type==='feint') && ball.type!=='feintShot')) return;
    const end=a.ball[1]?.t, kind=ball.kind==='dribble'?ball.dtype:'feint';
    if(!end || t>=end || a.ball[0]?.att!==c || a.ball[1].att!==c) return;
    const p=ui.match.players[c], start={x:a.from.x[c],y:a.from.y[c]},finish=a.ball[1];
    if(level>=1350 && illusion(kind) && decoy(R,style,p,t/end,start,finish,pos,ui.match.m)) return c;
    dribble(R,p,c,kind,style,t/end,x[c],y[c],finish.x-start.x,finish.y-start.y,pos,true);
  };
})(window.FC);
