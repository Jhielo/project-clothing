import * as THREE from 'three';

export type Role = 'cloth'|'trim'|'panel'|'accent'|'light'|'pants'|'shoe'|'skin';
export type Painted = [THREE.MeshStandardMaterial | THREE.MeshBasicMaterial, Role];
export type Cut = { lo: { value: number }; hi: { value: number } };
export type Look = { g: THREE.Group; cut: Cut };
type Mat = (color: number, rough?: number, extra?: THREE.MeshStandardMaterialParameters) => THREE.MeshStandardMaterial;
type Build = (g: THREE.Group, M: Mat, cut: Cut) => void;

const ROLE: Record<number, Role> = {0x141518:'cloth',0x1f2024:'trim',0xd9dde3:'accent',0x0f1012:'pants',0x0b0b0d:'shoe',
 0x2b2e33:'panel',0x121316:'pants',0x42464d:'panel',0x17181b:'trim',0xc4c8ce:'accent',0xd7d9dd:'light',0x131417:'trim',0x202227:'pants',
 0xffffff:'accent',0x777a80:'panel',0x84878d:'panel',0x111113:'trim'};

// Soft creases drawn on a canvas and used as a bump map, so cloth is not perfectly smooth.
function creases(){const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d')!;
 x.fillStyle='#808080';x.fillRect(0,0,256,256);x.filter='blur(3px)';
 for(let i=0;i<90;i++){x.strokeStyle=i%2?'#a8a8a8':'#585858';x.lineWidth=2+Math.random()*5;x.beginPath();
  const px=Math.random()*256,py=Math.random()*256;x.moveTo(px,py);x.quadraticCurveTo(px+30,py+Math.random()*30-15,px+70,py+Math.random()*24-12);x.stroke()}
 const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;return t}

// Breaks the outfit into glowing blocks along the scan line.
function fx<T extends THREE.Material>(m: T, cut: Cut): T {
 m.onBeforeCompile = (sh) => {
  sh.uniforms.uLo = cut.lo; sh.uniforms.uHi = cut.hi;
  sh.vertexShader = 'varying vec3 vW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;');
  sh.fragmentShader = 'uniform float uLo,uHi; varying vec3 vW;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
   float n=fract(sin(dot(floor(vW*24.),vec3(12.99,78.23,37.72)))*43758.55);
   float h=vW.y+(n-.5)*.4;
   if(h<uLo||h>uHi) discard;
   gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(1.),1.-smoothstep(0.,.09,min(h-uLo,uHi-h)));`);
 };
 return m;
}

export function buildMannequin(figure: THREE.Group, tex: THREE.Texture, painted: Painted[]): Look[] {
const weave=creases();
function paint<T extends Painted[0]>(m:T,role:Role):T{painted.push([m,role]);return m}
const V=(x:number,y:number,z:number)=>new THREE.Vector3(x,y,z);
function mesh(g:THREE.Group,geo:THREE.BufferGeometry,m:THREE.Material,x=0,y=0,z=0){const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);o.castShadow=true;g.add(o);return o}
const ball=(g:THREE.Group,m:THREE.Material,p:THREE.Vector3,r:number,sx=1,sy=1,sz=1)=>{mesh(g,new THREE.SphereGeometry(r,32,24),m,p.x,p.y,p.z).scale.set(sx,sy,sz)};
const box=(g:THREE.Group,m:THREE.Material,w:number,h:number,d:number,x:number,y:number,z:number,rz=0)=>{mesh(g,new THREE.BoxGeometry(w,h,d),m,x,y,z).rotation.z=rz};
// A smooth tapered tube through several joints, with real folds in the geometry.
function loft(g:THREE.Group,m:THREE.Material,pts:THREE.Vector3[],radii:number[],folds=1){
 const curve=new THREE.CatmullRomCurve3(pts,false,'catmullrom',.35),N=90,R=40;
 const geo=new THREE.TubeGeometry(curve,N,1,R),pos=geo.attributes.position,v=new THREE.Vector3();
 const near=(u:number,c:number)=>Math.exp(-(((u-c)/.13)**2));
 for(let i=0;i<=N;i++){const u=i/N,c=curve.getPointAt(u),s=u*(radii.length-1),k=Math.min(Math.floor(s),radii.length-2),r=THREE.MathUtils.lerp(radii[k],radii[k+1],s-k);
  for(let j=0;j<=R;j++){const n=i*(R+1)+j,a=j/R*Math.PI*2;
   const fold=1+folds*(.03*Math.sin(u*58+Math.sin(a*2)*2.5)*near(u,.5)+.025*Math.sin(u*80+Math.sin(a*3)*2)*near(u,.92)+.02*Math.sin(a*3+u*19));
   v.fromBufferAttribute(pos,n).sub(c).multiplyScalar(r*fold).add(c);pos.setXYZ(n,v.x,v.y,v.z)}}
 geo.computeVertexNormals();mesh(g,geo,m);
 ball(g,m,pts[0],radii[0]*.98);ball(g,m,pts[pts.length-1],radii[radii.length-1]*.95)}
function limb(g:THREE.Group,m:THREE.Material,a:THREE.Vector3,b:THREE.Vector3,r1:number,r2:number){loft(g,m,[a,a.clone().lerp(b,.5),b],[r1,(r1+r2)/2,r2])}
const D=.65;
function shell(g:THREE.Group,m:THREE.Material,prof:number[][],folds=1,depth=D){
 const line=new THREE.SplineCurve(prof.map(p=>new THREE.Vector2(p[0],p[1]))).getPoints(70);
 const geo=new THREE.LatheGeometry(line,72,Math.PI),pos=geo.attributes.position;
 for(let n=0;n<pos.count;n++){const x=pos.getX(n),y=pos.getY(n),z=pos.getZ(n),a=Math.atan2(x,z);
  const f=1+folds*.022*Math.sin(y*26+Math.sin(a*3)*2)*Math.sin(a*5+y*6);pos.setXYZ(n,x*f,y,z*f)}
 geo.computeVertexNormals();mesh(g,geo,m).scale.z=depth}
function surf(prof:number[][],x:number,y:number,side:number){let r=prof[0][0];
 for(let i=1;i<prof.length;i++){const[a,ya]=prof[i-1],[b,yb]=prof[i];if(y>=ya&&y<=yb){r=a+(b-a)*(y-ya)/(yb-ya||1);break}}
 return side*(D*Math.sqrt(Math.max(r*r-x*x,0))+.022)}
function stripe(g:THREE.Group,m:THREE.Material,prof:number[][],pts:number[][],side=1,t=.012){
 const c=new THREE.CatmullRomCurve3(pts.map(([x,y])=>V(x,y,surf(prof,x,y,side))));mesh(g,new THREE.TubeGeometry(c,32,t,8),m)}
function logo(g:THREE.Group,cut:Cut,color:number,size:number,x:number,y:number,z:number,ry:number){
 const m=paint(fx(new THREE.MeshBasicMaterial({map:tex,transparent:true,polygonOffset:true,polygonOffsetFactor:-4}),cut),ROLE[color]);
 const o=new THREE.Mesh(new THREE.PlaneGeometry(size,size),m);o.position.set(x,y,z);o.rotation.y=ry;g.add(o)}
// Mannequin body, always present under the clothes
const skin=paint(new THREE.MeshPhysicalMaterial({roughness:.3,metalness:.35,clearcoat:1,clearcoatRoughness:.15}),'skin');
shell(figure,skin,[[.001,3.02],[.11,3.07],[.17,3.18],[.21,3.34],[.19,3.48],[.12,3.56],[.001,3.59]],0,1.05);
limb(figure,skin,V(0,2.8,0),V(0,3.14,0),.11,.09);
shell(figure,skin,[[.01,1.55],[.29,1.7],[.24,2.1],[.33,2.55],[.3,2.78],[.1,2.92]],0);
const ARM=(s:number)=>[V(s*.43,2.68,0),V(s*.62,2.15,0),V(s*.69,1.62,.06)];
[-1,1].forEach(s=>{const[a,b,c]=ARM(s);loft(figure,skin,[a,b,c],[.1,.076,.05],0);
 ball(figure,skin,V(s*.71,1.47,.07),.1,.7,1.45,.55);
 loft(figure,skin,[V(s*.17,1.7,0),V(s*.22,.95,.02),V(s*.25,.15,0)],[.15,.1,.07],0)});

function outfit(build:Build):Look{const g=new THREE.Group();
 const cut:Cut={lo:{value:-10},hi:{value:10}};
 const M:Mat=(color,rough=.8,extra={})=>paint(fx(new THREE.MeshPhysicalMaterial({roughness:rough,side:THREE.DoubleSide,bumpMap:weave,bumpScale:.6,sheen:.4,sheenRoughness:.55,sheenColor:0x777777,...extra}),cut),ROLE[color]);
 build(g,M,cut);figure.add(g);return{g,cut}}
function legs(g:THREE.Group,M:Mat,color:number,w:number,cargo:boolean){const m=M(color),shoe=M(0x0b0b0d,.45);
 shell(g,m,[[.3,1.52],[.37,1.7],[.33,1.9]]);
 [-1,1].forEach(s=>{loft(g,m,[V(s*.17,1.68,0),V(s*.23,.95,.02),V(s*.25,.28,0)],[.2*w,.17*w,.13*w]);
  [.42,.5].forEach(y=>{const t=mesh(g,new THREE.TorusGeometry(.13*w,.025,10,28),m,s*.247,y,.006);t.rotation.x=Math.PI/2+s*.08});
  if(cargo){box(g,m,.16,.3,.14,s*.39,1.25,.03,s*.09);box(g,m,.17,.07,.16,s*.38,1.41,.03,s*.09)}
  limb(g,shoe,V(s*.25,.32,0),V(s*.25,.11,.02),.11,.12);box(g,shoe,.22,.13,.4,s*.26,.07,.08)})}
function sleeves(g:THREE.Group,m:THREE.Material,fat=1){[-1,1].forEach(s=>{const[a,b,c]=ARM(s);loft(g,m,[a,b,c],[.175*fat,.135*fat,.095*fat])})}
function armStripes(g:THREE.Group,m:THREE.Material){[-1,1].forEach(s=>{
 [0,1,2].forEach(k=>box(g,m,.11,.022,.02,s*(.55+k*.014),2.44-k*.055,.165,s*.6));
 const c=new THREE.CatmullRomCurve3([V(s*.66,2.2,.14),V(s*.57,2.05,.135),V(s*.66,1.9,.13),V(s*.67,1.74,.125)],false,'catmullrom',.1);
 mesh(g,new THREE.TubeGeometry(c,32,.012,8),m)})}

const looks=[
outfit((g,M,pl)=>{
 const P=[[.42,1.66],[.41,1.9],[.4,2.1],[.47,2.45],[.48,2.68],[.32,2.88],[.14,2.97]];
 const m=M(0x141518),d=M(0x1f2024,.65),w=M(0xd9dde3,.3,{metalness:.5,emissive:0x333333});
 shell(g,m,P);sleeves(g,m);armStripes(g,w);legs(g,M,0x0f1012,1,true);
 shell(g,m,[[.17,2.88],[.25,3.08],[.23,3.13]]);
 ball(g,m,V(0,2.93,-.2),.24,1.1,.9,.75);
 box(g,d,.09,1.2,.03,0,2.28,surf(P,0,2.3,1)+.02);
 [-1,1].forEach(s=>{stripe(g,w,P,[[s*.13,2.88],[s*.29,2.81],[s*.38,2.66],[s*.4,2.55]],1,.02);
  box(g,d,.25,.3,.08,s*.23,1.92,.25);box(g,d,.27,.08,.1,s*.23,2.08,.26,s*.1);
  box(g,d,.045,.13,.05,s*.34,2.14,.22);
  box(g,w,.012,.3,.012,s*.07,2.72,.31);box(g,d,.04,.07,.04,s*.07,2.56,.31)});
 box(g,d,.16,.24,.09,.63,2.36,.11,.33);box(g,w,.05,.035,.02,.63,2.4,.17,.33);
 [-1,1].forEach(s=>{const[,b,c]=ARM(s);limb(g,d,b.clone().lerp(c,.78),c,.112,.108);box(g,d,.07,.14,.09,s*.41,2.1,.14)});
 shell(g,d,[[.43,1.66],[.428,1.74]]);
 logo(g,pl,0xffffff,.2,.22,2.52,.3,.3);
 box(g,d,.52,.34,.04,0,2.32,-.3);
 logo(g,pl,0x777a80,.44,0,2.46,-.34,Math.PI);
 stripe(g,w,P,[[0,2.14],[0,1.95],[0,1.72]],-1);
 [0,1,2].forEach(k=>box(g,w,.09,.022,.02,0,3.03-k*.05,-.39,.5));
}),
outfit((g,M,pl)=>{
 const P=[[.52,.85],[.45,1.45],[.39,2.05],[.48,2.5],[.49,2.7],[.32,2.9],[.16,2.98]];
 const m=M(0x2b2e33),d=M(0x141518,.55),w=M(0xd9dde3,.3,{emissive:0x333333});
 shell(g,m,P);sleeves(g,m,1.08);legs(g,M,0x121316,.95,false);
 const hood=mesh(g,new THREE.SphereGeometry(.36,40,28,Math.PI*.8,Math.PI*1.4),m,0,3.3,-.02);hood.scale.set(.95,1.15,1.05);
 shell(g,m,[[.2,2.9],[.27,3.06]]);
 shell(g,d,[[.425,1.95],[.42,2.07]]);box(g,w,.12,.08,.03,0,2.01,.29);
 stripe(g,w,P,[[-.34,2.75],[-.1,2.45],[.14,2.12],[.36,1.5],[.45,.92]]);
 stripe(g,d,P,[[0,2.9],[.02,2],[0,.9]],1,.018);
 logo(g,pl,0xffffff,.19,.24,2.54,.31,.3);logo(g,pl,0x84878d,.4,0,2.45,-.34,Math.PI);
}),
outfit((g,M,pl)=>{
 const P=[[.37,1.82],[.35,2.1],[.43,2.45],[.43,2.65],[.27,2.86]];
 const m=M(0x42464d,.7),d=M(0x17181b),w=M(0xc4c8ce,.35);
 shell(g,m,P);legs(g,M,0x17181b,.85,true);
 [-1,1].forEach(s=>{limb(g,m,V(s*.14,2.84,.08),V(s*.33,2.68,.14),.06,.07);
  [1.98,2.23].forEach(y=>{box(g,d,.19,.2,.1,s*.19,y,.26);box(g,d,.2,.05,.12,s*.19,y+.09,.265)});
  box(g,d,.16,.26,.09,s*.34,2.05,.11)});
 box(g,d,.05,.95,.03,0,2.3,.29);
 [2.1,2.4].forEach(y=>box(g,w,.12,.05,.05,0,y,.3));
 logo(g,pl,0xffffff,.18,.2,2.52,.3,.3);logo(g,pl,0x111113,.46,0,2.36,-.31,Math.PI);
}),
outfit((g,M,pl)=>{
 const P=[[.38,1.68],[.34,2.1],[.42,2.48],[.45,2.68],[.3,2.86],[.13,2.93]];
 const m=M(0xd7d9dd,.85),d=M(0x131417);
 shell(g,m,P);legs(g,M,0x202227,.9,false);
 [-1,1].forEach(s=>{const[a,b]=ARM(s);limb(g,m,a,a.clone().lerp(b,.62),.15,.11);
  stripe(g,d,P,[[s*.3,2.7],[s*.27,2.3],[s*.25,2],[s*.3,1.72]],1,.03);
  stripe(g,d,P,[[s*.3,2.7],[s*.27,2.3],[s*.25,2],[s*.3,1.72]],-1,.03)});
 const collar=mesh(g,new THREE.TorusGeometry(.14,.022,12,40),d,0,2.93,0);collar.rotation.x=Math.PI/2;collar.scale.y=D;
 logo(g,pl,0x111113,.36,0,2.43,.32,0);logo(g,pl,0x111113,.44,0,2.4,-.32,Math.PI);
})];

return looks;
}