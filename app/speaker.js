// Read a reply aloud, with a voice on this computer or sound from the main
// process. Either way the main process hears when it ends.
let playing;
function hush() {
  const last = playing;
  playing = null;
  speechSynthesis.cancel();
  last?.close?.();
}
async function speak({ text, lang, audio, first = true, last = true }) {
  // Later parts of the same reply join the queue of the one that is playing.
  if (!first) {
    if (playing?.queue) playing.queue(audio, last);
    return;
  }
  hush();
  const turn = (playing = {});
  const ended = () => {
    if (playing !== turn) return;
    hush();
    sky.send("spoken");
  };
  try {
    if (audio) {
      const player = new AudioContext();
      turn.close = () => player.close().catch(() => {});
      let at = 0,
        waiting = 0,
        done = false;
      // Each part starts right where the one before it ends.
      let order = Promise.resolve();
      turn.queue = (sound, final) =>
        (order = order.then(() => play(sound, final)));
      const play = async (sound, final) => {
        done ||= final;
        // The end of the reply can arrive after its last sound has played.
        if (!sound) {
          if (!waiting && player.currentTime >= at - 0.05) ended();
          return;
        }
        waiting++;
        try {
          const buffer = await player.decodeAudioData(
            new Uint8Array(sound).buffer,
          );
          if (playing !== turn) return;
          const source = player.createBufferSource();
          source.buffer = buffer;
          source.connect(player.destination);
          at = Math.max(at, player.currentTime + 0.02);
          source.start(at);
          at += buffer.duration;
          source.onended = () => {
            if (--waiting === 0 && done && player.currentTime >= at - 0.05)
              ended();
          };
        } catch {
          ended();
        }
      };
      await turn.queue(audio, last);
      return;
    }
    // Some voices are made on a server. Use only those on this computer.
    // The better voices someone downloaded in System Settings come first.
    const better = (v) => /premium|enhanced|erweitert|neural/i.test(v.name);
    const voices = speechSynthesis
      .getVoices()
      .filter((v) => v.localService)
      .sort((a, b) => better(b) - better(a));
    const voice =
      voices.find((v) => lang && v.lang.startsWith(lang)) ||
      voices.find((v) => v.default) ||
      voices[0];
    if (!voice) return ended();
    const words = new SpeechSynthesisUtterance(text);
    words.voice = voice;
    words.lang = voice.lang;
    words.onend = words.onerror = ended;
    speechSynthesis.speak(words);
  } catch {
    ended();
  }
}
// The list of voices arrives late the first time it's asked for.
speechSynthesis.getVoices();
