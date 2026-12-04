import { Link, linkOptions, useRouterState } from '@tanstack/react-router'
import { ArrowUp, ArrowUpRight, History, MessageCircle, Package, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import * as motion from 'motion/react-m'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { askCatalog } from '../api/store'
import type { AssistantDestination, AssistantHistory, AssistantOrder, AssistantTurn } from '../api/store'
import { useAssistantChats } from './assistant-chats'
import { orderDate } from './customer-pages'
import { formatMoney, marketAmount, useShop } from './state'

const AssistantMarkdown = lazy(() => import('./assistant-markdown'))

const emptyReplies: AssistantTurn[] = []

const destinations = {
  shop: { label: 'Shop all', link: linkOptions({ to: '/search', search: {} }) },
  offers: { label: 'Browse offers', link: linkOptions({ to: '/search', search: { sale: true } }) },
  bag: { label: 'Your bag', link: linkOptions({ to: '/bag' }) },
  checkout: { label: 'Go to checkout', link: linkOptions({ to: '/checkout' }) },
  favourites: { label: 'Favourites', link: linkOptions({ to: '/favourites' }) },
  account: { label: 'Your account', link: linkOptions({ to: '/account', search: {} }) },
  addresses: { label: 'Saved addresses', link: linkOptions({ to: '/account', search: { tab: 'addresses' } }) },
  orders: { label: 'Order history', link: linkOptions({ to: '/orders', search: {} }) },
  'sign-in': { label: 'Sign in to see orders', link: linkOptions({ to: '/account', search: { next: 'orders' } }) },
  about: { label: 'About Velune', link: linkOptions({ to: '/about' }) },
  privacy: { label: 'Privacy policy', link: linkOptions({ to: '/privacy' }) },
} satisfies Record<AssistantDestination, { label: string; link: { to: string } }>

export function CatalogAssistant() {
  const { products, market, markets, account, bag, saved, openAuth } = useShop()
  const sessions = useAssistantChats(Boolean(account))
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [turn, setTurn] = useState('')
  const [chat, setChat] = useState<AssistantHistory>()
  const [showHistory, setShowHistory] = useState(false)
  const [deleteId, setDeleteId] = useState<string>()
  const [managing, setManaging] = useState(false)
  const replies = chat?.replies ?? emptyReplies
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const launcher = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const conversation = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const inFlight = useRef(false)
  const pageProduct = products.find((item) => pathname === '/products/' + item.slug)
  const firstProduct = pageProduct ?? products.find((item) => item.variants.some((variant) => variant.stock > 0))
  const examples = ['What’s in my bag?', 'Where are my orders?', ...(firstProduct ? ['Tell me about ' + firstProduct.name] : [])]
  const lastReply = replies.at(-1)
  const focus = pageProduct?.slug ?? (lastReply?.topic ? undefined : lastReply?.products[0])
  const viewedOrder = /^\/orders\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(pathname)?.[1]
  const orderFocus = account ? viewedOrder ?? (lastReply?.orders?.length === 1 ? lastReply.orders[0].id : undefined) : undefined

  useEffect(() => {
    if (open) closeButton.current?.focus()
  }, [open])

  useEffect(() => {
    const log = conversation.current
    if (!open || !log) return
    const latest = log.querySelector('.assistant-turn:last-child')
    if (!turn && latest) log.scrollTop += latest.getBoundingClientRect().top - log.getBoundingClientRect().top - 12
    else log.scrollTop = log.scrollHeight
  }, [open, showHistory, replies, turn, pending, error])

  function close(restoreFocus = true) {
    setOpen(false)
    if (restoreFocus) launcher.current?.focus()
  }

  function switchChat(next?: AssistantHistory) {
    setChat(next)
    setTurn('')
    setQuestion('')
    setShowHistory(false)
    setDeleteId(undefined)
    requestAnimationFrame(() => input.current?.focus())
  }

  async function manage(action: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setManaging(true)
    setError('')
    try { await action() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not update your chats.') }
    finally {
      inFlight.current = false
      setManaging(false)
    }
  }

  async function ask(value: string) {
    const submitted = value.trim()
    if (submitted.length < 2 || inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError('')
    setTurn(submitted)
    setQuestion('')
    try {
      const current = chat ?? await sessions.create()
      setChat(current)
      if (!account && current.replies.length >= 50) {
        setError('This chat has reached 50 replies. Start a new chat to continue.')
        return
      }
      const result = await askCatalog({ data: {
        question: submitted, country: market.code, focus, order_focus: orderFocus,
        chat_id: account ? current.id : undefined,
        topic: lastReply?.topic,
        prior_questions: account ? undefined : current.replies.filter((item) => item.source === 'catalog' || item.source === 'ai').slice(-4).map((item) => item.question),
        bag: bag.slice(0, 100).map(({ slug, option, quantity }) => ({ slug, option, quantity })),
        saved: saved.slice(0, 100),
      } })
      if (!result.ok) { setError(result.message); return }
      const { turn_id, chat: summary, ...answer } = result.value
      const reply = { ...answer, id: turn_id ?? crypto.randomUUID(), question: submitted, country: market.code }
      const updated = {
        ...current,
        title: current.replies.length ? current.title : submitted.replace(/\s+/g, ' ').slice(0, 70),
        updated_at: new Date().toISOString(),
        ...summary,
      }
      sessions.commit(updated, reply)
      setChat({ ...updated, replies: [...current.replies, reply] })
      setTurn('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Ask Velune is temporarily unavailable. Try again in a moment.')
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return <div className="assistant-widget" data-open={open} onKeyDown={(event) => {
    if (open && event.key === 'Escape') { event.stopPropagation(); close() }
  }}>
    <AnimatePresence>
      {open && <motion.section id="velune-assistant-chat" className="assistant-window" role="dialog" aria-labelledby="velune-assistant-title"
        initial={{ opacity: 0, y: 12, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: .98 }}>
        <header className="assistant-head">
          <span className="assistant-icon"><Sparkles size={20} aria-hidden="true" /></span>
          <div><h2 id="velune-assistant-title">Ask Velune</h2><p>Shopping and order help</p></div>
          <button ref={closeButton} type="button" className="icon-button" aria-label="Close Ask Velune" onClick={() => close()}><X size={22} /></button>
        </header>
        <div className="assistant-toolbar">
          <button type="button" className="text-button" disabled={pending || managing} aria-pressed={showHistory} onClick={() => {
            if (showHistory) { setShowHistory(false); setDeleteId(undefined); setError(''); return }
            setShowHistory(true)
            void manage(sessions.refresh)
          }}><History size={16} aria-hidden="true" /> History</button>
          <button type="button" className="text-button" disabled={pending || managing} onClick={() =>
            void manage(async () => switchChat(await sessions.create()))}><Plus size={16} aria-hidden="true" /> New chat</button>
        </div>
        {showHistory ? <div className="assistant-history" aria-label="Chat history">
          {managing && <p className="muted" role="status">Loading chats…</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {!managing && !sessions.chats.length && <p className="muted">Your conversations will appear here.</p>}
          {sessions.chats.length > 0 && <ul>{sessions.chats.map((item) => <li key={item.id}>
            {deleteId === item.id ? <div className="assistant-delete">
              <span>Delete this chat?</span>
              <button type="button" className="text-button" disabled={managing} onClick={() => setDeleteId(undefined)}>Keep chat</button>
              <button type="button" className="text-button" disabled={managing} onClick={() => void manage(async () => {
                await sessions.remove(item.id)
                if (chat?.id === item.id) { setChat(undefined); setQuestion(''); setTurn('') }
                setDeleteId(undefined)
              })}>Delete chat</button>
            </div> : <>
              <button type="button" className="assistant-history-title" disabled={managing} aria-current={chat?.id === item.id ? 'true' : undefined}
                onClick={() => void manage(async () => switchChat(await sessions.read(item.id)))}>{item.title}</button>
              <button type="button" className="icon-button" disabled={managing} aria-label={'Delete chat ' + item.title}
                onClick={() => setDeleteId(item.id)}><Trash2 size={16} aria-hidden="true" /></button>
            </>}
          </li>)}</ul>}
        </div> : <>
        <div className="assistant-conversation" ref={conversation} role="log" aria-label="Conversation" tabIndex={0}>
          {!replies.length && <p className="assistant-answer">{account ? 'Hi ' + account.name.trim().split(/\s+/)[0] + '!' : 'Hi!'} Ask me about your bag, saved items, orders or what to shop for next.</p>}
          {!replies.length && !turn && <div className="assistant-examples">{examples.map((example) =>
            <button key={example} type="button" className="search-chip" disabled={managing} onClick={() => void ask(example)}>{example}</button>)}
          </div>}
          {replies.map((reply) => {
            const answerMarket = markets.find((item) => item.code === reply.country) ?? market
            const shown = reply.products.flatMap((slug) => products.find((item) => item.slug === slug) ?? [])
            return <article className="assistant-turn" key={reply.id}>
              <p className="assistant-question"><span className="sr-only">You: </span>{reply.question}</p>
              <div className="assistant-answer"><span className="sr-only">Velune: </span>
                <Suspense fallback={<p>Formatting reply…</p>}><AssistantMarkdown text={reply.answer} /></Suspense>
              </div>
              {!!shown.length && <div className="assistant-results">{shown.map((item) =>
                <Link to="/products/$slug" params={{ slug: item.slug }} className="assistant-card" key={item.slug} onClick={() => close(false)}>
                  <img src={item.image} alt={item.alt} width={56} height={64} loading="lazy" />
                  <span><strong>{item.name}</strong><small>{item.category} · {item.variants.some((variant) => variant.stock > 0) ? 'In stock' : 'Sold out'}</small><span>{formatMoney(marketAmount(item.price, answerMarket), answerMarket.currency)}</span></span>
                  <ArrowUpRight size={16} aria-hidden="true" />
                </Link>)}</div>}
              {!!reply.orders?.length && <div className="assistant-results">{reply.orders.map((order) =>
                <OrderCard order={order} key={order.id} onNavigate={() => close(false)} />)}</div>}
              {!!reply.links?.length && <div className="assistant-links">{reply.links.map((id) =>
                !account && (id === 'sign-in' || id === 'account' || id === 'addresses') ?
                  <button type="button" key={id} onClick={() => { close(false); openAuth({ destination: id === 'sign-in' ? 'orders' : id === 'account' ? 'profile' : 'addresses' }) }}>
                    {destinations[id].label}<ArrowUpRight size={14} aria-hidden="true" />
                  </button>
                  : <Link key={id} {...destinations[id].link} onClick={() => close(false)}>{destinations[id].label}<ArrowUpRight size={14} aria-hidden="true" /></Link>)}</div>}
            </article>
          })}
          {turn && <p className="assistant-question"><span className="sr-only">You: </span>{turn}</p>}
          {pending && <p className="assistant-answer muted" role="status">Checking…</p>}
          {error && <div className="assistant-answer"><p className="error" role="alert">{error}</p>{turn && <button className="text-button" type="button" onClick={() => void ask(turn)}>Try again</button>}</div>}
        </div>
        <form className="assistant-form" onSubmit={(event) => { event.preventDefault(); void ask(question) }}>
          <label className="field"><span className="sr-only">Message Ask Velune</span><input ref={input} value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={420} autoComplete="off" placeholder="Ask about your bag, products or orders" /></label>
          <button type="submit" className="assistant-send" aria-label="Send message" disabled={pending || managing || question.trim().length < 2}><ArrowUp size={20} aria-hidden="true" /></button>
        </form></>}
      </motion.section>}
    </AnimatePresence>
    <motion.button ref={launcher} className="assistant-launcher" type="button" aria-label={open ? 'Minimise Ask Velune' : 'Open Ask Velune'}
      aria-expanded={open} aria-controls={open ? 'velune-assistant-chat' : undefined}
      whileTap={{ scale: .96 }} onClick={() => open ? close() : setOpen(true)}>
      {open ? <X size={22} aria-hidden="true" /> : <MessageCircle size={22} aria-hidden="true" />}<span>Ask Velune</span>
    </motion.button>
  </div>
}

function OrderCard({ order, onNavigate }: { order: AssistantOrder; onNavigate: () => void }) {
  const item = order.items[0]
  const date = order.placed_at ? orderDate(order.placed_at) : ''
  return <Link className="assistant-card" to="/orders/$id" params={{ id: order.id }} onClick={onNavigate}>
    {item?.image ? <img src={item.image} alt="" width={56} height={64} loading="lazy" /> : <span className="assistant-card-icon"><Package size={23} aria-hidden="true" /></span>}
    <span><strong>{item?.name ?? 'Order'}{order.items.length > 1 ? ' and more' : ''}</strong>
      <small>{order.status}{date ? ' · ' + date : ''}</small><span>{formatMoney(order.total, order.currency)}</span></span>
    <ArrowUpRight size={16} aria-hidden="true" />
  </Link>
}
