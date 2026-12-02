const audio = new Audio("./assets/audio/artisan-ambient.mp3");
audio.loop = true;
audio.preload = "none";

const toggles = document.querySelectorAll("[data-ambient-toggle]");
const activeModes = new Set();
let preference;
let fade;
try {
  preference = localStorage.getItem("artisan-ambient");
} catch {
  // Sound remains usable when browser storage is blocked.
}

function updateButtons() {
  toggles.forEach(button => button.setAttribute("aria-pressed", String(!audio.paused)));
}

function fadeVolume() {
  cancelAnimationFrame(fade);
  const target = activeModes.size ? 0.55 : 0.30;
  const from = audio.volume;
  const start = performance.now();

  function step(now) {
    const progress = Math.min(1, (now - start) / 700);
    audio.volume = from + (target - from) * progress;
    if (progress < 1) fade = requestAnimationFrame(step);
  }
  fade = requestAnimationFrame(step);
}

function play() {
  if (audio.paused) audio.volume = 0;
  audio.play().then(fadeVolume).catch(updateButtons);
}

export function startAmbient() {
  if (preference !== "off") play();
}

export function setCameraAmbient(mode, enabled) {
  if (enabled) activeModes.add(mode);
  else activeModes.delete(mode);
  fadeVolume();
}

toggles.forEach(button => button.addEventListener("click", () => {
  preference = audio.paused ? "on" : "off";
  try {
    localStorage.setItem("artisan-ambient", preference);
  } catch {
    // The current page still honors the selection.
  }

  if (preference === "on") play();
  else audio.pause();
}));
audio.addEventListener("play", updateButtons);
audio.addEventListener("pause", updateButtons);
