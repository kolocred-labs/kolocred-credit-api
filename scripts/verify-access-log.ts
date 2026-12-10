import {
  verifyAccessLogChain,
  type VerifiableAccessLogEntry,
} from "../src/access-log/signing.js";

interface AccessLogPage {
  entries: VerifiableAccessLogEntry[];
}

export async function fetchAllAccessLogEntries(
  baseUrl: string,
  member: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VerifiableAccessLogEntry[]> {
  const all: VerifiableAccessLogEntry[] = [];
  let before: string | undefined;

  for (;;) {
    const url = new URL(`/members/${encodeURIComponent(member)}/access-log`, baseUrl);
    if (before !== undefined) {
      url.searchParams.set("before", before);
    }
    const response = await fetchImpl(url, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error(`API returned HTTP ${String(response.status)}`);
    }
    const page = (await response.json()) as AccessLogPage;
    if (page.entries.length === 0) {
      break;
    }
    all.push(...page.entries);
    if (page.entries.length < 100) {
      break;
    }
    const oldest = page.entries[page.entries.length - 1];
    if (!oldest) {
      break;
    }
    before = String(oldest.id);
  }

  return all;
}

async function main(): Promise<void> {
  const [baseUrl, member, token, servicePublicKey] = process.argv.slice(2);
  if (!baseUrl || !member || !token || !servicePublicKey) {
    console.error(
      "Usage: tsx scripts/verify-access-log.ts <api-url> <member-address> <token> <service-public-key>",
    );
    process.exit(2);
  }

  const entries = await fetchAllAccessLogEntries(baseUrl, member, token);
  const result = verifyAccessLogChain(member, entries, servicePublicKey);

  if (result.unsignedCount > 0) {
    console.log(
      `Skipped ${String(result.unsignedCount)} legacy unsigned row(s); signed chain starts at entry #${String(result.chainStartId ?? "none")}.`,
    );
  }

  if (!result.ok) {
    console.error(`FAIL: ${result.error ?? "verification failed"}`);
    process.exit(1);
  }

  console.log(`OK: verified ${String(result.checked)} signed access-log entries.`);
}

const isDirectRun = process.argv[1]?.endsWith("verify-access-log.ts");
if (isDirectRun) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
