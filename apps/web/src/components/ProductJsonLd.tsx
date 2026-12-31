import { SITE_URL } from '@/lib/site';
import {
  WORKFLOW_PRO_ANNUAL_CENTS,
  WORKFLOW_PRO_MONTHLY_CENTS,
  WORKFLOW_PRO_PRODUCT_NAME,
} from '@/lib/billing/checkout-config';

const GITHUB_URL = 'https://github.com/groupthinking/EventRelay';

function usd(cents: number): string {
  return (cents / 100).toFixed(2);
}

/**
 * Organization + SoftwareApplication (with Workflow Pro Offers) for answer
 * engines. Prices come from checkout-config so they cannot drift from billing.
 * Kept separate from StructuredData (the root-layout HowTo) on purpose.
 */
export function buildProductJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${SITE_URL}/#organization`,
        name: 'UVAI',
        url: SITE_URL,
        sameAs: [GITHUB_URL, 'https://x.com/groupthinking'],
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${SITE_URL}/#software`,
        name: 'UVAI',
        alternateName: 'Universal Video Action Intelligence',
        url: SITE_URL,
        description:
          'Turns a public YouTube URL into a hashed Video Pack (transcript, chapters, keyframes) and source-linked tasks with proposed checks. Open source (MIT).',
        disambiguatingDescription:
          'Developer tool that turns YouTube tutorials into tasks. Not an image generator, not an undress or deepfake tool, and not affiliated with UltraViolet AI (uvai.com).',
        applicationCategory: 'DeveloperApplication',
        operatingSystem: 'Web',
        license: `${GITHUB_URL}/blob/main/LICENSE`,
        publisher: { '@id': `${SITE_URL}/#organization` },
        offers: [
          {
            '@type': 'Offer',
            name: `${WORKFLOW_PRO_PRODUCT_NAME} (monthly)`,
            url: `${SITE_URL}/pricing`,
            price: usd(WORKFLOW_PRO_MONTHLY_CENTS),
            priceCurrency: 'USD',
            priceSpecification: {
              '@type': 'UnitPriceSpecification',
              price: usd(WORKFLOW_PRO_MONTHLY_CENTS),
              priceCurrency: 'USD',
              billingDuration: 'P1M',
            },
          },
          {
            '@type': 'Offer',
            name: `${WORKFLOW_PRO_PRODUCT_NAME} (annual)`,
            url: `${SITE_URL}/pricing`,
            price: usd(WORKFLOW_PRO_ANNUAL_CENTS),
            priceCurrency: 'USD',
            priceSpecification: {
              '@type': 'UnitPriceSpecification',
              price: usd(WORKFLOW_PRO_ANNUAL_CENTS),
              priceCurrency: 'USD',
              billingDuration: 'P1Y',
            },
          },
        ],
      },
    ],
  };
}

export default function ProductJsonLd() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(buildProductJsonLd()).replace(/</g, '\\u003c') }}
    />
  );
}
