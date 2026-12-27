import { closeSync, openSync, unlinkSync } from 'node:fs'
import { backup, DatabaseSync } from 'node:sqlite'

export async function copyTableDatabase(sourcePath: string, destinationPath: string) {
  const source = new DatabaseSync(sourcePath, { readOnly: true })
  let created = false
  try {
    source.prepare('SELECT id FROM rooms LIMIT 1').get()
    closeSync(openSync(destinationPath, 'wx', 0o600))
    created = true
    await backup(source, destinationPath)
    const destination = new DatabaseSync(destinationPath, { readOnly: true })
    try {
      const result = destination.prepare('PRAGMA integrity_check').all()
      if (result.length !== 1 || result[0]?.integrity_check !== 'ok')
        throw new Error('The copied database failed its integrity check')
    } finally {
      destination.close()
    }
  } catch (error) {
    if (created) unlinkSync(destinationPath)
    throw error
  } finally {
    source.close()
  }
}

if (import.meta.main) {
  const [source, destination, ...extra] = process.argv.slice(2)
  if (!source || !destination || extra.length)
    throw new Error('Usage: npm run table:copy -- <source-db> <new-destination-db>')
  await copyTableDatabase(source, destination)
  console.log('Database copied and integrity check passed.')
}
