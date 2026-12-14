/* MatchLab · Presentation only. Match state stays in the engine. */
(function (FC) {
  'use strict';
  const $ = id => document.getElementById(id);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const view = FC.Presentation = {};
  const lessons = [
    ['Пас', 'Выберите игрока с мячом, затем партнёра и тип передачи. Нажмите «Сделать ход».', 'M52 112 L237 48', 'M237 48h0', 'M52 112h0'],
    ['Забег', 'В режиме тренера потяните от партнёра в свободную зону. Пас в ноги пойдёт туда, где он окажется.', 'M52 112 L242 112', 'M237 48L242 112', 'M52 112h0'],
    ['Ведение', 'Выберите вид дриблинга и потяните от владельца мяча в пределах круга. Для удара откройте «Удар».', 'M52 112 L134 89', 'M237 48h0', 'M52 112 L134 89'],
    ['Защита', 'Выберите защитника и нажмите на соперника с мячом. «Сдерживать» помогает закрыть путь к воротам.', 'M158 56h0', 'M237 48h0', 'M52 112 L110 63']
  ];
  view.guide = function () {
    const box = $('mlGuide');
    let index = 0, paused = false;
    function show(i) {
      index = i;
      const [, copy, ball, mate, actor] = lessons[i];
      $('mlCopy').textContent = copy;
      box.querySelectorAll('[data-lesson]').forEach((b,k) => b.setAttribute('aria-pressed', String(i === k)));
      const still = path => paused || reduced.matches || path.endsWith('h0');
      const move = path => still(path) ? '' :
        '<animateMotion dur="3.6s" repeatCount="indefinite" calcMode="linear" keyTimes="0;0.2;0.73;1" keyPoints="0;0;1;1" path="'+path+'"/>';
      const chip = (path, number, x, y) => '<g '+(still(path) ? 'transform="translate('+x+' '+y+')"':'')+'>'+move(path)+'<circle r="13" fill="#fff"/><text y="4" text-anchor="middle" fill="#092b2b" font-size="12" font-weight="800">'+number+'</text></g>';
      $('mlMoves').innerHTML = '<path d="'+(i===3?actor:ball)+'" stroke="#dcff77" stroke-dasharray="5 4" stroke-width="2"/>'+
        (i===1?'<path d="'+mate+'" stroke="white" stroke-dasharray="3 4" stroke-width="2"/>':'')+
        chip(actor,7,52,112)+chip(mate,9,237,48)+
        '<g '+(still(ball) ? 'transform="translate('+(i===3?'158 56':'52 112')+')"':'')+'>'+move(ball)+'<circle cx="12" cy="8" r="6" fill="#dcff77" stroke="#0a2226" stroke-width="2"/></g>';
      $('mlPause').hidden = reduced.matches;
      $('mlPause').textContent = paused ? 'Воспроизвести' : 'Пауза';
    }
    $('mlLearn').onclick = () => { box.scrollIntoView({block:'nearest'}); box.querySelector('[aria-pressed=true]').focus({preventScroll:true}); };
    lessons.forEach(([name],i) => {
      const b = document.createElement('button');
      b.dataset.lesson = i; b.textContent = name; b.onclick = () => show(i);
      $('mlLessons').append(b);
    });
    $('mlPause').onclick = () => { paused = !paused; show(index); };
    reduced.addEventListener('change', () => show(index));
    show(0);
  };

  const expanded = new Set([0]);
  view.setup = function (root) {
    const sections = [...root.querySelectorAll('.setup-sec')];
    const intro = sections[0]?.querySelector('p');
    const groups = [
      ['Кем играть', ['control','mode']],
      ['Соперник и сценарий', ['level','scenario','oppStyle']],
      ['Команда и правила', ['formation','idle','rules','length']]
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
      : p.dive ? 'Прыжок' : p.slide ? 'Подкат' : p.stay ? 'На месте' : p.move ? 'Забег' : '';
    let hint = !player ? 'Выберите своего игрока.'
      : p.mode==='recv' && p.recvPick ? (FC.RECV_TYPES[p.recvPick].pick==='mate'?'Укажите партнёра для передачи.':FC.RECV_TYPES[p.recvPick].desc)
      : p.mode==='aimShot' ? 'Укажите точку в воротах. Потяните от игрока для ведения перед ударом.'
      : p.mode==='pickPassPoint' ? 'Укажите точку, куда должен прийти мяч.'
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
    const count=24, wave=time*13+phase;
    // Tapered ribbons move away from the turn. No frame-dependent random particles.
    const curve = u => style==='arc' ? .46*Math.sin(Math.floor(u*8)*11+wave)*u
      : style==='brush' ? .38*u*u*Math.cos(phase) :
      Math.min(1,length/2)*u*(.39*Math.sin(10*u-wave)+.18*Math.sin(19*u-wave*1.25));
    function layer(color, size) {
      g.beginPath();
      for(const sign of [1,-1]) for(let j=0;j<=count;j++) {
        const u=(sign===1?j:count-j)/count;
        const w=width*size*(1-u)*(.87+.22*Math.cos(15*u-wave));
        g.lineTo(-length*u,curve(u)+sign*w);
      }
      g.closePath(); g.fillStyle=color; g.fill();
    }
    layer(edge,1.22); layer(mid,1); layer(hot,.32);
  }
  function echo(g,style,t,side,num,tempo) {
    const [,edge,mid,hot]=themes[style];
    const fade=smooth(t/.26)*smooth((1-t)/.55);
    g.save(); g.globalAlpha=fade*.88;
    g.translate(-2.2*t,side*(.4+1.85*smooth(t/.67)));
    g.save(); g.rotate(-side*.095);
    for(let i=-1;i<=1;i++) {
      g.save(); g.translate(0,i*.55);
      g.rotate(i*.17);
      plume(g,style,t*tempo,(i===0?4.45:3.5)*smooth(t/.48),style==='arc' ? .25 : .48,i*2.7);
      g.restore();
    }
    for(let j=0;j<12;j++) {
      const u=(t*1.35+j*.618)%1;
      g.save();g.translate(-.38-u*4.6,Math.sin(j*13.4)*(1+u*.55));
      g.rotate(.35*Math.cos(j+t*8)); g.globalAlpha*=Math.sin(Math.PI*u);
      plume(g,style,t,.42+.76*u,.13+.06*(1-u),j);
      g.restore();
    }
    g.restore();
    // Hollow, fading copy of the marker, kept behind all actual players.
    g.globalAlpha*=smooth((.9-t)/.48);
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
    if(fake) {
      const second=double && t>.5;
      echo(g,style,double?(t*2)%1:t,second?-foot:foot,player.num,rhythm/2);
    }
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
      chip:'pearls', feint:'split', onetwo:'pairs', backheel:'hook',
      first:'flash', firstLoft:'wings', dummy:'gaps'
    },
    shot: {
      power:'blast', placed:'sight', sidefoot:'crescent', toe:'spike',
      trivela:'helix', chip:'canopy', feintShot:'fork'
    }
  };
  function technique(kind,type) {
    return kind==='shot' ? FC.SHOT_TYPES[type] : FC.PASS_TYPES[type];
  }
  function flight(R,style,kind,type,u,start,end,pos,loft,high) {
    const shape=kicks[kind]?.[type];
    if(!shape || u<=0 || u>=1) return;
    const g=R.ctx,r=R.pr, dx=end.x-start.x,dy=end.y-start.y;
    const dist=Math.hypot(dx,dy), pixels=dist*R.s;
    if(pixels<1) return;
    const arc=high ? Math.max(3.5,Math.min(9,dist*.35)) : Math.min(7,dist*.18);
    const height=loft ? arc : 0;
    const bend=({helix:-1.55, crescent:.78, sight:.32, hook:-.65})[shape]||0;
    const offset=Math.min(pixels*.11,r*Math.abs(bend))*Math.sign(bend);
    const path=v=>{
      const bow=4*v*(1-v);
      return [R.X(start.x+dx*v)-dy/dist*offset*bow,
              R.Y(start.y+dy*v)+dx/dist*offset*bow-height*R.s*bow];
    };
    const [X,Y]=path(u);
    pos.x=start.x+dx*u-dy/dist*offset*4*u*(1-u)/R.s;
    pos.y=start.y+dy*u+dx/dist*offset*4*u*(1-u)/R.s;
    pos.lift=height*4*u*(1-u);
    if(style==='clean') return;
    const [,edge,mid,hot]=themes[style];
    const length=({line:3,spike:2.7,blast:6.7,comet:7,helix:6,hook:3.7})[shape]||4.8;
    const span=Math.min(u,length*r/pixels);
    const prev=path(u-span*.06),angle=Math.atan2(Y-prev[1],X-prev[0]);
    const phase=tau*u;
    g.save();g.lineCap='round';g.lineJoin='round';
    g.globalAlpha=.96*smooth((1-u)*12);
    function ribbon(width,shift,color,rough=false) {
      g.beginPath();
      for(let i=0;i<=24;i++) {
        const f=i/24,[x,y]=path(u-f*span);
        const noise=style==='arc' ? .13*Math.sin(i*17+phase*3) :
          style==='flame' ? .07*Math.sin(f*13-phase*2) : 0;
        const d=r*(shift(f)+(rough?noise*f:0));
        g.lineTo(x-Math.sin(angle)*d,y+Math.cos(angle)*d);
      }
      g.strokeStyle=color;g.lineWidth=Math.max(1,width*r);g.stroke();
    }
    const zero=()=>0;
    const width=shape==='blast' ? .61:kind==='shot' ? .28:.19;
    if(shape==='gaps') g.setLineDash([.34*r,.35*r]);
    ribbon(width+.12,zero,edge,true);
    ribbon(width,zero,mid,true);ribbon(width*.44,zero,hot);
    g.setLineDash([]);
    for(const sign of [-1,1]) {
      if(shape==='rails') ribbon(.105,()=>sign*.32,hot);
      if(shape==='feather'||shape==='crescent')
        ribbon(.13,f=>sign*Math.sin(Math.PI*f)*.42,shape==='crescent'?hot:mid,true);
      if(shape==='crescent') break;
      if(shape==='split'||shape==='fork'||shape==='helix')
        ribbon(.15,f=>sign*(shape==='helix' ? .48*Math.sin(f*10-phase*2):f*f*(shape==='fork'?1.15:.66)),sign===1?mid:hot,true);
    }
    if(shape==='pearls') {
      for(let j=1;j<=5;j++) {
        const [x,y]=path(u-span*j/5);
        g.beginPath();g.arc(x,y,r*(.31-.032*j),0,tau);
        g.lineWidth=.09*r;g.strokeStyle=hot;g.stroke();
      }
    }
    if(shape==='comet') {
      for(const sign of [-1,1]) ribbon(.11,f=>sign*.48*Math.sin(f*3),hot,true);
    }
    g.translate(X,Y);g.rotate(angle);g.scale(r,r);
    const size=span*pixels/r;
    function stroke(points,w=.1,color=hot) {
      g.beginPath();for(const [x,y] of points)g.lineTo(x,y);
      g.strokeStyle=color;g.lineWidth=w;g.stroke();
    }
    function ring(x,y,radius,from=0,to=tau,color=hot) {
      g.beginPath();g.arc(x,y,radius,from,to);g.strokeStyle=color;g.lineWidth=.09;g.stroke();
    }
    function chevron(x,h) {
      stroke([[x-h,-h],[x,0],[x-h,h]],.23,edge);
      stroke([[x-h,-h],[x,0],[x-h,h]]);
    }
    switch(shape) {
      case 'arrows': for(let j=1;j<=3;j++) chevron(-size*j*.24,.34);break;
      case 'pairs': for(const k of [.29,.73]) {ring(-size*k,0,.24);ring(-size*k,0,.35,0,tau,mid);}break;
      case 'hook': ring(-size*.8,.46,.46,1.5,4.72);chevron(-size*.72,.29);break;
      case 'canopy': ring(0,0,.88,-1.27,1.27);ring(0,0,1.13,-1,1,mid);break;
      case 'sight':
        ring(0,0,.81);
        for(let j=0;j<4;j++){stroke([[.65,0],[1.08,0]]);g.rotate(Math.PI/2);}break;
      case 'blast': case 'spike':
        plume(g,style,u,size,shape==='blast' ? .59:.23,0);
        if(shape==='blast') ring(-.58,0,.92,-1.46,1.46);
        for(const s of [-1,1]) stroke([[-.17,s*.36],[-size*.8,s*.72]],.11);
        break;
      case 'wings': case 'flash': case 'feather': case 'fork':
        for(const s of [-1,1]) for(let j=0;j<(shape==='feather'?4:2);j++) {
          const x=-.55-j*.56;
          stroke([[x,0],[x-.58,s*(shape==='wings' ? .86:.5)]],.13,j%2?mid:hot);
        }
        break;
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
      type=via==='onetouch' ? (FC.PASS_TYPES[type]?.loft?'firstLoft':'first') :
        via==='dummy'?'dummy':null;
      if(!type) return;
      i++;
    }
    const start=frames[i-1],end=frames[i];
    if(t<=start.t||t>=end.t) return;
    const extra=second && type==='firstLoft';
    flight(R,style,act.kind,type,(t-start.t)/(end.t-start.t),start,end,pos,
      end.loft||extra||(act.kind==='shot'&&type==='chip'),end.high||extra);
  }
  view.kickLabel = function(ui,R) {
    const act=ui.lastTurn?.motion || ui.anim?.act;
    if(!kicks[act?.kind]?.[act.type]) return;
    const label=(act.kind==='shot'?'Удар · ':'')+technique(act.kind,act.type).name;
    const via=act.via==='onetouch' ? (FC.PASS_TYPES[act.type]?.loft?' ↗ 1 касание верхом':' → 1 касание') :
      act.via==='dummy'?' → пропуск':'';
    const g=R.ctx,style=FC.Profile.settings().dribbleStyle;
    g.save();g.font='600 13px "Segoe UI", sans-serif';g.textAlign='center';g.textBaseline='middle';
    const text=label+via,w=Math.min(R.cw-12,g.measureText(text).width+26);
    g.translate(R.cw/2,18);
    g.fillStyle='rgba(10,30,34,.91)';g.beginPath();if(g.roundRect) g.roundRect(-w/2,-13,w,26,12); else g.rect(-w/2,-13,w,26);g.fill();
    g.fillStyle=themes[style||'flame']?.[2]||'#fff';g.beginPath();g.arc(-w/2+10,0,3,0,tau);g.fill();
    g.fillStyle='#fff';g.fillText(text,4,0,w-23);g.restore();
  };


  view.stylePicker = function(settings) {
    const row=document.createElement('div');
    row.innerHTML='<div class="form-row"><label for="mlStyle">Стиль эффектов</label><select id="mlStyle"></select></div>'+
      '<div class="form-row"><label for="mlMove">Пример</label><select id="mlMove"><option value="dribble:feint">Финт корпусом</option></select></div>'+
      '<canvas width="720" height="210" style="display:block;width:100%;border-radius:12px" aria-label="Предпросмотр приёма"></canvas>'+
      '<div class="form-row"><small class="note">Стиль общий для финтов, пасов и ударов. На исход хода не влияет.</small><button id="mlDemo">Повторить</button></div>';
    const master=document.querySelector('[data-s="fx"]');
    master.closest('.form-row').after(row);
    const select=$('mlStyle'), canvas=row.querySelector('canvas'), g=canvas.getContext('2d');
    for(const [id,[name]] of Object.entries(themes)) select.add(new Option(name,id));
    select.value=Object.hasOwn(themes,settings.dribbleStyle)?settings.dribbleStyle:'flame';
    const move=$('mlMove');
    for(const kind of ['pass','shot']) {
      const group=document.createElement('optgroup');
      group.label=kind==='pass'?'Пасы':'Удары';
      for(const type of Object.keys(kicks[kind])) group.append(new Option(technique(kind,type).name,kind+':'+type));
      move.append(group);
    }
    move.onchange=()=>preview(true);
    const R={ctx:g,X:x=>x,Y:y=>y,s:1,pr:29};
    let frame;
    function paint(t) {
      for(let i=0;i<10;i++){g.fillStyle=i%2?'#146257':'#145c51';g.fillRect(72*i,0,72,210);}
      g.strokeStyle='#ffffff48';g.lineWidth=3;g.beginPath();g.moveTo(360,0);g.lineTo(360,210);g.stroke();
      g.beginPath();g.arc(360,105,87,0,tau);g.stroke();
      const [kind,type]=move.value.split(':');
      if(kind!=='dribble') {
        const info=technique(kind,type), loft=info.loft||info.chip;
        const y=loft?158:105, p={x:8+56*t,y:y/10};
        const field={ctx:g,X:x=>10*x,Y:y=>10*y,s:10,pr:24};
        flight(field,master.checked?select.value:'clean',kind,type,t,{x:8,y:p.y},{x:64,y:p.y},p,loft,info.high===true);
        FC.Renderer.prototype.player.call(R,{num:9,team:0},80,y,{});
        if(kind==='pass') FC.Renderer.prototype.player.call(R,{num:7,team:0},640,y,{});
        else {g.strokeStyle='#fff';g.lineWidth=5;g.strokeRect(638,y-45,46,90);}
        FC.Renderer.prototype.ball.call(field,p.x,p.y,p.lift);
        return;
      }
      const p={num:9,team:0},x=190+380*t,y=105,pos={x,y};
      if(master.checked) dribble(R,p,2,'feint',select.value,t,x,y,380,0,pos,true);
      FC.Renderer.prototype.player.call(R,p,x,y,{});
      FC.Renderer.prototype.ball.call(R,pos.x,pos.y,0);
    }
    function preview(play) {
      cancelAnimationFrame(frame);
      select.disabled=!master.checked;
      $('mlDemo').disabled=!master.checked||reduced.matches;
      if(!play||reduced.matches||!master.checked) return paint(.46);
      const start=performance.now();
      function tick(now) {
        if(!row.isConnected||$('screen-settings').classList.contains('hidden')) return;
        const t=Math.max(0,(now-start)/1550);
        paint(t>=1.15 ? .46:smooth(t));
        if(t<1.15) frame=requestAnimationFrame(tick);
      }
      frame=requestAnimationFrame(tick);
    }
    select.onchange=()=>{settings.dribbleStyle=select.value;FC.Profile.save();preview(true);};
    master.addEventListener('change',()=>preview(false));
    $('mlDemo').onclick=()=>preview(true);
    preview(false);
  };

  // Draw only the action recorded for this player. No position or packet writes.
  view.motion = function (ui,R,a,t,x,y,pos) {
    if(!pos || t<=0 || t>=1) return;
    const turn=ui.lastTurn, c=turn?.before?.ball?.owner;
    const orders=turn?.team ? {...turn.other,...turn.orders} : {[ui.match.userIdx]:turn?.ua};
    const ball=turn?.motion || ui.anim?.act || orders[c]?.ball, g=R.ctx, r=R.pr;
    if(reduced.matches) return true;
    const pulse=Math.sin(Math.PI*t);
    g.save();
    for(const [key,order] of Object.entries(orders)) {
      if(!order?.slide && !order?.dive) continue;
      const i=+key, dx=R.X(x[i])-R.X(a.from.x[i]), dy=R.Y(y[i])-R.Y(a.from.y[i]);
      if(Math.hypot(dx,dy)<1) continue;
      g.save(); g.translate(R.X(x[i]),R.Y(y[i])); g.rotate(Math.atan2(dy,dx));
      g.globalAlpha=pulse; g.lineCap='round';
      g.strokeStyle=order.dive?'#9aeaff':'#ffd699'; g.lineWidth=r*.32;
      for(const sign of [-1,1]) {
        g.beginPath(); g.moveTo(-r*.45,sign*r*.56);
        g.lineTo(order.dive?r*1.6:-r*2.2,sign*r*(order.dive ? .85 : .44)); g.stroke();
      }
      g.restore();
    }
    const style=Object.hasOwn(themes,FC.Profile.settings().dribbleStyle)?FC.Profile.settings().dribbleStyle:'flame';
    const kick=!!kicks[ball?.kind]?.[ball.type];
    if(kick) kickSegment(R,style,a,t,pos,ball,ball.via);
    const combined=(ball?.kind==='shot' && ball.type==='feintShot') ||
      (ball?.kind==='pass' && ball.type==='feint');
    if(c>=0 && (ball?.kind==='dribble'||combined) && a.ball[0]?.att===c) {
      const end=a.ball[1]?.t || 1;
      const clean=a.ball[1]?.att===c;

      dribble(R,ui.match.players[c],c,combined?'feint':ball.dtype,
        style,t/end,x[c],y[c],
        a.to.x[c]-a.from.x[c],a.to.y[c]-a.from.y[c],pos,clean);
    }
    // Contact rings at the kick, second touch, rebound and landing.
    if (style!=='clean') for(const k of a.ball) {
      const age=(t-k.t)*5;
      if(age<0 || age>=1 || k.att!=null) continue;
      g.globalAlpha=(1-age)*.85; g.strokeStyle=themes[style][2]||'#ccffec';
      g.lineWidth=2; g.beginPath(); g.arc(R.X(k.x),R.Y(k.y),r*(.7+age*1.65),0,Math.PI*2); g.stroke();
    }
    g.restore();
    return kick;
  };
  view.spin = function(R,ball,t) {
    if(reduced.matches || !t || ball.lift>0) return;
    const x=R.X(ball.x),y=R.Y(ball.y)-(ball.lift||0)*R.s;
    R.ctx.translate(x,y); R.ctx.rotate(t*Math.PI*4); R.ctx.translate(-x,-y);
  };
})(window.FC);
