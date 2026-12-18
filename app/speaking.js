// Text to speech. Only a finished reply is read aloud, never a question that
// asks for approval or the words Opensky is typing.
const { endpoint } = require("./local-services");

const limit = 600;
const maxBytes = 20 * 1024 * 1024;
// Read words, not formatting or addresses.
function spokenText(text) {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^\s*(?:#{1,6}|[-*•]|\d+[.)])\s+/gm, "")
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= limit) return plain;
  const cut = plain.slice(0, limit);
  const end = Math.max(
    ...[". ", "! ", "? ", "。"].map((s) => cut.lastIndexOf(s)),
  );
  return end > limit / 3 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "");
}
// Qwen3-TTS needs a voice and reads better when it knows the language. Other
// models get nothing extra, so any server model still works.
const languages = { de: "german", en: "english" };
function extras(model, language) {
  if (!/qwen3-tts/i.test(model)) return {};
  return {
    ...(/customvoice/i.test(model) ? { voice: "serena" } : {}),
    lang_code: languages[language] || "auto",
  };
}
// A streamed reply is a row of complete WAV files. Each one says how long it
// is, so a piece can play as soon as it has arrived.
function* pieces(buffer) {
  let at = 0;
  while (buffer.length - at >= 12) {
    if (buffer.toString("latin1", at, at + 4) !== "RIFF")
      throw Error("The speech service sent something that isn’t sound.");
    const size = buffer.readUInt32LE(at + 4) + 8;
    if (size < 44 || size > maxBytes)
      throw Error("The speech service sent something that isn’t sound.");
    if (buffer.length - at < size) break;
    yield buffer.subarray(at, at + size);
    at += size;
  }
  return at;
}
// Reads a reply aloud piece by piece. The first piece arrives after about a
// third of a second with Qwen3-TTS on an M-series Mac.
async function synthesize(text, { model }, request, signal, language, play) {
  const response = await request(endpoint("speech") + "/v1/audio/speech", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      input: text,
      response_format: "wav",
      stream: true,
      streaming_interval: 0.5,
      ...extras(model, language),
    }),
  }).catch(() => {
    signal.throwIfAborted();
    throw Error("Your speech server isn’t answering. The reply is on screen.");
  });
  if (!response.ok || !response.body)
    throw Error(
      "Your speech server refused this model. Check its name in Settings.",
    );
  let held = Buffer.alloc(0),
    total = 0,
    sent = 0;
  for await (const chunk of response.body) {
    signal.throwIfAborted();
    total += chunk.length;
    if (total > maxBytes)
      throw Error("The speech service sent too much sound.");
    held = Buffer.concat([held, chunk]);
    const walk = pieces(held);
    let step;
    while (!(step = walk.next()).done) {
      play(Buffer.from(step.value));
      sent++;
    }
    held = held.subarray(step.value);
  }
  if (!sent) throw Error("The speech service sent no sound.");
  if (held.length) throw Error("The speech service stopped in the middle.");
}
module.exports = { spokenText, synthesize, extras };
