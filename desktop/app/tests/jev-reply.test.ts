import type { JevQuestion } from '~/utils/jev'
import { describe, expect, it } from 'vitest'
import { JEV_MODEL, replyOf } from '~/utils/jev'

const questions: Record<string, JevQuestion> = {
  s: { type: 'score', instructions: 'q', criteria: ['a', 'b', 'c'] },
  n: { type: 'noul', instructions: 'q' },
  c: { type: 'choice', instructions: 'q', criteria: { x: 'x', y: 'y' } },
}

describe('replyOf', () => {
  it('pins a version, not jev-latest: the thresholds were tuned on what it answers', () => {
    expect(JEV_MODEL).toMatch(/^jev-\d+\.\d+\.\d+$/)
  })

  it('keeps the answers in range, the version that answered and what the call cost', () => {
    const reply = replyOf({
      model: 'jev-1.14.0',
      answers: {
        s: { type: 'score', score: 1.4, confidence: 0.7, probabilities: { 0: 0.1, 1: 0.4, 2: 0.5 }, legend: { 0: 'a', 1: 'b', 2: 'c' } },
        n: { type: 'noul', noul: 0.82 },
        c: { type: 'choice', choice: 'y', confidence: 0.9, probabilities: { x: 0.1, y: 0.9 } },
      },
      usage: { input_tokens: 120, output_tokens: 9 },
    }, questions)
    expect(reply).toMatchObject({ model: 'jev-1.14.0', usage: { input_tokens: 120, output_tokens: 9 }, dropped: [] })
    expect(reply.answers.s).toMatchObject({ score: 1.4, levels: 3 })
    expect(reply.answers.n).toEqual({ type: 'noul', noul: 0.82 })
    expect(reply.answers.c).toMatchObject({ choice: 'y' })
  })

  it('drops and names an answer missing, not a number or out of range, so no NaN reaches a total', () => {
    const reply = replyOf({ answers: {
      s: { type: 'score', score: 2.5, confidence: 0.7, probabilities: {} },
      n: { type: 'noul', noul: 'NaN' },
    } }, questions)
    expect(reply.answers).toEqual({})
    expect(reply.dropped).toEqual(['s', 'n', 'c'])
    // Jev did not say which version answered: the one asked for.
    expect(reply.model).toBe(JEV_MODEL)
    expect(reply.usage).toBeNull()
  })

  it('counts a score\'s levels from its legend over the question\'s criteria', () => {
    const reply = replyOf({ answers: { s: { type: 'score', score: 3, confidence: 1, probabilities: {}, legend: { 0: 'a', 1: 'b', 2: 'c', 3: 'd' } } } }, { s: questions.s! })
    expect(reply.answers.s).toMatchObject({ levels: 4 })
  })

  it('refuses a reply without answers rather than read a bare map', () => {
    expect(() => replyOf({ s: { type: 'noul', noul: 1 } }, questions)).toThrow(/without answers/)
    expect(() => replyOf(null, questions)).toThrow()
  })
})
