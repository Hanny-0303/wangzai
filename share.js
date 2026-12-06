(() => {
  const dialog = document.querySelector(".share");
  const video = dialog.querySelector("video");
  const toggle = dialog.querySelector('[name="sound"]');
  const audition = dialog.querySelector(".sound-test");
  const soundResult = dialog.querySelector(".sound-result");
  const settingsKey = "wangzai-sound";
  const clips = {
    pet: "assets/sound-pet.wav",
    spring: "assets/sound-preview.wav",
    smile: "assets/sound-smile.wav",
    laugh: "assets/sound-laugh.wav",
    surprised: "assets/sound-surprised.wav",
    scared: "assets/sound-scared.wav",
    angry: "assets/sound-angry.wav",
    wince: "assets/sound-wince.wav",
    closed: "assets/sound-closed.wav",
    wink: "assets/sound-wink.wav",
  };
  const audioVersion = "gummy-1";
  const buffers = new Map();
  const pending = [];
  let context;
  let output;
  let media;
  let useMedia = false;
  let nextStart = 0;
  let playback = Promise.resolve();
  let soundSession = 0;

  toggle.checked = true;
  try {
    toggle.checked = localStorage.getItem(settingsKey) !== "off";
  } catch {
    // File URLs may not have persistent storage.
  }

  function unlock() {
    if (!toggle.checked) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!context) {
        context = new Audio();
        output = context.createGain();
        output.connect(context.destination);
      }
      output.gain.value = 1;
      if (context.state !== "running") context.resume().then(flush).catch(() => {});
      else flush();
    } catch {
      // The interactions remain usable when audio is unavailable.
    }
  }

  function flush() {
    if (context?.state !== "running") return;
    for (const cue of pending.splice(0)) {
      if (performance.now() - cue.at < 1000) play(cue.kind, cue.strength);
    }
  }

  function clipSource(kind) {
    return `${clips[kind]}?v=${audioVersion}`;
  }

  async function playMedia(kind) {
    media ??= new Audio();
    const src = clipSource(kind);
    if (media.getAttribute("src") !== src) media.src = src;
    else media.currentTime = 0;
    await media.play();
    return true;
  }

  function loadBuffer(kind) {
    if (!buffers.has(kind)) {
      buffers.set(kind, fetch(clipSource(kind))
        .then(response => {
          if (!response.ok) throw new Error("Sound unavailable");
          return response.arrayBuffer();
        })
        .then(bytes => context.decodeAudioData(bytes))
        .catch(() => {
          buffers.delete(kind);
          return null;
        }));
    }
    return buffers.get(kind);
  }

  function play(kind, strength = 0, defer = false) {
    if (!toggle.checked) return Promise.resolve(false);
    if (context?.state !== "running") {
      if (useMedia) return playMedia(kind).catch(() => false);
      if (context || defer) {
        pending.push({ kind, strength, at: performance.now() });
        if (pending.length > 3) pending.shift();
      }
      return Promise.resolve(false);
    }
    const bufferReady = loadBuffer(kind);
    const session = soundSession;
    const requestedAt = performance.now();
    const result = playback.then(async () => {
      const buffer = await bufferReady;
      if (!toggle.checked || session !== soundSession || performance.now() - requestedAt > 1000) return false;
      if (!buffer) return playMedia(kind).catch(() => false);
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      const power = Math.max(0, Math.min(1, strength));
      source.playbackRate.value = kind === "spring" ? 0.92 + power * 0.13 : 1;
      gain.gain.value = kind === "spring" ? 0.64 + power * 0.19 : 0.77;
      source.connect(gain).connect(output);
      const start = Math.max(context.currentTime, nextStart);
      source.start(start);
      nextStart = start + Math.min(0.14, buffer.duration);
      source.onended = () => { source.disconnect(); gain.disconnect(); };
      return true;
    }).catch(() => false);
    playback = result;
    return result;
  }

  document.querySelector(".dog-name button").addEventListener("click", () => dialog.showModal());
  dialog.addEventListener("close", () => {
    video.pause();
    soundResult.hidden = true;
  });

  function syncSound() {
    audition.textContent = toggle.checked ? "试听音效" : "开启并试听";
    soundResult.hidden = true;
  }

  function saveSound() {
    try {
      localStorage.setItem(settingsKey, toggle.checked ? "on" : "off");
    } catch {
      // The setting is still available within this page.
    }
    if (toggle.checked) unlock();
    else {
      pending.length = 0;
      soundSession++;
      if (output) output.gain.value = 0;
      media?.pause();
    }
    syncSound();
  }

  toggle.addEventListener("change", saveSound);
  audition.addEventListener("click", async () => {
    if (!toggle.checked) {
      toggle.checked = true;
      saveSound();
    }
    unlock();
    let played = context?.state === "running" && await play("spring", 1);
    if (!played) {
      // A direct click can permit media playback when the embedded browser
      // has kept a Web Audio context suspended.
      try {
        await playMedia("spring");
        useMedia = true;
        played = true;
      } catch {
        played = context?.state === "running" && await play("spring", 1);
      }
    }
    soundResult.textContent = played ? "试音已播放" : "当前浏览器未能播放试音";
    soundResult.hidden = false;
  });
  syncSound();
  window.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse") unlock();
  }, { capture: true, passive: true });
  window.addEventListener("pointerup", unlock, { capture: true, passive: true });
  window.addEventListener("click", unlock, { capture: true, passive: true });
  if (location.hash === "#share") dialog.showModal();
  globalThis.wangzaiSounds = { play };
})();
