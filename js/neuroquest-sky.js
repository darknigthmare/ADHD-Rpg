/*
 * NeuroQuest - rendu temps reel de l'arene (WebGL2, sans dependance).
 *
 * 1. Simulation pure (sunState, weatherState, moonPhase) : testee par tools/test-sky.mjs.
 * 2. Passe ciel basse resolution : atmosphere + nuages volumetriques raymarches,
 *    accumulation temporelle.
 * 3. Passe scene : decor, lumiere indirecte estimee via les mipmaps du decor,
 *    reflets, brouillard, precipitations.
 *
 * Sans WebGL2 (ou en mode calme), le decor CSS d'origine reste affiche.
 */
(function (root) {
  "use strict";

  // ---------------------------------------------------------------- simulation

  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const HOUR = 3600000;
  const LATITUDE = 47 * Math.PI / 180; // shortcut: latitude fixe (aucune geolocalisation demandee)

  function hash(n) {
    let h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function noise(x, seed) {
    const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
    return hash(i + seed * 7919) * (1 - u) + hash(i + 1 + seed * 7919) * u;
  }

  function dayOfYear(date) {
    return Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 1)) / 86400000) + 1;
  }

  function solarHour(date) {
    // Heure standard : le soleil ignore l'heure d'ete.
    const std = Math.max(new Date(date.getFullYear(), 0, 1).getTimezoneOffset(), new Date(date.getFullYear(), 6, 1).getTimezoneOffset());
    return (date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600 - (std - date.getTimezoneOffset()) / 60 + 24) % 24;
  }

  // elevation : sinus de la hauteur du soleil. progress : 0 au lever, 1 au coucher
  // (ou, la nuit, du coucher au lever suivant).
  function sunState(date) {
    const hour = solarHour(date);
    const decl = -0.4093 * Math.cos(2 * Math.PI * (dayOfYear(date) + 10) / 365);
    const elevation = Math.sin(LATITUDE) * Math.sin(decl) + Math.cos(LATITUDE) * Math.cos(decl) * Math.cos((hour - 12) * Math.PI / 12);
    const half = Math.acos(clamp(-Math.tan(LATITUDE) * Math.tan(decl), -1, 1)) * 12 / Math.PI;
    const isDay = elevation > 0;
    const progress = isDay
      ? (hour - (12 - half)) / (2 * half)
      : ((hour - (12 + half) + 24) % 24) / (24 - 2 * half);
    return { elevation, isDay, progress: clamp(progress), hour };
  }

  // 0 nouvelle lune, 0.5 pleine lune.
  function moonPhase(date) {
    const p = ((date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000 / 29.530588853) % 1;
    return (p + 1) % 1;
  }

  function instantRain(ms) {
    const h = ms / HOUR;
    const front = noise(h / 5, 1) * 0.72 + noise(h / 1.3, 2) * 0.28;
    return { front, rain: smooth(0.62, 0.8, front) * (0.55 + 0.45 * noise(h * 6, 3)) };
  }

  // Meteo continue et deterministe : meme heure, meme meteo, donc aucun saut
  // entre deux rendus ou apres un rechargement.
  function weatherState(date) {
    const ms = date.getTime(), h = ms / HOUR;
    const { front, rain } = instantRain(ms);
    const { hour } = sunState(date);
    const temperature = 11 - 9.5 * Math.cos(2 * Math.PI * (dayOfYear(date) - 20) / 365)
      + 4 * Math.cos((hour - 15) * Math.PI / 12) + (noise(h / 30, 4) - 0.5) * 8 - rain * 2;
    // Le sol garde la memoire des precipitations de la derniere heure.
    let wetness = rain;
    for (let m = 5; m <= 60; m += 5) wetness = Math.max(wetness, instantRain(ms - m * 60000).rain * (1 - m / 60));
    const cold = smooth(2, 0, temperature);
    const dawn = Math.exp(-Math.pow((hour - 7) / 2, 2));
    return {
      cover: clamp(0.18 + smooth(0.25, 0.72, front) * 0.8),
      rain: rain * (1 - cold),
      snow: rain * cold,
      wetness: wetness * (1 - cold),
      snowCover: smooth(0, 0.35, wetness) * cold,
      fog: clamp(0.04 + dawn * noise(h / 9, 5) * 0.7 + rain * 0.35),
      wind: 0.25 + noise(h / 2, 6) * 0.5 + rain * 0.5,
      storm: smooth(0.78, 0.88, front) * smooth(8, 14, temperature),
      temperature
    };
  }

  // Couleurs de lumiere selon la hauteur du soleil (espace lineaire).
  function skyPalette(sun, weather, tint) {
    const e = sun.elevation;
    const day = smooth(-0.02, 0.28, e), night = smooth(0.0, -0.16, e);
    const dusk = clamp(1 - day - night) + (1 - smooth(0.05, 0.3, Math.abs(e))) * 0.35;
    const mixSky = (n, d, s) => lerp3(lerp3(n, d, day), s, clamp(dusk));
    let zenith = mixSky([0.006, 0.010, 0.032], [0.022, 0.115, 0.46], [0.09, 0.10, 0.27]);
    let horizon = mixSky([0.020, 0.030, 0.070], [0.26, 0.47, 0.76], [0.85, 0.34, 0.15]);
    // Extinction atmospherique : plus le soleil est bas, plus il rougit.
    const mass = 1 / Math.max(0.06, e + 0.05);
    let key = e > -0.05
      ? [0.05, 0.13, 0.30].map(b => 2.6 * Math.exp(-b * mass * 0.42) * smooth(-0.05, 0.06, e))
      : [0.10, 0.14, 0.24];
    const overcast = smooth(0.45, 1, weather.cover) * 0.85;
    const grey = c => { const l = (c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15) * (0.85 - 0.3 * weather.storm); return [l * 0.95, l, l * 1.07]; };
    zenith = lerp3(zenith, grey(lerp3(zenith, horizon, 0.45)), overcast);
    horizon = lerp3(horizon, grey(horizon), overcast);
    key = key.map(v => v * (1 - overcast * 0.8));
    const paint = c => c.map((v, i) => v * tint[i]);
    // Le decor peint contient deja sa lumiere : light est un gain relatif, plancher lisible la nuit.
    const light = lerp3(lerp3([0.24, 0.30, 0.50], [1.0, 1.0, 1.0], day), [0.92, 0.62, 0.50], clamp(dusk) * 0.8)
      .map(v => v * (1 - overcast * 0.35));
    return { zenith: paint(zenith), horizon: paint(horizon), key: paint(key), light, night };
  }

  const api = { sunState, moonPhase, weatherState, skyPalette };
  if (typeof document === "undefined") { root.NeuroQuestSky = api; return; }

  // ------------------------------------------------------------------- scenes

  const LAYERS = "assets/backgrounds/layers/";
  const PREMIUM = "assets/backgrounds/premium/";
  const THEMES = {
    medieval: { tint: [1, 1, 1] },
    horror: { fire: [0.1, 1, 0.75], tint: [1.0, 0.82, 0.80], haze: 0.5 },
    zombie: { tint: [0.96, 1.0, 0.80], city: 1 },
    cyberpunk: { fire: [1, 0.15, 0.5], soil: [0.09, 0.09, 0.12], tint: [0.95, 0.80, 1.25], city: 1, haze: 0.5 },
    scifi: { fire: [0.2, 0.6, 1], tint: [0.72, 0.95, 1.2], haze: 0.4 },
    noir: { soil: [0.10, 0.10, 0.10], tint: [0.86, 0.86, 0.90], city: 1, haze: 0.6 },
    inferno: { soil: [0.10, 0.06, 0.05], tint: [1, 1, 1], hell: true, haze: 0.45 },
    arcane: { tint: [1.05, 0.85, 1.25] },
    stargate: { soil: [0.34, 0.24, 0.13], tint: [1.1, 0.98, 0.82], dry: true },
    sartorius: { tint: [1, 1, 1], haze: 0.05 }
  };

  // kind 0 : salle (fond + sol) ; 1 : camp procedural ; 2 : tableau exterieur complet.
  // window : portion verticale du tableau ; horizon : position a l'ecran.
  function resolveScene(theme, biome) {
    const name = THEMES[theme] ? theme : "medieval";
    if (biome === "camp") return { id: `camp-${name}`, theme: name, kind: 1, horizon: 0.6, outdoor: true };
    if (name === "medieval" && PAINTED[biome]) {
      return { id: `painted-${biome}`, theme: name, kind: 2, outdoor: true, back: `${PREMIUM}${biome}.webp`, mask: `${PREMIUM}${biome}-sky.png`, ...PAINTED[biome] };
    }
    const scene = { id: `hall-${name}`, theme: name, kind: 0, horizon: 0.62, back: `${LAYERS}${name}/back.webp`, floor: `${LAYERS}${name}/floor.webp` };
    if (name === "zombie") Object.assign(scene, { mask: `${LAYERS}zombie/sky.png`, outdoor: true, window: [0.12, 0.6], gain: 1.25 });
    if (name === "cyberpunk") scene.floorEnd = 0.86; // le bas de l'image source contient des fragments d'objets
    if (name === "inferno") Object.assign(scene, { mask: `${LAYERS}inferno/sky.png` });
    return scene;
  }
  const PAINTED = {
    forest: { window: [0.2, 0.68], horizon: 0.74, gain: 1 },
    ruins: { window: [0.12, 0.7], horizon: 0.72, gain: 1.05 },
    cemetery: { window: [0.08, 0.9], horizon: 0.72, gain: 2.3 }
  };

  // ------------------------------------------------------------------ shaders

  const VERTEX = `#version 300 es
  void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.); gl_Position=vec4(p,0.,1.); }`;

  const COMMON = `#version 300 es
  precision highp float; precision highp sampler3D;
  out vec4 o;
  uniform vec2 uRes; uniform float uTime, uHorizon, uFlash, uBolt, uNight, uCover, uStorm, uWind;
  uniform vec3 uZenith, uHor, uKey, uSun;
  float h1(float n){ return fract(sin(n*127.1)*43758.5453); }
  float h2(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*37.); }
  float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ return vn(p)*.55+vn(p*2.1+7.)*.28+vn(p*4.3+3.)*.17; }
  vec3 tone(vec3 c){ c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); return pow(clamp(c,0.,1.),vec3(1./2.2)); }
  vec3 lin(vec3 c){ return pow(c,vec3(2.2)); }
  `;

  const SKY = COMMON + `
  uniform sampler3D uNoise; uniform sampler2D uPrev; uniform float uBlend, uHell; uniform int uSteps; uniform float uFrame;
  const float BASE=1.2;
  float density(vec3 p, bool fine){
    float top=mix(2.3,3.6,uStorm), h=(p.y-BASE)/(top-BASE);
    if(h<0.||h>1.) return 0.;
    vec3 q=p*.105+vec3(uTime*.0011*(uWind+.3),0.,uTime*.0003);
    float n=texture(uNoise,q).r*.62+texture(uNoise,q*2.63+.37).r*.38;
    // Base plate, sommet bourgeonnant : profil de cumulus.
    float shape=smoothstep(0.,.10,h)*(1.-smoothstep(.35,1.,h)*.85);
    float d=n*shape-mix(.60,.24,uCover);
    if(d<=0.) return 0.;
    if(fine) d-=texture(uNoise,q*7.1+vec3(0.,uTime*.0012,0.)).g*.16*(1.-smoothstep(0.,.3,d));
    return clamp(d*4.,0.,1.);
  }
  void main(){
    vec2 uv=gl_FragCoord.xy/uRes; // y=0 : horizon, y=1 : haut du cadre
    vec3 d=normalize(vec3((uv.x-.5)*2.4, uv.y*.62+.012, 1.));
    float e=uv.y, mu=max(dot(d,uSun),0.);
    vec3 col=mix(uHor,uZenith,pow(e,.55));
    col+=uKey*(pow(mu,10.)*.10+pow(mu,90.)*.22)*(1.-uCover*.7);
    if(uHell>.5) col+=vec3(.35,.05,.0)*pow(1.-e,2.)*(.7+.3*fbm(vec2(uv.x*6.,uTime*.15)));
    float T=1.; vec3 L=vec3(0.);
    float top=mix(2.3,3.6,uStorm), t0=BASE/d.y, t1=min(top/d.y,t0+9.);
    if(t0<34.){
      float g=.62, ph=(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5)*.25+.35;
      float dt=(t1-t0)/float(uSteps);
      float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+uFrame*.618034);
      float t=t0+dt*j;
      vec3 amb=mix(uHor,uZenith,.5)*.72+.003;
      for(int i=0;i<uSteps;i++){
        vec3 p=d*t; float s=density(p,true);
        if(s>.005){
          float od=0.; for(int k=1;k<=4;k++) od+=density(p+uSun*(.10*float(k*k)*.55+.05),false)*.10*float(k);
          float h=clamp((p.y-BASE)/(top-BASE),0.,1.);
          // Beer-Lambert + approximation de diffusion multiple + effet poudre.
          float beer=max(exp(-od*9.),.22*exp(-od*1.8)), powder=1.-.55*exp(-s*5.);
          vec3 S=uKey*beer*powder*ph*1.5+amb*(.25+.75*h);
          S+=vec3(.7,.8,1.)*uFlash*2.2*exp(-8.*abs(uv.x-uBolt));
          float a=exp(-s*dt*3.2);
          vec3 lit=mix(S,col,1.-exp(-max(t-4.,0.)*.035)); // perspective aerienne
          L+=T*(1.-a)*lit; T*=a; if(T<.02) break;
        }
        t+=dt;
      }
      float fade=smoothstep(34.,18.,t0); L*=fade; T=mix(1.,T,fade);
    }
    vec4 now=vec4(sqrt(clamp((col*T+L)*.5,0.,1.)),T);
    now+=(h2(gl_FragCoord.xy+uFrame)-.5)/255.;
    o=mix(texture(uPrev,uv),now,uBlend);
  }`;

  const SCENE = COMMON + `
  uniform sampler2D uSky, uBack, uFloor, uMask;
  uniform vec4 uBackRect, uFloorRect; uniform int uKind;
  uniform vec3 uLight, uAccent, uFire, uSoil; uniform float uBare;
  uniform float uHasMask, uOutdoor, uGain, uHaze, uWet, uSnowCover, uRain, uSnow, uAsh, uFog, uMoon, uCity, uFade, uMotion, uHell;
  uniform vec2 uSunPos;
  float aspect;
  vec3 skyRaw(vec2 s){ float y=clamp((uHorizon-s.y)/uHorizon,0.,1.); vec3 c=texture(uSky,vec2(s.x,y)).rgb; return c*c*2.; }
  float skyT(vec2 s){ return texture(uSky,vec2(s.x,clamp((uHorizon-s.y)/uHorizon,0.,1.))).a; }
  vec3 stars(vec2 s){
    vec2 p=s*vec2(aspect,1.)*46., i=floor(p); float r=h2(i);
    vec2 c=vec2(h2(i+3.1),h2(i+9.7))*.7+.15; float tw=.7+.3*sin(uTime*1.7*uMotion+r*80.);
    return mix(vec3(.75,.85,1.),vec3(1.,.88,.7),h2(i+5.))*smoothstep(.085,.0,length(fract(p)-c))*step(.80,r)*tw*(.35+r*.65);
  }
  vec3 sky(vec2 s){
    vec3 c=skyRaw(s); float T=skyT(s);
    vec2 q=(s-uSunPos)*vec2(aspect,1.); float r=length(q);
    if(uHell<.5){
      if(uNight>.4){
        c+=stars(s)*uNight*T*smoothstep(.02,.35,(uHorizon-s.y));
        float R=.058, a=uMoon*6.2831853;
        if(r<R){ vec3 n=vec3(q/R,sqrt(max(0.,1.-dot(q,q)/(R*R)))); // phase reelle eclairee sur une sphere
          float lit=smoothstep(-.06,.12,dot(n,vec3(sin(a),0.,-cos(a))));
          float mare=.72+.28*vn(q*70.+4.);
          c=mix(c,vec3(.95,.93,.84)*(lit*mare*.95+.025),smoothstep(R,R*.93,r)*T); }
        c+=vec3(.30,.36,.52)*.16*exp(-r*7.)*(.3+T)*sin(uMoon*3.1415927);
      } else c+=uKey*(smoothstep(.052,.044,r)*5.*smoothstep(.9,.6,uCover)+exp(-r*9.)*.16)*T;
    }
    if(uFlash>.01){ // eclair ramifie
      float y=s.y/uHorizon, x=uBolt+(fbm(vec2(y*5.,uBolt*90.))-.5)*.10+(vn(vec2(y*26.,uBolt*31.))-.5)*.018;
      float w=abs(s.x-x)*aspect; c+=vec3(.75,.82,1.)*uFlash*(smoothstep(.012,.0,w)*3.+exp(-w*16.)*.25)*step(y,.98);
    }
    return c;
  }
  // Rayons crepusculaires : la transmittance des nuages est integree vers l'astre.
  float shafts(vec2 s){ vec2 st=(uSunPos-s)/12.; float a=0.; for(int i=1;i<=12;i++) a+=smoothstep(.25,.95,skyT(s+st*float(i))); return a/12.; }
  float ridge(float x,float f,float a,float seed){ return (fbm(vec2(x*f+seed,seed))-.35)*a; }
  vec3 camp(vec2 s, out float depth){
    float x=(s.x-.5)*aspect, y=uHorizon-s.y; depth=1.;
    vec3 c=sky(s), air=mix(uHor,uZenith,.2), nightCol=uLight*vec3(.05,.065,.06);
    float m=ridge(x,1.1,.42,3.)+.05; // montagnes
    if(y<m){ depth=.9; float sn=smoothstep(.10,.17,y+vn(vec2(x*40.,y*60.))*.035);
      c=mix(mix(uLight*vec3(.10,.12,.15),uLight*vec3(.5,.54,.6),sn*.75),air,.62); }
    m=ridge(x,2.3,.20,11.)+.035; if(y<m){ depth=.7; c=mix(uLight*vec3(.05,.075,.055),air,.36); }
    if(uCity>.5){
      float bx=floor(x*13.), bh=.05+h1(bx)*.17*(.6+.4*vn(vec2(bx*.3,2.)));
      if(y<bh){ depth=.5; c=mix(uLight*vec3(.035,.04,.05),air,.22);
        vec2 w=vec2(fract(x*13.)*5.,y*85.), wi=floor(w); float on=step(.70,h2(wi+bx*7.));
        vec2 wf=fract(w); on*=step(.25,wf.x)*step(wf.x,.75)*step(.3,wf.y)*step(wf.y,.8)*step(y,bh-.012);
        c+=mix(vec3(1.,.62,.25),uAccent,step(.6,h1(wi.x+bx*3.)))*on*(.10+.65*uNight); }
    } else if(uBare<.5||uHell>.5) for(int l=0;l<2;l++){ // deux rideaux de sapins, sauf dans le desert
      float f=l==0?17.:10., i=floor(x*f), fx=abs(fract(x*f)-.5)*2., r=h1(i+float(l)*50.);
      float edge=l==0?0.:smoothstep(.55,1.5,abs(x));
      float H=(l==0?.10:.24*edge)*(.55+.45*r), k=clamp(y/max(H,.001),0.,1.);
      float width=(1.-k)*(.72+.28*(1.-fract(k*6.)));
      if(H>.02&&y<H&&fx<width){ depth=l==0?.5:.25; c=mix(nightCol*(1.1+.5*(1.-fx)),air,l==0?.18:.05);
        c=mix(c,uLight*.55,uSnowCover*.42*smoothstep(.2,.9,fract(k*6.)+vn(vec2(x*160.,y*90.))*.4)); }
    }
    if(y<0.){ // prairie en perspective, eclairee par le feu
      float z=.055/(-y+.012); vec2 g=vec2(x*z*2.2,z*5.); depth=clamp(z*.32,0.,1.);
      float n=fbm(g*3.), blades=vn(vec2(x*150.,s.y*46.))*.5+vn(vec2(x*70.,s.y*30.))*.5;
      vec3 grass=mix(vec3(.045,.105,.018),vec3(.130,.200,.040),n)*(.65+.6*blades);
      grass=mix(grass,uSoil*(.7+.6*n)*(.85+.3*blades),uBare);
      vec3 dirt=vec3(.15,.105,.065)*(.75+.5*n);
      vec2 fp=vec2((s.x-.5)*aspect,(s.y-.84)*3.4); float fd=length(fp);
      grass=mix(grass,dirt,smoothstep(.75,.15,fd+n*.35));
      grass=mix(grass,vec3(.72,.77,.85),uSnowCover*smoothstep(.2,.55,n+uSnowCover*.4)*smoothstep(.25,.7,fd));
      float fl=1.+uMotion*(.18*sin(uTime*9.)+.12*sin(uTime*23.+1.)+.2*(vn(vec2(uTime*5.,1.))-.5));
      c=grass*(uLight*.95)+grass*uFire*2.6*fl*exp(-fd*2.1)*(.35+.65*max(uNight,uCover*.4));
    }
    return c;
  }
  vec3 rainfall(vec2 s){
    float a=0.; for(int i=0;i<3;i++){ float f=float(i), k=26.+f*22.;
      vec2 p=vec2(s.x*aspect+s.y*(.10+uWind*.16),s.y); float cx=floor(p.x*k), r=h1(cx+f*71.);
      float y=fract(p.y*(1.1+f*.5)-uTime*(2.5-f*.45)*(.85+r*.3)+r*9.);
      float w=abs(fract(p.x*k)-.5); a+=smoothstep(.10,.0,w)*smoothstep(.80,.99,y)*step(1.-uRain*.75,h1(cx*1.7+f*13.))*(.34-f*.08); }
    return (uHor*.8+uLight*.22+uFlash*.5)*a;
  }
  float flakes(vec2 s,float up,float amount){
    float a=0.; for(int i=0;i<4;i++){ float f=float(i), k=9.+f*6.;
      vec2 p=vec2(s.x*aspect,s.y)*k; p.y-=up*uTime*(1.5+f*.25)*(k*.055); p.x-=uTime*(uWind-.1)*.9;
      vec2 c=floor(p); float r=h2(c+f*19.); vec2 q=fract(p)-.5-vec2(sin(uTime*1.1+r*40.),cos(uTime*.8+r*20.))*.26;
      a+=smoothstep(.10-f*.01,.02,length(q))*step(1.-amount*.55,r)*(.95-f*.16); }
    return a;
  }
  void main(){
    aspect=uRes.x/uRes.y; vec2 s=gl_FragCoord.xy/uRes; s.y=1.-s.y;
    float ground=smoothstep(uHorizon-.004,uHorizon+.004,s.y), depth=1.-ground*smoothstep(uHorizon,1.,s.y), isSky=0.;
    vec3 c;
    if(uKind==1){ c=camp(s,depth); isSky=step(.95,depth); }
    else {
      float bottom=uKind==0?.68:1.;
      vec2 uv=uBackRect.xy+vec2(s.x,s.y/bottom)*uBackRect.zw;
      vec3 art=lin(texture(uBack,uv).rgb); isSky=texture(uMask,uv).r*uHasMask;
      if(uKind==0&&s.y>uHorizon){ isSky=0.;
        vec2 fv=uFloorRect.xy+vec2(s.x,(s.y-uHorizon)/(1.-uHorizon))*uFloorRect.zw; art=lin(texture(uFloor,fv).rgb); }
      if(uOutdoor>.5){
        float m=max(art.r,max(art.g,art.b)); vec3 lamp=art*smoothstep(.25,.7,m)*smoothstep(.12,.4,art.r-art.b)*uNight;
        // Ombres des nuages au sol, dans le meme vent que le ciel.
        float shade=1.-.30*(1.-uNight)*smoothstep(.45,.7,fbm(vec2(s.x*aspect*.7-uTime*.02*uWind,s.y*3.)))*(1.-uCover*.7);
        c=art*uGain*uLight*shade+lamp*.9;
      } else {
        // Lumiere indirecte : les mips du decor donnent la radiance floue autour du pixel.
        vec3 local=lin(textureLod(uBack,uv,4.).rgb), wide=lin(textureLod(uBack,uv,6.).rgb);
        float m=max(art.r,max(art.g,art.b)), emit=smoothstep(.30,.75,m)*(1.-ground);
        float fl=1.+uMotion*.30*(vn(vec2(uTime*3.2,floor(uv.x*22.)))-.5);
        c=art*(1.+emit*.55*fl)+local*.30*fl+art*wide*2.2;
        if(ground>.5){
          float dy=(s.y-uHorizon)/(1.-uHorizon); vec2 b=vec2(s.x,1.-dy*.85); b.x+=(vn(vec2(s.x*90.,s.y*140.))-.5)*.006;
          vec2 bv=uBackRect.xy+b*uBackRect.zw;
          vec3 refl=lin(textureLod(uBack,bv,2.2+dy*2.).rgb), bounce=lin(textureLod(uBack,vec2(bv.x,uBackRect.y+uBackRect.w*.55),5.5).rgb);
          c=art*(.85+bounce*5.)+refl*(.34-.20*dy)*fl+bounce*.10;
        }
        c=mix(c,art,smoothstep(.12,.5,dot(wide,vec3(.33)))*.8); // piece deja tres eclairee : pas de surexposition
        // Brume volumetrique : diffuse la lumiere locale, jamais une couleur arbitraire.
        float hz=fbm(vec2(s.x*aspect*1.6+uTime*.05,s.y*3.-uTime*.02))*smoothstep(.15,.85,s.y);
        c=mix(c,wide*1.5+local*.4,hz*uHaze*.55);
        c+=(local+wide)*smoothstep(.93,1.,vn(vec2(s.x*aspect*60.+uTime*.6,s.y*60.-uTime*.9)))*.7*uMotion;
      }
      if(isSky>.003) c=mix(c,sky(s),isSky);
    }
    if(uOutdoor>.5){
      if(ground>.5){
        float z=.06/(s.y-uHorizon+.02); vec2 g=vec2((s.x-.5)*aspect*z*3.,z*6.);
        c*=1.-.38*uWet;
        float puddle=smoothstep(.50,.62,fbm(vec2(g.x*2.6,s.y*20.)))*smoothstep(.15,.7,uWet)*smoothstep(uHorizon+.03,uHorizon+.14,s.y);
        vec2 rs=vec2(s.x+(vn(g*9.+uTime*2.)-.5)*.012*uRain,uHorizon-(s.y-uHorizon)*1.1);
        c=mix(c,skyRaw(rs)*.8,puddle*.62);
        if(uKind!=1) c=mix(c,uLight*vec3(.68,.73,.82),uSnowCover*.8*smoothstep(.25,.6,fbm(g)));
        // Impacts de gouttes
        vec2 q=vec2(s.x*aspect,s.y)*vec2(34.,58.), i=floor(q); float r=h2(i), ph=fract(uTime*2.2+r);
        c+=uLight*.4*uRain*step(1.-uRain*.6,h2(i+2.))*smoothstep(.10,.0,abs(length((fract(q)-.5)*vec2(1.,1.5))-ph*.38))*(1.-ph);
      }
      float sh=shafts(s); c+=uKey*sh*.10*exp(-2.2*length((s-uSunPos)*vec2(aspect*.45,1.)))*(1.-uCover*.6);
      float bank=.65+.7*fbm(vec2(s.x*aspect*1.3-uTime*.03,s.y*4.)), low=smoothstep(.15,uHorizon,s.y);
      float f=1.-exp(-uFog*1.5*bank*low*mix(.12,1.,depth)*(1.-isSky*.55));
      c=mix(c,mix(uHor,uLight*.35,.35)*.9,f);
      c+=uFlash*vec3(.10,.12,.17);
      if(uRain>.01) c+=rainfall(s);
      if(uSnow>.01) c=mix(c,uLight*1.05,min(1.,flakes(s,1.,uSnow))*.85);
    }
    if(uAsh>.01){ float a=flakes(s,-.7,uAsh); c+=vec3(1.,.28,.05)*a*(.5+.5*sin(uTime*5.+s.x*90.)); }
    c*=1.-.35*exp(-abs(s.y-uHorizon)*55.)*(uKind==0?1.:0.); // occlusion au contact mur/sol
    c=tone(c*1.12);
    vec2 v=s-.5; c*=1.-dot(v,v)*.42;
    o=vec4((c+(h2(gl_FragCoord.xy+fract(uTime))-.5)/160.)*uFade,1.);
  }`;

  // ------------------------------------------------------------------- moteur

  // LOD de rendu : resolution, pas de raymarching, echelle de la passe ciel.
  const TIERS = [
    { scale: 1, steps: 40, sky: 0.5 },
    { scale: 0.75, steps: 26, sky: 0.4 },
    { scale: 0.5, steps: 16, sky: 0.34 }
  ];
  const FRAME_MS = 1000 / 30;
  const MAX_TEXTURES = 8;

  let gl, arena, canvas, programs, noiseTex, blankTex, vao;
  let targets = [], history = 0, frame = 0;
  let tier = 0, frozen = false, failed = false;
  let scene = null, wanted = null, request = { enabled: false };
  let visible = true, raf = 0, stillTimer = 0, last = 0, clock = 0, sceneStart = 0, slow = 0, samples = 0;
  let bolt = { at: 6, x: 0.3 };
  const textures = new Map();

  function compile(fragment) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    const uniforms = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const info = gl.getActiveUniform(program, i);
      uniforms[info.name] = { at: gl.getUniformLocation(program, info.name), type: info.type };
    }
    return { program, uniforms };
  }

  function setUniforms({ uniforms }, values) {
    for (const [name, value] of Object.entries(values)) {
      const u = uniforms[name];
      if (!u) continue;
      if (u.type === gl.FLOAT) gl.uniform1f(u.at, value);
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.at, value);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.at, value);
      else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.at, value);
      else gl.uniform1i(u.at, value);
    }
  }

  // Bruit 3D 32^3 repetable : R = Perlin-Worley (forme), G = Worley fin (erosion).
  function buildNoise() {
    const N = 32, data = new Uint8Array(N * N * N * 2);
    const cell = (x, y, z, s) => hash(x + y * 57 + z * 3251 + s * 100003);
    const wrap = (v, n) => ((v % n) + n) % n;
    const worley = (x, y, z, n, s) => {
      const X = x * n, Y = y * n, Z = z * n, a = Math.floor(X), b = Math.floor(Y), c = Math.floor(Z);
      let best = 9;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
        const p = wrap(a + i, n), q = wrap(b + j, n), r = wrap(c + k, n);
        const dx = a + i + cell(p, q, r, s) - X, dy = b + j + cell(p, q, r, s + 1) - Y, dz = c + k + cell(p, q, r, s + 2) - Z;
        best = Math.min(best, dx * dx + dy * dy + dz * dz);
      }
      return 1 - Math.min(1, Math.sqrt(best));
    };
    const value = (x, y, z, n, s) => {
      const X = x * n, Y = y * n, Z = z * n, a = Math.floor(X), b = Math.floor(Y), c = Math.floor(Z);
      const f = t => t * t * (3 - 2 * t), u = f(X - a), v = f(Y - b), w = f(Z - c);
      let sum = 0;
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) {
        sum += cell(wrap(a + i, n), wrap(b + j, n), wrap(c + k, n), s) * (i ? u : 1 - u) * (j ? v : 1 - v) * (k ? w : 1 - w);
      }
      return sum;
    };
    let at = 0;
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const X = x / N, Y = y / N, Z = z / N;
      const w = worley(X, Y, Z, 4, 10) * 0.65 + worley(X, Y, Z, 8, 20) * 0.35;
      data[at++] = 255 * clamp(value(X, Y, Z, 4, 1) * 0.5 + w * 0.6);
      data[at++] = 255 * clamp(1 - worley(X, Y, Z, 8, 30));
    }
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, N, N, N, 0, gl.RG, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    return texture;
  }

  function setup() {
    arena = document.getElementById("battle-viewport");
    canvas = document.createElement("canvas");
    canvas.className = "battle-sky-canvas";
    canvas.setAttribute("aria-hidden", "true");
    gl = arena && canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
    if (!gl) throw new Error("WebGL2 indisponible");
    programs = { sky: compile(SKY), scene: compile(SCENE) };
    noiseTex = buildNoise();
    blankTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, blankTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    arena.prepend(canvas);
    canvas.addEventListener("webglcontextlost", () => fallBack(new Error("contexte WebGL perdu")));
    new IntersectionObserver(entries => { visible = entries[entries.length - 1].isIntersecting; schedule(); }).observe(arena);
    // La mise en page change la taille sans passer par renderBattleArena (arene compacte, rotation).
    new ResizeObserver(() => { if (isStill()) schedule(); }).observe(arena);
    document.addEventListener("visibilitychange", schedule);
    root.matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", schedule);
  }

  function fallBack(error) {
    failed = true;
    root.cancelAnimationFrame(raf);
    root.clearTimeout(stillTimer);
    raf = 0;
    show(false);
    console.info("[NeuroQuest] Rendu avance indisponible, decor simple conserve :", error.message);
  }

  function show(on) {
    if (!arena) return;
    arena.classList.toggle("sky-on", on);
    arena.classList.toggle("sky-no-props", on && scene.kind === 2);
  }

  // Streaming : une scene n'est chargee qu'a l'usage, l'ancienne reste affichee
  // jusqu'a ce que la nouvelle soit prete, et les plus anciennes sont liberees.
  async function loadTexture(url) {
    if (textures.has(url)) {
      const hit = textures.get(url);
      textures.delete(url);
      textures.set(url, hit);
      return hit;
    }
    const image = new Image();
    image.src = url;
    await image.decode();
    if (textures.has(url)) return textures.get(url);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const entry = { texture, width: image.naturalWidth, height: image.naturalHeight };
    textures.set(url, entry);
    return entry;
  }

  function evictTextures() {
    const used = new Set([scene.back, scene.floor, scene.mask]);
    for (const [url, entry] of textures) {
      if (textures.size <= MAX_TEXTURES) break;
      if (used.has(url)) continue;
      gl.deleteTexture(entry.texture);
      textures.delete(url);
    }
  }

  async function loadScene(next) {
    wanted = next.id;
    try {
      const [back, floor, mask] = await Promise.all([next.back, next.floor, next.mask].map(url => url && loadTexture(url)));
      if (wanted !== next.id || failed) return;
      scene = { ...next, tex: { back, floor, mask } };
      evictTextures();
      sceneStart = clock;
      frame = 0; // l'historique temporel appartient a l'ancienne scene
      if (request.enabled) show(true);
      schedule();
    } catch (error) {
      if (wanted === next.id) fallBack(error); // inclut file:// (textures interdites)
    }
  }

  function resizeTargets(width, height) {
    if (targets.length && targets[0].width === width && targets[0].height === height) return;
    targets.forEach(t => { gl.deleteTexture(t.texture); gl.deleteFramebuffer(t.buffer); });
    targets = [0, 1].map(() => {
      const texture = gl.createTexture(), buffer = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { texture, buffer, width, height };
    });
    frame = 0;
  }

  function bind(unit, target, texture) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, texture);
  }

  // Equivalent de background-size: cover. window force la bande verticale visible.
  function coverRect(tex, aspect, window, end) {
    if (!tex) return [0, 0, 1, 1];
    const ratio = tex.width / tex.height;
    let w = 1, h = ratio / aspect, y;
    if (window) {
      h = window[1] - window[0];
      // Au plus 30 % de compression verticale ; au-dela on recadre en largeur.
      w = Math.min(1, h * aspect / ratio);
      y = window[0];
    } else {
      if (h > 1) { w = 1 / h; h = 1; }
      y = end ? Math.max(0, end - h) : (1 - h) / 2;
    }
    return [(1 - w) / 2, y, w, h];
  }

  function currentEnvironment() {
    const date = api.override?.date || new Date();
    const sun = sunState(date);
    const theme = THEMES[scene.theme];
    let weather = { ...weatherState(date), ...api.override?.weather };
    if (theme.dry) weather = { ...weather, fog: weather.fog + weather.rain * 0.5, rain: 0, snow: 0, wetness: 0, snowCover: 0, storm: 0 };
    let palette = skyPalette(sun, weather, theme.tint);
    if (theme.hell) {
      weather = { ...weather, cover: 0.62, rain: 0, snow: 0, wetness: 0, snowCover: 0, storm: 0, fog: 0.12, ash: 0.7 };
      palette = { zenith: [0.05, 0.004, 0.004], horizon: [0.42, 0.06, 0.012], key: [1.5, 0.30, 0.05], light: [0.75, 0.36, 0.27], night: 1 };
    }
    return { date, sun, weather, palette, theme };
  }

  function updateBolt(storm) {
    if (!scene.outdoor || storm < 0.05 || isStill()) return 0;
    // Un seul eclair a decroissance douce, au plus un toutes les 9 s (photosensibilite).
    if (clock > bolt.at + 1.2) bolt = { at: clock + 9 + Math.random() * 14, x: 0.12 + Math.random() * 0.6 };
    const age = clock - bolt.at;
    return age < 0 ? 0 : smooth(0, 0.06, age) * Math.exp(-age * 4.5) * storm;
  }

  function draw() {
    const box = { width: arena.clientWidth, height: arena.clientHeight };
    if (!box.width || !box.height) return;
    const lod = TIERS[tier];
    const ratio = Math.min(root.devicePixelRatio || 1, 1.5) * lod.scale;
    const width = Math.max(2, Math.round(box.width * ratio)), height = Math.max(2, Math.round(box.height * ratio));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }

    const { date, sun, weather, palette, theme } = currentEnvironment();
    const still = isStill();
    const flash = updateBolt(weather.storm);
    // L'astre va de gauche a droite sans passer sous le minuteur Focus ; son altitude est comprimee pour rester visible.
    const sunPos = [0.06 + 0.6 * sun.progress, scene.horizon * (0.95 - 0.72 * Math.sin(Math.PI * sun.progress))];
    const e = (scene.horizon - sunPos[1]) / scene.horizon;
    const dir = [(sunPos[0] - 0.5) * 2.4, e * 0.62 + 0.012, 1], len = Math.hypot(...dir);
    const shared = {
      uTime: clock, uHorizon: scene.horizon, uFlash: flash, uBolt: bolt.x, uNight: palette.night,
      uCover: weather.cover, uStorm: weather.storm, uWind: weather.wind,
      uZenith: palette.zenith, uHor: palette.horizon, uKey: palette.key, uSun: dir.map(v => v / len), uHell: theme.hell ? 1 : 0
    };

    if (scene.outdoor || scene.mask) {
      resizeTargets(Math.max(2, Math.round(width * lod.sky)), Math.max(2, Math.round(height * scene.horizon * lod.sky)));
      gl.useProgram(programs.sky.program);
      bind(0, gl.TEXTURE_3D, noiseTex);
      // Premiere image (ou image fixe) : plusieurs passes pour converger tout de suite.
      for (let i = frame === 0 || still ? 8 : 1; i > 0; i--) {
        const source = targets[history], target = targets[history = 1 - history];
        bind(1, gl.TEXTURE_2D, source.texture);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
        gl.viewport(0, 0, target.width, target.height);
        setUniforms(programs.sky, { ...shared, uRes: [target.width, target.height], uNoise: 0, uPrev: 1, uSteps: lod.steps, uFrame: frame % 1024, uBlend: Math.max(1 / (frame + 1), flash > 0.02 ? 0.6 : 0.14) });
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        frame++;
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(programs.scene.program);
    const { back, floor, mask } = scene.tex, aspect = box.width / box.height;
    [targets[history]?.texture, back?.texture, floor?.texture, mask?.texture].forEach((t, i) => bind(i, gl.TEXTURE_2D, t || blankTex));
    setUniforms(programs.scene, {
      ...shared, uRes: [width, height], uSky: 0, uBack: 1, uFloor: 2, uMask: 3, uKind: scene.kind,
      uBackRect: coverRect(back, scene.kind === 0 ? aspect / 0.68 : aspect, scene.window),
      uFloorRect: coverRect(floor, aspect / (1 - scene.horizon), null, scene.floorEnd || 1).map((v, i) => i === 0 ? v + 0.01 : i === 2 ? v - 0.02 : v),
      uLight: palette.light, uAccent: theme.tint.map(v => v * v * 0.8), uHasMask: mask ? 1 : 0, uOutdoor: scene.outdoor ? 1 : 0,
      uGain: scene.gain || 1, uHaze: theme.haze ?? 0.3, uWet: weather.wetness, uSnowCover: weather.snowCover,
      uRain: still ? 0 : weather.rain, uSnow: still ? 0 : weather.snow, uAsh: still ? 0 : weather.ash || 0,
      uFog: weather.fog, uMoon: moonPhase(date), uCity: theme.city || 0,
      uFire: theme.fire || [1, 0.42, 0.12], uSoil: theme.soil || [0, 0, 0], uBare: theme.soil ? 1 : 0,
      uFade: still ? 1 : smooth(0, 0.5, clock - sceneStart + 0.12), uMotion: still ? 0 : 1, uSunPos: sunPos
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const isStill = () => frozen || request.reducedMotion || root.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // LOD adaptatif : on descend de palier si la page ne tient pas ~36 i/s, puis on fige.
  function measure(delta) {
    if (delta > 250 || api.override?.lockQuality) return;
    slow += delta;
    if (++samples < 60) return;
    const average = slow / samples;
    slow = samples = 0;
    if (average < 28) return;
    if (tier < TIERS.length - 1) tier++;
    else frozen = true;
  }

  function tick(now) {
    raf = 0;
    if (!canRun()) return;
    raf = root.requestAnimationFrame(tick);
    const delta = now - last;
    if (tick.previous) measure(now - tick.previous);
    tick.previous = now;
    if (isStill()) return schedule();
    if (delta < FRAME_MS - 3) return;
    last = now;
    clock += Math.min(delta, 100) / 1000;
    render();
  }

  function render() {
    try { draw(); } catch (error) { fallBack(error); }
  }

  const canRun = () => !failed && request.enabled && scene && visible && !document.hidden;

  function schedule() {
    root.clearTimeout(stillTimer);
    if (!canRun() || isStill()) {
      root.cancelAnimationFrame(raf);
      raf = 0;
      if (!canRun()) return;
      // Image fixe rafraichie chaque minute : l'heure et le ciel avancent sans mouvement.
      render();
      stillTimer = root.setTimeout(schedule, 60000);
      return;
    }
    if (!raf) {
      tick.previous = 0;
      last = root.performance.now();
      raf = root.requestAnimationFrame(tick);
    }
  }

  // Appele a chaque rendu de l'arene : ne fait rien si rien n'a change.
  api.update = function ({ theme, biome, enabled, reducedMotion }) {
    if (failed) return;
    const changed = request.enabled !== enabled || request.reducedMotion !== reducedMotion;
    request = { enabled, reducedMotion };
    if (!enabled) {
      if (changed) { show(false); schedule(); }
      return;
    }
    try { if (!gl) setup(); } catch (error) { return fallBack(error); }
    const next = resolveScene(theme, biome);
    if (next.id !== wanted) loadScene(next);
    else if (changed && scene) { show(true); schedule(); }
  };
  api.isActive = () => !!arena?.classList.contains("sky-on");
  api.redraw = schedule;
  api.info = () => ({ failed, frozen, tier, scene: scene?.id, frame, textures: textures.size, running: !!raf });

  root.NeuroQuestSky = api;
})(typeof window === "undefined" ? globalThis : window);
