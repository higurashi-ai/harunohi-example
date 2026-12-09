import type { Player } from '@catchlight/player';
import type { CharacterMotion } from './scenarios';

type Gesture = {
  duration: number;
  tilt: number;
  hair: number;
  body: Keyframe[];
};

const gestures: Record<CharacterMotion, Gesture> = {
  approach: {
    duration: 930, tilt: 0.27, hair: 0.37,
    body: [{ translate: '-22px 12px' }, { translate: '4px -3px', offset: 0.74 }, { translate: '0 0' }],
  },
  nod: {
    duration: 720, tilt: 0.28, hair: 0.24,
    body: [{ translate: '0 0' }, { translate: '0 11px', offset: 0.37 }, { translate: '0 -3px', offset: 0.7 }, { translate: '0 0' }],
  },
  tilt: {
    duration: 1_850, tilt: -0.66, hair: 0.23,
    body: [{ translate: '0 0' }, { translate: '-10px 3px', offset: 0.48 }, { translate: '0 0' }],
  },
  glance: {
    duration: 1_490, tilt: 0.59, hair: 0.39,
    body: [{ translate: '0 0' }, { translate: '12px 1px', offset: 0.52 }, { translate: '0 0' }],
  },
  laugh: {
    duration: 1_240, tilt: -0.28, hair: 0.44,
    body: [{ translate: '0 0' }, { translate: '0 -8px', offset: 0.28 }, { translate: '0 3px', offset: 0.48 }, { translate: '0 -5px', offset: 0.67 }, { translate: '0 0' }],
  },
  surprise: {
    duration: 680, tilt: 0.37, hair: 0.51,
    body: [{ translate: '0 0' }, { translate: '0 -13px', offset: 0.21 }, { translate: '0 2px', offset: 0.71 }, { translate: '0 0' }],
  },
};

const vertexShader = `#version 300 es
out vec2 uv;
void main() {
  vec2 point = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = vec2(point.x, 1.0 - point.y);
  gl_Position = vec4(point * 2.0 - 1.0, 0.0, 1.0);
}`;

// Catchlight presents an opaque canvas. Remove the set's green backing
// in linear light so translucent hair edges blend into any scene.
const fragmentShader = `#version 300 es
precision mediump float;
uniform sampler2D picture;
in vec2 uv;
out vec4 result;
void main() {
  vec3 rgb = pow(texture(picture, uv).rgb, vec3(2.2));
  float other = max(rgb.r, rgb.b);
  float green = max(rgb.g - other, 0.0);
  float alpha = clamp(1.07 * (1.0 - green) - 0.04, 0.0, 1.0);
  vec3 clean = vec3(rgb.r, min(rgb.g, other), rgb.b);
  vec3 color = clamp(clean / max(alpha, 0.01), 0.0, 1.0);
  result = vec4(pow(color, vec3(1.0 / 2.2)), alpha);
}`;

function composite(canvas: HTMLCanvasElement, source: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false });
  if (!gl) throw new Error('WebGL2 is unavailable');

  function shader(context: WebGL2RenderingContext, type: number, code: string) {
    const compiled = context.createShader(type)!;
    context.shaderSource(compiled, code);
    context.compileShader(compiled);
    if (!context.getShaderParameter(compiled, context.COMPILE_STATUS)) {
      const message = context.getShaderInfoLog(compiled);
      context.deleteShader(compiled);
      throw new Error(message ?? 'Avatar shader failed');
    }
    return compiled;
  }
  const program = gl.createProgram();
  const vertex = shader(gl, gl.VERTEX_SHADER, vertexShader);
  const fragment = shader(gl, gl.FRAGMENT_SHADER, fragmentShader);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    throw new Error('Avatar compositor failed');
  }

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.useProgram(program);

  return {
    draw() {
      if (source.width !== canvas.width || source.height !== canvas.height) {
        canvas.width = source.width;
        canvas.height = source.height;
        gl.viewport(0, 0, canvas.width, canvas.height);
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

export interface Avatar {
  cue(motion?: CharacterMotion, liveConversation?: boolean): void;
  level(value: number): void;
  dispose(): void;
}

export function mountAvatar(container: HTMLElement, hasModel: boolean): Avatar {
  const source = container.querySelector<HTMLCanvasElement>('.avatar-source')!;
  const canvas = container.querySelector<HTMLCanvasElement>('.avatar-canvas')!;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const cancel = new AbortController();
  let frame = 0;
  let model: Player | undefined;
  let renderer: ReturnType<typeof composite> | undefined;
  let bodyMotion: Animation | undefined;
  let gesture: Gesture | undefined;
  let cueStart: number | undefined;
  let inConversation = false;
  let target = 0;

  async function load() {
    const [{ Player }, wasm, asset] = await Promise.all([
      import('@catchlight/player'),
      import('@catchlight/player/wasm'),
      fetch('/media/character.clm', { signal: cancel.signal }),
    ]);
    if (!asset.ok) throw new Error('Character model unavailable');
    const bytes = await asset.arrayBuffer();
    await wasm.default();
    cancel.signal.throwIfAborted();

    renderer = composite(canvas, source);
    const player = await Player.create(wasm, source, bytes, { background: [0, 1, 0] });
    if (cancel.signal.aborted) {
      player.dispose();
      return;
    }
    model = player;
    player.frame(undefined, 0.035);
    const parameters = new Map(player.params().map((parameter) => [parameter.id, parameter]));
    const idle = player.clips().find((clip) => clip.toLowerCase() === 'idle');
    let idlePlaying = false;

    let elapsed = 0;
    let last = 0;
    let blinkAt = 2.7;
    let mouth = 0;
    let tilt = 0;
    let frames = 0;

    function param(id: string, amount: number) {
      const setting = parameters.get(id);
      if (!setting) return;
      const range = amount < 0 ? setting.default - setting.min : setting.max - setting.default;
      player.setParam(id, setting.default + Math.max(-1, Math.min(1, amount)) * range);
    }
    function draw(now: number) {
      frame = requestAnimationFrame(draw);
      if (!inConversation) {
        if (idlePlaying) {
          player.stop();
          idlePlaying = false;
        }
        last = 0;
        mouth = 0;
        return;
      }
      if (now - last < 29) return;
      elapsed += last === 0 ? 0 : Math.min(0.05, (now - last) / 1_000);
      last = now;
      const reduced = reducedMotion.matches;
      const playIdle = !reduced;
      if (idle && playIdle !== idlePlaying) {
        if (playIdle) player.play(idle);
        else player.stop();
        idlePlaying = playIdle;
      }
      cueStart ??= now;
      const age = now - cueStart;
      const motion = reduced ? undefined : gesture;
      const progress = motion ? Math.min(1, age / motion.duration) : 1;
      const emphasis = progress < 1 ? Math.sin(Math.PI * progress) : 0;
      tilt += ((motion?.tilt ?? 0) * emphasis - tilt) * 0.22;
      param('head-tilt', tilt);
      param('hair-sway', reduced ? 0 : Math.sin(elapsed * 1.7) * 0.09 + (motion?.hair ?? 0) * emphasis * Math.cos(progress * 8));
      if (!idlePlaying) {
        param('breathing', reduced ? 0 : 0.22 + Math.sin(elapsed * 1.8) * 0.19);
      }
      const blinkProgress = (elapsed - blinkAt) / 0.16;
      const blink = blinkProgress >= 0 && blinkProgress <= 1 ? Math.sin(blinkProgress * Math.PI) : 0;
      if (!idlePlaying) param('blink', reduced ? 0 : blink);
      if (blinkProgress > 1) blinkAt = elapsed + 2.6 + Math.random() * 2.3;
      mouth += (target - mouth) * (target > mouth ? 0.67 : 0.31);
      param('mouth-open', mouth);
      renderer!.draw();
      if (++frames === 5) container.classList.add('avatar-ready');
    }
    frame = requestAnimationFrame(draw);
  }

  if (hasModel) {
    void load().catch(() => {
      if (cancel.signal.aborted) return;
      renderer?.dispose();
      model?.dispose();
      renderer = undefined;
      model = undefined;
      container.classList.add('avatar-unavailable');
    });
  }

  return {
    cue(motion, liveConversation = false) {
      gesture = motion ? gestures[motion] : undefined;
      inConversation = liveConversation;
      container.classList.toggle('avatar-live', inConversation);
      cueStart = undefined;
      bodyMotion?.cancel();
      if (gesture && !reducedMotion.matches) {
        bodyMotion = container.animate(gesture.body, { duration: gesture.duration, easing: 'ease-in-out' });
      }
    },
    level(value) { target = Math.max(0, Math.min(1, value)); },
    dispose() {
      cancel.abort();
      cancelAnimationFrame(frame);
      bodyMotion?.cancel();
      model?.dispose();
      renderer?.dispose();
    },
  };
}
