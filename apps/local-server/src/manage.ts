import 'dotenv/config'
import { z } from 'zod'
import { config, developmentStorage } from './config'
import { seed } from './seed'
const command = z.enum(['migrate', 'seed']).parse(process.argv[2])
const companyId = z.uuid().optional().parse(process.argv[3])
const storage = developmentStorage(config.parse(process.env))
if (!storage) throw new Error('Explicit local development server required')
try {
  if (command === 'seed') seed(storage.db, companyId)
} finally {
  storage.close()
}
