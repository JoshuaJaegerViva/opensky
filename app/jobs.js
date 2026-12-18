// Which model does which job. Planning is “Your AI” in Settings. The other
// three jobs have their own choice here, shared by the main process and bar.
// “needs” is the connection whose saved key is used. “away” names who receives
// the data, so the screen that offers a choice can say it.
const jobs = {
  // Speech to text.
  hear: [
    { use: "here", title: "Opensky’s own", detail: "Built in and private." },
    {
      use: "local",
      title: "Your speech server",
      detail: "Runs on this computer. You choose the model.",
      model: "mlx-community/parakeet-tdt-0.6b-v3",
    },
    {
      use: "openai",
      title: "OpenAI",
      detail: "The sound of your voice goes to OpenAI.",
      model: "gpt-transcribe",
      needs: "openai",
      away: "OpenAI",
    },
  ],
  // System 1: finds the named control on a fresh screen before each click.
  act: [
    {
      use: "off",
      title: "Your AI",
      detail: "One model plans and clicks.",
    },
    {
      use: "sage",
      title: "Sage on this Mac",
      detail: "Private. Start it yourself before you use it.",
      platform: "darwin",
    },
    {
      use: "ollama",
      title: "Ollama",
      detail: "Private. Any installed model that can see.",
      model: "qwen3-vl:2b-instruct",
    },
    {
      use: "openai",
      title: "OpenAI",
      detail: "Your screen and button names go to OpenAI.",
      model: "gpt-6-luna",
      needs: "openai",
      away: "OpenAI",
    },
    {
      use: "openrouter",
      title: "OpenRouter",
      detail: "Your screen and button names go to OpenRouter.",
      model: "google/gemini-4-neon",
      needs: "openrouter",
      away: "OpenRouter",
    },
  ],
  // Text to speech.
  speak: [
    { use: "off", title: "Nobody", detail: "Replies stay on screen." },
    {
      use: "system",
      title: "This computer’s voice",
      detail: "Built in and private.",
    },
    {
      use: "local",
      title: "Your speech server",
      detail: "Runs on this computer. You choose the model.",
      model: "mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit",
    },
  ],
};
const jobEntry = (job, use) => jobs[job].find((entry) => entry.use === use);
// A live conversation clicks as it listens, and Opensky's own small model only
// handles one step at a time.
const plansAhead = (connection) =>
  !["api", "gemini", "routerlive", "minicpm", "here"].includes(connection);

function validJob(job, value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (Object.keys(value).some((key) => !["use", "model"].includes(key)))
    return false;
  const entry = jobEntry(job, value.use);
  if (!entry) return false;
  if (!entry.model) return value.model === undefined;
  return (
    typeof value.model === "string" &&
    /^[~\p{L}\p{N}][\p{L}\p{N} ._:/@+-]{0,159}$/u.test(value.model)
  );
}
// What is chosen now. A damaged or unknown choice becomes the default.
function jobFor(job, config, platform) {
  const saved = config[job];
  const entry = validJob(job, saved) && jobEntry(job, saved.use);
  if (!entry || (entry.platform && platform && entry.platform !== platform))
    return { use: jobs[job][0].use };
  return { ...saved };
}
if (typeof module !== "undefined")
  module.exports = { jobs, jobEntry, jobFor, validJob, plansAhead };
