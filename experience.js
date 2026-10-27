/**
 * ProjectShow / Systems in Motion
 * Original interactive motion language for a robotics portfolio.
 * No external JS dependencies. Canvas 2D renders projected 3D kinematic geometry.
 */
(() => {
  "use strict";

  const root = document.documentElement;
  const body = document.body;
  const home = body.classList.contains("experience-home");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const prefersCoarse = window.matchMedia("(pointer: coarse)").matches;
  const clamp = (n,a,b) => Math.max(a,Math.min(b,n));
  const lerp = (a,b,t) => a+(b-a)*t;
  const expEase = (dt,rate) => 1-Math.exp(-dt*rate);
  let progress = document.querySelector(".scroll-progress");
  if (!progress) {
    progress = document.createElement("div");
    progress.className = "scroll-progress";
    progress.setAttribute("aria-hidden", "true");
    document.body.prepend(progress);
  }
  const visualMedia = [...document.querySelectorAll(".work-media video")];

  // Direct page transitions, but hash-links remain native and accessible.
  let navigating = false;
  document.addEventListener("click", e => {
    if (reducedMotion || e.defaultPrevented || e.button!==0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || navigating) return;
    const a = e.target.closest("a[href]");
    if (!a || a.target && a.target!=="_self" || a.hasAttribute("download") || a.hasAttribute("data-no-transition")) return;
    const url = new URL(a.href, location.href);
    if (url.origin!==location.origin || !["https:","http:","file:"].includes(url.protocol)) return;
    if (url.pathname===location.pathname && url.search===location.search) return;
    e.preventDefault();
    navigating=true;
    body.classList.add("is-leaving");
    window.setTimeout(() => location.assign(url.href),710);
  }, true);
  window.addEventListener("pageshow",()=>{navigating=false;body.classList.remove("is-leaving");});

  const detailHero = document.querySelector(".detail-hero");
  if (detailHero) {
    const n = (location.pathname.match(/project(\d)\.html$/) || [])[1];
    if (n) detailHero.dataset.index = n.padStart(2, "0");
  }

  // Read progress, back-to-top affordance.
  let scrollTick=0;
  const scrollUpdate=()=>{
    scrollTick=0;
    const available=Math.max(1,root.scrollHeight-innerHeight);
    const pct=clamp(scrollY/available,0,1);
    if(progress) progress.style.transform="scaleX("+pct.toFixed(4)+")";
    document.querySelectorAll(".fab").forEach(el=>el.classList.toggle("is-visible",scrollY>360));
    if(home) {
      const hero=document.querySelector(".hero");
      if(hero) hero.style.setProperty("--scroll-progress",Math.min(1,scrollY/Math.max(hero.offsetHeight,1)).toFixed(4));
    }
  };
  addEventListener("scroll",()=>{
    if(!scrollTick) scrollTick=requestAnimationFrame(scrollUpdate);
  },{passive:true});
  addEventListener("resize",scrollUpdate,{passive:true});
  scrollUpdate();

  // Progressive unveiling of the big project exhibits.
  const cards=[...document.querySelectorAll(".summary-card")];
  const revealTargets=cards.concat([...document.querySelectorAll(".section-heading,.outro-main")]);
  if(!reducedMotion && "IntersectionObserver" in window) {
    const reveal=new IntersectionObserver((entries,obs)=>{
      for(const entry of entries) {
        if(!entry.isIntersecting) continue;
        entry.target.classList.add("is-visible");
        obs.unobserve(entry.target);
      }
    },{rootMargin:"0px 0px -7% 0px",threshold:.08});
    for(const el of revealTargets) { el.classList.add("reveal"); reveal.observe(el); }
  } else for(const el of revealTargets) el.classList.add("is-visible");

  // Only play a preview video while its project is actually visible.
  const playVisible = video => {
    if (reducedMotion || document.hidden) return;
    const promise=video.play();
    if(promise?.catch) promise.catch(()=>{});
  };
  if("IntersectionObserver" in window) {
    const playback = new IntersectionObserver(entries=>{
      for(const entry of entries) {
        const video=entry.target;
        if(entry.isIntersecting)playVisible(video);
        else video.pause();
      }
    },{threshold:.22});
    for(const video of visualMedia) {
      video.muted=true;
      video.playsInline=true;
      playback.observe(video);
    }
  } else for(const video of visualMedia) { video.muted=true; if(!reducedMotion)playVisible(video); }
  addEventListener("visibilitychange",()=>{
    if(document.hidden) visualMedia.forEach(v=>v.pause());
    else visualMedia.forEach(v=>{if(v.getBoundingClientRect().top<innerHeight&&v.getBoundingClientRect().bottom>0)playVisible(v);});
  });

  // Full-resolution but low-cost hover parallax on the preserved demo imagery.
  if(home && finePointer && !reducedMotion) {
    for(const card of cards) {
      const visual=card.querySelector(".work-visual");
      const grid=card.querySelector(".work-media-grid");
      if(!visual || !grid) continue;
      let frame=0;
      visual.addEventListener("pointermove",event=>{
        if(frame)cancelAnimationFrame(frame);
        frame=requestAnimationFrame(()=>{
          frame=0;
          const box=visual.getBoundingClientRect();
          const x=(event.clientX-box.left)/box.width-.5;
          const y=(event.clientY-box.top)/box.height-.5;
          grid.style.setProperty("--grid-shift-x",(x*-20).toFixed(1)+"px");
          grid.style.setProperty("--grid-shift-y",(y*-20).toFixed(1)+"px");
        });
      },{passive:true});
      visual.addEventListener("pointerleave",()=>{
        grid.style.setProperty("--grid-shift-x","0px");
        grid.style.setProperty("--grid-shift-y","0px");
      },{passive:true});
    }
    const cursor=document.querySelector(".custom-cursor");
    if(cursor) {
      // Cursor position is absolute viewport coordinates, not a delayed follower:
      // avoids apparent offset and double cursors when a card gets highlighted.
      const hideCursor=()=>{
        cursor.classList.remove("is-active","is-view");
        body.classList.remove("cursor-enhanced");
      };
      document.addEventListener("pointermove",e=>{
        if(e.pointerType!=="mouse" && e.pointerType!=="pen")return;
        cursor.style.setProperty("--cursor-x",e.clientX+"px");
        cursor.style.setProperty("--cursor-y",e.clientY+"px");
        cursor.classList.add("is-active");
        cursor.classList.toggle("is-view",!!e.target.closest(".summary-card"));
        body.classList.add("cursor-enhanced");
      },{passive:true});
      document.addEventListener("pointerout",e=>{
        if(!e.relatedTarget)hideCursor();
      },{passive:true});
      window.addEventListener("blur",hideCursor);
      document.addEventListener("visibilitychange",()=>{
        if(document.hidden)hideCursor();
      });
    }
    document.querySelectorAll(".magnetic").forEach(node=>{
      node.addEventListener("pointermove",e=>{
        const r=node.getBoundingClientRect();
        const dx=(e.clientX-(r.left+r.width/2))*.12;
        const dy=(e.clientY-(r.top+r.height/2))*.12;
        node.style.transform="translate3d("+dx.toFixed(1)+"px,"+dy.toFixed(1)+"px,0)";
      },{passive:true});
      node.addEventListener("pointerleave",()=>{node.style.transform="";},{passive:true});
    });
  }

  // Kinetic mechanical diagram: a real projected 3D rig, not decorative stock artwork.
  function mountKinetic(canvas) {
    if(!canvas)return;
    const host=canvas.parentElement;
    const ctx=canvas.getContext("2d",{alpha:true});
    if(!ctx)return;
    const coords=document.getElementById("motion-coords");
    let width=1,height=1,dpr=1,visible=true,raf=0,prev=0;
    let rotX=.33,rotY=.42,targetX=.33,targetY=.42,drag=false,startX=0,startY=0;
    let wheel=0,phase=0,tilt=0,frameCount=0;
    const twoPi=Math.PI*2;
    const V=(x,y,z)=>[x,y,z];
    const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
    const scale=(a,s)=>a.map(n=>n*s);
    const mix=(a,b,t)=>a.map((n,i)=>lerp(n,b[i],t));
    const spherePoints=(radius,segments=64)=>Array.from({length:segments+1},(_,i)=>{const t=i/segments*twoPi;return V(Math.cos(t)*radius,Math.sin(t)*radius,0);});
    const rings = [];
    for(let i=0;i<9;i++) {
      const latitude=-Math.PI/2+Math.PI*i/8;
      const y=Math.sin(latitude)*1.43;
      const rad=Math.cos(latitude)*1.43;
      rings.push(Array.from({length:90},(_,j)=>{const a=twoPi*j/89;return V(rad*Math.cos(a),y,rad*Math.sin(a));}));
    }
    for(let i=0;i<12;i++) {
      const longitude=i*Math.PI/6;
      rings.push(Array.from({length:70},(_,j)=>{
        const polar=Math.PI*j/69;
        return V(1.43*Math.sin(polar)*Math.cos(longitude),1.43*Math.cos(polar),1.43*Math.sin(polar)*Math.sin(longitude));
      }));
    }
    const cubeEdges=()=>{
      const corners=[];
      for(let x of [-1,1])for(let y of [-1,1])for(let z of [-1,1])corners.push(V(x*.57,y*.57,z*.57));
      const lines=[];
      for(let i=0;i<8;i++)for(let j=i+1;j<8;j++) {
        const differences=corners[i].filter((n,k)=>n!==corners[j][k]).length;
        if(differences===1)lines.push([corners[i],corners[j]]);
      }
      return lines;
    };
    const cube=cubeEdges();
    function resize() {
      const rect=host.getBoundingClientRect();
      width=Math.max(1,rect.width);height=Math.max(1,rect.height);
      dpr=Math.min(devicePixelRatio||1,prefersCoarse?1.3:1.7);
      canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
      ctx.setTransform(dpr,0,0,dpr,0,0);
    }
    function turn(p,spin=0) {
      const ax=rotX+.04*Math.sin(phase*.42);
      const ay=rotY+spin;
      const cosY=Math.cos(ay),sinY=Math.sin(ay);
      const cosX=Math.cos(ax),sinX=Math.sin(ax);
      const x=p[0]*cosY+p[2]*sinY;
      const zz=-p[0]*sinY+p[2]*cosY;
      const y=p[1]*cosX-zz*sinX;
      const z=p[1]*sinX+zz*cosX;
      return [x,y,z];
    }
    function project(p,spin=0) {
      const v=turn(p,spin);
      const distance=4.4;
      const perspective=distance/(distance-v[2]*.48);
      const unit=Math.min(width,height)*.295;
      return {x:width/2+v[0]*unit*perspective,y:height/2+v[1]*unit*perspective,z:v[2],s:perspective};
    }
    function strokePath(points,color,lineWidth,alpha=1,spin=0){
      ctx.beginPath();let started=false;
      for(const p of points){const t=project(p,spin);if(!started){ctx.moveTo(t.x,t.y);started=true;}else ctx.lineTo(t.x,t.y);}
      ctx.globalAlpha=alpha;ctx.lineWidth=lineWidth;ctx.strokeStyle=color;ctx.stroke();ctx.globalAlpha=1;
    }
    function ball(p,r,color){
      const projected=project(p);
      const radius=Math.max(3,r*projected.s);
      const g=ctx.createRadialGradient(projected.x-radius*.45,projected.y-radius*.45,1,projected.x,projected.y,radius);
      g.addColorStop(0,"#f6ffcf");g.addColorStop(.2,color);g.addColorStop(1,"#315b21");
      ctx.shadowColor=color;ctx.shadowBlur=16;
      ctx.beginPath();ctx.arc(projected.x,projected.y,radius,0,twoPi);ctx.fillStyle=g;ctx.fill();ctx.shadowBlur=0;
      ctx.beginPath();ctx.arc(projected.x,projected.y,radius*1.3,0,twoPi);ctx.strokeStyle="rgba(216,255,112,.23)";ctx.stroke();
    }
    function draw(){
      ctx.clearRect(0,0,width,height);
      ctx.save();
      const radius=Math.min(width,height)*.41;
      const glow=ctx.createRadialGradient(width/2,height/2,0,width/2,height/2,radius*1.3);
      glow.addColorStop(0,"rgba(134,227,78,.075)");glow.addColorStop(.5,"rgba(133,225,59,.035)");glow.addColorStop(1,"rgba(133,225,59,0)");
      ctx.fillStyle=glow;ctx.fillRect(0,0,width,height);
      // Depth-sensitive orbital grid.
      rings.forEach((line,index)=>{
        let z=0;for(let j=0;j<line.length;j+=10)z+=turn(line[j])[2];
        const front=clamp((z/line.length+1.15)/2,.16,1);
        strokePath(line,index%3===0?"#d5ff5d":"#78b67e",index%3===0?1.2:.6,front*.44);
      });
      // Distinct ellipses tilted into different planes.
      for(let ring=0;ring<4;ring++) {
        const off=ring*Math.PI/4;
        const points=spherePoints(1.69+(ring%2)*.20,110).map(p=>{
          const x=p[0],y=p[1];
          return ring===0?V(x*.93,y*.93,0):ring===1?V(x*.92,0,y*.92):ring===2?V(x*.65,y*.82,y*.52):V(x*.68,y*.55,y*.75);
        });
        strokePath(points,ring===0?"#d5ff5d":ring===1?"#78dcdc":"#a4e182",ring===0?1.9:1.0,ring===0?.85:.36,off+phase*.08);
      }
      // Cube core and robotic linkage with mechanical joints.
      const spin=phase*.16;
      for(const edge of cube){
        strokePath(edge,"#d5ff5d",1.35,.83,spin);
      }
      const joints=[V(-.7,-.9,.1),V(-.3,-.48,.7),V(.55,.10,.52),V(.30,.84,.23),V(.88,1.14,-.2)];
      const movingJoints=joints.map((p,i)=>V(p[0]+Math.sin(phase*.5+i*.9)*.09,p[1]+Math.sin(phase*.6+i*.6)*.10,p[2]));
      for(let i=0;i<movingJoints.length-1;i++){
        const a=movingJoints[i],b=movingJoints[i+1],mid=mix(a,b,.5);
        strokePath([a,b],"#d5ff5d",i===1?6:4,.82);
        strokePath([a,mid,b],"#f1ffd4",1.2,.88);
      }
      for(let i=0;i<movingJoints.length;i++)ball(movingJoints[i],i===2?13:9,i===2?"#d5ff5d":"#81eac5");
      const orbitNodes=6;
      for(let i=0;i<orbitNodes;i++){
        const a=i*Math.PI*2/orbitNodes+phase*.17;
        const v=V(Math.cos(a)*1.76,Math.sin(a*2)*.41,Math.sin(a)*1.76);
        const p=project(v);
        ctx.shadowBlur=14;ctx.shadowColor="#d5ff5d";
        ctx.fillStyle=i%2?"#a0dccc":"#d5ff5d";
        ctx.fillRect(p.x-2,p.y-2,4,4);ctx.shadowBlur=0;
      }
      // A moving scanning arc reinforces the instrument-like quality.
      const cx=width/2,cy=height/2,rr=Math.min(width,height)*.39;
      ctx.beginPath();ctx.arc(cx,cy,rr,phase*.36,phase*.36+.86);
      ctx.strokeStyle="#d5ff5d";ctx.globalAlpha=.8;ctx.lineWidth=3;ctx.shadowBlur=22;ctx.shadowColor="#d5ff5d";ctx.stroke();ctx.shadowBlur=0;ctx.globalAlpha=1;
      // Crosshair and technical measurement ticks.
      ctx.strokeStyle="rgba(215,255,129,.5)";ctx.lineWidth=.8;
      const ticks=26;
      for(let i=0;i<ticks;i++){
        const a=i*twoPi/ticks;
        const base=rr*1.17;
        const d=i%4===0?11:5;
        ctx.beginPath();ctx.moveTo(cx+Math.cos(a)*base,cy+Math.sin(a)*base);ctx.lineTo(cx+Math.cos(a)*(base+d),cy+Math.sin(a)*(base+d));ctx.stroke();
      }
      ctx.font="10px monospace";ctx.fillStyle="rgba(197,234,168,.68)";
      ctx.fillText("MECH / YAW",cx-rr*.95,cy-rr*.72);
      ctx.fillText("REAL-TIME GEOMETRY",cx+rr*.36,cy+rr*.79);
      ctx.restore();
    }
    function animate(now){
      raf=0;
      if(!visible||document.hidden)return;
      const dt=clamp((now-prev||16)/1000,0,.05);prev=now;
      const factor=expEase(dt,2.4);
      rotX=lerp(rotX,targetX,factor);
      rotY=lerp(rotY,targetY,factor);
      if(!reducedMotion)phase+=dt;
      if(!drag&&!reducedMotion)targetY+=dt*.14;
      if(coords && frameCount++%6===0)coords.textContent="X "+rotX.toFixed(2)+" / Y "+rotY.toFixed(2);
      draw();
      if(!reducedMotion)raf=requestAnimationFrame(animate);
    }
    const start=()=>{if(!raf && visible && !document.hidden)raf=requestAnimationFrame(animate);};
    const stop=()=>{if(raf)cancelAnimationFrame(raf);raf=0;};
    canvas.addEventListener("pointerdown",event=>{
      if(reducedMotion)return;
      drag=true;startX=event.clientX;startY=event.clientY;
      if(event.pointerType==="mouse")canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove",event=>{
      if(reducedMotion || prefersCoarse && !drag)return;
      if(drag) {
        targetY+=(event.clientX-startX)*.008;
        targetX=clamp(targetX+(event.clientY-startY)*.006,-1.3,1.3);
        startX=event.clientX;startY=event.clientY;
      }else{
        const r=canvas.getBoundingClientRect();
        targetX=.30+((event.clientY-r.top)/r.height-.5)*.56;
        targetY+=(((event.clientX-r.left)/r.width-.5)*.5 - (targetY%(twoPi))*0.015)*.04;
      }
    },{passive:true});
    const end=()=>{drag=false;};
    canvas.addEventListener("pointerup",end);
    canvas.addEventListener("pointercancel",end);
    canvas.addEventListener("lostpointercapture",end);
    if("ResizeObserver" in window)new ResizeObserver(()=>{resize();if(reducedMotion)draw();}).observe(host);
    else addEventListener("resize",()=>{resize();if(reducedMotion)draw();});
    if("IntersectionObserver" in window)new IntersectionObserver(entries=>{
      visible=entries[0].isIntersecting;
      if(visible)start();else stop();
    },{threshold:.01}).observe(canvas);
    addEventListener("visibilitychange",()=>document.hidden?stop():start());
    resize();draw();start();
  }

  mountKinetic(document.getElementById("kinetic-canvas"));
})();
