import { useEffect, useState } from 'react'
import { changeAssistantChat, loadAssistantChat, loadAssistantChats } from '../api/store'
import type { AssistantChat, AssistantHistory, AssistantTurn } from '../api/store'

const guestStorage = 'velune-assistant-chats-v1'

export function useAssistantChats(signedIn: boolean) {
  const [guest, setGuest] = useState<AssistantHistory[]>([])
  const [guestReady, setGuestReady] = useState(false)
  const [chats, setChats] = useState<AssistantChat[]>([])

  useEffect(() => {
    if (signedIn) return
    try {
      const cached: unknown = JSON.parse(sessionStorage.getItem(guestStorage) ?? '[]')
      if (Array.isArray(cached)) {
        setGuest(cached.filter((item): item is AssistantHistory =>
          typeof item?.id === 'string' && typeof item.title === 'string' && Array.isArray(item.replies)))
      }
    } catch { /* Browser storage may be unavailable. */ }
    setGuestReady(true)
  }, [signedIn])

  useEffect(() => {
    if (signedIn || !guestReady) return
    try { sessionStorage.setItem(guestStorage, JSON.stringify(guest)) }
    catch { /* Chats remain available until this page is closed. */ }
  }, [guest, guestReady, signedIn])

  async function refresh() {
    if (!signedIn) return
    const result = await loadAssistantChats()
    if (!result.ok) throw new Error(result.message)
    setChats(result.value)
  }

  async function create(): Promise<AssistantHistory> {
    if (!signedIn) {
      if (guest.length >= 20) throw new Error('Delete a chat to start another.')
      const chat = { id: crypto.randomUUID(), title: 'New chat', updated_at: new Date().toISOString(), replies: [] }
      setGuest((items) => [chat, ...items])
      return chat
    }
    const result = await changeAssistantChat({ data: { type: 'create' } })
    if (!result.ok) throw new Error(result.message)
    if (result.type !== 'create') throw new Error('Could not start a chat.')
    const chat = result.value
    setChats((items) => [chat, ...items])
    return { ...chat, replies: [] }
  }

  async function read(id: string): Promise<AssistantHistory> {
    if (!signedIn) {
      const chat = guest.find((item) => item.id === id)
      if (!chat) throw new Error('Chat not found.')
      return chat
    }
    const result = await loadAssistantChat({ data: id })
    if (!result.ok) throw new Error(result.message)
    return result.value
  }

  async function remove(id: string) {
    if (!signedIn) {
      setGuest((items) => items.filter((item) => item.id !== id))
      return
    }
    const result = await changeAssistantChat({ data: { type: 'delete', id } })
    if (!result.ok) throw new Error(result.message)
    setChats((items) => items.filter((item) => item.id !== id))
  }

  function commit(chat: AssistantHistory, turn: AssistantTurn) {
    if (signedIn) {
      setChats((items) => [chat, ...items.filter((item) => item.id !== chat.id)])
    } else {
      setGuest((items) => [{ ...chat, replies: [...chat.replies, turn] }, ...items.filter((item) => item.id !== chat.id)])
    }
  }

  return { chats: signedIn ? chats : guest, refresh, create, read, remove, commit }
}
