  /* ════════════ RACE PLANNER ════════════
     One place to shape A, B and C. Each goal has a finish time; all three
     share how the runner races (pacing shape, climbing, minutes at each aid
     station). The pacing model turns those into arrival times, and any leg
     can then be nudged five minutes at a time. Nudges shift everything after
     them, so the finish moves with them, as it would on the day.

     The result is written into S.paceOv, the same overrides every other
     screen already reads, so the crew's Now screen, the plan list and the
     print sheet all follow without knowing this file exists.

     State, shared with the team:
       S.strat   { climbFt, fade, dwell }      how you race (all goals)
       S.goalFin { k: minutes }                target finish before nudges
       S.legAdj  { k: { i: minutes } }         per-leg nudges              */

  var PL_K=null, PL_T=null;
  /* the runner and a crew chief shape the plan; everyone else reads it */
  function canPlan(){ var p=mePerson(); return meIsRunner() || !!(p && p.role==='chief'); }
  function stratNow(){
    var d=RACE.pacing||{}, s=S.strat||{};
    return { climbFt: s.climbFt>0?s.climbFt:(d.climbFt>0?d.climbFt:PACING_DEFAULT.climbFt),
             fade: s.fade!=null?s.fade:(d.fade!=null?d.fade:PACING_DEFAULT.fade),
             dwell: s.dwell!=null?s.dwell:(RACE.dwellDefault!=null?RACE.dwellDefault:5) };
  }
  function legAdjFor(k){ return (S.legAdj&&S.legAdj[k])||{}; }
  function adjSum(k){ var a=legAdjFor(k), t=0; for(var i in a) t+=+a[i]||0; return t; }
  /* the target before nudges; until the planner is touched, today's finish minus any nudges */
  function goalBase(k){ var g=S.goalFin&&S.goalFin[k]; return g>0 ? g : planFinish(k)-adjSum(k); }
  function planGen(k){
    var st=stratNow(), n=STATIONS.length-1, stops=Math.max(0,n-1);
    var moving=Math.max(30, goalBase(k)-st.dwell*stops);
    var base=paceModel(STATIONS, moving, { climbFt:st.climbFt, fade:st.fade });
    var adj=legAdjFor(k), out=[0], add=0;
    for(var i=1;i<=n;i++){ add+=(+adj[i]||0); out.push(base[i]+st.dwell*(i-1)+add); }
    return out;
  }
  /* write the generated plans into the shared overrides, once, after the finger lifts */
  function plCommit(keys){
    clearTimeout(PL_T);
    PL_T=setTimeout(function(){
      S.paceOv=S.paceOv||{};
      keys.forEach(function(k){
        var m=planGen(k), o={};
        for(var i=1;i<m.length;i++) o[i]=Math.max(0,Math.round(m[i]));
        S.paceOv[k]=o;
      });
      save(); markDirty(); render();
    }, 220);
  }
  function plReset(){
    delete S.strat; delete S.goalFin; delete S.legAdj;
    if(S.paceOv) GOALKS.forEach(function(k){ delete S.paceOv[k]; });
    save(); markDirty(); render();
  }

  /* ── words for the sliders ── */
  var CLIMB_LO=120, CLIMB_HI=1000;
  function climbToV(c){ return Math.round(Math.log(c/CLIMB_LO)/Math.log(CLIMB_HI/CLIMB_LO)*100); }
  function vToClimb(v){ return Math.round(CLIMB_LO*Math.pow(CLIMB_HI/CLIMB_LO, v/100)); }
  function fadeWord(f){
    return f<0.35 ? 'Even effort. Early legs held back so the second half is close to the first.'
      : f<0.9 ? 'Steady. A little faster early, a gentle slowdown late.'
      : f<1.5 ? 'Out quicker. Banks time early and expects a real fade late.'
      : 'Aggressive start. Fast early, a big slowdown planned for the back half.';
  }
  function climbWord(c){
    return c<200 ? 'Climbs cost you a lot. The big ascents get much more of the time.'
      : c<400 ? 'Climbs cost you about what they cost most mountain runners.'
      : c<650 ? 'A strong climber. Ascents take less extra time than usual.'
      : 'Climbs barely slow you. Time spreads almost evenly by distance.';
  }
  function dwellWord(d){ return d===0 ? 'In and out: no time planned at aid stations.'
    : d+' min at each of the '+(STATIONS.length-2)+' aid stations, '+dur(d*(STATIONS.length-2))+' in total.'; }

  /* when the plan says the runner first needs a headlamp, if it does */
  function plDark(m){
    var dk=parseClock(RACE.sun&&RACE.sun.dark), sr=parseClock(RACE.sun&&RACE.sun.rise);
    if(dk==null) return '';
    var fin=m[m.length-1], st=dayMin(0);
    /* minutes from the gun until dark on race day */
    var toDark=((dk-st)+1440)%1440;
    var lead = (sr!=null && st<sr) ? 'Headlamp at the start, light by '+RACE.sun.rise+'. ' : '';
    if(fin<=toDark) return lead+'Finishes before dark, at '+clk(fin)+'.';
    var mi=COURSE_MI;
    for(var i=1;i<m.length;i++) if(m[i]>=toDark){
      var a=STATIONS[i-1], b=STATIONS[i], f=(toDark-m[i-1])/Math.max(1,m[i]-m[i-1]); mi=a.mi+f*(b.mi-a.mi); break; }
    return lead+'Dark at '+clk(toDark)+', around mile '+mi.toFixed(0)+'. Have a headlamp before then.';
  }

  function plSumHTML(k){
    var m=planGen(k), fin=m[m.length-1], lim=RACE.limit, mar=lim-fin, a=adjSum(k), fm=STATIONS[STATIONS.length-1].mi;
    return '<div class="pl-fin"><b class="num">'+hm(fin)+'</b><span>finish at '+clkDay(fin)+'</span></div>'+
      '<div class="pl-facts"><span>'+pace(fm,fin)+'/mi average</span>'+
      '<span class="'+(mar<0?'no':mar<60?'warn':'ok')+'">'+(mar<0?dur(-mar)+' past the cutoff':dur(mar)+' inside the cutoff')+'</span>'+
      (a?'<span>'+(a>0?'+':'−')+dur(Math.abs(a))+' from nudges</span>':'')+'</div>'+
      '<p class="pl-dark">'+plDark(m)+'</p>';
  }
  function plLegsHTML(k){
    var m=planGen(k), adj=legAdjFor(k), h='';
    for(var i=1;i<STATIONS.length;i++){
      var A=STATIONS[i-1], B=STATIONS[i], lm=m[i]-m[i-1], d=B.mi-A.mi, cut=B.cut, n=+adj[i]||0;
      var mar=cut!=null?cut-m[i]:null, cls=mar==null?'':mar<0?' no':mar<60?' warn':' ok';
      h+='<div class="pl-leg'+(mar!=null&&mar<0?' bad':'')+'">'+
        '<div class="pl-l1"><span class="pl-n">'+i+'</span>'+
          '<span class="pl-to"><b>'+esc(B.name.replace(/\s+—.*$/,''))+'</b><s>'+d.toFixed(1)+' mi · '+ft(B.gain||0)+' ft up · '+pace(d,lm)+'/mi</s></span>'+
          '<span class="pl-at"><b class="num">'+clk(m[i])+'</b><s>'+dur(m[i])+' in</s></span></div>'+
        '<div class="pl-l2"><div class="pl-nudge">'+
            '<button data-nudge="'+i+':-5" aria-label="5 minutes faster">−5</button>'+
            '<b class="num">'+hm(lm)+'</b>'+
            '<button data-nudge="'+i+':5" aria-label="5 minutes slower">+5</button>'+
            (n?'<button class="pl-undo" data-nudge="'+i+':0" aria-label="Reset this leg">'+(n>0?'+':'−')+Math.abs(n)+' ↺</button>':'')+
          '</div>'+
          (cut!=null?'<span class="pl-cut'+cls+'">'+(mar<0?dur(-mar)+' past cutoff':dur(mar)+' spare')+'<s>cutoff '+clk(cut)+'</s></span>':'')+
        '</div></div>';
    }
    return h;
  }
  function plSlider(id, label, v, min, max, step, lo, hi, word){
    return '<div class="pl-sl"><div class="pl-slh"><b>'+label+'</b><span id="'+id+'W">'+word+'</span></div>'+
      '<input type="range" id="'+id+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+v+'">'+
      '<div class="pl-ends"><span>'+lo+'</span><span>'+hi+'</span></div></div>';
  }
  function plPaint(){
    var r=shEl; if(!r) return;
    var s=r.querySelector('#plSum'), l=r.querySelector('#plLegs'); if(!s||!l) return;
    s.innerHTML=plSumHTML(PL_K); l.innerHTML=plLegsHTML(PL_K);
    var g=r.querySelector('#plGoal'); if(g) g.value=goalBase(PL_K);
  }

  function openPlanner(k){
    PL_K = k && GOALKS.indexOf(k)>=0 ? k : (GOALKS.indexOf(S.plan)>=0 ? S.plan : GOALKS[0]);
    var st=stratNow(), lim=RACE.limit, lo=Math.round(lim*0.4/15)*15;
    var tabs=PLANS.filter(function(p){ return GOALKS.indexOf(p.k)>=0; }).map(function(p){
      return '<button data-plk="'+p.k+'"'+(p.k===PL_K?' class="on"':'')+'>'+esc(p.name)+'</button>'; }).join('');
    sheet('Plan your race',
      '<p class="sec pl-intro">Set a finish for each goal, tell it how you race, then nudge any leg. Your crew sees every change.</p>'+
      '<div class="seg pl-tabs">'+tabs+'</div>'+
      '<div class="card pl-card">'+
        '<div id="plSum"></div>'+
        '<div class="pl-step"><button data-gstep="-15" aria-label="15 minutes faster">−15</button>'+
          '<input type="range" id="plGoal" min="'+lo+'" max="'+lim+'" step="5" value="'+goalBase(PL_K)+'" aria-label="Goal finish">'+
          '<button data-gstep="15" aria-label="15 minutes slower">+15</button></div>'+
      '</div>'+
      '<h3 class="pl-h">How you race <span>applies to A, B and C</span></h3>'+
      '<div class="card pl-card">'+
        plSlider('plFade','Pacing', Math.round(st.fade*50), 0, 100, 1, 'Even', 'Fast start', fadeWord(st.fade))+
        plSlider('plClimb','Climbing', climbToV(st.climbFt), 0, 100, 1, 'Climbs cost me', 'Strong climber', climbWord(st.climbFt))+
        plSlider('plDwell','Aid stations', st.dwell, 0, 15, 1, 'In and out', '15 min each', dwellWord(st.dwell))+
      '</div>'+
      '<h3 class="pl-h">Leg by leg <span>−5 / +5 moves everything after it</span></h3>'+
      '<div class="pl-legs" id="plLegs"></div>'+
      '<div class="btn-row pl-foot"><button class="btn" id="plDone">Done</button>'+
        '<button class="btn ghost sm" id="plReset">Reset to the race defaults</button></div>');
    var r=shEl; plPaint();
    function touchGoal(v){ S.goalFin=S.goalFin||{}; S.goalFin[PL_K]=v; plPaint(); plCommit([PL_K]); }
    r.querySelector('#plGoal').oninput=function(e){ touchGoal(+e.target.value); };
    r.querySelectorAll('[data-gstep]').forEach(function(b){ b.onclick=function(){
      touchGoal(Math.max(30, Math.min(RACE.limit*1.2, goalBase(PL_K)+(+b.dataset.gstep)))); }; });
    function strat(key, val, wordEl, word){
      S.strat=S.strat||{}; var cur=stratNow(); S.strat.climbFt=cur.climbFt; S.strat.fade=cur.fade; S.strat.dwell=cur.dwell;
      S.strat[key]=val; r.querySelector(wordEl).textContent=word; plPaint(); plCommit(GOALKS);
    }
    r.querySelector('#plFade').oninput=function(e){ var f=+e.target.value/50; strat('fade', f, '#plFadeW', fadeWord(f)); };
    r.querySelector('#plClimb').oninput=function(e){ var c=vToClimb(+e.target.value); strat('climbFt', c, '#plClimbW', climbWord(c)); };
    r.querySelector('#plDwell').oninput=function(e){ var d=+e.target.value; strat('dwell', d, '#plDwellW', dwellWord(d)); };
    r.querySelectorAll('[data-plk]').forEach(function(b){ b.onclick=function(){
      PL_K=b.dataset.plk; S.plan=PL_K; save(); markDirty(); render();
      r.querySelectorAll('[data-plk]').forEach(function(x){ x.classList.toggle('on', x===b); });
      var g=r.querySelector('#plGoal'); g.value=goalBase(PL_K); plPaint(); }; });
    r.querySelector('#plLegs').onclick=function(e){
      var b=e.target.closest('[data-nudge]'); if(!b) return;
      var p=b.dataset.nudge.split(':'), i=+p[0], d=+p[1];
      /* pin the target first, so the nudge moves the finish instead of being absorbed */
      if(!(S.goalFin&&S.goalFin[PL_K]>0)){ S.goalFin=S.goalFin||{}; S.goalFin[PL_K]=goalBase(PL_K); }
      S.legAdj=S.legAdj||{}; var a=S.legAdj[PL_K]=S.legAdj[PL_K]||{};
      /* a leg can be made faster, but never shorter than five minutes */
      var m=planGen(PL_K), lm=m[i]-m[i-1];
      if(d===0) delete a[i]; else if(lm+d>=5) a[i]=(+a[i]||0)+d;
      if(a[i]===0) delete a[i];
      plPaint(); plCommit([PL_K]);
    };
    r.querySelector('#plDone').onclick=closeSheet;
    r.querySelector('#plReset').onclick=function(){ plReset(); openPlanner(PL_K); };
  }
