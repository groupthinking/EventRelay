import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import ProductJsonLd from '@/components/ProductJsonLd';
import { workflowProPriceLabel } from '@/lib/billing/checkout-config';

// pricing/page.tsx is a client component and cannot export metadata, so the
// route metadata lives in this layout.
export const metadata: Metadata = {
  title: 'Pricing',
  description:
    `UVAI pricing: Core analysis, Workflow Pro at ${workflowProPriceLabel(false)} or ${workflowProPriceLabel(true)} for confirmed agent dispatch, or self-host the MIT-licensed source. Stripe shows the exact amount before payment.`,
  alternates: { canonical: '/pricing' },
};

export default function PricingLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <ProductJsonLd />
      {children}
    </>
  );
}
