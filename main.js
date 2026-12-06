(() => {
  const canvas = document.querySelector("canvas");
  const stage = document.querySelector(".stage");
  const fallback = document.querySelector(".fallback");
  const assets = globalThis.dogTextures;
  const frames = assets.frames;
  const directions = [
    frames.right, frames.downRight, frames.down, frames.downLeft,
    frames.left, frames.upLeft, frames.up, frames.upRight,
  ];
  const pettingFrame = frames.upRight + 1;
  const expressionCues = new Map([
    [frames.smile, "smile"],
    [frames.laugh, "laugh"],
    [frames.surprised, "surprised"],
    [frames.scared, "scared"],
    [frames.angry, "angry"],
    [frames.wince, "wince"],
    [frames.closed, "closed"],
    [frames.wink, "wink"],
    [pettingFrame, "pet"],
  ]);
  let soundedExpression = frames.neutral;

  function soundExpression(expression, retrigger = false) {
    if (!retrigger && expression === soundedExpression) return;
    soundedExpression = expression;
    const cue = expressionCues.get(expression);
    if (cue) globalThis.wangzaiSounds.play(cue, 0, touchPointer !== null);
  }

  const GRID = 60;
  const SIDE = GRID + 1;
  const MAX_PULL = 0.185;
  // Keep the displacement field's per-triangle gradient below 1.
  const MAX_GRADIENT = 0.86;
  const SPRING_TIME = 0.88;
  const BLUSH_RISE = 0.145;
  const BLUSH_FALLOFF = 1.65;
  const PETTING_RADIUS = 0.17;
  const MAX_REVERSAL_GAP = 245;
  const PETTING_LINGER = 720;
  const TOUCH_PULL_DISTANCE = 0.102;
  const TOUCH_PULL_PAUSE = 175;

  const rest = new Float32Array(SIDE * SIDE * 2);
  const vertices = new Float32Array(rest.length);
  const indices = new Uint16Array(GRID * GRID * 6);
  for (let y = 0; y <= GRID; y++) {
    for (let x = 0; x <= GRID; x++) {
      const i = y * SIDE + x;
      rest[2 * i] = x / GRID;
      rest[2 * i + 1] = y / GRID;
      if (x === GRID || y === GRID) continue;
      indices.set([i, i + 1, i + SIDE, i + 1, i + SIDE + 1, i + SIDE], (y * GRID + x) * 6);
    }
  }
  vertices.set(rest);

  const vertexSource = `
  attribute vec2 a_position;
  attribute vec2 a_uv;
  uniform vec2 u_origin;
  uniform vec2 u_size;
  varying vec2 v_uv;
  void main() {
    vec2 p = u_origin + a_position * u_size;
    gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
    v_uv = a_uv;
  }`;

  const fragmentSource = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif
  varying vec2 v_uv;
  uniform sampler2D u_neutral;
  uniform sampler2D u_atlas;
  uniform vec4 u_crop;
  uniform float u_textureSize;
  uniform vec3 u_transition;
  uniform vec3 u_blush;
  float oval(vec2 center, vec2 radius) {
    return length((v_uv - center) / radius);
  }
  vec4 atlasPortrait(float frame, vec4 neutral) {
    vec2 local = v_uv * u_textureSize - u_crop.xy;
    if (frame < 0.5 || any(lessThan(local, vec2(0.0))) || any(greaterThanEqual(local, u_crop.zw))) {
      return neutral;
    }
    float tile = frame - 1.0;
    vec2 slot = vec2(mod(tile, 4.0), floor(tile / 4.0));
    vec2 pixel = slot * u_crop.zw + clamp(local, vec2(0.5), u_crop.zw - 0.5);
    return texture2D(u_atlas, pixel / (u_crop.zw * 4.0));
  }
  vec4 portrait(float frame, vec4 neutral) {
    if (frame == ${pettingFrame.toFixed(1)}) {
      vec4 smile = atlasPortrait(${frames.smile.toFixed(1)}, neutral);
      float eyelids = min(oval(vec2(0.363, 0.479), vec2(0.103, 0.085)),
                         oval(vec2(0.639, 0.479), vec2(0.103, 0.085)));
      return mix(smile, atlasPortrait(${frames.closed.toFixed(1)}, neutral), 1.0 - smoothstep(0.58, 1.0, eyelids));
    }
    bool leftEye = v_uv.x > 0.297 && v_uv.x < 0.431;
    bool rightEye = v_uv.x > 0.572 && v_uv.x < 0.71;
    bool eyeRegion = (leftEye || rightEye) && v_uv.y > 0.418 && v_uv.y < 0.539;
    if (frame >= ${frames.right.toFixed(1)} && !eyeRegion) return neutral;
    return atlasPortrait(frame, neutral);
  }
  void main() {
    vec4 neutral = texture2D(u_neutral, v_uv);
    vec4 fur = mix(portrait(u_transition.x, neutral), portrait(u_transition.y, neutral), u_transition.z);
    if (fur.a < 0.002) discard;
    // Base textures use premultiplied alpha. Keep that coverage through the tint.
    vec3 surface = fur.rgb / fur.a;
    vec2 delta = (v_uv - u_blush.xy) / vec2(0.084, 0.071);
    float local = exp(-0.5 * dot(delta, delta));
    float face = 1.0 - smoothstep(0.78, 1.15, oval(vec2(0.50, 0.56), vec2(0.35, 0.36)));
    float leftEar = 1.0 - smoothstep(0.70, 1.18, oval(vec2(0.132, 0.47), vec2(0.138, 0.143)));
    float rightEar = 1.0 - smoothstep(0.70, 1.18, oval(vec2(0.867, 0.47), vec2(0.138, 0.143)));
    float skin = max(face, max(leftEar, rightEar));
    float nose = smoothstep(0.55, 1.1, oval(vec2(0.503, 0.676), vec2(0.079, 0.068)));
    float eyes = smoothstep(0.48, 1.05, oval(vec2(0.363, 0.479), vec2(0.049, 0.043)))
               * smoothstep(0.48, 1.05, oval(vec2(0.638, 0.479), vec2(0.049, 0.043)));
    float luminance = dot(surface, vec3(0.299, 0.587, 0.114));
    float mask = skin * nose * eyes * smoothstep(0.13, 0.42, luminance) * smoothstep(0.08, 0.65, fur.a);
    float amount = local * mask * u_blush.z * 0.76;
    vec3 flush = vec3(surface.r + (1.0 - surface.r) * 0.3, surface.g * 0.53, surface.b * 0.64);
    gl_FragColor = vec4(mix(surface, flush, amount) * fur.a, fur.a);
  }`;

  let textures;
  let hitTexture;
  fallback.src = assets.neutral;
  const view = { width: 0, height: 0, size: 0, x: 0, y: 0 };
  const residuals = [];
  const transition = { from: frames.neutral, to: frames.neutral, amount: 1, start: 0 };
  let gaze = frames.neutral;
  let reaction = null;
  let strokes = null;
  let pettedUntil = -Infinity;
  let latestStroke = -Infinity;
  let swayTarget = 0;
  let headSway = 0;
  let earSway = 0;
  let lastRenderAt = 0;
  let touchPointer = null;
  let lastPullAt = -Infinity;
  let lastTapAt = -Infinity;
  let blush = null;
  let grip = null;
  let renderer = null;
  let frame = 0;

  function loadImage(url) {
    const image = new Image();
    image.src = url;
    return image.decode().then(() => image);
  }

  function readAlpha(image) {
    const hitCanvas = document.createElement("canvas");
    hitCanvas.width = hitCanvas.height = 320;
    const context = hitCanvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0, 320, 320);
    return context.getImageData(0, 0, 320, 320).data;
  }

  function createRenderer() {
    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: true });
    if (!gl) throw new Error("WebGL unavailable");
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);

    function bindAttribute(name, data, frequency) {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, frequency);
      const location = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
      return buffer;
    }

    bindAttribute("a_uv", rest, gl.STATIC_DRAW);
    const positionBuffer = bindAttribute("a_position", vertices, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    textures.forEach((image, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.uniform1i(gl.getUniformLocation(program, ["u_neutral", "u_atlas"][unit]), unit);
    });

    const origin = gl.getUniformLocation(program, "u_origin");
    const size = gl.getUniformLocation(program, "u_size");
    const face = gl.getUniformLocation(program, "u_transition");
    gl.uniform4fv(gl.getUniformLocation(program, "u_crop"), assets.bounds);
    gl.uniform1f(gl.getUniformLocation(program, "u_textureSize"), assets.size);
    const red = gl.getUniformLocation(program, "u_blush");
    return function draw(redness) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices);
      gl.uniform2f(origin, view.x / view.width, view.y / view.height);
      gl.uniform2f(size, view.size / view.width, view.size / view.height);
      gl.uniform3f(face, transition.from, transition.to, transition.amount);
      gl.uniform3f(red, blush?.u ?? 0, blush?.v ?? 0, redness);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
    };
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    const portrait = fallback.getBoundingClientRect();
    const { width, height } = bounds;
    const size = portrait.width;
    const x = portrait.left - bounds.left;
    const y = portrait.top - bounds.top;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (width === view.width && height === view.height && size === view.size && x === view.x && y === view.y
        && canvas.width === pixelWidth && canvas.height === pixelHeight) return;
    endGrip();
    stopPetting();
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    Object.assign(view, { width, height, size, x, y });
    requestDraw();
  }

  function initialize() {
    try {
      if (!textures) throw new Error("Textures unavailable");
      renderer = createRenderer();
      resize();
      stage.classList.add("ready");
      requestDraw();
    } catch (error) {
      console.error(error);
    }
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left - view.x) / view.size,
      y: (event.clientY - rect.top - view.y) / view.size,
    };
  }

  function onHead(u, v) {
    if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return false;
    return hitTexture[(Math.floor(v * 320) * 320 + Math.floor(u * 320)) * 4 + 3] > 96;
  }

  function trackGaze(x, y) {
    const dx = x - 0.5;
    const dy = y - 0.48;
    const distance = Math.hypot(dx, dy);
    const direction = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
    const next = distance < 0.08 ? frames.neutral : directions[(direction + 8) % 8];
    if (next !== gaze) {
      gaze = next;
      requestDraw();
    }
  }

  function trackPetting({ x, y }, now) {
    if (!onHead(x, y)) {
      strokes = null;
      return;
    }
    const distance = strokes ? Math.hypot(x - strokes.x, y - strokes.y) : Infinity;
    if (!strokes || distance > PETTING_RADIUS || now - strokes.turnAt > MAX_REVERSAL_GAP) {
      strokes = { x, y, axis: null, direction: 1, edge: 0, turnAt: now, reversals: 0 };
      return;
    }
    const minimum = Math.min(0.028, Math.max(0.011, 9 / view.size));
    const dx = x - strokes.x;
    const dy = y - strokes.y;
    if (!strokes.axis) {
      if (distance < minimum) return;
      strokes.axis = { x: dx / distance, y: dy / distance };
      strokes.edge = distance;
      strokes.turnAt = now;
      return;
    }
    const { axis, edge, direction } = strokes;
    if (Math.abs(dx * axis.y - dy * axis.x) > 0.055) {
      strokes = null;
      return;
    }
    const projected = dx * axis.x + dy * axis.y;
    const progress = (projected - edge) * direction;
    if (progress > 0) {
      strokes.edge = projected;
    } else if (progress <= -minimum) {
      strokes.direction = -direction;
      strokes.edge = projected;
      strokes.turnAt = now;
      if (++strokes.reversals >= 3) {
        pettedUntil = now + PETTING_LINGER;
        latestStroke = now;
        swayTarget = strokes.direction * (axis.x < 0 ? -1 : 1) * Math.max(0.45, Math.abs(axis.x)) * 0.060;
        requestDraw();
      }
    }
  }

  function stopPetting() {
    strokes = null;
    pettedUntil = -Infinity;
    swayTarget = 0;
  }

  // Intersect the mesh as last drawn, then use its barycentric weights in
  // the original UV mesh. This also works during an interrupted rebound.
  function hit(x, y) {
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const ax = vertices[a * 2], ay = vertices[a * 2 + 1];
      const bx = vertices[b * 2] - ax, by = vertices[b * 2 + 1] - ay;
      const cx = vertices[c * 2] - ax, cy = vertices[c * 2 + 1] - ay;
      const px = x - ax, py = y - ay;
      const det = bx * cy - by * cx;
      const w1 = (px * cy - py * cx) / det;
      const w2 = (bx * py - by * px) / det;
      const w0 = 1 - w1 - w2;
      if (Math.min(w0, w1, w2) < -1e-6) continue;
      return {
        u: rest[2 * a] * w0 + rest[2 * b] * w1 + rest[2 * c] * w2,
        v: rest[2 * a + 1] * w0 + rest[2 * b + 1] * w1 + rest[2 * c + 1] * w2,
        a, b, c, w0, w1, w2,
      };
    }
    return null;
  }

  function kernel({ u, v }) {
    const radius = u < 0.23 || u > 0.77 ? 0.30 : 0.43;
    const weights = new Float32Array(rest.length / 2);
    for (let i = 0; i < weights.length; i++) {
      const distance2 = (rest[i * 2] - u) ** 2 + (rest[i * 2 + 1] - v) ** 2;
      weights[i] = Math.max(0, 1 - distance2 / radius ** 2) ** 3;
    }
    let slope = 0;
    for (let i = 0; i < indices.length; i += 6) {
      const a = weights[indices[i]], b = weights[indices[i + 1]];
      const c = weights[indices[i + 2]], d = weights[indices[i + 4]];
      slope = Math.max(slope, Math.hypot(b - a, c - a), Math.hypot(d - c, d - b));
    }
    return { weights, slope: slope * GRID };
  }

  function atHit(weights, anchor) {
    return weights[anchor.a] * anchor.w0 + weights[anchor.b] * anchor.w1 + weights[anchor.c] * anchor.w2;
  }

  function spring(elapsed) {
    if (elapsed >= SPRING_TIME) return 0;
    // Closed-form underdamped spring, starting from rest at release.
    const decay = 8.3;
    const frequency = 17.5;
    return Math.exp(-decay * elapsed) * (Math.cos(frequency * elapsed) + decay / frequency * Math.sin(frequency * elapsed));
  }

  function beginGrip(event) {
    if (!renderer || grip || touchPointer !== null || event.button !== 0 || !event.isPrimary) return;
    const { x, y } = point(event);
    const isTouch = event.pointerType === "touch";
    if (isTouch) {
      touchPointer = event.pointerId;
      stopPetting();
      trackGaze(x, y);
      canvas.setPointerCapture(event.pointerId);
    }
    const anchor = hit(x, y);
    if (!anchor || !onHead(anchor.u, anchor.v)) return;
    stopPetting();
    event.preventDefault();
    if (!isTouch) canvas.setPointerCapture(event.pointerId);
    const field = kernel(anchor);
    grip = {
      id: event.pointerId, anchor, x, y, dx: 0, dy: 0,
      moved: false, field, scared: false, lastSample: performance.now(),
      mode: isTouch ? "pending" : "pull",
    };
    if (isTouch) trackPetting({ x, y }, event.timeStamp);
    else canvas.classList.add("dragging");
    requestDraw();
  }

  function moveGrip(event) {
    if (!renderer) return;
    if (event.pointerType === "touch") {
      if (event.pointerId !== touchPointer) return;
      const samples = event.getCoalescedEvents?.() ?? [];
      for (const sample of samples) moveTouch(sample);
      moveTouch(event);
      return;
    }
    if (!grip) {
      if (event.pointerType !== "mouse") return;
      const { x, y } = point(event);
      trackGaze(x, y);
      const h = residuals.length ? hit(x, y) : { u: x, v: y };
      canvas.classList.toggle("grabbable", !!h && onHead(h.u, h.v));
      if (event.buttons === 0 && !residuals.length) {
        const samples = event.getCoalescedEvents?.() ?? [];
        for (const sample of samples) trackPetting(point(sample), sample.timeStamp);
        trackPetting({ x, y }, event.timeStamp);
      } else {
        strokes = null;
      }
      return;
    }
    if (event.pointerId !== grip.id) return;
    const samples = event.getCoalescedEvents?.() ?? [];
    for (const sample of samples) updateGrip(sample);
    updateGrip(event);
  }

  function moveTouch(event) {
    const { x, y } = point(event);
    trackGaze(x, y);
    if (!grip) return;
    if (grip.mode === "pull") {
      updatePull(x, y, performance.now());
      return;
    }
    trackPetting({ x, y }, event.timeStamp);
    if (grip.mode === "pet") return;
    if (event.timeStamp < pettedUntil) {
      grip.mode = "pet";
      return;
    }
    const distance = Math.hypot(x - grip.x, y - grip.y);
    if (grip.touchSample?.x === x && grip.touchSample?.y === y) return;
    grip.touchSample = { x, y, distance, at: performance.now() };
    grip.reversed ||= !!strokes?.reversals;
    grip.slid ||= distance > 0.014;
    if (distance >= TOUCH_PULL_DISTANCE * (grip.reversed ? 1.8 : 1)) {
      startTouchPull();
    }
    requestDraw();
  }

  function startTouchPull() {
    const { x, y } = grip.touchSample;
    grip.mode = "pull";
    canvas.classList.add("dragging");
    stopPetting();
    updatePull(x, y, performance.now());
  }

  function updateGrip(event) {
    const { x, y } = point(event);
    updatePull(x, y, performance.now());
  }

  function updatePull(x, y, now) {
    const dx = x - grip.x, dy = y - grip.y;
    if (dx === grip.dx && dy === grip.dy) return;
    const step = Math.hypot(dx - grip.dx, dy - grip.dy);
    const speed = step / Math.max(0.012, (now - grip.lastSample) / 1000);
    grip.lastSample = now;
    grip.dx = dx;
    grip.dy = dy;
    const distance = Math.hypot(dx, dy);
    if (!grip.moved && distance === 0) return;
    if (!grip.moved) {
      grip.moved = true;
      soundedExpression = frames.neutral;
      grip.started = now;
      blush = { u: grip.anchor.u, v: grip.anchor.v, start: now, release: null };
    }
    if (distance >= 0.055 && speed >= 1.8) grip.scared = true;
    requestDraw();
  }

  function heldExpression(now) {
    const distance = Math.hypot(grip.dx, grip.dy);
    if (distance >= 0.09 && now - grip.started >= 850) return frames.angry;
    if (distance >= 0.116) return frames.wince;
    if (grip.scared) return frames.scared;
    return frames.surprised;
  }

  function pull(modes) {
    let otherX = 0, otherY = 0, otherGradient = 0;
    for (const mode of modes) otherGradient += mode.slope * Math.hypot(mode.x, mode.y);
    const scale = Math.min(1, MAX_GRADIENT / (otherGradient || 1e-9));
    for (const mode of modes) {
      const weight = atHit(mode.weights, grip.anchor) * scale;
      otherX += mode.x * weight;
      otherY += mode.y * weight;
    }
    const weight = atHit(grip.field.weights, grip.anchor);
    const dx = (grip.x + grip.dx - grip.anchor.u - otherX) / weight;
    const dy = (grip.y + grip.dy - grip.anchor.v - otherY) / weight;
    const distance = Math.hypot(dx, dy);
    // Track the pointer exactly near the grab and saturate long pulls smoothly.
    const knee = MAX_PULL * 0.62;
    const span = MAX_PULL - knee;
    const limited = distance <= knee ? distance : knee + span * Math.tanh((distance - knee) / span);
    const ratio = distance ? limited / distance : 0;
    return { ...grip.field, x: dx * ratio, y: dy * ratio };
  }

  function endGrip(event) {
    if (touchPointer !== null && (event?.pointerId == null || event.pointerId === touchPointer)) {
      const id = touchPointer;
      if (event?.type === "pointerup") moveTouch(event);
      touchPointer = null;
      gaze = frames.neutral;
      if (!grip && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      requestDraw();
    }
    if (!grip || (event?.pointerId != null && grip.id !== event.pointerId)) return;
    if (event?.type === "pointerup") {
      if (grip.mode === "pending" && grip.slid && !grip.reversed && grip.touchSample.distance > 0.014) startTouchPull();
      if (grip.mode === "pull") updateGrip(event);
    }
    const now = performance.now();
    const released = grip;
    if (released.moved) {
      const field = pull(springModes(now));
      residuals.push({ ...field, released: now });
      // The event can start and finish before a single animation frame.
      // Keep the release peak even when the held phase was too brief to render.
      blush.release = now;
      blush.atRelease = heldRed(now);
      const face = heldExpression(now);
      const repeat = event?.type === "pointerup" && now - lastPullAt < 900;
      reaction = { face, follow: repeat ? frames.laugh : frames.smile, until: now + 275, end: now + (repeat ? 840 : 650) };
      if (event?.type === "pointerup") {
        lastPullAt = now;
        soundExpression(face);
        globalThis.wangzaiSounds.play("spring", Math.hypot(field.x, field.y) / MAX_PULL);
      }
    } else if (event?.type === "pointerup" && grip.mode !== "pet" && !grip.slid) {
      const repeat = now - lastTapAt < 320;
      const { u, v } = released.anchor;
      const leftEye = ((u - 0.36) / 0.085) ** 2 + ((v - 0.48) / 0.070) ** 2 <= 1;
      const face = repeat ? frames.laugh : (leftEye ? frames.wink : frames.closed);
      const end = now + (repeat ? 660 : 155);
      reaction = { face, follow: face, until: end, end };
      lastTapAt = now;
      soundExpression(face, true);
    }
    grip = null;
    if (canvas.hasPointerCapture(released.id)) canvas.releasePointerCapture(released.id);
    canvas.classList.remove("dragging");
    if (event?.type === "pointerup" && event.pointerType === "mouse") {
      const { x, y } = point(event);
      trackGaze(x, y);
    } else {
      canvas.classList.remove("grabbable");
    }
    requestDraw();
  }

  function springModes(now) {
    const modes = [];
    for (let i = residuals.length - 1; i >= 0; i--) {
      const mode = residuals[i];
      const time = (now - mode.released) / 1000;
      if (time >= SPRING_TIME) {
        residuals.splice(i, 1);
        continue;
      }
      const bounce = spring(time);
      modes.push({ ...mode, x: mode.x * bounce, y: mode.y * bounce });
    }
    return modes;
  }

  function deform(modes) {
    vertices.set(rest);
    const total = modes.reduce((sum, mode) => sum + mode.slope * Math.hypot(mode.x, mode.y), 0);
    const scale = total > MAX_GRADIENT ? MAX_GRADIENT / total : 1;
    for (const mode of modes) {
      for (let i = 0; i < mode.weights.length; i++) {
        const weight = mode.weights[i] * scale;
        vertices[i * 2] += weight * mode.x;
        vertices[i * 2 + 1] += weight * mode.y;
      }
    }
  }

  function posePetting(now, active) {
    const elapsed = Math.max(0, Math.min(50, now - lastRenderAt));
    lastRenderAt = now;
    const target = active && now - latestStroke < 205 ? swayTarget : 0;
    headSway += (target - headSway) * (1 - Math.exp(-elapsed / 68));
    earSway += (headSway - earSway) * (1 - Math.exp(-elapsed / 115));
    if (!target && Math.abs(headSway) < 0.00025) headSway = 0;
    if (!headSway && Math.abs(earSway) < 0.00025) earSway = 0;
    if (!headSway && !earSway) return false;
    const cosine = Math.cos(headSway);
    const sine = Math.sin(headSway);
    const lag = (earSway - headSway) * 0.20;
    for (let i = 0; i < vertices.length; i += 2) {
      const x = vertices[i] - 0.5;
      const y = vertices[i + 1] - 0.63;
      const ear = Math.max(0, 1 - ((Math.abs(rest[i] - 0.5) - 0.36) / 0.20) ** 2
        - ((rest[i + 1] - 0.47) / 0.17) ** 2) ** 2;
      vertices[i] = 0.5 + x * cosine - y * sine + headSway * 0.075;
      vertices[i + 1] = 0.63 + x * sine + y * cosine + Math.sign(x) * lag * ear;
    }
    return true;
  }

  function heldRed(now) {
    return 0.28 + 0.46 * (1 - Math.exp(-(now - blush.start) / 190));
  }

  function rednessAt(now) {
    if (!blush) return 0;
    if (blush.release === null) return heldRed(now);
    const time = (now - blush.release) / 1000;
    if (time <= BLUSH_RISE) {
      const progress = time / BLUSH_RISE;
      return blush.atRelease + (0.98 - blush.atRelease) * progress * (2 - progress);
    }
    const fade = (time - BLUSH_RISE) / BLUSH_FALLOFF;
    if (fade >= 1) {
      blush = null;
      return 0;
    }
    return 0.98 * (1 - fade) ** 2;
  }

  function render(now) {
    frame = 0;
    if (!renderer || !view.size || document.hidden) return;
    const pending = grip?.mode === "pending" && grip.touchSample?.distance >= 0.026 && !grip.reversed;
    if (pending && now - grip.touchSample.at >= TOUCH_PULL_PAUSE) startTouchPull();
    const modes = springModes(now);
    if (grip?.moved) modes.push(pull(modes));
    deform(modes);
    if (reaction && now >= reaction.end) reaction = null;
    const beingPetted = (!grip || grip.mode === "pet") && now < pettedUntil;
    const swaying = posePetting(now, beingPetted);
    let desired = gaze;
    if (grip?.moved) {
      desired = heldExpression(now);
    } else if (beingPetted) {
      desired = pettingFrame;
    } else if (reaction) {
      desired = now < reaction.until ? reaction.face : reaction.follow;
    }
    soundExpression(desired);
    transition.amount = Math.max(0, Math.min(1, (now - transition.start) / 90));
    if (desired !== transition.to) {
      transition.from = transition.amount < 0.5 ? transition.from : transition.to;
      transition.to = desired;
      transition.start = now;
      transition.amount = 0;
    }
    const red = rednessAt(now);
    renderer(red);
    const blushChanging = blush && (blush.release !== null || red < 0.738);
    const waitingForAnger = grip?.moved && Math.hypot(grip.dx, grip.dy) >= 0.09 && now - grip.started < 850;
    if (residuals.length || transition.amount < 1 || reaction || beingPetted || swaying || blushChanging || waitingForAnger || pending) requestDraw();
  }

  function requestDraw() {
    if (!frame && renderer && !document.hidden) frame = requestAnimationFrame(render);
  }

  canvas.addEventListener("pointerdown", beginGrip);
  canvas.addEventListener("pointermove", moveGrip);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(type, endGrip);
  function resetPointer() {
    endGrip();
    stopPetting();
    gaze = frames.neutral;
    canvas.classList.remove("grabbable");
    requestDraw();
  }

  canvas.addEventListener("pointerleave", () => {
    if (!grip) resetPointer();
  });
  window.addEventListener("blur", resetPointer);
  document.querySelector(".share").addEventListener("close", resetPointer);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      resetPointer();
      cancelAnimationFrame(frame);
      frame = 0;
    } else {
      requestDraw();
    }
  });
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    endGrip();
    renderer = null;
    residuals.length = 0;
    blush = null;
    reaction = null;
    stopPetting();
    headSway = earSway = 0;
    gaze = frames.neutral;
    Object.assign(transition, { from: frames.neutral, to: frames.neutral, amount: 1, start: 0 });
    vertices.set(rest);
    stage.classList.remove("ready");
  });
  canvas.addEventListener("webglcontextrestored", initialize);
  const layout = new ResizeObserver(resize);
  layout.observe(stage);
  layout.observe(fallback);
  window.visualViewport?.addEventListener("resize", resize);
  Promise.all([loadImage(assets.neutral), loadImage(assets.atlas)]).then((images) => {
    textures = images;
    hitTexture = readAlpha(images[0]);
    initialize();
  }).catch(console.error);
})();
