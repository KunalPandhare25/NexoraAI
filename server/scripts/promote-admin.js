import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { connectDB, disconnectDB } from "../src/config/db.js";
import AdminAction from "../src/models/AdminAction.js";
import { runMongoTransaction } from "../src/services/conversation.service.js";
import User from "../src/models/User.js";

async function promote() {
  if (!stdin.isTTY || !stdout.isTTY || process.argv.length !== 2)
    throw Error("Interactive use only");
  const terminal = createInterface({ input: stdin, output: stdout });
  try {
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    if (!email || email.length > 254 || !/^[^\s@\p{C}]+@[^\s@\p{C}]+$/u.test(email)) return false;
    await connectDB();
    const filter = { email, isActive: true, role: "user" };
    const account = await User.exists(filter);
    if (!account) return false;
    filter._id = account._id;
    const answer = await terminal.question("Type PROMOTE " + email + " to grant admin access: ");
    if (answer !== "PROMOTE " + email) return false;
    return await runMongoTransaction(async session => {
      const result = await User.updateOne(filter, { $set: { role: "admin" } }, { runValidators: true, session });
      if (result.modifiedCount !== 1) return false;
      await AdminAction.create([{ target: account._id, action: "promote" }], { session });
      return true;
    });
  } finally {
    terminal.close();
    await disconnectDB();
  }
}

if (await promote().catch(() => false)) console.log("Administrator access granted.");
else {
  console.error("Promotion not confirmed. Check account, connection and interactive confirmation.");
  process.exitCode = 1;
}
