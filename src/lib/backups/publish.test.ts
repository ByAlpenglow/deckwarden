// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Exercise the actual shell pipeline with real gzip. No database, cloud
// credentials or network access: only stubbed psql, pg_dump and aws.
function backup(fail = "") {
  const dir = mkdtempSync(join(tmpdir(), "deckwarden-test-"));
  const script = join(process.cwd(), "scripts/backup-user-tables.sh");
  const stub = (name: string, body: string) =>
    writeFileSync(join(dir, name), "#!/bin/bash\nset -eu\n" + body, { mode: 0o700 });
  try {
    stub(
      "pg_dump",
      `
      [[ "$1" = postgres://test.local/db ]] || exit 1
      [[ "$*" = *--strict-names* && "$*" = *--table=public.users* && "$*" = *--table=public.deck_baselines* ]] || exit 1
      echo "test dump"
      [[ "$FAIL" != dump ]] || exit 1
    `,
    );
    stub(
      "psql",
      `
      [[ "$1" = postgres://test.local/db && "$*" = *ON_ERROR_STOP=1* ]] || exit 1
      if [[ "$*" = *"FROM accounts"* ]]; then
        [[ "$*" = *"SELECT issuer, account_id, provider_id, user_id FROM accounts"* ]] || exit 1
        [[ "$FAIL" != accounts ]] || exit 1
        echo "issuer,account_id,provider_id,user_id"
      else
        [[ "$*" = *"FROM card_identities"* ]] || exit 1
        echo "id,game_id,external_key"
      fi
    `,
    );
    stub(
      "aws",
      `
      [[ "$AWS_DEFAULT_REGION" = auto && "$AWS_REGION" = auto ]] || exit 1
      [[ "$AWS_RETRY_MODE" = standard && "$AWS_MAX_ATTEMPTS" = 5 ]] || exit 1
      if [[ "$1 $2" = "s3 cp" ]]; then
        gzip -t "$3"
        name=$(basename "$3")
        [[ "$4" = "s3://private/pg/$name" ]] || exit 1
        echo "upload $name" >> events
        if [[ "$name" = *"$FAIL"* && -n "$FAIL" ]]; then exit 1; fi
        wc -c < "$3" | tr -d '[:space:]' > size
      else
        [[ "$1 $2" = "s3api head-object" && "$*" = *"ContentLength"* ]] || exit 1
        echo "verify" >> events
        if [[ "$FAIL" = mismatch ]]; then echo 0; else cat size; fi
      fi
    `,
    );
    writeFileSync(join(dir, "events"), "");
    const result = spawnSync("bash", [script], {
      cwd: dir,
      encoding: "utf8",
      env: {
        NODE_ENV: "test",
        PATH: dir + ":/usr/bin:/bin",
        TMPDIR: dir,
        DATABASE_URL: "postgres://test-pooler.local/db",
        R2_ACCESS_KEY_ID: "test",
        R2_SECRET_ACCESS_KEY: "test",
        R2_BUCKET: "private",
        R2_ENDPOINT: fail === "config" ? "" : "https://storage.invalid",
        AWS_REGION: "us-west-2",
        AWS_DEFAULT_REGION: "us-west-2",
        FAIL: fail,
      },
    });
    expect(result.error).toBeUndefined();
    expect(readdirSync(dir).filter((name) => name.startsWith("deckwarden-"))).toEqual([]);
    return {
      status: result.status,
      stderr: result.stderr,
      events: readFileSync(join(dir, "events"), "utf8")
        .replace(/\d{8}-\d{4}/g, "STAMP")
        .trim()
        .split("\n"),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("nightly backup publication", () => {
  it("verifies both CSV uploads before publishing the matching dump", () => {
    const result = backup();
    expect(result.status, result.stderr).toBe(0);
    expect(result.events).toEqual([
      "upload deckwarden-identity-map-STAMP.csv.gz",
      "verify",
      "upload deckwarden-account-links-STAMP.csv.gz",
      "verify",
      "upload deckwarden-user-tables-STAMP.sql.gz",
      "verify",
    ]);
  });
  it.each(["config", "dump", "accounts", "identity-map", "account-links", "mismatch"])(
    "fails without publishing an incomplete set on %s failure",
    (fail) => {
      const result = backup(fail);
      expect(result.status).toBeGreaterThan(0);
      expect(result.events.join(" ")).not.toContain("user-tables");
    },
  );
  it("reports failure when the final upload fails", () => {
    expect(backup("user-tables").status).toBeGreaterThan(0);
  });
});
