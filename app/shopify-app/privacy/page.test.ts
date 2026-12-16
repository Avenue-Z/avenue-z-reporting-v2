// @vitest-environment node
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import Page, { metadata } from './page'

const text = () => renderToStaticMarkup(createElement(Page)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('the privacy policy', () => {
  test('has a title and is marked Draft at the top', () => {
    expect(String(metadata.title)).toMatch(/Privacy/)
    expect(text().trim()).toMatch(/^Draft/)
  })

  test('states the facts that are decided', () => {
    const t = text()
    for (const s of [
      'total sales',
      'orders',
      'new customers',
      'returning customers',
      'currency',
      'myshopify.com',
      'Google Cloud',
      'Neon',
      'never sold',
      'within 30 days',
      'which Avenue Z client the store belongs to',
      'when Shopify asked for deletion',
      'even if that request never reaches us',
      'unless you install and open the app again',
    ])
      expect(t).toContain(s)
  })

  test('marks retention, who can see it and the contact as To be confirmed before launch, and invents no address', () => {
    const t = text()
    expect(t.match(/To be confirmed before launch/g)?.length).toBe(3)
    expect(t).not.toMatch(/@[a-z0-9-]+\.[a-z]/i)
  })
})
