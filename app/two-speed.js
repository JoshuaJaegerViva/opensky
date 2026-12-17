// Two speeds. System 2 plans: it names what to click. System 1 looks at a new
// screen right before each click and finds it. The guard stays in charge of
// approval, takeover and never clicking twice.
const { setTimeout: wait } = require("node:timers/promises");
const { tool } = require("./commands");

// The same tool with one more field, so every connection can use it.
const plan = structuredClone(tool);
plan.description +=
  " For every click also set target to the exact visible name of the control, such as “Drafts”. Add a few words only when two controls share that name. A fast model finds it on the current screen right before the click, so you can plan several clicks ahead, including on screens you haven't seen yet. Only give x and y for the first click, and only if you can see it now.";
plan.parameters.properties.steps.items.properties.target = {
  type: "string",
  maxLength: 160,
  description:
    "For clicks: the visible name of the control, for example “Drafts”.",
};

const handBack = (target) =>
  `Couldn’t find ${JSON.stringify(target)} on the current screen. It and the steps after it were not run. Look at the next image and plan again from there.`;

// Compare names the way a person reads them.
const plain = (text) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[“”"'‘’«»]/g, "")
    .replace(/\s+/g, " ")
    .trim();
// “Send button” and “Send” mean the same control.
const kinds =
  / (?:button|link|tab|checkbox|check box|radio button|menu item|switch|toggle)$/;
// The one control that carries exactly the name System 2 gave. Two controls
// with that name, or none, need a model to tell them apart.
function sameName(target, items) {
  const wanted = plain(target);
  const bare = wanted.replace(kinds, "");
  const found = items.filter(
    (item) =>
      typeof item.name === "string" &&
      [wanted, bare].includes(plain(item.name)),
  );
  return found.length === 1 ? found[0] : null;
}
// What the controls on the screen are now. A model only needs to look again
// when this or the picture changes.
const layout = (items) =>
  JSON.stringify(items.map(({ role, name, x, y }) => [role, name, x, y]));

class TwoSpeed {
  constructor({
    finder,
    guard,
    look,
    patience = 4000,
    pause = 40,
    now = () => performance.now(),
    delay = wait,
  }) {
    Object.assign(this, { finder, guard, look, patience, pause, now, delay });
  }
  // Called right before each step. Looking again is safe, because nothing has
  // been clicked yet. Returns the step to run, or why the plan has to stop.
  async resolve(step, check, first) {
    if (!step.action.includes("click") || step.target === undefined)
      return step;
    const { target, ...rest } = step;
    if (typeof target !== "string" || !target.trim() || target.length > 160)
      throw Error("Invalid target");
    const { guard } = this;
    const { signal } = guard;
    const seen = first && rest.x != null && rest.y != null;
    const until = this.now() + this.patience;
    let judged;
    do {
      await check();
      // Reading the controls takes milliseconds and needs no model.
      const items = await guard.map();
      signal.throwIfAborted();
      let item = sameName(target, items);
      if (!item) {
        const frame = await this.look();
        signal.throwIfAborted();
        if (!frame) throw Error("No current screen. Paused.");
        // Don't ask again about a screen it has already judged.
        const now = layout(items) + frame;
        if (now !== judged) {
          judged = now;
          item = await this.finder.pick({
            step: target,
            frame,
            items: items.slice(0, 64),
            signal,
          });
          // System 2 can see this screen and things with no name, such as a
          // text field or a canvas. Its own position is only good for that.
          if (!item && seen) {
            await check();
            return rest;
          }
        }
      }
      await check();
      if (item && (await guard.access.run("matches", item.target))) {
        signal.throwIfAborted();
        await guard.select(item);
        return { ...rest, x: item.x, y: item.y };
      }
      signal.throwIfAborted();
      await this.delay(this.pause, undefined, { signal });
    } while (this.now() < until);
    return { handBack: handBack(target) };
  }
}
module.exports = { TwoSpeed, plan, sameName };
