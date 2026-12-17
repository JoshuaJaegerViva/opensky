// Speech to text. Every connection that works with text goes through here, so
// one choice in Settings covers all of them.
const { ready, transcribe, endpoint } = require("./local-services");
const { whisperLanguage } = require("./languages");

const timeout = 30000;
const unavailable =
  "Your speech server isn’t answering. Start it, or choose Opensky’s own in Settings.";

// The services share OpenAI's format: one file, one model, one text back.
function hearing({ use, model, key }) {
  if (use === "here") return undefined;
  const local = use === "local";
  const root = local
    ? endpoint("speech")
    : use === "openai" && "https://api.openai.com";
  if (!root) throw Error("Unknown speech service.");
  return {
    // Nothing leaves before the sentence has ended, and only once.
    remote: !local,
    async ready(request = fetch) {
      if (!local) {
        if (!key) throw Error("Add an OpenAI key in Settings first.");
        return;
      }
      const response = await request(root + "/v1/models", {
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      }).catch(() => {});
      response?.body?.cancel().catch(() => {});
      if (!response?.ok) throw Error(unavailable);
    },
    async transcribe(wav, request, signal, language) {
      const form = new FormData();
      form.append(
        "file",
        new Blob([Buffer.from(wav.split(",")[1], "base64")], {
          type: "audio/wav",
        }),
        "command.wav",
      );
      form.append("model", model);
      form.append("response_format", "json");
      const token = whisperLanguage(language);
      if (token && token !== "auto") form.append("language", token);
      const response = await request(root + "/v1/audio/transcriptions", {
        method: "POST",
        body: form,
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
        headers: key ? { Authorization: "Bearer " + key } : {},
      }).catch(() => {
        signal.throwIfAborted();
        throw Error(
          local ? unavailable : "OpenAI didn’t turn your speech into text.",
        );
      });
      if (!response.ok)
        throw Error(
          local
            ? "Your speech server refused this model. Check its name in Settings."
            : response.status === 401
              ? "Check your OpenAI API key."
              : "OpenAI didn’t turn your speech into text.",
        );
      const data = await response.json().catch(() => {});
      if (typeof data?.text !== "string")
        throw Error("The speech service sent no text.");
      return data.text
        .trim()
        .replace(/[.!?。]+$/u, "")
        .trim();
    },
  };
}
// Connect a client's microphone to whichever service was chosen.
function useHearing(client) {
  const { hear } = client;
  client.speech.useLocalTranscription(
    (audio, signal) =>
      (hear?.transcribe ?? transcribe)(
        audio,
        client.request,
        signal,
        client.language,
        client.tr,
      ),
    !hear?.remote && client.partial && ((text) => client.partial(text)),
    !hear?.remote,
  );
}
const hearingReady = (client) =>
  client.hear
    ? client.hear.ready(client.request)
    : ready("whisper", client.request);
module.exports = { hearing, useHearing, hearingReady };
