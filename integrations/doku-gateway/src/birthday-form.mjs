const PROD = 'https://snoopy.for-you-always.my.id';
const SANDBOX = 'https://birthday-dfy-sandbox.aldoramadhan16.workers.dev';
const LOCAL_ORIGINS = ['http://127.0.0.1:4173', 'http://127.0.0.1:5585'];
const project = /^bdfy-[a-f0-9]{24}$/;
const capability = /^#token=[A-Za-z0-9_-]{43}$/;

function validOrigin(u, env = {}) {
  return (
    u.origin === PROD ||
    (env.DOKU_ENV === 'sandbox' &&
      [SANDBOX, ...LOCAL_ORIGINS].includes(env.BIRTHDAY_FORM_SANDBOX_ORIGIN) &&
      [SANDBOX, ...LOCAL_ORIGINS].includes(u.origin))
  );
}

function parse(value, id, role, env) {
  const u = new URL(value);
  if (
    !validOrigin(u, env) ||
    u.username ||
    u.password ||
    u.search ||
    u.pathname !== '/' + role + '/' + id ||
    !capability.test(u.hash)
  ) {
    throw Error('Link akses Birthday Scrapbook tidak valid');
  }
  return u.href;
}

export function birthdayResult(data, env) {
  const id = data?.projectId;
  if (!project.test(id || '')) throw Error('Project ID Birthday Scrapbook harus eksplisit');
  const formUrl = parse(data.formUrl, id, 'form', env);
  const studioUrl = parse(data.studioUrl, id, 'studio', env);
  if (formUrl === studioUrl || new URL(formUrl).hash === new URL(studioUrl).hash) {
    throw Error('Akses customer dan Studio tidak terpisah');
  }
  return {
    projectId: id,
    formUrl,
    studioUrl,
    giftUrl: null,
    customerActionType: 'form',
    customerActionUrl: formUrl,
    fulfillmentMode: 'done_for_you'
  };
}

export function birthdayFormAction(row) {
  if (
    row?.product_id !== 'birthday_dfy' ||
    row.status !== 'ready' ||
    row.customer_action_type !== 'form' ||
    row.form_url !== row.customer_action_url
  ) {
    return null;
  }
  try {
    const u = new URL(row.form_url);
    const id = u.pathname.split('/')[2];
    if (!project.test(id)) return null;
    const url = parse(row.form_url, id, 'form', {
      DOKU_ENV: 'sandbox',
      BIRTHDAY_FORM_SANDBOX_ORIGIN: SANDBOX
    });
    return {
      customer_action_type: 'form',
      customer_action_url: url,
      form_url: url
    };
  } catch {
    return null;
  }
}
