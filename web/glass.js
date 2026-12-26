// Everything drawn behind the text: the live scene, its frosted copy, and the panes that bend it.
'use strict';

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uRes, uM, uJ; uniform float uT, uE, uPush; uniform sampler2D uN;
out vec4 o;
float tx(ivec2 i){ return texelFetch(uN, i & 255, 0).x; }
float n2(vec2 p){ vec2 i=floor(p), f=p-i; f=f*f*f*(f*(f*6.-15.)+10.); ivec2 k=ivec2(i);
  return mix(mix(tx(k),tx(k+ivec2(1,0)),f.x), mix(tx(k+ivec2(0,1)),tx(k+ivec2(1,1)),f.x), f.y); }
float n3(vec3 p){ vec3 i=floor(p), f=p-i; f=f*f*(3.-2.*f); vec2 u=i.xy+vec2(37.,17.)*i.z+f.xy;
  vec2 r=textureLod(uN,(u+.5)/256.,0.).yx; return mix(r.x,r.y,f.z); }
float ridge(float n){ return 1.-abs(2.*n-1.); }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
// filmic curve, then a print grade: cool shadows, warm highlights, real blacks
vec3 film(vec3 x){ x=pow(clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.),vec3(.4545)); float l=dot(x,vec3(.25,.62,.13));
  x=mix(vec3(l),x,1.26); x=mix(x,x*x*(3.-2.*x),.62); return clamp(x+mix(vec3(-.012,.006,.018),vec3(.014,.002,-.012),smoothstep(.1,.8,l)),0.,1.); }
`;

// Each scene: smoky glass tint, direction its key light comes from (screen space, y down), and a shader.
const SCENES = [
{ name: 'Dunes', tint: [.055,.066,.078], key: [.80,-.60], dot: ['#f0b48c','#2f5561'], src: `
const vec3 SUN = normalize(vec3(.92,.20,.62));
float h(vec2 p){
  p += 7.*vec2(n2(p*.045+3.7), n2(p*.045+19.1));
  float a = ridge(n2(p*vec2(.062,.115)));  a = a*a*(3.-2.*a)*.55 + a*.45*a;
  float b = ridge(n2(p*vec2(.19,.31)+9.));
  return a*4.6 + b*b*.62*(.35+a);
}
vec3 sky(vec3 rd){
  float y = max(rd.y,0.), s = max(dot(rd,SUN),0.);
  vec3 c = mix(vec3(.66,.40,.28), vec3(.17,.30,.36), smoothstep(0.,.22,y));
  c = mix(c, vec3(.028,.085,.125), smoothstep(.06,.55,y));
  c += vec3(1.,.56,.32)*(pow(s,7.)*.30 + pow(s,90.)*.55);
  c += vec3(1.,.90,.78)*smoothstep(.99985,.99993,s)*2.4;
  float w = n2(vec2(rd.x/(y+.12)*1.3+uT*.004, 3./(y+.12)));
  c += vec3(.36,.25,.21)*smoothstep(.45,1.,w)*smoothstep(.02,.16,y)*smoothstep(.55,.12,y)*.5;
  // one pale moon, lit from the sun side
  vec3 m = normalize(vec3(-.62,.46,1.)); float d = length(cross(rd,m))/.052;
  if(d<1.03 && dot(rd,m)>0.){
    vec3 q = (rd-m)/.052; float z = sqrt(max(0.,1.-d*d));
    float l = max(0., dot(normalize(vec3(q.xy,-z)), normalize(vec3(.72,-.42,-.18))));
    c += vec3(.80,.74,.68)*l*(.72+.28*n2(q.xy*5.))*smoothstep(1.03,.97,d)*.62;
  }
  return c;
}
void main(){
  vec2 uv = (gl_FragCoord.xy+uJ-.5*uRes)/uRes.y;
  float t = uT*(.16+.30*uE);
  vec3 ro = vec3(t+uM.x*.7, 0., t*.55);
  ro.y = 6.3 + .5*n2(vec2(t*.05,2.)) - uM.y*.35;
  vec3 rd = normalize(vec3(uv.x+uM.x*.03, uv.y-.055-uM.y*.018, 1.10+uPush*.16));
  float d = .6, y; bool hit = false;
  for(int i=0;i<84;i++){ vec3 p = ro+rd*d; y = p.y-h(p.xz); if(y<.0018*d){hit=true;break;} d += y*.46+.0025*d; if(d>95.||p.y>7.6&&rd.y>0.) break; }
  vec3 c = sky(rd);
  vec3 haze = mix(vec3(.34,.30,.30), vec3(1.15,.62,.36), pow(max(dot(rd,SUN),0.),5.));
  if(hit){
    vec3 p = ro+rd*d; float e = .012*d+.012;
    vec3 n = normalize(vec3(h(p.xz-vec2(e,0.))-h(p.xz+vec2(e,0.)), 2.*e, h(p.xz-vec2(0.,e))-h(p.xz+vec2(0.,e))));
    float rf = exp(-d*.11); vec2 rp = p.xz+.5*vec2(n2(p.xz*.9),n2(p.xz*.9+7.));
    float rip = sin(dot(rp,vec2(5.2,11.5)));  n.xz += vec2(.42,.9)*rip*.105*rf; n = normalize(n);
    float sh = 1., s = .25;
    for(int i=0;i<16;i++){ vec3 q = p+SUN*s; float k = q.y-h(q.xz); sh = min(sh, 7.*k/s); if(sh<.01) break; s += clamp(k*.9,.16,1.5); }
    sh = clamp(sh,0.,1.);
    float dif = max(dot(n,SUN),0.)*sh, up = .5+.5*n.y, back = pow(max(dot(rd,SUN),0.),4.);
    vec3 alb = mix(vec3(.62,.40,.27), vec3(.76,.55,.40), n2(p.xz*.35));
    vec3 l = vec3(3.1,1.62,.86)*dif*2.5 + vec3(.085,.185,.250)*up*.95 + vec3(.5,.24,.12)*back*.16*(1.-n.y+.3);
    float gl = pow(max(dot(reflect(rd,n),SUN),0.),18.)*sh;
    c = alb*l + vec3(1.,.72,.5)*gl*.5;
    c = mix(c, haze, 1.-exp(-pow(d*.0205,1.55)));
  }
  // sand carried low over the crests by the wind
  float dust = 0.; for(int i=1;i<5;i++){ float k = float(i)*float(i)*1.9; if(k>d) break; vec3 p = ro+rd*k;
    dust += n3(vec3(p.x*.55-uT*(.5+uE),p.y*1.5,p.z*.45))*smoothstep(3.8,.2,p.y-h(p.xz)*.8)*.085; }
  c = mix(c, haze*1.05, clamp(dust,0.,.45));
  o = vec4(film(c*.62),1.);
}`},

{ name: 'Horizon', tint: [.050,.058,.074], key: [-.35,-.94], dot: ['#f7e7d2','#1d2c3d'], src: `
float hs(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
vec3 space(vec3 d){
  vec3 q = d*150., i = floor(q); float r = hs(i); vec3 f = fract(q)-.5;
  vec3 c = vec3(smoothstep(.988,1.,r)*smoothstep(.32,.0,length(f))*1.5)*mix(vec3(1.,.82,.66),vec3(.72,.86,1.),fract(r*91.));
  float a = n3(d*2.3+4.)*.6+n3(d*5.1)*.3+n3(d*11.)*.1, b = smoothstep(.34,.95,a);
  float band = exp(-pow((d.y*.85+d.x*.30-.02)*2.1,2.));
  return c + mix(vec3(.010,.022,.036), vec3(.060,.115,.150), b)*(.50+1.15*band) + vec3(.19,.085,.055)*b*b*band*.7;
}
void main(){
  vec2 uv = (gl_FragCoord.xy+uJ-.5*uRes)/uRes.y;
  uv -= vec2(.20,.05); uv *= rot(-.20);
  float inc = .105-uM.y*.035, yaw = uM.x*.10+uT*.004, D = 15.5-uPush*1.6;
  vec3 ro = D*vec3(cos(inc)*sin(yaw), sin(inc), -cos(inc)*cos(yaw));
  vec3 f = normalize(-ro), r = normalize(cross(vec3(0,1,0),f)), u = cross(f,r);
  vec3 v = normalize(f*1.12+r*uv.x+u*uv.y), p = ro, c = vec3(0.);
  float hh = dot(cross(p,v),cross(p,v)), a = 1.; bool in_ = false;
  float j = hs(vec3(gl_FragCoord.xy,1.));
  for(int i=0;i<132;i++){
    float r2 = dot(p,p), rr = sqrt(r2);
    if(rr<1.){ in_=true; break; } if(rr>19.&&dot(p,v)>0.) break;
    float dt = clamp((rr-.9)*.115,.035,.9); if(i==0) dt *= .3+.7*j;
    vec3 q = p; v += -1.5*hh*p/(r2*r2*rr)*dt; p += v*dt;
    if(q.y*p.y<0. && a>.02){
      vec3 k = mix(q,p,q.y/(q.y-p.y)); float R = length(k.xz);
      if(R>2.7&&R<10.5){
        float an = atan(k.z,k.x), w = uT*(.55+.9*uE)*pow(3./R,1.5)*1.7;
        float tw = an+w;
        float g = n3(vec3(R*3.1,cos(tw)*2.6,sin(tw)*2.6))*.58+n3(vec3(R*8.,cos(tw)*3.4,sin(tw)*3.4))*.34+n3(vec3(R*17.,cos(tw)*5.,sin(tw)*5.))*.12;
        float edge = smoothstep(2.7,3.35,R)*smoothstep(10.5,4.6,R);
        float den = edge*smoothstep(.18,.86,g);
        vec3 vel = normalize(vec3(-k.z,0.,k.x)); float dop = 1.+.52*dot(vel,-normalize(v))*sqrt(3./R);
        float T = pow(3.1/R,1.15);
        vec3 col = mix(vec3(1.,.34,.15), vec3(1.,.86,.72), smoothstep(.22,.92,T))*(.30+2.9*T*T);
        col = mix(col, col*vec3(.80,.95,1.22), clamp(dop-1.,0.,1.));
        c += a*den*col*pow(dop,3.)*1.05; a *= 1.-den*.72;
      }
    }
  }
  if(!in_) c += a*space(normalize(v));
  float g = length(uv*vec2(.55,1.7)); if(!in_) c += vec3(.95,.50,.32)*.016/(g*g*3.+.12);
  o = vec4(film(c*.74),1.);
}`},

{ name: 'Above', tint: [.060,.072,.090], key: [-.62,-.78], dot: ['#f3c9b4','#54788f'], src: `
const vec3 SUN = normalize(vec3(-.62,.17,1.));
float f3(vec3 q){ float a = .5*n3(q); q=q*2.03+vec3(1.7,9.2,3.1); a+=.25*n3(q); q=q*2.01+5.; a+=.125*n3(q); q=q*2.02; return a+.0625*n3(q); }
float den(vec3 p){ return clamp(-.86-p.y*1.05+3.15*f3(p*vec3(.31,.46,.31)+vec3(uT*(.012+.03*uE),-uT*.006,0.))+.55*n2(p.xz*.085),0.,1.); }
vec3 sky(vec3 rd){
  float y = max(rd.y,0.), s = max(dot(rd,SUN),0.);
  vec3 c = mix(vec3(.80,.48,.36), vec3(.24,.40,.50), smoothstep(-.02,.20,y));
  c = mix(c, vec3(.030,.095,.175), smoothstep(.06,.58,y));
  return c + vec3(1.,.60,.40)*(pow(s,6.)*.34+pow(s,60.)*.42) + vec3(1.,.93,.84)*smoothstep(.99972,.99984,s)*2.6;
}
void main(){
  vec2 uv = (gl_FragCoord.xy+uJ-.5*uRes)/uRes.y;
  float t = uT*(.10+.22*uE);
  vec3 ro = vec3(uM.x*.5, 2.55-uM.y*.22, t), rd = normalize(vec3(uv.x+uM.x*.04, uv.y-.10-uM.y*.02, 1.05+uPush*.16));
  vec3 bg = sky(rd), haze = mix(vec3(.36,.38,.43), vec3(1.05,.62,.42), pow(max(dot(rd,SUN),0.),4.));
  vec4 s = vec4(0.); float top = 1.75;
  float d = rd.y<0. ? max(.1,(top-ro.y)/rd.y) : 1e3;
  d += fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5)*.12;
  for(int i=0;i<70;i++){
    if(d>46.||s.a>.985) break; vec3 p = ro+rd*d; if(p.y<-2.2) break;
    float k = den(p);
    if(k>.01){
      float l = clamp((k-den(p+SUN*.42))*1.9+.08,0.,1.);
      vec3 c = mix(vec3(.96,.93,.90),vec3(.20,.25,.32),k)*(vec3(.17,.28,.38)+vec3(1.75,.86,.50)*l*2.5);
      c = mix(c, haze, 1.-exp(-.0008*d*d));
      float a = k*.58; s += vec4(c*a,a)*(1.-s.a);
    }
    d += max(.10,.030*d);
  }
  vec3 c = mix(bg, haze, smoothstep(.05,-.02,rd.y)*.75)*(1.-s.a)+s.rgb;
  o = vec4(film(c*.60),1.);
}`}];

const BLEND = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D s; uniform vec2 px; out vec4 o; void main(){ o=texture(s,uv+px); }`;
const QUAD = `#version 300 es
in vec2 a; out vec2 uv; void main(){ uv=a*.5+.5; gl_Position=vec4(a,0.,1.); }`;

const DOWN = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D s; uniform vec2 px; out vec4 o;
void main(){ o=(texture(s,uv)*4.+texture(s,uv+px*vec2(1,1))+texture(s,uv+px*vec2(-1,1))+texture(s,uv+px*vec2(1,-1))+texture(s,uv-px))/8.; }`;
const UP = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D s; uniform vec2 px; out vec4 o;
void main(){ o=(texture(s,uv+px*vec2(-2,0))+texture(s,uv+px*vec2(2,0))+texture(s,uv+px*vec2(0,2))+texture(s,uv+px*vec2(0,-2))
 +2.*(texture(s,uv+px*vec2(-1,1))+texture(s,uv+px*vec2(1,1))+texture(s,uv+px*vec2(1,-1))+texture(s,uv-px)))/12.; }`;

// Clicks travel outward as a ring; both the scene and every pane bend as it passes.
const RIPPLE = `
uniform vec4 uRip[4];
vec3 ripple(vec2 p){ vec3 r=vec3(0.); for(int i=0;i<4;i++){ vec4 k=uRip[i]; if(k.w<=0.) continue;
  vec2 d=p-k.xy; float l=length(d)+.01, x=(l-k.z*1500.)/(46.+k.z*90.), e=exp(-x*x)*k.w*exp(-k.z*3.4);
  r+=vec3(d/l*e*sin(x*2.4)*34., e); } return r; }`;

const BACK = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D s0,s1,b0; uniform vec2 uCss,uFrom; uniform float uWipe,uDim,uT; out vec4 o;
${RIPPLE}
float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec2 p=vec2(uv.x,1.-uv.y)*uCss; vec3 r=ripple(p); vec2 q=(p+r.xy)/uCss; q.y=1.-q.y;
  vec3 c=texture(s0,q).rgb;
  if(uWipe<1.){ float R=uWipe*uWipe*(3.-2.*uWipe)*length(uCss)*1.15, d=length(p-uFrom)-R, e=exp(-d*d/3600.);
    vec2 w=q+vec2(1.,-1.)*normalize(p-uFrom+.01)*e*.05; c=mix(texture(s0,w).rgb, texture(s1,w).rgb, smoothstep(6.,-6.,d)); c+=e*.10; }
  c+=r.z*.035;
  vec2 v=uv-.5; c*=1.-dot(v,v)*.62;
  c=mix(c, texture(b0,q).rgb*.42, uDim);
  c+=(hash(gl_FragCoord.xy+fract(uT)*91.)-.5)*.022;
  o=vec4(c,1.);
}`;

const PANE_V = `#version 300 es
in vec2 a; in vec4 iRect, iPose, iMat, iCol; uniform vec2 uCss;
out vec2 p; flat out vec4 vRect, vPose, vMat, vCol;
void main(){
  vec2 q=a*(iRect.zw+70.); p=q; vRect=iRect; vPose=iPose; vMat=iMat; vCol=iCol;
  q*=iPose.w; float cx=cos(iPose.x), sx=sin(iPose.x), cy=cos(iPose.y), sy=sin(iPose.y);
  float z=-q.x*sy; vec2 s=vec2(q.x*cy, q.y*cx-z*sx); z=q.y*sx+z*cx;
  float w=1.-z/900.; vec2 c=(iRect.xy+s/w)/uCss*2.-1.; gl_Position=vec4(vec2(c.x,-c.y)*w,0.,w);
}`;
// iRect: centre, half size. iPose: tilt x, tilt y, corner radius, scale.
// iMat: opacity, hover, light mode (0 none, 1 orbiting, 2 breathing, 3 steady), seed. iCol: light colour, selected.
const PANE_F = `#version 300 es
precision highp float; in vec2 p; flat in vec4 vRect, vPose, vMat, vCol;
uniform sampler2D s0,s1,b0,b1; uniform vec2 uCss,uPx,uPtr,uKey,uFrom; uniform vec3 uTint; uniform float uT,uWipe,uPtrOn,uSolid; out vec4 o;
${RIPPLE}
float box(vec2 q, vec2 b, float r){ vec2 d=abs(q)-b+r; return length(max(d,0.))+min(max(d.x,d.y),0.)-r; }
vec3 pick(sampler2D a, sampler2D b, vec2 q, float w){ return w<=0.?texture(a,q).rgb:w>=1.?texture(b,q).rgb:mix(texture(a,q).rgb,texture(b,q).rgb,w); }
void main(){
  vec2 b=vRect.zw; float r=min(vPose.z,min(b.x,b.y)), d=box(p,b,r), al=vMat.x, hov=vMat.y; int mode=int(vMat.z+.5); vec3 L=vCol.rgb;
  float breath=.62+.38*sin(uT*2.6+vMat.w), aa=fwidth(d);
  vec2 css=gl_FragCoord.xy/uPx; css.y=uCss.y-css.y; if(vMat.w>=0.) al*=smoothstep(48.,74.,css.y);
  if(d>aa){
    float sh=box(p-vec2(0.,9.+hov*9.),b-3.,r), k=.34*exp(-max(sh,0.)/(15.+hov*13.));
    float g=mode==2?breath*.40:mode==3?.07:mode==1?.05:0.; g=(g+hov*.08)*exp(-d/15.);
    o=vec4(L*g, k*(1.-g))*al*smoothstep(70.,40.,d); return;
  }
  vec2 e=vec2(.75,0.); vec2 n=normalize(vec2(box(p+e.xy,b,r)-box(p-e.xy,b,r), box(p+e.yx,b,r)-box(p-e.yx,b,r))+1e-5);
  float in_=-d, t=clamp(in_/17.,0.,1.), bend=pow(1.-t,2.8);
  vec3 rp=ripple(css);
  vec2 off=-n*bend*(44.+hov*18.) + p*(-.035-.035*hov) + rp.xy*1.5;
  float wp=0.; if(uWipe<1.){ float R=uWipe*uWipe*(3.-2.*uWipe)*length(uCss)*1.15; wp=smoothstep(60.,-60.,length(css-uFrom)-R); }
  vec2 u0=(css+off)/uCss, u1=(css+off*1.10)/uCss, u2=(css+off*1.20)/uCss; u0.y=1.-u0.y; u1.y=1.-u1.y; u2.y=1.-u2.y;
  vec3 frost=vec3(pick(b0,b1,u0,wp).r,pick(b0,b1,u1,wp).g,pick(b0,b1,u2,wp).b);
  vec3 clear=vec3(pick(s0,s1,u0,wp).r,pick(s0,s1,u1,wp).g,pick(s0,s1,u2,wp).b);
  vec3 c=mix(frost,clear,bend*.5);
  float lum=dot(c,vec3(.25,.62,.13)); c=mix(vec3(lum),c,1.34);
  c=c/(1.+lum*.95);                                             // keep bright sky from washing the text out
  float l2=dot(c,vec3(.25,.62,.13)); c*=mix(1.,.40/max(l2,.40),.85);   // a ceiling, so white text always reads
  float body=mix(.47-hov*.05,.26,bend); body=mix(body,.93,uSolid);
  c=mix(c,uTint,body);
  c+=vec3(1.)*(.030*(1.-smoothstep(-b.y,b.y*.4,p.y)));          // light pooling at the top of the sheet
  // rim: key light, its bounce on the far edge, and the pointer as a lamp
  float key=dot(n,normalize(uKey)), rim=smoothstep(1.15,.25,in_), soft=exp(-in_/4.5);
  float pl=uPtrOn*exp(-dot(css-uPtr,css-uPtr)/(2.*170.*170.)), face=uPtrOn*max(0.,dot(n,normalize(uPtr-css+.01)));
  float spec=pow(max(key,0.),2.6)*.74+pow(max(-key,0.),3.4)*.30+.075;
  c+=rim*(spec+pl*(.35+.95*face)+hov*.16)*vec3(1.,.985,.96);
  c+=soft*(pow(max(key,0.),2.)*.10+pl*face*.22);
  c+=pl*(.045+.05*hov);
  if(mode==1){                                                  // working: a light runs round the edge
    float an=atan(p.y/b.y,p.x/b.x)/6.28318+.5, q=fract(an-uT*.17-vMat.w*.13), tail=pow(q,8.)*smoothstep(1.,.955,q);
    c+=L*tail*(rim*1.9+soft*.60+exp(-in_/16.)*.16);
    c+=L*rim*.13;
  } else if(mode==2){ c+=L*breath*(rim*1.05+soft*.30+exp(-in_/46.)*.13); }
  else if(mode==3){ c+=L*(rim*.46+soft*.10); }
  c+=vCol.a*(rim*.95+soft*.15);
  c+=rp.z*(.06+rim*.75);
  float cover=smoothstep(aa,-aa,d); o=vec4(c,1.)*cover*al;
}`;

class Glass {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 is not available');
    this.cv = canvas; this.t = 0; this.scale = .5; this.scene = 0; this.next = -1; this.wipe = 1; this.from = [0, 0]; this.dim = 0; this.push = 0;
    this.rip = []; this.slow = 0; this.warm = 0; this.n = 0; this.energy = .2; this.tint = [...SCENES[0].tint]; this.key = [...SCENES[0].key];
    this.quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    this.inst = gl.createBuffer(); this.data = new Float32Array(16 * 160);
    this.progs = SCENES.map(() => null);
    this.half = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float'); this.mixin = this.prog(QUAD, BLEND); this.down = this.prog(QUAD, DOWN); this.up = this.prog(QUAD, UP); this.back = this.prog(QUAD, BACK); this.pane = this.prog(PANE_V, PANE_F);
    this.vaoQ = this.vao([['a', 2, this.quad]]);
    this.vaoP = gl.createVertexArray(); gl.bindVertexArray(this.vaoP);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); this.attr(this.pane, 'a', 2, 0, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    ['iRect', 'iPose', 'iMat', 'iCol'].forEach((k, i) => this.attr(this.pane, k, 4, 64, i * 16, 1));
    this.noise(); this.sets = [this.targets(), this.targets()];
  }
  attr(p, name, n, stride, off, div) { const gl = this.gl, l = gl.getAttribLocation(p.p, name); if (l < 0) return;
    gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(l, div); }
  vao(list) { const gl = this.gl, v = gl.createVertexArray(); gl.bindVertexArray(v);
    for (const [, n, buf] of list) { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, n, gl.FLOAT, false, 0, 0); } return v; }
  prog(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader failed');
      gl.attachShader(p, s);
    }
    if (vs === QUAD) gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link failed');
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace('[0]', '')] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }
  sceneProg(i) { return this.progs[i] ||= this.prog(QUAD, COMMON + SCENES[i].src); }
  noise() {
    const gl = this.gl, N = 256, a = new Uint8Array(N * N), px = new Uint8Array(N * N * 4); let s = 1337;
    for (let i = 0; i < a.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; a[i] = s >>> 24; }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = (y * N + x) * 4; px[k] = a[y * N + x]; px[k + 1] = a[((y - 17) & 255) * N + ((x - 37) & 255)]; px[k + 3] = 255; }
    this.nz = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.nz); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  }
  targets() { return { k: 0, part: 0, raw: this.fbo(), scene: this.fbo(), chain: [0, 1, 2, 3, 4].map(() => this.fbo()), live: false }; }
  fbo() { const gl = this.gl; return { t: gl.createTexture(), f: gl.createFramebuffer(), w: 0, h: 0 }; }
  size(b, w, h) {
    if (b.w === w && b.h === h) return; const gl = this.gl; b.w = w; b.h = h;
    gl.bindTexture(gl.TEXTURE_2D, b.t); this.half ? gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null) : gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, b.t, 0);
  }
  resize(w, h, dpr) { this.w = w; this.h = h; this.dpr = dpr; this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr); this.fresh = true; }
  go(i, x, y) { if (i === this.scene && this.next < 0 || i === this.next) return;
    if (this.next >= 0) this.land(); this.sceneProg(i); this.next = i; this.sets[1].k = 0; this.wipe = 0; this.from = [x, y]; this.fresh = true; }
  land() { this.sets.reverse(); this.scene = this.next; this.next = -1; this.wipe = 1; }
  splash(x, y, k = 1) { this.rip.unshift({ x, y, t: 0, k }); this.rip.length = Math.min(this.rip.length, 4); }
  tex(p, name, unit, t) { const gl = this.gl; if (!p.u[name]) return; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(p.u[name], unit); }
  to(b) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, b ? b.f : null); gl.viewport(0, 0, b ? b.w : this.cv.width, b ? b.h : this.cv.height); }

  halton(i, b) { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; }
  /** Draws one strip of the scene. The last strip folds the picture into the running average and refreshes the frost. */
  paint(set, i, mouse, parts = 1) {
    const gl = this.gl, p = this.sceneProg(i);
    if (!set.part) {
      const w = Math.max(64, Math.round(this.w * this.scale)), h = Math.max(64, Math.round(this.h * this.scale)), W = Math.round(this.w * .9), H = Math.round(this.h * .9);
      if (set.raw.w !== w || set.raw.h !== h) set.k = 0;
      this.size(set.raw, w, h); this.size(set.scene, W, H); set.chain.forEach((b, k) => this.size(b, Math.max(8, W >> (k + 1)), Math.max(8, H >> (k + 1))));
      set.parts = parts; set.jit = [this.halton(set.k % 8 + 1, 2) - .5, this.halton(set.k % 8 + 1, 3) - .5]; set.now = [this.t, this.energy, this.push, ...mouse];
    }
    const { w, h } = set.raw, jit = set.jit, y0 = Math.floor(h * set.part / set.parts), y1 = Math.floor(h * (set.part + 1) / set.parts), [t, e, push, mx, my] = set.now;
    gl.disable(gl.BLEND); gl.bindVertexArray(this.vaoQ); gl.useProgram(p.p); this.to(set.raw); this.tex(p, 'uN', 0, this.nz); gl.uniform2f(p.u.uJ, ...jit);
    gl.uniform2f(p.u.uRes, w, h); gl.uniform1f(p.u.uT, t); gl.uniform1f(p.u.uE, e); gl.uniform1f(p.u.uPush, push); gl.uniform2f(p.u.uM, mx, my);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, y0, w, y1 - y0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.SCISSOR_TEST);
    if (++set.part < set.parts) return; set.part = 0;
    // each pass is a slightly shifted sample of the picture; averaged, they resolve more detail than one does
    const m = this.mixin; gl.useProgram(m.p); this.to(set.scene); this.tex(m, 's', 0, set.raw.t); gl.uniform2f(m.u.px, -jit[0] / w, -jit[1] / h);
    gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, Math.max(.22, 1 / (++set.k))); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND);
    const pass = (q, src, dst, k) => { gl.useProgram(q.p); this.to(dst); this.tex(q, 's', 0, src.t); gl.uniform2f(q.u.px, k / src.w, k / src.h); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }, c = set.chain;
    pass(this.down, set.scene, c[0], .5); for (let j = 0; j < 4; j++) pass(this.down, c[j], c[j + 1], .5); for (let j = 4; j > 0; j--) pass(this.up, c[j], c[j - 1], .5);
  }

  frame(dt, panes, o) {
    const gl = this.gl, S = SCENES[this.next >= 0 ? this.next : this.scene]; this.n++;
    if (!o.still) this.t += dt;
    for (let i = 0; i < 3; i++) this.tint[i] += (S.tint[i] - this.tint[i]) * Math.min(1, dt * 5);
    for (let i = 0; i < 2; i++) this.key[i] += (S.key[i] - this.key[i]) * Math.min(1, dt * 5);
    this.rip.forEach(r => r.t += dt); this.rip = this.rip.filter(r => r.t < 1.9);
    // Hold frame rate by trading scene resolution, never the glass or the text.
    this.warm += dt; if (o.full && this.warm > 2.5 && this.next < 0) {
      this.slow += ((dt > .0215 ? 1 : 0) - this.slow) * .02;
      if (this.slow > .35 && this.scale > .3) { this.scale -= .05; this.slow = .1; } else if (this.slow < .004 && this.scale < .55 && this.warm > 8) { this.scale += .05; this.warm = 2.5; }
    }
    // the scene repaints about 30 times a second, spread over the frames in between so no single one is heavy
    if (o.full) this.beat = this.beat ? this.beat + (Math.min(dt, .05) - this.beat) * .05 : dt; const parts = !o.full ? 1 : this.beat < .0115 ? 4 : this.beat < .022 ? 2 : 1, A0 = this.sets[0], B0 = this.sets[1];
    if (this.fresh) { A0.part = 0; this.paint(A0, this.scene, o.mouse); } else if (!o.still || A0.k < 16) this.paint(A0, this.scene, o.mouse, parts);
    if (this.next >= 0) {
      if (this.fresh || !B0.k) { B0.part = 0; this.paint(B0, this.next, o.mouse); } else this.paint(B0, this.next, o.mouse, parts);
      this.wipe = Math.min(1, this.wipe + dt * 1.35); if (this.wipe >= 1) this.land();
    }
    this.fresh = false;
    const A = this.sets[0], B = this.next >= 0 ? this.sets[1] : A, rip = new Float32Array(16);
    this.rip.forEach((r, i) => rip.set([r.x, r.y, r.t, r.k], i * 4));
    const share = p => { gl.useProgram(p.p); this.tex(p, 's0', 0, A.scene.t); this.tex(p, 's1', 1, B.scene.t); this.tex(p, 'b0', 2, A.chain[0].t); this.tex(p, 'b1', 3, B.chain[0].t);
      gl.uniform2f(p.u.uCss, this.w, this.h); gl.uniform2f(p.u.uFrom, ...this.from); gl.uniform1f(p.u.uWipe, this.wipe); gl.uniform1f(p.u.uT, this.t); gl.uniform4fv(p.u.uRip, rip); };
    this.to(null); gl.disable(gl.BLEND); gl.bindVertexArray(this.vaoQ); share(this.back); gl.uniform1f(this.back.u.uDim, this.dim); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const n = Math.min(panes.length, 160); if (!n) return;
    for (let i = 0; i < n; i++) this.data.set(panes[i], i * 16);
    const p = this.pane; share(p); gl.bindVertexArray(this.vaoP); gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, n * 16);
    gl.uniform2f(p.u.uPx, this.dpr, this.dpr); gl.uniform2f(p.u.uPtr, ...o.ptr); gl.uniform1f(p.u.uPtrOn, o.on); gl.uniform2f(p.u.uKey, ...this.key);
    gl.uniform3f(p.u.uTint, ...this.tint); gl.uniform1f(p.u.uSolid, o.solid ? 1 : 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }
}
