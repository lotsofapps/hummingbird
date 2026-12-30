import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import type { PublicItem } from '@hummingbird/contracts';
import { ApiError, api, errorMessage } from './api';
import { StorefrontPage } from './StorefrontView';
import {
  buyPageDocument,
  isValidEmail,
  type BuyPageCoupon,
  type BuyPageOptions,
} from './storefront';

export function EmailRecoveryDisclosure() {
  return (
    <details className="disc">
      <summary>Why add an email?</summary>
      <p>
        We’ll use this email only to help you recover access to this purchase if
        you lose the purchase link. It is not a buyer account and we will not
        use it for marketing.
      </p>
    </details>
  );
}

function freshIdempotencyKey(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-000000000000';
}

function findEmailInput(form: HTMLFormElement): HTMLInputElement | null {
  return form.querySelector<HTMLInputElement>('input[name="email"]');
}

function clearEmailError(input: HTMLInputElement | null): void {
  if (!input) return;
  const form = input.closest('form');
  form?.querySelector('.errmsg')?.remove();
  input.removeAttribute('aria-invalid');
  input.removeAttribute('aria-describedby');
}

function showEmailError(input: HTMLInputElement | null): void {
  if (!input) return;
  const form = input.closest('form');
  if (!form) return;
  if (!form.querySelector('.errmsg')) {
    const message = document.createElement('p');
    message.className = 'errmsg';
    message.id = 'email-error';
    message.textContent = 'Check that email address.';
    input.after(message);
  }
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-describedby', 'email-error');
  input.focus();
}

function disableButton(form: HTMLFormElement, disabled: boolean): void {
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (button) button.disabled = disabled;
}

function checkoutFailureMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message.trim() || 'Try again.';
  return errorMessage(error);
}

/**
 * The client-rendered buyer offer page. It uses the same six-theme markup as
 * the console preview and owns the checkout, retry and email-error behavior.
 */
export function BuyerOffer({
  item: initialItem,
  linkId,
}: {
  item: PublicItem;
  linkId?: string;
}) {
  const [item, setItem] = useState(initialItem);
  const [notice, setNotice] = useState<string | null>(null);
  const [coupon, setCoupon] = useState<BuyPageCoupon>({ code: '' });
  const [idempotencyKey] = useState(freshIdempotencyKey);
  const emailRef = useRef('');
  const couponInputRef = useRef('');
  const couponBusyRef = useRef(false);
  const busyRef = useRef(false);

  useEffect(() => {
    setItem(initialItem);
  }, [initialItem]);

  const identifier = linkId ?? '';
  const options: BuyPageOptions = {
    email: emailRef.current,
    idempotencyKey,
    notice,
    coupon: { ...coupon, code: couponInputRef.current },
  };
  const document = buyPageDocument(item, identifier, options);

  async function refreshAfterFailure(form: HTMLFormElement): Promise<void> {
    if (!linkId) {
      disableButton(form, false);
      busyRef.current = false;
      return;
    }
    try {
      const latest = await api.publicItem(linkId);
      setItem(latest);
      const buyable =
        latest.project.status === 'live' &&
        latest.offer_state === 'published' &&
        latest.availability !== 'unavailable' &&
        latest.purchasable;
      if (!buyable) setNotice(null);
    } catch {
      // Keep the original checkout failure notice.
    } finally {
      disableButton(form, false);
      busyRef.current = false;
    }
  }

  async function applyCoupon(rawCode: string): Promise<void> {
    const code = rawCode.trim();
    if (!linkId || code === '' || couponBusyRef.current) return;
    couponBusyRef.current = true;
    setCoupon((current) => ({ ...current, checking: true, error: null }));
    try {
      const quote = await api.quoteCoupon({
        sellable_item_link_id: linkId,
        code,
      });
      const discountMinor = quote.discount_minor;
      if (!quote.valid || discountMinor === undefined) {
        setCoupon((current) => ({
          ...current,
          checking: false,
          appliedCode: null,
          discountMinor: null,
          error: 'That code is not valid for this offer.',
        }));
        return;
      }
      setCoupon((current) => ({
        ...current,
        checking: false,
        appliedCode: code,
        discountMinor,
        error: null,
      }));
    } catch (failure) {
      setCoupon((current) => ({
        ...current,
        checking: false,
        error: errorMessage(failure),
      }));
    } finally {
      couponBusyRef.current = false;
    }
  }

  async function retryAvailability(form: HTMLFormElement): Promise<void> {
    if (!linkId || busyRef.current) return;
    busyRef.current = true;
    disableButton(form, true);
    try {
      setItem(await api.publicItem(linkId));
    } catch (failure) {
      setNotice(errorMessage(failure));
      disableButton(form, false);
    } finally {
      busyRef.current = false;
    }
  }

  async function startCheckout(
    form: HTMLFormElement,
    email: string,
  ): Promise<void> {
    if (!linkId || busyRef.current) return;
    busyRef.current = true;
    disableButton(form, true);
    try {
      const appliedCode = coupon.appliedCode ?? undefined;
      const checkout = await api.beginCheckout({
        sellable_item_link_id: linkId,
        idempotency_key: idempotencyKey,
        ...(email ? { recovery_email: email } : {}),
        ...(appliedCode ? { coupon_code: appliedCode } : {}),
      });
      if (typeof window !== 'undefined') {
        window.location.assign(checkout.checkout_url);
      }
    } catch (failure) {
      setNotice(checkoutFailureMessage(failure));
      await refreshAfterFailure(form);
    }
  }

  function handleSubmit(event: SyntheticEvent<HTMLDivElement>) {
    event.preventDefault();
    const form = event.currentTarget.querySelector<HTMLFormElement>(
      'form[data-buy-form]',
    );
    if (!form) return;
    if (item.availability === 'unknown') {
      void retryAvailability(form);
      return;
    }
    if (item.availability !== 'available' || !item.purchasable) return;
    const input = findEmailInput(form);
    const email = input?.value.trim() ?? '';
    emailRef.current = email;
    if (email !== '' && !isValidEmail(email)) {
      showEmailError(input);
      return;
    }
    clearEmailError(input);
    void startCheckout(form, email);
  }

  function handleClick(event: SyntheticEvent<HTMLDivElement>) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>(
      'button[data-buyer-coupon-apply]',
    );
    if (!button) return;
    event.preventDefault();
    const form = button.closest('form[data-buy-form]');
    const input = form?.querySelector<HTMLInputElement>('#buyer-coupon');
    if (!input) return;
    couponInputRef.current = input.value;
    void applyCoupon(input.value);
  }

  function handleInput(event: SyntheticEvent<HTMLDivElement>) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.id === 'buyer-coupon') {
      couponInputRef.current = target.value;
      const button = target
        .closest('form')
        ?.querySelector<HTMLButtonElement>('button[data-buyer-coupon-apply]');
      if (button) {
        button.disabled = couponBusyRef.current || target.value.trim() === '';
      }
      return;
    }
    if (target.name !== 'email') return;
    emailRef.current = target.value;
    clearEmailError(target);
  }

  return (
    <StorefrontPage
      document={document}
      onSubmit={handleSubmit}
      onInput={handleInput}
      onClick={handleClick}
    />
  );
}
