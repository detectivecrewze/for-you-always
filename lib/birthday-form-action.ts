export type BirthdayFormAction = { url: string | null };

export function readBirthdayFormAction(
  fulfillment: unknown,
  status: unknown,
  sandbox = false
): BirthdayFormAction | null {
  if (status !== 'paid' || !fulfillment || typeof fulfillment !== 'object') return null;
  const value = fulfillment as Record<string, unknown>;
  const rows = Array.isArray(value.items) ? value.items : [value];
  const row = rows.find(
    (r): r is Record<string, unknown> =>
      !!r &&
      typeof r === 'object' &&
      r.product_id === 'birthday_dfy' &&
      r.customer_action_type === 'form'
  );
  if (!row) return null;
  if (row.status !== 'ready' || typeof row.form_url !== 'string' || row.form_url !== row.customer_action_url) {
    return { url: null };
  }
  try {
    const u = new URL(row.form_url);
    const allowed =
      u.origin === 'https://snoopy.for-you-always.my.id' ||
      (sandbox &&
        [
          'https://birthday-dfy-sandbox.aldoramadhan16.workers.dev',
          'http://127.0.0.1:4173',
          'http://127.0.0.1:5585'
        ].includes(u.origin));
    if (
      !allowed ||
      u.username ||
      u.password ||
      u.search ||
      !/^\/form\/bdfy-[a-f0-9]{24}$/.test(u.pathname) ||
      !/^#token=[A-Za-z0-9_-]{43}$/.test(u.hash)
    ) {
      return { url: null };
    }
    return { url: u.href };
  } catch {
    return { url: null };
  }
}
