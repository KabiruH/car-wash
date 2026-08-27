// lib/mpesa.ts

// lib/mpesa.ts

import dns from "node:dns";

/**
 * Node resolves AAAA records before A and can stall for the full
 * connect timeout when the IPv6 route is dead — which is why curl
 * reaches Safaricom instantly and fetch times out at 10s.
 */
dns.setDefaultResultOrder("ipv4first");


/**
 * Safaricom Daraja client.
 *
 * Env:
 *   MPESA_ENV | MPESA_ENVIRONMENT   sandbox | production
 *   MPESA_CONSUMER_KEY
 *   MPESA_CONSUMER_SECRET
 *   MPESA_SHORTCODE                 174379 in sandbox
 *   MPESA_PASSKEY
 *   MPESA_CALLBACK_URL              https://<domain>/api/payments/callback
 *   MPESA_CALLBACK_SECRET           optional, appended as ?s= and verified
 *   MPESA_TX_TYPE                   paybill | till   (default paybill)
 *   MPESA_TILL_NUMBER               only when MPESA_TX_TYPE=till
 */

interface MpesaConfig {
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  passkey: string;
  environment: "sandbox" | "production";
  callbackUrl: string;
}

class MpesaService {
  private config: MpesaConfig;
  private baseUrl: string;
  private tokenCache: { token: string; expiresAt: number } | null = null;

  constructor() {
    const environment =
      (process.env.MPESA_ENV as "sandbox" | "production") ??
      (process.env.MPESA_ENVIRONMENT as "sandbox" | "production") ??
      "sandbox";

    this.config = {
      consumerKey: process.env.MPESA_CONSUMER_KEY!,
      consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
      shortcode: process.env.MPESA_SHORTCODE!,
      passkey: process.env.MPESA_PASSKEY!,
      environment,
      callbackUrl: process.env.MPESA_CALLBACK_URL!,
    };

    this.baseUrl =
      environment === "sandbox"
        ? "https://sandbox.safaricom.co.ke"
        : "https://api.safaricom.co.ke";
  }

  /**
   * Tokens live an hour. Cached with five minutes of headroom so a
   * request never races the expiry boundary.
   */
  async getAccessToken(): Promise<string> {
    if (this.tokenCache && Date.now() < this.tokenCache.expiresAt) {
      return this.tokenCache.token;
    }

    const auth = Buffer.from(
      `${this.config.consumerKey}:${this.config.consumerSecret}`
    ).toString("base64");

    const response = await fetch(
      `${this.baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
      {
        headers: { Authorization: `Basic ${auth}` },
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      }
    );

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Failed to get M-Pesa access token: ${detail}`);
    }

    const data = await response.json();

    this.tokenCache = {
      token: data.access_token,
      expiresAt: Date.now() + (Number(data.expires_in ?? 3599) - 300) * 1000,
    };

    return data.access_token;
  }

  async stkPush(params: {
    phoneNumber: string;
    amount: number;
    accountReference: string;
    transactionDesc: string;
  }) {
    const accessToken = await this.getAccessToken();
    const timestamp = this.generateTimestamp();
    const password = this.generatePassword(timestamp);
    const phone = this.formatPhoneNumber(params.phoneNumber);

    const isTill = process.env.MPESA_TX_TYPE === "till";

    const requestBody = {
      BusinessShortCode: this.config.shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: isTill
        ? "CustomerBuyGoodsOnline"
        : "CustomerPayBillOnline",
      // Daraja rejects decimals; round up so the business isn't short
      Amount: Math.max(1, Math.ceil(params.amount)),
      PartyA: phone,
      PartyB: isTill
        ? process.env.MPESA_TILL_NUMBER ?? this.config.shortcode
        : this.config.shortcode,
      PhoneNumber: phone,
      CallBackURL: this.callbackWithSecret(),
      // Shows on the customer's confirmation SMS; 12 char limit
      AccountReference: params.accountReference.slice(0, 12),
      TransactionDesc: params.transactionDesc.slice(0, 13),
    };

    console.log("[mpesa] STK push:", {
      ...requestBody,
      Password: "***hidden***",
    });

    const response = await fetch(
      `${this.baseUrl}/mpesa/stkpush/v1/processrequest`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify(requestBody),
      }
    );

    const data = await response.json();

    if (!response.ok || data.ResponseCode !== "0") {
      console.error("[mpesa] Daraja rejected:", data);
      throw new Error(
        data.errorMessage ?? data.ResponseDescription ?? "STK Push failed"
      );
    }

    return data;
  }

  async stkQuery(checkoutRequestId: string) {
    const accessToken = await this.getAccessToken();
    const timestamp = this.generateTimestamp();

    const response = await fetch(`${this.baseUrl}/mpesa/stkpushquery/v1/query`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        BusinessShortCode: this.config.shortcode,
        Password: this.generatePassword(timestamp),
        Timestamp: timestamp,
        CheckoutRequestID: checkoutRequestId,
      }),
    });

    return response.json();
  }

  private callbackWithSecret(): string {
    const secret = process.env.MPESA_CALLBACK_SECRET;
    if (!secret) return this.config.callbackUrl;

    const joiner = this.config.callbackUrl.includes("?") ? "&" : "?";
    return `${this.config.callbackUrl}${joiner}s=${secret}`;
  }

  /**
   * YYYYMMDDHHmmss in East Africa Time.
   *
   * The original used the server's local clock, which is EAT on a
   * machine in Nairobi and UTC on Vercel — a three-hour skew that
   * makes Daraja reject the timestamp in production while everything
   * works locally. Shift explicitly instead.
   */
  private generateTimestamp(): string {
    const eat = new Date(Date.now() + 3 * 60 * 60 * 1000);
    const pad = (value: number) => String(value).padStart(2, "0");

    return [
      eat.getUTCFullYear(),
      pad(eat.getUTCMonth() + 1),
      pad(eat.getUTCDate()),
      pad(eat.getUTCHours()),
      pad(eat.getUTCMinutes()),
      pad(eat.getUTCSeconds()),
    ].join("");
  }

  /** Base64(Shortcode + Passkey + Timestamp) */
  private generatePassword(timestamp: string): string {
    return Buffer.from(
      `${this.config.shortcode}${this.config.passkey}${timestamp}`
    ).toString("base64");
  }

  /** Any way a Kenyan writes their number -> 2547XXXXXXXX */
  formatPhoneNumber(phone: string): string {
    const cleaned = phone.replace(/[\s\-+]/g, "");

    if (cleaned.startsWith("0")) return `254${cleaned.substring(1)}`;
    if (cleaned.startsWith("254")) return cleaned;
    if (cleaned.startsWith("7") || cleaned.startsWith("1")) {
      return `254${cleaned}`;
    }

    return cleaned;
  }
}

export const mpesaService = new MpesaService();

// ─────────────────────────────────────────────────────────
// Function interface used by the routes
//
// The service throws; the routes need a result object, because a
// failed STK push is an expected outcome (wrong number, no float,
// customer declines) rather than an exception.
// ─────────────────────────────────────────────────────────

export type StkResult = {
  ok: boolean;
  merchantRequestId?: string;
  checkoutRequestId?: string;
  customerMessage?: string;
  error?: string;
};

export async function initiateStkPush(params: {
  phone: string;
  amount: number;
  accountReference: string;
  description: string;
}): Promise<StkResult> {
  try {
    const data = await mpesaService.stkPush({
      phoneNumber: params.phone,
      amount: params.amount,
      accountReference: params.accountReference,
      transactionDesc: params.description,
    });

    return {
      ok: true,
      merchantRequestId: data.MerchantRequestID,
      checkoutRequestId: data.CheckoutRequestID,
      customerMessage: data.CustomerMessage,
    };
  } catch (error) {
    console.error("[mpesa] STK push failed:", error);
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Could not reach M-Pesa",
    };
  }
}

export type StkQueryResult = {
  ok: boolean;
  resultCode?: string;
  resultDesc?: string;
  error?: string;
};

/**
 * The safety net for a callback that never arrived. Daraja drops
 * them, and the customer's money has moved either way.
 */
export async function queryStkStatus(
  checkoutRequestId: string
): Promise<StkQueryResult> {
  try {
    const data = await mpesaService.stkQuery(checkoutRequestId);

    // Still waiting on the customer's PIN
    if (data.errorCode === "500.001.1001") {
      return { ok: true, resultCode: undefined, resultDesc: "Pending" };
    }

    return {
      ok: true,
      resultCode: data.ResultCode?.toString(),
      resultDesc: data.ResultDesc,
    };
  } catch (error) {
    console.error("[mpesa] STK query failed:", error);
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Could not reach M-Pesa",
    };
  }
}