// Read a reply aloud, with a voice on this computer or sound from the main
// process. Either way the main process hears when it ends.
let playing;
function hush() {
  const last = playing;
  playing = null;
  speechSynthesis.cancel();
  last?.close?.();
}
async function speak({ text, lang, audio }) {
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
      const source = player.createBufferSource();
      source.buffer = await player.decodeAudioData(
        new Uint8Array(audio).buffer,
      );
      if (playing !== turn) return;
      source.connect(player.destination);
      source.onended = ended;
      source.start();
      return;
    }
    // Some voices are made on a server. Use only those on this computer.
    const voices = speechSynthesis.getVoices().filter((v) => v.localService);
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
