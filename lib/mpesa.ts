// lib/mpesa.ts

/**
 * Safaricom Daraja client.
 *
 * Env required:
 *   MPESA_ENV              sandbox | production
 *   MPESA_CONSUMER_KEY
 *   MPESA_CONSUMER_SECRET
 *   MPESA_SHORTCODE        till or paybill number
 *   MPESA_PASSKEY
 *   MPESA_CALLBACK_URL     https://your-domain/api/payments/callback
 *   MPESA_CALLBACK_SECRET  appended as ?s= and verified on receipt
 */

const BASE =
  process.env.MPESA_ENV === "production"
    ? "https://api.safaricom.co.ke"
    : "https://sandbox.safaricom.co.ke";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

// ── Access token ────────────────────────────────────────
// Daraja tokens live an hour. Cache with headroom.

let tokenCache: { token: string; expiresAt: number } | null = null;

export async function getAccessToken(): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt) {
    return tokenCache.token;
  }

  const key = requireEnv("MPESA_CONSUMER_KEY");
  const secret = requireEnv("MPESA_CONSUMER_SECRET");
  const basic = Buffer.from(`${key}:${secret}`).toString("base64");

  const response = await fetch(
    `${BASE}/oauth/v1/generate?grant_type=client_credentials`,
    {
      headers: { Authorization: `Basic ${basic}` },
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error(`Daraja auth failed: ${response.status}`);
  }

  const data = (await response.json()) as {
    access_token: string;
    expires_in: string;
  };

  tokenCache = {
    token: data.access_token,
    // Expire 5 minutes early so a request never races the boundary
    expiresAt: Date.now() + (Number(data.expires_in) - 300) * 1000,
  };

  return tokenCache.token;
}

// ── Timestamp + password ────────────────────────────────

/** Daraja wants YYYYMMDDHHmmss in East Africa Time. */
export function darajaTimestamp(date = new Date()): string {
  const eat = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");

  return [
    eat.getUTCFullYear(),
    pad(eat.getUTCMonth() + 1),
    pad(eat.getUTCDate()),
    pad(eat.getUTCHours()),
    pad(eat.getUTCMinutes()),
    pad(eat.getUTCSeconds()),
  ].join("");
}

function stkPassword(timestamp: string): string {
  const shortcode = requireEnv("MPESA_SHORTCODE");
  const passkey = requireEnv("MPESA_PASSKEY");
  return Buffer.from(`${shortcode}${passkey}${timestamp}`).toString("base64");
}

// ── STK push ────────────────────────────────────────────

export type StkResult = {
  ok: boolean;
  merchantRequestId?: string;
  checkoutRequestId?: string;
  customerMessage?: string;
  error?: string;
};

export async function initiateStkPush(params: {
  phone: string; // 2547XXXXXXXX
  amount: number; // whole shillings
  accountReference: string; // plate — appears on the customer's SMS
  description: string;
}): Promise<StkResult> {
  const shortcode = requireEnv("MPESA_SHORTCODE");
  const callbackUrl = requireEnv("MPESA_CALLBACK_URL");
  const secret = process.env.MPESA_CALLBACK_SECRET;

  const timestamp = darajaTimestamp();

  // Daraja rejects decimals. Round up so the business is never short.
  const amount = Math.max(1, Math.ceil(params.amount));

  try {
    const response = await fetch(`${BASE}/mpesa/stkpush/v1/processrequest`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await getAccessToken()}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: stkPassword(timestamp),
        Timestamp: timestamp,
        TransactionType: "CustomerPayBillOnline",
        Amount: amount,
        PartyA: params.phone,
        PartyB: shortcode,
        PhoneNumber: params.phone,
        CallBackURL: secret ? `${callbackUrl}?s=${secret}` : callbackUrl,
        // Max 12 chars, shows on the customer's confirmation SMS
        AccountReference: params.accountReference.slice(0, 12),
        TransactionDesc: params.description.slice(0, 13),
      }),
    });

    const data = (await response.json()) as Record<string, string>;

    if (data.ResponseCode === "0") {
      return {
        ok: true,
        merchantRequestId: data.MerchantRequestID,
        checkoutRequestId: data.CheckoutRequestID,
        customerMessage: data.CustomerMessage,
      };
    }

    return {
      ok: false,
      error:
        data.errorMessage ??
        data.ResponseDescription ??
        "M-Pesa declined the request",
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not reach M-Pesa",
    };
  }
}

// ── Status query ────────────────────────────────────────

export type StkQueryResult = {
  ok: boolean;
  resultCode?: string;
  resultDesc?: string;
  error?: string;
};

/**
 * The safety net for a callback that never arrived — Daraja drops
 * them, and the customer's money is gone either way.
 */
export async function queryStkStatus(
  checkoutRequestId: string
): Promise<StkQueryResult> {
  const shortcode = requireEnv("MPESA_SHORTCODE");
  const timestamp = darajaTimestamp();

  try {
    const response = await fetch(`${BASE}/mpesa/stkpushquery/v1/query`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await getAccessToken()}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: stkPassword(timestamp),
        Timestamp: timestamp,
        CheckoutRequestID: checkoutRequestId,
      }),
    });

    const data = (await response.json()) as Record<string, string>;

    // Still waiting on the customer's PIN
    if (data.errorCode === "500.001.1001") {
      return { ok: true, resultCode: undefined, resultDesc: "Pending" };
    }

    return {
      ok: true,
      resultCode: data.ResultCode,
      resultDesc: data.ResultDesc,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not reach M-Pesa",
    };
  }
}