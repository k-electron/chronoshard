import { Filter, GlProgram, GpuProgram, UniformGroup, defaultFilterVert } from "pixi.js";

export interface ChronoPostParams {
  slowBlend?: number;
  aberration?: number;
  bloom?: number;
  bossPulse?: number;
  time?: number;
}

const CHRONO_POST_FRAG = `
uniform vec4 uInputSize;
uniform vec4 uInputPixel;
uniform vec4 uInputClamp;
uniform vec4 uOutputFrame;
uniform float uSlowBlend;
uniform float uAberration;
uniform float uBloom;
uniform float uBossPulse;
uniform float uTime;
uniform sampler2D uTexture;

in vec2 vTextureCoord;
out vec4 finalColor;

void main(void) {
  vec2 uv = clamp(vTextureCoord, uInputClamp.xy, uInputClamp.zw);
  vec2 suv = clamp(
    vTextureCoord * uInputSize.xy / max(uOutputFrame.zw, vec2(1.0)),
    vec2(0.0),
    vec2(1.0)
  );
  vec2 delta = suv - vec2(0.5);
  float dist = length(delta);

  vec4 base = texture(uTexture, uv);
  vec3 col = base.a > 0.0001 ? base.rgb / base.a : base.rgb;

  vec3 lumaW = vec3(0.2126, 0.7152, 0.0722);

  if (uAberration > 0.0001) {
    vec2 uvScale = uOutputFrame.zw * uInputSize.zw;
    vec2 caOffset = delta * (uAberration * 0.0075) * uvScale;
    vec4 rSample = texture(uTexture, clamp(vTextureCoord + caOffset, uInputClamp.xy, uInputClamp.zw));
    vec4 bSample = texture(uTexture, clamp(vTextureCoord - caOffset, uInputClamp.xy, uInputClamp.zw));
    float rVal = rSample.a > 0.0001 ? rSample.r / rSample.a : rSample.r;
    float bVal = bSample.a > 0.0001 ? bSample.b / bSample.a : bSample.b;
    float caMix = clamp(uAberration, 0.0, 1.0);
    col.r = mix(col.r, rVal, caMix);
    col.b = mix(col.b, bVal, caMix);
  }

  if (uBloom > 0.0001) {
    vec2 bOff = uInputPixel.zw * 1.5;
    vec4 s0 = texture(uTexture, clamp(vTextureCoord + vec2(bOff.x, bOff.y), uInputClamp.xy, uInputClamp.zw));
    vec4 s1 = texture(uTexture, clamp(vTextureCoord + vec2(-bOff.x, bOff.y), uInputClamp.xy, uInputClamp.zw));
    vec4 s2 = texture(uTexture, clamp(vTextureCoord + vec2(bOff.x, -bOff.y), uInputClamp.xy, uInputClamp.zw));
    vec4 s3 = texture(uTexture, clamp(vTextureCoord + vec2(-bOff.x, -bOff.y), uInputClamp.xy, uInputClamp.zw));
    vec3 bloomAccum =
      s0.rgb * max(0.0, dot(s0.rgb, lumaW) - 0.62) +
      s1.rgb * max(0.0, dot(s1.rgb, lumaW) - 0.62) +
      s2.rgb * max(0.0, dot(s2.rgb, lumaW) - 0.62) +
      s3.rgb * max(0.0, dot(s3.rgb, lumaW) - 0.62);
    col += bloomAccum * 0.25 * uBloom * 0.36;
  }

  // Subtle crisp arcade scanline shimmer
  float scan = 0.965 + 0.035 * sin(gl_FragCoord.y * 1.5708);
  col *= scan;

  if (uSlowBlend > 0.0001) {
    float luma = dot(col, lumaW);
    col = mix(col, vec3(luma), uSlowBlend * 0.24);
    col = mix(col, col * vec3(0.88, 1.0, 1.1), uSlowBlend * 0.3);
    float vig = 1.0 - smoothstep(0.45, 0.95, dist);
    col *= mix(1.0 - uSlowBlend * 0.22, 1.0, vig);
  }

  if (uBossPulse > 0.0001) {
    float ringRadius = mix(0.06, 0.78, 1.0 - uBossPulse);
    float ringDist = abs(dist - ringRadius);
    float ring = 1.0 - smoothstep(0.0, 0.045, ringDist);
    float shimmer = 0.92 + 0.08 * sin(dist * 32.0 - uTime * 9.0);
    col += vec3(0.98, 0.88, 0.4) * ring * uBossPulse * 0.34 * shimmer;
  }

  col = clamp(col, vec3(0.0), vec3(1.0));
  finalColor = vec4(col * base.a, base.a);
}
`;

const CHRONO_POST_WGSL = `
struct GlobalFilterUniforms {
  uInputSize: vec4<f32>,
  uInputPixel: vec4<f32>,
  uInputClamp: vec4<f32>,
  uOutputFrame: vec4<f32>,
  uGlobalFrame: vec4<f32>,
  uOutputTexture: vec4<f32>,
};

struct ChronoUniforms {
  uSlowBlend: f32,
  uAberration: f32,
  uBloom: f32,
  uBossPulse: f32,
  uTime: f32,
};

@group(0) @binding(0) var<uniform> gfu: GlobalFilterUniforms;
@group(0) @binding(1) var uTexture: texture_2d<f32>;
@group(0) @binding(2) var uSampler: sampler;

@group(1) @binding(0) var<uniform> chronoUniforms: ChronoUniforms;

struct VSOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

fn filterVertexPosition(aPosition: vec2<f32>) -> vec4<f32> {
  var position = aPosition * gfu.uOutputFrame.zw + gfu.uOutputFrame.xy;
  position.x = position.x * (2.0 / gfu.uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * gfu.uOutputTexture.z / gfu.uOutputTexture.y) - gfu.uOutputTexture.z;
  return vec4<f32>(position, 0.0, 1.0);
}

fn filterTextureCoord(aPosition: vec2<f32>) -> vec2<f32> {
  return aPosition * (gfu.uOutputFrame.zw * gfu.uInputSize.zw);
}

@vertex
fn mainVertex(@location(0) aPosition: vec2<f32>) -> VSOutput {
  return VSOutput(
    filterVertexPosition(aPosition),
    filterTextureCoord(aPosition)
  );
}

@fragment
fn mainFragment(@builtin(position) pos: vec4<f32>, @location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let clampedUv = clamp(uv, gfu.uInputClamp.xy, gfu.uInputClamp.zw);
  let suv = clamp(
    uv * gfu.uInputSize.xy / max(gfu.uOutputFrame.zw, vec2<f32>(1.0)),
    vec2<f32>(0.0),
    vec2<f32>(1.0)
  );
  let delta = suv - vec2<f32>(0.5);
  let dist = length(delta);

  let base = textureSample(uTexture, uSampler, clampedUv);
  var col = base.rgb;
  if (base.a > 0.0001) {
    col = base.rgb / base.a;
  }

  let lumaW = vec3<f32>(0.2126, 0.7152, 0.0722);

  if (chronoUniforms.uAberration > 0.0001) {
    let uvScale = gfu.uOutputFrame.zw * gfu.uInputSize.zw;
    let caOffset = delta * (chronoUniforms.uAberration * 0.0075) * uvScale;
    let rSample = textureSample(uTexture, uSampler, clamp(uv + caOffset, gfu.uInputClamp.xy, gfu.uInputClamp.zw));
    let bSample = textureSample(uTexture, uSampler, clamp(uv - caOffset, gfu.uInputClamp.xy, gfu.uInputClamp.zw));
    var rVal = rSample.r;
    if (rSample.a > 0.0001) {
      rVal = rSample.r / rSample.a;
    }
    var bVal = bSample.b;
    if (bSample.a > 0.0001) {
      bVal = bSample.b / bSample.a;
    }
    let caMix = clamp(chronoUniforms.uAberration, 0.0, 1.0);
    col.r = mix(col.r, rVal, caMix);
    col.b = mix(col.b, bVal, caMix);
  }

  if (chronoUniforms.uBloom > 0.0001) {
    let bOff = gfu.uInputPixel.zw * 1.5;
    let s0 = textureSample(uTexture, uSampler, clamp(uv + vec2<f32>(bOff.x, bOff.y), gfu.uInputClamp.xy, gfu.uInputClamp.zw));
    let s1 = textureSample(uTexture, uSampler, clamp(uv + vec2<f32>(-bOff.x, bOff.y), gfu.uInputClamp.xy, gfu.uInputClamp.zw));
    let s2 = textureSample(uTexture, uSampler, clamp(uv + vec2<f32>(bOff.x, -bOff.y), gfu.uInputClamp.xy, gfu.uInputClamp.zw));
    let s3 = textureSample(uTexture, uSampler, clamp(uv + vec2<f32>(-bOff.x, -bOff.y), gfu.uInputClamp.xy, gfu.uInputClamp.zw));
    let bloomAccum =
      s0.rgb * max(0.0, dot(s0.rgb, lumaW) - 0.62) +
      s1.rgb * max(0.0, dot(s1.rgb, lumaW) - 0.62) +
      s2.rgb * max(0.0, dot(s2.rgb, lumaW) - 0.62) +
      s3.rgb * max(0.0, dot(s3.rgb, lumaW) - 0.62);
    col += bloomAccum * 0.25 * chronoUniforms.uBloom * 0.36;
  }

  let scan = 0.965 + 0.035 * sin(pos.y * 1.5708);
  col *= scan;

  if (chronoUniforms.uSlowBlend > 0.0001) {
    let luma = dot(col, lumaW);
    col = mix(col, vec3<f32>(luma), chronoUniforms.uSlowBlend * 0.24);
    col = mix(col, col * vec3<f32>(0.88, 1.0, 1.1), chronoUniforms.uSlowBlend * 0.3);
    let vig = 1.0 - smoothstep(0.45, 0.95, dist);
    col *= mix(1.0 - chronoUniforms.uSlowBlend * 0.22, 1.0, vig);
  }

  if (chronoUniforms.uBossPulse > 0.0001) {
    let ringRadius = mix(0.06, 0.78, 1.0 - chronoUniforms.uBossPulse);
    let ringDist = abs(dist - ringRadius);
    let ring = 1.0 - smoothstep(0.0, 0.045, ringDist);
    let shimmer = 0.92 + 0.08 * sin(dist * 32.0 - chronoUniforms.uTime * 9.0);
    col += vec3<f32>(0.98, 0.88, 0.4) * ring * chronoUniforms.uBossPulse * 0.34 * shimmer;
  }

  col = clamp(col, vec3<f32>(0.0), vec3<f32>(1.0));
  return vec4<f32>(col * base.a, base.a);
}
`;

export class ChronoPostFilter extends Filter {
  private readonly chronoUniforms: UniformGroup<{
    uSlowBlend: { value: number; type: "f32" };
    uAberration: { value: number; type: "f32" };
    uBloom: { value: number; type: "f32" };
    uBossPulse: { value: number; type: "f32" };
    uTime: { value: number; type: "f32" };
  }>;

  constructor() {
    const glProgram = GlProgram.from({
      vertex: defaultFilterVert,
      fragment: CHRONO_POST_FRAG,
      name: "chrono-post-filter",
      preferredFragmentPrecision: "highp",
    });
    const gpuProgram = GpuProgram.from({
      vertex: {
        source: CHRONO_POST_WGSL,
        entryPoint: "mainVertex",
      },
      fragment: {
        source: CHRONO_POST_WGSL,
        entryPoint: "mainFragment",
      },
    });
    const chronoUniforms = new UniformGroup({
      uSlowBlend: { value: 0, type: "f32" },
      uAberration: { value: 0, type: "f32" },
      uBloom: { value: 0, type: "f32" },
      uBossPulse: { value: 0, type: "f32" },
      uTime: { value: 0, type: "f32" },
    });

    super({
      glProgram,
      gpuProgram,
      padding: 0,
      resolution: "inherit",
      resources: {
        chronoUniforms,
      },
    });

    this.chronoUniforms = chronoUniforms;
  }

  get slowBlend(): number {
    return this.chronoUniforms.uniforms.uSlowBlend;
  }

  set slowBlend(value: number) {
    this.chronoUniforms.uniforms.uSlowBlend = value;
  }

  get aberration(): number {
    return this.chronoUniforms.uniforms.uAberration;
  }

  set aberration(value: number) {
    this.chronoUniforms.uniforms.uAberration = value;
  }

  get bloom(): number {
    return this.chronoUniforms.uniforms.uBloom;
  }

  set bloom(value: number) {
    this.chronoUniforms.uniforms.uBloom = value;
  }

  get bossPulse(): number {
    return this.chronoUniforms.uniforms.uBossPulse;
  }

  set bossPulse(value: number) {
    this.chronoUniforms.uniforms.uBossPulse = value;
  }

  get time(): number {
    return this.chronoUniforms.uniforms.uTime;
  }

  set time(value: number) {
    this.chronoUniforms.uniforms.uTime = value;
  }

  updateParams(params: ChronoPostParams): void {
    if (params.slowBlend !== undefined) this.slowBlend = params.slowBlend;
    if (params.aberration !== undefined) this.aberration = params.aberration;
    if (params.bloom !== undefined) this.bloom = params.bloom;
    if (params.bossPulse !== undefined) this.bossPulse = params.bossPulse;
    if (params.time !== undefined) this.time = params.time;
  }
}

export function createChronoPostFilterSafe(): ChronoPostFilter | null {
  try {
    return new ChronoPostFilter();
  } catch {
    return null;
  }
}
