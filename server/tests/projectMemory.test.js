import test from "node:test";
import assert from "node:assert/strict";
import { availableMemory, rankMemory, retrieveMemory } from "../src/services/projectMemory.js";

const id = n => String(n).padStart(24, "0");
const input = { userId: id(1), projectId: id(2), conversationId: id(3), query: "Orion" };
const chat = { _id: id(4), title: "Design", isArchived: false, userId: id(1), projectId: id(2) };
const message = { _id: id(5), conversationId: chat._id, role: "user", content: "Orion is green",
  status: "complete", createdAt: new Date() };

function matches(row, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (key === "$or") return value.some(item => matches(row, item));
    if (value.$ne !== undefined) return row[key] !== value.$ne;
    if (value.$in) return value.$in.includes(row[key]);
    if (value.$gt) return row[key] > value.$gt;
    if (value.$exists) return row[key] !== undefined;
    return row[key] === value;
  });
}
function model(rows) {
  return {
    findOne(filter) { return { maxTimeMS: () => ({ lean: () => rows.find(row => matches(row,filter)) }) }; },
    find(filter) {
      let selected = rows.filter(row => matches(row, filter));
      return {
        sort() { return this; },
        limit(n) { assert.ok(n <= 160); selected = selected.slice(0,n); return this; },
        maxTimeMS(n) { assert.ok(n > 0 && n <= 900); return this; },
        lean() { return selected; },
      };
    },
    distinct(key, filter) {
      return { maxTimeMS: () => rows.filter(row => matches(row, filter)).map(row => row[key]) };
    },
  };
}

test("live eligibility, ownership, deletion, movement, archive and historical availability", async () => {
  const chats = [{ ...chat }, { ...chat, _id: input.conversationId }];
  const models = { Projects: { ...model([{ _id: input.projectId, userId: input.userId, memoryEnabled: true }]), exists: filter => filter.userId === input.userId },
    Chats: model(chats), Messages: model([message, { ...message, conversationId: input.conversationId, content: "Orion current" }]) };
  const rows = await retrieveMemory(input, models);
  assert.equal(rows.length, 1);
  const refs = [rows[0].source];
  assert.equal(refs[0].title, chat.title);
  assert.equal(refs[0].excerpt, JSON.parse(rows[0].text).content);
  const check = () => availableMemory(input.userId, input.projectId, refs, models);
  assert.deepEqual(await check(), [message._id]);
  for (const patch of [{ userId: id(8) }, { projectId: id(8) }, { isArchived: true }, { excludedFromProjectMemory: true }]) {
    chats[0] = { ...chat, ...patch };
    assert.deepEqual(await retrieveMemory(input, models), []);
    assert.deepEqual(await check(), []);
  }
  chats[0] = chat;
  assert.equal((await retrieveMemory(input, models)).length, 1);
  chats.shift();
  assert.deepEqual(await retrieveMemory(input, models), []);
  assert.deepEqual(await check(), []);
});

test("ambiguous versions and branches, incomplete responses and timeouts fail closed", async () => {
  const Chats = model([chat]);
  for (const patch of [{ version: 2 }, { branchId: "fork" }]) {
    const Messages = model([message, { ...message, ...patch, content: "unrelated" }]);
    assert.deepEqual(await retrieveMemory(input, { Chats, Messages }), []);
  }
  for (const status of ["pending","failed","stopped","partial"]) {
    const Messages = model([{ ...message, role: "assistant", status }]);
    assert.deepEqual(await retrieveMemory(input, { Chats, Messages }), []);
  }
  assert.deepEqual(await retrieveMemory(input, { Chats: { find() { throw { code: 50 }; } } }), []);
});

test("relevance, recency, overlap, conflicting claims and bounded serialized memory", () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ ...message, _id: id(i+10),
    content: "Orion " + i + " " + String.fromCharCode(97+i).repeat(1300), createdAt: new Date(i) }));
  rows.push({ ...message, content: "Orion color red" }, { ...message, content: "Orion color red today" },
    { ...message, role: "assistant", content: "Orion color blue" });
  const result = rankMemory(rows, [chat], ["orion","color"]);
  assert.equal(result.length, 5);
  assert.equal(result[0].source.excerpt, "Orion color red");
  assert.equal(result[1].source.role, "assistant");
  assert.match(result[2].source.excerpt, /Orion 19/);
  assert.ok(result.reduce((n,row) => n + row.text.length, 0) <= 6000);
});
