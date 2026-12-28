import type { LightName, OrbColor } from "./model";

/**
 * The one material of Focus: folded sheets of light, drawn with WebGL. A sheet has one hard, lit
 * edge and a long fade behind it. Orbs are the same sheets on a ball.
 */
export type Palette = number[][];

const palette = (...colors: string[]): Palette =>
  colors.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));

// ground, sheet 1, sheet 2, sheet 3, lit edge, shadow
export const lightPalettes: Record<LightName, Palette> = {
  morning: palette("#edf4ff", "#4c9cff", "#ffab8a", "#86cbff", "#ffffff", "#8db9f7"),
  evening: palette("#22060f", "#ff5630", "#d21f68", "#ff9448", "#ffe0b0", "#14030b"),
  night: palette("#02023a", "#3543e2", "#1846c4", "#5a48d8", "#c3b4ff", "#00001c"),
};

export type OrbName = OrbColor | "none";
export const orbPalettes: Record<OrbName, Palette> = {
  sky: palette("#26357f", "#4b7bff", "#7fd0ff", "#ffc7b0", "#f3f7ff", "#141c55"),
  ember: palette("#7a1238", "#ff5a36", "#ff9d3c", "#b13fd0", "#ffe6c4", "#4a0b2a"),
  meadow: palette("#0d4a52", "#1fa58c", "#b9dc7a", "#3f8fd8", "#fbffe0", "#062c33"),
  iris: palette("#3a1a7a", "#8a5cff", "#f08cd8", "#5f8dff", "#f6e6ff", "#1c0b48"),
  dawn: palette("#8a4a5c", "#ff9f86", "#ffd59a", "#9ab8ff", "#fffaf0", "#4a2540"),
  none: palette("#5d6675", "#8f9bb0", "#b7c0d0", "#767f92", "#ffffff", "#3a4150"),
};
const orbNames = Object.keys(orbPalettes) as OrbName[];

const FRAGMENT = `precision highp float;
uniform vec2 R;uniform float T,P,B,M,S;uniform vec3 C[6];
float E=0.,K=1.;
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
vec3 sheet(vec3 col,vec2 p,vec2 n,float off,float amp,float fr,float ph,vec3 a,vec3 b,float k){
  n=normalize(n);float s=dot(p,vec2(-n.y,n.x));
  float d=dot(p,n)-off-amp*sin(s*fr+ph+T*.21)-amp*.42*sin(s*fr*2.3-ph*1.7-T*.16);
  col=mix(col,C[5],(1.-smoothstep(-.0,.34,-d))*.42*K*step(d,0.));
  float w=.5+.5*sin(s*1.7+ph*2.+T*.1);
  vec3 m=mix(a,b,w);
  // On dark ground the weak colour channels fade first, so orange turns red and not brown.
  float dark=1.-smoothstep(.2,.7,dot(C[0],vec3(.33)));
  vec3 f=pow(vec3(exp(-max(d,0.)*k)),mix(vec3(1.),1.9-1.25*m/max(m.r,max(m.g,m.b)),dark));
  vec3 c=mix(C[0],m,f);
  float rim=K*exp(-max(d,0.)*15.)*(.35+.65*smoothstep(.1,.95,.5+.5*sin(s*2.1+ph*3.1+T*.13)));
  c=mix(c,C[4],rim*.92);
  float e=1.6/R.y+E;return mix(col,c,smoothstep(-e,e,d));}
void main(){
  vec2 uv=gl_FragCoord.xy/R;float g=hash(gl_FragCoord.xy)-.5;
  if(M<.5){
    float a=R.x/R.y;vec2 p=vec2((uv.x-1.)*a-S,uv.y);float q=P*.26;vec3 c=C[0];
    c=mix(c,C[2],.55*exp(-3.2*length((p-vec2(-.15,1.05))*vec2(.8,1.))));
    c=sheet(c,p,vec2(.72,.62),-.62-q,.11,2.6,.4,C[1],C[2],1.25);
    c=sheet(c,p,vec2(.93,-.36),-.72-q*.8,.13,2.9,2.1,C[2],C[3],1.9);
    c=sheet(c,p,vec2(.6,-.8),-.62-q*.5,.10,3.1,4.2,C[1],C[3],1.7);
    c=sheet(c,p,vec2(.98,.3),-.02-q*.6,.12,2.4,5.6,C[3],C[1],1.6);
    float veil=smoothstep(-a*.74,-a*.34,p.x+q*.25+.1*sin(uv.y*3.+T*.12));
    c=mix(C[0],c,veil);
    float b=B*exp(-pow((uv.x-(1.25-B*1.5))*2.2,2.));b=clamp(b,0.,1.);
    vec3 hot=mix(mix(C[2],C[1],smoothstep(0.,.45,b)),C[4],smoothstep(.45,1.,b)*.7);c=mix(c,hot,smoothstep(0.,.55,b)*.9);
    gl_FragColor=vec4(c+g*.035,1.);
  }else{
    E=.2;K=.32;
    vec2 p=(uv-.5)*2.9;float r=length(p);
    float t=T*.12+M;vec2 w=mat2(cos(t),-sin(t),sin(t),cos(t))*p*(.86+.3*r*r);vec3 c=mix(C[0],C[1],.5+.5*w.y);
    c=sheet(c,w,vec2(.7,.7),-.35,.16,2.,M,C[1],C[2],1.5);
    c=sheet(c,w,vec2(-.5,.86),.12,.18,1.8,M*2.,C[2],C[3],1.7);
    c=sheet(c,w,vec2(.9,-.4),.42,.14,2.2,M*3.,C[3],C[1],1.3);
    c=mix(c,C[5],smoothstep(.45,1.05,r)*.3*smoothstep(-.6,.9,-p.y+p.x*.4));
    float ball=1.-smoothstep(.9,1.03,r+g*.05);
    float halo=exp(-max(r-.92,0.)*5.4)*.55*(1.-smoothstep(1.1,1.42,r));
    vec3 h=mix(C[1],C[3],.5+.5*p.x);float al=max(ball,halo+g*.02*halo);
    vec3 o=mix(h,c+g*.04,ball);gl_FragColor=vec4(o*al,al);
  }}`;
const VERTEX = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
const UNIFORMS = ["R", "T", "P", "B", "M", "S", "C"] as const;

type Painter = {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  at: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
};
let painter: Painter | null | undefined;

function createPainter(): Painter | null {
  const canvas = document.createElement("canvas");
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl", {
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      antialias: false,
    });
  } catch {
    /* no WebGL here */
  }
  const program = gl?.createProgram();
  if (!gl || !program) return null;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "a");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  // After a graphics reset the next drawing starts over with a new context.
  canvas.addEventListener("webglcontextlost", () => {
    painter = undefined;
  });
  const context = gl;
  const at = Object.fromEntries(
    UNIFORMS.map((name) => [name, context.getUniformLocation(program, name)]),
  ) as Painter["at"];
  return { canvas, gl, at };
}

function getPainter(): Painter | null {
  if (painter === undefined) painter = typeof document === "undefined" ? null : createPainter();
  return painter;
}

/** False without WebGL; the page then shows plain gradients instead. */
export const canPaint = () => getPainter() !== null;

type PaintOptions = {
  time?: number;
  progress?: number;
  burst?: number;
  /** 0 is the card, 1 and up are orbs (a different fold for each number). */
  mode?: number;
  scale?: number;
  size?: { width: number; height: number };
};

/** Draws the light into a normal 2D canvas on the page. */
export function paint(target: HTMLCanvasElement, colors: Palette, options: PaintOptions = {}) {
  const p = getPainter();
  if (!p) return;
  const { time = 0, progress = 0, burst = 0, mode = 0, scale = 1 } = options;
  const { width, height } = options.size ?? {
    width: target.clientWidth,
    height: target.clientHeight,
  };
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  if (!w || !h) return;
  const { canvas, gl, at } = p;
  for (const c of [canvas, target])
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform2f(at.R, w, h);
  gl.uniform1f(at.T, time);
  gl.uniform1f(at.P, progress);
  gl.uniform1f(at.B, burst);
  gl.uniform1f(at.M, mode);
  // Text keeps its size on a small card, so there the folds move out to the right.
  gl.uniform1f(at.S, Math.max(0, 880 - width) / height / 2);
  gl.uniform3fv(at.C, colors.flat());
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const context = target.getContext("2d");
  context?.clearRect(0, 0, w, h);
  context?.drawImage(canvas, 0, 0);
}

export const orbMode = (name: OrbName) => 1 + orbNames.indexOf(name);

const pictures = new Map<OrbName, string>();
/** Small orbs are drawn once and reused as pictures. */
export function orbPicture(name: OrbName): string {
  const known = pictures.get(name);
  if (known !== undefined) return known;
  if (!canPaint()) return "";
  const canvas = document.createElement("canvas");
  paint(canvas, orbPalettes[name], {
    mode: orbMode(name),
    time: 4,
    size: { width: 120, height: 120 },
  });
  const picture = canvas.toDataURL();
  pictures.set(name, picture);
  return picture;
}

/** The light that fits the time of day. */
export function lightAt(hour: number): LightName {
  if (hour >= 5 && hour < 16) return "morning";
  return hour >= 16 && hour < 21 ? "evening" : "night";
}
