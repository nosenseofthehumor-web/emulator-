import { useEffect, type RefObject } from 'react';

/**
 * Draws the decoded Android screen into a second canvas at *display* resolution
 * with an unsharp mask, instead of letting the browser bilinear-stretch the
 * native stream across the whole panel.
 *
 * Why this matters: the phone's encoder can only afford ~0.3-0.4 MP on a
 * software-GPU runner, so the stream is e.g. 360x800 while the panel is drawn
 * ~900 CSS px wide. A bilinear upscale of that is what looks like a 3gp clip.
 * A shader-side upscale with a small unsharp mask cannot invent detail, but it
 * removes the mush: edges stay crisp and text stays legible.
 *
 * Runs entirely on the viewer's GPU, costs the remote runner nothing, and is
 * purely cosmetic — the source canvas keeps its native size so touch mapping,
 * screenshots and playback are untouched.
 */
export function SharpenOverlay({
  source,
  enabled,
  getFrameCount,
}: {
  source: RefObject<HTMLCanvasElement | null>;
  enabled: boolean;
  /**
   * Number of video frames decoded so far. When given, the overlay only
   * re-uploads and re-draws when a new frame arrived (or the panel resized)
   * instead of on every display refresh. At a 30 fps stream on a 60 Hz screen
   * that halves the GPU work; on a static screen it removes it entirely, which
   * matters because the upload is a full-resolution texture copy.
   */
  getFrameCount?: () => number;
}) {
  useEffect(() => {
    const initial = source.current;
    if (!enabled || !initial) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 w-full h-full pointer-events-none';
    canvas.dataset.sharpenOverlay = '1';
    initial.parentElement?.appendChild(canvas);

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      canvas.remove();
      return;
    }

    const compile = (type: number, sourceText: string) => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, sourceText);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vertex = compile(
      gl.VERTEX_SHADER,
      `attribute vec2 a_pos;
       uniform vec2 u_fit;
       varying vec2 v_uv;
       void main() {
         v_uv = vec2((a_pos.x + 1.0) * 0.5, 1.0 - (a_pos.y + 1.0) * 0.5);
         gl_Position = vec4(a_pos * u_fit, 0.0, 1.0);
       }`
    );
    const fragment = compile(
      gl.FRAGMENT_SHADER,
      `precision mediump float;
       varying vec2 v_uv;
       uniform sampler2D u_tex;
       uniform vec2 u_texel;
       uniform float u_amount;
       void main() {
         vec3 c = texture2D(u_tex, v_uv).rgb;
         vec3 n = texture2D(u_tex, v_uv + vec2(u_texel.x, 0.0)).rgb
                + texture2D(u_tex, v_uv - vec2(u_texel.x, 0.0)).rgb
                + texture2D(u_tex, v_uv + vec2(0.0, u_texel.y)).rgb
                + texture2D(u_tex, v_uv - vec2(0.0, u_texel.y)).rgb;
         vec3 blur = n * 0.25;
         // Unsharp mask: push the frame away from its own blur.
         vec3 sharp = c + (c - blur) * u_amount;
         gl_FragColor = vec4(clamp(sharp, 0.0, 1.0), 1.0);
       }`
    );
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) {
      canvas.remove();
      return;
    }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      canvas.remove();
      return;
    }
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    const posLoc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const uFit = gl.getUniformLocation(program, 'u_fit');
    const uTexel = gl.getUniformLocation(program, 'u_texel');
    const uAmount = gl.getUniformLocation(program, 'u_amount');
    gl.uniform1f(uAmount, 0.55);

    let raf = 0;
    let disposed = false;
    let lastFrameCount = -1;
    let lastSource: HTMLCanvasElement | null = null;
    let lastSrcW = 0;
    let lastSrcH = 0;
    let lastBoxW = 0;
    let lastBoxH = 0;

    const render = () => {
      if (disposed) return;
      raf = requestAnimationFrame(render);
      // No point burning the viewer's GPU on a background tab.
      if (document.hidden) return;

      const src = source.current;
      if (!src) return;
      const srcW = src.width;
      const srcH = src.height;
      if (srcW < 2 || srcH < 2) return;

      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      const resized = canvas.width !== width || canvas.height !== height;
      if (resized) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }

      // Nothing new to show: the canvas keeps displaying the last frame we drew,
      // so skip the texture upload and the draw call entirely.
      if (getFrameCount) {
        const frameCount = getFrameCount();
        const unchanged =
          src === lastSource &&
          lastFrameCount !== -1 &&
          frameCount === lastFrameCount &&
          srcW === lastSrcW &&
          srcH === lastSrcH &&
          width === lastBoxW &&
          height === lastBoxH &&
          !resized;
        if (unchanged) return;
        lastSource = src;
        lastFrameCount = frameCount;
        lastSrcW = srcW;
        lastSrcH = srcH;
        lastBoxW = width;
        lastBoxH = height;
      }

      // Letterbox exactly like `object-contain` on the source canvas.
      const srcAspect = srcW / srcH;
      const boxAspect = rect.width / rect.height;
      const fitX = boxAspect > srcAspect ? srcAspect / boxAspect : 1;
      const fitY = boxAspect > srcAspect ? 1 : boxAspect / srcAspect;
      gl.uniform2f(uFit, fitX, fitY);
      gl.uniform2f(uTexel, 1 / srcW, 1 / srcH);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);

      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      } catch {
        return;
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    raf = requestAnimationFrame(render);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      gl.deleteTexture(tex);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    };
  }, [source, enabled, getFrameCount]);

  return null;
}
