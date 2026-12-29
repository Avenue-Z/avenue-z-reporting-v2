import type { Metadata } from 'next'

// Public, no login (proxy.ts does not match /shopify-app). Retention, who can see it and the contact were decided on
// 2026-12-29 (open item O23). The names line was settled the same day on the development store: the report query
// loaded only once all four Level 2 fields were granted. The page stays marked Draft until Thomas confirms it.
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
            Shopify requires the app to have permission to customer names, emails, phone numbers and addresses to show
            these totals. The app does not read or store them, or individual orders.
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
            The totals are used for your store&apos;s Avenue Z reports. They are kept in Google Cloud, Neon and Vercel, and are never sold.
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold">How long it is kept</h2>
          <p>
            We keep it while the app is installed and you work with Avenue Z, so your reports can compare against
            earlier periods. If you uninstall the app or stop working with us, we delete it within 30 days.
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold">Who can see it</h2>
          <p>
            Avenue Z staff, including the engineers who run the reporting platform, and the people at your company who
            use your Avenue Z reports. Other Avenue Z clients never see it.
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
