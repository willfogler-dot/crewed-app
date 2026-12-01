  /* ════════════ RACE PLANNER ════════════
     A, B and C each have a finish time. The pacing model (fitted per race in
     RACE.pacing) splits each into moving times per leg, rounded to five
     minutes. Each leg is then shaped on its own card: moving time, pace or
     arrival, plus how long to spend at the aid station it ends at. Changes
     shift everything after them, so the finish moves, as it would on the day.

     Arrival times go into S.paceOv, the overrides every other screen reads.

     State, shared with the team:
       S.goalFin { k: minutes }            target finish before nudges
       S.legAdj  { k: { i: minutes } }     moving-time nudges per goal
       S.dwellAt { i: minutes }            time at each aid station (all goals)
       S.strat                             model shape; no longer in the UI    */

  var PL_K=null, PL_T=null;
  /* the runner and a crew chief shape the plan; everyone else reads it */
  function canPlan(){ var p=mePerson(); return meIsRunner() || !!(p && p.role==='chief'); }
  function stratNow(){
    var d=RACE.pacing||{}, s=S.strat||{};
    return { climbFt: s.climbFt>0?s.climbFt:(d.climbFt>0?d.climbFt:PACING_DEFAULT.climbFt),
             fade: s.fade!=null?s.fade:(d.fade!=null?d.fade:PACING_DEFAULT.fade) };
  }
  var NST=STATIONS.length-1;
  /* time at an aid station: the race's typical stop, unless the plan says otherwise */
  function dwellDef(i){
    if(i<=0 || i>=NST) return 0;
    if(RACE.dwell && RACE.dwell[i]!=null) return RACE.dwell[i];
    var s=STATIONS[i]; return s.major?8:(s.bag||s.crew)?5:3;
  }
  function dwellAt(i){ if(i<=0||i>=NST) return 0; var v=S.dwellAt&&S.dwellAt[i]; return v!=null&&isFinite(v)?+v:dwellDef(i); }
  function dwellDelta(){ var t=0; for(var i=1;i<NST;i++) t+=dwellAt(i)-dwellDef(i); return t; }
  function legAdjFor(k){ return (S.legAdj&&S.legAdj[k])||{}; }
  function adjSum(k){ var a=legAdjFor(k), t=0; for(var i in a) t+=+a[i]||0; return t; }
  /* the target before nudges and aid-time changes */
  function goalBase(k){ var g=S.goalFin&&S.goalFin[k]; return g>0 ? g : planFinish(k)-adjSum(k)-dwellDelta(); }
  /* model moving time per leg, rounded to five minutes, adding up to the goal
     less the race's typical aid time. Index-aligned with STATIONS; [0] unused. */
  function baseLegs(k){
    var st=stratNow(), goal=goalBase(k), dw=0, i;
    for(i=1;i<NST;i++) dw+=dwellDef(i);
    var moving=Math.max(30, goal-dw);
    var base=paceModel(STATIONS, moving, { climbFt:st.climbFt, fade:st.fade });
    var raw=[0]; for(i=1;i<=NST;i++) raw.push(base[i]-base[i-1]);
    var units=Math.round(moving/5), fl=[0], rem=[], used=0;
    for(i=1;i<=NST;i++){ var q=raw[i]/5, f=Math.max(1,Math.floor(q)); fl.push(f); used+=f; rem.push([q-Math.floor(q), i]); }
    rem.sort(function(x,y){ return y[0]-x[0]; });
    for(var j=0; used<units && j<rem.length; j++, used++) fl[rem[j][1]]++;
    for(j=rem.length-1; used>units && j>=0; j--){ if(fl[rem[j][1]]>1){ fl[rem[j][1]]--; used--; } }
    return fl.map(function(u,ix){ return ix?u*5:0; });
  }
  function moveOf(k,i){ return baseLegs(k)[i]+(+legAdjFor(k)[i]||0); }
  /* arrival minutes at every station */
  function planGen(k){
    var L=baseLegs(k), adj=legAdjFor(k), out=[0], t=0;
    for(var i=1;i<=NST;i++){ if(i>1) t+=dwellAt(i-1); t+=L[i]+(+adj[i]||0); out.push(t); }
    return out;
  }
  function depOf(m,i){ return m[i]+dwellAt(i); }
  function pinGoal(k){ if(!(S.goalFin&&S.goalFin[k]>0)){ S.goalFin=S.goalFin||{}; S.goalFin[k]=goalBase(k); } }
  /* make leg i's moving time `want` minutes, by setting its nudge */
  function setLeg(k, i, want){
    want=Math.max(5, Math.round(want*100)/100);
    pinGoal(k);
    S.legAdj=S.legAdj||{}; var a=S.legAdj[k]=S.legAdj[k]||{};
    var d=want-baseLegs(k)[i];
    if(Math.abs(d)>0.001) a[i]=d; else delete a[i];
  }
  function setDwell(i, v){
    GOALKS.forEach(pinGoal);
    v=Math.max(0, Math.min(120, Math.round(v)));
    S.dwellAt=S.dwellAt||{};
    if(v===dwellDef(i)) delete S.dwellAt[i]; else S.dwellAt[i]=v;
  }

  /* ── what a leg is like, from the profile and the race's own words ── */
  var LEGX=null;
  function legStats(i){
    if(!LEGX){
      LEGX=[null];
      for(var j=1;j<STATIONS.length;j++){
        var A=STATIONS[j-1], B=STATIONS[j], d=B.mi-A.mi, n=Math.max(2,Math.round(d/0.1)), st=d/n;
        var e=[], up=0, dn=0, fl=0, hi=-1e9, lo=1e9, hiMi=A.mi, x;
        for(x=0;x<=n;x++){ var v=elevAt(A.mi+x*st); e.push(v); if(v>hi){ hi=v; hiMi=A.mi+x*st; } if(v<lo) lo=v; }
        for(x=1;x<=n;x++){ var g=(e[x]-e[x-1])/(st*5280); if(g>0.05) up+=st; else if(g<-0.05) dn+=st; else fl+=st; }
        /* steepest half mile, up and down, in feet per mile */
        var w=Math.max(1,Math.round(0.5/st)), sUp=0, sDn=0;
        for(x=w;x<=n;x++){ var r=(e[x]-e[x-w])/(w*st); if(r>sUp) sUp=r; if(-r>sDn) sDn=-r; }
        var gain=B.gain||0, loss=Math.max(0, gain-(B.elev-A.elev));
        LEGX.push({ d:d, e:e, gain:gain, loss:loss, up:up/d, dn:dn/d, fl:fl/d, hi:hi, lo:lo, hiMi:hiMi, sUp:sUp, sDn:sDn,
          rate:gain/Math.max(0.1,d) });
      }
      /* race-wide superlatives, so a leg can say what it is known for */
      function top(f){ var b=1; for(var q=2;q<LEGX.length;q++) if(f(LEGX[q])>f(LEGX[b])) b=q; return b; }
      LEGX.flags={};
      function fl2(q,t){ (LEGX.flags[q]=LEGX.flags[q]||[]).push(t); }
      if(LEGX.length>2){
        fl2(top(function(x){ return x.gain; }),'Most climbing of any leg');
        fl2(top(function(x){ return x.rate; }),'Steepest leg on average');
        fl2(top(function(x){ return x.hi; }),'Reaches the race high point');
        fl2(top(function(x){ return x.loss; }),'Most descending of any leg');
        fl2(top(function(x){ return x.d; }),'Longest leg between aid');
        fl2(top(function(x){ return x.sUp; }),'Steepest half mile of the course');
      }
    }
    return LEGX[i];
  }
  function legProfileSVG(x){
    var W=320, H=74, p=6, e=x.e, n=e.length-1, lo=x.lo, hi=Math.max(x.hi, lo+200);
    function X(j){ return (j/n*W).toFixed(1); } function Y(v){ return (H-p-(v-lo)/(hi-lo)*(H-2*p-10)).toFixed(1); }
    var line='M'+e.map(function(v,j){ return X(j)+' '+Y(v); }).join('L');
    return '<svg class="pl-prof" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" aria-hidden="true">'+
      '<path class="a" d="'+line+'L'+W+' '+H+'L0 '+H+'Z"/><path class="l" d="'+line+'"/></svg>';
  }
  function legDetailHTML(i){
    var x=legStats(i), A=STATIONS[i-1], B=STATIONS[i], fl=(LEGX.flags[i]||[]);
    function pc(v){ return Math.round(v*100)+'%'; }
    var secs=sectionsForLeg({ from:A, to:B });
    return '<div class="pl-det">'+
      (fl.length?'<div class="pl-flags">'+fl.map(function(t){ return '<span>'+t+'</span>'; }).join('')+'</div>':'')+
      '<div class="pl-profw">'+legProfileSVG(x)+
        '<div class="pl-profl"><span>'+ft(A.elev)+' ft</span><span>high '+ft(x.hi)+' ft</span><span>'+ft(B.elev)+' ft</span></div></div>'+
      '<div class="pl-split"><i class="u" style="flex:'+x.up+'"></i><i class="f" style="flex:'+x.fl+'"></i><i class="d" style="flex:'+x.dn+'"></i></div>'+
      '<div class="pl-splitk"><span class="u">'+pc(x.up)+' climbing</span><span class="f">'+pc(x.fl)+' runnable</span><span class="d">'+pc(x.dn)+' descending</span></div>'+
      '<div class="pl-grid">'+
        '<div><span>Gain</span><b>'+ft(x.gain)+' ft</b></div>'+
        '<div><span>Loss</span><b>'+ft(x.loss)+' ft</b></div>'+
        '<div><span>Climb rate</span><b>'+ft(x.rate)+' ft/mi</b></div>'+
        '<div><span>Steepest ½ mi</span><b>'+ft(x.sUp)+' ft/mi up</b></div>'+
        '<div><span>Steepest down</span><b>'+ft(x.sDn)+' ft/mi</b></div>'+
        '<div><span>Low · high</span><b>'+ft(x.lo)+' · '+ft(x.hi)+'</b></div>'+
      '</div>'+
      (B.note?'<p class="pl-note"><b>At '+esc(B.name.replace(/\s+—.*$/,''))+':</b> '+esc(B.note)+'</p>':'')+
      secs.map(function(s){ return '<div class="pl-sec"><h4>'+esc(s.title)+(s.effort?' <span>'+esc(s.effort)+'</span>':'')+'</h4>'+
        (s.sub?'<p class="pl-secsub">'+esc(s.sub)+'</p>':'')+(s.body||'')+'</div>'; }).join('')+
      '<p class="pl-src">Grades from the course GPX; ‘runnable’ is ground between −5% and +5%. Course notes from the race.</p>'+
    '</div>';
  }


  /* ── planning modes: what the moving-time box shows and what −/+ moves ── */
  var PL_MODE=ls(KEY+'plmode')||'time';
  function modeVal(mode, i, m){
    var mv=m[i]-depOf(m,i-1), d=STATIONS[i].mi-STATIONS[i-1].mi;
    return mode==='pace' ? pace(d,mv) : mode==='clock' ? clk(m[i]) : hm(mv);
  }
  function modeLabel(mode){ return mode==='pace'?'Pace':mode==='clock'?'Arrive':'Moving'; }
  function modeStep(mode, i){ var d=STATIONS[i].mi-STATIONS[i-1].mi; return mode==='pace' ? Math.max(1,Math.round(d*0.25)) : 5; }
  /* what the runner typed, as moving minutes for leg i; null if it does not parse */
  function parseMode(mode, raw, i, m){
    var s=String(raw||'').trim().toLowerCase().replace(/\s+/g,''); if(!s) return null;
    var d=STATIONS[i].mi-STATIONS[i-1].mi, mm;
    if(mode==='time'){
      if((mm=/^(\d+):([0-5]\d)$/.exec(s))) return (+mm[1])*60+(+mm[2]);
      if((mm=/^(\d+)h(?:([0-5]?\d)m?)?$/.exec(s))) return (+mm[1])*60+(+(mm[2]||0));
      if((mm=/^(\d+)m(in)?$/.exec(s))) return +mm[1];
      if((mm=/^(\d+(?:\.\d+)?)$/.exec(s))){ var v=parseFloat(mm[1]); return v<15 ? Math.round(v*60) : Math.round(v); }
      return null;
    }
    if(mode==='pace'){
      if((mm=/^(\d+):([0-5]\d)(\/mi)?$/.exec(s))) return ((+mm[1])+(+mm[2])/60)*d;
      if((mm=/^(\d+(?:\.\d+)?)(\/mi)?$/.exec(s))) return parseFloat(mm[1])*d;
      return null;
    }
    /* arrive by: a clock time, placed on whichever day puts it nearest the current plan */
    mm=/^(\d{1,2})(?::?([0-5]\d))?(am|pm|a|p)?$/.exec(s); if(!mm) return null;
    var h=+mm[1], mi=+(mm[2]||0), ap=mm[3];
    if(h>23) return null;
    if(ap){ h=h%12+(/p/.test(ap)?12:0); }
    var start=dayMin(0), best=null;
    [h*60+mi, ap||h>12?null:(h%12+12)*60+mi].forEach(function(cm){
      if(cm==null) return;
      for(var k=-1;k<=2;k++){ var rm=cm-start+1440*k; if(best==null||Math.abs(rm-m[i])<Math.abs(best-m[i])) best=rm; }
    });
    return best==null ? null : best-depOf(m,i-1);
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
    delete S.strat; delete S.goalFin; delete S.legAdj; delete S.dwellAt;
    if(S.paceOv) GOALKS.forEach(function(k){ delete S.paceOv[k]; });
    save(); markDirty(); render();
  }

  function plDark(m){
    var dk=parseClock(RACE.sun&&RACE.sun.dark), sr=parseClock(RACE.sun&&RACE.sun.rise);
    if(dk==null) return '';
    var fin=m[m.length-1], st=dayMin(0);
    var toDark=((dk-st)+1440)%1440;
    var lead = (sr!=null && st<sr) ? 'Headlamp at the start, light by '+RACE.sun.rise+'. ' : '';
    if(fin<=toDark) return lead+'Finishes before dark, at '+clk(fin)+'.';
    var mi=COURSE_MI;
    for(var i=1;i<m.length;i++) if(m[i]>=toDark){
      var a=STATIONS[i-1], b=STATIONS[i], f=(toDark-m[i-1])/Math.max(1,m[i]-m[i-1]); mi=a.mi+f*(b.mi-a.mi); break; }
    return lead+'Dark at '+clk(toDark)+', around mile '+mi.toFixed(0)+'. Have a headlamp before then.';
  }
  function plSumHTML(k){
    var m=planGen(k), fin=m[NST], mar=RACE.limit-fin, a=adjSum(k), dd=dwellDelta(), fm=STATIONS[NST].mi, aid=0;
    for(var i=1;i<NST;i++) aid+=dwellAt(i);
    return '<div class="pl-fin"><b class="num">'+hm(fin)+'</b><span>finish at '+clkDay(fin)+'</span></div>'+
      '<div class="pl-facts"><span>'+pace(fm,fin)+'/mi average</span>'+
      '<span class="'+(mar<0?'no':mar<60?'warn':'ok')+'">'+(mar<0?dur(-mar)+' past the cutoff':dur(mar)+' inside the cutoff')+'</span>'+
      '<span>'+dur(aid)+' at aid stations</span>'+
      (a?'<span>'+(a>0?'+':'−')+dur(Math.abs(a))+' from leg changes</span>':'')+'</div>'+
      '<p class="pl-dark">'+plDark(m)+'</p>';
  }

  /* ── legs as cards: a strip of every stop with arrows at its ends, one card below ── */
  var PL_IDX=1, PL_LAST=1;
  function nm(s){ return s.name.replace(/\s+—.*$/,''); }
  function cutState(B, i, m){ if(B.cut==null) return null; var t=i<NST?depOf(m,i):m[i], mar=B.cut-t; return { mar:mar, c:mar<0?' no':mar<60?' warn':' ok' }; }
  var TOTUP=null;
  function totUp(){ if(TOTUP==null){ TOTUP=0; for(var i=1;i<=NST;i++) TOTUP+=STATIONS[i].gain||0; } return TOTUP; }
  function upTo(i){ var t=0; for(var j=1;j<=i;j++) t+=STATIONS[j].gain||0; return t; }
  function kft(v){ return v>=1000 ? (v/1000).toFixed(1).replace(/\.0$/,'')+'k' : String(Math.round(v)); }
  /* how much of the race is behind the runner at station i: distance, climbing, time */
  function plCumHTML(i, m){
    var B=STATIONS[i], fm=STATIONS[NST].mi, up=upTo(i), tu=totUp(), fin=m[NST];
    var down=Math.max(0, up-(B.elev-STATIONS[0].elev));
    function bar(lbl, val, of, pct, cls){
      return '<div class="pl-cm'+cls+'"><div class="pl-cmh"><span>'+lbl+'</span><b>'+Math.round(pct*100)+'%</b></div>'+
        '<div class="pl-cmb"><i style="width:'+(Math.max(0,Math.min(1,pct))*100).toFixed(1)+'%"></i></div>'+
        '<s>'+val+' / '+of+'</s></div>'; }
    return '<div class="pl-cum"><span class="lbl">Through '+esc(nm(B))+'</span><div class="pl-cms">'+
      bar('Distance', B.mi.toFixed(1), fm.toFixed(1)+' mi', B.mi/fm, ' d')+
      bar('Climbing', kft(up), kft(tu)+' ft', tu?up/tu:0, ' u')+
      bar('Time', dur(m[i]), hm(fin), fin?m[i]/fin:0, ' t')+
      '</div><p class="pl-cmn">'+ft(down)+' ft of descent so far · '+ft(tu-up)+' ft of climbing and '+(fm-B.mi).toFixed(1)+' mi to go</p></div>';
  }
  function plStripHTML(m){
    var h='';
    for(var i=1;i<=NST;i++){
      var B=STATIONS[i], cs=cutState(B,i,m);
      h+='<button class="pl-chip'+(i===PL_IDX?' on':'')+(cs?cs.c:'')+'" data-jump="'+i+'"><span>'+i+'</span><b>'+esc(nm(B))+'</b><s class="num">'+clk(m[i])+'</s><s class="num pl-chm">mi '+B.mi.toFixed(1)+' · ↑'+kft(upTo(i))+'</s></button>';
    }
    return h;
  }
  function plCardHTML(k, i, m){
    var A=STATIONS[i-1], B=STATIONS[i], mv=m[i]-depOf(m,i-1), d=B.mi-A.mi, n=+legAdjFor(k)[i]||0, x=legStats(i);
    var cs=cutState(B,i,m), last=i===NST, dw=dwellAt(i), dwc=dw!==dwellDef(i);
    return '<div class="pl-leg open'+(cs&&cs.mar<0?' bad':'')+'">'+
      '<div class="pl-l1"><span class="pl-n">'+i+'</span>'+
        '<span class="pl-to"><s class="pl-from">'+esc(nm(A))+' to</s><b>'+esc(nm(B))+'</b>'+
          '<s>'+d.toFixed(1)+' mi · ↑'+ft(x.gain)+' ↓'+ft(x.loss)+' ft · '+pace(d,mv)+'/mi moving</s></span>'+
        '<span class="pl-at"><b class="num">'+clk(m[i])+'</b><s>'+(last?dur(m[i])+' finish':'leave '+clk(depOf(m,i))+' · '+dur(m[i])+' in')+'</s></span></div>'+
      plCumHTML(i, m)+
      '<div class="pl-ctl">'+
        '<div class="pl-cg"><span class="lbl">'+modeLabel(PL_MODE)+'</span><div class="pl-nudge">'+
          '<button data-nudge="'+i+':-1" aria-label="Faster">−</button>'+
          '<button class="pl-val num" data-edit="'+i+'" aria-label="Edit">'+modeVal(PL_MODE,i,m)+(PL_MODE==='pace'?'<small>/mi</small>':'')+'</button>'+
          '<button data-nudge="'+i+':1" aria-label="Slower">+</button>'+
          (n?'<button class="pl-undo" data-nudge="'+i+':0" aria-label="Reset this leg">'+(n>0?'+':'−')+dur(Math.abs(n))+' ↺</button>':'')+
        '</div></div>'+
        (last?'':'<div class="pl-cg"><span class="lbl">At '+esc(nm(B))+'</span><div class="pl-nudge">'+
          '<button data-dw="'+i+':-1" aria-label="Less time at the aid station">−</button>'+
          '<b class="pl-dwv num'+(dwc?' ch':'')+'">'+dw+' min</b>'+
          '<button data-dw="'+i+':1" aria-label="More time at the aid station">+</button></div></div>')+
        (cs?'<span class="pl-cut'+cs.c+'">'+(cs.mar<0?dur(-cs.mar)+' past cutoff':dur(cs.mar)+' spare')+'<s>'+(last?'cutoff ':'leave by ')+clk(B.cut)+'</s></span>':'')+
      '</div>'+legDetailHTML(i)+'</div>';
  }
  function plLegsHTML(k){
    var m=planGen(k);
    PL_IDX=Math.max(1,Math.min(NST,PL_IDX));
    var dir=PL_IDX>PL_LAST?' in-r':PL_IDX<PL_LAST?' in-l':''; PL_LAST=PL_IDX;
    return '<div class="pl-nav">'+
        '<button class="pl-arr" data-go="-1" aria-label="Previous leg"'+(PL_IDX<=1?' disabled':'')+'><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>'+
        '<div class="pl-strip" id="plStrip">'+plStripHTML(m)+'</div>'+
        '<button class="pl-arr" data-go="1" aria-label="Next leg"'+(PL_IDX>=NST?' disabled':'')+'><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>'+
      '</div>'+
      '<div class="pl-slide'+dir+'" id="plSlide">'+plCardHTML(k, PL_IDX, m)+'</div>';
  }
  function plGo(to){ to=Math.max(1,Math.min(NST,to)); if(to===PL_IDX) return; PL_IDX=to; plPaint(); }
  function plPaint(){
    var r=shEl; if(!r) return;
    var s=r.querySelector('#plSum'), l=r.querySelector('#plLegs'); if(!s||!l) return;
    s.innerHTML=plSumHTML(PL_K);
    var st=l.querySelector('#plStrip'), sx=st?st.scrollLeft:0;
    l.innerHTML=plLegsHTML(PL_K);
    var st2=l.querySelector('#plStrip'), on=st2&&st2.querySelector('.pl-chip.on');
    if(st2){ st2.scrollLeft=sx; if(on){ var L=on.offsetLeft-st2.offsetLeft, R=L+on.offsetWidth;
      if(L<st2.scrollLeft+8 || R>st2.scrollLeft+st2.clientWidth-8) st2.scrollTo({ left:L-st2.clientWidth/2+on.offsetWidth/2, behavior:'smooth' }); } }
    var g=r.querySelector('#plGoal'); if(g) g.value=goalBase(PL_K);
  }

  function openPlanner(k){
    PL_K = k && GOALKS.indexOf(k)>=0 ? k : (GOALKS.indexOf(S.plan)>=0 ? S.plan : GOALKS[0]);
    var lim=RACE.limit, lo=Math.round(lim*0.4/15)*15;
    var tabs=PLANS.filter(function(p){ return GOALKS.indexOf(p.k)>=0; }).map(function(p){
      return '<button data-plk="'+p.k+'"'+(p.k===PL_K?' class="on"':'')+'>'+esc(p.name)+'</button>'; }).join('');
    sheet('Plan your race',
      '<p class="sec pl-intro">Set a finish for each goal, then shape it leg by leg: moving time, pace or arrival, and time at each aid station. Your crew sees every change.</p>'+
      '<div class="pl-bar"><div class="seg pl-tabs">'+tabs+'</div>'+
        '<div class="pl-mode"><span>Plan by</span><div class="seg">'+
        [['time','Moving time'],['pace','Pace'],['clock','Arrival']].map(function(o){
          return '<button data-plmode="'+o[0]+'"'+(PL_MODE===o[0]?' class="on"':'')+'>'+o[1]+'</button>'; }).join('')+
        '</div></div></div>'+
      '<div class="card pl-card pl-sumcard">'+
        '<div id="plSum"></div>'+
        '<div class="pl-goalset"><span class="lbl">Goal finish</span><div class="pl-step"><button data-gstep="-15" aria-label="15 minutes faster">−15</button>'+
          '<input type="range" id="plGoal" min="'+lo+'" max="'+lim+'" step="5" value="'+goalBase(PL_K)+'" aria-label="Goal finish">'+
          '<button data-gstep="15" aria-label="15 minutes slower">+15</button></div></div>'+
      '</div>'+
      '<p class="pl-hint" id="plHint"></p>'+
      '<div class="pl-legs" id="plLegs"></div>'+
      '<div class="btn-row pl-foot"><button class="btn" id="plDone">Done</button>'+
        '<button class="btn ghost sm" id="plReset">Reset to the race defaults</button></div>');
    var r=shEl; r.classList.add('sh-wide'); PL_LAST=PL_IDX; plPaint();
    function touchGoal(v){ S.goalFin=S.goalFin||{}; S.goalFin[PL_K]=v; plPaint(); plCommit([PL_K]); }
    r.querySelector('#plGoal').oninput=function(e){ touchGoal(+e.target.value); };
    r.querySelectorAll('[data-gstep]').forEach(function(b){ b.onclick=function(){
      touchGoal(Math.max(30, Math.min(RACE.limit*1.2, goalBase(PL_K)+(+b.dataset.gstep)))); }; });
    r.querySelectorAll('[data-plk]').forEach(function(b){ b.onclick=function(){
      PL_K=b.dataset.plk; S.plan=PL_K; save(); markDirty(); render();
      r.querySelectorAll('[data-plk]').forEach(function(x){ x.classList.toggle('on', x===b); }); plPaint(); }; });
    function hint(){ r.querySelector('#plHint').textContent = PL_MODE==='pace'
        ? 'Tap a pace to type it, like 16:30. − and + move about 15 seconds a mile. Later legs move with it.'
        : PL_MODE==='clock' ? 'Tap an arrival to type when you want to be there, like 9:15. Later legs move with it.'
        : 'Tap a moving time to type it: 2, 1:45 or 95m. − and + move five minutes. Later legs move with it.'; }
    hint();
    r.querySelectorAll('[data-plmode]').forEach(function(b){ b.onclick=function(){
      PL_MODE=b.dataset.plmode; ls(KEY+'plmode',PL_MODE);
      r.querySelectorAll('[data-plmode]').forEach(function(x){ x.classList.toggle('on', x===b); }); hint(); plPaint(); }; });
    function editLeg(btn){
      var i=+btn.dataset.edit, m=planGen(PL_K), inp=document.createElement('input');
      inp.className='pl-in num'; inp.value=modeVal(PL_MODE,i,m); inp.setAttribute('inputmode', PL_MODE==='clock'?'text':'decimal');
      inp.setAttribute('aria-label','Leg '+i); btn.replaceWith(inp); inp.focus(); inp.select();
      var done=false;
      function fin(save){
        if(done) return; done=true;
        if(save){ var v=parseMode(PL_MODE, inp.value, i, planGen(PL_K));
          if(v!=null && v>=5 && isFinite(v)){ setLeg(PL_K, i, v); plCommit([PL_K]); }
          else if(v!=null && isFinite(v)){
            var pm=planGen(PL_K);
            toast(PL_MODE==='clock' ? 'That is before you leave '+esc(nm(STATIONS[i-1]))+' ('+clk(depOf(pm,i-1))+'). Change that leg first.' : 'A leg needs at least five minutes.'); }
          else if(String(inp.value).trim()!=='' && inp.value!==modeVal(PL_MODE,i,m)) toast('Could not read that. Try '+(PL_MODE==='pace'?'16:30':PL_MODE==='clock'?'9:15 am':'2:00')+'.'); }
        plPaint();
      }
      inp.onkeydown=function(e){ if(e.key==='Enter'){ e.preventDefault(); fin(true); } else if(e.key==='Escape'){ fin(false); } };
      inp.onblur=function(){ fin(true); };
    }
    r.querySelector('#plLegs').onclick=function(e){
      var ed=e.target.closest('[data-edit]'); if(ed){ editLeg(ed); return; }
      var go=e.target.closest('[data-go]'); if(go){ plGo(PL_IDX+(+go.dataset.go)); return; }
      var jp=e.target.closest('[data-jump]'); if(jp){ plGo(+jp.dataset.jump); return; }
      var dwb=e.target.closest('[data-dw]');
      if(dwb){ var q=dwb.dataset.dw.split(':'); setDwell(+q[0], dwellAt(+q[0])+(+q[1])); plPaint(); plCommit(GOALKS); return; }
      var b=e.target.closest('[data-nudge]'); if(!b) return;
      var p=b.dataset.nudge.split(':'), i=+p[0], dir=+p[1], mv=moveOf(PL_K,i);
      if(dir===0) setLeg(PL_K, i, baseLegs(PL_K)[i]);
      else { var nv=mv+dir*modeStep(PL_MODE,i); if(nv>=5) setLeg(PL_K, i, nv); }
      plPaint(); plCommit([PL_K]);
    };
    /* swipe the card sideways; vertical drags still scroll the sheet */
    var legs=r.querySelector('#plLegs'), sw=null;
    legs.addEventListener('pointerdown', function(e){
      if(e.pointerType==='mouse' || e.target.closest('button,input,.pl-strip')) return; sw={ x:e.clientX, y:e.clientY }; });
    legs.addEventListener('pointerup', function(e){
      if(!sw) return; var dx=e.clientX-sw.x, dy=e.clientY-sw.y; sw=null;
      if(Math.abs(dx)>50 && Math.abs(dx)>Math.abs(dy)*1.5) plGo(PL_IDX+(dx<0?1:-1)); });
    legs.addEventListener('pointercancel', function(){ sw=null; });
    if(!openPlanner.keys){ openPlanner.keys=1;
      document.addEventListener('keydown', function(e){
        if(!shEl.classList.contains('sh-wide') || !modal.classList.contains('on')) return;
        if(e.target && /input|textarea/i.test(e.target.tagName)) return;
        if(e.key==='ArrowRight'){ plGo(PL_IDX+1); e.preventDefault(); } else if(e.key==='ArrowLeft'){ plGo(PL_IDX-1); e.preventDefault(); }
      }); }
    r.querySelector('#plDone').onclick=closeSheet;
    r.querySelector('#plReset').onclick=function(){ plReset(); openPlanner(PL_K); };
  }
