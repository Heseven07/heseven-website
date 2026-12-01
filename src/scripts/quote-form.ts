/**
 * Quote form (all sections on one page). Progressive enhancement over a normal POST form:
 * validates on submit, lazy-loads Turnstile on the first interaction, submits JSON to /api/contact
 * and falls back to a pre-filled email if the API is unavailable.
 */
const CONTACT_EMAIL = 'info@heseven.com';
const loadedAt = performance.now();

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (el?: HTMLElement) => void;
    };
    gtag?: (...args: unknown[]) => void;
    __hsTurnstileReady?: () => void;
    tlq?: (...args: unknown[]) => void;
  }
}

export function initQuoteForm() {
  const form = document.querySelector<HTMLFormElement>('[data-quote-form]');
  if (!form || form.dataset.ready) return;
  form.dataset.ready = 'true';

  const card = form.closest<HTMLElement>('.qf-card')!;
  const submitBtn = form.querySelector<HTMLButtonElement>('[data-qf-submit]')!;
  const submitLabel = form.querySelector<HTMLElement>('[data-qf-submit-label]')!;
  const errorEl = form.querySelector<HTMLElement>('[data-qf-error]')!;
  const success = card.querySelector<HTMLElement>('[data-qf-success]')!;

  // Tracklution events, each once per form (no-op unless analytics were consented and loaded).
  // /pages/contact-in only tracks its final "Lead From India"; the other forms track the whole funnel.
  const india = form.dataset.region === 'india';
  const tracked = new Set<string>();
  const track = (event: string) => {
    if (!window.tlq || tracked.has(event)) return;
    tracked.add(event);
    window.tlq('track', event);
  };
  const optionEvents: Record<string, string> = { need: 'Need', budget: 'Budget', timeline: 'Timeline' };

  form.noValidate = true;
  // Turnstile's script loads once the visitor starts filling in the form, never during page load.
  form.addEventListener('focusin', () => loadTurnstile(), { once: true });
  form.addEventListener('change', () => loadTurnstile(), { once: true });

  const setError = (msg: string) => {
    errorEl.textContent = msg;
    errorEl.hidden = !msg;
  };

  const validate = () => {
    const fields = [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')];
    const invalid = fields.find((f) => !f.checkValidity());
    if (!invalid) return true;
    let msg = 'Please complete the form.';
    if (invalid.type === 'radio') {
      const legend = invalid.closest('fieldset')?.querySelector('.qf-legend')?.textContent?.trim();
      msg = legend ? `Please answer “${legend}”` : 'Please pick one option.';
    } else if (invalid.validity.valueMissing) msg = `Please fill in “${labelFor(invalid)}”.`;
    else if (invalid.validity.typeMismatch) msg = 'Please enter a valid email address.';
    else if (invalid.validity.patternMismatch) msg = 'Please enter a valid phone number.';
    else if (invalid.validity.tooShort) msg = 'Could you add a little more detail (10+ characters)?';
    setError(msg);
    invalid.focus({ preventScroll: true });
    invalid.closest('.qf-step, .qf-field')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false;
  };

  const labelFor = (el: HTMLElement) =>
    (el.id && form.querySelector(`label[for="${el.id}"]`)?.childNodes[0]?.textContent?.trim()) ||
    'this field';

  // Option picks: currency switch and the funnel events.
  form.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    if (input.name === 'currency') {
      const symbol = input.value === 'GBP' ? '£' : '$';
      form.querySelectorAll('.cur').forEach((c) => (c.textContent = symbol));
      return;
    }
    const optionEvent = optionEvents[input.name];
    if (optionEvent && !india) track(optionEvent);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validate()) return;
    (form.elements.namedItem('formMs') as HTMLInputElement).value = String(
      Math.round(performance.now() - loadedAt),
    );
    const data = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;

    submitBtn.disabled = true;
    submitLabel.textContent = 'Sending…';
    try {
      const res = await fetch(form.action, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(String(res.status));
      onSuccess(data);
    } catch {
      setError('');
      errorEl.hidden = false;
      errorEl.innerHTML = '';
      errorEl.append(
        'Sorry — we couldn’t send that right now. ',
        Object.assign(document.createElement('a'), {
          href: mailto(data),
          textContent: 'Email your brief instead',
          className: 'underline text-lime',
        }),
        ' (it’s pre-filled).',
      );
    } finally {
      submitBtn.disabled = false;
      submitLabel.textContent = 'Get my quote';
    }
  });

  const onSuccess = (data: Record<string, string>) => {
    form.hidden = true;
    card.querySelector('.qf-head')?.setAttribute('hidden', '');
    success.hidden = false;
    success.focus();
    // Conversion events (no-ops unless analytics were consented and loaded).
    window.gtag?.('event', 'generate_lead', { service: data.need, budget: data.budget });
    // Lets Tracklution match later CRM events (QualifiedLead, DealWon) to this visit; it hashes these.
    const [firstName, ...rest] = (data.name ?? '').trim().split(/\s+/);
    window.tlq?.('set', 'ContactInfo', {
      email: data.email,
      phoneNumber: data.phone || data.whatsapp || undefined,
      firstName,
      lastName: rest.join(' ') || undefined,
    });
    track(india ? 'Lead From India' : 'Lead');
  };

  const mailto = (d: Record<string, string>) => {
    const body = [
      `Name: ${d.name ?? ''}`,
      `Email: ${d.email ?? ''}`,
      ...(d.source === 'india'
        ? ['Lead from India', `Mobile: ${d.phone ?? ''}`]
        : [`WhatsApp: ${d.whatsapp ?? ''}`, `Country: ${d.country ?? ''}`]),
      `Website: ${d.website ?? ''}`,
      `Need: ${d.need ?? ''}`,
      `Budget: ${d.budget ?? ''} ${d.currency ?? ''}`,
      `Timeline: ${d.timeline ?? ''}`,
      '',
      d.message ?? '',
    ].join('\n');
    return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(`Project enquiry: ${d.need ?? ''}`)}&body=${encodeURIComponent(body)}`;
  };

  let turnstileRequested = false;
  const loadTurnstile = () => {
    const box = form.querySelector<HTMLElement>('[data-turnstile]');
    if (!box || turnstileRequested) return;
    turnstileRequested = true;
    const render = () =>
      window.turnstile?.render(box, {
        sitekey: box.dataset.sitekey,
        theme: 'dark',
        'response-field-name': 'turnstileToken',
      });
    if (window.turnstile) return render();
    window.__hsTurnstileReady = render;
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__hsTurnstileReady';
    s.async = true;
    document.head.append(s);
  };
}
