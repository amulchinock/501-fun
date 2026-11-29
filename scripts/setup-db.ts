import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";

async function main(): Promise<void> {
  const password = randomBytes(24).toString("hex");
  const contents = [
    "# Local development only. Do not commit this file.",
    `POSTGRES_PASSWORD=${password}`,
    `DATABASE_URL=postgresql://app:${password}@localhost:5432/app`,
    "",
  ].join("\n");

  try {
    await writeFile(resolve(process.cwd(), ".env"), contents, {
      flag: "wx",
      mode: 0o600,
    });
    console.log("Created .env with generated local database credentials.");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") {
      console.error(
        ".env already exists; left it unchanged. Ensure POSTGRES_PASSWORD and DATABASE_URL are configured.",
      );
      process.exitCode = 1;
    } else {
      throw error;
    }
  }
}

main().catch(() => {
  console.error("Unable to create .env. Check directory permissions and try again.");
  process.exitCode = 1;
});
