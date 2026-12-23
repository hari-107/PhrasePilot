import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles} = await build({entryPoints:['src/engine.ts'],bundle:true,format:'esm',write:false,loader:{'.txt':'text'}})
const {Engine} = await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))

function type(engine, text) {
  const words = text.split(' ')
  for(let i=1;i<=words.length;i++) engine.learn(words.slice(0,i))
}

test('prefix completion, matching case, phrases and next words', () => {
  const e = new Engine()
  assert.deepEqual(e.predict('Hel'), ['Hello','Help','Helpful'])
  assert.equal(e.predict('PROJ')[0],'PROJECT')
  assert.equal(e.predict('Can you please ch')[0],'check and let me know')
  assert.deepEqual(e.predict('I will get back to you '),['soon','shortly','tomorrow'])
  assert.deepEqual(e.predict(''),[])
  assert.deepEqual(e.predict('foo@example.co'),[])
})

test('two uses promote user phrases and next words', () => {
  const e = new Engine()
  type(e,'meet at the library')
  assert.ok(!e.predict('meet at ').includes('the library'))
  type(e,'meet at the library')
  assert.equal(e.predict('meet at ')[0],'the library')
  assert.equal(e.predict('mee')[0],'meet at the library')
  for(let i=0;i<3;i++) type(e,'meet at the cafe')
  assert.equal(e.predict('meet at ')[0],'the cafe')
  e.save('meet at the park')
  assert.equal(e.predict('meet at ')[0],'the park')
  assert.throws(()=>e.save('Meet at the park'))
  const restored = new Engine([...e.entries.values()])
  assert.equal(restored.predict('meet at ')[0],'the park')
})

test('identifiers, numbers and addresses do not enter the dictionary', () => {
  const e = new Engine()
  for(const word of ['a@example.com','xYzq','123456','http://example.com','sk_123','123-456']) e.learn([word])
  assert.equal(e.entries.size,0)
})

test('bounded memory retains manual entries', () => {
  const e = new Engine()
  e.save('Kangaroo')
  for(let i=0;i<6000;i++) e.learn(['foo'+i.toString(26).replace(/[0-9]/g,c=>String.fromCharCode(113+Number(c)))])
  assert.ok(e.entries.size<=5001 && e.entries.size>4000)
  assert.equal(e.predict('Kan')[0], 'Kangaroo')
})
