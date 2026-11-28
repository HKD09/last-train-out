// Station announcements, spoken with the browser's own voice after a chime. Nothing is downloaded: the voices are the ones built into the Mac.
export class Announcer {
  constructor(game) {
    this.game = game; this.log = []; this.voice = null; this.queue = []; this.busy = 0;
    this.synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    const pick = () => {
      if (!this.synth) return; const vs = this.synth.getVoices(); if (!vs.length) return;
      const want = ['Daniel', 'Serena', 'Kate', 'Oliver', 'Samantha', 'Karen', 'Moira', 'Google UK English Female', 'Google UK English Male'];
      for (const n of want) { const v = vs.find((q) => q.name === n || q.name.startsWith(n + ' ')); if (v) { this.voice = v; return; } }
      this.voice = vs.find((q) => /^en[-_]GB/i.test(q.lang)) || vs.find((q) => /^en/i.test(q.lang)) || null;
    };
    pick(); if (this.synth && this.synth.addEventListener) this.synth.addEventListener('voiceschanged', pick);
  }
  // chime, then the words; the rest of the sound dips while the voice is speaking
  say(text, { chime = true, delay = 0 } = {}) {
    const g = this.game, A = g.audio; this.log.push(text);
    g.hud.caption(text, 2.5 + text.length * 0.055);
    if (chime) A.play('pa_chime', { vol: 0.8, wet: 0.7, delay, duckFree: true });
    if (!this.synth || A.muted || A.volume <= 0.01 || g.silentVoice) return;
    const secs = 1.2 + text.length * 0.07;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      try {
        this.synth.cancel(); const u = new SpeechSynthesisUtterance(text); if (this.voice) u.voice = this.voice; u.lang = this.voice ? this.voice.lang : 'en-GB';
        u.rate = 0.9; u.pitch = 0.92; u.volume = Math.min(1, 0.35 + A.volume * 0.75); this.synth.speak(u); if (A.duck) A.duck(0.42, secs);
      } catch (e) { /* speech is a nicety; never let it break the game */ }
    }, (delay + (chime ? 1.25 : 0)) * 1000);
  }
  // the words alone, now (the recorded announcements use this when a clip could not be loaded)
  speak(text) {
    const A = this.game.audio; if (!this.synth || A.muted || A.volume <= 0.01 || this.game.silentVoice) return;
    try { this.synth.cancel(); const u = new SpeechSynthesisUtterance(text); if (this.voice) u.voice = this.voice; u.lang = this.voice ? this.voice.lang : 'en-GB'; u.rate = 0.9; u.pitch = 0.92; u.volume = Math.min(1, 0.35 + A.volume * 0.75); this.synth.speak(u); } catch (e) { /* a nicety */ }
  }
  stop() { clearTimeout(this.timer); try { if (this.synth) this.synth.cancel(); } catch (e) { /* ignore */ } }
}
