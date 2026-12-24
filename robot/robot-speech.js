// iTech Cambodia — AI Robot Mascot — speech bubble + text-to-speech
// Builds its own DOM (bubble + mute toggle). Every line shows in the bubble
// immediately; the voice (SpeechSynthesis) is attempted straight away and,
// if the browser's autoplay policy refuses it, retried on the visitor's
// first click/key press (see speakAloud).

import { CONFIG } from "./config.js";
import { state } from "./robot-state.js";
import { on } from "./robot-events.js";
import { audio } from "./robot-audio.js";

let ttsVoice = null;
function pickVoice() {
  if (!window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  for (const hint of CONFIG.tts.voiceNameHints) {
    const match = voices.find((v) => v.name === hint);
    if (match) return match;
  }
  return voices.find((v) => v.lang === CONFIG.tts.lang) || voices.find((v) => v.lang?.startsWith("en")) || voices[0];
}
if (window.speechSynthesis) {
  ttsVoice = pickVoice();
  window.speechSynthesis.onvoiceschanged = () => {
    ttsVoice = pickVoice();
  };
}

export function createSpeech(container) {
  const bubble = document.createElement("div");
  bubble.className = "itech-robot-bubble";
  bubble.setAttribute("role", "status");
  bubble.setAttribute("aria-live", "polite");
  container.appendChild(bubble);

  const muteBtn = document.createElement("button");
  muteBtn.type = "button";
  muteBtn.className = "itech-robot-mute";
  muteBtn.setAttribute("aria-label", state.muted ? "Unmute robot voice" : "Mute robot voice");
  muteBtn.innerHTML = muteIcon(state.muted);
  container.appendChild(muteBtn);

  muteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const next = !state.muted;
    state.setMuted(next);
    muteBtn.innerHTML = muteIcon(next);
    muteBtn.setAttribute("aria-label", next ? "Unmute robot voice" : "Mute robot voice");
    if (next && window.speechSynthesis) window.speechSynthesis.cancel();
  });

  function muteIcon(muted) {
    return muted
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9v6h4l5 5V4L7 9H3Z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9v6h4l5 5V4L7 9H3Z"/><path d="M16 8.5a4 4 0 0 1 0 7M18.5 6a7.5 7.5 0 0 1 0 12"/></svg>';
  }

  let hideTimer = null;
  // A line the browser refused to voice (no user gesture on this page yet —
  // typical on the very first visit). It's spoken on the first click/key
  // press instead, as long as it's still the latest line.
  let pendingVoice = null;

  function speakAloud(text) {
    if (!CONFIG.tts.enabled || state.muted || !window.speechSynthesis) return;
    pendingVoice = null;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.replace(/[\u{1F300}-\u{1FAFF}☀-➿]/gu, ""));
    utter.lang = CONFIG.tts.lang;
    utter.rate = CONFIG.tts.rate;
    utter.pitch = CONFIG.tts.pitch;
    utter.volume = CONFIG.tts.volume;
    if (ttsVoice) utter.voice = ttsVoice;
    utter.onerror = (e) => {
      // Autoplay policy: Chrome/Edge allow speech right after a same-site
      // link click (e.g. the menu), but refuse it on a cold first visit.
      if (e.error === "not-allowed" && !audio.isUnlocked()) pendingVoice = text;
    };
    window.speechSynthesis.speak(utter);
  }

  on("audio:unlocked", () => {
    if (!pendingVoice) return;
    const text = pendingVoice;
    pendingVoice = null;
    bubble.textContent = text;
    bubble.classList.add("show");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, CONFIG.timing.pageIntroHideMs);
    speakAloud(text);
  });

  /**
   * Shows `text` in the bubble. `voice: false` keeps it a silent bubble —
   * used for playful click reactions so the guide only *talks* for page
   * intros and answers the visitor asked for.
   */
  function say(text, ms = CONFIG.timing.speechAutoHideMs, { voice = true } = {}) {
    bubble.textContent = text;
    bubble.classList.add("show");
    clearTimeout(hideTimer);
    if (ms > 0) hideTimer = setTimeout(hide, ms);
    if (voice) speakAloud(text);
  }
  function hide() {
    bubble.classList.remove("show");
  }

  return { say, hide };
}
