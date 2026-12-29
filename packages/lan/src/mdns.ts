import mdns from 'multicast-dns'
import { randomBytes } from 'node:crypto'
import { lanPort, reachable, interfaces } from './index'
const name = '_sigma-erp._tcp.local'
export function advertise(address: string) {
  const instance = randomBytes(8).toString('hex')
  const host = instance + '.local',
    target = instance + '.' + name
  const dns = mdns({ interface: address, bind: '0.0.0.0', loopback: true, ttl: 255 })
  dns.on('error', () => {})
  function announce(ttl = 60) {
    dns.respond({
      answers: [
        { type: 'PTR', name, data: target, ttl },
        {
          type: 'SRV',
          name: target,
          data: { port: lanPort, target: host, priority: 0, weight: 0 },
          ttl,
        },
        { type: 'TXT', name: target, data: [Buffer.from('v=1')], ttl },
        { type: 'A', name: host, data: address, ttl },
      ],
    })
  }
  let last = 0
  dns.on('query', (q) => {
    if (
      Date.now() - last > 500 &&
      q.questions?.some((item) => item.name === name || item.name === target || item.name === host)
    ) {
      last = Date.now()
      announce()
    }
  })
  dns.on('ready', () => announce())
  const timer = setInterval(() => announce(), 30000)
  return () => {
    clearInterval(timer)
    dns.destroy()
  }
}
export async function discover(
  allowed = reachable,
  delay = 1300,
  adapters = interfaces().map((i) => i.address),
) {
  const results = await Promise.all(adapters.map((address) => browse(address, allowed, delay)))
  return [...new Set(results.flat())].slice(0, 16)
}
function browse(address: string, allowed: (ip: string) => boolean, delay: number) {
  return new Promise<string[]>((resolve) => {
    const found = new Set<string>()
    const dns = mdns({ interface: address, bind: '0.0.0.0', loopback: true, ttl: 255 })
    dns.on('error', () => {})
    dns.on('response', (response, source) => {
      if (!source || source.port !== 5353 || found.size >= 16) return
      const answers = [...(response.answers ?? []), ...(response.additionals ?? [])]
      for (const ptr of answers) {
        if (ptr.type !== 'PTR' || ptr.name !== name || !ptr.ttl) continue
        for (const srv of answers) {
          if (srv.type !== 'SRV' || srv.name !== ptr.data || srv.data.port !== lanPort) continue
          if (
            answers.some(
              (a) => a.type === 'A' && a.name === srv.data.target && a.data === source.address,
            ) &&
            allowed(source.address)
          )
            found.add(source.address)
        }
      }
    })
    const query = () => dns.query(name, 'PTR')
    dns.on('ready', query)
    const retry = setTimeout(query, 600)
    setTimeout(() => {
      clearTimeout(retry)
      dns.destroy()
      resolve([...found])
    }, delay)
  })
}
