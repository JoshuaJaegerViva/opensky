const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { ipcMain, nativeImage, screen, systemPreferences } = require("electron");
const { Guard } = require("../app/controls/guard");

// A plan of two clicks, where the second screen only appears after the first.
// System 2, System 1, the screen and every input are synthetic.
module.exports = async function testTwoSpeed({
  bar,
  driver,
  send,
  check,
  run,
}) {
  const original = {
    fetch: globalThis.fetch,
    map: Guard.prototype.map,
    send: bar.webContents.send,
    cursor: screen.getCursorScreenPoint,
    trusted: systemPreferences.isTrustedAccessibilityClient,
    click: driver.click,
    move: driver.move,
    focus: driver.focus,
  };
  const before = await run('sky.invoke("settings")');
  const set = (name, value) =>
    run(`sky.invoke("set", ${JSON.stringify(name)}, ${JSON.stringify(value)})`);
  const pressed = [],
    spoken = [],
    planned = [],
    asked = [];
  // The picture only changes after a click, as on a real screen.
  const picture = () =>
    nativeImage
      .createFromBitmap(
        Buffer.alloc(640 * 360 * 4, 255 - pressed.length * 80),
        {
          width: 640,
          height: 360,
        },
      )
      .toDataURL();
  let steps, guard, access;
  const item = (name) => ({
    name,
    role: "button",
    left: 400,
    top: 400,
    w: 100,
    h: 40,
    x: 450,
    y: 420,
    target: { window: "w", control: { id: name } },
  });
  const ok = (data) => ({ ok: true, status: 200, json: async () => data });
  const connect = (connection, model) =>
    run(`sky.invoke("connect", ${JSON.stringify({ connection, model })})`);
  try {
    driver.click = () => assert.fail("a click at a position");
    driver.move = () => assert.fail("unexpected pointer movement");
    driver.focus = () => {};
    systemPreferences.isTrustedAccessibilityClient = () => true;
    screen.getCursorScreenPoint = () => ({ x: 100, y: 100 });
    Guard.prototype.map = async function () {
      if (guard !== this) {
        guard = this;
        access = this.access.run;
        this.access.run = async (method, target) => {
          if (method === "press") pressed.push(target.control.id);
          return true;
        };
      }
      return [item("Cancel"), item(pressed.length ? "Drafts" : "Mailboxes")];
    };
    bar.webContents.send = function (channel, event, data) {
      if (channel === "ui" && event === "speak") spoken.push(data);
      if (channel !== "ui" || event !== "media")
        return original.send.apply(this, arguments);
      ipcMain.emit("result", {}, data.id, picture());
    };
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url) === "http://127.0.0.1:8179/pick") {
        asked.push(body);
        const at = body.options.findIndex((o) => o.includes(body.step));
        return ok({ control: at, confidence: at < 0 ? 0 : 0.95 });
      }
      assert.match(String(url), /^http:\/\/127\.0\.0\.1:11434\//);
      if (String(url).endsWith("/api/show"))
        return ok({ capabilities: ["vision"] });
      planned.push(body);
      const content =
        planned.length % 2
          ? { answer: "", steps }
          : { answer: "Your drafts are open now?", steps: [] };
      return ok({
        done: true,
        done_reason: "stop",
        message: { content: JSON.stringify(content) },
      });
    };
    await connect("ollama", "qwen3-vl:2b-instruct");
    // A model that hasn't clicked before starts with the normal questions.
    await set("reviewMode", "never");
    await set("act", { use: "sage" });
    await check('prefs.reviewMode === "matters"');
    await set("speak", { use: "system" });
    steps = ["Mailboxes", "Drafts"].map((target) => ({
      action: "click",
      target,
      effect: "none",
    }));
    await send("show my drafts in the mail app");
    await check('$("sheet").textContent.includes("drafts are open")');
    assert.deepEqual(pressed, ["Mailboxes", "Drafts"]);
    assert.equal(planned.length, 2, "One plan covers both clicks");
    // Both names were on screen, so no model had to look.
    assert.deepEqual(asked, []);
    assert.deepEqual(
      spoken.map((s) => s.text),
      ["Your drafts are open now?"],
    );
    console.log("System 1 carried out a two-click plan from System 2");
    pressed.length = 0;
    steps = [{ action: "click", target: "Unsubscribe", effect: "none" }];
    await send("look for something that is missing");
    // System 1 keeps looking for four seconds before it gives up.
    await wait(4200);
    await check('$("sheet").textContent.includes("drafts are open")');
    assert.deepEqual(pressed, []);
    assert.match(
      JSON.stringify(planned.at(-1).messages),
      /Couldn’t find .*Unsubscribe.*were not run/,
    );
    assert.equal(asked.length, 1, "Sage looked once at the unchanged screen");
    console.log("A missing control went back to System 2 without a click");
  } finally {
    globalThis.fetch = original.fetch;
    Guard.prototype.map = original.map;
    if (guard) guard.access.run = access;
    bar.webContents.send = original.send;
    screen.getCursorScreenPoint = original.cursor;
    systemPreferences.isTrustedAccessibilityClient = original.trusted;
    Object.assign(driver, {
      click: original.click,
      move: original.move,
      focus: original.focus,
    });
    await set("act", { use: "off" });
    await set("speak", { use: "off" });
    await connect(before.provider, before.model);
    await set("reviewMode", before.reviewMode);
  }
};
