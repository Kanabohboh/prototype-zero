// アバター。描画は別添 zero-avatar.html のコードそのまま。ここで足したのは大きさと描画間隔の管理だけ。
export function startAvatar(cv){
const ctx=cv.getContext('2d');
const TILT=0.34,ROT=-0.5,R=330;
function ring(cx,cy,r,tilt,rot,color,width,a0,a1){
  ctx.save();ctx.translate(cx,cy);ctx.rotate(rot);ctx.scale(1,tilt);
  ctx.strokeStyle=color;ctx.lineWidth=width;
  ctx.beginPath();ctx.arc(0,0,r,a0,a1);ctx.stroke();
  ctx.restore();
}
function orbitPoint(cx,cy,a){
  const ox=Math.cos(a)*R,oy=Math.sin(a)*R*TILT;
  return [cx+ox*Math.cos(ROT)-oy*Math.sin(ROT),
          cy+ox*Math.sin(ROT)+oy*Math.cos(ROT),
          Math.sin(a)]; // depth: +手前 -奥
}
function sphere(x,y,r,depth){
  const bright=0.55+0.45*((depth+1)/2);
  const g=ctx.createRadialGradient(x-r*0.38,y-r*0.42,r*0.1,x,y,r);
  g.addColorStop(0,`rgba(110,175,255,${bright})`);
  g.addColorStop(.35,`rgba(110,175,255,${bright})`);
  g.addColorStop(.75,`rgba(35,95,235,${bright})`);
  g.addColorStop(1,`rgba(8,25,80,${bright})`);
  ctx.fillStyle=g;
  ctx.beginPath();ctx.arc(x,y,r,0,7);ctx.fill();
  // 縁のリムライト
  ctx.strokeStyle=`rgba(170,210,255,${0.5*bright})`;ctx.lineWidth=2;
  ctx.beginPath();ctx.arc(x,y,r-1,Math.PI*0.15,Math.PI*0.85);ctx.stroke();
}
function frame(now){
  const t=now*0.001,cx=480,cy=480;
  const a=t*0.9+1.8;
  const [sx,sy,depth]=orbitPoint(cx,cy,a);
  const sr=17*(1+depth*0.35); // 手前で大きく、奥で小さく
  ctx.clearRect(0,0,960,960);
  ctx.lineCap='round';
  ctx.shadowBlur=0;
  const drawCore=()=>{
    ring(cx,cy,186,1,t*0.12,'rgba(180,210,255,.55)',3,0,7);
    ring(cx,cy,162,1,-t*0.18,'rgba(50,130,255,.8)',4,t*0.4,t*0.4+4.4);
    ring(cx,cy,138,1,t*0.25,'rgba(220,235,255,.85)',3,t*0.7,t*0.7+3.6);
    ring(cx,cy,112,1,-t*0.32,'rgba(50,130,255,.95)',5,0,7);
    ring(cx,cy,87,1,t*0.45,'rgba(180,210,255,.9)',3,t,t+4.8);
    const pulse=1+Math.sin(t*2)*0.06;
    const g=ctx.createRadialGradient(cx-20,cy-24,0,cx,cy,59*pulse);
    g.addColorStop(0,'#5aa2ff');g.addColorStop(.7,'#2f6fe8');g.addColorStop(1,'rgba(30,90,255,0)');
    ctx.fillStyle=g;
    ctx.beginPath();ctx.arc(cx,cy,59*pulse,0,7);ctx.fill();
    ctx.strokeStyle='rgba(220,235,255,.95)';ctx.lineWidth=4;
    ctx.beginPath();ctx.arc(cx,cy,36*pulse,0,7);ctx.stroke();
  };
  const drawOrbitBack=()=>{ // 奥側の軌道（上半分）
    ring(cx,cy,R,TILT,ROT,'rgba(220,235,255,.8)',6,Math.PI,Math.PI*2);
  };
  const drawOrbitFront=()=>{ // 手前側の軌道（下半分）
    ring(cx,cy,R,TILT,ROT,'rgba(220,235,255,.95)',6,0,Math.PI);
    ring(cx,cy,R,TILT,ROT,'rgba(50,130,255,.9)',6,a-0.9,a);
  };
  // 奥行きでクロスフェードしてポンっとならないように
  sphere(sx,sy,sr,depth);
  drawOrbitBack();drawCore();drawOrbitFront();
  ctx.save();
  ctx.globalAlpha=Math.max(0,Math.min(1,(depth+0.35)/0.7));
  sphere(sx,sy,sr,depth);
  ctx.restore();
}

let every=0,last=0,on=true;
function loop(now){
  if(on&&!document.hidden&&now-last>=every){last=now;frame(now);}
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
return {
  size(px){if(cv.width!==px){cv.width=cv.height=px;ctx.setTransform(px/960,0,0,px/960,0,0);}},
  fps(n){every=n?1000/n-4:0;},
  show(v){on=v;}
};
}
