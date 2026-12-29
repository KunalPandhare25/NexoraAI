import assert from "node:assert/strict";
import test from "node:test";
import { aggregate } from "mingo";
import { Types } from "mongoose";
import { analytics, reportingWindow, comparison } from "../src/services/adminAnalytics.js";

const now = new Date("2026-03-10T12:00:00Z");
const range = { range: "custom", start: "2026-03-09", end: "2026-03-10" };
test("one account scan retains lifetime status and excludes the partial-day gap", async () => {
  const models = fixtures({ users: ["08T13", "09T01", "10T13"].map(time => ({
    createdAt: new Date("2026-03-" + time + ":00Z"), isActive: true,
  })) });
  const aggregateUsers = models.users.aggregate;
  let calls = 0;
  models.users.aggregate = pipeline => { calls++; return aggregateUsers(pipeline); };
  const data = await analytics(models, range, now);
  assert.equal(calls, 1);
  assert.equal(data.lifetime.enabled, 3);
  assert.equal(data.current.users, 1);
  assert.equal(data.previous.users, 0);
});
function fixtures(records = {}) {
  const keys = ["users", "messages", "conversations", "projects", "projectFiles", "savedMessages", "sharedConversations"];
  return Object.fromEntries(keys.map(key => {
    const items = records[key] || [];
    return [key, {
      countDocuments: () => ({ hint: () => ({ maxTimeMS: () => items.length }) }),
      aggregate: pipeline => ({ option: ({ maxTimeMS }) => {
        assert.equal(maxTimeMS, 8000);
        return aggregate(items, pipeline, { collectionResolver: name => records[name] || [] });
      } }),
    }];
  }));
}

test("validated UTC windows, equal partial cutoffs and finite comparisons", () => {
  for (const value of ["7", "30", "90"]) assert.equal(reportingWindow({ range: value }, now).days, +value);
  assert.equal(reportingWindow(range, now).previous.endExclusive, "2026-03-08T12:00:00.000Z");
  for (const input of [{ range: "all" }, { range: ["7"] }, { start: "" }, { ...range, extra: "x" },
    { ...range, start: "2026-02-30" }, { ...range, start: "2025-01-01" }, { ...range, end: "2026-03-11" },
    { ...range, end: "2026-03-01" }]) assert.throws(() => reportingWindow(input, now), { statusCode: 400 });
  assert.equal(comparison(0, 0), null);
  assert.equal(comparison(2, 0), null);
  assert.equal(comparison(3, 2), 50);
  assert.equal(comparison(1, 2), -50);
});

test("empty records yield zero-filled daily rows", async () => {
  const result = await analytics(fixtures(), {}, now);
  assert.equal(result.daily.length, 30);
  assert.equal(result.current.activeUsers, 0);
  assert.equal(result.lifetime.users, 0);
  assert.equal(result.changes.projects, null);
});

test("period totals, retained lifetime counts and unique daily senders across chats", async () => {
  // Mingo groups plain JS values, so use serialized BSON IDs in these fixtures.
  const owner = String(new Types.ObjectId());
  const second = String(new Types.ObjectId());
  const date = day => new Date("2026-03-" + day + "Z");
  const record = day => ({ createdAt: date(day), content: "PRIVATE" });
  const msg = (day, id, status) => ({ ...record(day), conversationId: id,
    role: status ? "assistant" : "user", status: status || "complete" });
  const records = {
    users: [{ ...record("09"), isActive: true }, { ...record("01"), isActive: false }],
    conversations: [owner, owner, second].map((userId, _id) => ({ ...record("09"), userId, _id })),
    messages: [msg("09", 0), msg("09", 1), msg("10", 1), msg("10", 2), msg("09", 0, "failed"),
      msg("09", 0, "complete"), msg("07", 1), msg("08T13:00:00", 2), msg("10T13:00:00", 0)],
    projects: [record("09"), record("08")], sharedConversations: [record("10")],
    savedMessages: [record("09")], projectFiles: [record("09")],
  };
  const data = await analytics(fixtures(records), range, now);
  assert.deepEqual(data.current, { users: 1, conversations: 3, userMessages: 4, aiResponses: 1,
    projects: 1, activeUsers: 2, sharedConversations: 1, projectFiles: 1, savedMessages: 1 });
  assert.deepEqual(data.daily.map(r => r.activeUsers), [1, 2]);
  assert.equal(data.lifetime.users, 2);
  assert.equal(data.lifetime.disabled, 1);
  assert.equal(data.lifetime.enabled, 1);
  assert.equal(data.lifetime.messages, 9);
  assert.equal(data.previous.userMessages, 1);
  assert.equal(data.changes.userMessages, 300);
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE|conversationId|userId/);
  records.conversations[2].guestImportId = "import";
  const uncertain = await analytics(fixtures(records), range, now);
  assert.equal(uncertain.current.activeUsers, null);
  assert.equal(uncertain.daily[1].activeUsers, null);
  assert.equal(uncertain.changes.activeUsers, null);
});
