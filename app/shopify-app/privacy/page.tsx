import type { Metadata } from 'next'

// Public, no login (proxy.ts does not match /shopify-app). The wording is a draft until open item O23 is settled.
export const metadata: Metadata = { title: 'Avenue Z Reporting: Privacy policy' }

function Pending() {
  return <span className="text-text-muted italic">To be confirmed before launch</span>
}

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12 text-white">
      <p className="mb-2 text-sm font-bold uppercase tracking-wide text-text-muted">Draft</p>
      <h1 className="mb-6 text-3xl font-extrabold">Avenue Z Reporting: privacy policy</h1>
      <div className="space-y-6 leading-relaxed">
        <section>
          <h2 className="mb-2 text-xl font-bold">What the app reads</h2>
          <p>
            Daily totals for your store: total sales, orders, new customers and returning customers, and the store&apos;s currency.
            It does not request or store names, emails, phone numbers, addresses or individual orders.
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold">What it records about the install</h2>
          <p>
            Your store&apos;s myshopify.com address, which Avenue Z client the store belongs to, when the app was installed, last
            opened and uninstalled, and when Shopify asked for deletion.
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold">Why, and where it is kept</h2>
          <p>
            The totals are used for your store&apos;s Avenue Z reports. They are kept in Google Cloud and Neon, and are never sold.
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold">How long it is kept while the app is installed</h2>
          <p>
            <Pending />
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold">Who can see it</h2>
          <p>
            <Pending />
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold">After you uninstall</h2>
          <p>
            Shopify sends us a deletion request, and your store&apos;s data is deleted within 30 days of uninstalling, even if that
            request never reaches us, unless you install and open the app again before then.
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold">Contact</h2>
          <p>
            <Pending />
          </p>
        </section>
      </div>
    </main>
  )
}
