import type { TerrainType, WorldSnapshot } from '../core/types.ts';
import type { CameraState } from './isometricRenderer.ts';
import { gridToScreen } from './isometricRenderer.ts';
import { collectVisibleTerrainChunks } from './terrainCanvasBaker.ts';
import type { FogOfWarManager } from './fogOfWar.ts';

const ISO_TILE_W = 64;
const ISO_TILE_H = 32;
const MAX_GL_CHUNK_TEXTURES = 256;

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vsSource: string,
  fsSource: string,
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

// ---------------------------------------------------------------------------
// 1. Hardware WebGL2 Terrain & Backdrop Renderer (Bottom GPU Layer)
// ---------------------------------------------------------------------------

const TERRAIN_SOLID_VS = `#version 300 es
precision highp float;
in vec2 a_pos;
uniform vec2 u_viewSize;
void main() {
  vec2 ndc = (a_pos / u_viewSize) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}
`;

const TERRAIN_SOLID_FS = `#version 300 es
precision mediump float;
uniform vec4 u_color;
out vec4 outColor;
void main() {
  outColor = u_color;
}
`;

const TERRAIN_QUAD_VS = `#version 300 es
precision highp float;
in vec2 a_unit;
uniform vec2 u_viewSize;
uniform vec4 u_rect; // x, y, w, h in CSS pixels
out vec2 v_uv;
void main() {
  vec2 px = u_rect.xy + a_unit * u_rect.zw;
  vec2 ndc = (px / u_viewSize) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  v_uv = a_unit;
}
`;

const TERRAIN_QUAD_FS = `#version 300 es
precision mediump float;
uniform sampler2D u_tex;
in vec2 v_uv;
out vec4 outColor;
void main() {
  outColor = texture(u_tex, v_uv);
}
`;

interface CachedGlChunkTex {
  sig: string;
  canvas: HTMLCanvasElement;
  tex: WebGLTexture;
}

export class WebGL2TerrainRenderer {
  private gl: WebGL2RenderingContext | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private solidProg: WebGLProgram | null = null;
  private quadProg: WebGLProgram | null = null;
  private solidVao: WebGLVertexArrayObject | null = null;
  private solidVbo: WebGLBuffer | null = null;
  private quadVao: WebGLVertexArrayObject | null = null;
  private quadVbo: WebGLBuffer | null = null;

  private uSolidViewSize: WebGLUniformLocation | null = null;
  private uSolidColor: WebGLUniformLocation | null = null;
  private uQuadViewSize: WebGLUniformLocation | null = null;
  private uQuadRect: WebGLUniformLocation | null = null;
  private uQuadTex: WebGLUniformLocation | null = null;

  private chunkTextures = new Map<string, CachedGlChunkTex>();
  private diamondVerts = new Float32Array(12);
  private lost = false;

  public init(canvas: HTMLCanvasElement): boolean {
    if (this.canvas === canvas && this.gl && !this.lost) return true;
    this.dispose();

    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return false;

    const solidProg = createProgram(gl, TERRAIN_SOLID_VS, TERRAIN_SOLID_FS);
    const quadProg = createProgram(gl, TERRAIN_QUAD_VS, TERRAIN_QUAD_FS);
    if (!solidProg || !quadProg) {
      if (solidProg) gl.deleteProgram(solidProg);
      if (quadProg) gl.deleteProgram(quadProg);
      return false;
    }

    // Solid diamond VAO/VBO (2 triangles = 6 vertices)
    const solidVao = gl.createVertexArray();
    const solidVbo = gl.createBuffer();
    gl.bindVertexArray(solidVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, solidVbo);
    gl.bufferData(gl.ARRAY_BUFFER, 12 * 4, gl.DYNAMIC_DRAW);
    const solidLoc = gl.getAttribLocation(solidProg, 'a_pos');
    gl.enableVertexAttribArray(solidLoc);
    gl.vertexAttribPointer(solidLoc, 2, gl.FLOAT, false, 0, 0);

    // Textured unit quad VAO/VBO (triangle strip: 0,0 -> 1,0 -> 0,1 -> 1,1)
    const quadVao = gl.createVertexArray();
    const quadVbo = gl.createBuffer();
    gl.bindVertexArray(quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const quadLoc = gl.getAttribLocation(quadProg, 'a_unit');
    gl.enableVertexAttribArray(quadLoc);
    gl.vertexAttribPointer(quadLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.canvas = canvas;
    this.gl = gl;
    this.solidProg = solidProg;
    this.quadProg = quadProg;
    this.solidVao = solidVao;
    this.solidVbo = solidVbo;
    this.quadVao = quadVao;
    this.quadVbo = quadVbo;
    this.uSolidViewSize = gl.getUniformLocation(solidProg, 'u_viewSize');
    this.uSolidColor = gl.getUniformLocation(solidProg, 'u_color');
    this.uQuadViewSize = gl.getUniformLocation(quadProg, 'u_viewSize');
    this.uQuadRect = gl.getUniformLocation(quadProg, 'u_rect');
    this.uQuadTex = gl.getUniformLocation(quadProg, 'u_tex');
    this.lost = false;

    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    return true;
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
  };

  public isReady(): boolean {
    return Boolean(this.gl && !this.lost && !this.gl.isContextLost());
  }

  private getOrUploadChunkTexture(
    key: string,
    sig: string,
    chunkCanvas: HTMLCanvasElement,
  ): WebGLTexture | null {
    const gl = this.gl;
    if (!gl) return null;

    const existing = this.chunkTextures.get(key);
    if (existing && existing.sig === sig && existing.canvas === chunkCanvas) {
      // Refresh LRU order
      this.chunkTextures.delete(key);
      this.chunkTextures.set(key, existing);
      return existing.tex;
    }

    let tex: WebGLTexture;
    if (existing) {
      tex = existing.tex;
      this.chunkTextures.delete(key);
    } else {
      const created = gl.createTexture();
      if (!created) return null;
      tex = created;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      chunkCanvas,
    );

    this.chunkTextures.set(key, { sig, canvas: chunkCanvas, tex });
    while (this.chunkTextures.size > MAX_GL_CHUNK_TEXTURES) {
      const oldest = this.chunkTextures.entries().next().value as
        | [string, CachedGlChunkTex]
        | undefined;
      if (!oldest) break;
      gl.deleteTexture(oldest[1].tex);
      this.chunkTextures.delete(oldest[0]);
    }
    return tex;
  }

  public render(
    cssWidth: number,
    cssHeight: number,
    dpr: number,
    camera: CameraState,
    snapshot: WorldSnapshot,
    overrideMap: Record<string, TerrainType>,
    fogActive: boolean,
    isChunkExplored?: (cx0: number, cy0: number, cx1: number, cy1: number) => boolean,
  ): boolean {
    const gl = this.gl;
    const canvas = this.canvas;
    if (!gl || !canvas || this.lost || gl.isContextLost()) return false;

    const targetW = Math.max(1, Math.floor(cssWidth * dpr));
    const targetH = Math.max(1, Math.floor(cssHeight * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    gl.viewport(0, 0, targetW, targetH);

    // 1. Clear backdrop (pure black under Fog of War, dark woodland in editor)
    if (fogActive) {
      gl.clearColor(0, 0, 0, 1);
    } else {
      gl.clearColor(0.082, 0.118, 0.082, 1);
    }
    gl.clear(gl.COLOR_BUFFER_BIT);

    // 2. Seamless sunlit meadow diamond underneath baked chunks (instant coverage during pan/zoom)
    const mapW = snapshot.mapWidth;
    const mapH = snapshot.mapHeight;
    const pTop = gridToScreen(-0.5, -0.5, camera, cssWidth, cssHeight);
    const pRight = gridToScreen(mapW - 0.5, -0.5, camera, cssWidth, cssHeight);
    const pBottom = gridToScreen(mapW - 0.5, mapH - 0.5, camera, cssWidth, cssHeight);
    const pLeft = gridToScreen(-0.5, mapH - 0.5, camera, cssWidth, cssHeight);

    const dv = this.diamondVerts;
    dv[0] = pTop.sx;
    dv[1] = pTop.sy;
    dv[2] = pRight.sx;
    dv[3] = pRight.sy;
    dv[4] = pBottom.sx;
    dv[5] = pBottom.sy;
    dv[6] = pTop.sx;
    dv[7] = pTop.sy;
    dv[8] = pBottom.sx;
    dv[9] = pBottom.sy;
    dv[10] = pLeft.sx;
    dv[11] = pLeft.sy;

    gl.disable(gl.BLEND);
    gl.useProgram(this.solidProg);
    gl.uniform2f(this.uSolidViewSize, cssWidth, cssHeight);
    // Natural sunlit summer meadow base (#6F8736 -> 111/255, 135/255, 54/255)
    gl.uniform4f(this.uSolidColor, 0.4353, 0.5294, 0.2118, 1.0);
    gl.bindVertexArray(this.solidVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.solidVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, dv);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // 3. Draw all visible pre-baked 16x16 terrain chunks directly from VRAM textures
    const draws = collectVisibleTerrainChunks(
      cssWidth,
      cssHeight,
      camera,
      snapshot,
      overrideMap,
      isChunkExplored,
    );

    if (draws.length > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.quadProg);
      gl.uniform2f(this.uQuadViewSize, cssWidth, cssHeight);
      gl.uniform1i(this.uQuadTex, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(this.quadVao);

      for (let i = 0; i < draws.length; i++) {
        const d = draws[i];
        const tex = this.getOrUploadChunkTexture(d.key, d.sig, d.canvas);
        if (!tex) continue;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform4f(this.uQuadRect, d.drawX, d.drawY, d.drawW, d.drawH);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    gl.bindVertexArray(null);
    return true;
  }

  public dispose(): void {
    if (this.canvas) {
      this.canvas.removeEventListener('webglcontextlost', this.handleContextLost, false);
    }
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      for (const entry of this.chunkTextures.values()) {
        gl.deleteTexture(entry.tex);
      }
      if (this.solidVbo) gl.deleteBuffer(this.solidVbo);
      if (this.solidVao) gl.deleteVertexArray(this.solidVao);
      if (this.quadVbo) gl.deleteBuffer(this.quadVbo);
      if (this.quadVao) gl.deleteVertexArray(this.quadVao);
      if (this.solidProg) gl.deleteProgram(this.solidProg);
      if (this.quadProg) gl.deleteProgram(this.quadProg);
    }
    this.chunkTextures.clear();
    this.gl = null;
    this.canvas = null;
    this.solidProg = null;
    this.quadProg = null;
    this.solidVao = null;
    this.solidVbo = null;
    this.quadVao = null;
    this.quadVbo = null;
    this.lost = false;
  }
}

// ---------------------------------------------------------------------------
// 2. Hardware WebGL2 Fog of War GLSL Shader Renderer (Top GPU Layer)
// ---------------------------------------------------------------------------

const FOG_FULLSCREEN_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

const FOG_GAUSSIAN_FS = `#version 300 es
precision highp float;
uniform sampler2D u_fogTex;
uniform vec2 u_viewSize;   // CSS width, height
uniform float u_dpr;
uniform vec2 u_camOffset;  // camera.offsetX, camera.offsetY
uniform vec2 u_halfTile;   // (ISO_TILE_W * z) / 2, (ISO_TILE_H * z) / 2
uniform vec2 u_mapSize;    // mapW, mapH
out vec4 outColor;

float sampleTileOpacity(vec2 g) {
  // Outside map bounds: extend pure black if nearest rim tile is unexplored, clear if explored
  vec2 uv = (g + 0.5) / u_mapSize;
  float v = texture(u_fogTex, clamp(uv, 0.5 / u_mapSize, 1.0 - 0.5 / u_mapSize)).r;
  if (g.x < -0.5 || g.y < -0.5 || g.x > u_mapSize.x - 0.5 || g.y > u_mapSize.y - 0.5) {
    // Smooth 2-tile outer bleed for unexplored rims so tall trees/mountains never poke out
    vec2 distOut = max(vec2(0.0), max(vec2(-0.5) - g, g - (u_mapSize - 0.5)));
    float edgeFade = 1.0 - smoothstep(1.2, 2.2, max(distOut.x, distOut.y));
    return v > 0.72 ? edgeFade : 0.0;
  }
  return v;
}

void main() {
  float sx = gl_FragCoord.x / u_dpr;
  float sy = u_viewSize.y - (gl_FragCoord.y / u_dpr);

  float rx = sx - u_viewSize.x * 0.5 - u_camOffset.x;
  float ry = sy - u_viewSize.y * 0.14 - u_camOffset.y;

  float gx = (rx / u_halfTile.x + ry / u_halfTile.y) * 0.5;
  float gy = (ry / u_halfTile.y - rx / u_halfTile.x) * 0.5;

  // Quick reject far outside the isometric map diamond
  if (gx < -2.6 || gy < -2.6 || gx > u_mapSize.x + 1.6 || gy > u_mapSize.y + 1.6) {
    outColor = vec4(0.0);
    return;
  }

  // Smooth 9-tap Gaussian filter in continuous isometric grid space (hardware bilinear + 3x3 kernel)
  const float r = 0.85;
  float acc =
      sampleTileOpacity(vec2(gx - r, gy - r)) * 1.0
    + sampleTileOpacity(vec2(gx,     gy - r)) * 2.0
    + sampleTileOpacity(vec2(gx + r, gy - r)) * 1.0
    + sampleTileOpacity(vec2(gx - r, gy    )) * 2.0
    + sampleTileOpacity(vec2(gx,     gy    )) * 4.0
    + sampleTileOpacity(vec2(gx + r, gy    )) * 2.0
    + sampleTileOpacity(vec2(gx - r, gy + r)) * 1.0
    + sampleTileOpacity(vec2(gx,     gy + r)) * 2.0
    + sampleTileOpacity(vec2(gx + r, gy + r)) * 1.0;

  float a = acc * 0.0625; // / 16.0
  // Lock deep unexplored interiors to 100% pure black; crisp zero for open vision
  if (a >= 0.95) a = 1.0;
  else if (a <= 0.008) a = 0.0;

  // Premultiplied pure black (#000000) with smooth feathered alpha
  outColor = vec4(0.0, 0.0, 0.0, a);
}
`;

export class WebGL2FogRenderer {
  private gl: WebGL2RenderingContext | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private prog: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private fogTex: WebGLTexture | null = null;

  private uFogTex: WebGLUniformLocation | null = null;
  private uViewSize: WebGLUniformLocation | null = null;
  private uDpr: WebGLUniformLocation | null = null;
  private uCamOffset: WebGLUniformLocation | null = null;
  private uHalfTile: WebGLUniformLocation | null = null;
  private uMapSize: WebGLUniformLocation | null = null;

  private uploadedKey = '';
  private uploadedVersion = -1;
  private uploadedW = 0;
  private uploadedH = 0;
  private uploadBytes: Uint8Array = new Uint8Array(0);
  private lost = false;

  public init(canvas: HTMLCanvasElement): boolean {
    if (this.canvas === canvas && this.gl && !this.lost) return true;
    this.dispose();

    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return false;

    const prog = createProgram(gl, FOG_FULLSCREEN_VS, FOG_GAUSSIAN_FS);
    if (!prog) return false;

    const vao = gl.createVertexArray();
    const fogTex = gl.createTexture();
    if (!vao || !fogTex) {
      if (vao) gl.deleteVertexArray(vao);
      if (fogTex) gl.deleteTexture(fogTex);
      gl.deleteProgram(prog);
      return false;
    }

    gl.bindTexture(gl.TEXTURE_2D, fogTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.canvas = canvas;
    this.gl = gl;
    this.prog = prog;
    this.vao = vao;
    this.fogTex = fogTex;
    this.uFogTex = gl.getUniformLocation(prog, 'u_fogTex');
    this.uViewSize = gl.getUniformLocation(prog, 'u_viewSize');
    this.uDpr = gl.getUniformLocation(prog, 'u_dpr');
    this.uCamOffset = gl.getUniformLocation(prog, 'u_camOffset');
    this.uHalfTile = gl.getUniformLocation(prog, 'u_halfTile');
    this.uMapSize = gl.getUniformLocation(prog, 'u_mapSize');
    this.uploadedKey = '';
    this.uploadedVersion = -1;
    this.lost = false;

    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    return true;
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
  };

  public isReady(): boolean {
    return Boolean(this.gl && !this.lost && !this.gl.isContextLost());
  }

  public clear(cssWidth: number, cssHeight: number, dpr: number): void {
    const gl = this.gl;
    const canvas = this.canvas;
    if (!gl || !canvas || this.lost || gl.isContextLost()) return;
    const targetW = Math.max(1, Math.floor(cssWidth * dpr));
    const targetH = Math.max(1, Math.floor(cssHeight * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    gl.viewport(0, 0, targetW, targetH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  public render(
    cssWidth: number,
    cssHeight: number,
    dpr: number,
    camera: CameraState,
    fog: FogOfWarManager,
  ): boolean {
    const gl = this.gl;
    const canvas = this.canvas;
    if (!gl || !canvas || this.lost || gl.isContextLost()) return false;
    if (fog.mapW <= 0 || fog.mapH <= 0 || cssWidth <= 0 || cssHeight <= 0) return false;

    const targetW = Math.max(1, Math.floor(cssWidth * dpr));
    const targetH = Math.max(1, Math.floor(cssHeight * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    // Upload 1-channel R8 fog grid ONLY when visibility grid changes (16 KB for 128x128!)
    if (
      this.uploadedKey !== fog.storageKey ||
      this.uploadedVersion !== fog.gridVersion ||
      this.uploadedW !== fog.mapW ||
      this.uploadedH !== fog.mapH
    ) {
      const total = fog.mapW * fog.mapH;
      if (this.uploadBytes.length !== total) {
        this.uploadBytes = new Uint8Array(total);
      }
      const src = fog.grid;
      const dst = this.uploadBytes;
      // 0 (unexplored) -> 255 (100% pure black), 1 (explored fog) -> 115 (~45% black), 2 (visible) -> 0 (clear)
      for (let i = 0; i < total; i++) {
        const s = src[i];
        dst[i] = s === 0 ? 255 : s === 1 ? 115 : 0;
      }

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fogTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (this.uploadedW !== fog.mapW || this.uploadedH !== fog.mapH) {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.R8,
          fog.mapW,
          fog.mapH,
          0,
          gl.RED,
          gl.UNSIGNED_BYTE,
          dst,
        );
      } else {
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          0,
          0,
          fog.mapW,
          fog.mapH,
          gl.RED,
          gl.UNSIGNED_BYTE,
          dst,
        );
      }
      this.uploadedKey = fog.storageKey;
      this.uploadedVersion = fog.gridVersion;
      this.uploadedW = fog.mapW;
      this.uploadedH = fog.mapH;
    }

    gl.viewport(0, 0, targetW, targetH);
    gl.disable(gl.BLEND);
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fogTex);
    gl.uniform1i(this.uFogTex, 0);
    gl.uniform2f(this.uViewSize, cssWidth, cssHeight);
    gl.uniform1f(this.uDpr, dpr);
    gl.uniform2f(this.uCamOffset, camera.offsetX, camera.offsetY);
    gl.uniform2f(
      this.uHalfTile,
      (ISO_TILE_W * camera.zoom) * 0.5,
      (ISO_TILE_H * camera.zoom) * 0.5,
    );
    gl.uniform2f(this.uMapSize, fog.mapW, fog.mapH);

    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    return true;
  }

  public dispose(): void {
    if (this.canvas) {
      this.canvas.removeEventListener('webglcontextlost', this.handleContextLost, false);
    }
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      if (this.fogTex) gl.deleteTexture(this.fogTex);
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.prog) gl.deleteProgram(this.prog);
    }
    this.gl = null;
    this.canvas = null;
    this.prog = null;
    this.vao = null;
    this.fogTex = null;
    this.uploadedKey = '';
    this.uploadedVersion = -1;
    this.lost = false;
  }
}
