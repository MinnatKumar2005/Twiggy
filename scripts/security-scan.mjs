import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { parse } from "dotenv";
const startedAt = new Date().toISOString();
const privateValues = [];
for (const path of [
  ".env",
  "apps/web/.env.local",
  "apps/server/.env",
  "packages/database/.env",
  "artifacts/submission.env",
]) {
  if (!existsSync(path)) continue;
  for (const [key, value] of Object.entries(parse(readFileSync(path))))
    if (
      /API_KEY|SECRET|PASSWORD|DATABASE_URL/.test(key) &&
      value.length >= 12 &&
      !/REPLACE_|CHANGE_ME|ci-test-only/.test(value)
    )
      privateValues.push(value);
}
const objects = execFileSync("git", ["rev-list", "--objects", "--all"], {
  encoding: "utf8",
})
  .trim()
  .split("\n")
  .map((line) => line.split(" ")[0]);
const tracked = execFileSync(
  "git",
  ["ls-files", "-c", "-o", "--exclude-standard", "-z"],
  { encoding: "utf8" },
)
  .split("\0")
  .filter(Boolean);
const violations = [];
let blobs = 0;
function check(buffer, label) {
  const text = buffer.toString("utf8");
  if (privateValues.some((value) => text.includes(value)))
    violations.push({ file: label, reason: "configured credential value" });
  if (
    /AIza[A-Za-z0-9_-]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----/.test(
      text,
    )
  )
    violations.push({ file: label, reason: "credential-shaped material" });
}
const batch = execFileSync("git", ["cat-file", "--batch"], {
  input: objects.join("\n") + "\n",
  maxBuffer: 128 * 1024 * 1024,
});
let offset = 0;
while (offset < batch.length) {
  const end = batch.indexOf(10, offset);
  if (end < 0) break;
  const [sha, type, sizeText] = batch
    .subarray(offset, end)
    .toString()
    .split(" ");
  const size = Number(sizeText);
  if (!Number.isFinite(size)) throw new Error("Invalid Git object stream");
  const body = batch.subarray(end + 1, end + 1 + size);
  if (type === "blob") {
    blobs++;
    check(body, sha);
  }
  offset = end + size + 2;
}
for (const path of tracked) {
  if (/(^|\/)\.env(?:$|\.(?!example$))/.test(path))
    violations.push({ file: path, reason: "private environment file tracked" });
  if (existsSync(path)) check(readFileSync(path), path);
}
const report = {
  startedAt,
  finishedAt: new Date().toISOString(),
  trackedFiles: tracked.length,
  historyBlobs: blobs,
  configuredCredentialsChecked: privateValues.length,
  violations,
  status: violations.length ? "FAIL" : "PASS",
  limitations:
    "Pattern and configured-value scan, not proof against every possible secret. Test fixture passwords and placeholders are intentionally permitted.",
};
mkdirSync("artifacts", { recursive: true });
writeFileSync("artifacts/secret-scan.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (violations.length) process.exitCode = 1;
