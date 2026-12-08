import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { createGzip } from "node:zlib";
import { pack } from "tar-stream";
import { type Identity, RequestError, result } from "./chms";
import { receiptBucket } from "./portal-data";

const exec = promisify(execFile);
const storageBuckets = [receiptBucket, "chms-envelope-drafts", "chms-member-photos"];

// Export the database structure and records into a file that can be restored later.
export async function dumpDatabase(file: string, signal: AbortSignal) {
  const url = process.env.CHMS_BACKUP_DATABASE_URL;
  if (!url) throw new RequestError("Database backups are not configured.", 503);

  let connection: URL;
  try {
    connection = new URL(url);
    if (!["postgres:", "postgresql:"].includes(connection.protocol) ||
        !connection.hostname || !connection.username || !connection.password || connection.pathname.length < 2) {
      throw new Error();
    }
  } catch {
    throw new RequestError("The backup database connection must be configured with a PostgreSQL connection URL.", 503);
  }

  try {
    await exec(process.env.CHMS_PG_DUMP_PATH || "pg_dump", [
      "--format=plain", "--no-owner", "--no-password", "--lock-wait-timeout=10s",
      "--schema=public", "--schema=app_private", "--schema=auth", "--schema=storage",
      "--file", file,
    ], {
      signal,
      env: {
        NODE_ENV: process.env.NODE_ENV,
        PATH: process.env.PATH,
        LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH,
        DYLD_LIBRARY_PATH: process.env.DYLD_LIBRARY_PATH,
        PGHOST: connection.hostname.replace(/^\[|\]$/g, ""),
        PGPORT: connection.port || "5432",
        PGUSER: decodeURIComponent(connection.username),
        PGPASSWORD: decodeURIComponent(connection.password),
        PGDATABASE: decodeURIComponent(connection.pathname.slice(1)),
        PGSSLMODE: "verify-full",
        PGSSLROOTCERT: process.env.CHMS_BACKUP_CA_FILE || "system",
        PGCONNECT_TIMEOUT: "10",
      },
    });
  } catch (error) {
    if (signal.aborted) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw new RequestError("The PostgreSQL backup tool is unavailable on this server.", 503);
    throw new RequestError("The database backup failed. Check the backup connection, TLS certificate, and pg_dump version.", 502);
  }
}

// Collect uploaded files in a separate archive so their original storage paths are preserved.
export async function archiveStorage(user: Identity, file: string, signal: AbortSignal) {
  const archive = pack();
  const output = pipeline(archive, createGzip(), createWriteStream(file, { mode: 0o600 }), { signal });
  // The disk write can fail while the next Storage request is pending.
  void output.catch(() => {});
  try {
    for (const name of storageBuckets) {
      const bucket = user.db.storage.from(name);
      let cursor: string | undefined;
      do {
        signal.throwIfAborted();
        const page = result(await bucket.listV2({ limit: 100, cursor, with_delimiter: false }, { signal }));
        if (!page || (page.hasNext && (!page.nextCursor || page.nextCursor === cursor)))
          throw new RequestError("Supabase Storage returned an incomplete file list.", 502);

        for (const object of page.objects) {
          const key = object.key ?? object.name;
          if (key.includes("\\") || /[\u0000-\u001f\u007f]/.test(key) ||
              key.split("/").some((segment) => !segment || segment === "." || segment === "..")) {
            throw new RequestError("A Storage file has a name that cannot be safely archived.", 502);
          }
          const download = result(await bucket.download(key, {}, { signal }));
          if (!download) throw new RequestError("A Storage file could not be downloaded.", 502);
          const bytes = Buffer.from(await download.arrayBuffer());
          await new Promise<void>((resolve, reject) => {
            archive.entry({ name: `${name}/${key}`, size: bytes.length, mode: 0o600 }, bytes,
              (error) => error ? reject(error) : resolve());
          });
        }
        cursor = page.hasNext ? page.nextCursor : undefined;
      } while (cursor);
    }
    archive.finalize();
    await output;
  } catch (error) {
    archive.destroy();
    await output.catch(() => {});
    throw error;
  }
}
