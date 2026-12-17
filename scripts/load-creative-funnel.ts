/**
 * npx tsx --env-file=<env file> scripts/load-creative-funnel.ts --dir <folder> --client <slug> --by <email> --host <database host> [--apply]
 * Validate one client's finished reports and preview the changes. Only --apply writes a load.
 */
import { parseArgs } from 'node:util'
import { checkArgs, checkHost, describeLoad, failLine, readBundle, Refused, verifyLoad } from '@/lib/creative-funnel/load'

function argumentsForLoad() {
  try {
    return parseArgs({
      options: {
        dir: { type: 'string' },
        client: { type: 'string' },
        by: { type: 'string' },
        host: { type: 'string' },
        apply: { type: 'boolean' },
      },
    }).values
  } catch {
    throw new Refused('Use --dir, --client, --by and --host, with optional --apply.')
  }
}

async function main() {
  const args = argumentsForLoad()
  const { dir, client, by } = checkArgs(args)
  const host = checkHost(process.env.DATABASE_URL, args.host)
  const pages = readBundle(dir, client, by)

  // Importing the store initializes the database client. Validate the entire bundle first.
  const { currentLoad, getPage, listReports, saveLoad } = await import('@/lib/creative-funnel/store')
  const { lines, same } = describeLoad(pages, await currentLoad(client))
  console.log(`Host: ${host}, client: ${client}`)
  for (const line of lines) console.log(line)
  if (same) {
    console.log('Already loaded. Nothing to do.')
    return
  }
  if (!args.apply) {
    console.log('DRY RUN: nothing written. Add --apply to write.')
    return
  }

  await saveLoad(pages)
  const failed = await verifyLoad(pages, await listReports(), getPage)
  if (failed) {
    console.error(`SAVED, BUT NOT VERIFIED: ${failed} did not read back the same. The new load is live.`)
    process.exitCode = 1
    return
  }
  console.log(`WRITTEN: ${pages.length} pages, read back and checked.`)
}

main().catch((e: unknown) => {
  console.error(failLine(e))
  process.exitCode = 1
})
