import { Link, createFileRoute } from '@tanstack/react-router'
import { useShop } from '../shop/state'

export const Route = createFileRoute('/privacy')({
  head: () => ({ meta: [{ title: 'Privacy policy — Velune' }, { name: 'description', content: 'How Velune handles account details, orders, cookies and browser storage.' }] }),
  component: PrivacyPage,
})

function PrivacyPage() {
  const { openCookieSettings, account, openAuth } = useShop()
  return (
    <main id="main-content" className="frame privacy-page">
      <h1>Privacy policy</h1>
      <p>This policy explains what information Velune uses when you browse the store, create an account or place an order.</p>

      <section aria-labelledby="privacy-account">
        <h2 id="privacy-account">Your account</h2>
        <p>When you register, Velune collects your name, email address, country and any phone number you choose to provide. MongoDB Atlas stores your account details and a hash of your password. Velune sends verification and password reset codes through its email relay. It uses request and account identifiers to limit repeated sign-in and verification attempts.</p>
        <p>Profile photos are uploaded to Cloudinary. You can replace or remove your photo and manage your promotional email preference in your account. You can edit your name, country and optional phone number in {account ? <Link to="/account">Your account</Link> : <button type="button" className="text-button checkout-signin" onClick={() => openAuth({ destination: 'profile' })}>Your account</button>}. For access or deletion requests, contact the store operator who provided your access to Velune.</p>
      </section>

      <section aria-labelledby="privacy-orders">
        <h2 id="privacy-orders">Orders and checkout</h2>
        <p>Velune stores the items, totals, delivery address, phone number and delivery notes you submit to manage your order. The courier can use your delivery phone number to reach you. To suggest a city and region, checkout may share the delivery country and postal code with a postal lookup service. Street suggestions send the street text and locality to our address provider. If you grant location permission, coordinates are sent to Geoapify or Photon to look up nearby addresses for you to review. When you choose to save an address, it is stored in your account until you remove it. Sign in to see your orders and download their PDF receipts. Velune emails you about orders and cancellations. If you opt into promotional emails, you can unsubscribe from any offer. When you choose pay on delivery, no card information is collected.</p>
      </section>

      <section aria-labelledby="privacy-assistant"><h2 id="privacy-assistant">Shopping assistant</h2><p>When you use Ask Velune, your question, recent shopping questions from the same chat and relevant catalog, bag, favourites and purchase-category information may be sent to Groq to generate a reply. Velune handles account details, saved addresses and individual order lookups within the store. Keep personal details out of your question.</p><p>Chats you start while signed in are saved to your account. Guest chats are stored in the current browser tab. You can delete either kind of chat from Ask Velune’s History.</p></section>

      <section aria-labelledby="privacy-cookies">
        <h2 id="privacy-cookies">Cookies and browser storage</h2>
        <dl className="privacy-storage">
          <div><dt>Sign-in and verification</dt><dd>A session cookie keeps you signed in for up to 14 days. A separate cookie links an email-code request to your browser for up to 30 minutes.</dd></div>
          <div><dt>Cookie choices</dt><dd>Velune remembers your choice for up to 180 days.</dd></div>
          <div><dt>Country and currency</dt><dd>If you allow preferences, Velune saves your storefront country in this browser for up to 180 days. With Essential only, you can still switch countries while browsing. After a reload, Velune uses your account country or the default storefront country.</dd></div>
          <div><dt>Appearance</dt><dd>If you switch between light and dark themes, Velune remembers your selection for up to 180 days.</dd></div>
          <div><dt>Bag and favourites</dt><dd>These stay in local browser storage so you can return to them on this device. You can remove them by clearing Velune’s site data in your browser.</dd></div>
        </dl>
        <p>Velune uses no advertising or analytics trackers on this storefront.</p>
        <button className="button secondary" onClick={openCookieSettings}>Cookie settings</button>
      </section>
    </main>
  )
}
