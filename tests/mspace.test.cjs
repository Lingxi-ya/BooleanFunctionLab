const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { createCounter, parseReport } = require('../app/electron/mspace.cjs')
const engine = () => createCounter(path.resolve(__dirname, '../mspace/build/mspace.exe'))
const sample = name => path.resolve(__dirname, '../examples/mspace', name)
const counts = r => {
  assert.ok(r.ok, r.error)
  return r.rows.map(row => row.count)
}

test('v3.3 f14 examples match the seven reference counts', async () => {
  for (const name of ['f14.txt', 'f14_hex.txt', 'f14_spaced.txt']) {
    const r = await engine().run({ input: sample(name), radix: 'auto', legacyHex: true, threads: 2 })
    assert.deepEqual(counts(r), ['16383', '2667', '11811', '11811', '2667', '127', '1'])
    assert.equal(r.n, 14)
  }
})

test('both hex orders and an individual dimension', async () => {
  const c = engine()
  const r = await c.run({ input: sample('f14.txt'), radix: 'bin', lo: 7, hi: 7 })
  assert.deepEqual(r.rows, [{ m: 7, count: '1' }])
  const a = await c.run({ text: '01001011', radix: 'bin' })
  const b = await c.run({ text: '0x4B', radix: 'hex' })
  const d = await c.run({ text: '0xD2', radix: 'hex', legacyHex: true })
  assert.deepEqual(counts(a), counts(b))
  assert.deepEqual(counts(a), counts(d))
  assert.match(b.format, /左端最高位/)
  assert.match(d.format, /右端最低位/)
})

test('all subspaces of a constant function including counts above 2^53', async () => {
  const n = 16
  const r = await engine().run({ text: '0'.repeat(2 ** n), radix: 'bin', hi: n })
  let expected = 1n
  assert.equal(counts(r).length, n)
  for (const { m, count } of r.rows) {
    expected = expected * (2n ** BigInt(n-m+1) - 1n) / (2n ** BigInt(m) - 1n)
    assert.equal(count, String(expected))
  }
  assert.ok(BigInt(r.rows[7].count) > 2n ** 53n)
})

test('reject malformed or partial requests and outputs', async () => {
  const c = engine()
  for (const options of [{ text: '101' }, { hi: 4 }, { hi: 1, lo: 2 }, { threads: -1 }, { lo: 0 }, { radix: 'bad' }]) {
    const r = await c.run({ text: '00000000', radix: 'auto', ...options })
    assert.equal(r.ok, false)
    assert.equal(r.rows, undefined)
  }
  assert.throws(() => parseReport('变元数 : n = 4\n目标维度 : m = 1 .. 2\n>> m = 1 : 15\n总耗时 : 0.1 秒'))
})

test('concurrent jobs are refused and cancellation never returns partial counts', async () => {
  const c = engine()
  const job = c.run({ input: sample('f14.txt'), radix: 'auto' })
  const other = await c.run({ input: sample('f14.txt'), radix: 'auto' })
  assert.equal(other.ok, false)
  assert.equal(c.cancel(), true)
  assert.match((await job).error, /中止/)
  assert.deepEqual(counts(await c.run({ text: '01', radix: 'bin' })), ['1'])
})
