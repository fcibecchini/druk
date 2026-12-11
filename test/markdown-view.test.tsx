import { expect, test } from 'bun:test'

import { copyToClipboard, readClipboard } from '../src/core/clipboard'
import {
  fixture,
  launch,
  openFile,
  press,
  pressEscape,
  runCommand,
  settle,
  until,
} from './helpers'
import type { Harness } from './helpers'

const DOC = `# Title

Some **bold** prose.

- first item
- second item

\`\`\`ts
const a = 1
\`\`\`
`

const frame = (t: Harness) => t.captureCharFrame()

async function render(t: Harness) {
  await openFile(t, 'doc.md')
  await runCommand(t, 'Markdown: rendered')
  await until(t, () => frame(t).includes('Title'))
}

test('a markdown tab renders its document, and switches back to the source', async () => {
  const t = await launch(fixture({ 'doc.md': DOC }))
  await render(t)

  const shown = frame(t)
  expect(shown).toContain('Title')
  expect(shown).not.toContain('# Title')
  expect(shown).toContain('bold')
  expect(shown).toContain('first item')
  expect(shown).toContain('const a = 1')
  expect(shown).toContain('¶ doc.md')

  await runCommand(t, 'Markdown: rendered')
  await until(t, () => frame(t).includes('# Title'))
  expect(frame(t)).not.toContain('¶ doc.md')
})

test('Esc on the rendered page goes back to the text', async () => {
  const t = await launch(fixture({ 'doc.md': DOC }))
  await render(t)

  await pressEscape(t)
  await until(t, () => frame(t).includes('# Title'))
})

test('dragging over rendered Markdown copies its visible text, and Ctrl+C copies it again', async () => {
  const t = await launch(fixture({ 'doc.md': DOC }))
  await render(t)
  await until(t, () => frame(t).includes('Some bold prose.'))
  const lines = frame(t).split('\n')
  const row = lines.findIndex((line) => line.includes('Some bold prose.'))
  const col = lines[row]!.indexOf('Some bold prose.')

  await t.mockMouse.drag(col, row, col + 'Some bold prose'.length, row)
  await settle(t)
  expect(readClipboard()).toBe('Some bold prose.')

  copyToClipboard('other clipboard text')
  await press(t, (input) => input.pressKey('c', { ctrl: true }))
  expect(readClipboard()).toBe('Some bold prose.')
})

test('the rendered view shows unsaved edits, not the file on disk', async () => {
  const t = await launch(fixture({ 'doc.md': '# Saved\n' }))
  await openFile(t, 'doc.md')
  const { mockInput } = t
  mockInput.typeText('# Typed\n')
  await settle(t)

  await runCommand(t, 'Markdown: rendered')
  await until(t, () => frame(t).includes('Typed'))
})

test('the tab strip carries the rendered view as a button, on markdown tabs only', async () => {
  const t = await launch(fixture({ 'a.ts': 'const a = 1\n', 'doc.md': DOC }))
  await openFile(t, 'doc.md')
  await until(t, () => frame(t).includes('¶ preview'))

  await runCommand(t, 'Markdown: rendered')
  await until(t, () => frame(t).includes('¶ source'))

  await openFile(t, 'a.ts')
  await until(t, () => frame(t).includes('const a = 1'))
  expect(frame(t)).not.toContain('¶ preview')
  expect(frame(t)).not.toContain('¶ source')
})

test('a file that is not markdown says so instead of rendering', async () => {
  const t = await launch(fixture({ 'a.ts': 'const a = 1\n' }))
  await openFile(t, 'a.ts')
  await runCommand(t, 'Markdown: rendered')
  await until(t, () => frame(t).includes('Not a markdown file'))
  expect(frame(t)).toContain('const a = 1')
})

test('markdownPreview opens a markdown file rendered, and the toggle still reaches the source', async () => {
  const t = await launch(fixture({ 'a.ts': 'const a = 1\n', 'doc.md': DOC }), {
    markdownPreview: true,
  })
  await openFile(t, 'doc.md')
  await until(t, () => frame(t).includes('Title'))
  expect(frame(t)).not.toContain('# Title')

  await runCommand(t, 'Markdown: rendered')
  await until(t, () => frame(t).includes('# Title'))

  await openFile(t, 'a.ts')
  await until(t, () => frame(t).includes('const a = 1'))
})

test('rendered markdown remembers its scroll across tabs and source toggles', async () => {
  const document = (name: string) =>
    Array.from({ length: 60 }, (_, row) => `${name} paragraph ${row + 1}`).join(
      '\n\n'
    )
  const t = await launch(
    fixture({ 'alpha.md': document('alpha'), 'beta.md': document('beta') }),
    { markdownPreview: true }
  )
  const firstVisible = (name: string) =>
    frame(t).match(new RegExp(`${name} paragraph \\d+`, 'u'))?.[0]

  await openFile(t, 'alpha.md')
  await until(t, () => firstVisible('alpha') === 'alpha paragraph 1')
  await press(t, (i) => i.pressKeys(['\u001B[6~']))
  const alphaTop = firstVisible('alpha')
  expect(alphaTop).toBeDefined()
  expect(alphaTop).not.toBe('alpha paragraph 1')

  await openFile(t, 'beta.md')
  await until(t, () => firstVisible('beta') === 'beta paragraph 1')
  const betaRow = frame(t)
    .split('\n')
    .findIndex((line) => line.includes('beta paragraph 1'))
  const betaColumn = frame(t).split('\n')[betaRow]!.indexOf('beta paragraph 1')
  await t.mockMouse.scroll(betaColumn, betaRow, 'down')
  await settle(t)
  const betaTop = firstVisible('beta')
  expect(betaTop).toBeDefined()
  expect(betaTop).not.toBe('beta paragraph 1')

  await press(t, (i) => i.pressKeys(['\u001B[5;5~']))
  await until(t, () => firstVisible('alpha') === alphaTop)

  await press(t, (i) => i.pressTab())
  await until(t, () => frame(t).includes('Ln 1, Col 1'))
  await press(t, (i) => i.pressArrow('right'))
  await until(t, () => frame(t).includes('Ln 1, Col 2'))
  await runCommand(t, 'Markdown: rendered')
  await until(t, () => firstVisible('alpha') === alphaTop)
  await press(t, (i) => i.pressTab())
  await until(t, () => frame(t).includes('Ln 1, Col 2'))

  await press(t, (i) => i.pressKeys(['\u001B[6;5~']))
  await until(t, () => firstVisible('beta') === betaTop)
})
