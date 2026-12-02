(() => {
  const dialog = document.querySelector(".share");
  const video = dialog.querySelector("video");
  const toggle = dialog.querySelector('[name="sound"]');
  const audition = dialog.querySelector(".sound-test");
  const soundResult = dialog.querySelector(".sound-result");
  const settingsKey = "wangzai-sound";
  const cues = {
    pet: { type: "triangle", pitches: [196, 247, 172], volume: 0.20, rise: 0.045, duration: 0.31, gap: 0.64 },
    spring: { type: "sine", pitches: [285, 416, 235], volume: 0.21, rise: 0.025, duration: 0.20, gap: 0.15 },
    blink: { type: "sine", pitches: [510, 620, 410], volume: 0.13, rise: 0.017, duration: 0.13, gap: 0.14 },
  };
  const clips = {
    pet: "assets/sound-pet.wav",
    spring: "assets/sound-preview.wav",
    blink: "assets/sound-blink.wav",
  };
  const playedAt = new Map();
  let context;
  let output;
  let pending;
  let media;
  let useMedia = false;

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
    if (!pending || context?.state !== "running") return;
    const cue = pending;
    pending = null;
    if (performance.now() - cue.at < 1000) play(cue.kind, cue.strength);
  }

  function playMedia(kind) {
    media ??= new Audio();
    if (media.getAttribute("src") !== clips[kind]) media.src = clips[kind];
    else media.currentTime = 0;
    return media.play();
  }

  function play(kind, strength = 0, defer = false, force = false) {
    if (!toggle.checked) return false;
    if (context?.state !== "running") {
      if (useMedia) playMedia(kind).catch(() => {});
      else if (context || defer) pending = { kind, strength, at: performance.now() };
      return false;
    }
    const cue = cues[kind];
    const now = context.currentTime;
    if (!force && now - (playedAt.get(kind) ?? -Infinity) < cue.gap) return false;
    playedAt.set(kind, now);
    const osc = context.createOscillator();
    const envelope = context.createGain();
    const end = now + cue.duration;
    const spring = kind === "spring";
    const power = Math.max(0, Math.min(1, strength));
    const pitch = spring ? 0.92 + power * 0.13 : 1;
    const volume = cue.volume * (spring ? 0.77 + power * 0.23 : 1);
    osc.type = cue.type;
    osc.frequency.setValueAtTime(cue.pitches[0] * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(cue.pitches[1] * pitch, now + cue.rise);
    osc.frequency.exponentialRampToValueAtTime(cue.pitches[2] * pitch, end);
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(volume, now + cue.rise);
    envelope.gain.exponentialRampToValueAtTime(volume * 0.34, now + cue.duration * 0.73);
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(envelope).connect(output);
    osc.onended = () => { osc.disconnect(); envelope.disconnect(); };
    osc.start(now);
    osc.stop(end);
    return true;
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
      pending = null;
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
    let played = context?.state === "running" && play("spring", 1, false, true);
    if (!played) {
      // A direct click can permit media playback when the embedded browser
      // has kept a Web Audio context suspended.
      try {
        await playMedia("spring");
        useMedia = true;
        played = true;
      } catch {
        played = context?.state === "running" && play("spring", 1, false, true);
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
