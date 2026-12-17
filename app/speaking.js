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
async function synthesize(text, { model }, request, signal) {
  const response = await request(endpoint("speech") + "/v1/audio/speech", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, input: text, response_format: "wav" }),
  }).catch(() => {
    signal.throwIfAborted();
    throw Error("Your speech server isn’t answering. The reply is on screen.");
  });
  if (!response.ok)
    throw Error(
      "Your speech server refused this model. Check its name in Settings.",
    );
  const audio = Buffer.from(await response.arrayBuffer());
  if (!audio.length || audio.length > maxBytes)
    throw Error("The speech service sent no sound.");
  return audio;
}
module.exports = { spokenText, synthesize };
