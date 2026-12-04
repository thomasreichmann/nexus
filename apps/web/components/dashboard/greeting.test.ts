import { describe, expect, it } from 'vitest';
import { NEW_ACCOUNT_WINDOW_MS, getDashboardGreeting } from './greeting';

const NOW = new Date('2026-12-03T12:00:00Z');

function getSignupDate(msAgo: number): Date {
    return new Date(NOW.getTime() - msAgo);
}

describe('getDashboardGreeting', () => {
    it('does not welcome back an account that just signed up', () => {
        const user = { name: 'Ana', createdAt: getSignupDate(10_000) };

        expect(getDashboardGreeting(user, NOW)).toBe('Welcome, Ana');
    });

    it('still greets an account as new hours into its first day', () => {
        const eightHours = 8 * 60 * 60 * 1000;
        const user = { name: 'Ana', createdAt: getSignupDate(eightHours) };

        expect(getDashboardGreeting(user, NOW)).toBe('Welcome, Ana');
    });

    it('still greets an account as new in the last millisecond of the window', () => {
        const user = {
            name: 'Ana',
            createdAt: getSignupDate(NEW_ACCOUNT_WINDOW_MS - 1),
        };

        expect(getDashboardGreeting(user, NOW)).toBe('Welcome, Ana');
    });

    it('welcomes an account back once the window has passed', () => {
        const user = {
            name: 'Ana',
            createdAt: getSignupDate(NEW_ACCOUNT_WINDOW_MS),
        };

        expect(getDashboardGreeting(user, NOW)).toBe('Welcome back, Ana');
    });

    it('stays neutral while the session is still loading', () => {
        expect(getDashboardGreeting(undefined, NOW)).toBe('Welcome');
    });

    it('drops the comma when a returning user has no name', () => {
        const user = {
            name: '',
            createdAt: getSignupDate(NEW_ACCOUNT_WINDOW_MS),
        };

        expect(getDashboardGreeting(user, NOW)).toBe('Welcome back');
    });
});
