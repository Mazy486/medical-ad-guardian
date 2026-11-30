import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate-limit login attempts per (IP, target email) instead of IP-only,
 * preventing false lockouts for multi-user office NATs and automated E2E suites
 * while still blocking brute-force attempts against any single account.
 */
@Injectable()
export class LoginThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const ip = req.ip || req.headers?.['x-forwarded-for'] || 'unknown';
    const email = String(req.body?.email || '').trim().toLowerCase();
    return email ? `${ip}:${email}` : String(ip);
  }
}
