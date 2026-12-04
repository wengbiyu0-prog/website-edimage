import test from "node:test";
import assert from "node:assert/strict";
import { createEnvelope, createNarrativeEngine, validateScene } from "../narrative-engine.mjs";

const text = "母亲把手机推过来。屏幕亮了一下，我没去碰。她将它翻过来，又问起昨晚没有说完的话。";
const bible = { perspective: "第一人称", form: "现场", conflict: "是否听取父亲的留言" };
const facts = { events: ["母亲递来手机"], unresolved: ["留言尚未打开"] };
const raw = () => ({ text, bible, facts, choices: [{ label: "当着母亲的面播放", effect: "两个人都听见留言" }, { label: "将手机原样推回去", effect: "母亲尚不知道留言的内容" }], customAllowed: true });

test("encrypted progress rejects tampering and wrong keys", () => {
  const codec = createEnvelope("test-key");
  const token = codec.seal({ expires: Date.now() + 1000, secret: "private" });
  assert.equal(codec.open(token).secret, "private");
  assert.throws(() => createEnvelope("different").open(token));
  assert.throws(() => codec.open(token.slice(0, -5)));
});
test("ordinary scenes never expose model-supplied choices", () => {
  const scene = validateScene(raw());
  assert.equal(scene.status, "reading"); assert.deepEqual(scene.choices, []);
});
test("duplicates and identical effects fail rather than become template choices", () => {
  const value = raw(); value.choices[1] = value.choices[0];
  assert.throws(() => validateScene(value, { decisionDue: true }), /重复/);
  const second = raw(); second.choices[1].effect = second.choices[0].effect;
  assert.throws(() => validateScene(second, { decisionDue: true }), /重复/);
});
function setup(generate = async () => raw()) {
  const calls = []; let completions = 0;
  const engine = createNarrativeEngine({ secret: "secret", generate: async (...args) => { calls.push(args); return generate(...args); }, knowledge: async () => "", authorize: async () => {}, complete: async () => ({ totalStoryCompletions: ++completions }) });
  const grant = engine.grant({ mode: "developer" });
  return { engine, grant, calls };
}
test("decisions only occur at planned stops; custom actions pass into the next scene", async () => {
  const { engine, grant, calls } = setup();
  const one = await engine.run({ action: "start", grant, idea: "母亲的手机亮了", mode: "dream" });
  assert.equal(one.scene.status, "reading");
  const two = await engine.run({ action: "advance", token: one.token });
  assert.equal(two.scene.status, "decision"); assert.equal(two.scene.choices.length, 2);
  const three = await engine.run({ action: "advance", token: two.token, input: "结束通话，把手机还给妈妈" });
  assert.equal(three.scene.status, "reading");
  assert.match(calls.at(-1)[1], /结束通话，把手机还给妈妈/);
  const back = await engine.run({ action: "undo", token: three.token });
  assert.deepEqual(back.scenes, two.scenes); assert.deepEqual(back.path, two.path); assert.equal(back.undoRemaining, 1);
});
test("invalid choices and empty decisions do not advance", async () => {
  const { engine, grant } = setup();
  const one = await engine.run({ action: "start", grant, idea: "母亲的手机亮了", mode: "echo" });
  const two = await engine.run({ action: "advance", token: one.token });
  await assert.rejects(engine.run({ action: "advance", token: two.token, choiceId: "invented" }));
  await assert.rejects(engine.run({ action: "advance", token: two.token }));
  await assert.rejects(engine.run({ action: "finalize", token: two.token }));
  const ending = await engine.run({ action: "advance", token: two.token, end: true });
  assert.equal(ending.scene.status, "ending");
});
test("duplicate requests share one generation; provider failure never invents prose", async () => {
  let generated = 0;
  const { engine, grant } = setup(async () => { generated++; await new Promise((r) => setTimeout(r, 5)); return raw(); });
  const body = { action: "start", grant, idea: "母亲的手机亮了", mode: "dream" };
  const [a, b] = await Promise.all([engine.run(body), engine.run(body)]);
  assert.equal(a.token, b.token); assert.equal(generated, 1);
  const broken = setup(async () => { throw new Error("provider unavailable"); });
  await assert.rejects(broken.engine.run({ ...body, grant: broken.grant }), /unavailable/);
});
test("final prose is separately generated and completion retries are idempotent", async () => {
  const { engine, grant } = setup(async (stage) => stage === "finalize" ? { title: "门框", body: text.repeat(5) } : raw());
  const one = await engine.run({ action: "start", grant, idea: "母亲的手机亮了", mode: "dream" });
  const end = await engine.run({ action: "advance", token: one.token, end: true });
  assert.equal(end.scene.status, "ending");
  const body = { action: "finalize", token: end.token };
  const final = await engine.run(body);
  assert.equal(final.final.title, "门框"); assert.equal(final.totalStoryCompletions, 1);
  assert.equal((await engine.run(body)).totalStoryCompletions, 1);
});
