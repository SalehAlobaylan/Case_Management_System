import { inArray } from "drizzle-orm";
import { db } from "../db/connection";
import { regulationVersions } from "../db/schema";
import { isLoadingPlaceholder } from "../utils/content-validation";
import { logger } from "../utils/logger";

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = !args.includes("--execute");

  logger.info("Starting cleanup of invalid regulation versions...");
  if (isDryRun) {
    logger.info("Running in DRY RUN mode. Use --execute to actually delete.");
  } else {
    logger.info("Running in EXECUTE mode. Invalid versions WILL BE DELETED.");
  }

  // Fetch all regulation versions
  const allVersions = await db.query.regulationVersions.findMany({
    columns: {
      id: true,
      regulationId: true,
      versionNumber: true,
      content: true,
    },
  });

  logger.info(`Scanned ${allVersions.length} total regulation versions.`);

  const invalidVersions = allVersions.filter((v) =>
    isLoadingPlaceholder(v.content || "")
  );

  logger.info(`Found ${invalidVersions.length} invalid regulation versions.`);

  if (invalidVersions.length === 0) {
    logger.info("No invalid versions found. Exiting.");
    process.exit(0);
  }

  // Log previews of what will be deleted
  for (const v of invalidVersions) {
    const preview = v.content
      ? v.content.substring(0, 100).replace(/\n/g, " ") + "..."
      : "<empty>";
    logger.info(
      `Invalid version: Regulation ${v.regulationId}, Version ${v.versionNumber} | Preview: ${preview}`
    );
  }

  if (isDryRun) {
    logger.info(`DRY RUN complete. ${invalidVersions.length} versions would be deleted.`);
    process.exit(0);
  }

  // Actually delete
  const invalidIds = invalidVersions.map((v) => v.id);

  // Chunk deletion if there are many to avoid too many variables in prepared statement
  const chunkSize = 1000;
  for (let i = 0; i < invalidIds.length; i += chunkSize) {
    const chunk = invalidIds.slice(i, i + chunkSize);
    await db
      .delete(regulationVersions)
      .where(inArray(regulationVersions.id, chunk));
  }

  logger.info(`Successfully deleted ${invalidVersions.length} invalid regulation versions.`);
  process.exit(0);
}

main().catch((error) => {
  logger.error({ err: error }, "Failed to run cleanup script");
  process.exit(1);
});
