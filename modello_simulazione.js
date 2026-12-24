/* Modello accumulo inerziale + PDC, passo 1 min, 24 h.
 * Traduzione delle formule dei fogli Sim_Estate/Sim_Inverno/Sim_MezzaStagione di
 * "simulazione_serbatoio_PDC_1min_zone.xlsx" (verificata: stessi valori al minuto sui 3 giorni, metodo 3, 100 L).
 * Ipotesi: carico e T esterna costanti nell'ora (dati orari di Dati_ext); nodo unico nell'accumulo;
 * modo R/F dal segno del carico orario delle zone con pannelli (giorno + notte); nessuno sbrinamento; nessuna inerzia del pavimento.
 * Zone: i collettori 1-3 servono la zona giorno, 4-5 la zona notte (D.zc); la zona non abitata non ha pannelli ed è esclusa.
 * Batterie VMC: carico orario D.vmc [kW] (scalato con l'entalpia esterna, soglie per VMC1/VMC2), attivo solo in raffrescamento.
 * Input: D = oggetto parametri/dati (vedi dati_modello.json), o = {vol[L], doy[1-365], method[1-3], speed[1-5], serie[1=illimitata,2=reale]}.
 * Lettere nei commenti = colonne Excel: K carico serbatoio, T P max PDC, W P PDC, Y T accumulo, AG/AH portate utenze/PDC, AM T uscita PDC.
 */
function simulate(D, o){
  // o: {vol[L], doy[1-365], method[1-3], speed[1-5], serie[1|2]}
  const cap=o.vol*D.rho*D.cp/3600, dt=1/60, trec=D.trec/60;
  const Tset_F=D.TmandF-D.dTF, Tmax_F=D.TmandF;
  const phiG=o.serie===1?D.unlG:D.reaG, phiN=o.serie===1?D.unlN:D.reaN;   // carico zona giorno / zona notte [kW]
  const base=(o.doy-1)*24;
  const H=h=>({T:D.test[base+h],G:phiG[base+h],N:phiN[base+h],E:phiG[base+h]+phiN[base+h],V:D.vmc[base+h]});
  let mode0='R'; for(let h=0;h<24;h++){const e=H(h).E; if(e>0){mode0='R';break;} if(e<0){mode0='F';break;}}
  const interp=(arr,i,s)=>arr[i]+s*(arr[i+1]-arr[i]);
  const out={t:[],Tacc:[],Tout:[],Tret:[],Pload:[],Ppdc:[],Pmax:[],Qut:[],Qpdc:[],speed:[],on:[],mode:[],COP:[],Pel:[]};
  let prevF=null,prevY=0,prevV=0,prevAO=999, Eth=0,Eel=0,nStart=0,unmet=0;
  let Qeff=D.Qop[Math.min(Math.max(o.speed,1),5)-1];
  for(let m=0;m<1440;m++){
    const h=Math.floor(m/60), {T:Test,E,G:Gz,N:Nz,V:Vm}=H(h);
    const F=E>0?'R':E<0?'F':(m===0?mode0:prevF);
    const G=m===0?0:(F!==prevF?1:0);
    // carico di ogni zona ripartito tra i suoi collettori (D.zc = zona del collettore), poi limitato dalla capacità del collettore
    const sg=F==='R'?1:-1, gz=Math.max(sg*Gz,0), nz=Math.max(sg*Nz,0), fr=F==='R'?D.fr:1;
    let I=0;
    const Q=F==='R'?D.QuotaR:D.QuotaF, C=F==='R'?D.CapR:D.CapF;
    for(let i=0;i<5;i++){const q=Q[i]*(D.zc[i]===2?gz:nz)*fr; I+=q<C[i]?q:C[i];}
    const J=F==='F'?Vm:0, K=I+J;           // J = carico orario delle batterie VMC (dall'entalpia esterna)
    const L=(m===0||G===1)?(F==='R'?D.Tset_R:Tset_F):prevY;
    const M=(m===0||G===1)?0:prevV, N=(m===0||G===1)?999:prevAO;
    const O=L+D.offT, P=Math.min(Math.max((O-35)/10,0),1);
    const Qt=Math.min(Math.max(Test,D.Ttab[0]),D.Ttab[3]);
    let R=0; for(let i=0;i<4;i++) if(Ttab_ok(D.Ttab[i],Qt)) R=i; R=Math.min(R,2);
    const S=(Qt-D.Ttab[R])/(D.Ttab[R+1]-D.Ttab[R]);
    const T=F==='R'?(1-P)*interp(D.P35,R,S)+P*interp(D.P45,R,S):D.Pfrigo;
    const U=Math.min(F==='R'?D.PminR:D.PminF,T);
    const Lr=Math.round(L*1000)/1000;
    let V;
    if(F==='R') V=M===1?((Lr>=D.Tset_R&&N>=D.ton)?0:1):((Lr<=D.Tset_R-D.hyst&&N>=D.toff)?1:0);
    else V=M===1?((Lr<=Tset_F&&N>=D.ton)?0:1):((Lr>=Tset_F+D.hyst&&N>=D.toff)?1:0);
    const W=V===0?0:Math.min(T,Math.max(U,F==='R'?K+cap*(D.Tset_R-L)/trec:K+cap*(L-Tset_F)/trec));
    const X=F==='R'?L+(W-K)*dt/cap:L+(K-W)*dt/cap;
    const Y=F==='R'?Math.max(X,D.Tmin_R):Math.min(X,Tmax_F);
    const Z=(F==='R'?Math.max(0,D.Tmin_R-X):Math.max(0,X-Tmax_F))*cap;
    const AB=K-Z/dt;
    let AC=0,AD=0,AE;
    if(F==='F'){
      AC=Math.min(Math.max(W/T,D.EERx[0]),D.EERx[6]);
      AD=0; for(let i=0;i<7;i++) if(D.EERx[i]<=AC) AD=i; AD=Math.min(AD,5);
      AE=D.EERy[AD]+(AC-D.EERx[AD])/(D.EERx[AD+1]-D.EERx[AD])*(D.EERy[AD+1]-D.EERy[AD]);
    } else AE=(1-P)*interp(D.C35,R,S)+P*interp(D.C45,R,S);
    const AF=W>0?W/AE:0;
    const AG=(I>0?D.Q1+D.Q2:0)+((F==='F'&&J>0)?D.Q3:0);
    const qn=W*3600/(D.rho*D.cp*D.dTpdc);
    let AH=0,AI=0;
    if(V===1){
      if(o.method===3){ AI=5; for(let i=0;i<5;i++) if(qn<=D.Qop[i]){AI=i+1;break;} AH=D.Qop[AI-1]; }
      else if(o.method===2){ AH=Qeff; AI=o.speed; }
      else AH=Math.min(D.Qmax,Math.max(D.Qmin,qn));
    }
    const AJ=AH>0?W*3600/(D.rho*D.cp*AH):0;
    const AK=AG>0?AB*3600/(D.rho*D.cp*AG):0;
    const AM=F==='R'?L+AJ:L-AJ, AN=F==='R'?L-AK:L+AK;
    const AO=V===M?N+1:1;
    out.t.push(m/60);out.Tacc.push(Y);out.Tout.push(AM);out.Tret.push(AN);out.Pload.push(K);out.Ppdc.push(W);out.Pmax.push(T);
    out.Qut.push(AG);out.Qpdc.push(AH);out.speed.push(AI);out.on.push(V);out.mode.push(F);out.COP.push(W>0?AE:0);out.Pel.push(AF);
    Eth+=W*dt;Eel+=AF*dt;if(V===1&&M===0)nStart++;unmet+=Z;
    prevF=F;prevY=Y;prevV=V;prevAO=AO;
  }
  out.kpi={Eth,Eel,nStart,unmet,onMin:out.on.reduce((a,b)=>a+b,0),Tmin:Math.min(...out.Tacc),Tmax:Math.max(...out.Tacc),
    Ecar:out.Pload.reduce((a,b)=>a+b,0)/60, avgCOP:Eel>0?Eth/Eel:0, mode0};
  return out;
}
function Ttab_ok(t,q){return t<=q;}

/* =====================================================================================
 * VITA UTILE DEL COMPRESSORE: simulazione annuale + indici di danno + sensibilità
 * Stesso modello del foglio Excel "stima_vita_utile_PDC.xlsx" (stessi nomi dei parametri).
 * Ipotesi principali (dettaglio e fonti nel foglio Excel "Ipotesi_Riferimenti"):
 *  - anno = 365 giorni simulati uno per uno con simulate(); ogni giorno riparte con accumulo al set-point e PDC spenta
 *    (come nel modello validato sull'Excel a 3 giorni); un ciclo aperto a mezzanotte viene chiuso a fine giornata;
 *  - avviamento = transizione spento→acceso del compressore; il primo "tempo di spegnimento" del giorno è contato da mezzanotte;
 *  - PLR = P_PDC / P_max disponibile nelle condizioni del minuto; pieno carico se PLR >= 1-eps (eps a passi di 0,02);
 *  - lift (proxy delle pressioni): caldo = T uscita PDC - T esterna; freddo = T esterna - T uscita PDC;
 *  - modelli di danno (D = indice di danno annuo; vita relativa L(V)/L(Vrif) = D(Vrif)/D(V), stessa soglia di guasto):
 *      M0  D0 = N                                   (solo avviamenti, ancorato ai cicli di progetto di Woo e O'Neal 2021)
 *      M1  D1 = ks·N + kp·Hp + Hf                   (relazione_stima_vita_compressore_PDC.pdf)
 *      M2  D2 = ks·Σ[1 + a·e^(-t_off/tauOff) + b·e^(-t_on/tauOn)] + kp·Hp + Hf   (severità dell'avviamento: ipotesi propria)
 *      M3  D3 = ks·N + Σ_minuti PLR^m·(lift/liftRef)^lam /60                        (carico continuo: ipotesi propria)
 *  - ks, kp, a, b, tauOff, tauOn, m, lam, liftRef NON sono misurati: sono parametri di scenario da calibrare.
 * ===================================================================================== */
const VITA_NB=50, VITA_CB=20, VITA_LB=12, VITA_LW=5, VITA_TMAX=180;
const VITA_GG=[31,28,31,30,31,30,31,31,30,31,30,31];
const VITA_MESI=['Gen','Feb','Mar','Apr','Mag','Giu','Lug','Ago','Set','Ott','Nov','Dic'];
const VITA_DEF={eps:0.02,ks:0.05,kp:0.75,a:2,b:1,tauOff:10,tauOn:6,m:2,lam:2,liftRef:40,nProg:80300,anniProg:10};
const VITA_RANGE={ks:[0.01,0.10],kp:[0.5,1.0],a:[0,4],b:[0,3],tauOff:[3,30],tauOn:[3,15],m:[1,3],lam:[1,3],liftRef:[30,50]};

function simulateYear(D,o){
  const agg={vol:o.vol,N:0,onMin:0,Eth:0,Eel:0,ton:[],toff:[],mat:new Float64Array(VITA_CB*VITA_LB),
    monthly:VITA_GG.map(()=>({N:0,onMin:0,Eth:0,Eel:0,plr:new Float64Array(VITA_NB)}))};
  let doy=0;
  for(let mi=0;mi<12;mi++){
    const mo=agg.monthly[mi];
    for(let g=0;g<VITA_GG[mi];g++){
      doy++;
      const r=simulate(D,{vol:o.vol,doy,method:o.method,speed:o.speed,serie:o.serie});
      const base=(doy-1)*24;
      let lastEnd=0,run=0;
      for(let m=0;m<1440;m++){
        if(r.on[m]){
          if(run===0){agg.toff.push(m-lastEnd);agg.N++;mo.N++;}
          run++;
          const Pm=r.Pmax[m],plr=Pm>0?r.Ppdc[m]/Pm:1,Te=D.test[base+Math.floor(m/60)];
          const lift=r.mode[m]==='R'?r.Tout[m]-Te:Te-r.Tout[m];
          mo.plr[Math.min(VITA_NB-1,Math.floor(plr/(1/VITA_NB)+1e-9))]++;
          const c=Math.min(VITA_CB-1,Math.floor(plr/(1/VITA_CB)+1e-9)),l=Math.min(VITA_LB-1,Math.max(0,Math.floor(lift/VITA_LW)));
          agg.mat[c*VITA_LB+l]++;
          mo.onMin++;agg.onMin++;
          mo.Eth+=r.Ppdc[m]/60;mo.Eel+=r.Pel[m]/60;agg.Eth+=r.Ppdc[m]/60;agg.Eel+=r.Pel[m]/60;
        } else if(run>0){agg.ton.push(run);run=0;lastEnd=m;}
      }
      if(run>0)agg.ton.push(run);
    }
  }
  agg.hOff=vitaHist(agg.toff);agg.hOn=vitaHist(agg.ton);
  return agg;
}
/* istogramma 1..180 min + ultima classe (>=181 min, trattata come 200 min): stesso formato del foglio Dati_cicli */
function vitaHist(arr){const h=new Array(VITA_TMAX+1).fill(0);arr.forEach(t=>{h[Math.min(t,VITA_TMAX+1)-1]++;});return h;}
function vitaT(i){return i<VITA_TMAX?i+1:200;}
/* statistiche dei cicli del volume */
function vitaStats(agg){
  const n=agg.ton.length||1;
  return{ONmedio:agg.onMin/n,quota5:agg.ton.filter(t=>t<=5).length/n,perGiorno:agg.N/365,COP:agg.Eel>0?agg.Eth/agg.Eel:0};
}
function vitaHf(plr,eps){let s=0;for(let b=0;b<VITA_NB;b++)if(b/VITA_NB>=1-eps-1e-9)s+=plr[b];return s/60;}
function vitaHours(agg,eps){
  const mensile=agg.monthly.map(mo=>{const Hf=vitaHf(mo.plr,eps),Hon=mo.onMin/60;return{N:mo.N,Hon,Hf,Hp:Hon-Hf,Eth:mo.Eth,Eel:mo.Eel};});
  const Hon=agg.onMin/60,Hf=mensile.reduce((a,x)=>a+x.Hf,0);
  return{Hon,Hf,Hp:Hon-Hf,mensile};
}
function vitaDamage(agg,P,h){
  h=h||vitaHours(agg,P.eps);
  let sOff=0,sOn=0;
  for(let i=0;i<=VITA_TMAX;i++){const t=vitaT(i);sOff+=agg.hOff[i]*Math.exp(-t/P.tauOff);sOn+=agg.hOn[i]*Math.exp(-t/P.tauOn);}
  let s3=0;
  for(let c=0;c<VITA_CB;c++)for(let l=0;l<VITA_LB;l++){const mn=agg.mat[c*VITA_LB+l];if(mn)s3+=mn/60*Math.pow((c+0.5)/VITA_CB,P.m)*Math.pow((l+0.5)*VITA_LW/P.liftRef,P.lam);}
  const N=agg.N;
  return{N,Hon:h.Hon,Hf:h.Hf,Hp:h.Hp,D:[N,P.ks*N+P.kp*h.Hp+h.Hf,P.ks*(N+P.a*sOff+P.b*sOn)+P.kp*h.Hp+h.Hf,P.ks*N+s3]};
}
/* rapporto di vita relativa e allungamento % per ogni volume, rispetto a volRif */
function vitaRisultati(aggs,P,volRif){
  const rows=aggs.map(a=>({vol:a.vol,...vitaDamage(a,P)}));
  const ref=rows.find(r=>r.vol===volRif)||rows[0];
  rows.forEach(r=>{r.R=r.D.map((d,i)=>ref.D[i]/d);r.gain=r.R.map(x=>(x-1)*100);
    r.anniBudget=P.nProg/r.N;r.fraz=r.N*P.anniProg/P.nProg;});
  return rows;
}
function vitaRng(seed){let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296;};}
/* Monte Carlo sui parametri in VITA_RANGE (distribuzione uniforme, seme fisso): percentili 5-50-95 del guadagno % per volume e modello */
function vitaMC(aggs,P,volRif,range,n,seed){
  const rnd=vitaRng(seed||12345),keys=Object.keys(range),hs=aggs.map(a=>vitaHours(a,P.eps));
  const samp=aggs.map(()=>[[],[],[],[]]);
  for(let k=0;k<n;k++){
    const Q=Object.assign({},P);keys.forEach(key=>{Q[key]=range[key][0]+rnd()*(range[key][1]-range[key][0]);});
    const ds=aggs.map((a,i)=>vitaDamage(a,Q,hs[i]).D),ir=aggs.findIndex(a=>a.vol===volRif),ref=ds[Math.max(ir,0)];
    ds.forEach((d,i)=>d.forEach((x,j)=>samp[i][j].push((ref[j]/x-1)*100)));
  }
  const q=(arr,p)=>{const s=arr.slice().sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.max(0,Math.round(p*(s.length-1))))];};
  return aggs.map((a,i)=>samp[i].map(arr=>({p5:q(arr,.05),p50:q(arr,.5),p95:q(arr,.95)})));
}
/* tabelle nello stesso formato dei fogli dati dell'Excel (per incollarle o rigenerare l'Excel) */
function vitaExportTables(aggs){
  const mensile=[],cicli=[],matrice=[];
  aggs.forEach(a=>a.monthly.forEach((mo,i)=>mensile.push([a.vol,i+1,mo.N,mo.onMin,mo.Eth,mo.Eel,...Array.from(mo.plr)])));
  const ho=aggs.map(a=>a.hOff),hn=aggs.map(a=>a.hOn);
  for(let t=1;t<=VITA_TMAX+1;t++)cicli.push([t,...ho.map(h=>h[t-1]),...hn.map(h=>h[t-1])]);
  aggs.forEach(a=>{for(let c=0;c<VITA_CB;c++)matrice.push([a.vol,(c+0.5)/VITA_CB,...Array.from(a.mat.slice(c*VITA_LB,(c+1)*VITA_LB))]);});
  return{volumi:aggs.map(a=>a.vol),mensile,cicli,matrice};
}
if(typeof module!=='undefined') module.exports={simulate,simulateYear,vitaStats,vitaHours,vitaDamage,vitaRisultati,vitaMC,vitaExportTables,VITA_DEF,VITA_RANGE,VITA_MESI,VITA_GG};
