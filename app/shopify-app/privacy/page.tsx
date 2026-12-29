import type { Metadata } from 'next'

// Public, no login (proxy.ts does not match /shopify-app). Retention, who can see it and the contact were decided on
// 2026-12-29 (open item O23); the page stays marked Draft until Thomas confirms them and the names question
// (whether Shopify requires Level 2 name access for the report query) is settled.
export const metadata: Metadata = { title: 'Avenue Z Reporting: Privacy policy' }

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
          <h2 className="mb-2 text-xl font-bold">How long it is kept</h2>
          <p>
            We keep it while the app is installed and your store is an Avenue Z client. If either ends, it is deleted:
            uninstalling starts the deletion described below, and when your work with Avenue Z ends we delete it within 30
            days, even if the app is still installed.
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold">Who can see it</h2>
          <p>
            The Avenue Z team working on your account, the people at your company who use your Avenue Z reports, and the
            engineers who run the reporting platform. Other Avenue Z clients never see it.
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold">After you uninstall</h2>
          <p>
            Shopify sends us a deletion request, and your store&apos;s data is deleted within 30 days of uninstalling, unless you
            install and open the app again before then.
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold">Contact</h2>
          <p>
            Questions about your data, or a request to delete it:{' '}
            <a className="underline" href="mailto:privacy@avenuez.com">
              privacy@avenuez.com
            </a>
            .
          </p>
        </section>
      </div>
    </main>
  )
}
