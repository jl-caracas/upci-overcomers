import { createReadStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { type NextRequest, NextResponse } from "next/server";
import { canCreateBackup, identity, RequestError, result } from "@/lib/chms";
import { archiveStorage, dumpDatabase } from "@/lib/portal-backup";

export const maxDuration = 300;

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

// Check administrator access before preparing a private database or file download.
export async function POST(request: NextRequest) {
  let directory: string | undefined;
  const kind = request.nextUrl.searchParams.get("kind");
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(270_000)]);
  try {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (origin !== request.nextUrl.origin && (!host || origin !== `${request.nextUrl.protocol}//${host}`))
      throw new RequestError("Open the portal directly to create a backup.", 403);
    if (kind !== "database" && kind !== "files")
      throw new RequestError("Choose a backup type.");
    const user = await identity(undefined, request.nextUrl);
    if (!canCreateBackup(user))
      throw new RequestError("An unlocked Super Administrator account is required to create backups.", 403);

    directory = await mkdtemp(join(tmpdir(), "chms-backup-"));
    const extension = kind === "database" ? "sql" : "tar.gz";
    const file = join(directory, `backup.${extension}`);
    if (kind === "database") await dumpDatabase(file, signal);
    else await archiveStorage(user, file, signal);
    signal.throwIfAborted();

    const { size } = await stat(file);
    if (!size) throw new RequestError("The server produced an empty backup. Try again.", 502);
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = `upci-overcomers-${kind}-${timestamp}.${extension}`;
    result(await user.db.from("audit_logs").insert({
      actor_account_id: user.id,
      action: "backup.create",
      entity: kind,
      details: { filename, bytes: size },
    }));

    const backupDirectory = directory;
    const stream = createReadStream(file, { signal });
    stream.once("close", () => void rm(backupDirectory, { recursive: true, force: true }).catch(() => {}));
    directory = undefined;
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
      headers: {
        ...headers,
        "Content-Type": kind === "database" ? "application/sql" : "application/gzip",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    const failure = signal.aborted
      ? new RequestError("Backup preparation timed out or was interrupted. Try again.", 504)
      : error instanceof RequestError ? error : new RequestError("The backup could not be created. Try again.", 502);
    return NextResponse.json({ error: failure.message }, { status: failure.status, headers });
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
