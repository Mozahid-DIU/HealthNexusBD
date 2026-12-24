import { describe, expect, it } from 'vitest'
import { ASSISTANT_HISTORY_PREFIX, clearAllAssistantHistory } from '@/lib/assistantHistoryStore'
import { MAX_SAVED_CHATS, chatTitle, clearChats, deleteChat, loadChats, saveChat, searchChats } from '../chatHistory'
import type { ChatEntry } from '../useAssistantChat'

const DAY = 24 * 60 * 60_000
const T0 = Date.UTC(2026, 11, 1)
const turns = (question: string, answer = 'An answer.'): ChatEntry[] => [
  { id: 'a', role: 'user', text: question, attachment: null },
  { id: 'b', role: 'model', text: answer, sig: `sig:${answer}` },
]

describe('saved assistant chats', () => {
  it('saves a chat per account and lists the newest first', () => {
    saveChat('u1', 'c1', turns('What is HbA1c?'), T0)
    saveChat('u1', 'c2', turns('What should I eat?'), T0 + 1000)
    saveChat('u2', 'c9', turns('Someone else'), T0)

    const chats = loadChats('u1', T0 + 2000)
    expect(chats.map((c) => c.title)).toEqual(['What should I eat?', 'What is HbA1c?'])
    expect(chats[0]?.entries[1]).toMatchObject({ role: 'model', sig: 'sig:An answer.' })
    expect(loadChats('u2', T0).map((c) => c.id)).toEqual(['c9'])
  })

  it('updates a chat in place and moves it to the top', () => {
    saveChat('u1', 'c1', turns('First'), T0)
    saveChat('u1', 'c2', turns('Second'), T0 + 1000)
    saveChat('u1', 'c1', [...turns('First'), { id: 'c', role: 'user', text: 'More?' }], T0 + 2000)

    const chats = loadChats('u1', T0 + 3000)
    expect(chats.map((c) => c.id)).toEqual(['c1', 'c2'])
    expect(chats[0]?.entries).toHaveLength(3)
  })

  it('keeps at most 30 chats and forgets ones older than 90 days', () => {
    for (let i = 0; i < MAX_SAVED_CHATS + 5; i++) saveChat('u1', `c${i}`, turns(`Q${i}`), T0 + i)
    expect(loadChats('u1', T0 + 100)).toHaveLength(MAX_SAVED_CHATS)
    expect(loadChats('u1', T0 + 100)[0]?.title).toBe(`Q${MAX_SAVED_CHATS + 4}`)
    expect(loadChats('u1', T0 + 91 * DAY)).toEqual([])
    // Expired chats are deleted from the device, not only hidden.
    expect(localStorage.getItem(`${ASSISTANT_HISTORY_PREFIX}u1`)).toBeNull()
  })

  it('ignores broken or foreign data in storage', () => {
    localStorage.setItem(`${ASSISTANT_HISTORY_PREFIX}u1`, '{not json')
    expect(loadChats('u1')).toEqual([])
    localStorage.setItem(
      `${ASSISTANT_HISTORY_PREFIX}u1`,
      JSON.stringify([
        { id: 'x', updatedAt: T0, entries: [{ id: 'm', role: 'admin', text: 'hi' }] },
        { id: 'y', updatedAt: T0, entries: [{ id: 'm', role: 'user', text: 'kept', attachment: { kind: 'evil', id: 1 } }] },
        'nonsense',
      ]),
    )
    const chats = loadChats('u1', T0)
    expect(chats.map((c) => c.id)).toEqual(['y'])
    expect(chats[0]?.entries[0]?.attachment).toBeNull()
  })

  it('deletes one chat, one account, or every account (log out)', () => {
    saveChat('u1', 'c1', turns('One'), T0)
    saveChat('u1', 'c2', turns('Two'), T0)
    saveChat('u2', 'c3', turns('Three'), T0)

    expect(deleteChat('u1', 'c1').map((c) => c.id)).toEqual(['c2'])
    clearChats('u1')
    expect(loadChats('u1')).toEqual([])
    expect(loadChats('u2', T0)).toHaveLength(1)
    localStorage.setItem('healthnexus-assistant-consent:v2:u2', 'yes')
    clearAllAssistantHistory()
    expect(loadChats('u2', T0)).toEqual([])
    expect(localStorage.getItem('healthnexus-assistant-consent:v2:u2')).toBe('yes')
  })

  it('titles a chat by its first question, shortened', () => {
    expect(chatTitle(turns('  What   is\nHbA1c? '))).toBe('What is HbA1c?')
    expect(chatTitle(turns('x'.repeat(200)))).toHaveLength(80)
  })

  it('finds chats by words in questions, answers or the shared report', () => {
    const chats = [
      { id: 'a', title: 'Diet', updatedAt: T0, entries: turns('What should I eat?', 'Brown rice and dal.') },
      { id: 'b', title: 'Report', updatedAt: T0, entries: [{ ...turns('Explain this')[0]!, attachment: { kind: 'labReport' as const, id: 'l', title: 'CBC' } }] },
    ]
    expect(searchChats(chats, 'BROWN rice').map((c) => c.id)).toEqual(['a'])
    expect(searchChats(chats, 'cbc').map((c) => c.id)).toEqual(['b'])
    expect(searchChats(chats, '  ')).toHaveLength(2)
    expect(searchChats(chats, 'insulin')).toEqual([])
  })
})
