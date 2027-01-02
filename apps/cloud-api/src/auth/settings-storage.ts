import { encode64, decode64 } from '@saree/api-contracts/devices'
import type { Bindings } from '../resources'
import { fileKey } from '../recovery-data'
type Field = 'logo' | 'pan'
const aad = (id: string, field: Field) =>
  new TextEncoder().encode('settings/v1/' + id + '/' + field)
export async function sealDetail(env: Bindings, id: string, field: Field, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(id, field) },
    await fileKey(env.COMPANY_FILE_KEY),
    new TextEncoder().encode(text),
  )
  return 'v1:' + encode64(iv) + encode64(new Uint8Array(ciphertext))
}
export async function openDetail(env: Bindings, id: string, field: Field, value: string) {
  if (!value.startsWith('v1:')) throw Error('Unsupported protected detail')
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: new Uint8Array(decode64(value.slice(3, 19))),
        additionalData: aad(id, field),
      },
      await fileKey(env.COMPANY_FILE_KEY),
      new Uint8Array(decode64(value.slice(19))),
    ),
  )
}
