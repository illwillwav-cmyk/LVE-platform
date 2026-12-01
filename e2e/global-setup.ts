import { execSync } from 'node:child_process'

// Wipes the local database and restores the seed data and office login, so a run never depends on a previous one.
export default function globalSetup() {
  execSync('npm run db:dev', { stdio: 'inherit' })
}
