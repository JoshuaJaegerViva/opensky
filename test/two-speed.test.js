const test = require("node:test");
const assert = require("node:assert/strict");
const { TwoSpeed, plan, sameName } = require("../app/two-speed");
const { cost } = require("../app/controls/cost");
const { System1, describe } = require("../app/system1");
const { hearing, useHearing } = require("../app/hearing");
const { spokenText, synthesize, extras } = require("../app/speaking");
const { jobFor, validJob, plansAhead } = require("../app/jobs");
const { setOption } = require("../app/options");
const { tool } = require("../app/commands");
const { OpenAI } = require("../app/openai");
const { Speech } = require("../app/speech");
const ChatCompletions = require("../app/chat-completions");

const item = (name, x = 100, y = 200) => ({
  name,
  role: "button",
  x,
  y,
  target: { window: "w", control: { id: name } },
});
const ok = (data) => ({ ok: true, status: 200, json: async () => data });
const frame = "data:image/jpeg;base64,YWJj";
const { signal } = new AbortController();

// A screen that changes each time somebody reads its controls.
function rig(screens, pick, { matches = () => true, names } = {}) {
  const controller = new AbortController();
  const log = { maps: 0, looks: 0, picks: [], selected: [], checks: 0 };
  let time = 0;
  const now = () =>
    screens[Math.min(log.maps, screens.length) - 1].map((n) => item(n));
  const guard = {
    signal: controller.signal,
    map: async () => (log.maps++, now()),
    access: { run: async (_, target) => matches(target) },
    select: async (i) => void log.selected.push(i.name),
  };
  const two = new TwoSpeed({
    guard,
    finder: {
      pick: async (request) => {
        log.picks.push(request);
        return pick(request);
      },
    },
    // The picture changes with the screen, unless the test says it doesn't.
    look: async () => (log.looks++, frame + (names ?? log.maps)),
    now: () => time,
    delay: async (ms) => void (time += Math.max(ms, 500)),
  });
  return { two, log, controller, check: async () => void log.checks++ };
}
// A model that understands “the Drafts folder”.
const fuzzy = ({ step, items }) =>
  items.find((i) => step.includes(i.name)) || null;

test("a control with exactly the planned name is clicked without any model", async () => {
  const { two, log, check } = rig([["Back", "Drafts"]], fuzzy);
  for (const target of ["Drafts", "  drafts ", "“Drafts” button", "DRAFTS"])
    assert.deepEqual(
      await two.resolve({ action: "click", target, effect: "none" }, check),
      { action: "click", effect: "none", x: 100, y: 200 },
      target,
    );
  assert.equal(log.picks.length, 0);
  assert.equal(log.looks, 0, "No screenshot was needed");
  assert.deepEqual(log.selected, ["Drafts", "Drafts", "Drafts", "Drafts"]);
  assert.equal(sameName("Drafts", [item("Draft")]), null);
  assert.equal(sameName("Send", [item("Send"), item("Send")]), null);
});

test("System 1 waits for the control a planned click names, then binds the click to it", async () => {
  const { two, log, check } = rig([[], ["Back"], ["Back", "Drafts"]], fuzzy);
  const step = { action: "click", target: "the Drafts folder", effect: "none" };
  assert.deepEqual(await two.resolve(step, check, false), {
    action: "click",
    effect: "none",
    x: 100,
    y: 200,
  });
  assert.equal(log.picks.length, 3);
  assert.deepEqual(log.selected, ["Drafts"]);
  // A name that appears while it waits needs no model at all.
  const quick = rig([[], ["Back"], ["Back", "Drafts"]], fuzzy);
  await quick.two.resolve({ action: "click", target: "Drafts" }, quick.check);
  assert.equal(quick.log.picks.length, 2);
  assert.deepEqual(quick.log.selected, ["Drafts"]);
});

test("the model only looks again when the controls or the picture changed", async () => {
  const { two, log, check } = rig([["Back"]], () => null, { names: "same" });
  const result = await two.resolve(
    { action: "click", target: "the Send button" },
    check,
    false,
  );
  assert.ok(result.handBack);
  assert.ok(log.maps > 3, "It kept reading the controls");
  assert.equal(log.picks.length, 1, "One model call for one unchanged screen");
});

test("two controls with the same name go to the model, with their positions", async () => {
  const { two, log, check } = rig([["Open", "Open"]], ({ items }) => items[1]);
  await two.resolve({ action: "click", target: "Open" }, check);
  assert.equal(log.picks.length, 1);
  assert.equal(log.selected.length, 1);
});

test("a click nobody can find goes back to System 2 and is never guessed", async () => {
  const { two, log, check } = rig([["Back"]], () => null);
  const result = await two.resolve(
    { action: "click", target: "Send", x: 5, y: 5 },
    check,
    false,
  );
  assert.match(result.handBack, /"Send".*were not run/);
  assert.equal(result.action, undefined);
  assert.deepEqual(log.selected, []);
});

test("System 2's own position is only used for the first click", async () => {
  const { two, check } = rig([["Back"]], () => null);
  const step = { action: "click", target: "Text field", x: 5, y: 6 };
  assert.deepEqual(await two.resolve(step, check, true), {
    action: "click",
    x: 5,
    y: 6,
  });
});

test("a control that moved away is looked for again instead of clicked", async () => {
  let there = false;
  const { two, log, check } = rig([["Drafts"]], fuzzy, {
    matches: () => there || ((there = true), false),
  });
  const step = { action: "click", target: "Drafts", x: 1, y: 1 };
  assert.equal((await two.resolve(step, check, true)).x, 100);
  assert.equal(log.maps, 2);
  assert.deepEqual(log.selected, ["Drafts"]);
});

test("taking over or stopping while System 1 thinks prevents the click", async () => {
  const taken = rig([["Drafts"]], fuzzy);
  let checks = 0;
  await assert.rejects(
    taken.two.resolve({ action: "click", target: "Drafts" }, async () => {
      if (++checks === 2) throw Error("Paused · You took control");
    }),
    /took control/,
  );
  assert.deepEqual(taken.log.selected, []);
  const stopped = rig([["Drafts"]], (request) => {
    stopped.controller.abort();
    return fuzzy(request);
  });
  await assert.rejects(
    stopped.two.resolve(
      { action: "click", target: "the Drafts folder" },
      stopped.check,
      true,
    ),
  );
  assert.deepEqual(stopped.log.selected, []);
});

test("other steps and clicks without a name stay as they are", async () => {
  const { two, log, check } = rig([["Drafts"]], fuzzy);
  for (const step of [
    { action: "type", text: "Hi" },
    { action: "click", x: 1, y: 2 },
  ])
    assert.equal(await two.resolve(step, check, true), step);
  assert.equal(log.maps + log.looks, 0);
  await assert.rejects(
    two.resolve({ action: "click", target: " " }, check, true),
    /Invalid target/,
  );
});

test("a control found by name still asks when its name sends, deletes or pays", async () => {
  const { two, check } = rig([["Send", "Delete", "Pay now", "Drafts"]], fuzzy);
  for (const [target, kind] of [
    ["Send", "send"],
    ["Delete", "delete"],
    ["Pay now", "pay"],
    ["Drafts", null],
  ]) {
    const step = await two.resolve(
      { action: "click", target, effect: "none" },
      check,
    );
    // The guard reads the control under the click, not the plan's word for it.
    assert.equal(cost(step, { item: item(target) }), kind, target);
  }
});

test("only a connection that plans ahead gets the longer tool", async () => {
  const { properties } = tool.parameters.properties.steps.items;
  assert.equal(properties.target, undefined);
  assert.ok(plan.parameters.properties.steps.items.properties.target);
  const base = { model: "m", arm() {}, cancel() {}, status() {} };
  for (const [extra, expected] of [
    [{}, tool],
    [{ tool: plan }, plan],
  ])
    for (const Client of [ChatCompletions, OpenAI]) {
      const client = new Client("k", { ...base, ...extra }, async () => {});
      const [sent] = client.payload([{ role: "system", content: "" }]).tools;
      assert.equal(
        (sent.function ?? sent).description,
        expected.description,
        Client.name,
      );
    }
  for (const id of ["chatgpt", "openai", "custom", "ollama"])
    assert.ok(plansAhead(id), id);
  for (const id of ["gemini", "api", "minicpm", "here"])
    assert.ok(!plansAhead(id), id);
});

test("System 1 only returns a control it was given", async () => {
  const items = [item("Open", 10, 10), item("Open", 900, 10), item("Close")];
  assert.deepEqual(describe(items), [
    'button "Open" at 10, 10 of 1000',
    'button "Open" at 900, 10 of 1000',
    'button "Close"',
  ]);
  const pick = (reply) =>
    new System1({ use: "sage", request: async () => ok(reply) }).pick({
      step: "Close",
      frame,
      items,
      signal,
    });
  assert.equal(await pick({ control: 2, confidence: 0.9 }), items[2]);
  for (const reply of [
    { control: 2, confidence: 0.59 },
    { control: 2 },
    { control: 3, confidence: 1 },
    { control: -1, confidence: 1 },
    { control: "2", confidence: 1 },
    { control: 1.5, confidence: 1 },
    null,
  ])
    assert.equal(await pick(reply), null, JSON.stringify(reply));
});

test("each System 1 sends the screen to one place, with only its own key", async () => {
  const cases = {
    sage: ["http://127.0.0.1:8179/pick", { control: 0, confidence: 1 }],
    openai: [
      "https://api.openai.com/v1/responses",
      {
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: '{"control":0}' }],
          },
        ],
      },
    ],
    openrouter: [
      "https://openrouter.ai/api/v1/chat/completions",
      { choices: [{ message: { content: '{"control":0}' } }] },
    ],
    ollama: [
      "http://127.0.0.1:11434/api/chat",
      { message: { content: '{"control":0}' } },
    ],
  };
  for (const [use, [url, reply]] of Object.entries(cases)) {
    const sent = [];
    const key = use.startsWith("open") ? "secret" : undefined;
    const system1 = new System1({
      use,
      key,
      model: "some/model",
      request: async (to, init) => {
        if (to.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
        sent.push([to, init]);
        return ok(reply);
      },
    });
    const items = [item("Open")];
    const picked = await system1.pick({ step: "Open", frame, items, signal });
    assert.equal(picked, items[0], use);
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], url);
    assert.equal(sent[0][1].redirect, "error");
    assert.equal(sent[0][1].headers.Authorization, key && "Bearer secret", use);
    assert.ok(!sent[0][1].body.includes("secret"));
  }
});

test("a System 1 that fails says so and never falls back to another service", async () => {
  let calls = 0;
  const pick = (request) =>
    new System1({ use: "sage", request }).pick({
      step: "Open",
      frame,
      items: [item("Open")],
      signal,
    });
  await assert.rejects(
    pick(async () => {
      calls++;
      throw Error("fetch failed");
    }),
    /Sage isn’t answering/,
  );
  await assert.rejects(
    pick(async () => ({ ok: false, status: 500 })),
    /refused the request/,
  );
  assert.equal(calls, 1);
});

test("saved choices are checked and damaged ones become the default", () => {
  assert.ok(validJob("hear", { use: "here" }));
  assert.ok(validJob("hear", { use: "openai", model: "gpt-transcribe" }));
  for (const value of [
    null,
    "here",
    [],
    { use: "constructor" },
    { use: "openai" },
    { use: "openai", model: "" },
    { use: "openai", model: "a\nb" },
    { use: "here", model: "x" },
    { use: "openai", model: "x", url: "https://example.com" },
  ])
    assert.ok(!validJob("hear", value), JSON.stringify(value));
  assert.throws(() => setOption({}, "act", { use: "nope" }));
  assert.deepEqual(setOption({}, "act", { use: "sage" }), {
    act: { use: "sage" },
  });
  assert.deepEqual(jobFor("hear", {}), { use: "here" });
  assert.deepEqual(jobFor("act", { act: { use: 1 } }), { use: "off" });
  assert.deepEqual(jobFor("act", { act: { use: "sage" } }, "win32"), {
    use: "off",
  });
});

test("a chosen speech service gets the finished sentence, its model and its key", async () => {
  assert.equal(hearing({ use: "here" }), undefined);
  const sent = [];
  const request = async (url, init) => {
    sent.push([url, init]);
    return ok({ text: " Open Safari. " });
  };
  const wav = "data:audio/wav;base64,YWJj";
  const openai = hearing({ use: "openai", model: "gpt-transcribe", key: "k" });
  assert.equal(
    await openai.transcribe(wav, request, signal, "de"),
    "Open Safari",
  );
  const [url, { headers, body }] = sent[0];
  assert.equal(url, "https://api.openai.com/v1/audio/transcriptions");
  assert.equal(headers.Authorization, "Bearer k");
  assert.equal(body.get("model"), "gpt-transcribe");
  assert.equal(body.get("language"), "de");
  const local = hearing({ use: "local", model: "m" });
  await local.transcribe(wav, request, signal, "auto");
  assert.equal(sent[1][0], "http://127.0.0.1:8000/v1/audio/transcriptions");
  assert.deepEqual(sent[1][1].headers, {});
  assert.equal(sent[1][1].body.get("language"), null);
  await assert.rejects(
    hearing({ use: "openai", model: "m" }).ready(),
    /Add an OpenAI key/,
  );
  await assert.rejects(
    local.ready(async () => {
      throw Error("fetch failed");
    }),
    /isn’t answering/,
  );
});

test("a remote speech service hears nothing before the sentence has ended", async () => {
  const loud = Buffer.alloc(640);
  for (let i = 0; i < 640; i += 2) loud.writeInt16LE(5000, i);
  const run = (remote) => {
    let heard = 0,
      submitted = 0;
    const speech = new Speech(
      () => {},
      () => submitted++,
      undefined,
      16000,
    );
    useHearing({
      speech,
      partial() {},
      hear: {
        remote,
        transcribe: async () => {
          if (!submitted) heard++;
          return "";
        },
      },
    });
    for (let i = 0; i < 60; i++) speech.push(loud);
    for (let i = 0; i < 20; i++) speech.push(Buffer.alloc(640));
    assert.equal(submitted, 1);
    return heard;
  };
  assert.equal(run(true), 0);
  assert.ok(run(false) > 0);
});

test("replies are read without formatting or addresses, and stay short", async () => {
  assert.equal(
    spokenText(
      "## Two things\n- **Budget** is open\n- See https://a.example/x",
    ),
    "Two things Budget is open See",
  );
  const long = spokenText("One sentence here. ".repeat(80));
  assert.ok(long.length <= 600 && long.endsWith("."));
});

// A tiny but valid WAV file of `n` silent samples.
function wav(n) {
  const out = Buffer.alloc(44 + 2 * n);
  out.write("RIFF", 0, "latin1");
  out.writeUInt32LE(36 + 2 * n, 4);
  out.write("WAVEfmt ", 8, "latin1");
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(24000, 24);
  out.writeUInt32LE(48000, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36, "latin1");
  out.writeUInt32LE(2 * n, 40);
  return out;
}
const streamed = (bytes, sizes) => ({
  ok: true,
  body: (async function* () {
    let at = 0;
    for (const size of sizes) yield bytes.subarray(at, (at += size));
    if (at < bytes.length) yield bytes.subarray(at);
  })(),
});

test("a reply is read aloud piece by piece as the speech server makes it", async () => {
  const one = wav(10),
    two = wav(30);
  const sent = [],
    played = [];
  const model = "mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit";
  await synthesize(
    "Hallo",
    { model },
    async (url, init) => {
      sent.push([url, JSON.parse(init.body), init.redirect]);
      // Pieces arrive split in awkward places.
      return streamed(Buffer.concat([one, two]), [7, 50, 3]);
    },
    signal,
    "de",
    (audio) => played.push(audio),
  );
  assert.deepEqual(played, [one, two]);
  assert.deepEqual(sent, [
    [
      "http://127.0.0.1:8000/v1/audio/speech",
      {
        model,
        input: "Hallo",
        response_format: "wav",
        stream: true,
        streaming_interval: 0.5,
        voice: "serena",
        lang_code: "german",
      },
      "error",
    ],
  ]);
  // Other models get only what every speech server understands.
  assert.deepEqual(extras("mlx-community/Kokoro-82M-bf16", "de"), {});
  assert.deepEqual(extras("Qwen3-TTS-12Hz-0.6B-Base-8bit", "fr"), {
    lang_code: "auto",
  });
  const read = (bytes, sizes) =>
    synthesize(
      "x",
      { model },
      async () => streamed(bytes, sizes),
      signal,
      "en",
      () => {},
    );
  await assert.rejects(
    read(Buffer.from("not sound at all, really"), []),
    /isn’t sound/,
  );
  await assert.rejects(read(one.subarray(0, 30), []), /no sound/);
  await assert.rejects(
    read(Buffer.concat([one, two.subarray(0, 20)]), []),
    /in the middle/,
  );
  await assert.rejects(
    synthesize(
      "x",
      { model },
      async () => ({ ok: false }),
      signal,
      "en",
      () => {},
    ),
    /refused this model/,
  );
});
