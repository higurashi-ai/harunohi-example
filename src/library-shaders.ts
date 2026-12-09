import screenVertex from './shaders/screen.vert?raw';
import libraryFragment from './shaders/library.frag?raw';
import cardFragment from './shaders/save-card.frag?raw';

type Texture = { handle: WebGLTexture; aspect: number };
type Point = { x: number; y: number };
type Press = { card: HTMLElement; origin: Point; time: number };

const PATTERN_LOOP_MS = 28_000;
const PRESS_MS = 720;
const CENTER = { x: 0.5, y: 0.5 };

function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
}

function createSurface(className: string, fragmentSource: string) {
  const canvas = document.createElement('canvas');
  canvas.className = `shader-surface ${className}`;
  canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('webgl', {
    alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power',
  });
  if (!context) return;
  const gl = context;

  const vertex = compileShader(gl, gl.VERTEX_SHADER, screenVertex);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = vertex && fragment && gl.createProgram();
  if (program && vertex && fragment) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  if (vertex) gl.deleteShader(vertex);
  if (fragment) gl.deleteShader(fragment);
  if (!program) return;
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return;
  }

  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(program);
    return;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'aPosition');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

  const textures: WebGLTexture[] = [];
  function texture(image: HTMLImageElement): Texture | undefined {
    if (!image.complete || !image.naturalWidth) return;
    const handle = gl.createTexture();
    if (!handle) return;
    gl.bindTexture(gl.TEXTURE_2D, handle);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    if (gl.getError() !== gl.NO_ERROR) {
      gl.deleteTexture(handle);
      return;
    }
    textures.push(handle);
    return { handle, aspect: image.naturalWidth / image.naturalHeight };
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const scale = Math.min(devicePixelRatio, 1.5, 1920 / Math.max(width, height));
    const scaledWidth = Math.max(1, Math.round(width * scale));
    const scaledHeight = Math.max(1, Math.round(height * scale));
    if (canvas.width !== scaledWidth || canvas.height !== scaledHeight) {
      canvas.width = scaledWidth;
      canvas.height = scaledHeight;
      gl.viewport(0, 0, scaledWidth, scaledHeight);
    }
    return { width, height };
  }

  return {
    canvas, gl, texture, resize,
    uniforms<T extends string>(...names: T[]) {
      return Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)])) as Record<T, WebGLUniformLocation | null>;
    },
    draw() {
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.classList.add('is-rendered');
    },
    dispose() {
      canvas.remove();
      textures.forEach((handle) => gl.deleteTexture(handle));
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

function libraryBackground(library: HTMLElement) {
  const backdrop = library.querySelector('.library-backdrop');
  if (!backdrop) return;
  const surface = createSurface('library-shader', libraryFragment);
  if (!surface) return;
  const { canvas, gl } = surface;
  backdrop.append(canvas);
  const u = surface.uniforms('uViewSize', 'uCycle');
  let start: number | undefined;
  let lastDraw = -Infinity;

  return {
    canvas,
    draw(time: number) {
      if (time - lastDraw < 30 || gl.isContextLost()) return;
      const size = surface.resize();
      if (!size) return;
      start ??= time;
      const cycle = ((time - start) % PATTERN_LOOP_MS) / PATTERN_LOOP_MS;
      gl.uniform2f(u.uViewSize, size.width, size.height);
      gl.uniform1f(u.uCycle, cycle);
      surface.draw();
      backdrop.classList.add('has-shader');
      lastDraw = time;
    },
    dispose() {
      backdrop.classList.remove('has-shader');
      surface.dispose();
    },
  };
}

function photoPoint(photo: HTMLImageElement, { x, y }: Point): Point {
  const { left, top, width, height } = photo.getBoundingClientRect();
  if (!width || !height) return CENTER;
  return {
    x: Math.max(0, Math.min(1, (x - left) / width)),
    y: Math.max(0, Math.min(1, 1 - (y - top) / height)),
  };
}

function saveCardEffect(library: HTMLElement) {
  if (!library.querySelector('.save-card')) return;
  const surface = createSurface('save-card-shader', cardFragment);
  if (!surface) return;
  const { canvas, gl } = surface;
  const u = surface.uniforms('uPhoto', 'uPhotoAspect', 'uViewAspect', 'uFocus', 'uPointer', 'uPressPoint', 'uPressAge');
  gl.uniform1i(u.uPhoto, 0);
  const textures = new WeakMap<HTMLImageElement, Texture | undefined>();
  let active: HTMLElement | undefined;
  let photo: HTMLImageElement | undefined;
  let focus = 0;
  let lastTime = 0;
  let cursor = CENTER;

  return {
    canvas,
    draw(time: number, pointer: Point | undefined, press: Press | undefined) {
      if (gl.isContextLost()) return;
      const pressAge = press ? Math.max(0, Math.min(1, (time - press.time) / PRESS_MS)) : 1;
      const hovered = pointer && library.querySelector<HTMLElement>('.save-card:hover');
      const focused = library.querySelector<HTMLElement>('.save-card:focus-visible');
      const target = (pressAge < 1 ? press?.card : undefined) ?? focused ?? hovered;
      if (target && target !== active) {
        active = target;
        photo = target.querySelector<HTMLImageElement>('.save-scene') ?? undefined;
        focus = 0;
        cursor = CENTER;
        canvas.classList.remove('is-rendered');
        photo?.after(canvas);
      }
      focus += ((target ? 1 : 0) - focus) * (1 - Math.exp(-Math.min(time - lastTime, 50) / 75));
      lastTime = time;
      if (!target && focus < 0.02) {
        if (active) canvas.remove();
        active = undefined;
        photo = undefined;
      }
      if (!photo?.complete) return;
      if (!textures.has(photo)) textures.set(photo, surface.texture(photo));
      const texture = textures.get(photo);
      const size = surface.resize();
      if (!texture || !size) return;

      if (target) cursor = pointer && target === hovered ? photoPoint(photo, pointer) : CENTER;
      const pressed = press && press.card === active;
      const origin = pressed ? press.origin : CENTER;
      gl.bindTexture(gl.TEXTURE_2D, texture.handle);
      gl.uniform1f(u.uPhotoAspect, texture.aspect);
      gl.uniform1f(u.uViewAspect, size.width / size.height);
      gl.uniform1f(u.uFocus, focus);
      gl.uniform2f(u.uPointer, cursor.x, cursor.y);
      gl.uniform2f(u.uPressPoint, origin.x, origin.y);
      gl.uniform1f(u.uPressAge, pressed ? pressAge : 1);
      surface.draw();
    },
    dispose: surface.dispose,
  };
}

function startShaders(library: HTMLElement) {
  const background = libraryBackground(library);
  const cardEffect = saveCardEffect(library);
  if (!background && !cardEffect) return;
  const listeners = new AbortController();
  const { signal } = listeners;
  let pointer: Point | undefined;
  let press: Press | undefined;
  let frame: number;

  library.addEventListener('pointermove', ({ clientX, clientY, pointerType }) => {
    if (pointerType !== 'touch') pointer = { x: clientX, y: clientY };
  }, { signal });
  library.addEventListener('pointerleave', () => { pointer = undefined; }, { signal });
  library.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    const card = (event.target as Element).closest<HTMLElement>('.save-card');
    const photo = card?.querySelector<HTMLImageElement>('.save-scene');
    if (card && photo) {
      press = { card, origin: photoPoint(photo, { x: event.clientX, y: event.clientY }), time: performance.now() };
    }
  }, { signal });

  function dispose() {
    if (signal.aborted) return;
    listeners.abort();
    cancelAnimationFrame(frame);
    background?.dispose();
    cardEffect?.dispose();
  }

  function draw(time: number) {
    background?.draw(time);
    cardEffect?.draw(time, pointer, press);
    frame = requestAnimationFrame(draw);
  }

  background?.canvas.addEventListener('webglcontextlost', dispose, { signal });
  cardEffect?.canvas.addEventListener('webglcontextlost', dispose, { signal });
  frame = requestAnimationFrame(draw);
  return dispose;
}

export function mountLibraryShaders(library: HTMLElement, preference: MediaQueryList) {
  let dispose: (() => void) | undefined;
  function update() {
    dispose?.();
    dispose = preference.matches ? undefined : startShaders(library);
  }
  preference.addEventListener('change', update);
  update();
  return () => {
    preference.removeEventListener('change', update);
    dispose?.();
  };
}
