import 'dotenv/config'
import { z } from 'zod'
import { openStorage } from './storage'
import { seed } from './seed'
const command = z.enum(['migrate', 'seed']).parse(process.argv[2])
const companyId = z.uuid().optional().parse(process.argv[3])
const storage = openStorage(process.env.DATA_DIR ?? '.data')
try {
  if (command === 'seed') seed(storage.db, companyId)
} finally {
  storage.close()
}
