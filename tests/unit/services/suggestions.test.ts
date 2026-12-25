import { describe, expect, it } from 'vitest'
import { isSuggestible, parseSuggestions } from '../../../src/main/services/suggestions'

describe('parseSuggestions', () => {
  it('reads the OpenSearch form', () => {
    expect(parseSuggestions('["har", ["harbor", "harp"], [], {"x": 1}]')).toEqual(['harbor', 'harp'])
  })

  it('cleans, deduplicates and limits', () => {
    const many = Array.from({ length: 30 }, (_, index) => `item ${index}`)
    expect(parseSuggestions(JSON.stringify(['q', many]))).toHaveLength(8)
    expect(parseSuggestions(JSON.stringify(['q', ['a\u202eb', ' ab ', 'ab', '', 4, null, { a: 1 }]]))).toEqual(['ab'])
    expect(parseSuggestions(JSON.stringify(['q', ['x'.repeat(5000)]]))[0]).toHaveLength(200)
  })

  it.each(['', '<html>', 'null', '{}', '[]', '["q"]', '["q", "text"]', '["q", {"length": 2}]'])(
    'gives nothing for %j',
    (body) => {
      expect(parseSuggestions(body)).toEqual([])
    }
  )
})

it('does not offer addresses or long text for completion', () => {
  expect(isSuggestible('weather')).toBe(true)
  expect(isSuggestible('  ')).toBe(false)
  expect(isSuggestible('https://a.example/reset?token=1')).toBe(false)
  expect(isSuggestible('x'.repeat(201))).toBe(false)
})
