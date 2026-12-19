import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadRows, compare, render } from './compare.mjs'
const rows = loadRows()

test('direct lookup agrees; three-hop customer answer cites all three original lines', () => {
  const [owner, customer, missing] = compare(rows)
  assert.deepEqual(owner.flat, [{ name: '检索平台组', citations: ['01-service.md#L3'] }])
  assert.deepEqual(owner.graph, owner.flat)
  assert.deepEqual(customer.flat, [])
  assert.deepEqual(customer.graph, [{ name: '白鹭物流', citations: ['01-service.md#L4', '02-handoff.md#L3', '03-customers.md#L3'] }])
  assert.deepEqual(missing.flat, []); assert.deepEqual(missing.graph, [])
})
test('increasing the text budget can recover exactly the same supported answers', () => {
  for (const q of compare(rows, rows.length)) assert.deepEqual(q.flat, q.graph)
})
test('removing any one of the three supporting facts breaks the chain', () => {
  for (const id of compare(rows)[1].graph[0].citations) {
    assert.deepEqual(compare(rows.filter(row => row.id !== id))[1].graph, [])
  }
})
test('a meeting is not a customer relationship; an explicit new delivery changes the answer', () => {
  const changed = [...rows, { id: 'extra.md#L1', text: '「北湾库存」交付给「远帆印务」。' }]
  assert.deepEqual(compare(changed)[2].graph, [{ name: '远帆印务', citations: ['extra.md#L1'] }])
})
test('published table reproduces byte for byte, with existing line citations', () => {
  assert.equal(render(rows), readFileSync(new URL('./results.md', import.meta.url), 'utf8'))
  for (const r of rows) {
    const [file, n] = r.id.split('#L')
    assert.equal(readFileSync(new URL('./sources/'+file, import.meta.url), 'utf8').split(/\r?\n/)[Number(n)-1], r.text)
  }
})
